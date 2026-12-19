import { describe, expect, it } from 'vitest'
import {
  FlowError, MultiworkspaceStore, deserializeStore, evaluateCondition, hasCommunicationBasis, serializeStore,
  isPrivateHost, normalizeLegalBasis, redact, signWebhook, validateWebhookUrl,
  verifyWebhookSignature, type Session,
} from './multiworkspace.ts'

function setup() {
  const store = new MultiworkspaceStore()
  const a = store.createWorkspace('dono-a', 'Empresa A', 'profissional')
  const b = store.createWorkspace('dono-b', 'Empresa B', 'profissional')
  const sa = store.sessionFor('dono-a', a.id)
  const sb = store.sessionFor('dono-b', b.id)
  const flowA = store.createFlow(sa, {
    name: 'Novo pedido', trigger: { type: 'webhook' },
    conditions: [{ field: 'total', operator: 'gte', value: 100 }],
    actions: [{ id: 'a1', type: 'log', label: 'Registrar', config: { message: 'pedido grande' } }],
  })
  return { store, a, b, sa, sb, flowA }
}
const code = (fn: () => unknown) => {
  try { fn(); return 'ok' } catch (e) { return e instanceof FlowError ? e.code : 'erro' }
}

describe('isolamento multiempresa (negativos de acesso cruzado)', () => {
  it('IDs de outro workspace são not_found em leitura, escrita, execução e exclusão', () => {
    const { store, sa, sb, flowA } = setup()
    expect(code(() => store.getFlow(sb, flowA.id))).toBe('not_found')
    expect(code(() => store.updateFlow(sb, flowA.id, { name: 'invadido' }))).toBe('not_found')
    expect(code(() => store.runFlow(sb, flowA.id, { total: 999 }))).toBe('not_found')
    expect(code(() => store.deleteFlow(sb, flowA.id))).toBe('not_found')
    expect(store.listFlows(sb)).toEqual([])
    const exec = store.runFlow(sa, flowA.id, { total: 150 })
    expect(code(() => store.getExecution(sb, exec.id))).toBe('not_found')
    expect(code(() => store.rerunExecution(sb, exec.id))).toBe('not_found')
    expect(store.listExecutions(sb)).toEqual([])
    expect(store.listWorkspacesForUser('dono-b').map((w) => w.name)).toEqual(['Empresa B'])
  })
  it('sessão forjada (papel inflado, usuário estranho, expirada) não passa', () => {
    const { store, a, sa } = setup()
    store.addMember(sa, 'leitor', 'viewer')
    const viewer = store.sessionFor('leitor', a.id)
    const forged: Session = { ...viewer, role: 'owner' }
    expect(code(() => store.deleteWorkspace(forged, 'Empresa A'))).toBe('forbidden')
    expect(code(() => store.createFlow(forged, { name: 'x', trigger: { type: 'manual' } }))).toBe('forbidden')
    const stranger: Session = { userId: 'estranho', workspaceId: a.id, role: 'owner', expiresAt: new Date(Date.now() + 60000).toISOString() }
    expect(code(() => store.getWorkspace(stranger))).toBe('not_found')
    const expired: Session = { ...sa, expiresAt: new Date(Date.now() - 1000).toISOString() }
    expect(code(() => store.getWorkspace(expired))).toBe('unauthorized')
    // Sessão de A apontando para B (mesmo usuário sem vínculo em B)
    const { b } = setup()
    expect(code(() => store.getWorkspace({ ...sa, workspaceId: b.id }))).toBe('not_found')
  })
  it('permissões por papel: viewer lê, operator executa, editor escreve, admin gere membros, só owner exclui', () => {
    const { store, a, sa, flowA } = setup()
    store.addMember(sa, 'op', 'operator'); store.addMember(sa, 'ed', 'editor'); store.addMember(sa, 'ad', 'admin')
    const op = store.sessionFor('op', a.id); const ed = store.sessionFor('ed', a.id); const ad = store.sessionFor('ad', a.id)
    expect(store.runFlow(op, flowA.id, { total: 200 }).status).toBe('succeeded')
    expect(code(() => store.createFlow(op, { name: 'x', trigger: { type: 'manual' } }))).toBe('forbidden')
    expect(store.createFlow(ed, { name: 'Do editor', trigger: { type: 'manual' } }).name).toBe('Do editor')
    expect(code(() => store.addMember(ed, 'novo', 'viewer'))).toBe('forbidden')
    expect(store.addMember(ad, 'novo', 'viewer').role).toBe('viewer')
    expect(code(() => store.deleteWorkspace(ad, 'Empresa A'))).toBe('forbidden')
    expect(code(() => store.listAudit(ed))).toBe('forbidden')
    expect(store.listAudit(ad).length).toBeGreaterThan(0)
  })
})

describe('fluxos genéricos: gatilhos, condições, ações, histórico, reexecução', () => {
  it('condição falsa pula ações; verdadeira executa e registra log redigido', () => {
    const { store, sa, flowA } = setup()
    expect(store.runFlow(sa, flowA.id, { total: 50 }).status).toBe('skipped_conditions')
    const ok = store.runFlow(sa, flowA.id, { total: 500, email: 'cliente@exemplo.com', cpf: '123.456.789-09' })
    expect(ok.status).toBe('succeeded')
    expect(JSON.stringify(ok)).not.toContain('cliente@exemplo.com')
    expect(JSON.stringify(ok)).not.toContain('123.456.789')
    expect(store.listExecutions(sa, flowA.id)).toHaveLength(2)
  })
  it('idempotência por workspace e reexecução com linhagem', () => {
    const { store, sa, flowA } = setup()
    const first = store.runFlow(sa, flowA.id, { total: 500 }, { idempotencyKey: 'pedido-1' })
    const dup = store.runFlow(sa, flowA.id, { total: 500 }, { idempotencyKey: 'pedido-1' })
    expect(dup.id).toBe(first.id)
    const rerun = store.rerunExecution(sa, first.id)
    expect(rerun.id).not.toBe(first.id); expect(rerun.rerunOf).toBe(first.id)
    expect(rerun.status).toBe('succeeded')
  })
  it('falha registrada e reexecutável; fluxo pausado falha sem fingir sucesso', () => {
    const { store, sa } = setup()
    const failing = store.createFlow(sa, {
      name: 'Falha', trigger: { type: 'manual' },
      actions: [{ id: 'f', type: 'fail', label: 'Falhar', config: { message: 'boom' } }],
    })
    const exec = store.runFlow(sa, failing.id, {})
    expect(exec.status).toBe('failed')
    expect(exec.logs.at(-1)?.message).toContain('boom')
    store.updateFlow(sa, failing.id, { enabled: false })
    expect(store.runFlow(sa, failing.id, {}).status).toBe('failed')
  })
  it('condições seguras: sem eval, sem __proto__, operadores tipados', () => {
    expect(evaluateCondition({ field: 'a.b', operator: 'eq', value: 1 }, { a: { b: 1 } })).toBe(true)
    expect(evaluateCondition({ field: 'nome', operator: 'contains', value: 'ana' }, { nome: 'banana' })).toBe(true)
    expect(evaluateCondition({ field: 'total', operator: 'gt', value: 10 }, { total: '99' })).toBe(false)
    expect(code(() => evaluateCondition({ field: '__proto__.x', operator: 'exists' }, {}))).toBe('validation')
    expect(code(() => evaluateCondition({ field: 'a;process.exit()', operator: 'exists' }, {}))).toBe('validation')
  })
  it('gatilhos validados (evento/cron) e duplicar nasce pausado', () => {
    const { store, sa, flowA } = setup()
    expect(code(() => store.createFlow(sa, { name: 'x', trigger: { type: 'event' } }))).toBe('validation')
    expect(code(() => store.createFlow(sa, { name: 'x', trigger: { type: 'schedule', cron: 'rm -rf' } }))).toBe('validation')
    expect(store.createFlow(sa, { name: 'Diário', trigger: { type: 'schedule', cron: '0 9 * * 1-5' } }).trigger.cron).toContain('0 9')
    const copy = store.duplicateFlow(sa, flowA.id)
    expect(copy.enabled).toBe(false); expect(copy.id).not.toBe(flowA.id)
  })
})

describe('webhooks, conectores, credenciais e SSRF', () => {
  it('URL privada/IPv6/metadata recusada; pública HTTPS aceita', () => {
    for (const url of ['https://[::1]/x', 'https://[fe80::1]/x', 'https://[fd00::1]/x',
      'https://[::ffff:127.0.0.1]/x', 'https://127.0.0.1/x', 'https://10.0.0.5/x',
      'https://169.254.169.254/latest', 'https://metadata.google.internal/', 'http://exemplo.com/x',
      'https://user:pass@exemplo.com/x', 'https://exemplo.com/x?token=1']) {
      expect(code(() => validateWebhookUrl(url)), url).toBe('validation')
    }
    expect(validateWebhookUrl('https://hooks.exemplo.com/flow')).toContain('hooks.exemplo.com')
    expect(isPrivateHost('::ffff:7f00:1')).toBe(true)
  })
  it('HMAC com janela anti-replay e assinatura errada recusada', async () => {
    const ts = String(Date.now()); const body = '{"total":500}'
    const sig = await signWebhook('segredo-de-teste', ts, body)
    expect(await verifyWebhookSignature('segredo-de-teste', ts, body, sig)).toBe(true)
    expect(await verifyWebhookSignature('segredo-de-teste', ts, '{"total":1}', sig)).toBe(false)
    expect(await verifyWebhookSignature('outro', ts, body, sig)).toBe(false)
    const old = String(Date.now() - 10 * 60 * 1000)
    expect(await verifyWebhookSignature('segredo-de-teste', old, body, await signWebhook('segredo-de-teste', old, body))).toBe(false)
  })
  it('conector só com referência de cofre; segredo em claro recusado em tudo', () => {
    const { store, sa } = setup()
    expect(code(() => store.createConnector(sa, { name: 'CRM', kind: 'http', credentialRef: 'sk-' + '1234567890abcdef1234' }))).toBe('validation')
    const conn = store.createConnector(sa, { name: 'CRM', kind: 'http', credentialRef: 'vault:connectors/crm', credentialHint: '••••1234' })
    expect(conn.credentialHint).toBe('••••1234')
    expect(code(() => store.createFlow(sa, {
      name: 'x', trigger: { type: 'manual' },
      actions: [{ id: 'w', type: 'webhook', label: 'w', config: { url: 'https://hooks.exemplo.com/x', apiKey: 'abc' } }],
    }))).toBe('validation')
    const flow = store.createFlow(sa, {
      name: 'Usa conector', trigger: { type: 'manual' },
      actions: [{ id: 'c', type: 'connector', label: 'CRM', config: { connectorId: conn.id } }],
    })
    const exec = store.runFlow(sa, flow.id, {})
    expect(exec.status).toBe('succeeded')
    expect(JSON.stringify(exec)).not.toContain('vault:')
  })
  it('conector de outro workspace não entra no fluxo (ID cruzado)', () => {
    const { store, sa, sb } = setup()
    const connB = store.createConnector(sb, { name: 'B', kind: 'http', credentialRef: 'vault:b/x' })
    expect(code(() => store.createFlow(sa, {
      name: 'x', trigger: { type: 'manual' },
      actions: [{ id: 'c', type: 'connector', label: 'c', config: { connectorId: connB.id } }],
    }))).toBe('not_found')
    expect(code(() => store.deleteConnector(sa, connB.id))).toBe('not_found')
  })
})

describe('LGPD, limites de plano, auditoria, exportação e exclusão', () => {
  it('descadastrado bloqueia mesmo com consentimento; base canônica + finalidade passa', () => {
    expect(hasCommunicationBasis({ descadastrado: true, consentimento: true })).toBe(false)
    expect(hasCommunicationBasis({ opt_out: true, base_legal: 'execucao_contrato', finalidade: 'confirmar pedido' })).toBe(false)
    expect(hasCommunicationBasis({ base_legal: 'execução de contrato', finalidade: 'confirmar pedido' })).toBe(true)
    expect(hasCommunicationBasis({ base_legal: 'protecao_do_credito', finalidade: 'analise de credito' })).toBe(true)
    expect(hasCommunicationBasis({ base_legal: 'porque sim', finalidade: 'confirmar' })).toBe(false)
    expect(normalizeLegalBasis('cumprimento de obrigação legal')).toBe('obrigacao_legal')
    const { store, sa } = setup()
    const flow = store.createFlow(sa, {
      name: 'Avisar cliente', trigger: { type: 'event', eventType: 'pedido.aprovado' },
      actions: [{ id: 'm', type: 'communication', label: 'Avisar', config: {} }],
    })
    expect(store.runFlow(sa, flow.id, { descadastrado: true, consentimento: true }).status).toBe('blocked_lgpd')
    expect(store.runFlow(sa, flow.id, { base_legal: 'execucao_de_contrato', finalidade: 'confirmar pedido' }).status).toBe('succeeded')
  })
  it('limites de plano: workspaces, membros, fluxos, conectores', () => {
    const store = new MultiworkspaceStore()
    const ws = store.createWorkspace('dono', 'Pequena', 'inicial')
    expect(code(() => store.createWorkspace('dono', 'Segunda', 'inicial'))).toBe('limit')
    const s = store.sessionFor('dono', ws.id)
    store.addMember(s, 'u2', 'viewer'); store.addMember(s, 'u3', 'viewer')
    expect(code(() => store.addMember(s, 'u4', 'viewer'))).toBe('limit')
    for (let i = 0; i < 10; i++) store.createFlow(s, { name: `F${i}`, trigger: { type: 'manual' } })
    expect(code(() => store.createFlow(s, { name: 'extra', trigger: { type: 'manual' } }))).toBe('limit')
    expect(store.usage(s).fluxos).toBe(10)
  })
  it('auditoria encadeada íntegra e sem dado sensível; exportação sem segredo', () => {
    const { store, sa } = setup()
    store.createConnector(sa, { name: 'CRM', kind: 'http', credentialRef: 'vault:crm' })
    expect(store.verifyAuditChain(sa.workspaceId)).toBe(true)
    const exported = store.exportWorkspace(sa)
    const text = JSON.stringify(exported)
    expect(text).not.toContain('@exemplo')
    expect(exported.kind).toBe('workspace-export')
    expect(redact({ token: 'abc', nested: { email: 'a@b.com' } })).toEqual({ token: '[segredo removido]', nested: { email: '[email]' } })
  })
  it('exclusão exige nome exato, apaga só o workspace e deixa lápide', () => {
    const { store, a, b, sa, sb } = setup()
    expect(code(() => store.deleteWorkspace(sa, 'nome errado'))).toBe('validation')
    store.deleteWorkspace(sa, 'Empresa A')
    expect(code(() => store.getWorkspace(sa))).toBe('not_found')
    expect(store.getWorkspace(sb).id).toBe(b.id)
    expect(store.snapshot().audit.some((e) => e.action === 'workspace.deleted' && e.targetId === a.id)).toBe(true)
    expect(store.snapshot().flows.every((f) => f.workspaceId !== a.id)).toBe(true)
  })
  it('retenção dry-run não apaga; execução real apaga vencidas', () => {
    const { store, sa, flowA } = setup()
    store.runFlow(sa, flowA.id, { total: 500 })
    const future = new Date(Date.now() + 400 * 86400000)
    expect(store.purgeExpiredExecutions(sa, { dryRun: true, now: future })).toEqual({ candidates: 1, deleted: 0, dryRun: true })
    expect(store.listExecutions(sa)).toHaveLength(1)
    expect(store.purgeExpiredExecutions(sa, { dryRun: false, now: future }).deleted).toBe(1)
    expect(store.listExecutions(sa)).toHaveLength(0)
  })
})

describe('Missão 4: integrações, credenciais, anti-escalação, revogação, persistência', () => {
  it('integração de outro tenant é not_found em ler/editar/excluir; conector alheio não vincula', () => {
    const { store, sa, sb } = setup()
    const connA = store.createConnector(sa, { name: 'CRM A', kind: 'http', credentialRef: 'vault:connectors/crm-a' })
    const intA = store.createIntegration(sa, { name: 'Gestão', kind: 'gestao', connectorId: connA.id })
    expect(code(() => store.getIntegration(sb, intA.id))).toBe('not_found')
    expect(code(() => store.updateIntegration(sb, intA.id, { status: 'pausada' }))).toBe('not_found')
    expect(code(() => store.deleteIntegration(sb, intA.id))).toBe('not_found')
    expect(store.listIntegrations(sb)).toEqual([])
    expect(code(() => store.createIntegration(sb, { name: 'Roubada', kind: 'connect', connectorId: connA.id }))).toBe('not_found')
    expect(code(() => store.createIntegration(sa, { name: 'X', kind: 'webhook', config: { url: 'https://127.0.0.1/hook' } }))).toBe('validation')
    expect(code(() => store.createIntegration(sa, { name: 'X', kind: 'generic', config: { api_key: 'segredo' } }))).toBe('validation')
    expect(store.updateIntegration(sa, intA.id, { status: 'pausada' }).status).toBe('pausada')
    expect(store.usage(sa).integracoes).toBe(1)
  })
  it('editar fluxo não injeta conector de outro tenant; rotação de credencial auditada e isolada', () => {
    const { store, sa, sb, flowA } = setup()
    const connB = store.createConnector(sb, { name: 'CRM B', kind: 'http', credentialRef: 'vault:connectors/crm-b' })
    expect(code(() => store.updateFlow(sa, flowA.id, {
      actions: [{ id: 'x', type: 'connector', label: 'x', config: { connectorId: connB.id } }],
    }))).toBe('not_found')
    expect(code(() => store.getConnector(sa, connB.id))).toBe('not_found')
    expect(code(() => store.rotateConnectorCredential(sa, connB.id, 'vault:connectors/novo'))).toBe('not_found')
    const connA = store.createConnector(sa, { name: 'CRM A', kind: 'http', credentialRef: 'vault:connectors/crm-a' })
    expect(code(() => store.rotateConnectorCredential(sa, connA.id, 'segredo-em-claro'))).toBe('validation')
    const rotated = store.rotateConnectorCredential(sa, connA.id, 'vault:connectors/crm-a-v2', '••••v2')
    expect(rotated.credentialRef).toBe('vault:connectors/crm-a-v2')
    expect(store.listAudit(sa).some((e) => e.action === 'connector.credential_rotated')).toBe(true)
  })
  it('admin não cria/promove/remove admin; dono pode; papel do dono protegido', () => {
    const { store, a, sa } = setup()
    store.addMember(sa, 'ad', 'admin'); store.addMember(sa, 'ed', 'editor')
    const ad = store.sessionFor('ad', a.id)
    expect(code(() => store.addMember(ad, 'ad2', 'admin'))).toBe('forbidden')
    expect(code(() => store.changeMemberRole(ad, 'ed', 'admin'))).toBe('forbidden')
    expect(store.changeMemberRole(sa, 'ed', 'admin').role).toBe('admin')
    expect(code(() => store.removeMember(ad, 'ed'))).toBe('forbidden')
    expect(code(() => store.changeMemberRole(sa, 'dono-a', 'viewer'))).toBe('validation')
    store.removeMember(sa, 'ed')
    expect(store.listMembers(sa).map((m) => m.userId)).not.toContain('ed')
  })
  it('sessão revogada (logout) não vale mais, mesmo sem expirar; persiste revogação', () => {
    const { store, a, sa } = setup()
    store.addMember(sa, 'ed', 'editor')
    const ed = store.sessionFor('ed', a.id)
    expect(store.getWorkspace(ed).name).toBe('Empresa A')
    store.revokeSession(ed)
    expect(code(() => store.getWorkspace(ed))).toBe('unauthorized')
    const restored = deserializeStore(serializeStore(store))
    expect(code(() => restored.getWorkspace(ed))).toBe('unauthorized')
  })
  it('persistência íntegra recarrega; adulteração, órfão e segredo recusam a carga', () => {
    const { store, sa } = setup()
    store.createIntegration(sa, { name: 'Connect', kind: 'connect' })
    const raw = serializeStore(store)
    const restored = deserializeStore(raw)
    expect(restored.listWorkspacesForUser('dono-a').map((w) => w.name)).toEqual(['Empresa A'])
    expect(restored.listIntegrations(restored.sessionFor('dono-a', restored.listWorkspacesForUser('dono-a')[0].id))).toHaveLength(1)
    const tampered = raw.replace('Empresa A', 'Empresa X')
    expect(code(() => deserializeStore(tampered))).toBe('validation')
    const orphan = store.snapshot()
    orphan.flows.push({ ...orphan.flows[0], id: 'flow_orfao', workspaceId: 'ws_inexistente' })
    expect(code(() => deserializeStore(JSON.stringify(orphan)))).toBe('validation')
    // Formato cru da Missão 3 (sem integrações/revogações) continua carregando.
    const legacy = store.snapshot(); delete legacy.integrations; delete legacy.revokedSessions
    expect(deserializeStore(JSON.stringify(legacy)).listWorkspacesForUser('dono-b')).toHaveLength(1)
  })
})
