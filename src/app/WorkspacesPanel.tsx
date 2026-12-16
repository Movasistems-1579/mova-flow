import { useMemo, useState } from 'react'
import {
  MultiworkspaceStore, PLAN_LIMITS, deserializeStore, serializeStore,
  type ActionType, type ConditionOperator, type IntegrationKind, type PlanId, type Role, type TriggerType,
} from '../features/multiworkspace/multiworkspace.ts'

// Painel multiworkspace (Missões 3-4, dev local): workspaces independentes com
// fluxos, histórico e limites — guardado só neste navegador, sem login,
// sem servidor e sem envio. A Ponte MOVA segue sendo a integração específica
// Gestão↔Connect; aqui é o produto genérico para qualquer negócio.
const STORE_KEY = 'mova-flow:v2:multiworkspace'
const OWNER_ID = 'usuario-local'
function loadStore(): MultiworkspaceStore {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) return deserializeStore(raw) // integridade + compat. Missão 3
  } catch { /* recomeça vazio */ }
  const store = new MultiworkspaceStore()
  const ws = store.createWorkspace(OWNER_ID, 'Minha empresa', 'profissional')
  const session = store.sessionFor(OWNER_ID, ws.id)
  store.createFlow(session, {
    name: 'Pedido grande avisa a equipe', description: 'Exemplo: quando o total passa do limite, registra e enfileira aviso.',
    trigger: { type: 'webhook' },
    conditions: [{ field: 'total', operator: 'gte', value: 1000 }],
    actions: [
      { id: 'ex1', type: 'log', label: 'Registrar', config: { message: 'Pedido grande recebido' } },
      { id: 'ex2', type: 'communication', label: 'Avisar (aprovação)', config: {} },
    ],
  })
  persist(store)
  return store
}
function persist(store: MultiworkspaceStore): void {
  try { localStorage.setItem(STORE_KEY, serializeStore(store)) } catch { /* sem persistência */ }
}
const STATUS_LABEL: Record<string, string> = {
  succeeded: 'Concluída', failed: 'Falhou', skipped_conditions: 'Condições não atendidas', blocked_lgpd: 'Bloqueada (LGPD)',
}

export function WorkspacesPanel(props: { onNotice: (message: string) => void }) {
  const [store, setStore] = useState(loadStore)
  const [tick, setTick] = useState(0)
  const [workspaceId, setWorkspaceId] = useState(() => store.listWorkspacesForUser(OWNER_ID)[0]?.id ?? '')
  const [newWorkspace, setNewWorkspace] = useState('')
  const [plan, setPlan] = useState<PlanId>('inicial')
  const [flowName, setFlowName] = useState('')
  const [trigger, setTrigger] = useState<TriggerType>('manual')
  const [condField, setCondField] = useState('')
  const [condOp, setCondOp] = useState<ConditionOperator>('gte')
  const [condValue, setCondValue] = useState('')
  const [actionType, setActionType] = useState<ActionType>('log')
  const [actionValue, setActionValue] = useState('')
  const [runInput, setRunInput] = useState('{\n  "total": 1500,\n  "base_legal": "execucao_contrato",\n  "finalidade": "confirmar pedido"\n}')
  const [memberId, setMemberId] = useState('')
  const [memberRole, setMemberRole] = useState<Role>('viewer')
  const [connectorName, setConnectorName] = useState('')
  const [connectorRef, setConnectorRef] = useState('vault:connectors/')
  const [integrationName, setIntegrationName] = useState('')
  const [integrationKind, setIntegrationKind] = useState<IntegrationKind>('generic')
  void tick

  const workspaces = useMemo(() => store.listWorkspacesForUser(OWNER_ID), [store, tick])
  const session = useMemo(() => {
    try { return workspaceId ? store.sessionFor(OWNER_ID, workspaceId) : null } catch { return null }
  }, [store, workspaceId, tick])
  const flows = session ? safe(() => store.listFlows(session), []) : []
  const executions = session ? safe(() => store.listExecutions(session), []) : []
  const usage = session ? safe(() => store.usage(session), null) : null
  const members = session ? safe(() => store.listMembers(session), []) : []
  const connectors = session ? safe(() => store.listConnectors(session), []) : []
  const integrations = session ? safe(() => store.listIntegrations(session), []) : []

  function act(fn: () => string): void {
    try {
      const message = fn()
      persist(store); setTick((t) => t + 1); props.onNotice(message)
    } catch (error) {
      props.onNotice(error instanceof Error ? error.message : 'Não foi possível concluir.')
    }
  }
  function createWorkspace(): void {
    act(() => {
      const ws = store.createWorkspace(OWNER_ID, newWorkspace, plan)
      setWorkspaceId(ws.id); setNewWorkspace('')
      return `Workspace "${ws.name}" criado, vazio e isolado (plano ${plan}).`
    })
  }
  function createFlow(): void {
    if (!session) return
    act(() => {
      const numeric = Number(condValue)
      const conditions = condField.trim()
        ? [{ field: condField.trim(), operator: condOp, value: condValue !== '' && Number.isFinite(numeric) ? numeric : condValue }]
        : []
      const config: Record<string, unknown> = actionType === 'webhook' ? { url: actionValue.trim() }
        : actionType === 'log' ? { message: actionValue.trim() || flowName }
        : actionType === 'connector' ? { connectorId: actionValue.trim() } : {}
      const flow = store.createFlow(session, {
        name: flowName, trigger: { type: trigger, eventType: trigger === 'event' ? 'evento.exemplo' : undefined, cron: trigger === 'schedule' ? '0 9 * * 1-5' : undefined },
        conditions, actions: [{ id: '', type: actionType, label: flowName, config }],
      })
      setFlowName('')
      return `Fluxo "${flow.name}" criado neste workspace.`
    })
  }
  function run(flowId: string): void {
    if (!session) return
    act(() => {
      let input: unknown
      try { input = JSON.parse(runInput) } catch { throw new Error('Entrada de teste precisa ser JSON válido.') }
      const exec = store.runFlow(session, flowId, input, { idempotencyKey: undefined })
      return `Execução ${STATUS_LABEL[exec.status] ?? exec.status}. Nada foi enviado (dev local).`
    })
  }
  function exportWorkspace(): void {
    if (!session) return
    act(() => {
      const data = store.exportWorkspace(session)
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a'); a.href = url; a.download = 'mova-flow-workspace.json'; a.click()
      URL.revokeObjectURL(url)
      return 'Workspace exportado sem segredo (conectores só por referência).'
    })
  }
  function deleteWorkspace(): void {
    if (!session) return
    const ws = workspaces.find((w) => w.id === workspaceId)
    if (!ws) return
    const confirmation = window.prompt(`Excluir o workspace "${ws.name}" e tudo dele neste navegador? Digite o nome exato:`)
    if (!confirmation) return
    act(() => {
      store.deleteWorkspace(session, confirmation)
      const rest = store.listWorkspacesForUser(OWNER_ID)
      if (!rest.length) {
        const fresh = new MultiworkspaceStore()
        const created = fresh.createWorkspace(OWNER_ID, 'Minha empresa', 'profissional')
        setStore(fresh); setWorkspaceId(created.id); persist(fresh)
      } else setWorkspaceId(rest[0].id)
      return `Workspace "${ws.name}" excluído.`
    })
  }

  return (
    <section aria-labelledby="workspaces-titulo">
      <div className="section-heading">
        <div>
          <p className="eyebrow">WORKSPACES · DEV LOCAL</p>
          <h2 id="workspaces-titulo">Cada empresa, seus fluxos — sem misturar.</h2>
          <p className="muted">Produto genérico para qualquer negócio. Nesta etapa roda só neste navegador: sem login, sem servidor e sem envio. A Ponte MOVA continua separada, para Gestão ↔ Connect.</p>
        </div>
      </div>

      <div className="flow-grid">
        <article className="flow-card">
          <h2>Workspace ativo</h2>
          <div className="field"><label htmlFor="ws-ativo">Trocar de workspace</label>
            <select id="ws-ativo" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
              {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.plan}</option>)}
            </select></div>
          {usage && <p className="muted small">Uso do plano {usage.plan}: {usage.fluxos}/{usage.limits.fluxos} fluxos · {usage.membros}/{usage.limits.membros} membros · {usage.conectores}/{usage.limits.conectores} conectores · {usage.integracoes} integrações · {usage.execucoesMes}/{usage.limits.execucoesMes} execuções no mês · retenção {usage.limits.retencaoDias} dias.</p>}
          <div className="field"><label htmlFor="ws-novo">Novo workspace (nasce vazio)</label>
            <input id="ws-novo" value={newWorkspace} onChange={(e) => setNewWorkspace(e.target.value)} placeholder="Ex.: Clínica, Loja, Distribuidora" /></div>
          <div className="field"><label htmlFor="ws-plano">Plano</label>
            <select id="ws-plano" value={plan} onChange={(e) => setPlan(e.target.value as PlanId)}>
              {(Object.keys(PLAN_LIMITS) as PlanId[]).map((p) => <option key={p} value={p}>{p} · até {PLAN_LIMITS[p].fluxos} fluxos</option>)}
            </select></div>
          <div className="actions wrap">
            <button type="button" className="btn btn-dark" onClick={createWorkspace}>Criar workspace</button>
            <button type="button" className="btn" onClick={exportWorkspace}>Exportar</button>
            <button type="button" className="btn btn-danger" onClick={deleteWorkspace}>Excluir</button>
          </div>
        </article>

        <article className="flow-card">
          <h2>Novo fluxo neste workspace</h2>
          <div className="field"><label htmlFor="fluxo-nome">Quando isto acontecer, faça aquilo — nome</label>
            <input id="fluxo-nome" value={flowName} onChange={(e) => setFlowName(e.target.value)} placeholder="Ex.: Pedido aprovado avisa o cliente" /></div>
          <div className="field"><label htmlFor="fluxo-gatilho">Gatilho</label>
            <select id="fluxo-gatilho" value={trigger} onChange={(e) => setTrigger(e.target.value as TriggerType)}>
              <option value="manual">Manual (botão)</option><option value="webhook">Webhook</option>
              <option value="event">Evento de integração</option><option value="schedule">Agendado</option>
            </select></div>
          <div className="field"><label htmlFor="cond-campo">Condição (opcional): campo</label>
            <input id="cond-campo" value={condField} onChange={(e) => setCondField(e.target.value)} placeholder="total" /></div>
          <div className="field"><label htmlFor="cond-op">Operador</label>
            <select id="cond-op" value={condOp} onChange={(e) => setCondOp(e.target.value as ConditionOperator)}>
              <option value="gte">maior ou igual</option><option value="gt">maior</option>
              <option value="eq">igual</option><option value="contains">contém</option><option value="exists">existe</option>
            </select></div>
          <div className="field"><label htmlFor="cond-valor">Valor</label>
            <input id="cond-valor" value={condValue} onChange={(e) => setCondValue(e.target.value)} placeholder="1000" /></div>
          <div className="field"><label htmlFor="acao-tipo">Ação</label>
            <select id="acao-tipo" value={actionType} onChange={(e) => setActionType(e.target.value as ActionType)}>
              <option value="log">Registrar no histórico</option>
              <option value="communication">Comunicação (LGPD + aprovação)</option>
              <option value="webhook">Webhook HTTPS público</option>
              <option value="connector">Conector do workspace</option>
            </select></div>
          {(actionType === 'webhook' || actionType === 'log' || actionType === 'connector') && (
            <div className="field"><label htmlFor="acao-valor">{actionType === 'webhook' ? 'URL do webhook' : actionType === 'connector' ? 'ID do conector' : 'Mensagem do registro'}</label>
              <input id="acao-valor" value={actionValue} onChange={(e) => setActionValue(e.target.value)} /></div>
          )}
          <button type="button" className="btn btn-dark" onClick={createFlow}>Criar fluxo</button>
        </article>

        <article className="flow-card">
          <h2>Pessoas e conectores</h2>
          <p className="muted small">Membros: {members.map((m) => `${m.userId} (${m.role})`).join(' · ') || '—'}</p>
          <div className="field"><label htmlFor="membro-id">Adicionar pessoa (ID)</label>
            <input id="membro-id" value={memberId} onChange={(e) => setMemberId(e.target.value)} /></div>
          <div className="field"><label htmlFor="membro-papel">Papel</label>
            <select id="membro-papel" value={memberRole} onChange={(e) => setMemberRole(e.target.value as Role)}>
              <option value="viewer">Só vê</option><option value="operator">Executa</option>
              <option value="editor">Edita fluxos</option><option value="admin">Administra</option>
            </select></div>
          <button type="button" className="btn" onClick={() => session && act(() => { store.addMember(session, memberId.trim(), memberRole); setMemberId(''); return 'Pessoa adicionada a este workspace.' })}>Adicionar</button>
          <p className="muted small">Conectores: {connectors.map((c) => `${c.name} (${c.credentialHint})`).join(' · ') || 'nenhum'} — credencial só por referência de cofre, nunca colada aqui.</p>
          <div className="field"><label htmlFor="conn-nome">Novo conector</label>
            <input id="conn-nome" value={connectorName} onChange={(e) => setConnectorName(e.target.value)} placeholder="Ex.: CRM, ERP, planilha" /></div>
          <div className="field"><label htmlFor="conn-ref">Referência da credencial</label>
            <input id="conn-ref" value={connectorRef} onChange={(e) => setConnectorRef(e.target.value)} /></div>
          <button type="button" className="btn" onClick={() => session && act(() => { store.createConnector(session, { name: connectorName, kind: 'http', credentialRef: connectorRef.trim() }); setConnectorName(''); return 'Conector criado com credencial por referência.' })}>Criar conector</button>
          <p className="muted small">Integrações deste workspace: {integrations.map((i) => `${i.name} (${i.kind} · ${i.status})`).join(' · ') || 'nenhuma'} — Gestão/Connect entram aqui como integração, sem misturar empresas.</p>
          <div className="field"><label htmlFor="int-nome">Nova integração</label>
            <input id="int-nome" value={integrationName} onChange={(e) => setIntegrationName(e.target.value)} placeholder="Ex.: Gestão, Connect, CRM" /></div>
          <div className="field"><label htmlFor="int-tipo">Tipo</label>
            <select id="int-tipo" value={integrationKind} onChange={(e) => setIntegrationKind(e.target.value as IntegrationKind)}>
              <option value="generic">Genérica</option><option value="gestao">MOVA Gestão</option>
              <option value="connect">MOVA Connect</option><option value="webhook">Webhook</option>
              <option value="connector">Conector</option>
            </select></div>
          <button type="button" className="btn" onClick={() => session && act(() => { store.createIntegration(session, { name: integrationName, kind: integrationKind }); setIntegrationName(''); return 'Integração criada neste workspace.' })}>Criar integração</button>
        </article>
      </div>

      <h2>Fluxos deste workspace</h2>
      {!flows.length && <p className="empty">Nenhum fluxo ainda. Crie o primeiro acima.</p>}
      <div className="flow-grid">
        {flows.map((flow) => (
          <article className="flow-card" key={flow.id}>
            <h2>{flow.name}</h2>
            <p className="muted">{flow.description || 'Sem descrição.'}</p>
            <p className="muted small">Gatilho: {flow.trigger.type} · {flow.conditions.length} condição(ões) · {flow.actions.length} ação(ões) · {flow.enabled ? 'ativo' : 'pausado'}</p>
            <div className="actions wrap">
              <button type="button" className="btn btn-dark" onClick={() => run(flow.id)}>Testar agora</button>
              <button type="button" className="btn" onClick={() => session && act(() => { store.updateFlow(session, flow.id, { enabled: !flow.enabled }); return flow.enabled ? 'Fluxo pausado.' : 'Fluxo ativado.' })}>{flow.enabled ? 'Pausar' : 'Ativar'}</button>
              <button type="button" className="btn" onClick={() => session && act(() => { store.duplicateFlow(session, flow.id); return 'Cópia criada pausada.' })}>Duplicar</button>
              <button type="button" className="btn btn-danger" onClick={() => session && act(() => { store.deleteFlow(session, flow.id); return 'Fluxo excluído.' })}>Excluir</button>
            </div>
          </article>
        ))}
      </div>
      <div className="field"><label htmlFor="entrada-teste">Entrada de teste (JSON, sem dado real)</label>
        <textarea id="entrada-teste" rows={5} value={runInput} onChange={(e) => setRunInput(e.target.value)} /></div>

      <h2>Histórico e logs</h2>
      {!executions.length && <p className="empty">Nenhuma execução ainda neste workspace.</p>}
      <div className="step-list">
        {executions.slice(0, 20).map((exec) => (
          <article className="step-card" key={exec.id}>
            <div className="step-head"><strong>{STATUS_LABEL[exec.status] ?? exec.status}</strong>
              <span className="muted small">{new Date(exec.startedAt).toLocaleString('pt-BR')}{exec.rerunOf ? ' · reexecução' : ''}</span></div>
            <ul className="plain-list">{exec.logs.map((log, i) => <li key={i} className="muted small">{log.message}</li>)}</ul>
            <button type="button" className="btn btn-small" onClick={() => session && act(() => { const r = store.rerunExecution(session, exec.id); return `Reexecução ${STATUS_LABEL[r.status] ?? r.status}.` })}>Reexecutar</button>
          </article>
        ))}
      </div>
    </section>
  )
}
function safe<T>(fn: () => T, fallback: T): T { try { return fn() } catch { return fallback } }
