// Etapa 6 — homologação em desenvolvimento: jornada completa no serviço
// local descartável (login/convite/empresa/membros) e isolamento
// Alfa/Beta/Gama no app. Não prova provedor real, staging nem iPhone.
import { describe, expect, it } from 'vitest'
import { DevAccountService } from './accountService'

const codeOf = async (fn: () => Promise<unknown>): Promise<string> => {
  try { await fn(); return 'ok' } catch (e) { return (e as { code?: string }).code ?? 'error' }
}
const flow = (name: string) => ({
  name, trigger: { type: 'manual' as const }, conditions: [], actions: [],
})

describe('Etapa 6 — jornada login/convite/empresa/membros', () => {
  it('dono cria Alfa, convida editor, editor entra e é removido perdendo acesso', async () => {
    const svc = new DevAccountService()
    const owner = await svc.bootstrapOwner({
      email: 'dono@alfa.exemplo', password: 'senha-forte-alfa-1', workspaceName: 'Alfa',
    })
    expect(owner.session.role).toBe('owner')
    expect(svc.store.listFlows(owner.session)).toHaveLength(0)

    const invite = await svc.invite(owner.token, 'editor@alfa.exemplo', 'editor')
    const reg = await svc.registerWithInvite({
      inviteToken: invite.token, email: 'editor@alfa.exemplo', password: 'senha-forte-editor-1',
    })
    // Antes de verificar o e-mail, login é recusado.
    expect(await codeOf(() => svc.login({
      email: 'editor@alfa.exemplo', password: 'senha-forte-editor-1',
    }))).toBe('unauthorized')

    const joined = await svc.verifyEmailAndAcceptInvite({
      verificationToken: reg.verificationTokenDev, inviteToken: invite.token,
    })
    expect(joined.session.role).toBe('editor')
    expect(joined.workspace.name).toBe('Alfa')
    expect((await svc.members(owner.token)).map((m) => m.email).sort())
      .toEqual(['dono@alfa.exemplo', 'editor@alfa.exemplo'])

    // Editor não convida nem muda papéis; dono rebaixa e depois remove.
    expect(await codeOf(() => svc.invite(joined.token, 'x@alfa.exemplo', 'viewer'))).toBe('forbidden')
    const editorId = joined.user.id
    expect((await svc.changeRole(owner.token, editorId, 'viewer')).role).toBe('viewer')
    await svc.removeMember(owner.token, editorId)
    expect(await codeOf(() => svc.members(joined.token))).toBe('unauthorized')
    expect(await codeOf(() => svc.login({
      email: 'editor@alfa.exemplo', password: 'senha-forte-editor-1',
    }))).toBe('forbidden')
    // Dono não pode ser removido nem rebaixado (último dono protegido).
    expect(await codeOf(() => svc.removeMember(owner.token, owner.user.id))).toBe('validation')
    expect(await codeOf(() => svc.changeRole(owner.token, owner.user.id, 'admin'))).toBe('validation')

    await svc.logout(owner.token)
    expect(await codeOf(() => svc.members(owner.token))).toBe('unauthorized')
    const again = await svc.login({ email: 'dono@alfa.exemplo', password: 'senha-forte-alfa-1' })
    expect(again.workspace.name).toBe('Alfa')
  })

  it('falha no aceite do convite não consome o token de verificação', async () => {
    const svc = new DevAccountService()
    const owner = await svc.bootstrapOwner({
      email: 'dono@beta.exemplo', password: 'senha-forte-beta-1', workspaceName: 'Beta',
    })
    const invite = await svc.invite(owner.token, 'novo@beta.exemplo', 'viewer')
    const reg = await svc.registerWithInvite({
      inviteToken: invite.token, email: 'novo@beta.exemplo', password: 'senha-forte-novo-1',
    })
    // Convite errado na primeira tentativa: verificação não pode ser gasta.
    expect(await codeOf(() => svc.verifyEmailAndAcceptInvite({
      verificationToken: reg.verificationTokenDev, inviteToken: 'x'.repeat(43),
    }))).toBe('unauthorized')
    const joined = await svc.verifyEmailAndAcceptInvite({
      verificationToken: reg.verificationTokenDev, inviteToken: invite.token,
    })
    expect(joined.session.role).toBe('viewer')
    expect(joined.workspace.name).toBe('Beta')
  })
})

describe('Etapa 6 — isolamento Alfa/Beta/Gama no app', () => {
  it('fluxos, membros e troca de empresa não vazam entre empresas', async () => {
    const svc = new DevAccountService()
    const alfa = await svc.bootstrapOwner({
      email: 'dono@grupo.exemplo', password: 'senha-forte-grupo-1', workspaceName: 'Alfa',
    })
    const alfaFlow = svc.store.createFlow(alfa.session, flow('Fluxo Alfa'))

    const beta = await svc.createWorkspace(alfa.token, 'Beta', 'profissional')
    expect(beta.workspace.name).toBe('Beta')
    expect(svc.store.listFlows(beta.session)).toHaveLength(0)
    const betaFlow = svc.store.createFlow(beta.session, flow('Fluxo Beta'))

    const gama = await svc.createWorkspace(beta.token, 'Gama', 'profissional')
    expect(svc.store.listFlows(gama.session)).toHaveLength(0)
    svc.store.createFlow(gama.session, flow('Fluxo Gama'))

    // Sessão de uma empresa não lê fluxo de outra, mesmo sabendo o id.
    expect(() => svc.store.getFlow(gama.session, alfaFlow.id)).toThrow()
    expect(() => svc.store.getFlow(alfa.session, betaFlow.id)).toThrow()
    expect(svc.store.listFlows(gama.session).map((f) => f.name)).toEqual(['Fluxo Gama'])

    // Convidado só de Gama não troca para Alfa/Beta nem vê membros delas.
    const invite = await svc.invite(gama.token, 'leitor@gama.exemplo', 'viewer')
    const reg = await svc.registerWithInvite({
      inviteToken: invite.token, email: 'leitor@gama.exemplo', password: 'senha-forte-leitor-1',
    })
    const reader = await svc.verifyEmailAndAcceptInvite({
      verificationToken: reg.verificationTokenDev, inviteToken: invite.token,
    })
    expect(reader.workspaces.map((w) => w.name)).toEqual(['Gama'])
    expect(await codeOf(() => svc.switchWorkspace(reader.token, alfa.workspace.id))).toBe('not_found')
    expect(await codeOf(() => svc.switchWorkspace(reader.token, beta.workspace.id))).toBe('not_found')
    // Leitor não tem members:read (menor privilégio): nem a própria empresa lista.
    expect(await codeOf(() => svc.members(reader.token))).toBe('forbidden')
    // Leitor não cria fluxo.
    expect(() => svc.store.createFlow(reader.session, flow('Invasão'))).toThrow()
  })

  it('snapshot restaurado mantém isolamento e não guarda senha/token em claro', async () => {
    const svc = new DevAccountService()
    const owner = await svc.bootstrapOwner({
      email: 'dono@snap.exemplo', password: 'senha-forte-snap-1', workspaceName: 'Alfa',
    })
    svc.store.createFlow(owner.session, flow('Fluxo Alfa'))
    const snap = svc.snapshot()
    expect(JSON.stringify(snap)).not.toContain('senha-forte-snap-1')
    expect(JSON.stringify(snap)).not.toContain(owner.token)
    const restored = new DevAccountService(snap)
    const login = await restored.login({ email: 'dono@snap.exemplo', password: 'senha-forte-snap-1' })
    expect(restored.store.listFlows(login.session).map((f) => f.name)).toEqual(['Fluxo Alfa'])
  })
})
