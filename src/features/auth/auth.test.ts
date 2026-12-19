import { describe, expect, it } from 'vitest'
import { MultiworkspaceStore } from '../multiworkspace/multiworkspace'
import { AuthCore, type VerifiedIdentity } from './authCore'
import { DevAccountService, totpCode } from './accountService'
import { applyLocalImport, previewLocalImport } from './dataOwnership'

const identity = (userId: string, email: string): VerifiedIdentity => ({
  userId, email, emailVerified: true, provider: 'test',
  authenticatedAt: new Date().toISOString(),
})
async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try { await fn(); return 'ok' } catch (e) { return (e as { code?: string }).code ?? 'error' }
}

describe('Missão 10 — convite e sessão', () => {
  it('convite é uso único, vinculado ao e-mail e guarda só hash', async () => {
    const store = new MultiworkspaceStore()
    const ws = store.createWorkspace('dono', 'Alfa', 'profissional')
    const auth = new AuthCore(store)
    const created = await auth.createInvitation(store.sessionFor('dono', ws.id),
      { email: 'Pessoa@Exemplo.com', role: 'editor' })
    expect(JSON.stringify(auth.snapshot())).not.toContain(created.token)
    expect(await codeOf(() => auth.acceptInvitation(created.token, identity('outro', 'outro@exemplo.com')))).toBe('forbidden')
    const member = await auth.acceptInvitation(created.token, identity('pessoa', 'pessoa@exemplo.com'))
    expect(member.role).toBe('editor')
    expect(await codeOf(() => auth.acceptInvitation(created.token, identity('pessoa2', 'pessoa@exemplo.com')))).toBe('unauthorized')
  })
  it('convite expirado/revogado e admin convidando admin são bloqueados', async () => {
    const store = new MultiworkspaceStore()
    const ws = store.createWorkspace('dono', 'Alfa', 'profissional')
    store.addMember(store.sessionFor('dono', ws.id), 'admin', 'admin')
    const auth = new AuthCore(store)
    expect(await codeOf(() => auth.createInvitation(store.sessionFor('admin', ws.id),
      { email: 'a@exemplo.com', role: 'admin' }))).toBe('forbidden')
    const created = await auth.createInvitation(store.sessionFor('dono', ws.id),
      { email: 'b@exemplo.com', role: 'viewer', ttlMs: 60_000 })
    auth.revokeInvitation(store.sessionFor('dono', ws.id), created.invitation.id)
    expect(await codeOf(() => auth.acceptInvitation(created.token, identity('b', 'b@exemplo.com')))).toBe('unauthorized')
  })
  it('sessão valida vínculo, rotaciona e revoga; removido perde acesso', async () => {
    const store = new MultiworkspaceStore()
    const alfa = store.createWorkspace('dono', 'Alfa', 'profissional')
    const beta = store.createWorkspace('dono2', 'Beta', 'profissional')
    const auth = new AuthCore(store)
    const issued = await auth.issueSession(identity('dono', 'dono@exemplo.com'), alfa.id)
    expect((await auth.validateSession(issued.token)).workspaceId).toBe(alfa.id)
    expect(await codeOf(() => auth.issueSession(identity('dono', 'dono@exemplo.com'), beta.id))).toBe('not_found')
    const rotated = await auth.rotateSession(issued.token, identity('dono', 'dono@exemplo.com'))
    expect(await codeOf(() => auth.validateSession(issued.token))).toBe('unauthorized')
    await auth.revokeSession(rotated.token)
    expect(await codeOf(() => auth.validateSession(rotated.token))).toBe('unauthorized')
  })
  it('limite de tentativas bloqueia excesso', () => {
    const auth = new AuthCore(new MultiworkspaceStore())
    for (let i = 0; i < 10; i++) auth.assertAttemptAllowed('login:x', 10)
    expect(() => auth.assertAttemptAllowed('login:x', 10)).toThrow(/Muitas tentativas/)
  })
})

describe('Missão 10 — conta dev fechada por convite', () => {
  it('bootstrap cria dono/empresa vazia; depois cadastro público fecha', async () => {
    const svc = new DevAccountService()
    const owner = await svc.bootstrapOwner({ email: 'dono@exemplo.com', password: 'senha-forte-123', workspaceName: 'Alfa' })
    expect(owner.workspace.name).toBe('Alfa')
    expect(svc.store.listFlows(owner.session)).toHaveLength(0)
    expect(await codeOf(() => svc.bootstrapOwner({ email: 'x@exemplo.com', password: 'senha-forte-123', workspaceName: 'Beta' }))).toBe('forbidden')
    expect(JSON.stringify(svc.snapshot())).not.toContain('senha-forte-123')
    const login = await svc.login({ email: 'dono@exemplo.com', password: 'senha-forte-123' })
    expect(login.user.email).toBe('dono@exemplo.com')
    expect(await codeOf(() => svc.login({ email: 'dono@exemplo.com', password: 'errada-123456' }))).toBe('unauthorized')
  })
  it('convidado verifica e-mail dev, aceita e não vê outra empresa', async () => {
    const svc = new DevAccountService()
    const owner = await svc.bootstrapOwner({ email: 'dono@exemplo.com', password: 'senha-forte-123', workspaceName: 'Alfa' })
    const invite = await svc.invite(owner.token, 'editor@exemplo.com', 'editor')
    const reg = await svc.registerWithInvite({ inviteToken: invite.token, email: 'editor@exemplo.com', password: 'senha-forte-456' })
    const joined = await svc.verifyEmailAndAcceptInvite({ verificationToken: reg.verificationTokenDev, inviteToken: invite.token })
    expect(joined.session.role).toBe('editor')
    const other = await svc.createWorkspace(owner.token, 'Beta', 'profissional')
    expect(other.workspace.name).toBe('Beta')
    expect(await codeOf(() => svc.switchWorkspace(joined.token, other.workspace.id))).toBe('not_found')
  })
  it('reset revoga sessões e MFA opcional protege login', async () => {
    const svc = new DevAccountService()
    const owner = await svc.bootstrapOwner({ email: 'dono@exemplo.com', password: 'senha-forte-123', workspaceName: 'Alfa' })
    const mfa = await svc.beginMfa(owner.token)
    await svc.confirmMfa(owner.token, await totpCode(mfa.secret))
    expect(await codeOf(() => svc.login({ email: 'dono@exemplo.com', password: 'senha-forte-123' }))).toBe('unauthorized')
    const withMfa = await svc.login({ email: 'dono@exemplo.com', password: 'senha-forte-123', mfaCode: await totpCode(mfa.secret) })
    const reset = await svc.requestPasswordReset('dono@exemplo.com')
    await svc.resetPassword(reset.resetTokenDev!, 'nova-senha-forte-789')
    expect(await codeOf(() => svc.members(withMfa.token))).toBe('unauthorized')
  })
  it('branding valida cor/logo/módulos e empresa nova não herda MOVESCOLAR', async () => {
    const svc = new DevAccountService()
    const owner = await svc.bootstrapOwner({ email: 'dono@exemplo.com', password: 'senha-forte-123', workspaceName: 'Cliente Novo' })
    expect(owner.workspace.branding?.logoUrl).toBe('')
    const updated = await svc.updateBranding(owner.token, { primaryColor: '#ff6600', modules: ['fotos'] })
    expect(updated.branding?.primaryColor).toBe('#ff6600')
    expect(await codeOf(() => svc.updateBranding(owner.token, { logoUrl: 'data:image/png;base64,abc' }))).toBe('validation')
  })
})

describe('Missão 10 — importação local explícita', () => {
  it('prévia remove segredo/foto e aplicar exige confirmação e mesma empresa', async () => {
    const svc = new DevAccountService()
    const owner = await svc.bootstrapOwner({ email: 'dono@exemplo.com', password: 'senha-forte-123', workspaceName: 'Alfa' })
    const preview = previewLocalImport({
      workflows: [{ name: 'Fluxo local', apiKey: 'valor-secreto-123', photo: 'data:image/png;base64,abc' }],
      executions: [{ id: 'e1' }], bridgeRules: [],
      photoProjects: [{ title: 'Cozinha', template: 'portfolio', photo: 'data:image/png;base64,abc' }],
    }, owner.workspace.id)
    expect(JSON.stringify(preview)).not.toContain('valor-secreto-123')
    expect(JSON.stringify(preview)).not.toContain('data:image')
    expect(preview.counts).toEqual({ workflows: 1, executions: 1, bridgeRules: 0, photoProjects: 1 })
    expect(() => applyLocalImport(svc.store, owner.session, preview, false)).toThrow(/confirmação/)
    const result = applyLocalImport(svc.store, owner.session, preview, true)
    expect(result.importedFlows).toBe(1)
    expect(svc.store.listFlows(owner.session)[0].enabled).toBe(false)
    expect(result.photoProjects[0].photoStoredLocally).toBe(true)
  })
})

it('convite falso ou de outro e-mail não cria conta', async () => {
  const service = new DevAccountService()
  const owner = await service.bootstrapOwner({ email: 'dono@alfa.com', password: 'senha-forte-1', workspaceName: 'Alfa' })
  await expect(service.registerWithInvite({ inviteToken: 'x'.repeat(40), email: 'novo@alfa.com', password: 'senha-forte-2' }))
    .rejects.toThrow(/Convite inválido/)
  const invite = await service.invite(owner.token, 'novo@alfa.com', 'editor')
  await expect(service.registerWithInvite({ inviteToken: invite.token, email: 'outro@alfa.com', password: 'senha-forte-2' }))
    .rejects.toThrow(/outro e-mail/)
  const registered = await service.registerWithInvite({ inviteToken: invite.token, email: 'novo@alfa.com', password: 'senha-forte-2' })
  expect(registered.verificationTokenDev).toBeTruthy()
})
