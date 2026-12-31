// MOVA Flow Bridge — backend real da Ponte MOVA no Cloudflare Workers + D1.
// Recebe webhooks do Gestão/Connect/genérico, valida, deduplica, roteia pelas
// regras, grava evento + ação na caixa de saída e entrega quando há destino
// configurado. Sem destino, a ação fica aguardando — nunca finge envio.

export const VERSION = '0.19.0-dev'
const MAX_BODY = 64 * 1024
// CORS fail-closed (Missao 8.1): origem de producao e so o site publicado;
// localhost/127.0.0.1 so com BRIDGE_ENVIRONMENT=dev explicito. Origens
// extras exigem allowlist explicita em BRIDGE_ALLOWED_ORIGINS (HTTPS, sem
// curinga); nada e refletido automaticamente.
const ALLOWED_ORIGINS = new Set(['https://mova-flow.pages.dev'])
const DEV_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
])
const CORS_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
const CORS_HEADERS = ['content-type', 'authorization', 'x-mova-signature', 'x-mova-timestamp', 'x-mova-test']
export const isDevEnvironment = (env) => String(env?.BRIDGE_ENVIRONMENT || '') === 'dev'
export function allowedOrigins(env) {
  const origins = new Set(ALLOWED_ORIGINS)
  if (isDevEnvironment(env)) for (const o of DEV_ORIGINS) origins.add(o)
  for (const raw of String(env?.BRIDGE_ALLOWED_ORIGINS || '').split(',')) {
    const origin = raw.trim().toLowerCase().replace(/\/$/, '')
    if (!origin || origin.includes('*')) continue
    let parsed
    try { parsed = new URL(origin) } catch { continue }
    const loopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]'
    if (parsed.origin !== origin) continue
    if (parsed.protocol === 'https:' && !loopback) origins.add(origin)
    else if (isDevEnvironment(env) && loopback && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) origins.add(origin)
  }
  return origins
}
export const isOriginAllowed = (env, origin) => Boolean(origin) && allowedOrigins(env).has(String(origin).toLowerCase())

export const EVENT_SOURCE = {
  'orcamento.aprovado': 'gestao',
  'orcamento.sem_resposta': 'gestao',
  'agendamento.criado': 'gestao',
  'pagamento.confirmado': 'gestao',
  'estoque.minimo': 'gestao',
  'prazo.vencendo': 'gestao',
  'contato.novo_lead': 'connect',
  'contato.respondeu': 'connect',
  'aniversario.hoje': 'connect',
  'campanha.resposta': 'connect',
  'email.falhou': 'connect',
  'webhook.recebido': 'generic',
}
export const ACTION_DESTINATION = {
  'connect.enviar_mensagem': 'connect',
  'connect.agendar_followup': 'connect',
  'connect.registrar_comunicacao': 'connect',
  'gestao.criar_tarefa': 'gestao',
  'gestao.criar_orcamento_rascunho': 'gestao',
  'gestao.registrar_evento_agenda': 'gestao',
  'gestao.atualizar_status': 'gestao',
  'generic.registrar_evento': 'generic',
}
const CONSENT_EVENTS = new Set(['contato.novo_lead', 'aniversario.hoje', 'campanha.resposta'])

export const DEFAULT_RULES = [
  { id: 'regra_gestao_orcamento_aprovado', name: 'Gestão → Connect: orçamento aprovado avisa o cliente', description: 'Orçamento aprovado no Gestão prepara a confirmação pelo Connect.', enabled: true, eventType: 'orcamento.aprovado', conditionPath: '', conditionOperator: 'gte', conditionValueText: '', actionId: 'connect.enviar_mensagem', actionValuesText: 'canal = email\nmodelo = orcamento_aprovado\nprioridade = alta' },
  { id: 'regra_gestao_orcamento_parado', name: 'Gestão → Connect: orçamento parado vira follow-up', description: 'Só roteia com 3 dias ou mais sem resposta.', enabled: true, eventType: 'orcamento.sem_resposta', conditionPath: 'dias_sem_resposta', conditionOperator: 'gte', conditionValueText: '3', actionId: 'connect.agendar_followup', actionValuesText: 'em_dias = 1\nresponsavel = vendas\nmotivo = orcamento_sem_resposta' },
  { id: 'regra_gestao_pagamento', name: 'Gestão → Connect: pagamento confirmado agradece', description: 'Pagamento baixado prepara confirmação pelo Connect.', enabled: true, eventType: 'pagamento.confirmado', conditionPath: '', conditionOperator: 'gte', conditionValueText: '', actionId: 'connect.registrar_comunicacao', actionValuesText: 'tipo = pagamento_confirmado\nresumo = agradecer_e_confirmar_recebimento' },
  { id: 'regra_connect_novo_lead', name: 'Connect → Gestão: novo lead vira orçamento rascunho', description: 'Lead com consentimento abre orçamento rascunho no Gestão.', enabled: true, eventType: 'contato.novo_lead', conditionPath: 'consentimento', conditionOperator: 'eq', conditionValueText: 'true', actionId: 'gestao.criar_orcamento_rascunho', actionValuesText: 'origem = connect\nstatus = rascunho\nresponsavel = vendas' },
  { id: 'regra_connect_respondeu', name: 'Connect → Gestão: cliente respondeu vira tarefa', description: 'Resposta do cliente vira tarefa de retorno no Gestão.', enabled: true, eventType: 'contato.respondeu', conditionPath: '', conditionOperator: 'gte', conditionValueText: '', actionId: 'gestao.criar_tarefa', actionValuesText: 'titulo = Retornar cliente que respondeu\nresponsavel = atendimento\nprioridade = alta' },
  { id: 'regra_connect_email_falhou', name: 'Connect → Gestão: e-mail falhou marca o cadastro', description: 'Falha de envio sinaliza o Gestão para corrigir o contato.', enabled: true, eventType: 'email.falhou', conditionPath: '', conditionOperator: 'gte', conditionValueText: '', actionId: 'gestao.atualizar_status', actionValuesText: 'novo_status = contato_revisar\norigem = connect_email_falhou' },
  { id: 'regra_generic_webhook', name: 'Genérico: webhook recebido só registra', description: 'Qualquer sistema externo entra pela mesma ponte.', enabled: false, eventType: 'webhook.recebido', conditionPath: '', conditionOperator: 'gte', conditionValueText: '', actionId: 'generic.registrar_evento', actionValuesText: 'registro = webhook_processado\nprioridade = normal' },
]

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS rules (workspace_id TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (workspace_id, id))`,
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, external_id TEXT NOT NULL, workspace_id TEXT NOT NULL,
    type TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL,
    payload_json TEXT NOT NULL, result_json TEXT, reason TEXT,
    rule_id TEXT, action_id TEXT, destination TEXT,
    test INTEGER NOT NULL DEFAULT 0, occurred_at TEXT, received_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY, action_id TEXT NOT NULL, destination TEXT NOT NULL,
    workspace_id TEXT NOT NULL, caused_by TEXT, rule_id TEXT, data_json TEXT NOT NULL,
    status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5,
    next_attempt_at TEXT, last_error TEXT, result_json TEXT,
    test INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    idempotency_key TEXT, claim_token TEXT, claim_expires_at TEXT)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_events_workspace_external ON events(workspace_id, external_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_idempotency ON outbox(idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_events_received ON events(received_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox(status, next_attempt_at)`,
  `CREATE TABLE IF NOT EXISTS mw_workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, owner_id TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'inicial', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS mw_members (workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, invited_at TEXT NOT NULL, PRIMARY KEY (workspace_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS mw_sessions (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, token_sha256 TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    bucket TEXT NOT NULL, ip_hash TEXT NOT NULL, window_start INTEGER NOT NULL,
    count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (bucket, ip_hash, window_start))`,
]

const rate = new Map()
// Rate-limit: contador atômico no D1 (compartilhado entre isolates do mesmo
// Worker), com fallback em memória só se o D1 falhar. O IP nunca é gravado em
// claro — só hash SHA-256 truncado. Não substitui rate limiting de borda da
// Cloudflare para abuso volumétrico/multi-tenant (decisão/custo à parte).
function rateLimitedMemory(request, bucket, limit, nowMs = Date.now()) {
  const ip = request.headers.get('cf-connecting-ip') || 'local'
  const minute = Math.floor(nowMs / 60000)
  const key = `${bucket}:${ip}:${minute}`
  const count = (rate.get(key) || 0) + 1
  rate.set(key, count)
  if (rate.size > 5000) {
    for (const k of rate.keys()) if (!k.endsWith(`:${minute}`)) rate.delete(k)
    if (rate.size > 10000) rate.clear()
  }
  return count > limit
}
export async function checkRateLimit(env, request, bucket, limit, nowMs = Date.now()) {
  const ip = request.headers.get('cf-connecting-ip') || 'local'
  const windowStart = Math.floor(nowMs / 60000) * 60
  try {
    const ipHash = (await sha256Hex(ip)).slice(0, 32)
    const row = await env.DB.prepare(
      `INSERT INTO rate_limits(bucket,ip_hash,window_start,count) VALUES(?,?,?,1)
       ON CONFLICT(bucket,ip_hash,window_start) DO UPDATE SET count=count+1 RETURNING count`,
    ).bind(bucket, ipHash, windowStart).first()
    return Number(row?.count || 0) > limit
  } catch {
    logEvent('rate_limit_fallback_memory', { bucket })
    return rateLimitedMemory(request, bucket, limit, nowMs)
  }
}
function tooMany(request, env) {
  return json(request, env, { ok: false, error: 'Muitas requisições. Tente de novo em 1 minuto.' }, 429, { 'retry-after': '60' })
}
// Log estruturado SEM segredo, payload, contato ou cabeçalho: só rota,
// status e código. Nunca logar corpo, assinatura ou chave.
export function logEvent(code, fields = {}) {
  console.log(JSON.stringify({ service: 'mova-flow-bridge', code, ...fields }))
}

export function corsHeaders(request, env) {
  const origin = request.headers.get('origin') || ''
  // Sem curinga: só origem da allowlist recebe ACAO + credenciais de sessão,
  // e o valor ecoado e exatamente a origem autorizada da requisicao.
  if (!isOriginAllowed(env, origin)) return { vary: 'origin' }
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': CORS_METHODS.join(','),
    'access-control-allow-headers': CORS_HEADERS.join(','),
    'access-control-max-age': '86400',
    vary: 'origin, access-control-request-method, access-control-request-headers',
  }
}
// Preflight restritivo: origem desconhecida, metodo fora da lista ou header
// nao permitido = 403 sem ACAO. Sem Origin nao e preflight de navegador.
export function preflightResponse(request, env) {
  const origin = request.headers.get('origin') || ''
  if (!origin) return new Response(null, { status: 204, headers: { vary: 'origin' } })
  const method = (request.headers.get('access-control-request-method') || '').toUpperCase()
  const headers = (request.headers.get('access-control-request-headers') || '')
    .split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
  const ok = isOriginAllowed(env, origin)
    && (!method || CORS_METHODS.includes(method))
    && headers.every((h) => CORS_HEADERS.includes(h))
  if (!ok) return new Response(null, { status: 403, headers: { vary: 'origin' } })
  return new Response(null, { status: 204, headers: corsHeaders(request, env) })
}
function json(request, env, body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
      'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      ...corsHeaders(request, env), ...extraHeaders,
    },
  })
}
const nowIso = () => new Date().toISOString()
const uid = (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`
const isRecord = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

export function parseScalar(text) {
  const t = String(text ?? '').trim()
  if (t === 'true') return true
  if (t === 'false') return false
  if (t !== '' && Number.isFinite(Number(t))) return Number(t)
  return t
}
export function parseKeyValues(text) {
  const values = {}
  for (const line of String(text || '').split('\n')) {
    const i = line.indexOf('=')
    if (i < 1) continue
    values[line.slice(0, i).trim()] = parseScalar(line.slice(i + 1))
  }
  return values
}
function getPath(source, path) {
  return path.split('.').reduce((v, k) => (v && typeof v === 'object' ? v[k] : undefined), source)
}
export function evaluateCondition(payload, rule) {
  const path = String(rule.conditionPath || '').trim()
  if (!path) return true
  const actual = getPath(payload, path)
  const expected = parseScalar(rule.conditionValueText)
  switch (rule.conditionOperator) {
    case 'eq': return actual === expected
    case 'neq': return actual !== expected
    case 'gt': return typeof actual === 'number' && typeof expected === 'number' && actual > expected
    case 'gte': return typeof actual === 'number' && typeof expected === 'number' && actual >= expected
    case 'lt': return typeof actual === 'number' && typeof expected === 'number' && actual < expected
    case 'lte': return typeof actual === 'number' && typeof expected === 'number' && actual <= expected
    case 'contains': return typeof actual === 'string' && typeof expected === 'string' && actual.includes(expected)
    case 'exists': return actual !== undefined && actual !== null
    default: return false
  }
}

export const WORKSPACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/
export function allowedWorkspaces(env) {
  return String(env?.BRIDGE_ALLOWED_WORKSPACES || '').split(',').map((w) => w.trim()).filter(Boolean)
}
// Fail-closed (P1 2026-12-15): allowlist vazia NÃO aceita qualquer workspace.
// Compatibilidade single-tenant legada só com opt-in explícito
// BRIDGE_ALLOW_ANY_WORKSPACE=1 (nunca em multi-empresa; registrar no deploy).
// Antes de qualquer redeploy, definir BRIDGE_ALLOWED_WORKSPACES com os
// workspaces reais — ver docs/P1_FLOW_PONTE_2026-12-15.md.
export function isWorkspaceAllowed(env, workspaceId) {
  const list = allowedWorkspaces(env)
  if (list.length > 0) return list.includes(workspaceId)
  return String(env?.BRIDGE_ALLOW_ANY_WORKSPACE || '') === '1'
}

// Vocabulário canônico ÚNICO Ponte↔Connect (contrato P1): a Ponte aceita
// sinônimos de entrada, mas só grava/atravessa a forma canônica que o
// Connect reconhece. Antes, "execução de contrato" virava
// execucao_de_contrato na Ponte e o Connect devolvia 422 permanente.
export const CANONICAL_LEGAL_BASES = new Set([
  'consentimento', 'execucao_contrato', 'procedimentos_preliminares_contrato',
  'obrigacao_legal', 'exercicio_direitos', 'legitimo_interesse',
  // Reconciliado do PR #4 (Missao 3): bases que so existiam na contrapartida.
  'protecao_da_vida', 'tutela_da_saude', 'protecao_do_credito',
])
const LEGAL_BASIS_ALIASES = new Map([
  ['execucao_de_contrato', 'execucao_contrato'],
  ['execucao_do_contrato', 'execucao_contrato'],
  ['procedimentos_preliminares', 'procedimentos_preliminares_contrato'],
  ['procedimentos_preliminares_ao_contrato', 'procedimentos_preliminares_contrato'],
  ['exercicio_regular_de_direitos', 'exercicio_direitos'],
  ['exercicio_regular_direitos', 'exercicio_direitos'],
  ['procedimentos_preliminares_relacionados_a_contrato', 'procedimentos_preliminares_contrato'],
  ['cumprimento_obrigacao_legal', 'obrigacao_legal'],
  ['cumprimento_de_obrigacao_legal', 'obrigacao_legal'],
])
export function normalizeLegalBasis(value) {
  const key = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/[\s-]+/g, '_').replace(/_+/g, '_')
  return LEGAL_BASIS_ALIASES.get(key) || key
}
export function isOptedOut(data) {
  return isRecord(data) && (data.descadastrado === true || data.opt_out === true
    || data.unsubscribed === true || data.bloqueado === true)
}
// Comunicação só com consentimento OU base legal canônica + finalidade.
// Descadastrado/bloqueado vence tudo, inclusive consentimento antigo.
export function hasCommunicationBasis(data) {
  if (!isRecord(data) || isOptedOut(data)) return false
  if (data.consentimento === true) return true
  const finalidade = typeof data.finalidade === 'string' ? data.finalidade.trim() : ''
  return CANONICAL_LEGAL_BASES.has(normalizeLegalBasis(data.base_legal)) && finalidade.length >= 3 && finalidade.length <= 160
}

// Minimização: só campos operacionais conhecidos atravessam/gravam.
// Contato, endereço e documento nunca entram no payload da ponte — quem
// resolve destinatário é o produto dono do contato (Connect/Gestão).
const PAYLOAD_ALLOWLIST = new Set([
  'cliente', 'nome', 'empresa', 'orcamento', 'orcamento_id', 'titulo', 'valor',
  'canal', 'modelo', 'prioridade', 'origem', 'interesse', 'tipo', 'tipo_data',
  'dias_sem_resposta', 'responsavel', 'motivo', 'forma_pagamento', 'prazo',
  'aprovacao_parcial', 'data', 'horario', 'servico', 'produto', 'estoque',
  'quantidade', 'minimo', 'agenda_id', 'pagamento_id', 'status', 'registro',
  'consentimento', 'base_legal', 'finalidade', 'test', 'simulated',
  'descadastrado', 'opt_out', 'unsubscribed', 'bloqueado', 'categoria', 'origem_consentimento',
  // Reconciliado do PR #4: metadados LGPD/orcamento que so atravessavam la.
  'prova_ref', 'consentimento_em', 'contato_id', 'total_original',
  'canal_aprovacao', 'prazo_entrega', 'teste_sem_cliente_real',
])
export function minimizePayload(data) {
  const out = {}
  if (!isRecord(data)) return out
  for (const [key, value] of Object.entries(data)) {
    if (!PAYLOAD_ALLOWLIST.has(key)) continue
    if (typeof value === 'string') out[key] = value.slice(0, 500)
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value
    else if (typeof value === 'boolean' || value === null) out[key] = value
  }
  // Contrato canônico: base legal sempre na forma que o Connect reconhece;
  // descadastro em qualquer sinônimo vira descadastrado=true (nunca some).
  if (typeof out.base_legal === 'string') out.base_legal = normalizeLegalBasis(out.base_legal)
  if (isOptedOut(data)) out.descadastrado = true
  return out
}

// Origem explicita (Missao 4): o envelope validado e o UNICO responsavel
// pela origem. Antes, o Connect derivava a origem LGPD do prefixo `gestao_`
// do id do evento — renomear o padrao de id quebrava em silencio (FAIL do
// integrado da Missao 3). Agora: `source` do envelope (conferido contra o
// catalogo de tipos E contra a rota /webhooks/:source, sob HMAC) e injetado
// como `data.origem`; `data.origem`/`data.source` divergente e REJEITADO
// (fail-closed, anti-spoofing), nunca sobrescrito em silencio. Detalhe de
// captacao (ex.: formulario) vai em `origem_consentimento`, nao em `origem`.
// O formato do id fica livre: nenhum prefixo e exigido nem interpretado.
export const ENVELOPE_SOURCES = new Set(['gestao', 'connect', 'generic'])
export function normalizeOrigin(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/[\s-]+/g, '_')
}
export function declaredOriginConflicts(data, source) {
  if (!isRecord(data)) return null
  for (const field of ['origem', 'source']) {
    const declared = data[field]
    if (declared === undefined || declared === null || declared === '') continue
    if (typeof declared !== 'string' || normalizeOrigin(declared) !== source) return field
  }
  return null
}
export function applyValidatedOrigin(data, source) {
  const out = isRecord(data) ? { ...data } : {}
  out.origem = source
  return out
}

export function retentionDays(env, test = false) {
  const raw = test ? env?.BRIDGE_TEST_RETENTION_DAYS : env?.BRIDGE_RETENTION_DAYS
  const fallback = test ? 7 : 90
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return fallback
  if (n === 0) return 0 // 0 = retenção desligada, decisão explícita do dono
  return Math.min(3650, Math.max(1, Math.floor(n)))
}

export function validateEnvelope(input, expectedSource) {
  const errors = []
  if (!isRecord(input)) return { ok: false, errors: ['Envelope precisa ser um objeto JSON.'] }
  if (input.version !== 1) errors.push(`Versão do envelope não suportada: ${String(input.version)} (esperado 1).`)
  if (typeof input.id !== 'string' || !input.id.trim() || input.id.trim().length > 200) errors.push('Envelope sem id válido do evento (idempotência obrigatória, até 200 caracteres).')
  const source = EVENT_SOURCE[input.type]
  if (!source) errors.push(`Tipo de evento fora do catálogo da ponte: ${String(input.type)}.`)
  if (!['gestao', 'connect', 'generic'].includes(input.source)) errors.push(`Origem inválida: ${String(input.source)}.`)
  else if (source && source !== input.source) errors.push(`Origem ${input.source} não combina com o evento ${input.type}, que é do ${source}.`)
  if (expectedSource && input.source !== expectedSource) errors.push(`Este endereço só aceita eventos de ${expectedSource}.`)
  if (typeof input.workspaceId !== 'string' || !WORKSPACE_ID_RE.test(input.workspaceId.trim())) errors.push('Envelope com workspaceId inválido (2-64 caracteres: letras, números, ponto, hífen ou underline).')
  if (typeof input.occurredAt !== 'string' || Number.isNaN(Date.parse(input.occurredAt))) errors.push('Envelope com occurredAt inválido (ISO 8601).')
  if (!isRecord(input.data)) errors.push('Envelope sem data (objeto).')
  else if (ENVELOPE_SOURCES.has(input.source)) {
    const conflict = declaredOriginConflicts(input.data, input.source)
    if (conflict) errors.push(`data.${conflict} diverge da origem validada do envelope (${input.source}); a origem e responsabilidade unica do envelope — remova data.${conflict} ou use origem_consentimento para o detalhe de captacao.`)
  }
  if (errors.length) return { ok: false, errors }
  return { ok: true, envelope: { version: 1, id: input.id.trim(), type: input.type, source: input.source, workspaceId: input.workspaceId.trim(), occurredAt: input.occurredAt, data: input.data, simulated: input.simulated === true } }
}

function toHex(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('') }
function fromB64(s) { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) }
function toB64(bytes) { return btoa(String.fromCharCode(...bytes)) }
export function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(String(a)); const y = new TextEncoder().encode(String(b))
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0)
  return diff === 0
}
async function sha256Hex(text) {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}
export async function signPayload(secret, timestamp, rawBody) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return `sha256=${toHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${rawBody}`)))}`
}
export async function verifySignature(secret, timestamp, rawBody, signature, now = new Date()) {
  if (!secret) return { ok: false, reason: 'Segredo de assinatura não configurado para esta origem.' }
  if (!Number.isFinite(timestamp)) return { ok: false, reason: 'Timestamp da assinatura inválido.' }
  if (Math.abs(Math.floor(now.getTime() / 1000) - timestamp) > 300) return { ok: false, reason: 'Assinatura fora da janela de 300s (replay ou relógio).' }
  const expected = await signPayload(secret, timestamp, rawBody)
  return timingSafeEqual(expected, String(signature || '').trim())
    ? { ok: true }
    : { ok: false, reason: 'Assinatura HMAC não confere.' }
}

async function masterKey(env) {
  if (!env.BRIDGE_MASTER_KEY) throw new Error('BRIDGE_MASTER_KEY não configurada no Worker.')
  return crypto.subtle.importKey('raw', fromB64(env.BRIDGE_MASTER_KEY), 'AES-GCM', false, ['encrypt', 'decrypt'])
}
async function encryptSecret(env, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await masterKey(env), new TextEncoder().encode(plain))
  return `v1.${toB64(iv)}.${toB64(new Uint8Array(cipher))}`
}
async function decryptSecret(env, stored) {
  if (!stored) return ''
  const [, iv, data] = stored.split('.')
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await masterKey(env), fromB64(data))
  return new TextDecoder().decode(plain)
}

let schemaReadyFor = null
async function ensureSchema(env) {
  if (schemaReadyFor === env.DB) return
  await env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)))
  // Colunas aditivas para D1 já existente (produção): sem apagar/alterar dado.
  for (const sql of [
    'ALTER TABLE outbox ADD COLUMN idempotency_key TEXT',
    'ALTER TABLE outbox ADD COLUMN claim_token TEXT',
    'ALTER TABLE outbox ADD COLUMN claim_expires_at TEXT',
  ]) {
    try { await env.DB.prepare(sql).run() } catch { /* coluna já existe */ }
  }
  for (const sql of [
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_events_workspace_external ON events(workspace_id, external_id)',
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_idempotency ON outbox(idempotency_key)',
  ]) {
    try { await env.DB.prepare(sql).run() } catch { /* índice já existe/legado mais estrito */ }
  }
  // Missão 10: regras são por empresa. Migra tabela legada (id global) para
  // chave composta, atribuindo linhas antigas ao workspace legado explícito.
  try {
    const table = await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='rules'").first()
    if (table?.sql && !table.sql.includes('workspace_id')) {
      const legacyWorkspace = legacyWorkspaceId(env)
      await env.DB.batch([
        env.DB.prepare('CREATE TABLE rules_missao10 (workspace_id TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (workspace_id, id))'),
        env.DB.prepare('INSERT OR IGNORE INTO rules_missao10 (workspace_id,id,json,updated_at) SELECT ?,id,json,updated_at FROM rules').bind(legacyWorkspace),
        env.DB.prepare('DROP TABLE rules'),
        env.DB.prepare('ALTER TABLE rules_missao10 RENAME TO rules'),
      ])
    }
  } catch { /* D1 sem sqlite_master acessível: schema novo já nasce composto */ }
  schemaReadyFor = env.DB
}

// Retenção configurável: apaga só registros terminais/teste vencidos.
// Nunca apaga pendente/entregando/aguardando — fila viva é preservada.
export async function purgeExpired(env, now = new Date(), { dryRun = false, workspaceId = '' } = {}) {
  const cut = (days) => new Date(now.getTime() - days * 86400000).toISOString()
  const testDays = retentionDays(env, true)
  const days = retentionDays(env, false)
  // Só terminal/teste vencido; fila viva (pendente/entregando/aguardando_*)
  // nunca sai. dryRun conta sem apagar (conferência antes de executar).
  const plan = []
  const scope = workspaceId ? ' AND workspace_id=?' : ''
  const scopeParams = workspaceId ? [workspaceId] : []
  if (testDays > 0) {
    plan.push(['outbox', `test=1 AND status IN ('confirmada','falhou','aguardando_destino') AND updated_at<?${scope}`, cut(testDays)])
    plan.push(['events', `test=1 AND received_at<?${scope}`, cut(testDays)])
  }
  if (days > 0) {
    plan.push(['outbox', `test=0 AND status IN ('confirmada','falhou') AND updated_at<?${scope}`, cut(days)])
    plan.push(['events', `test=0 AND status IN ('executado','ignorado','bloqueado_sem_consentimento','rejeitado','falhou_entrega') AND received_at<?${scope}`, cut(days)])
  }
  let deletedEvents = 0; let deletedOutbox = 0
  for (const [table, where, cutoff] of plan) {
    if (dryRun) {
      const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).bind(cutoff, ...scopeParams).first()
      if (table === 'events') deletedEvents += row?.n || 0; else deletedOutbox += row?.n || 0
    } else {
      // Lotes de 1000 para não travar o D1 num expurgo grande.
      for (;;) {
        const res = await env.DB.prepare(
          `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${where} LIMIT 1000)`,
        ).bind(cutoff, ...scopeParams).run()
        const n = res.meta?.changes || 0
        if (table === 'events') deletedEvents += n; else deletedOutbox += n
        if (n < 1000) break
      }
    }
  }
  if (!dryRun) {
    try {
      await env.DB.prepare('DELETE FROM rate_limits WHERE window_start<?')
        .bind(Math.floor(now.getTime() / 1000) - 3600).run()
    } catch { /* tabela pode não existir em D1 legado */ }
  }
  if (!dryRun && (deletedEvents || deletedOutbox)) logEvent('retention_purge', { deletedEvents, deletedOutbox })
  return { deletedEvents, deletedOutbox, retentionDays: days, testRetentionDays: testDays, dryRun }
}
async function getSetting(env, key) {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first()
  return row ? row.value : null
}
async function setSetting(env, key, value) {
  await env.DB.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at')
    .bind(key, value, nowIso()).run()
}
async function deleteSetting(env, key) {
  await env.DB.prepare('DELETE FROM settings WHERE key=?').bind(key).run()
}
export const legacyAdminEnabled = (env) => String(env?.BRIDGE_LEGACY_ADMIN_KEY || '') === '1'
export function legacyWorkspaceId(env) {
  const configured = String(env?.BRIDGE_LEGACY_WORKSPACE_ID || '').trim()
  if (WORKSPACE_ID_RE.test(configured)) return configured
  return allowedWorkspaces(env)[0] || 'empresa_teste'
}
const tenantSettingKey = (workspaceId, key) => `ws:${workspaceId}:${key}`
async function loadRules(env, workspaceId) {
  const ws = workspaceId || legacyWorkspaceId(env)
  let { results } = await env.DB.prepare('SELECT json FROM rules WHERE workspace_id=? ORDER BY id').bind(ws).all()
  if (!results.length) {
    const now = nowIso()
    await env.DB.batch(DEFAULT_RULES.map((r) => env.DB.prepare(
      'INSERT OR IGNORE INTO rules (workspace_id,id,json,updated_at) VALUES (?,?,?,?)',
    ).bind(ws, r.id, JSON.stringify(r), now)))
    results = (await env.DB.prepare('SELECT json FROM rules WHERE workspace_id=? ORDER BY id').bind(ws).all()).results
  }
  return results.map((r) => JSON.parse(r.json))
}
function bearerOrCookieToken(request) {
  const auth = request.headers.get('authorization') || ''
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim()
  const cookie = request.headers.get('cookie') || ''
  const match = cookie.match(/(?:^|;\s*)mova_flow_session=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}
export async function adminContext(request, env) {
  const token = bearerOrCookieToken(request)
  if (token) {
    try {
      const row = await env.DB.prepare(
        `SELECT s.workspace_id,s.user_id,s.expires_at,s.revoked_at,m.role
         FROM mw_sessions s JOIN mw_members m
           ON m.workspace_id=s.workspace_id AND m.user_id=s.user_id
         WHERE s.token_sha256=?`,
      ).bind(await sha256Hex(token)).first()
      if (row && !row.revoked_at && Date.parse(row.expires_at) > Date.now()
        && ['owner', 'admin', 'editor', 'viewer'].includes(row.role)) {
        return { workspaceId: row.workspace_id, userId: row.user_id, role: row.role, via: 'session' }
      }
    } catch { /* tabelas de sessão ausentes em D1 legado: cai no legado gated */ }
  }
  if (!legacyAdminEnabled(env) || !token) return null
  const hash = await getSetting(env, 'admin_key_hash')
  if (!hash || !timingSafeEqual(await sha256Hex(token), hash)) return null
  return { workspaceId: legacyWorkspaceId(env), userId: 'legacy-admin', role: 'owner', via: 'legacy-dev' }
}
async function isAdmin(request, env) { return Boolean(await adminContext(request, env)) }
const canAdminister = (ctx) => ctx && ['owner', 'admin'].includes(ctx.role)
const canOperate = (ctx) => ctx && ['owner', 'admin', 'editor'].includes(ctx.role)
async function readBody(request) {
  const text = await request.text()
  if (new TextEncoder().encode(text).length > MAX_BODY) throw Object.assign(new Error('Corpo maior que 64 KB.'), { status: 413 })
  return text
}
function parseJson(text) {
  try { return JSON.parse(text || '{}') } catch { throw Object.assign(new Error('JSON inválido.'), { status: 400 }) }
}
export function computeBackoffMs(attempt) {
  return Math.min(5000 * 3 ** Math.max(0, attempt - 1), 5 * 60_000)
}

// Separação estrita dev x produção:
// - ação de teste (simulated/test) só entrega ao destino DEV de bindings;
// - ação real entrega ao destino de produção configurado pela tela (D1) ou,
//   sem ele, ao fallback PROD de bindings/secrets do próprio Worker (deploy
//   aprovado pelo dono da conta, sem exigir a chave do navegador).
// Ação real nunca cai no destino dev, e teste nunca cai em produção.
// --- SSRF / DNS rebinding (Missao 8.1, fail-closed) ---
// Worker nao resolve DNS de forma confiavel antes do fetch, entao a defesa e
// em camadas: (1) URL validada na config E de novo na entrega, com loopback
// so em dev explicito (BRIDGE_ENVIRONMENT=dev); (2) redirect manual (3xx nao
// e seguido, logo nao ha destino pos-redirect para revalidar — a resposta
// 3xx vira falha permanente); (3) allowlist de hosts de destino
// (BRIDGE_ALLOWED_DESTINATION_HOSTS) OBRIGATORIA para qualquer host sem
// service binding, em dev e fora dele — sem allowlist, nada entrega;
// (4) service bindings Worker->Worker preferidos (sem DNS publico).
// Limite honesto: hostname da allowlist que resolva (DNS rebinding) para IP
// privado nao e detectavel dentro do Worker; a mitigacao real e allowlist
// curta de hosts conhecidos + service binding. Nao e prova de infra.
export function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '')
  const bare = host.replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return true
  if (host === 'metadata.google.internal' || /\.(local|internal|home|lan|intranet|corp)$/.test(host)) return true
  const v4 = bare.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19))
      || (a === 192 && b === 0) || a >= 224
  }
  if (bare.includes(':')) {
    const mappedHex = bare.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
    const mappedV4 = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1]
      || (mappedHex ? [parseInt(mappedHex[1], 16) >> 8, parseInt(mappedHex[1], 16) & 255, parseInt(mappedHex[2], 16) >> 8, parseInt(mappedHex[2], 16) & 255].join('.') : '')
    if (mappedV4) return isPrivateHost(mappedV4)
    return bare === '::1' || bare === '::' || /^fe[89ab][0-9a-f]:/.test(bare)
      || /^f[cd][0-9a-f]{2}:/.test(bare) || /^ff[0-9a-f]{2}:/.test(bare)
      || bare.startsWith('2001:db8:') || bare.startsWith('64:ff9b:') && isPrivateHost(bare.slice(8))
  }
  return false
}
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
export function validateDestinationUrl(value, env = {}) {
  let parsed
  try { parsed = new URL(String(value || '')) } catch { return { ok: false, error: 'URL inválida.' } }
  // Hostname normalizado: minusculas, sem ponto final. O parser WHATWG ja
  // normaliza formas numericas (0x7f000001, 2130706433, 0177.0.0.1) para
  // IPv4 pontuado e IDN para punycode; o que sobrar ambiguo e recusado.
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (!host || /[\s_%]/.test(host)) return { ok: false, error: 'Hostname inválido ou ambíguo.' }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return { ok: false, error: 'URL com credencial/query/fragmento.' }
  if (LOOPBACK_HOSTS.has(host) || host.endsWith('.localhost')) {
    // Loopback so em desenvolvimento explicito; fora de dev, recusado
    // mesmo com allowlist (allowlist nao libera servico interno).
    if (!isDevEnvironment(env)) return { ok: false, error: 'Destino loopback recusado fora de dev (SSRF).' }
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? { ok: true, url: parsed, host, localhost: true } : { ok: false, error: 'Protocolo inválido.' }
  }
  if (parsed.protocol !== 'https:') return { ok: false, error: 'Destino precisa ser HTTPS.' }
  if (parsed.port && parsed.port !== '443') return { ok: false, error: 'Porta de destino recusada (só 443 fora de dev).' }
  if (isPrivateHost(host)) return { ok: false, error: 'Destino privado/metadata recusado (SSRF).' }
  // Hostname publico precisa ser FQDN de rotulos validos (sem rotulo unico,
  // sem hifen nas bordas); IP publico literal continua sujeito a allowlist.
  const isIpLiteral = /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')
  if (!isIpLiteral && !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) {
    return { ok: false, error: 'Hostname inválido ou ambíguo.' }
  }
  return { ok: true, url: parsed, host, localhost: false }
}
export const SERVICE_BINDING_HOSTS = new Set([
  'mova-connect.jotav031501.workers.dev',
  'mova-connect-bridge-dev.jotav031501.workers.dev',
  'mova-gestao-bridge-dev.jotav031501.workers.dev',
])
export function allowedDestinationHosts(env) {
  return String(env?.BRIDGE_ALLOWED_DESTINATION_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
}
export function isDestinationHostAllowed(env, host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '')
  if (!h) return false
  if (SERVICE_BINDING_HOSTS.has(h)) return true
  if (LOOPBACK_HOSTS.has(h) || h.endsWith('.localhost')) return isDevEnvironment(env)
  if (isPrivateHost(h)) return false
  const list = allowedDestinationHosts(env)
  // Fail-closed (Missao 8.1): sem allowlist explicita nenhum host publico
  // entrega, em dev ou producao. Curinga *.dominio so vale se escrito na
  // allowlist pelo operador e nao casa o dominio pelado.
  if (list.length === 0) return false
  return list.includes(h) || list.some((p) => p.startsWith('*.') && h.endsWith(p.slice(1)) && h !== p.slice(2))
}

export async function destinationConfig(env, destination, { test = false, workspaceId = '' } = {}) {
  const suffix = destination.toUpperCase()
  const tenant = workspaceId && workspaceId !== legacyWorkspaceId(env)
  if (test) {
    const devUrl = tenant ? '' : (env[`DEV_DESTINATION_URL_${suffix}`] || '')
    return {
      url: String(devUrl).replace(/\/$/, ''),
      secret: tenant ? '' : (env[`DEV_DESTINATION_SECRET_${suffix}`] || ''),
      dev: Boolean(devUrl),
      production: false,
    }
  }
  const url = (await getSetting(env, tenantSettingKey(workspaceId || legacyWorkspaceId(env), `destination_url_${destination}`)))
    || (!tenant ? await getSetting(env, `destination_url_${destination}`) : '') || ''
  if (url) {
    const encrypted = await getSetting(env, tenantSettingKey(workspaceId || legacyWorkspaceId(env), `destination_secret_${destination}`))
      || (!tenant ? await getSetting(env, `destination_secret_${destination}`) : null)
    return {
      url: url.replace(/\/$/, ''),
      secret: encrypted ? await decryptSecret(env, encrypted) : '',
      dev: false,
      production: true,
    }
  }
  const prodUrl = tenant ? '' : (env[`PROD_DESTINATION_URL_${suffix}`] || '')
  return {
    url: String(prodUrl).replace(/\/$/, ''),
    secret: tenant ? '' : (env[`PROD_DESTINATION_SECRET_${suffix}`] || ''),
    dev: false,
    production: Boolean(prodUrl),
  }
}
export async function webhookSecrets(env, source, workspaceId = '') {
  const tenant = workspaceId && workspaceId !== legacyWorkspaceId(env)
  const encrypted = await getSetting(env, tenantSettingKey(workspaceId || legacyWorkspaceId(env), `webhook_secret_${source}`))
    || (!tenant ? await getSetting(env, `webhook_secret_${source}`) : null)
  const suffix = source.toUpperCase()
  return {
    screen: encrypted ? await decryptSecret(env, encrypted) : '',
    prod: tenant ? '' : (env[`PROD_WEBHOOK_SECRET_${suffix}`] || ''),
    dev: tenant ? '' : (env[`DEV_WEBHOOK_SECRET_${suffix}`] || ''),
  }
}
export async function webhookSecret(env, source, workspaceId = '') {
  const secrets = await webhookSecrets(env, source, workspaceId)
  return secrets.screen || secrets.prod || secrets.dev
}

// Le e descarta no maximo `limit` bytes do corpo; cancela o resto.
export async function consumeLimitedBody(response, limit = 64 * 1024) {
  if (!response?.body?.getReader) { await response?.text?.().catch(() => {}); return 0 }
  const reader = response.body.getReader()
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value?.byteLength || 0
      if (total > limit) { await reader.cancel().catch(() => {}); break }
    }
  } finally { reader.releaseLock?.() }
  return total
}

export async function attemptDelivery(env, action, fetchFn = fetch) {
  // Claim atômico: só quem grava o token entrega. Dois crons/retrys ao mesmo
  // tempo não duplicam a entrega; claim vencido (processo morreu) libera.
  const claimToken = uid('claim')
  const claimNow = nowIso()
  const claimExpires = new Date(Date.now() + 60000).toISOString()
  const claimed = await env.DB.prepare(
    `UPDATE outbox SET status='entregando',claim_token=?,claim_expires_at=?,updated_at=?
     WHERE id=? AND (status IN ('pendente','aguardando_retry','aguardando_destino')
       OR (status='entregando' AND claim_expires_at IS NOT NULL AND claim_expires_at<=?))`,
  ).bind(claimToken, claimExpires, claimNow, action.id, claimNow).run()
  if (!claimed.meta?.changes) return 'em_entrega'
  const finish = async (sql, ...params) => {
    await env.DB.prepare(`${sql} WHERE id=? AND claim_token=?`).bind(...params, action.id, claimToken).run()
  }
  const now = nowIso()
  const { url, secret, dev } = await destinationConfig(env, action.destination, { test: Boolean(action.test), workspaceId: action.workspace_id })
  if ((action.test && !dev) || !url) {
    await finish("UPDATE outbox SET status='aguardando_destino',claim_token=NULL,claim_expires_at=NULL,last_error=?,updated_at=?",
      action.test && !dev
        ? 'Evento de teste: ação registrada, sem entrega a destino real (só destino dev recebe teste).'
        : 'Destino ainda não configurado: ação aguardando, nada foi enviado.', now)
    return 'aguardando_destino'
  }
  const destCheck = validateDestinationUrl(url, env)
  if (!destCheck.ok || !isDestinationHostAllowed(env, destCheck.host)) {
    await finish("UPDATE outbox SET status='falhou',last_error=?,claim_token=NULL,claim_expires_at=NULL,updated_at=?",
      'Destino recusado pela política SSRF/allowlist; nada foi entregue.', nowIso())
    logEvent('delivery_destination_refused', { destination: action.destination, test: Boolean(action.test) })
    return 'falhou'
  }
  const attempts = action.attempts + 1
  const deliveryData = JSON.parse(action.data_json)
  let causedBySource = null
  if (isRecord(deliveryData) && action.caused_by) {
    // Acao legada (outbox anterior a injecao) ou origem divergente gravada:
    // a origem do evento registrado (envelope validado) e a autoridade.
    try {
      const originRow = await env.DB.prepare(
        'SELECT source FROM events WHERE workspace_id=? AND external_id=?',
      ).bind(action.workspace_id, action.caused_by).first()
      if (originRow && ENVELOPE_SOURCES.has(originRow.source)) {
        deliveryData.origem = originRow.source
        causedBySource = originRow.source
        if (isRecord(deliveryData.evento)) deliveryData.evento = { ...deliveryData.evento, origem: originRow.source }
      }
    } catch { /* sem evento registrado: entrega como gravado */ }
  }
  const body = JSON.stringify({
    id: action.id, type: action.action_id, workspaceId: action.workspace_id,
    causedByEventId: action.caused_by, causedBySource, ruleId: action.rule_id,
    data: deliveryData, simulated: Boolean(action.test), test: Boolean(action.test),
  })
  const headers = { 'content-type': 'application/json' }
  if (secret) {
    const ts = Math.floor(Date.now() / 1000)
    headers['x-mova-timestamp'] = String(ts)
    headers['x-mova-signature'] = await signPayload(secret, ts, body)
  }
  try {
    const host = new URL(url).hostname
    const serviceBinding =
      host === 'mova-connect.jotav031501.workers.dev' ? env.CONNECT_SERVICE
      : host === 'mova-connect-bridge-dev.jotav031501.workers.dev' ? env.CONNECT_DEV_SERVICE
      : host === 'mova-gestao-bridge-dev.jotav031501.workers.dev' ? env.GESTAO_DEV_SERVICE
      : null
    const response = serviceBinding
      ? await serviceBinding.fetch(`${url}/bridge/actions`, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000), redirect: 'manual' })
      : await fetchFn(`${url}/bridge/actions`, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000), redirect: 'manual' })
    // Corpo da resposta descartado com limite: destino hostil nao segura
    // memoria/tempo com payload infinito (timeout de 10s ja aplicado).
    await consumeLimitedBody(response).catch(() => {})
    if (response.ok) {
      // Só o status HTTP fica gravado — corpo da resposta pode conter dado
      // pessoal e não é necessário para auditar a entrega.
      await finish("UPDATE outbox SET status='confirmada',attempts=?,next_attempt_at=NULL,last_error=NULL,result_json=?,claim_token=NULL,claim_expires_at=NULL,updated_at=?",
        attempts, JSON.stringify({ httpStatus: response.status }), nowIso())
      await env.DB.prepare("UPDATE events SET status='executado' WHERE workspace_id=? AND external_id=? AND status='roteado'")
        .bind(action.workspace_id, action.caused_by).run().catch(() => {})
      logEvent('delivery_confirmed', { destination: action.destination, test: Boolean(action.test) })
      return 'confirmada'
    }
    const permanent = [400, 401, 403, 422].includes(response.status) || (response.status >= 300 && response.status < 400)
    const failed = permanent || attempts >= action.max_attempts
    await finish('UPDATE outbox SET status=?,attempts=?,next_attempt_at=?,last_error=?,claim_token=NULL,claim_expires_at=NULL,updated_at=?',
      failed ? 'falhou' : 'aguardando_retry', attempts,
      failed ? null : new Date(Date.now() + computeBackoffMs(attempts)).toISOString(),
      `Destino respondeu HTTP ${response.status}.`, nowIso())
    logEvent('delivery_failed', { destination: action.destination, httpStatus: response.status, test: Boolean(action.test) })
    return failed ? 'falhou' : 'aguardando_retry'
  } catch {
    const failed = attempts >= action.max_attempts
    await finish('UPDATE outbox SET status=?,attempts=?,next_attempt_at=?,last_error=?,claim_token=NULL,claim_expires_at=NULL,updated_at=?',
      failed ? 'falhou' : 'aguardando_retry', attempts,
      failed ? null : new Date(Date.now() + computeBackoffMs(attempts)).toISOString(),
      'Falha de rede ao entregar ao destino.', nowIso())
    logEvent('delivery_network_error', { destination: action.destination, test: Boolean(action.test) })
    return failed ? 'falhou' : 'aguardando_retry'
  }
}

async function processDue(env, workspaceId = '') {
  const { results } = await env.DB.prepare(
    "SELECT * FROM outbox WHERE (status IN ('pendente','aguardando_retry','aguardando_destino') AND (next_attempt_at IS NULL OR next_attempt_at<=?)) OR (status='entregando' AND claim_expires_at IS NOT NULL AND claim_expires_at<=?) ORDER BY created_at LIMIT 50",
  ).bind(nowIso(), nowIso()).all()
  let processed = 0
  for (const action of results) {
    const { url, dev } = await destinationConfig(env, action.destination, { test: Boolean(action.test), workspaceId: action.workspace_id })
    if (!url || (action.test && !dev)) continue
    await attemptDelivery(env, action)
    processed++
  }
  return processed
}

function eventRow(row) {
  return {
    id: row.id, externalId: row.external_id, workspaceId: row.workspace_id, type: row.type,
    source: row.source, status: row.status, payload: JSON.parse(row.payload_json),
    result: row.result_json ? JSON.parse(row.result_json) : null, reason: row.reason,
    ruleId: row.rule_id, actionId: row.action_id, destination: row.destination,
    test: row.test === 1, occurredAt: row.occurred_at, receivedAt: row.received_at,
  }
}
function outboxRow(row) {
  return {
    id: row.id, actionId: row.action_id, destination: row.destination, workspaceId: row.workspace_id,
    causedByEventId: row.caused_by, ruleId: row.rule_id, data: JSON.parse(row.data_json),
    status: row.status, attempts: row.attempts, maxAttempts: row.max_attempts,
    nextAttemptAt: row.next_attempt_at, lastError: row.last_error,
    result: row.result_json ? JSON.parse(row.result_json) : null,
    test: row.test === 1, createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

async function handleWebhook(request, env, source) {
  if (await checkRateLimit(env, request, 'webhook', 120)) return tooMany(request, env)
  const raw = await readBody(request)
  const input = parseJson(raw)
  const testMode = request.headers.get('x-mova-test') === '1' || input.simulated === true
  const ctx = testMode ? await adminContext(request, env) : null
  if (testMode && ctx && (ctx.via === 'legacy-dev' || ctx.workspaceId === input.workspaceId)) {
    // Teste pela tela Ponte MOVA com sessão da empresa (ou legado dev gated).
  } else {
    // Evento assinado pelo emissor. Teste aceita segredo dev (ou o da tela);
    // evento real aceita segredo de produção (tela ou PROD_*), nunca o dev.
    const secrets = await webhookSecrets(env, source, typeof input.workspaceId === 'string' ? input.workspaceId : '')
    const candidates = testMode
      ? [secrets.dev, secrets.screen]
      : [secrets.screen, secrets.prod]
    let check = { ok: false, reason: 'Segredo de assinatura não configurado para esta origem.' }
    for (const secret of [...new Set(candidates.filter(Boolean))]) {
      check = await verifySignature(secret, Number(request.headers.get('x-mova-timestamp')), raw, request.headers.get('x-mova-signature') || '')
      if (check.ok) break
    }
    if (!check.ok) {
      return json(request, env, { ok: false, error: testMode
        ? 'Modo de teste exige sessão da empresa ou assinatura válida do emissor dev.'
        : check.reason }, 401)
    }
  }

  const validation = validateEnvelope(input, source)
  if (!validation.ok) {
    // Rejeitado também fica registrado quando dá para identificar o evento.
    if (isRecord(input) && typeof input.id === 'string' && input.id.trim()) {
      await env.DB.prepare(`INSERT OR IGNORE INTO events
        (id,external_id,workspace_id,type,source,status,payload_json,result_json,reason,rule_id,action_id,destination,test,occurred_at,received_at)
        VALUES (?,?,?,?,?,'rejeitado',?,NULL,?,NULL,NULL,NULL,?,?,?)`)
        .bind(uid('evento'), input.id.trim(), String(input.workspaceId || 'desconhecido'),
          EVENT_SOURCE[input.type] ? input.type : 'webhook.recebido', source,
          JSON.stringify(minimizePayload(input.data)),
          `Envelope rejeitado: ${validation.errors.join(' ')}`, testMode ? 1 : 0,
          typeof input.occurredAt === 'string' ? input.occurredAt : null, nowIso()).run()
    }
    return json(request, env, { ok: false, error: validation.errors.join(' '), errors: validation.errors }, 400)
  }

  const envelope = validation.envelope
  if (!isWorkspaceAllowed(env, envelope.workspaceId)) {
    logEvent('workspace_not_allowed', { source: envelope.source, type: envelope.type })
    return json(request, env, { ok: false, error: 'Workspace não autorizado nesta ponte.' }, 403)
  }
  envelope.data = applyValidatedOrigin(minimizePayload(envelope.data), envelope.source)
  const existing = await env.DB.prepare('SELECT * FROM events WHERE workspace_id=? AND external_id=?').bind(envelope.workspaceId, envelope.id).first()
  if (existing) {
    return json(request, env, { ok: true, duplicate: true, event: eventRow(existing), message: 'Evento duplicado ignorado por idempotência; não executou de novo.' }, 200)
  }

  const rules = await loadRules(env, envelope.workspaceId)
  const forEvent = rules.filter((r) => r.eventType === envelope.type)
  const enabled = forEvent.filter((r) => r.enabled)
  const rule = enabled.find((r) => evaluateCondition(envelope.data, r)) || null
  const eventId = uid('evento')
  const receivedAt = nowIso()
  const consentGiven = hasCommunicationBasis(envelope.data)
  const needsConsent = CONSENT_EVENTS.has(envelope.type) || rule?.actionId === 'connect.enviar_mensagem'

  if (needsConsent && !consentGiven) {
    const reason = isOptedOut(envelope.data)
      ? 'Bloqueado por LGPD: contato descadastrado/bloqueado (descadastrado=true atravessa a minimização).'
      : 'Bloqueado por LGPD: comunicação sem consentimento ou sem base legal canônica + finalidade registradas.'
    await env.DB.prepare(`INSERT OR IGNORE INTO events
      (id,external_id,workspace_id,type,source,status,payload_json,result_json,reason,rule_id,action_id,destination,test,occurred_at,received_at)
      VALUES (?,?,?,?,?,'bloqueado_sem_consentimento',?,NULL,?,?,?,?,?,?,?)`)
      .bind(eventId, envelope.id, envelope.workspaceId, envelope.type, envelope.source,
        JSON.stringify(envelope.data), reason, rule?.id || null, rule?.actionId || null,
        rule ? ACTION_DESTINATION[rule.actionId] : null, testMode ? 1 : 0, envelope.occurredAt, receivedAt).run()
    const row = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventId).first()
      || await env.DB.prepare('SELECT * FROM events WHERE workspace_id=? AND external_id=?').bind(envelope.workspaceId, envelope.id).first()
    return json(request, env, { ok: true, blocked: true, duplicate: row.id !== eventId, event: eventRow(row), message: reason }, 202)
  }

  if (!rule) {
    const reason = forEvent.length === 0
      ? `Nenhuma regra escuta ${envelope.type}.`
      : enabled.length === 0
        ? `Há regra para ${envelope.type}, mas está pausada.`
        : `Condição da regra não bateu com os dados de ${envelope.type}.`
    await env.DB.prepare(`INSERT OR IGNORE INTO events
      (id,external_id,workspace_id,type,source,status,payload_json,result_json,reason,rule_id,action_id,destination,test,occurred_at,received_at)
      VALUES (?,?,?,?,?,'ignorado',?,NULL,?,NULL,NULL,NULL,?,?,?)`)
      .bind(eventId, envelope.id, envelope.workspaceId, envelope.type, envelope.source,
        JSON.stringify(envelope.data), reason, testMode ? 1 : 0, envelope.occurredAt, receivedAt).run()
    const row = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventId).first()
      || await env.DB.prepare('SELECT * FROM events WHERE workspace_id=? AND external_id=?').bind(envelope.workspaceId, envelope.id).first()
    return json(request, env, { ok: true, duplicate: row.id !== eventId, event: eventRow(row), message: reason }, 202)
  }

  const destination = ACTION_DESTINATION[rule.actionId]
  // Regra nao redefine origem: o envelope validado vence qualquer
  // `origem = ...` do texto da regra (responsavel unico, Missao 4).
  const actionData = { ...parseKeyValues(rule.actionValuesText), origem: envelope.source, evento: envelope.data }
  const outboxId = uid('act')
  const result = {
    ruleName: rule.name, actionId: rule.actionId, destination, test: testMode,
    observation: testMode
      ? 'Evento de teste roteado pela ponte real; ação registrada sem entrega a destino real.'
      : 'Evento roteado pela ponte real; ação na caixa de saída para entrega ao destino configurado.',
  }
  try {
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO events
      (id,external_id,workspace_id,type,source,status,payload_json,result_json,reason,rule_id,action_id,destination,test,occurred_at,received_at)
      VALUES (?,?,?,?,?,'roteado',?,?,?,?,?,?,?,?,?)`)
      .bind(eventId, envelope.id, envelope.workspaceId, envelope.type, envelope.source,
        JSON.stringify(envelope.data), JSON.stringify(result), `Roteado pela regra "${rule.name}".`,
        rule.id, rule.actionId, destination, testMode ? 1 : 0, envelope.occurredAt, receivedAt),
    env.DB.prepare(`INSERT INTO outbox
      (id,action_id,destination,workspace_id,caused_by,rule_id,data_json,status,attempts,max_attempts,next_attempt_at,last_error,result_json,test,created_at,updated_at,idempotency_key)
      VALUES (?,?,?,?,?,?,?,'pendente',0,5,?,NULL,NULL,?,?,?,?)`)
      .bind(outboxId, rule.actionId, destination, envelope.workspaceId, envelope.id, rule.id,
        JSON.stringify(actionData), receivedAt, testMode ? 1 : 0, receivedAt, receivedAt,
        `${envelope.workspaceId}:${envelope.id}:${rule.actionId}`),
  ])
  } catch (error) {
    if (!/unique|constraint/i.test(String(error?.message || error))) throw error
    const dup = await env.DB.prepare('SELECT * FROM events WHERE workspace_id=? AND external_id=?').bind(envelope.workspaceId, envelope.id).first()
    if (dup) return json(request, env, { ok: true, duplicate: true, event: eventRow(dup), message: 'Evento duplicado ignorado por idempotência; não executou de novo.' }, 200)
    throw Object.assign(new Error('Falha ao registrar evento.'), { status: 500 })
  }

  const action = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(outboxId).first()
  const deliveryStatus = await attemptDelivery(env, action)
  const finalStatus = deliveryStatus === 'confirmada' ? 'executado' : 'roteado'
  if (finalStatus === 'executado') {
    await env.DB.prepare("UPDATE events SET status='executado' WHERE id=?").bind(eventId).run()
  }
  const event = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventId).first()
  const outbox = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(outboxId).first()
  return json(request, env, {
    ok: true, test: testMode, event: eventRow(event), outbox: outboxRow(outbox),
    message: deliveryStatus === 'confirmada'
      ? 'Evento atravessou a ponte e a ação foi entregue ao destino.'
      : deliveryStatus === 'aguardando_destino'
        ? 'Evento atravessou a ponte e a ação ficou aguardando destino configurado; nada foi fingido como enviado.'
        : `Evento atravessou a ponte; entrega ficou em ${deliveryStatus}.`,
  }, 202)
}

// --- Cérebro: indicadores agregados só de leitura (contrato CONNECT-FLOW-CONTRATO) ---
// Roda ANTES de ensureSchema: sem DDL, sem seed, sem escrita. Só dono com sessão real.
const CEREBRO_PATH = '/api/v1/cerebro/indicadores'
function mesBrt(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' })
    .formatToParts(now).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}`
}
// shortcut: BRT fixo em UTC-3 (Brasil sem horário de verão desde 2019); revisar se isso mudar.
function limitesMesUtc(mes) {
  const [y, m] = mes.split('-').map(Number)
  const ini = new Date(Date.UTC(y, m - 1, 1, 3)); const fim = new Date(Date.UTC(y, m, 1, 3))
  return [ini.toISOString(), fim.toISOString()]
}
export async function handleCerebro(request, env, now = new Date()) {
  const falha = (status, error) => json(request, env, { ok: false, error }, status, { vary: 'Authorization, origin' })
  if (request.method !== 'GET') return falha(405, 'Método não permitido.')
  const url = new URL(request.url)
  const extras = [...url.searchParams.keys()].filter((k) => k !== 'mes')
  const mes = url.searchParams.get('mes') || ''
  if (extras.length || url.searchParams.getAll('mes').length !== 1 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return falha(400, 'Parâmetros inválidos.')
  if (rateLimitedMemory(request, 'cerebro', 30)) return falha(429, 'Muitas requisições.')
  const ctx = await adminContext(request, { ...env, BRIDGE_LEGACY_ADMIN_KEY: '' }) // nunca chave legada
  if (!ctx || ctx.via !== 'session') return falha(401, 'Sessão ausente ou inválida.')
  if (ctx.role !== 'owner') return falha(403, 'Sem permissão.')
  const atual = mesBrt(now)
  if (mes !== atual) return falha(409, 'Mês diferente do vigente.')
  const [ini, fim] = limitesMesUtc(mes)
  try {
    const t = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('events','outbox','mw_sessions','mw_members')").all()
    if ((t.results || []).length !== 4) return falha(503, 'Origem indisponível.')
    const ws = ctx.workspaceId
    const [ev, ok, pend] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS n FROM events WHERE workspace_id=? AND test=0 AND received_at>=? AND received_at<?').bind(ws, ini, fim).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM outbox WHERE workspace_id=? AND test=0 AND status='confirmada' AND created_at>=? AND created_at<?").bind(ws, ini, fim).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM outbox WHERE workspace_id=? AND test=0 AND status IN ('pendente','aguardando_retry','aguardando_destino','entregando')").bind(ws).first(),
    ])
    const ctx2 = await adminContext(request, { ...env, BRIDGE_LEGACY_ADMIN_KEY: '' }) // revalida vínculo antes de responder
    if (!ctx2 || ctx2.workspaceId !== ws || mesBrt(new Date()) !== mes) return falha(409, 'Vínculo ou mês mudou.')
    const n = (r) => Number(r?.n)
    if (![ev, ok, pend].every((r) => Number.isInteger(n(r)))) return falha(503, 'Origem indisponível.')
    return json(request, env, {
      schemaVersion: 1, app: 'flow', scope: 'ponte_flow', tenantId: ws, subjectId: ctx.userId, period: mes,
      timezone: 'America/Sao_Paulo', capturedAt: new Date().toISOString(),
      metrics: { eventos_reais_mes: n(ev), entregas_reais_confirmadas_mes: n(ok), entregas_reais_pendentes: n(pend) },
    }, 200, { 'cache-control': 'private, no-store', vary: 'Authorization, origin' })
  } catch { return falha(503, 'Origem indisponível.') }
}

async function handle(request, env) {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/$/, '') || '/'
  if (request.method === 'OPTIONS') return preflightResponse(request, env)
  if (path === CEREBRO_PATH) return handleCerebro(request, env)
  await ensureSchema(env)

  if (path === '/' || path === '/health') {
    if (await checkRateLimit(env, request, 'health', 120)) return tooMany(request, env)
    const claimed = legacyAdminEnabled(env) ? await getSetting(env, 'admin_key_hash') : null
    const ctx = await adminContext(request, env)
    if (!ctx) {
      return json(request, env, { ok: true, service: 'mova-flow-bridge', version: VERSION, status: 'no_ar', claimed: Boolean(claimed), authenticated: false })
    }
    await loadRules(env, ctx.workspaceId)
    const [events, outbox, rules] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS n, SUM(test) AS tests FROM events WHERE workspace_id=?').bind(ctx.workspaceId).first(),
      env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN status='aguardando_destino' THEN 1 ELSE 0 END) AS waiting, SUM(CASE WHEN status='confirmada' THEN 1 ELSE 0 END) AS delivered FROM outbox WHERE workspace_id=?").bind(ctx.workspaceId).first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM rules WHERE workspace_id=?').bind(ctx.workspaceId).first(),
    ])
    const destinations = {}
    const devDestinations = {}
    for (const d of ['gestao', 'connect', 'generic']) {
      const real = await destinationConfig(env, d, { workspaceId: ctx.workspaceId })
      const dev = await destinationConfig(env, d, { test: true, workspaceId: ctx.workspaceId })
      destinations[d] = Boolean(real.url)
      devDestinations[d] = Boolean(dev.url)
    }
    return json(request, env, {
      ok: true, service: 'mova-flow-bridge', version: VERSION, status: 'no_ar',
      claimed: Boolean(claimed), authenticated: true, workspaceId: ctx.workspaceId, role: ctx.role, via: ctx.via, destinationsConfigured: destinations, devDestinationsConfigured: devDestinations,
      policy: { workspaceAllowlistConfigured: allowedWorkspaces(env).length > 0, allowAnyWorkspace: String(env?.BRIDGE_ALLOW_ANY_WORKSPACE || '') === '1', destinationHostAllowlistConfigured: allowedDestinationHosts(env).length > 0, environment: String(env?.BRIDGE_ENVIRONMENT || 'nao_definido'), retentionDays: retentionDays(env), testRetentionDays: retentionDays(env, true) },
      counters: {
        events: events?.n || 0, testEvents: events?.tests || 0, rules: rules?.n || 0,
        outbox: outbox?.n || 0, waitingDestination: outbox?.waiting || 0, delivered: outbox?.delivered || 0,
      },
      endpoints: ['POST /webhooks/gestao', 'POST /webhooks/connect', 'POST /webhooks/generic', 'GET /events', 'GET /outbox', 'POST /outbox/:id/retry'],
    })
  }

  if (path === '/setup/status' && request.method === 'GET') {
    return json(request, env, { ok: true, claimed: legacyAdminEnabled(env) && Boolean(await getSetting(env, 'admin_key_hash')), legacyAdminEnabled: legacyAdminEnabled(env) })
  }
  if (path === '/setup/claim' && request.method === 'POST') {
    if (!legacyAdminEnabled(env)) return json(request, env, { ok: false, error: 'Chave administrativa legada desativada. Entre com sessão da empresa.' }, 403)
    if (await checkRateLimit(env, request, 'claim', 10)) return tooMany(request, env)
    const body = parseJson(await readBody(request))
    if (typeof body.keyHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.keyHash)) {
      return json(request, env, { ok: false, error: 'keyHash inválido.' }, 400)
    }
    const inserted = await env.DB.prepare("INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES('admin_key_hash',?,?)")
      .bind(body.keyHash, nowIso()).run()
    if (!inserted.meta?.changes) return json(request, env, { ok: false, error: 'Ponte legada dev já ativada.' }, 409)
    return json(request, env, { ok: true, claimed: true, message: 'Ponte legada dev ativada. Não use chave administrativa em produção.' })
  }

  const webhook = path.match(/^\/webhooks\/(gestao|connect|generic)$/)
  if (webhook && request.method === 'POST') return handleWebhook(request, env, webhook[1])

  // Daqui para baixo: gestão da Ponte só com sessão da empresa
  // (legado dev somente atrás de BRIDGE_LEGACY_ADMIN_KEY=1).
  if (await checkRateLimit(env, request, 'admin', 300)) return tooMany(request, env)
  const ctx = await adminContext(request, env)
  if (!ctx) {
    return json(request, env, { ok: false, error: 'Sessão da empresa ausente, expirada ou sem vínculo.' }, 401)
  }
  const forbidden = () => json(request, env, { ok: false, error: 'Seu papel nesta empresa não permite esta ação.' }, 403)

  if (path === '/events' && request.method === 'GET') {
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100))
    const ws = url.searchParams.get('workspaceId') || ''
    if (ws && ws !== ctx.workspaceId) return json(request, env, { ok: false, error: 'Workspace fora da sua sessão.' }, 403)
    const { results } = await env.DB.prepare('SELECT * FROM events WHERE workspace_id=? ORDER BY received_at DESC LIMIT ?').bind(ctx.workspaceId, limit).all()
    return json(request, env, { ok: true, events: results.map(eventRow) })
  }
  if (path === '/outbox' && request.method === 'GET') {
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100))
    const ws = url.searchParams.get('workspaceId') || ''
    if (ws && ws !== ctx.workspaceId) return json(request, env, { ok: false, error: 'Workspace fora da sua sessão.' }, 403)
    const { results } = await env.DB.prepare('SELECT * FROM outbox WHERE workspace_id=? ORDER BY created_at DESC LIMIT ?').bind(ctx.workspaceId, limit).all()
    return json(request, env, { ok: true, outbox: results.map(outboxRow) })
  }
  const retry = path.match(/^\/outbox\/([^/]+)\/retry$/)
  if (retry && request.method === 'POST') {
    if (!canOperate(ctx)) return forbidden()
    const action = await env.DB.prepare('SELECT * FROM outbox WHERE id=? AND workspace_id=?').bind(decodeURIComponent(retry[1]), ctx.workspaceId).first()
    if (!action) return json(request, env, { ok: false, error: 'Ação não encontrada.' }, 404)
    const reset = await env.DB.prepare("UPDATE outbox SET status='pendente',attempts=CASE WHEN status='falhou' THEN 0 ELSE attempts END,next_attempt_at=?,updated_at=?,claim_token=NULL,claim_expires_at=NULL WHERE id=? AND NOT (status='entregando' AND claim_expires_at IS NOT NULL AND claim_expires_at>?)")
      .bind(nowIso(), nowIso(), action.id, nowIso()).run()
    if (!reset.meta?.changes) return json(request, env, { ok: false, error: 'Ação já está sendo entregue; tente de novo em instantes.' }, 409)
    const fresh = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(action.id).first()
    const status = await attemptDelivery(env, fresh)
    const updated = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(action.id).first()
    return json(request, env, { ok: true, status, outbox: outboxRow(updated) })
  }
  if (path === '/outbox/process' && request.method === 'POST') {
    if (!canOperate(ctx)) return forbidden()
    return json(request, env, { ok: true, processed: await processDue(env, ctx.workspaceId) })
  }
  if (path === '/rules' && request.method === 'GET') {
    return json(request, env, { ok: true, workspaceId: ctx.workspaceId, rules: await loadRules(env, ctx.workspaceId) })
  }
  if (path === '/rules' && request.method === 'PUT') {
    if (!canAdminister(ctx)) return forbidden()
    const body = parseJson(await readBody(request))
    if (!Array.isArray(body.rules) || body.rules.length > 100) return json(request, env, { ok: false, error: 'Envie rules como lista de até 100 regras.' }, 400)
    const seen = new Set()
    for (const r of body.rules) {
      if (!isRecord(r) || typeof r.id !== 'string' || !WORKSPACE_ID_RE.test(r.id) || seen.has(r.id)
        || !EVENT_SOURCE[r.eventType] || !ACTION_DESTINATION[r.actionId]
        || JSON.stringify(r).length > 4000) {
        return json(request, env, { ok: false, error: 'Regra inválida ou duplicada na lista.' }, 400)
      }
      seen.add(r.id)
    }
    const now = nowIso()
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rules WHERE workspace_id=?').bind(ctx.workspaceId),
      ...body.rules.map((r) => env.DB.prepare('INSERT INTO rules(workspace_id,id,json,updated_at) VALUES(?,?,?,?)').bind(ctx.workspaceId, r.id, JSON.stringify(r), now)),
    ])
    return json(request, env, { ok: true, workspaceId: ctx.workspaceId, rules: await loadRules(env, ctx.workspaceId) })
  }
  if (path === '/config' && request.method === 'GET') {
    if (!canAdminister(ctx)) return forbidden()
    const config = {}
    for (const d of ['gestao', 'connect', 'generic']) {
      const suffix = d.toUpperCase()
      config[d] = {
        destinationUrl: (await getSetting(env, tenantSettingKey(ctx.workspaceId, `destination_url_${d}`))) || '',
        destinationSecretConfigured: Boolean(await getSetting(env, tenantSettingKey(ctx.workspaceId, `destination_secret_${d}`))),
        webhookSecretConfigured: Boolean(await getSetting(env, tenantSettingKey(ctx.workspaceId, `webhook_secret_${d}`))),
        serverDestinationConfigured: Boolean(env[`PROD_DESTINATION_URL_${suffix}`]),
        serverDestinationSecretConfigured: Boolean(env[`PROD_DESTINATION_SECRET_${suffix}`]),
        serverWebhookSecretConfigured: Boolean(env[`PROD_WEBHOOK_SECRET_${suffix}`]),
        devDestinationConfigured: Boolean(env[`DEV_DESTINATION_URL_${suffix}`]),
        devWebhookSecretConfigured: Boolean(env[`DEV_WEBHOOK_SECRET_${suffix}`]),
      }
    }
    return json(request, env, { ok: true, config })
  }
  if (path === '/config' && request.method === 'PUT') {
    if (!canAdminister(ctx)) return forbidden()
    const body = parseJson(await readBody(request))
    for (const d of ['gestao', 'connect', 'generic']) {
      const item = body?.[d]
      if (!isRecord(item)) continue
      if (typeof item.destinationUrl === 'string') {
        const value = item.destinationUrl.trim()
        if (value) {
          const check = validateDestinationUrl(value, env)
          if (!check.ok || !isDestinationHostAllowed(env, check.host)) {
            return json(request, env, { ok: false, error: `URL de destino de ${d} recusada: precisa ser HTTPS pública permitida, sem credencial/query (SSRF/allowlist).` }, 400)
          }
          await setSetting(env, tenantSettingKey(ctx.workspaceId, `destination_url_${d}`), value.replace(/\/$/, ''))
        } else await deleteSetting(env, tenantSettingKey(ctx.workspaceId, `destination_url_${d}`))
      }
      for (const [field, rawKey] of [['destinationSecret', `destination_secret_${d}`], ['webhookSecret', `webhook_secret_${d}`]]) {
        const key = tenantSettingKey(ctx.workspaceId, rawKey)
        if (item[field] === null) await deleteSetting(env, key)
        else if (typeof item[field] === 'string' && item[field]) await setSetting(env, key, await encryptSecret(env, item[field]))
      }
    }
    return json(request, env, { ok: true, message: 'Configuração salva. Segredos ficam cifrados no servidor e nunca voltam para a tela.' })
  }
  if (path === '/admin/rotate-key' && request.method === 'POST') {
    if (!legacyAdminEnabled(env) || ctx.via !== 'legacy-dev') return json(request, env, { ok: false, error: 'Chave legada desativada.' }, 403)
    const body = parseJson(await readBody(request))
    if (typeof body.keyHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.keyHash)) return json(request, env, { ok: false, error: 'keyHash inválido.' }, 400)
    await setSetting(env, 'admin_key_hash', body.keyHash)
    return json(request, env, { ok: true, message: 'Chave de acesso trocada.' })
  }
  if (path === '/admin/retention/run' && request.method === 'POST') {
    if (!canAdminister(ctx)) return forbidden()
    const dryRun = url.searchParams.get('dry_run') === '1'
    return json(request, env, { ok: true, ...(await purgeExpired(env, new Date(), { dryRun, workspaceId: ctx.workspaceId })) })
  }
  if (path === '/admin/test-data' && request.method === 'DELETE') {
    if (!canAdminister(ctx)) return forbidden()
    const events = await env.DB.prepare('DELETE FROM events WHERE test=1 AND workspace_id=?').bind(ctx.workspaceId).run()
    const outbox = await env.DB.prepare('DELETE FROM outbox WHERE test=1 AND workspace_id=?').bind(ctx.workspaceId).run()
    return json(request, env, { ok: true, deletedEvents: events.meta?.changes || 0, deletedOutbox: outbox.meta?.changes || 0 })
  }
  return json(request, env, { ok: false, error: 'Rota não encontrada.' }, 404)
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env)
    } catch (error) {
      const status = error?.status || 500
      logEvent('request_error', { status })
      return json(request, env, { ok: false, error: status < 500 && error instanceof Error ? error.message : 'Erro interno da ponte.' }, status)
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => { await ensureSchema(env); await processDue(env); await purgeExpired(env) })().catch(() => logEvent('scheduled_error')))
  },
}
