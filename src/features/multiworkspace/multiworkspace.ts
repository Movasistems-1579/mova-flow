// MOVA Flow multiworkspace (Missões 3-4, dev local) — núcleo genérico, puro e
// testável. Produto para qualquer negócio: workspaces independentes, fluxos
// com gatilho/condições/ações, histórico/logs, reexecução, webhooks,
// conectores com credencial só por referência, permissões e limites de plano.
//
// HONESTIDADE DE ESCOPO: isto é o núcleo + armazenamento em memória/local.
// Não há login, servidor nem banco multi-tenant ligado: a sessão aqui é um
// objeto validado pelo núcleo (expiração, vínculo, papel), e a fronteira de
// isolamento é imposta em TODA operação para que o backend futuro (Worker/D1
// ou Supabase com RLS) replique a mesma regra. Nada aqui envia mensagem,
// chama rede ou guarda segredo em claro.
export type PlanId = 'inicial' | 'profissional' | 'empresarial' | 'personalizado'
export interface PlanLimits {
  workspacesPorDono: number; membros: number; fluxos: number
  execucoesMes: number; conectores: number; retencaoDias: number
}
export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  inicial: { workspacesPorDono: 1, membros: 3, fluxos: 10, execucoesMes: 500, conectores: 3, retencaoDias: 30 },
  profissional: { workspacesPorDono: 3, membros: 10, fluxos: 50, execucoesMes: 5000, conectores: 10, retencaoDias: 90 },
  empresarial: { workspacesPorDono: 10, membros: 30, fluxos: 250, execucoesMes: 50000, conectores: 40, retencaoDias: 365 },
  personalizado: { workspacesPorDono: 100, membros: 500, fluxos: 5000, execucoesMes: 1000000, conectores: 500, retencaoDias: 730 },
}
export type Role = 'owner' | 'admin' | 'editor' | 'operator' | 'viewer'
export type Permission =
  | 'workspace:read' | 'workspace:update' | 'workspace:delete' | 'workspace:export'
  | 'members:read' | 'members:manage' | 'flows:read' | 'flows:write' | 'flows:run'
  | 'executions:read' | 'connectors:read' | 'connectors:write' | 'audit:read'
  | 'integrations:read' | 'integrations:write'
const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ['workspace:read', 'workspace:update', 'workspace:delete', 'workspace:export', 'members:read', 'members:manage', 'flows:read', 'flows:write', 'flows:run', 'executions:read', 'connectors:read', 'connectors:write', 'audit:read', 'integrations:read', 'integrations:write'],
  admin: ['workspace:read', 'workspace:update', 'workspace:export', 'members:read', 'members:manage', 'flows:read', 'flows:write', 'flows:run', 'executions:read', 'connectors:read', 'connectors:write', 'audit:read', 'integrations:read', 'integrations:write'],
  editor: ['workspace:read', 'members:read', 'flows:read', 'flows:write', 'flows:run', 'executions:read', 'connectors:read', 'integrations:read'],
  operator: ['workspace:read', 'flows:read', 'flows:run', 'executions:read'],
  viewer: ['workspace:read', 'flows:read', 'executions:read'],
}
export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false
}

export interface Session { userId: string; workspaceId: string; role: Role; expiresAt: string; sessionId?: string }
export interface RevokedSession { sessionId: string; workspaceId: string; userId: string; revokedAt: string }
export interface WorkspaceBranding {
  logoUrl: string; primaryColor: string; modules: string[]
}
export interface Workspace {
  id: string; name: string; slug: string; ownerId: string; plan: PlanId
  branding?: WorkspaceBranding
  createdAt: string; updatedAt: string
}
export interface Member { workspaceId: string; userId: string; role: Role; invitedAt: string }
export type TriggerType = 'manual' | 'webhook' | 'schedule' | 'event'
export interface FlowTrigger { type: TriggerType; eventType?: string; cron?: string; webhookPath?: string }
export type ConditionOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'exists' | 'not_exists'
export interface FlowCondition { field: string; operator: ConditionOperator; value?: unknown }
export type ActionType = 'log' | 'set_variable' | 'webhook' | 'connector' | 'communication' | 'fail'
export interface FlowAction {
  id: string; type: ActionType; label: string
  config: Record<string, unknown>
}
export interface FlowDef {
  id: string; workspaceId: string; name: string; description: string
  enabled: boolean; trigger: FlowTrigger; conditions: FlowCondition[]
  actions: FlowAction[]; createdAt: string; updatedAt: string; version: number
}
export interface Connector {
  id: string; workspaceId: string; name: string; kind: string
  // Só referência opaca ao cofre (ex.: "vault:connectors/abc") + dica mascarada.
  credentialRef: string; credentialHint: string; createdAt: string
}
export type IntegrationKind = 'gestao' | 'connect' | 'webhook' | 'connector' | 'generic'
export type IntegrationStatus = 'configurada' | 'pausada' | 'erro'
export interface Integration {
  id: string; workspaceId: string; name: string; kind: IntegrationKind
  status: IntegrationStatus
  connectorId: string | null
  config: Record<string, unknown>
  createdAt: string; updatedAt: string
}
export type ExecutionStatus = 'succeeded' | 'failed' | 'skipped_conditions' | 'blocked_lgpd'
export interface ExecutionLog { at: string; level: 'info' | 'warn' | 'error'; message: string; data?: unknown }
export interface Execution {
  id: string; workspaceId: string; flowId: string; status: ExecutionStatus
  input: unknown; output: Record<string, unknown>; logs: ExecutionLog[]
  idempotencyKey: string | null; rerunOf: string | null
  startedAt: string; finishedAt: string
}
export interface AuditEntry {
  id: string; workspaceId: string; actorId: string; action: string
  targetId: string; at: string; hash: string; prevHash: string
}
export class FlowError extends Error {
  code: 'not_found' | 'forbidden' | 'unauthorized' | 'validation' | 'limit' | 'conflict'
  constructor(code: FlowError['code'], message: string) { super(message); this.code = code }
}
const notFound = () => new FlowError('not_found', 'Não encontrado neste workspace.')
const forbidden = () => new FlowError('forbidden', 'Sem permissão para esta ação neste workspace.')

// --- Redação / segredos -----------------------------------------------------
const SECRET_KEY_RE = /(secret|token|senha|password|api[_-]?key|authorization|credential(?!ref|hint)|private[_-]?key|bearer)/i
const SECRET_VALUE_RE = /(sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[profundidade]'
  if (typeof value === 'string') {
    if (SECRET_VALUE_RE.test(value)) return '[segredo removido]'
    return value
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
      .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[documento]')
      .replace(/\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?9?\d{4}[- ]?\d{4}\b/g, '[telefone]')
  }
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => redact(v, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY_RE.test(k) ? '[segredo removido]' : redact(v, depth + 1)
    }
    return out
  }
  return value
}
export function assertNoSecrets(value: unknown, path = 'config'): void {
  if (typeof value === 'string' && SECRET_VALUE_RE.test(value)) {
    throw new FlowError('validation', `Segredo em claro recusado em ${path}; use referência de credencial.`)
  }
  if (Array.isArray(value)) { value.forEach((v, i) => assertNoSecrets(v, `${path}[${i}]`)); return }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k) && typeof v === 'string' && v) {
        throw new FlowError('validation', `Campo "${k}" não pode guardar segredo; use credentialRef.`)
      }
      assertNoSecrets(v, `${path}.${k}`)
    }
  }
}

// --- SSRF (mesma política da Ponte, incl. IPv6 do PR #2) --------------------
export function isPrivateHost(hostname: string): boolean {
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
      || /^f[cd][0-9a-f]{2}:/.test(bare) || /^ff[0-9a-f]{2}:/.test(bare) || bare.startsWith('2001:db8:')
  }
  return false
}
export function validateWebhookUrl(value: unknown): string {
  let parsed: URL
  try { parsed = new URL(String(value || '')) } catch { throw new FlowError('validation', 'URL de webhook inválida.') }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || isPrivateHost(parsed.hostname)) {
    throw new FlowError('validation', 'Webhook precisa ser HTTPS público, sem credencial/query (SSRF).')
  }
  return parsed.toString()
}

// --- LGPD (vocabulário canônico reconciliado PR #3 + PR #4) -----------------
export const CANONICAL_LEGAL_BASES = new Set([
  'consentimento', 'execucao_contrato', 'procedimentos_preliminares_contrato',
  'obrigacao_legal', 'exercicio_direitos', 'legitimo_interesse',
  'protecao_da_vida', 'tutela_da_saude', 'protecao_do_credito',
])
const LEGAL_ALIASES: Record<string, string> = {
  execucao_de_contrato: 'execucao_contrato', execucao_do_contrato: 'execucao_contrato',
  procedimentos_preliminares: 'procedimentos_preliminares_contrato',
  procedimentos_preliminares_ao_contrato: 'procedimentos_preliminares_contrato',
  procedimentos_preliminares_relacionados_a_contrato: 'procedimentos_preliminares_contrato',
  exercicio_regular_de_direitos: 'exercicio_direitos', exercicio_regular_direitos: 'exercicio_direitos',
  cumprimento_obrigacao_legal: 'obrigacao_legal',
  cumprimento_de_obrigacao_legal: 'obrigacao_legal',
}
export function normalizeLegalBasis(value: unknown): string {
  const key = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/[\s-]+/g, '_').replace(/_+/g, '_')
  return LEGAL_ALIASES[key] || key
}
export function isOptedOut(data: Record<string, unknown>): boolean {
  return data.descadastrado === true || data.opt_out === true || data.unsubscribed === true || data.bloqueado === true
}
export function hasCommunicationBasis(data: Record<string, unknown>): boolean {
  if (isOptedOut(data)) return false
  if (data.consentimento === true) return true
  const finalidade = typeof data.finalidade === 'string' ? data.finalidade.trim() : ''
  return CANONICAL_LEGAL_BASES.has(normalizeLegalBasis(data.base_legal)) && finalidade.length >= 3 && finalidade.length <= 160
}

// --- Condições seguras (sem eval, sem prototype pollution) ------------------
const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/
const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor'])
export function getField(input: unknown, field: string): unknown {
  if (!FIELD_RE.test(field)) throw new FlowError('validation', `Campo de condição inválido: ${field}`)
  let cur: unknown = input
  for (const seg of field.split('.')) {
    if (FORBIDDEN_SEGMENTS.has(seg)) throw new FlowError('validation', `Campo proibido: ${field}`)
    if (!cur || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[seg]
  }
  return cur
}
export function evaluateCondition(condition: FlowCondition, input: unknown): boolean {
  const actual = getField(input, condition.field)
  const expected = condition.value
  switch (condition.operator) {
    case 'exists': return actual !== undefined && actual !== null
    case 'not_exists': return actual === undefined || actual === null
    case 'eq': return actual === expected
    case 'neq': return actual !== expected
    case 'gt': return typeof actual === 'number' && typeof expected === 'number' && actual > expected
    case 'gte': return typeof actual === 'number' && typeof expected === 'number' && actual >= expected
    case 'lt': return typeof actual === 'number' && typeof expected === 'number' && actual < expected
    case 'lte': return typeof actual === 'number' && typeof expected === 'number' && actual <= expected
    case 'contains':
      if (typeof actual === 'string' && typeof expected === 'string') return actual.includes(expected)
      if (Array.isArray(actual)) return actual.includes(expected)
      return false
    default: throw new FlowError('validation', `Operador desconhecido: ${String(condition.operator)}`)
  }
}

// --- HMAC de webhook (WebCrypto; segredo só entra como parâmetro do servidor)
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
export async function signWebhook(secret: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${body}`))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
export async function verifyWebhookSignature(
  secret: string, timestamp: string, body: string, signature: string,
  nowMs = Date.now(), toleranceMs = 5 * 60 * 1000,
): Promise<boolean> {
  const ts = Number(timestamp)
  if (!secret || !Number.isFinite(ts) || Math.abs(nowMs - ts) > toleranceMs) return false
  const expected = await signWebhook(secret, timestamp, body)
  return timingSafeEqual(expected, String(signature || '').toLowerCase())
}

// --- Hash encadeado da auditoria (dev; backend usa o mesmo desenho) --------
function chainHash(text: string): string {
  let h1 = 0xdeadbeef; let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

let seq = 0
function newId(prefix: string): string {
  seq += 1
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${rand}${seq.toString(36)}`
}
const nowIso = () => new Date().toISOString()
function slugify(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'workspace'
}

export interface StoreSnapshot {
  workspaces: Workspace[]; members: Member[]; flows: FlowDef[]
  connectors: Connector[]; executions: Execution[]; audit: AuditEntry[]
  integrations?: Integration[]; revokedSessions?: RevokedSession[]
}

export class MultiworkspaceStore {
  private workspaces = new Map<string, Workspace>()
  private members: Member[] = []
  private flows = new Map<string, FlowDef>()
  private connectors = new Map<string, Connector>()
  private executions = new Map<string, Execution>()
  private integrations = new Map<string, Integration>()
  private revokedSessions: RevokedSession[] = []
  private audit: AuditEntry[] = []
  private rate = new Map<string, number>()

  constructor(snapshot?: Partial<StoreSnapshot>) {
    for (const w of snapshot?.workspaces ?? []) this.workspaces.set(w.id, w)
    this.members = [...(snapshot?.members ?? [])]
    for (const f of snapshot?.flows ?? []) this.flows.set(f.id, f)
    for (const c of snapshot?.connectors ?? []) this.connectors.set(c.id, c)
    for (const e of snapshot?.executions ?? []) this.executions.set(e.id, e)
    for (const i of snapshot?.integrations ?? []) this.integrations.set(i.id, i)
    this.revokedSessions = [...(snapshot?.revokedSessions ?? [])]
    this.audit = [...(snapshot?.audit ?? [])]
  }
  snapshot(): StoreSnapshot {
    return structuredClone({
      workspaces: [...this.workspaces.values()], members: this.members,
      flows: [...this.flows.values()], connectors: [...this.connectors.values()],
      executions: [...this.executions.values()],
      integrations: [...this.integrations.values()], revokedSessions: this.revokedSessions,
      audit: this.audit,
    })
  }

  private logAudit(workspaceId: string, actorId: string, action: string, targetId: string): void {
    const prev = [...this.audit].reverse().find((a) => a.workspaceId === workspaceId)
    const at = nowIso(); const prevHash = prev?.hash ?? 'genesis'
    const hash = chainHash(`${prevHash}|${workspaceId}|${actorId}|${action}|${targetId}|${at}`)
    this.audit.push({ id: newId('aud'), workspaceId, actorId, action, targetId, at, hash, prevHash })
  }
  verifyAuditChain(workspaceId: string): boolean {
    let prevHash = 'genesis'
    for (const entry of this.audit.filter((a) => a.workspaceId === workspaceId)) {
      if (entry.prevHash !== prevHash) return false
      if (entry.hash !== chainHash(`${entry.prevHash}|${entry.workspaceId}|${entry.actorId}|${entry.action}|${entry.targetId}|${entry.at}`)) return false
      prevHash = entry.hash
    }
    return true
  }

  /** Valida sessão + vínculo + papel. Workspace de outro dono = not_found. */
  private authorize(session: Session, permission: Permission): Workspace {
    if (!session?.userId || !session.workspaceId || !session.expiresAt
      || Number.isNaN(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= Date.now()) {
      throw new FlowError('unauthorized', 'Sessão expirada ou inválida.')
    }
    if (session.sessionId && this.revokedSessions.some((r) => r.sessionId === session.sessionId)) {
      throw new FlowError('unauthorized', 'Sessão revogada (logout ou remoção). Entre de novo.')
    }
    const workspace = this.workspaces.get(session.workspaceId)
    const member = this.members.find((m) => m.workspaceId === session.workspaceId && m.userId === session.userId)
    if (!workspace || !member) throw notFound()
    // O papel vale o do vínculo, nunca o declarado na sessão (anti-escalação).
    if (!can(member.role, permission)) throw forbidden()
    return workspace
  }
  sessionFor(userId: string, workspaceId: string, ttlMs = 8 * 3600 * 1000): Session {
    const member = this.members.find((m) => m.workspaceId === workspaceId && m.userId === userId)
    if (!member || !this.workspaces.has(workspaceId)) throw notFound()
    return { userId, workspaceId, role: member.role, sessionId: newId('sess'), expiresAt: new Date(Date.now() + ttlMs).toISOString() }
  }

  /** Logout/revogação: a sessão deixa de valer mesmo antes de expirar. */
  revokeSession(session: Session): void {
    this.authorize(session, 'workspace:read')
    if (!session.sessionId) throw new FlowError('validation', 'Sessão sem identificador revogável.')
    if (!this.revokedSessions.some((r) => r.sessionId === session.sessionId)) {
      this.revokedSessions.push({
        sessionId: session.sessionId, workspaceId: session.workspaceId,
        userId: session.userId, revokedAt: nowIso(),
      })
    }
    this.logAudit(session.workspaceId, session.userId, 'session.revoked', session.sessionId)
  }
  private actorRole(session: Session): Role {
    const member = this.members.find((m) => m.workspaceId === session.workspaceId && m.userId === session.userId)
    if (!member) throw notFound()
    return member.role
  }

  createWorkspace(ownerId: string, name: string, plan: PlanId = 'inicial'): Workspace {
    const clean = String(name || '').trim()
    if (!ownerId || clean.length < 2 || clean.length > 80) throw new FlowError('validation', 'Nome do workspace inválido.')
    if (!PLAN_LIMITS[plan]) throw new FlowError('validation', 'Plano inválido.')
    const owned = [...this.workspaces.values()].filter((w) => w.ownerId === ownerId).length
    if (owned >= PLAN_LIMITS[plan].workspacesPorDono) {
      throw new FlowError('limit', `Limite de workspaces do plano ${plan} atingido.`)
    }
    const workspace: Workspace = {
      id: newId('ws'), name: clean, slug: slugify(clean), ownerId, plan,
      branding: { logoUrl: '', primaryColor: '#111111', modules: ['fotos', 'automacao'] },
      createdAt: nowIso(), updatedAt: nowIso(),
    }
    this.workspaces.set(workspace.id, workspace)
    this.members.push({ workspaceId: workspace.id, userId: ownerId, role: 'owner', invitedAt: nowIso() })
    this.logAudit(workspace.id, ownerId, 'workspace.created', workspace.id)
    return structuredClone(workspace)
  }
  listWorkspacesForUser(userId: string): Workspace[] {
    const ids = new Set(this.members.filter((m) => m.userId === userId).map((m) => m.workspaceId))
    return [...this.workspaces.values()].filter((w) => ids.has(w.id)).map((w) => structuredClone(w))
  }
  getWorkspace(session: Session): Workspace {
    return structuredClone(this.authorize(session, 'workspace:read'))
  }
  renameWorkspace(session: Session, name: string): Workspace {
    const ws = this.authorize(session, 'workspace:update')
    const clean = String(name || '').trim()
    if (clean.length < 2 || clean.length > 80) throw new FlowError('validation', 'Nome inválido.')
    ws.name = clean; ws.slug = slugify(clean); ws.updatedAt = nowIso()
    this.logAudit(ws.id, session.userId, 'workspace.renamed', ws.id)
    return structuredClone(ws)
  }
  updateWorkspaceBranding(session: Session, patch: Partial<WorkspaceBranding>): Workspace {
    const ws = this.authorize(session, 'workspace:update')
    const current = ws.branding ?? { logoUrl: '', primaryColor: '#111111', modules: ['fotos', 'automacao'] }
    const logoUrl = patch.logoUrl === undefined ? current.logoUrl : String(patch.logoUrl).trim()
    if (logoUrl && (!logoUrl.startsWith('https://') || logoUrl.length > 500)) {
      throw new FlowError('validation', 'Logo precisa ser URL HTTPS curta; foto/logo embutida não entra nesta etapa.')
    }
    const primaryColor = patch.primaryColor === undefined ? current.primaryColor : String(patch.primaryColor).trim()
    if (!/^#[0-9a-fA-F]{6}$/.test(primaryColor)) throw new FlowError('validation', 'Cor principal inválida.')
    const modules = patch.modules === undefined ? current.modules
      : [...new Set(patch.modules.map((m) => String(m).trim().toLowerCase()).filter(Boolean))]
    if (!modules.length || modules.length > 20 || modules.some((m) => !/^[a-z0-9-]{2,32}$/.test(m))) {
      throw new FlowError('validation', 'Módulos inválidos.')
    }
    ws.branding = { logoUrl, primaryColor, modules }
    ws.updatedAt = nowIso()
    this.logAudit(ws.id, session.userId, 'workspace.branding_updated', ws.id)
    return structuredClone(ws)
  }
  usage(session: Session): { plan: PlanId; limits: PlanLimits; membros: number; fluxos: number; conectores: number; integracoes: number; execucoesMes: number } {
    const ws = this.authorize(session, 'workspace:read')
    const month = nowIso().slice(0, 7)
    return {
      plan: ws.plan, limits: PLAN_LIMITS[ws.plan],
      membros: this.members.filter((m) => m.workspaceId === ws.id).length,
      fluxos: [...this.flows.values()].filter((f) => f.workspaceId === ws.id).length,
      conectores: [...this.connectors.values()].filter((c) => c.workspaceId === ws.id).length,
      integracoes: [...this.integrations.values()].filter((i) => i.workspaceId === ws.id).length,
      execucoesMes: [...this.executions.values()].filter((e) => e.workspaceId === ws.id && e.startedAt.startsWith(month)).length,
    }
  }

  listMembers(session: Session): Member[] {
    const ws = this.authorize(session, 'members:read')
    return structuredClone(this.members.filter((m) => m.workspaceId === ws.id))
  }
  addMember(session: Session, userId: string, role: Role): Member {
    const ws = this.authorize(session, 'members:manage')
    if (!userId || !ROLE_PERMISSIONS[role]) throw new FlowError('validation', 'Membro/papel inválido.')
    if (role === 'owner') throw new FlowError('validation', 'Dono não se cria por convite; transferência é fluxo próprio.')
    // Anti-escalação (Missão 4): admin não cria outro admin; só o dono.
    if (role === 'admin' && this.actorRole(session) !== 'owner') throw forbidden()
    if (this.members.some((m) => m.workspaceId === ws.id && m.userId === userId)) {
      throw new FlowError('conflict', 'Usuário já é membro deste workspace.')
    }
    if (this.members.filter((m) => m.workspaceId === ws.id).length >= PLAN_LIMITS[ws.plan].membros) {
      throw new FlowError('limit', 'Limite de membros do plano atingido.')
    }
    const member: Member = { workspaceId: ws.id, userId, role, invitedAt: nowIso() }
    this.members.push(member)
    this.logAudit(ws.id, session.userId, 'member.added', userId)
    return structuredClone(member)
  }
  changeMemberRole(session: Session, userId: string, role: Role): Member {
    const ws = this.authorize(session, 'members:manage')
    if (!ROLE_PERMISSIONS[role] || role === 'owner') {
      throw new FlowError('validation', 'Papel inválido; dono só por transferência própria.')
    }
    const target = this.members.find((m) => m.workspaceId === ws.id && m.userId === userId)
    if (!target) throw notFound()
    if (target.role === 'owner') throw new FlowError('validation', 'O papel do dono não muda por aqui.')
    // Promover a admin ou mexer em admin: só o dono (anti-escalação).
    if ((role === 'admin' || target.role === 'admin') && this.actorRole(session) !== 'owner') throw forbidden()
    target.role = role
    this.logAudit(ws.id, session.userId, 'member.role_changed', userId)
    return structuredClone(target)
  }
  removeMember(session: Session, userId: string): void {
    const ws = this.authorize(session, 'members:manage')
    const target = this.members.find((m) => m.workspaceId === ws.id && m.userId === userId)
    if (!target) throw notFound()
    if (target.role === 'owner') throw new FlowError('validation', 'O dono não pode ser removido.')
    if (target.role === 'admin' && this.actorRole(session) !== 'owner' && session.userId !== userId) throw forbidden()
    this.members = this.members.filter((m) => m !== target)
    this.logAudit(ws.id, session.userId, 'member.removed', userId)
  }

  private validateFlowInput(input: { name: string; trigger: FlowTrigger; conditions?: FlowCondition[]; actions?: FlowAction[] }): void {
    if (!String(input.name || '').trim() || input.name.length > 120) throw new FlowError('validation', 'Nome do fluxo inválido.')
    if (!['manual', 'webhook', 'schedule', 'event'].includes(input.trigger?.type)) throw new FlowError('validation', 'Gatilho inválido.')
    if (input.trigger.type === 'event' && !input.trigger.eventType?.trim()) throw new FlowError('validation', 'Gatilho de evento exige tipo de evento.')
    if (input.trigger.type === 'schedule' && !/^[\d*/,\- ]+$/.test(input.trigger.cron || '')) throw new FlowError('validation', 'Agendamento (cron) inválido.')
    for (const c of input.conditions ?? []) { getField({}, c.field); evaluateCondition({ ...c, operator: c.operator }, {}) }
    for (const a of input.actions ?? []) {
      if (!['log', 'set_variable', 'webhook', 'connector', 'communication', 'fail'].includes(a.type)) {
        throw new FlowError('validation', `Ação inválida: ${String(a.type)}`)
      }
      assertNoSecrets(a.config ?? {})
      if (a.type === 'webhook') validateWebhookUrl(a.config?.url)
      if (a.type === 'connector' && typeof a.config?.connectorId !== 'string') {
        throw new FlowError('validation', 'Ação de conector exige connectorId do próprio workspace.')
      }
    }
  }
  createFlow(session: Session, input: { name: string; description?: string; trigger: FlowTrigger; conditions?: FlowCondition[]; actions?: FlowAction[]; enabled?: boolean }): FlowDef {
    const ws = this.authorize(session, 'flows:write')
    this.validateFlowInput(input)
    if ([...this.flows.values()].filter((f) => f.workspaceId === ws.id).length >= PLAN_LIMITS[ws.plan].fluxos) {
      throw new FlowError('limit', 'Limite de fluxos do plano atingido.')
    }
    for (const a of input.actions ?? []) {
      if (a.type === 'connector') {
        const connector = this.connectors.get(String(a.config.connectorId))
        if (!connector || connector.workspaceId !== ws.id) throw notFound()
      }
    }
    const flow: FlowDef = {
      id: newId('flow'), workspaceId: ws.id, name: input.name.trim(),
      description: String(input.description || '').slice(0, 500),
      enabled: input.enabled !== false, trigger: structuredClone(input.trigger),
      conditions: structuredClone(input.conditions ?? []),
      actions: structuredClone((input.actions ?? []).map((a) => ({ ...a, id: a.id || newId('act') }))),
      createdAt: nowIso(), updatedAt: nowIso(), version: 1,
    }
    this.flows.set(flow.id, flow)
    this.logAudit(ws.id, session.userId, 'flow.created', flow.id)
    return structuredClone(flow)
  }
  private flowIn(session: Session, flowId: string, permission: Permission): FlowDef {
    const ws = this.authorize(session, permission)
    const flow = this.flows.get(flowId)
    if (!flow || flow.workspaceId !== ws.id) throw notFound()
    return flow
  }
  listFlows(session: Session): FlowDef[] {
    const ws = this.authorize(session, 'flows:read')
    return [...this.flows.values()].filter((f) => f.workspaceId === ws.id).map((f) => structuredClone(f))
  }
  getFlow(session: Session, flowId: string): FlowDef { return structuredClone(this.flowIn(session, flowId, 'flows:read')) }
  updateFlow(session: Session, flowId: string, patch: Partial<Pick<FlowDef, 'name' | 'description' | 'enabled' | 'trigger' | 'conditions' | 'actions'>>): FlowDef {
    const flow = this.flowIn(session, flowId, 'flows:write')
    const next = { ...flow, ...structuredClone(patch) }
    this.validateFlowInput(next)
    // Mesmo guarda da criação (Missão 4): editar não injeta conector alheio.
    for (const a of next.actions) {
      if (a.type === 'connector') {
        const connector = this.connectors.get(String(a.config.connectorId))
        if (!connector || connector.workspaceId !== flow.workspaceId) throw notFound()
      }
    }
    Object.assign(flow, next, { updatedAt: nowIso(), version: flow.version + 1 })
    this.logAudit(flow.workspaceId, session.userId, 'flow.updated', flow.id)
    return structuredClone(flow)
  }
  duplicateFlow(session: Session, flowId: string): FlowDef {
    const flow = this.flowIn(session, flowId, 'flows:write')
    return this.createFlow(session, {
      name: `${flow.name} (cópia)`.slice(0, 120), description: flow.description,
      trigger: flow.trigger, conditions: flow.conditions, actions: flow.actions, enabled: false,
    })
  }
  deleteFlow(session: Session, flowId: string): void {
    const flow = this.flowIn(session, flowId, 'flows:write')
    this.flows.delete(flow.id)
    this.logAudit(flow.workspaceId, session.userId, 'flow.deleted', flow.id)
  }

  createConnector(session: Session, input: { name: string; kind: string; credentialRef: string; credentialHint?: string }): Connector {
    const ws = this.authorize(session, 'connectors:write')
    if (!String(input.name || '').trim() || !String(input.kind || '').trim()) throw new FlowError('validation', 'Conector inválido.')
    // Credencial só por referência opaca ao cofre — nunca o segredo.
    if (!/^(vault|secret-manager|kms):[A-Za-z0-9/_.\-]{3,200}$/.test(input.credentialRef || '')) {
      throw new FlowError('validation', 'credentialRef precisa ser referência de cofre (vault:…), nunca o segredo.')
    }
    assertNoSecrets({ hint: input.credentialHint || '' })
    if ([...this.connectors.values()].filter((c) => c.workspaceId === ws.id).length >= PLAN_LIMITS[ws.plan].conectores) {
      throw new FlowError('limit', 'Limite de conectores do plano atingido.')
    }
    const connector: Connector = {
      id: newId('conn'), workspaceId: ws.id, name: input.name.trim(), kind: input.kind.trim(),
      credentialRef: input.credentialRef, credentialHint: String(input.credentialHint || '••••').slice(0, 40),
      createdAt: nowIso(),
    }
    this.connectors.set(connector.id, connector)
    this.logAudit(ws.id, session.userId, 'connector.created', connector.id)
    return structuredClone(connector)
  }
  listConnectors(session: Session): Connector[] {
    const ws = this.authorize(session, 'connectors:read')
    return [...this.connectors.values()].filter((c) => c.workspaceId === ws.id).map((c) => structuredClone(c))
  }
  deleteConnector(session: Session, connectorId: string): void {
    const ws = this.authorize(session, 'connectors:write')
    const connector = this.connectors.get(connectorId)
    if (!connector || connector.workspaceId !== ws.id) throw notFound()
    this.connectors.delete(connectorId)
    this.logAudit(ws.id, session.userId, 'connector.deleted', connectorId)
  }
  getConnector(session: Session, connectorId: string): Connector {
    const ws = this.authorize(session, 'connectors:read')
    const connector = this.connectors.get(connectorId)
    if (!connector || connector.workspaceId !== ws.id) throw notFound()
    return structuredClone(connector)
  }
  /** Rotação de credencial: troca só a referência de cofre, auditada. */
  rotateConnectorCredential(session: Session, connectorId: string, credentialRef: string, credentialHint?: string): Connector {
    const ws = this.authorize(session, 'connectors:write')
    const connector = this.connectors.get(connectorId)
    if (!connector || connector.workspaceId !== ws.id) throw notFound()
    if (!/^(vault|secret-manager|kms):[A-Za-z0-9/_.\-]{3,200}$/.test(credentialRef || '')) {
      throw new FlowError('validation', 'credentialRef precisa ser referência de cofre (vault:…), nunca o segredo.')
    }
    assertNoSecrets({ hint: credentialHint || '' })
    connector.credentialRef = credentialRef
    if (credentialHint !== undefined) connector.credentialHint = String(credentialHint || '••••').slice(0, 40)
    this.logAudit(ws.id, session.userId, 'connector.credential_rotated', connector.id)
    return structuredClone(connector)
  }

  // --- Integrações genéricas por workspace (Missão 4) ----------------------
  // Gestão/Connect são integrações do produto genérico, não o limite dele.
  // Config sem segredo; conector vinculado precisa ser do próprio tenant.
  private validateIntegrationInput(ws: Workspace, input: { name: string; kind: IntegrationKind; connectorId?: string | null; config?: Record<string, unknown> }): void {
    if (!String(input.name || '').trim() || input.name.length > 120) throw new FlowError('validation', 'Nome da integração inválido.')
    if (!['gestao', 'connect', 'webhook', 'connector', 'generic'].includes(input.kind)) {
      throw new FlowError('validation', 'Tipo de integração inválido.')
    }
    assertNoSecrets(input.config ?? {})
    if (input.config && typeof input.config.url === 'string') validateWebhookUrl(input.config.url)
    if (input.connectorId) {
      const connector = this.connectors.get(input.connectorId)
      if (!connector || connector.workspaceId !== ws.id) throw notFound()
    }
  }
  createIntegration(session: Session, input: { name: string; kind: IntegrationKind; connectorId?: string | null; config?: Record<string, unknown> }): Integration {
    const ws = this.authorize(session, 'integrations:write')
    this.validateIntegrationInput(ws, input)
    if ([...this.integrations.values()].filter((i) => i.workspaceId === ws.id).length >= PLAN_LIMITS[ws.plan].conectores) {
      throw new FlowError('limit', 'Limite de integrações do plano atingido.')
    }
    const integration: Integration = {
      id: newId('int'), workspaceId: ws.id, name: input.name.trim(), kind: input.kind,
      status: 'configurada', connectorId: input.connectorId ?? null,
      config: structuredClone(input.config ?? {}), createdAt: nowIso(), updatedAt: nowIso(),
    }
    this.integrations.set(integration.id, integration)
    this.logAudit(ws.id, session.userId, 'integration.created', integration.id)
    return structuredClone(integration)
  }
  private integrationIn(session: Session, integrationId: string, permission: Permission): Integration {
    const ws = this.authorize(session, permission)
    const integration = this.integrations.get(integrationId)
    if (!integration || integration.workspaceId !== ws.id) throw notFound()
    return integration
  }
  listIntegrations(session: Session): Integration[] {
    const ws = this.authorize(session, 'integrations:read')
    return [...this.integrations.values()].filter((i) => i.workspaceId === ws.id).map((i) => structuredClone(i))
  }
  getIntegration(session: Session, integrationId: string): Integration {
    return structuredClone(this.integrationIn(session, integrationId, 'integrations:read'))
  }
  updateIntegration(session: Session, integrationId: string, patch: Partial<Pick<Integration, 'name' | 'status' | 'connectorId' | 'config'>>): Integration {
    const integration = this.integrationIn(session, integrationId, 'integrations:write')
    const ws = this.workspaces.get(integration.workspaceId)!
    const next = { ...integration, ...structuredClone(patch) }
    if (!['configurada', 'pausada', 'erro'].includes(next.status)) throw new FlowError('validation', 'Status de integração inválido.')
    this.validateIntegrationInput(ws, next)
    Object.assign(integration, next, { updatedAt: nowIso() })
    this.logAudit(integration.workspaceId, session.userId, 'integration.updated', integration.id)
    return structuredClone(integration)
  }
  deleteIntegration(session: Session, integrationId: string): void {
    const integration = this.integrationIn(session, integrationId, 'integrations:write')
    this.integrations.delete(integrationId)
    this.logAudit(integration.workspaceId, session.userId, 'integration.deleted', integrationId)
  }

  private checkRate(workspaceId: string, bucket: string, limit: number): void {
    const minute = Math.floor(Date.now() / 60000)
    const key = `${workspaceId}:${bucket}:${minute}`
    const count = (this.rate.get(key) || 0) + 1
    this.rate.set(key, count)
    if (count > limit) throw new FlowError('limit', 'Muitas execuções neste minuto; tente de novo em instantes.')
  }

  runFlow(session: Session, flowId: string, input: unknown = {}, opts: { idempotencyKey?: string; rerunOf?: string } = {}): Execution {
    const flow = this.flowIn(session, flowId, 'flows:run')
    const ws = this.workspaces.get(flow.workspaceId)!
    this.checkRate(ws.id, 'run', 120)
    if (opts.idempotencyKey) {
      const existing = [...this.executions.values()].find(
        (e) => e.workspaceId === ws.id && e.idempotencyKey === opts.idempotencyKey)
      if (existing) return structuredClone(existing)
    }
    const month = nowIso().slice(0, 7)
    const used = [...this.executions.values()].filter((e) => e.workspaceId === ws.id && e.startedAt.startsWith(month)).length
    if (used >= PLAN_LIMITS[ws.plan].execucoesMes) throw new FlowError('limit', 'Limite mensal de execuções do plano atingido.')
    const startedAt = nowIso()
    const logs: ExecutionLog[] = [{ at: startedAt, level: 'info', message: `Fluxo "${flow.name}" iniciado (${flow.trigger.type}).`, data: redact(input) }]
    const output: Record<string, unknown> = {}
    let status: ExecutionStatus = 'succeeded'
    const data = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
    try {
      if (!flow.enabled) throw new FlowError('validation', 'Fluxo pausado; ative para executar.')
      const conditionsOk = flow.conditions.every((c) => evaluateCondition(c, input))
      if (!conditionsOk) {
        status = 'skipped_conditions'
        logs.push({ at: nowIso(), level: 'info', message: 'Condições não atendidas; nenhuma ação executada.' })
      } else {
        for (const action of flow.actions) {
          if (action.type === 'log') {
            logs.push({ at: nowIso(), level: 'info', message: String(action.config.message || action.label).slice(0, 300), data: redact(action.config) })
          } else if (action.type === 'set_variable') {
            const key = String(action.config.key || '')
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || FORBIDDEN_SEGMENTS.has(key)) throw new FlowError('validation', 'Variável inválida.')
            output[key] = redact(action.config.value ?? getField(input, String(action.config.fromField || '')))
            logs.push({ at: nowIso(), level: 'info', message: `Variável ${key} definida.` })
          } else if (action.type === 'webhook') {
            const url = validateWebhookUrl(action.config.url)
            // Dev local: NÃO chama rede. Registra intenção auditável; a entrega
            // real é do backend (Worker) com HMAC/SSRF/rate da Ponte.
            output[`webhook_${action.id}`] = { queued: true, host: new URL(url).hostname }
            logs.push({ at: nowIso(), level: 'info', message: `Webhook enfileirado para ${new URL(url).hostname} (sem envio no dev local).` })
          } else if (action.type === 'connector') {
            const connector = this.connectors.get(String(action.config.connectorId))
            if (!connector || connector.workspaceId !== ws.id) throw notFound()
            output[`connector_${action.id}`] = { queued: true, connector: connector.name, kind: connector.kind }
            logs.push({ at: nowIso(), level: 'info', message: `Conector ${connector.name} enfileirado (credencial por referência, sem segredo no log).` })
          } else if (action.type === 'communication') {
            if (!hasCommunicationBasis(data)) {
              status = 'blocked_lgpd'
              logs.push({ at: nowIso(), level: 'warn', message: isOptedOut(data)
                ? 'Bloqueado por LGPD: contato descadastrado/bloqueado.'
                : 'Bloqueado por LGPD: sem consentimento ou base legal canônica + finalidade.' })
              break
            }
            output[`communication_${action.id}`] = { queued: true, baseLegal: normalizeLegalBasis(data.base_legal) || 'consentimento' }
            logs.push({ at: nowIso(), level: 'info', message: 'Comunicação enfileirada para aprovação (nada enviado no dev local).' })
          } else if (action.type === 'fail') {
            throw new FlowError('validation', String(action.config.message || 'Falha solicitada pela ação.'))
          }
        }
      }
    } catch (error) {
      status = 'failed'
      logs.push({ at: nowIso(), level: 'error', message: error instanceof Error ? error.message : 'Falha desconhecida.' })
    }
    const execution: Execution = {
      id: newId('exec'), workspaceId: ws.id, flowId: flow.id, status,
      input: redact(structuredClone(input ?? {})), output, logs,
      idempotencyKey: opts.idempotencyKey ?? null, rerunOf: opts.rerunOf ?? null,
      startedAt, finishedAt: nowIso(),
    }
    this.executions.set(execution.id, execution)
    this.logAudit(ws.id, session.userId, `execution.${status}`, execution.id)
    return structuredClone(execution)
  }
  listExecutions(session: Session, flowId?: string): Execution[] {
    const ws = this.authorize(session, 'executions:read')
    return [...this.executions.values()]
      .filter((e) => e.workspaceId === ws.id && (!flowId || e.flowId === flowId))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((e) => structuredClone(e))
  }
  getExecution(session: Session, executionId: string): Execution {
    const ws = this.authorize(session, 'executions:read')
    const execution = this.executions.get(executionId)
    if (!execution || execution.workspaceId !== ws.id) throw notFound()
    return structuredClone(execution)
  }
  rerunExecution(session: Session, executionId: string): Execution {
    const original = this.getExecution(session, executionId)
    // Reexecução = nova execução com a mesma entrada (já redigida) e linhagem.
    return this.runFlow(session, original.flowId, structuredClone(original.input), { rerunOf: original.id })
  }

  listAudit(session: Session): AuditEntry[] {
    const ws = this.authorize(session, 'audit:read')
    return structuredClone(this.audit.filter((a) => a.workspaceId === ws.id))
  }
  exportWorkspace(session: Session): Record<string, unknown> {
    const ws = this.authorize(session, 'workspace:export')
    const data = {
      app: 'mova-flow', kind: 'workspace-export', version: 1, exportedAt: nowIso(),
      workspace: structuredClone(ws),
      members: this.members.filter((m) => m.workspaceId === ws.id),
      flows: [...this.flows.values()].filter((f) => f.workspaceId === ws.id),
      // Conectores vão só com referência/hint — segredo nunca existe aqui.
      connectors: [...this.connectors.values()].filter((c) => c.workspaceId === ws.id),
      integrations: [...this.integrations.values()].filter((i) => i.workspaceId === ws.id),
      executions: [...this.executions.values()].filter((e) => e.workspaceId === ws.id),
      audit: this.audit.filter((a) => a.workspaceId === ws.id),
    }
    const clean = redact(structuredClone(data)) as Record<string, unknown>
    this.logAudit(ws.id, session.userId, 'workspace.exported', ws.id)
    return clean
  }
  deleteWorkspace(session: Session, confirmationName: string): void {
    const ws = this.authorize(session, 'workspace:delete')
    if (confirmationName !== ws.name) throw new FlowError('validation', 'Digite o nome exato do workspace para excluir.')
    for (const f of [...this.flows.values()]) if (f.workspaceId === ws.id) this.flows.delete(f.id)
    for (const c of [...this.connectors.values()]) if (c.workspaceId === ws.id) this.connectors.delete(c.id)
    for (const i of [...this.integrations.values()]) if (i.workspaceId === ws.id) this.integrations.delete(i.id)
    this.revokedSessions = this.revokedSessions.filter((r) => r.workspaceId !== ws.id)
    for (const e of [...this.executions.values()]) if (e.workspaceId === ws.id) this.executions.delete(e.id)
    this.members = this.members.filter((m) => m.workspaceId !== ws.id)
    this.workspaces.delete(ws.id)
    // Lápide de auditoria mínima (sem dado do workspace) fora do escopo apagado.
    this.audit = this.audit.filter((a) => a.workspaceId !== ws.id)
    this.logAudit('__deleted__', session.userId, 'workspace.deleted', ws.id)
  }
  /** Retenção: apaga execuções vencidas do workspace (dry-run por padrão). */
  purgeExpiredExecutions(session: Session, { dryRun = true, now = new Date() } = {}): { candidates: number; deleted: number; dryRun: boolean } {
    const ws = this.authorize(session, 'workspace:update')
    const cutoff = new Date(now.getTime() - PLAN_LIMITS[ws.plan].retencaoDias * 86400000).toISOString()
    const expired = [...this.executions.values()].filter((e) => e.workspaceId === ws.id && e.startedAt < cutoff)
    if (!dryRun) for (const e of expired) this.executions.delete(e.id)
    if (!dryRun && expired.length) this.logAudit(ws.id, session.userId, 'executions.purged', String(expired.length))
    return { candidates: expired.length, deleted: dryRun ? 0 : expired.length, dryRun }
  }
}

// --- Persistência local com integridade (Missão 4) --------------------------
// Formato versionado + checksum: adulteração/corrupção do armazenamento
// local é recusada em vez de carregar estado parcial ou de outro tenant.
// Registros órfãos (workspace inexistente) e segredo em claro também
// recusam a carga inteira (fail-closed). Backend futuro replica a regra
// com FK/RLS; aqui é a fronteira do dev local.
export interface PersistedStore {
  app: 'mova-flow'; kind: 'multiworkspace-store'; version: 2
  savedAt: string; checksum: string; snapshot: StoreSnapshot
}
export function serializeStore(store: MultiworkspaceStore): string {
  const snapshot = store.snapshot()
  const persisted: PersistedStore = {
    app: 'mova-flow', kind: 'multiworkspace-store', version: 2,
    savedAt: nowIso(), checksum: chainHash(JSON.stringify(snapshot)), snapshot,
  }
  return JSON.stringify(persisted)
}
export function deserializeStore(raw: string): MultiworkspaceStore {
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { throw new FlowError('validation', 'Armazenamento local corrompido (JSON inválido).') }
  // Compatibilidade: formato da Missão 3 (snapshot cru) ainda carrega,
  // passando pela mesma validação de integridade referencial abaixo.
  const isPersisted = Boolean(parsed) && typeof parsed === 'object'
    && (parsed as PersistedStore).kind === 'multiworkspace-store'
  const snapshot = (isPersisted ? (parsed as PersistedStore).snapshot : parsed) as StoreSnapshot
  if (isPersisted) {
    const p = parsed as PersistedStore
    if (p.version !== 2 || chainHash(JSON.stringify(p.snapshot)) !== p.checksum) {
      throw new FlowError('validation', 'Armazenamento local adulterado ou de versão desconhecida; carga recusada.')
    }
  }
  if (!snapshot || !Array.isArray(snapshot.workspaces) || !Array.isArray(snapshot.members)) {
    throw new FlowError('validation', 'Armazenamento local sem estrutura de workspaces; carga recusada.')
  }
  const wsIds = new Set(snapshot.workspaces.map((w) => w.id))
  const orphans = [
    ...(snapshot.members ?? []), ...(snapshot.flows ?? []),
    ...(snapshot.connectors ?? []), ...(snapshot.executions ?? []),
    ...(snapshot.integrations ?? []),
  ].filter((r) => !wsIds.has(r.workspaceId))
  if (orphans.length) {
    throw new FlowError('validation', 'Armazenamento local com registros de workspace inexistente; carga recusada.')
  }
  assertNoSecrets(snapshot.flows ?? [])
  assertNoSecrets(snapshot.integrations ?? [])
  for (const c of snapshot.connectors ?? []) {
    if (!/^(vault|secret-manager|kms):/.test(c.credentialRef || '')) {
      throw new FlowError('validation', 'Conector persistido sem referência de cofre; carga recusada.')
    }
  }
  const store = new MultiworkspaceStore(snapshot)
  for (const ws of snapshot.workspaces) {
    if (!store.verifyAuditChain(ws.id)) {
      throw new FlowError('validation', 'Auditoria persistida não confere (cadeia quebrada); carga recusada.')
    }
  }
  return store
}
