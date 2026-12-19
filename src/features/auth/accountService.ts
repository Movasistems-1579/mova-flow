// Backend de conta DEV/descartável da Missão 10.
//
// Não é o provedor de produção: nenhum projeto externo foi criado nesta
// rodada. Em produção, um provedor maduro (depois MOVA ID) verifica a
// identidade no servidor e alimenta AuthCore. Aqui, senhas e tokens só
// existem como hash; e-mail de verificação/reset nunca é enviado — o token
// dev é devolvido uma vez para a tela local mostrar o fluxo.
import {
  MultiworkspaceStore, FlowError,
  type PlanId, type Role, type Session, type Workspace, type WorkspaceBranding,
} from '../multiworkspace/multiworkspace'
import {
  AuthCore, normalizeEmail, sha256Hex,
  type InviteRole, type VerifiedIdentity,
} from './authCore'

interface DevUser {
  id: string; email: string; passwordHash: string; salt: string; iterations: number
  emailVerifiedAt: string | null; mfaSecret: string | null; mfaEnabled: boolean
  createdAt: string
}
interface DevToken {
  kind: 'verify' | 'reset'; userId: string; tokenHash: string
  expiresAt: string; usedAt: string | null
}
export interface AccountSnapshot {
  version: 1
  store: ReturnType<MultiworkspaceStore['snapshot']>
  auth: ReturnType<AuthCore['snapshot']>
  users: DevUser[]; tokens: DevToken[]
}
export interface AccountSession {
  token: string; session: Session; user: { id: string; email: string }
  workspace: Workspace; workspaces: Workspace[]
}

const ITERATIONS = 100_000
const enc = new TextEncoder()
function b64(bytes: Uint8Array): string {
  let s = ''; for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
function unb64(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
}
function random(bytes = 32): string { return b64(crypto.getRandomValues(new Uint8Array(bytes))) }
async function passwordHash(password: string, salt: string, iterations = ITERATIONS): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations }, key, 256)
  return b64(new Uint8Array(bits))
}
function equal(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
function assertPassword(password: string): void {
  if (!password || password.length < 10 || password.length > 128) {
    throw new FlowError('validation', 'Senha precisa ter entre 10 e 128 caracteres.')
  }
}
// TOTP RFC 6238 (SHA-1), só para MFA opcional do ambiente dev.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function base32(bytes: Uint8Array): string {
  let bits = 0; let value = 0; let out = ''
  for (const b of bytes) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5 } }
  if (bits) out += B32[(value << (5 - bits)) & 31]
  return out
}
function unbase32(secret: string): Uint8Array {
  let bits = 0; let value = 0; const out: number[] = []
  for (const ch of secret.replace(/=+$/g, '').toUpperCase()) {
    const i = B32.indexOf(ch); if (i < 0) throw new FlowError('validation', 'Segredo MFA inválido.')
    value = (value << 5) | i; bits += 5
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8 }
  }
  return new Uint8Array(out)
}
export async function totpCode(secret: string, atMs = Date.now()): Promise<string> {
  const counter = Math.floor(atMs / 30_000)
  const msg = new Uint8Array(8); let n = counter
  for (let i = 7; i >= 0; i--) { msg[i] = n & 255; n = Math.floor(n / 256) }
  const key = await crypto.subtle.importKey('raw', unbase32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg))
  const offset = sig[sig.length - 1] & 15
  const code = (((sig[offset] & 127) << 24) | (sig[offset + 1] << 16) | (sig[offset + 2] << 8) | sig[offset + 3]) % 1_000_000
  return String(code).padStart(6, '0')
}

export class DevAccountService {
  readonly store: MultiworkspaceStore
  readonly auth: AuthCore
  private users: DevUser[] = []
  private tokens: DevToken[] = []

  constructor(snapshot?: AccountSnapshot) {
    this.store = new MultiworkspaceStore(snapshot?.store)
    this.auth = new AuthCore(this.store)
    if (snapshot) {
      this.auth.restore(snapshot.auth)
      this.users = structuredClone(snapshot.users)
      this.tokens = structuredClone(snapshot.tokens)
    }
  }
  snapshot(): AccountSnapshot {
    return { version: 1, store: this.store.snapshot(), auth: this.auth.snapshot(),
      users: structuredClone(this.users), tokens: structuredClone(this.tokens) }
  }
  hasUsers(): boolean { return this.users.length > 0 }
  private userByEmail(email: string): DevUser | undefined {
    return this.users.find((u) => u.email === normalizeEmail(email))
  }
  private identity(user: DevUser): VerifiedIdentity {
    return { userId: user.id, email: user.email, emailVerified: Boolean(user.emailVerifiedAt),
      provider: 'mova-flow-dev', authenticatedAt: new Date().toISOString() }
  }
  private async makeUser(email: string, password: string, verified: boolean): Promise<DevUser> {
    assertPassword(password)
    const clean = normalizeEmail(email)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new FlowError('validation', 'E-mail inválido.')
    if (this.userByEmail(clean)) throw new FlowError('conflict', 'Já existe conta com este e-mail.')
    const salt = random(16)
    const user: DevUser = {
      id: `usr_${random(12)}`, email: clean, salt, iterations: ITERATIONS,
      passwordHash: await passwordHash(password, salt),
      emailVerifiedAt: verified ? new Date().toISOString() : null,
      mfaSecret: null, mfaEnabled: false, createdAt: new Date().toISOString(),
    }
    this.users.push(user); return user
  }
  private async issueDevToken(kind: DevToken['kind'], user: DevUser): Promise<string> {
    const token = random()
    this.tokens.push({ kind, userId: user.id, tokenHash: await sha256Hex(token),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(), usedAt: null })
    return token
  }
  private async peekDevToken(kind: DevToken['kind'], token: string):
    Promise<{ record: DevToken; user: DevUser }> {
    const hash = await sha256Hex(token || '')
    const record = this.tokens.find((t) => t.kind === kind && equal(t.tokenHash, hash))
    if (!record || record.usedAt || Date.parse(record.expiresAt) <= Date.now()) {
      throw new FlowError('unauthorized', 'Link inválido, expirado ou já utilizado.')
    }
    const user = this.users.find((u) => u.id === record.userId)
    if (!user) throw new FlowError('unauthorized', 'Conta não encontrada.')
    return { record, user }
  }
  private async consumeDevToken(kind: DevToken['kind'], token: string): Promise<DevUser> {
    const { record, user } = await this.peekDevToken(kind, token)
    record.usedAt = new Date().toISOString(); return user
  }

  /** Primeiro dono do ambiente dev. Depois disso, cadastro só por convite. */
  async bootstrapOwner(input: { email: string; password: string; workspaceName: string; plan?: PlanId }): Promise<AccountSession> {
    if (this.hasUsers()) throw new FlowError('forbidden', 'Cadastro fechado: peça um convite ao dono/admin.')
    const user = await this.makeUser(input.email, input.password, true)
    const workspace = this.store.createWorkspace(user.id, input.workspaceName, input.plan ?? 'profissional')
    return this.openSession(user, workspace.id)
  }

  async registerWithInvite(input: { inviteToken: string; email: string; password: string }):
    Promise<{ verificationTokenDev: string; message: string }> {
    if (!input.inviteToken) throw new FlowError('forbidden', 'Cadastro fechado: convite obrigatório.')
    await this.auth.validateInvitation(input.inviteToken, input.email)
    const user = await this.makeUser(input.email, input.password, false)
    // Guarda o convite só como hash pendente no token de verificação dev:
    // o aceite real acontece após confirmar e-mail, com o token original.
    const verificationTokenDev = await this.issueDevToken('verify', user)
    return { verificationTokenDev, message: 'Conta criada. Confirme o e-mail (token dev, sem envio real) e aceite o convite.' }
  }
  async verifyEmailAndAcceptInvite(input: { verificationToken: string; inviteToken: string }): Promise<AccountSession> {
    // Valida convite antes de gastar a verificação: se o aceite falhar
    // (convite errado/expirado/convidante removido), a conta não fica travada.
    const { record, user } = await this.peekDevToken('verify', input.verificationToken)
    await this.auth.validateInvitation(input.inviteToken, user.email)
    const wasVerified = user.emailVerifiedAt
    user.emailVerifiedAt = new Date().toISOString()
    try {
      const member = await this.auth.acceptInvitation(input.inviteToken, this.identity(user))
      record.usedAt = new Date().toISOString()
      return await this.openSession(user, member.workspaceId)
    } catch (error) {
      user.emailVerifiedAt = wasVerified
      throw error
    }
  }
  async login(input: { email: string; password: string; workspaceId?: string; mfaCode?: string; ip?: string }): Promise<AccountSession> {
    const email = normalizeEmail(input.email)
    this.auth.assertAttemptAllowed(`login:${email}:${input.ip || 'local'}`)
    const user = this.userByEmail(email)
    const candidate = user ? await passwordHash(input.password || '', user.salt, user.iterations) : ''
    if (!user || !equal(candidate, user.passwordHash)) {
      throw new FlowError('unauthorized', 'E-mail ou senha inválidos.')
    }
    if (!user.emailVerifiedAt) throw new FlowError('unauthorized', 'Confirme seu e-mail antes de entrar.')
    if (user.mfaEnabled) {
      const codes = await Promise.all([-30_000, 0, 30_000].map((d) => totpCode(user.mfaSecret!, Date.now() + d)))
      if (!input.mfaCode || !codes.includes(input.mfaCode.trim())) {
        throw new FlowError('unauthorized', 'Código MFA inválido.')
      }
    }
    this.auth.clearAttempts(`login:${email}:${input.ip || 'local'}`)
    const workspaces = this.store.listWorkspacesForUser(user.id)
    const workspace = workspaces.find((w) => w.id === input.workspaceId) ?? workspaces[0]
    if (!workspace) throw new FlowError('forbidden', 'Sua conta ainda não pertence a nenhuma empresa.')
    return this.openSession(user, workspace.id)
  }
  private async openSession(user: DevUser, workspaceId: string): Promise<AccountSession> {
    const issued = await this.auth.issueSession(this.identity(user), workspaceId)
    return { token: issued.token, session: issued.session,
      user: { id: user.id, email: user.email },
      workspace: this.store.getWorkspace(issued.session),
      workspaces: this.store.listWorkspacesForUser(user.id) }
  }
  async switchWorkspace(token: string, workspaceId: string): Promise<AccountSession> {
    const current = await this.auth.validateSession(token)
    const user = this.users.find((u) => u.id === current.userId)
    if (!user) throw new FlowError('unauthorized', 'Conta não encontrada.')
    const next = await this.openSession(user, workspaceId)
    await this.auth.revokeSession(token)
    return next
  }
  async logout(token: string): Promise<void> { await this.auth.revokeSession(token) }
  async logoutAll(token: string): Promise<number> {
    const session = await this.auth.validateSession(token)
    return this.auth.revokeAllSessions(session.userId)
  }
  async requestPasswordReset(email: string): Promise<{ resetTokenDev: string | null; message: string }> {
    const user = this.userByEmail(email)
    // Resposta genérica; token dev só existe neste ambiente descartável.
    return { resetTokenDev: user ? await this.issueDevToken('reset', user) : null,
      message: 'Se a conta existir, o fluxo de recuperação foi iniciado (sem envio real no dev).' }
  }
  async resetPassword(token: string, password: string): Promise<void> {
    assertPassword(password)
    const user = await this.consumeDevToken('reset', token)
    user.salt = random(16); user.iterations = ITERATIONS
    user.passwordHash = await passwordHash(password, user.salt)
    this.auth.revokeAllSessions(user.id)
  }
  async beginMfa(token: string): Promise<{ secret: string; otpauth: string }> {
    const session = await this.auth.validateSession(token)
    const user = this.users.find((u) => u.id === session.userId)!
    user.mfaSecret = base32(crypto.getRandomValues(new Uint8Array(20)))
    user.mfaEnabled = false
    return { secret: user.mfaSecret,
      otpauth: `otpauth://totp/MOVA%20Flow:${encodeURIComponent(user.email)}?secret=${user.mfaSecret}&issuer=MOVA%20Flow` }
  }
  async confirmMfa(token: string, code: string): Promise<void> {
    const session = await this.auth.validateSession(token)
    const user = this.users.find((u) => u.id === session.userId)!
    if (!user.mfaSecret || await totpCode(user.mfaSecret) !== code.trim()) {
      throw new FlowError('unauthorized', 'Código MFA inválido.')
    }
    user.mfaEnabled = true
  }

  async createWorkspace(token: string, name: string, plan: PlanId = 'inicial'): Promise<AccountSession> {
    const session = await this.auth.validateSession(token)
    const user = this.users.find((u) => u.id === session.userId)!
    const workspace = this.store.createWorkspace(user.id, name, plan)
    return this.switchWorkspace(token, workspace.id)
  }
  async updateBranding(token: string, patch: Partial<WorkspaceBranding>): Promise<Workspace> {
    return this.store.updateWorkspaceBranding(await this.auth.validateSession(token), patch)
  }
  async invite(token: string, email: string, role: InviteRole) {
    return this.auth.createInvitation(await this.auth.validateSession(token), { email, role })
  }
  async members(token: string) {
    const session = await this.auth.validateSession(token)
    return this.store.listMembers(session).map((m) => ({
      ...m, email: this.users.find((u) => u.id === m.userId)?.email ?? '(usuário externo)' }))
  }
  async invitations(token: string) {
    return this.auth.listInvitations(await this.auth.validateSession(token))
  }
  async revokeInvite(token: string, invitationId: string): Promise<void> {
    this.auth.revokeInvitation(await this.auth.validateSession(token), invitationId)
  }
  async changeRole(token: string, userId: string, role: Role) {
    return this.store.changeMemberRole(await this.auth.validateSession(token), userId, role)
  }
  async removeMember(token: string, userId: string): Promise<void> {
    const session = await this.auth.validateSession(token)
    this.store.removeMember(session, userId)
    // Sessões do removido deixam de validar pelo vínculo; revoga também o registro.
    this.auth.revokeWorkspaceSessions(userId, session.workspaceId)
  }
}
