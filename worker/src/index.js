// MOVA Flow Bridge — backend real da Ponte MOVA no Cloudflare Workers + D1.
// Recebe webhooks do Gestão/Connect/genérico, valida, deduplica, roteia pelas
// regras, grava evento + ação na caixa de saída e entrega quando há destino
// configurado. Sem destino, a ação fica aguardando — nunca finge envio.

export const VERSION = '0.15.1'
const MAX_BODY = 64 * 1024
const ALLOWED_ORIGINS = new Set([
  'https://mova-flow.pages.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
])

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
  `CREATE TABLE IF NOT EXISTS rules (id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, external_id TEXT NOT NULL UNIQUE, workspace_id TEXT NOT NULL,
    type TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL,
    payload_json TEXT NOT NULL, result_json TEXT, reason TEXT,
    rule_id TEXT, action_id TEXT, destination TEXT,
    test INTEGER NOT NULL DEFAULT 0, occurred_at TEXT, received_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY, action_id TEXT NOT NULL, destination TEXT NOT NULL,
    workspace_id TEXT NOT NULL, caused_by TEXT, rule_id TEXT, data_json TEXT NOT NULL,
    status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5,
    next_attempt_at TEXT, last_error TEXT, result_json TEXT,
    test INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_events_received ON events(received_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox(status, next_attempt_at)`,
]

const rate = new Map()
function rateLimited(request, bucket, limit) {
  const ip = request.headers.get('cf-connecting-ip') || 'local'
  const key = `${bucket}:${ip}:${Math.floor(Date.now() / 60000)}`
  const count = (rate.get(key) || 0) + 1
  rate.set(key, count)
  if (rate.size > 5000) rate.clear()
  return count > limit
}

function corsHeaders(request) {
  const origin = request.headers.get('origin') || ''
  const allowed = ALLOWED_ORIGINS.has(origin) ? origin : 'https://mova-flow.pages.dev'
  return {
    'access-control-allow-origin': allowed,
    'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,x-mova-signature,x-mova-timestamp,x-mova-test',
    'access-control-max-age': '86400',
    vary: 'origin',
  }
}
function json(request, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...corsHeaders(request) },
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
export function validateEnvelope(input, expectedSource) {
  const errors = []
  if (!isRecord(input)) return { ok: false, errors: ['Envelope precisa ser um objeto JSON.'] }
  if (input.version !== 1) errors.push(`Versão do envelope não suportada: ${String(input.version)} (esperado 1).`)
  if (typeof input.id !== 'string' || !input.id.trim()) errors.push('Envelope sem id do evento (idempotência obrigatória).')
  const source = EVENT_SOURCE[input.type]
  if (!source) errors.push(`Tipo de evento fora do catálogo da ponte: ${String(input.type)}.`)
  if (!['gestao', 'connect', 'generic'].includes(input.source)) errors.push(`Origem inválida: ${String(input.source)}.`)
  else if (source && source !== input.source) errors.push(`Origem ${input.source} não combina com o evento ${input.type}, que é do ${source}.`)
  if (expectedSource && input.source !== expectedSource) errors.push(`Este endereço só aceita eventos de ${expectedSource}.`)
  if (typeof input.workspaceId !== 'string' || !input.workspaceId.trim()) errors.push('Envelope sem workspaceId.')
  if (typeof input.occurredAt !== 'string' || Number.isNaN(Date.parse(input.occurredAt))) errors.push('Envelope com occurredAt inválido (ISO 8601).')
  if (!isRecord(input.data)) errors.push('Envelope sem data (objeto).')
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

async function ensureSchema(env) {
  await env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)))
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM rules').first()
  if (!count || count.n === 0) {
    const now = nowIso()
    await env.DB.batch(DEFAULT_RULES.map((r) => env.DB.prepare('INSERT OR IGNORE INTO rules (id,json,updated_at) VALUES (?,?,?)').bind(r.id, JSON.stringify(r), now)))
  }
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
async function loadRules(env) {
  const { results } = await env.DB.prepare('SELECT json FROM rules ORDER BY id').all()
  return results.map((r) => JSON.parse(r.json))
}
async function isAdmin(request, env) {
  const hash = await getSetting(env, 'admin_key_hash')
  if (!hash) return false
  const auth = request.headers.get('authorization') || ''
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!key) return false
  return timingSafeEqual(await sha256Hex(key), hash)
}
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

export async function destinationConfig(env, destination, test = false) {
  const suffix = destination.toUpperCase()
  if (test) {
    // Testes usam exclusivamente destinos e segredos DEV do ambiente.
    const url = env[`DEV_DESTINATION_URL_${suffix}`] || ''
    const secret = env[`DEV_DESTINATION_SECRET_${suffix}`] || ''
    return { url: url.replace(/\/$/, ''), secret }
  }
  // Em produção, configuração explícita no painel prevalece; vars/secrets PROD
  // servem como fallback operacional. Nunca são consultados no modo de teste.
  const configuredUrl = (await getSetting(env, `destination_url_${destination}`)) || ''
  const encrypted = await getSetting(env, `destination_secret_${destination}`)
  const url = configuredUrl || env[`PROD_DESTINATION_URL_${suffix}`] || ''
  const secret = encrypted ? await decryptSecret(env, encrypted) : (env[`PROD_DESTINATION_SECRET_${suffix}`] || '')
  return { url: url.replace(/\/$/, ''), secret }
}

export async function attemptDelivery(env, action, fetchFn = fetch) {
  const now = nowIso()
  const { url, secret } = await destinationConfig(env, action.destination, action.test === 1 || action.test === true)
  if (!url) {
    await env.DB.prepare("UPDATE outbox SET status='aguardando_destino',last_error=?,updated_at=? WHERE id=?")
      .bind('Destino ainda não configurado: ação aguardando, nada foi enviado.', now, action.id).run()
    return 'aguardando_destino'
  }
  const attempts = action.attempts + 1
  const body = JSON.stringify({
    id: action.id, type: action.action_id, workspaceId: action.workspace_id,
    causedByEventId: action.caused_by, ruleId: action.rule_id,
    data: JSON.parse(action.data_json), simulated: action.test === 1 || action.test === true,
  })
  const headers = { 'content-type': 'application/json' }
  if (secret) {
    const ts = Math.floor(Date.now() / 1000)
    headers['x-mova-timestamp'] = String(ts)
    headers['x-mova-signature'] = await signPayload(secret, ts, body)
  }
  try {
    // Worker -> Worker no mesmo workers.dev não vai por fetch público (404);
    // para o MOVA Connect usamos service binding quando disponível.
    const hostname = new URL(url).hostname
    const isTest = action.test === 1 || action.test === true
    const serviceBinding = isTest
      ? (action.destination === 'connect' && hostname === 'mova-connect-bridge-dev.jotav031501.workers.dev'
          ? env.CONNECT_DEV_SERVICE
          : action.destination === 'gestao' && hostname === 'mova-gestao-bridge-dev.jotav031501.workers.dev'
            ? env.GESTAO_DEV_SERVICE : null)
      : (action.destination === 'connect' && hostname === 'mova-connect.jotav031501.workers.dev'
          ? env.CONNECT_SERVICE : null)
    const response = serviceBinding
      ? await serviceBinding.fetch(`${url}/bridge/actions`, { method: 'POST', headers, body })
      : await fetchFn(`${url}/bridge/actions`, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) })
    const text = (await response.text()).slice(0, 2000)
    if (response.ok) {
      await env.DB.prepare("UPDATE outbox SET status='confirmada',attempts=?,next_attempt_at=NULL,last_error=NULL,result_json=?,updated_at=? WHERE id=?")
        .bind(attempts, JSON.stringify({ httpStatus: response.status, response: text }), nowIso(), action.id).run()
      return 'confirmada'
    }
    const permanent = [400, 401, 403, 422].includes(response.status)
    const failed = permanent || attempts >= action.max_attempts
    await env.DB.prepare('UPDATE outbox SET status=?,attempts=?,next_attempt_at=?,last_error=?,updated_at=? WHERE id=?')
      .bind(failed ? 'falhou' : 'aguardando_retry', attempts,
        failed ? null : new Date(Date.now() + computeBackoffMs(attempts)).toISOString(),
        `Destino respondeu HTTP ${response.status}.`, nowIso(), action.id).run()
    return failed ? 'falhou' : 'aguardando_retry'
  } catch (error) {
    const failed = attempts >= action.max_attempts
    await env.DB.prepare('UPDATE outbox SET status=?,attempts=?,next_attempt_at=?,last_error=?,updated_at=? WHERE id=?')
      .bind(failed ? 'falhou' : 'aguardando_retry', attempts,
        failed ? null : new Date(Date.now() + computeBackoffMs(attempts)).toISOString(),
        error instanceof Error ? error.message : 'Falha de rede.', nowIso(), action.id).run()
    return failed ? 'falhou' : 'aguardando_retry'
  }
}

async function processDue(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM outbox WHERE status IN ('pendente','aguardando_retry','aguardando_destino') AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY created_at LIMIT 50",
  ).bind(nowIso()).all()
  let processed = 0
  for (const action of results) {
    const { url } = await destinationConfig(env, action.destination, action.test === 1 || action.test === true)
    if (!url) continue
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
  if (rateLimited(request, 'webhook', 120)) return json(request, { ok: false, error: 'Muitas requisições. Tente de novo em 1 minuto.' }, 429)
  const raw = await readBody(request)
  const input = parseJson(raw)
  const testMode = request.headers.get('x-mova-test') === '1' || input.simulated === true
  if (testMode) {
    if (!(await isAdmin(request, env))) {
      return json(request, { ok: false, error: 'Modo de teste exige a chave de acesso da ponte (Authorization: Bearer).' }, 401)
    }
  } else {
    const encrypted = await getSetting(env, `webhook_secret_${source}`)
    const secret = encrypted ? await decryptSecret(env, encrypted) : ''
    const check = await verifySignature(secret, Number(request.headers.get('x-mova-timestamp')), raw, request.headers.get('x-mova-signature') || '')
    if (!check.ok) return json(request, { ok: false, error: check.reason }, 401)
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
          JSON.stringify(isRecord(input.data) ? input.data : {}),
          `Envelope rejeitado: ${validation.errors.join(' ')}`, testMode ? 1 : 0,
          typeof input.occurredAt === 'string' ? input.occurredAt : null, nowIso()).run()
    }
    return json(request, { ok: false, error: validation.errors.join(' '), errors: validation.errors }, 400)
  }

  const envelope = validation.envelope
  const existing = await env.DB.prepare('SELECT * FROM events WHERE external_id=?').bind(envelope.id).first()
  if (existing) {
    return json(request, { ok: true, duplicate: true, event: eventRow(existing), message: 'Evento duplicado ignorado por idempotência; não executou de novo.' }, 200)
  }

  const rules = await loadRules(env)
  const forEvent = rules.filter((r) => r.eventType === envelope.type)
  const enabled = forEvent.filter((r) => r.enabled)
  const rule = enabled.find((r) => evaluateCondition(envelope.data, r)) || null
  const eventId = uid('evento')
  const receivedAt = nowIso()
  const consentGiven = envelope.data.consentimento === true || typeof envelope.data.base_legal === 'string'
  const needsConsent = CONSENT_EVENTS.has(envelope.type) || rule?.actionId === 'connect.enviar_mensagem'

  if (needsConsent && !consentGiven) {
    const reason = 'Bloqueado por LGPD: evento/ação de comunicação sem consentimento ou base legal registrados.'
    await env.DB.prepare(`INSERT INTO events
      (id,external_id,workspace_id,type,source,status,payload_json,result_json,reason,rule_id,action_id,destination,test,occurred_at,received_at)
      VALUES (?,?,?,?,?,'bloqueado_sem_consentimento',?,NULL,?,?,?,?,?,?,?)`)
      .bind(eventId, envelope.id, envelope.workspaceId, envelope.type, envelope.source,
        JSON.stringify(envelope.data), reason, rule?.id || null, rule?.actionId || null,
        rule ? ACTION_DESTINATION[rule.actionId] : null, testMode ? 1 : 0, envelope.occurredAt, receivedAt).run()
    const row = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventId).first()
    return json(request, { ok: true, blocked: true, event: eventRow(row), message: reason }, 202)
  }

  if (!rule) {
    const reason = forEvent.length === 0
      ? `Nenhuma regra escuta ${envelope.type}.`
      : enabled.length === 0
        ? `Há regra para ${envelope.type}, mas está pausada.`
        : `Condição da regra não bateu com os dados de ${envelope.type}.`
    await env.DB.prepare(`INSERT INTO events
      (id,external_id,workspace_id,type,source,status,payload_json,result_json,reason,rule_id,action_id,destination,test,occurred_at,received_at)
      VALUES (?,?,?,?,?,'ignorado',?,NULL,?,NULL,NULL,NULL,?,?,?)`)
      .bind(eventId, envelope.id, envelope.workspaceId, envelope.type, envelope.source,
        JSON.stringify(envelope.data), reason, testMode ? 1 : 0, envelope.occurredAt, receivedAt).run()
    const row = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventId).first()
    return json(request, { ok: true, event: eventRow(row), message: reason }, 202)
  }

  const destination = ACTION_DESTINATION[rule.actionId]
  const actionData = { ...parseKeyValues(rule.actionValuesText), evento: envelope.data }
  const outboxId = uid('act')
  const result = {
    ruleName: rule.name, actionId: rule.actionId, destination, test: testMode,
    observation: testMode
      ? 'Evento de teste roteado pela ponte real; ação registrada sem entrega a destino real.'
      : 'Evento roteado pela ponte real; ação na caixa de saída para entrega ao destino configurado.',
  }
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO events
      (id,external_id,workspace_id,type,source,status,payload_json,result_json,reason,rule_id,action_id,destination,test,occurred_at,received_at)
      VALUES (?,?,?,?,?,'roteado',?,?,?,?,?,?,?,?,?)`)
      .bind(eventId, envelope.id, envelope.workspaceId, envelope.type, envelope.source,
        JSON.stringify(envelope.data), JSON.stringify(result), `Roteado pela regra "${rule.name}".`,
        rule.id, rule.actionId, destination, testMode ? 1 : 0, envelope.occurredAt, receivedAt),
    env.DB.prepare(`INSERT INTO outbox
      (id,action_id,destination,workspace_id,caused_by,rule_id,data_json,status,attempts,max_attempts,next_attempt_at,last_error,result_json,test,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,'pendente',0,5,?,NULL,NULL,?,?,?)`)
      .bind(outboxId, rule.actionId, destination, envelope.workspaceId, envelope.id, rule.id,
        JSON.stringify(actionData), receivedAt, testMode ? 1 : 0, receivedAt, receivedAt),
  ])

  const action = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(outboxId).first()
  const deliveryStatus = await attemptDelivery(env, action)
  const finalStatus = deliveryStatus === 'confirmada' ? 'executado' : 'roteado'
  if (finalStatus === 'executado') {
    await env.DB.prepare("UPDATE events SET status='executado' WHERE id=?").bind(eventId).run()
  }
  const event = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventId).first()
  const outbox = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(outboxId).first()
  return json(request, {
    ok: true, test: testMode, event: eventRow(event), outbox: outboxRow(outbox),
    message: deliveryStatus === 'confirmada'
      ? 'Evento atravessou a ponte e a ação foi entregue ao destino.'
      : deliveryStatus === 'aguardando_destino'
        ? 'Evento atravessou a ponte e a ação ficou aguardando destino configurado; nada foi fingido como enviado.'
        : `Evento atravessou a ponte; entrega ficou em ${deliveryStatus}.`,
  }, 202)
}

async function handle(request, env) {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/$/, '') || '/'
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) })
  await ensureSchema(env)

  if (path === '/' || path === '/health') {
    const [events, outbox, rules, claimed] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS n, SUM(test) AS tests FROM events').first(),
      env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN status='aguardando_destino' THEN 1 ELSE 0 END) AS waiting, SUM(CASE WHEN status='confirmada' THEN 1 ELSE 0 END) AS delivered FROM outbox").first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM rules').first(),
      getSetting(env, 'admin_key_hash'),
    ])
    const destinations = {}
    const devDestinationsConfigured = {}
    for (const d of ['gestao', 'connect', 'generic']) {
      destinations[d] = Boolean((await getSetting(env, `destination_url_${d}`)) || env[`PROD_DESTINATION_URL_${d.toUpperCase()}`])
      devDestinationsConfigured[d] = Boolean(env[`DEV_DESTINATION_URL_${d.toUpperCase()}`])
    }
    return json(request, {
      ok: true, service: 'mova-flow-bridge', version: VERSION, status: 'no_ar',
      claimed: Boolean(claimed), destinationsConfigured: destinations, devDestinationsConfigured,
      testRoutingPolicy: 'só destino dev recebe teste',
      counters: {
        events: events?.n || 0, testEvents: events?.tests || 0, rules: rules?.n || 0,
        outbox: outbox?.n || 0, waitingDestination: outbox?.waiting || 0, delivered: outbox?.delivered || 0,
      },
      endpoints: ['POST /webhooks/gestao', 'POST /webhooks/connect', 'POST /webhooks/generic', 'GET /events', 'GET /outbox', 'POST /outbox/:id/retry'],
    })
  }

  if (path === '/setup/status' && request.method === 'GET') {
    return json(request, { ok: true, claimed: Boolean(await getSetting(env, 'admin_key_hash')) })
  }
  if (path === '/setup/claim' && request.method === 'POST') {
    if (rateLimited(request, 'claim', 10)) return json(request, { ok: false, error: 'Muitas tentativas.' }, 429)
    if (await getSetting(env, 'admin_key_hash')) return json(request, { ok: false, error: 'Ponte já ativada. Use a chave de acesso guardada no navegador.' }, 409)
    const body = parseJson(await readBody(request))
    if (typeof body.keyHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.keyHash)) {
      return json(request, { ok: false, error: 'keyHash inválido.' }, 400)
    }
    await setSetting(env, 'admin_key_hash', body.keyHash)
    return json(request, { ok: true, claimed: true, message: 'Ponte ativada. A chave fica só no seu navegador.' })
  }

  const webhook = path.match(/^\/webhooks\/(gestao|connect|generic)$/)
  if (webhook && request.method === 'POST') return handleWebhook(request, env, webhook[1])

  // Daqui para baixo: gestão da ponte, só com a chave de acesso.
  if (!(await isAdmin(request, env))) {
    return json(request, { ok: false, error: 'Chave de acesso da ponte ausente ou inválida.' }, 401)
  }
  if (rateLimited(request, 'admin', 300)) return json(request, { ok: false, error: 'Muitas requisições.' }, 429)

  if (path === '/events' && request.method === 'GET') {
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100))
    const { results } = await env.DB.prepare('SELECT * FROM events ORDER BY received_at DESC LIMIT ?').bind(limit).all()
    return json(request, { ok: true, events: results.map(eventRow) })
  }
  if (path === '/outbox' && request.method === 'GET') {
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100))
    const { results } = await env.DB.prepare('SELECT * FROM outbox ORDER BY created_at DESC LIMIT ?').bind(limit).all()
    return json(request, { ok: true, outbox: results.map(outboxRow) })
  }
  const retry = path.match(/^\/outbox\/([^/]+)\/retry$/)
  if (retry && request.method === 'POST') {
    const action = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(decodeURIComponent(retry[1])).first()
    if (!action) return json(request, { ok: false, error: 'Ação não encontrada.' }, 404)
    await env.DB.prepare("UPDATE outbox SET status='pendente',attempts=CASE WHEN status='falhou' THEN 0 ELSE attempts END,next_attempt_at=?,updated_at=? WHERE id=?")
      .bind(nowIso(), nowIso(), action.id).run()
    const fresh = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(action.id).first()
    const status = await attemptDelivery(env, fresh)
    const updated = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(action.id).first()
    return json(request, { ok: true, status, outbox: outboxRow(updated) })
  }
  if (path === '/outbox/process' && request.method === 'POST') {
    return json(request, { ok: true, processed: await processDue(env) })
  }
  if (path === '/rules' && request.method === 'GET') {
    return json(request, { ok: true, rules: await loadRules(env) })
  }
  if (path === '/rules' && request.method === 'PUT') {
    const body = parseJson(await readBody(request))
    if (!Array.isArray(body.rules) || body.rules.length > 100) return json(request, { ok: false, error: 'Envie rules como lista de até 100 regras.' }, 400)
    for (const r of body.rules) {
      if (!isRecord(r) || typeof r.id !== 'string' || !EVENT_SOURCE[r.eventType] || !ACTION_DESTINATION[r.actionId]) {
        return json(request, { ok: false, error: 'Regra inválida na lista.' }, 400)
      }
    }
    const now = nowIso()
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rules'),
      ...body.rules.map((r) => env.DB.prepare('INSERT INTO rules(id,json,updated_at) VALUES(?,?,?)').bind(r.id, JSON.stringify(r), now)),
    ])
    return json(request, { ok: true, rules: await loadRules(env) })
  }
  if (path === '/config' && request.method === 'GET') {
    const config = {}
    for (const d of ['gestao', 'connect', 'generic']) {
      config[d] = {
        destinationUrl: (await getSetting(env, `destination_url_${d}`)) || '',
        destinationSecretConfigured: Boolean(await getSetting(env, `destination_secret_${d}`)),
        webhookSecretConfigured: Boolean(await getSetting(env, `webhook_secret_${d}`)),
      }
    }
    return json(request, { ok: true, config })
  }
  if (path === '/config' && request.method === 'PUT') {
    const body = parseJson(await readBody(request))
    for (const d of ['gestao', 'connect', 'generic']) {
      const item = body?.[d]
      if (!isRecord(item)) continue
      if (typeof item.destinationUrl === 'string') {
        const value = item.destinationUrl.trim()
        if (value) {
          let parsed
          try { parsed = new URL(value) } catch { return json(request, { ok: false, error: `URL de destino inválida para ${d}.` }, 400) }
          if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') return json(request, { ok: false, error: `URL de destino de ${d} precisa ser HTTPS.` }, 400)
          await setSetting(env, `destination_url_${d}`, value.replace(/\/$/, ''))
        } else await deleteSetting(env, `destination_url_${d}`)
      }
      for (const [field, key] of [['destinationSecret', `destination_secret_${d}`], ['webhookSecret', `webhook_secret_${d}`]]) {
        if (item[field] === null) await deleteSetting(env, key)
        else if (typeof item[field] === 'string' && item[field]) await setSetting(env, key, await encryptSecret(env, item[field]))
      }
    }
    return json(request, { ok: true, message: 'Configuração salva. Segredos ficam cifrados no servidor e nunca voltam para a tela.' })
  }
  if (path === '/admin/rotate-key' && request.method === 'POST') {
    const body = parseJson(await readBody(request))
    if (typeof body.keyHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.keyHash)) return json(request, { ok: false, error: 'keyHash inválido.' }, 400)
    await setSetting(env, 'admin_key_hash', body.keyHash)
    return json(request, { ok: true, message: 'Chave de acesso trocada.' })
  }
  if (path === '/admin/test-data' && request.method === 'DELETE') {
    const events = await env.DB.prepare('DELETE FROM events WHERE test=1').run()
    const outbox = await env.DB.prepare('DELETE FROM outbox WHERE test=1').run()
    return json(request, { ok: true, deletedEvents: events.meta?.changes || 0, deletedOutbox: outbox.meta?.changes || 0 })
  }
  return json(request, { ok: false, error: 'Rota não encontrada.' }, 404)
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env)
    } catch (error) {
      return json(request, { ok: false, error: error instanceof Error ? error.message : 'Erro interno da ponte.' }, error?.status || 500)
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => { await ensureSchema(env); await processDue(env) })())
  },
}
