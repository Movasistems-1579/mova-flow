import { newId, parseKeyValues } from '../workflows/editorModel.ts'
import {
  bridgeAction,
  bridgeEvent,
  processBridgeEvent,
  type BridgeActionId,
  type BridgeEventRecord,
  type BridgeEventType,
  type BridgeRule,
  type BridgeSystem,
} from './bridgeModel.ts'

/**
 * Camada de TRANSPORTE da Ponte MOVA — preparação para ligar de verdade.
 *
 * Separa o domínio (regras/eventos/ações em bridgeModel.ts) do transporte:
 * envelope de webhook validado, idempotência, assinatura HMAC, fila de ações
 * de saída com retry e adaptadores por destino.
 *
 * Estado honesto: NADA aqui está conectado a Gestão/Connect reais. O adaptador
 * padrão é o simulado; o adaptador HTTP só existe atrás de interface e só faria
 * fetch se um dia for instanciado com URL configurada pelo usuário num backend.
 * Segredo nunca mora no código/repositório/chat: vem de variável de ambiente/cofre
 * do servidor (ver docs/MOVA_BRIDGE_GO_LIVE.md). Nos testes, segredo é só de teste local.
 */

export const BRIDGE_ENVELOPE_VERSION = 1

export interface BridgeEnvelope {
  version: typeof BRIDGE_ENVELOPE_VERSION
  /** Id único do evento na origem — chave de idempotência. */
  id: string
  type: BridgeEventType
  source: BridgeSystem
  workspaceId: string
  occurredAt: string
  data: Record<string, unknown>
  simulated?: boolean
}

export type EnvelopeValidation =
  | { ok: true; envelope: BridgeEnvelope }
  | { ok: false; errors: string[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Valida o envelope recebido via webhook. Malformado é rejeitado com erro claro, nunca executado. */
export function validateBridgeEnvelope(input: unknown): EnvelopeValidation {
  const errors: string[] = []
  if (!isRecord(input)) return { ok: false, errors: ['Envelope precisa ser um objeto JSON.'] }

  if (input.version !== BRIDGE_ENVELOPE_VERSION)
    errors.push(`Versão do envelope não suportada: ${String(input.version)} (esperado ${BRIDGE_ENVELOPE_VERSION}).`)
  if (typeof input.id !== 'string' || !input.id.trim())
    errors.push('Envelope sem id do evento (chave de idempotência obrigatória).')
  const definition = typeof input.type === 'string' ? bridgeEvent(input.type) : undefined
  if (!definition) errors.push(`Tipo de evento fora do catálogo da ponte: ${String(input.type)}.`)
  if (typeof input.source !== 'string' || !['gestao', 'connect', 'generic'].includes(input.source))
    errors.push(`Origem inválida: ${String(input.source)} (gestao, connect ou generic).`)
  else if (definition && definition.source !== input.source)
    errors.push(
      `Origem ${String(input.source)} não combina com o evento ${definition.type}, que é do ${definition.source}.`,
    )
  if (typeof input.workspaceId !== 'string' || !input.workspaceId.trim())
    errors.push('Envelope sem workspaceId (empresa/workspace é obrigatório para isolar dados).')
  if (typeof input.occurredAt !== 'string' || Number.isNaN(Date.parse(input.occurredAt)))
    errors.push('Envelope com occurredAt inválido (use ISO 8601, ex.: 2026-12-15T12:00:00-03:00).')
  if (!isRecord(input.data)) errors.push('Envelope sem data (objeto com os dados do evento).')
  else if (typeof input.source === 'string' && ['gestao', 'connect', 'generic'].includes(input.source)) {
    // Origem explicita (Missao 4), espelho do Worker: envelope e o unico
    // responsavel; data.origem/data.source divergente rejeita (anti-spoofing).
    for (const field of ['origem', 'source'] as const) {
      const declared = input.data[field]
      if (declared === undefined || declared === null || declared === '') continue
      const norm = typeof declared === 'string'
        ? declared.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[\s-]+/g, '_')
        : ''
      if (norm !== input.source) {
        errors.push(`data.${field} diverge da origem validada do envelope (${input.source}); use origem_consentimento para o detalhe de captacao.`)
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors }
  return {
    ok: true,
    envelope: {
      version: BRIDGE_ENVELOPE_VERSION,
      id: (input.id as string).trim(),
      type: definition!.type,
      source: input.source as BridgeSystem,
      workspaceId: (input.workspaceId as string).trim(),
      occurredAt: input.occurredAt as string,
      // Injecao da origem validada: quem consome le data.origem explicito,
      // nunca prefixo de id.
      data: { ...(input.data as Record<string, unknown>), origem: input.source as BridgeSystem },
      simulated: input.simulated === true,
    },
  }
}

export function makeBridgeEnvelope(
  type: BridgeEventType,
  data: Record<string, unknown>,
  opts: { id?: string; workspaceId?: string; occurredAt?: string; simulated?: boolean } = {},
): BridgeEnvelope {
  const definition = bridgeEvent(type)
  return {
    version: BRIDGE_ENVELOPE_VERSION,
    id: opts.id ?? newId('evt'),
    type,
    source: definition?.source ?? 'generic',
    workspaceId: opts.workspaceId ?? 'workspace_local',
    occurredAt: opts.occurredAt ?? new Date().toISOString(),
    data: { ...data, origem: definition?.source ?? 'generic' },
    simulated: opts.simulated ?? true,
  }
}

/**
 * Recebe um envelope (já validado ou cru), aplica idempotência e roteia pela regra.
 * - Envelope inválido → registro `rejeitado` com motivo (visível na caixa de eventos).
 * - Mesmo id já visto → `ignorado` como duplicado, sem executar de novo.
 * - Novo → processa pela regra existente (simulado nesta etapa).
 */
export async function receiveBridgeEnvelope(
  input: unknown,
  rules: BridgeRule[],
  seenEventIds: Iterable<string>,
): Promise<BridgeEventRecord> {
  const validation = validateBridgeEnvelope(input)
  if (!validation.ok) {
    const raw = isRecord(input) ? input : {}
    const type = typeof raw.type === 'string' && bridgeEvent(raw.type) ? (raw.type as BridgeEventType) : 'webhook.recebido'
    return {
      id: newId('evento'),
      externalId: typeof raw.id === 'string' ? raw.id : null,
      workspaceId: typeof raw.workspaceId === 'string' ? raw.workspaceId : null,
      occurredAt: typeof raw.occurredAt === 'string' ? raw.occurredAt : null,
      eventType: type,
      source: bridgeEvent(type)?.source ?? 'generic',
      receivedAt: new Date().toISOString(),
      payload: isRecord(raw.data) ? raw.data : {},
      status: 'rejeitado',
      statusTrail: ['recebido', 'rejeitado'],
      ruleId: null,
      ruleName: null,
      actionId: null,
      actionLabel: null,
      destination: null,
      result: null,
      reason: `Envelope rejeitado: ${validation.errors.join(' ')}`,
      error: validation.errors.join(' '),
      simulated: true,
    }
  }

  const { envelope } = validation
  if (new Set(seenEventIds).has(envelope.id)) {
    return {
      id: newId('evento'),
      externalId: envelope.id,
      workspaceId: envelope.workspaceId,
      occurredAt: envelope.occurredAt,
      eventType: envelope.type,
      source: envelope.source,
      receivedAt: new Date().toISOString(),
      payload: envelope.data,
      status: 'ignorado',
      statusTrail: ['recebido', 'ignorado'],
      ruleId: null,
      ruleName: null,
      actionId: null,
      actionLabel: null,
      destination: null,
      result: null,
      reason: `Evento duplicado: o id ${envelope.id} já foi recebido antes. Idempotência: não executa duas vezes.`,
      error: null,
      simulated: true,
    }
  }

  const record = await processBridgeEvent(envelope.type, envelope.data, rules)
  return {
    ...record,
    externalId: envelope.id,
    workspaceId: envelope.workspaceId,
    occurredAt: envelope.occurredAt,
  }
}

// ---------------------------------------------------------------------------
// Assinatura HMAC-SHA256 entre produtos (preparação; segredo só via ambiente/cofre)
// ---------------------------------------------------------------------------

export const BRIDGE_SIGNATURE_HEADER = 'x-mova-signature'
export const BRIDGE_TIMESTAMP_HEADER = 'x-mova-timestamp'
export const DEFAULT_SIGNATURE_TOLERANCE_SECONDS = 300

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Comparação em tempo constante para strings de mesmo formato (hex). */
export function timingSafeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  let diff = left.length ^ right.length
  const length = Math.max(left.length, right.length)
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0)
  }
  return diff === 0
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  return toHex(signature)
}

/**
 * Assina `${timestamp}.${rawBody}` com HMAC-SHA256. Retorna `sha256=<hex>`,
 * formato do header x-mova-signature. O segredo vem de ambiente/cofre do servidor.
 */
export async function signBridgePayload(secret: string, timestampSeconds: number, rawBody: string): Promise<string> {
  if (!secret) throw new Error('Segredo de assinatura não configurado (variável de ambiente/cofre).')
  return `sha256=${await hmacHex(secret, `${timestampSeconds}.${rawBody}`)}`
}

export type SignatureCheck =
  | { ok: true }
  | { ok: false; reason: string }

/** Verifica assinatura + janela de timestamp anti-replay. Interface assíncrona (Web Crypto) na borda. */
export async function verifyBridgeSignature(opts: {
  secret: string
  timestampSeconds: number
  rawBody: string
  signature: string
  now?: Date
  toleranceSeconds?: number
}): Promise<SignatureCheck> {
  if (!opts.secret) return { ok: false, reason: 'Segredo de assinatura não configurado no servidor.' }
  if (!Number.isFinite(opts.timestampSeconds))
    return { ok: false, reason: 'Timestamp da assinatura inválido.' }
  const nowSeconds = Math.floor((opts.now ?? new Date()).getTime() / 1000)
  const tolerance = opts.toleranceSeconds ?? DEFAULT_SIGNATURE_TOLERANCE_SECONDS
  if (Math.abs(nowSeconds - opts.timestampSeconds) > tolerance)
    return {
      ok: false,
      reason: `Assinatura fora da janela de tempo (${tolerance}s): possível replay ou relógio dessincronizado.`,
    }
  const expected = await signBridgePayload(opts.secret, opts.timestampSeconds, opts.rawBody)
  if (!timingSafeEqual(expected, opts.signature.trim()))
    return { ok: false, reason: 'Assinatura HMAC não confere com o corpo recebido.' }
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Fila de ações de saída com retry + adaptadores de destino
// ---------------------------------------------------------------------------

export type OutboundStatus = 'pendente' | 'enviando' | 'confirmada' | 'falhou' | 'aguardando_retry'

export const OUTBOUND_STATUS_LABELS: Record<OutboundStatus, string> = {
  pendente: 'Pendente',
  enviando: 'Enviando',
  confirmada: 'Confirmada',
  falhou: 'Falhou (sem mais tentativas)',
  aguardando_retry: 'Aguardando nova tentativa',
}

export interface BridgeOutboundAction {
  id: string
  actionId: BridgeActionId
  destination: BridgeSystem
  workspaceId: string
  causedByEventId: string | null
  ruleId: string | null
  data: Record<string, unknown>
  status: OutboundStatus
  attempts: number
  maxAttempts: number
  nextAttemptAt: string | null
  createdAt: string
  updatedAt: string
  lastError: string | null
  result: Record<string, unknown> | null
  simulated: boolean
}

export const DEFAULT_MAX_ATTEMPTS = 5

/** Backoff exponencial com teto: 5s, 15s, 45s, 2min, 5min... (tentativa 1, 2, 3...) */
export function computeBackoffMs(attempt: number): number {
  const base = 5_000
  return Math.min(base * 3 ** Math.max(0, attempt - 1), 5 * 60_000)
}

export function createOutboundAction(input: {
  actionId: BridgeActionId
  data: Record<string, unknown>
  workspaceId?: string
  causedByEventId?: string | null
  ruleId?: string | null
  maxAttempts?: number
  now?: Date
}): BridgeOutboundAction {
  const now = (input.now ?? new Date()).toISOString()
  return {
    id: newId('act'),
    actionId: input.actionId,
    destination: bridgeAction(input.actionId)?.destination ?? 'generic',
    workspaceId: input.workspaceId ?? 'workspace_local',
    causedByEventId: input.causedByEventId ?? null,
    ruleId: input.ruleId ?? null,
    data: input.data,
    status: 'pendente',
    attempts: 0,
    maxAttempts: input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    nextAttemptAt: now,
    createdAt: now,
    updatedAt: now,
    lastError: null,
    result: null,
    simulated: true,
  }
}

/** Cria a ação de saída a partir de um evento executado da ponte (valores da regra). */
export function outboundFromEventRecord(
  record: BridgeEventRecord,
  rule: BridgeRule | undefined,
): BridgeOutboundAction | null {
  if (record.status !== 'executado' || !record.actionId) return null
  const data = rule ? parseKeyValues(rule.actionValuesText).values : {}
  return createOutboundAction({
    actionId: record.actionId,
    data,
    workspaceId: record.workspaceId ?? 'workspace_local',
    causedByEventId: record.externalId ?? record.id,
    ruleId: record.ruleId,
  })
}

export interface BridgeSendResult {
  ok: boolean
  simulated: boolean
  remoteId?: string
  error?: string
  /** Erro que não adianta repetir (ex.: validação 4xx). */
  permanent?: boolean
}

export interface BridgeDestinationAdapter {
  destination: BridgeSystem
  mode: 'simulado' | 'configurado'
  send(action: BridgeOutboundAction): Promise<BridgeSendResult>
}

/** Adaptador padrão: confirma localmente, sem rede. É o único ativo nesta versão. */
export function simulatedAdapter(destination: BridgeSystem): BridgeDestinationAdapter {
  return {
    destination,
    mode: 'simulado',
    async send(action) {
      return {
        ok: true,
        simulated: true,
        remoteId: `sim_${action.id}`,
      }
    },
  }
}

export type BridgeFetch = (url: string, init: RequestInit) => Promise<Response>

/**
 * Adaptador HTTP real, atrás da mesma interface — PREPARAÇÃO, não ativado na UI.
 * Só faria fetch se instanciado num backend com baseUrl configurada pelo usuário e
 * headers de autenticação vindos de ambiente/cofre. Sem baseUrl, não chama rede nenhuma.
 */
export function httpAdapter(opts: {
  destination: BridgeSystem
  baseUrl?: string
  fetchFn?: BridgeFetch
  authHeaders?: () => Record<string, string>
}): BridgeDestinationAdapter {
  return {
    destination: opts.destination,
    mode: opts.baseUrl ? 'configurado' : 'simulado',
    async send(action) {
      if (!opts.baseUrl) {
        return {
          ok: false,
          simulated: true,
          permanent: true,
          error: 'Destino não configurado: nenhuma URL base definida, nada saiu da máquina.',
        }
      }
      const fetchFn = opts.fetchFn ?? fetch
      try {
        const response = await fetchFn(`${opts.baseUrl.replace(/\/$/, '')}/bridge/actions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(opts.authHeaders?.() ?? {}) },
          body: JSON.stringify({
            id: action.id,
            type: action.actionId,
            workspaceId: action.workspaceId,
            causedByEventId: action.causedByEventId,
            ruleId: action.ruleId,
            data: action.data,
            simulated: false,
          }),
        })
        if (response.ok) return { ok: true, simulated: false }
        return {
          ok: false,
          simulated: false,
          permanent: response.status >= 400 && response.status < 500,
          error: `Destino respondeu HTTP ${response.status}.`,
        }
      } catch (error) {
        return {
          ok: false,
          simulated: false,
          error: error instanceof Error ? error.message : 'Falha de rede ao chamar o destino.',
        }
      }
    },
  }
}

function isDue(action: BridgeOutboundAction, now: Date): boolean {
  if (action.status !== 'pendente' && action.status !== 'aguardando_retry') return false
  if (!action.nextAttemptAt) return true
  return Date.parse(action.nextAttemptAt) <= now.getTime()
}

/**
 * Processa a fila local: envia o que venceu pelo adaptador do destino,
 * confirma, ou agenda retry com backoff até o limite de tentativas.
 * Devolve a fila atualizada (imutável) para persistir.
 */
export async function processOutboundQueue(
  queue: BridgeOutboundAction[],
  adapters: Partial<Record<BridgeSystem, BridgeDestinationAdapter>>,
  opts: { now?: Date } = {},
): Promise<BridgeOutboundAction[]> {
  const now = opts.now ?? new Date()
  const updated: BridgeOutboundAction[] = []
  for (const action of queue) {
    if (!isDue(action, now)) {
      updated.push(action)
      continue
    }
    const adapter = adapters[action.destination] ?? simulatedAdapter(action.destination)
    const attempts = action.attempts + 1
    const result = await adapter.send({ ...action, status: 'enviando', attempts })
    if (result.ok) {
      updated.push({
        ...action,
        status: 'confirmada',
        attempts,
        nextAttemptAt: null,
        updatedAt: now.toISOString(),
        lastError: null,
        simulated: result.simulated,
        result: { remoteId: result.remoteId ?? null, simulated: result.simulated },
      })
    } else if (result.permanent || attempts >= action.maxAttempts) {
      updated.push({
        ...action,
        status: 'falhou',
        attempts,
        nextAttemptAt: null,
        updatedAt: now.toISOString(),
        lastError: result.error ?? 'Falha ao enviar a ação.',
        simulated: result.simulated,
      })
    } else {
      updated.push({
        ...action,
        status: 'aguardando_retry',
        attempts,
        nextAttemptAt: new Date(now.getTime() + computeBackoffMs(attempts)).toISOString(),
        updatedAt: now.toISOString(),
        lastError: result.error ?? 'Falha ao enviar a ação.',
        simulated: result.simulated,
      })
    }
  }
  return updated
}

/** Retry manual: volta para pendente e vence agora, zerando o relógio do backoff (mantém tentativas). */
export function retryOutboundAction(
  queue: BridgeOutboundAction[],
  actionId: string,
  now: Date = new Date(),
): BridgeOutboundAction[] {
  return queue.map((action) =>
    action.id === actionId && (action.status === 'falhou' || action.status === 'aguardando_retry')
      ? {
          ...action,
          status: 'pendente' as OutboundStatus,
          attempts: action.status === 'falhou' ? 0 : action.attempts,
          nextAttemptAt: now.toISOString(),
          updatedAt: now.toISOString(),
        }
      : action,
  )
}

// ---------------------------------------------------------------------------
// Configuração não secreta + saúde da conexão + checklist de ativação
// ---------------------------------------------------------------------------

export type BridgeEnvironment = 'dev' | 'producao'

export interface BridgeConnectionConfig {
  gestaoBaseUrl: string
  connectBaseUrl: string
  environment: BridgeEnvironment
  workspaceId: string
}

export const DEFAULT_BRIDGE_CONFIG: BridgeConnectionConfig = {
  gestaoBaseUrl: '',
  connectBaseUrl: '',
  environment: 'dev',
  workspaceId: 'workspace_local',
}

export type ConnectionStatus =
  | 'nao_configurado'
  | 'configurado_sem_testar'
  | 'testando'
  | 'conectado'
  | 'erro'

export const CONNECTION_STATUS_LABELS: Record<ConnectionStatus, string> = {
  nao_configurado: 'Não configurado',
  configurado_sem_testar: 'Configurado, sem testar',
  testando: 'Testando…',
  conectado: 'Conectado',
  erro: 'Erro de conexão',
}

export interface ConnectionHealth {
  system: BridgeSystem
  status: ConnectionStatus
  detail: string
  lastTestAt: string | null
  simulated: boolean
}

export function baseUrlFor(config: BridgeConnectionConfig, system: BridgeSystem): string {
  if (system === 'gestao') return config.gestaoBaseUrl.trim()
  if (system === 'connect') return config.connectBaseUrl.trim()
  return ''
}

export function deriveConnectionHealth(
  config: BridgeConnectionConfig,
  system: BridgeSystem,
  lastTest?: ConnectionHealth | null,
): ConnectionHealth {
  if (lastTest && lastTest.system === system) return lastTest
  const url = baseUrlFor(config, system)
  if (!url)
    return {
      system,
      status: 'nao_configurado',
      detail: 'Sem URL base configurada. A ponte roda simulada e nada sai da máquina.',
      lastTestAt: null,
      simulated: true,
    }
  return {
    system,
    status: 'configurado_sem_testar',
    detail: `URL base salva (${config.environment}), ainda sem teste. Segredos vão em variáveis de ambiente/cofre, nunca nesta tela.`,
    lastTestAt: null,
    simulated: true,
  }
}

/**
 * Teste de conexão SIMULADO/local: valida formato da URL e o caminho da ponte,
 * sem chamar nenhum serviço real. Teste real só num backend, com URL e segredo
 * configurados pelo usuário (ver docs/MOVA_BRIDGE_GO_LIVE.md).
 */
export function testConnectionSimulated(
  config: BridgeConnectionConfig,
  system: BridgeSystem,
  now: Date = new Date(),
): ConnectionHealth {
  const url = baseUrlFor(config, system)
  if (!url)
    return {
      system,
      status: 'nao_configurado',
      detail: 'Informe a URL base para testar. Por enquanto, ponte simulada e nada sai da máquina.',
      lastTestAt: now.toISOString(),
      simulated: true,
    }
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return {
      system,
      status: 'erro',
      detail: 'URL base inválida. Use o endereço completo, ex.: https://gestao-dev.exemplo.com',
      lastTestAt: now.toISOString(),
      simulated: true,
    }
  }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost')
    return {
      system,
      status: 'erro',
      detail: 'URL base precisa ser HTTPS (exceto localhost em desenvolvimento).',
      lastTestAt: now.toISOString(),
      simulated: true,
    }
  return {
    system,
    status: 'conectado',
    detail:
      'Teste simulado/local aprovado: formato da URL e caminho da ponte ok. NENHUMA chamada real foi feita — conexão de verdade exige backend, segredo em ambiente/cofre e o outro produto expondo a API.',
    lastTestAt: now.toISOString(),
    simulated: true,
  }
}

export interface GoLiveChecklistItem {
  system: BridgeSystem | 'flow' | 'decisao'
  label: string
  done: boolean
  detail: string
}

/** Checklist honesto do que falta para ligar. `done` só onde o Flow já entregou localmente. */
export const GO_LIVE_CHECKLIST: GoLiveChecklistItem[] = [
  { system: 'flow', label: 'Envelope, idempotência, assinatura HMAC e fila com retry prontos e testados', done: true, detail: 'Camada de transporte local (0.13.0), adaptador simulado como padrão.' },
  { system: 'flow', label: 'Backend do Flow com caixa de eventos, fila e histórico por workspace', done: false, detail: 'Hoje tudo fica no navegador. Webhook real precisa de servidor recebendo.' },
  { system: 'flow', label: 'MOVA ID/login, permissões por produto e isolamento por empresa', done: false, detail: 'Sem login nesta versão.' },
  { system: 'gestao', label: 'Gestão expor webhooks/API de eventos em ambiente dev', done: false, detail: 'orcamento.aprovado, sem_resposta, agendamento, pagamento, estoque, prazo — fora da produção MOVESCOLAR/JCS.' },
  { system: 'gestao', label: 'Gestão expor API de ações com permissões por empresa/perfil', done: false, detail: 'Criar tarefa, orçamento rascunho, evento de agenda, atualizar status.' },
  { system: 'connect', label: 'Connect validar automação/envio em produção', done: false, detail: 'Agendamento, limites, falhas e reprocessamento ainda não validados.' },
  { system: 'connect', label: 'Connect expor eventos e ações, com LGPD/descadastramento auditável', done: false, detail: 'Novo lead, resposta, aniversário, campanha, e-mail falhou; mensagem, follow-up, registro.' },
  { system: 'decisao', label: 'Banco, hospedagem/domínio e teto de custo aprovados', done: false, detail: 'Nada pago sem aprovação do João; publicar só após testar em dev.' },
  { system: 'decisao', label: 'Segredos de integração criados no cofre/ambiente do servidor', done: false, detail: 'Nunca no chat, no repositório ou nesta tela.' },
]
