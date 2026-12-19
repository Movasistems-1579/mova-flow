// MOVA Flow — núcleo de autenticação da Missão 10 (desenvolvimento).
//
// Fronteira de segurança: este módulo NÃO verifica senha nem JWT. Ele recebe
// uma identidade já verificada pelo adaptador do servidor (provedor maduro
// hoje, futuro MOVA ID depois) e impõe convite, sessão revogável, papel e
// isolamento por workspace. Nunca chame estas funções direto do navegador
// com dados inventados pelo cliente.
import {
  FlowError,
  MultiworkspaceStore,
  type Member,
  type Role,
  type Session,
} from '../multiworkspace/multiworkspace'

export type InviteRole = Exclude<Role, 'owner' | 'operator'>

export interface VerifiedIdentity {
  userId: string
  email: string
  emailVerified: boolean
  provider: string
  authenticatedAt: string
}

export interface IdentityProvider {
  /** Verifica credencial/JWT no servidor e devolve identidade confiável. */
  verifyCredential(credential: string): Promise<VerifiedIdentity>
}

export interface Invitation {
  id: string
  workspaceId: string
  email: string
  role: InviteRole
  invitedBy: string
  tokenHash: string
  createdAt: string
  expiresAt: string
  acceptedAt: string | null
  acceptedBy: string | null
  revokedAt: string | null
}

export interface CreatedInvitation {
  invitation: Omit<Invitation, 'tokenHash'>
  /** Mostrar uma única vez ao canal de convite; nunca persistir em claro. */
  token: string
}

interface SessionRecord {
  idHash: string
  userId: string
  workspaceId: string
  createdAt: string
  expiresAt: string
  revokedAt: string | null
}

export interface IssuedSession {
  /** Valor opaco para cookie HttpOnly do servidor; guardar só o hash. */
  token: string
  session: Session
}

const INVITE_TTL_MS = 72 * 3600 * 1000
const SESSION_TTL_MS = 8 * 3600 * 1000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase()
}

function assertIdentity(identity: VerifiedIdentity): void {
  if (!identity?.userId || !EMAIL_RE.test(normalizeEmail(identity.email)) || !identity.provider) {
    throw new FlowError('unauthorized', 'Identidade verificada inválida.')
  }
  if (!identity.emailVerified) {
    throw new FlowError('unauthorized', 'Confirme seu e-mail antes de continuar.')
  }
  const authAt = Date.parse(identity.authenticatedAt)
  if (Number.isNaN(authAt) || authAt > Date.now() + 60_000) {
    throw new FlowError('unauthorized', 'Autenticação inválida.')
  }
}

function randomToken(bytes = 32): string {
  const raw = new Uint8Array(bytes)
  crypto.getRandomValues(raw)
  let binary = ''
  for (const byte of raw) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function publicInvitation(invitation: Invitation): Omit<Invitation, 'tokenHash'> {
  const { tokenHash: _tokenHash, ...safe } = invitation
  return structuredClone(safe)
}

export class AuthCore {
  private invitations: Invitation[] = []
  private sessions: SessionRecord[] = []
  private attempts = new Map<string, { count: number; resetAt: number }>()

  constructor(private readonly store: MultiworkspaceStore) {}

  /** Snapshot somente para testes/dev; contém hashes, nunca tokens em claro. */
  snapshot(): { invitations: Invitation[]; sessions: SessionRecord[] } {
    return structuredClone({ invitations: this.invitations, sessions: this.sessions })
  }

  restore(snapshot: { invitations?: Invitation[]; sessions?: SessionRecord[] }): void {
    this.invitations = structuredClone(snapshot.invitations ?? [])
    this.sessions = structuredClone(snapshot.sessions ?? [])
  }

  async createInvitation(
    actor: Session,
    input: { email: string; role: InviteRole; ttlMs?: number },
  ): Promise<CreatedInvitation> {
    const email = normalizeEmail(input.email)
    if (!EMAIL_RE.test(email)) throw new FlowError('validation', 'E-mail do convite inválido.')
    if (!['admin', 'editor', 'viewer'].includes(input.role)) {
      throw new FlowError('validation', 'Papel de convite inválido.')
    }
    // Reusa a autorização do núcleo: members:manage + anti-escalação de admin.
    // Um convite para usuário temporário não é criado; validamos permissão por
    // listMembers e deixamos addMember repetir a regra no aceite.
    const members = this.store.listMembers(actor)
    const actorMember = members.find((m) => m.userId === actor.userId)
    if (!actorMember || !['owner', 'admin'].includes(actorMember.role)) {
      throw new FlowError('forbidden', 'Sem permissão para convidar neste workspace.')
    }
    if (input.role === 'admin' && actorMember.role !== 'owner') {
      throw new FlowError('forbidden', 'Somente o dono pode convidar outro admin.')
    }
    const now = Date.now()
    const duplicate = this.invitations.some((i) =>
      i.workspaceId === actor.workspaceId && i.email === email && !i.acceptedAt && !i.revokedAt
      && Date.parse(i.expiresAt) > now)
    if (duplicate) throw new FlowError('conflict', 'Já existe convite ativo para este e-mail.')

    const token = randomToken()
    const invitation: Invitation = {
      id: `inv_${randomToken(12)}`,
      workspaceId: actor.workspaceId,
      email,
      role: input.role,
      invitedBy: actor.userId,
      tokenHash: await sha256Hex(token),
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + Math.max(60_000, Math.min(input.ttlMs ?? INVITE_TTL_MS, INVITE_TTL_MS))).toISOString(),
      acceptedAt: null,
      acceptedBy: null,
      revokedAt: null,
    }
    this.invitations.push(invitation)
    return { invitation: publicInvitation(invitation), token }
  }

  listInvitations(actor: Session): Omit<Invitation, 'tokenHash'>[] {
    this.store.listMembers(actor)
    return this.invitations
      .filter((i) => i.workspaceId === actor.workspaceId)
      .map(publicInvitation)
  }

  revokeInvitation(actor: Session, invitationId: string): void {
    const members = this.store.listMembers(actor)
    const actorMember = members.find((m) => m.userId === actor.userId)
    if (!actorMember || !['owner', 'admin'].includes(actorMember.role)) {
      throw new FlowError('forbidden', 'Sem permissão para revogar convite.')
    }
    const invitation = this.invitations.find((i) =>
      i.id === invitationId && i.workspaceId === actor.workspaceId)
    if (!invitation) throw new FlowError('not_found', 'Convite não encontrado neste workspace.')
    if (!invitation.acceptedAt && !invitation.revokedAt) {
      invitation.revokedAt = new Date().toISOString()
    }
  }

  /** Pré-valida sem consumir: cadastro não cria conta com convite falso. */
  async validateInvitation(token: string, email: string): Promise<Omit<Invitation, 'tokenHash'>> {
    if (!token || token.length < 32) throw new FlowError('unauthorized', 'Convite inválido.')
    const tokenHash = await sha256Hex(token)
    const invitation = this.invitations.find((i) => timingSafeEqual(i.tokenHash, tokenHash))
    if (!invitation || invitation.revokedAt || invitation.acceptedAt) {
      throw new FlowError('unauthorized', 'Convite inválido, revogado ou já utilizado.')
    }
    if (Date.parse(invitation.expiresAt) <= Date.now()) {
      throw new FlowError('unauthorized', 'Convite expirado. Peça um novo convite.')
    }
    if (normalizeEmail(email) !== invitation.email) {
      throw new FlowError('forbidden', 'Este convite foi emitido para outro e-mail.')
    }
    return publicInvitation(invitation)
  }

  async acceptInvitation(token: string, identity: VerifiedIdentity): Promise<Member> {
    assertIdentity(identity)
    if (!token || token.length < 32) throw new FlowError('unauthorized', 'Convite inválido.')
    const tokenHash = await sha256Hex(token)
    const invitation = this.invitations.find((i) => timingSafeEqual(i.tokenHash, tokenHash))
    if (!invitation || invitation.revokedAt || invitation.acceptedAt) {
      throw new FlowError('unauthorized', 'Convite inválido, revogado ou já utilizado.')
    }
    if (Date.parse(invitation.expiresAt) <= Date.now()) {
      throw new FlowError('unauthorized', 'Convite expirado. Peça um novo convite.')
    }
    if (normalizeEmail(identity.email) !== invitation.email) {
      throw new FlowError('forbidden', 'Este convite foi emitido para outro e-mail.')
    }
    // O convidante precisa continuar membro com poder de gestão no aceite.
    // Se foi removido/rebaixado, addMember bloqueia e o convite não é gasto.
    const inviterSession = this.store.sessionFor(invitation.invitedBy, invitation.workspaceId)
    const member = this.store.addMember(inviterSession, identity.userId, invitation.role)
    invitation.acceptedAt = new Date().toISOString()
    invitation.acceptedBy = identity.userId
    return member
  }

  async issueSession(
    identity: VerifiedIdentity,
    workspaceId: string,
    ttlMs = SESSION_TTL_MS,
  ): Promise<IssuedSession> {
    assertIdentity(identity)
    // sessionFor prova vínculo; papel final continua vindo do vínculo.
    const base = this.store.sessionFor(identity.userId, workspaceId, ttlMs)
    const token = randomToken()
    const record: SessionRecord = {
      idHash: await sha256Hex(token),
      userId: identity.userId,
      workspaceId,
      createdAt: new Date().toISOString(),
      expiresAt: base.expiresAt,
      revokedAt: null,
    }
    this.sessions.push(record)
    return { token, session: { ...base, sessionId: record.idHash } }
  }

  async validateSession(token: string): Promise<Session> {
    if (!token || token.length < 32) throw new FlowError('unauthorized', 'Sessão inválida.')
    const idHash = await sha256Hex(token)
    const record = this.sessions.find((s) => timingSafeEqual(s.idHash, idHash))
    if (!record || record.revokedAt || Date.parse(record.expiresAt) <= Date.now()) {
      throw new FlowError('unauthorized', 'Sessão expirada ou revogada. Entre de novo.')
    }
    const remaining = Date.parse(record.expiresAt) - Date.now()
    const session = this.store.sessionFor(record.userId, record.workspaceId, remaining)
    return { ...session, sessionId: record.idHash, expiresAt: record.expiresAt }
  }

  async rotateSession(token: string, identity: VerifiedIdentity): Promise<IssuedSession> {
    const current = await this.validateSession(token)
    if (current.userId !== identity.userId) throw new FlowError('unauthorized', 'Sessão não pertence a esta identidade.')
    const issued = await this.issueSession(identity, current.workspaceId)
    await this.revokeSession(token)
    return issued
  }

  async revokeSession(token: string): Promise<void> {
    const idHash = await sha256Hex(token || '')
    const record = this.sessions.find((s) => timingSafeEqual(s.idHash, idHash))
    if (record && !record.revokedAt) record.revokedAt = new Date().toISOString()
  }

  revokeAllSessions(userId: string): number {
    let revoked = 0
    for (const record of this.sessions) {
      if (record.userId === userId && !record.revokedAt) {
        record.revokedAt = new Date().toISOString()
        revoked += 1
      }
    }
    return revoked
  }

  /** Janela fixa simples para login/convite; chave deve incluir IP no servidor. */
  assertAttemptAllowed(key: string, limit = 10, windowMs = 15 * 60 * 1000): void {
    const now = Date.now()
    const current = this.attempts.get(key)
    if (!current || current.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + windowMs })
      return
    }
    current.count += 1
    if (current.count > limit) {
      throw new FlowError('limit', 'Muitas tentativas. Aguarde alguns minutos e tente de novo.')
    }
  }

  revokeWorkspaceSessions(userId: string, workspaceId: string): number {
    let revoked = 0
    for (const record of this.sessions) {
      if (record.userId === userId && record.workspaceId === workspaceId && !record.revokedAt) {
        record.revokedAt = new Date().toISOString(); revoked += 1
      }
    }
    return revoked
  }

  clearAttempts(key: string): void {
    this.attempts.delete(key)
  }
}
