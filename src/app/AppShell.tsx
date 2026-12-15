import { useEffect, useMemo, useState } from 'react'
import { executeWorkflow, type ConditionOperator } from '../features/workflows/executeWorkflow.ts'
import { validateWorkflow } from '../features/workflows/validateWorkflow.ts'
import {
  OPERATOR_LABELS, STEP_TYPE_LABELS, WORKFLOW_CATEGORIES, blankWorkflow, editorIssues, makeStep, newId,
  parseKeyValues, stepLabels, toDefinition,
  type EditorStep, type StoredExecution, type StoredWorkflow, type WorkflowCategory,
} from '../features/workflows/editorModel.ts'
import { BridgePanel } from './BridgePanel.tsx'
import type { BridgeEventRecord, BridgeRule } from '../features/bridge/bridgeModel.ts'
import {
  loadBridgeEvents, loadBridgeRules, loadExecutions, loadWorkflows,
  saveBridgeEvents, saveBridgeRules, saveExecutions, saveWorkflows,
} from '../lib/localStore.ts'

type Section = 'overview' | 'flows' | 'bridge' | 'integrations' | 'executions'
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'overview', label: 'Visão geral' },
  { id: 'flows', label: 'Fluxos' },
  { id: 'bridge', label: 'Ponte MOVA' },
  { id: 'integrations', label: 'Integrações' },
  { id: 'executions', label: 'Execuções' },
]
const MOBILE_NAV: { id: Section; label: string; icon: string }[] = [
  { id: 'overview', label: 'Início', icon: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' },
  { id: 'flows', label: 'Fluxos', icon: 'M6 3v6a3 3 0 0 0 3 3h9M18 21v-6a3 3 0 0 0-3-3H6M15 8l3 4-3 4M9 16l-3-4 3-4' },
  { id: 'bridge', label: 'Ponte', icon: 'M4 7h13M13 3l4 4-4 4M20 17H7M11 13l-4 4 4 4' },
  { id: 'executions', label: 'Execuções', icon: 'M8 5v14l11-7z' },
  { id: 'integrations', label: 'Integrações', icon: 'M9 3v6M15 3v6M6 9h12v3a6 6 0 0 1-12 0zM12 18v3' },
]
const STATUS_LABELS: Record<StoredWorkflow['status'], string> = {
  draft: 'Rascunho', active: 'Ativo', paused: 'Pausado', archived: 'Arquivado',
}
function formatDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}
function ValuesTable({ values }: { values: Record<string, unknown> }) {
  const entries = Object.entries(values)
  if (!entries.length) return <p className="muted">Nenhum valor.</p>
  return (
    <table className="values-table"><tbody>
      {entries.map(([k, v]) => (
        <tr key={k}><th scope="row">{k}</th><td>{typeof v === 'string' ? v : JSON.stringify(v)}</td></tr>
      ))}
    </tbody></table>
  )
}

export function AppShell() {
  const [section, setSection] = useState<Section>('overview')
  const [workflows, setWorkflows] = useState<StoredWorkflow[]>(() => loadWorkflows())
  const [executions, setExecutions] = useState<StoredExecution[]>(() => loadExecutions())
  const [bridgeRules, setBridgeRules] = useState<BridgeRule[]>(() => loadBridgeRules())
  const [bridgeEvents, setBridgeEvents] = useState<BridgeEventRecord[]>(() => loadBridgeEvents())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => saveWorkflows(workflows), [workflows])
  useEffect(() => saveExecutions(executions), [executions])
  useEffect(() => saveBridgeRules(bridgeRules), [bridgeRules])
  useEffect(() => saveBridgeEvents(bridgeEvents), [bridgeEvents])
  const editing = workflows.find((w) => w.id === editingId) ?? null
  const running = workflows.find((w) => w.id === runningId) ?? null
  const selectedExecution = executions.find((e) => e.id === selectedExecutionId) ?? null
  const stats = useMemo(() => ({
    flows: workflows.length,
    active: workflows.filter((w) => w.status === 'active').length,
    executions: executions.length,
    succeeded: executions.filter((e) => e.status === 'succeeded').length,
    failed: executions.filter((e) => e.status === 'failed').length,
  }), [workflows, executions])

  function go(next: Section) {
    setSection(next); setEditingId(null); setRunningId(null); setSelectedExecutionId(null); setNotice(null)
  }
  function createWorkflow() {
    const workflow = blankWorkflow()
    setWorkflows((p) => [workflow, ...p]); setSection('flows'); setEditingId(workflow.id); setRunningId(null); setNotice(null)
  }
  function updateWorkflow(id: string, patch: Partial<StoredWorkflow>) {
    setWorkflows((p) => p.map((w) => (w.id === id ? { ...w, ...patch, updatedAt: new Date().toISOString() } : w)))
  }
  function duplicateWorkflow(workflow: StoredWorkflow) {
    const now = new Date().toISOString()
    const copy: StoredWorkflow = {
      ...structuredClone(workflow), id: newId('fluxo'), name: `${workflow.name} (cópia)`,
      status: 'draft', createdAt: now, updatedAt: now,
      steps: workflow.steps.map((s) => ({ ...s, id: newId('etapa') })),
    }
    setWorkflows((p) => [copy, ...p]); setNotice(`Fluxo "${workflow.name}" duplicado como rascunho.`)
  }
  function deleteWorkflow(workflow: StoredWorkflow) {
    if (!window.confirm(`Excluir o fluxo "${workflow.name}"? As execuções já feitas continuam no histórico.`)) return
    setWorkflows((p) => p.filter((w) => w.id !== workflow.id))
    if (editingId === workflow.id) setEditingId(null)
    if (runningId === workflow.id) setRunningId(null)
    setNotice(`Fluxo "${workflow.name}" excluído.`)
  }
  async function runWorkflow(workflow: StoredWorkflow, inputText: string) {
    const parsed = parseKeyValues(inputText)
    const started = performance.now(); const startedAt = new Date().toISOString()
    const result = await executeWorkflow(toDefinition(workflow), { input: parsed.values })
    const execution: StoredExecution = {
      id: newId('execucao'), workflowId: workflow.id, workflowName: workflow.name,
      status: result.status, startedAt, finishedAt: new Date().toISOString(),
      durationMs: Math.max(0, Math.round(performance.now() - started)),
      input: parsed.values, context: result.context, steps: result.steps,
      stepLabels: stepLabels(workflow), error: result.status === 'failed' ? result.error : null,
    }
    setExecutions((p) => [execution, ...p]); setSelectedExecutionId(execution.id)
    setRunningId(null); setSection('executions')
    setNotice(result.status === 'succeeded'
      ? `Fluxo "${workflow.name}" executado com sucesso.`
      : `Fluxo "${workflow.name}" falhou: ${result.error}`)
  }
  const title = SECTIONS.find((s) => s.id === section)?.label ?? 'Visão geral'
  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src="/mova-flow-logo.svg" alt="MOVA Flow" width="484" height="647" />
        </div>
        <p className="eyebrow">WORKSPACE</p>
        <nav aria-label="Navegação principal">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" className={`nav-item ${section === s.id ? 'active' : ''}`}
              aria-current={section === s.id ? 'page' : undefined} onClick={() => go(s.id)}>
              <span className="nav-dot" aria-hidden="true" />{s.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">Dados salvos neste navegador.<br />Backend ainda não conectado.</div>
      </aside>
      <section className="content">
        <header className="topbar">
          <div><span className="eyebrow">MOVA BUSINESS / PRODUTOS</span>
            <h1>{editing ? 'Editar fluxo' : running ? 'Executar fluxo' : title}</h1></div>
          <span className="env-pill">LOCAL · SEM BACKEND</span>
        </header>
        {notice && <p className="notice" role="status">{notice}</p>}
        <div className="view" key={editing ? `edit-${editing.id}` : running ? `run-${running.id}` : section}>
        {section === 'overview' && !editing && !running && (
          <Overview stats={stats} workflows={workflows} executions={executions}
            bridgeRules={bridgeRules} bridgeEvents={bridgeEvents}
            onCreate={createWorkflow} onOpenFlows={() => go('flows')} onOpenBridge={() => go('bridge')}
            onRun={(w) => { setSection('flows'); setRunningId(w.id) }}
            onOpenExecution={(e) => { setSection('executions'); setSelectedExecutionId(e.id) }} />
        )}
        {section === 'flows' && !editing && !running && (
          <FlowList workflows={workflows} executions={executions} onCreate={createWorkflow}
            onEdit={(w) => setEditingId(w.id)} onRun={(w) => setRunningId(w.id)}
            onDuplicate={duplicateWorkflow} onDelete={deleteWorkflow}
            onToggleStatus={(w) => updateWorkflow(w.id, { status: w.status === 'active' ? 'paused' : 'active' })} />
        )}
        {editing && (
          <FlowEditor key={editing.id} workflow={editing}
            onChange={(patch) => updateWorkflow(editing.id, patch)}
            onBack={() => setEditingId(null)}
            onRun={() => { setEditingId(null); setRunningId(editing.id) }} />
        )}
        {running && (
          <RunPanel key={running.id} workflow={running} onBack={() => setRunningId(null)}
            onRun={(t) => void runWorkflow(running, t)} />
        )}
        {section === 'bridge' && !editing && !running && (
          <BridgePanel rules={bridgeRules} events={bridgeEvents}
            onRulesChange={setBridgeRules} onEventsChange={setBridgeEvents}
            onNotice={setNotice} />
        )}
        {section === 'integrations' && !editing && !running && <Integrations />}
        {section === 'executions' && !editing && !running && (
          <ExecutionList executions={executions} selected={selectedExecution}
            onSelect={(e) => setSelectedExecutionId(e?.id ?? null)}
            onClear={() => {
              if (window.confirm('Limpar todo o histórico de execuções deste navegador?')) {
                setExecutions([]); setSelectedExecutionId(null); setNotice('Histórico de execuções limpo.')
              }
            }} />
        )}
        </div>
        <footer>M O V A&nbsp; B U S I N E S S <span>·</span> MOVA FLOW · VERSÃO 0.12.0 · DADOS LOCAIS NESTE NAVEGADOR</footer>
      </section>
      <nav className="mobile-nav" aria-label="Navegação principal no celular">
        {MOBILE_NAV.map((item) => {
          const active = section === item.id || ((editing || running) && item.id === 'flows')
          return (
            <button key={item.id} type="button" className={`mobile-nav-item ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined} aria-label={SECTIONS.find((x) => x.id === item.id)?.label}
              onClick={() => go(item.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={item.icon} fill="none" stroke="currentColor" strokeWidth="1.8"
                  strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>
    </main>
  )
}

function Overview(props: {
  stats: { flows: number; active: number; executions: number; succeeded: number; failed: number }
  workflows: StoredWorkflow[]; executions: StoredExecution[]
  bridgeRules: BridgeRule[]; bridgeEvents: BridgeEventRecord[]
  onCreate: () => void; onOpenFlows: () => void; onOpenBridge: () => void
  onRun: (w: StoredWorkflow) => void; onOpenExecution: (e: StoredExecution) => void
}) {
  const { stats, workflows, executions, bridgeRules, bridgeEvents } = props
  const cards = [
    { label: 'Fluxos', value: stats.flows, detail: `${stats.active} ativo(s)` },
    { label: 'Execuções', value: stats.executions, detail: 'neste navegador' },
    { label: 'Com sucesso', value: stats.succeeded, detail: 'execuções concluídas' },
    { label: 'Com falha', value: stats.failed, detail: 'execuções com erro' },
  ]
  return (<>
    <section className="welcome">
      <p className="eyebrow">AUTOMAÇÃO DE PROCESSOS</p>
      <h2>Seus processos, em um só fluxo.</h2>
      <p>Automação para qualquer negócio — vendas, atendimento, financeiro, operações, marketing e administrativo: quando algo acontece, faça outra coisa. Nesta versão você cria e executa fluxos de verdade no navegador, com templates genéricos simulando os eventos. Nenhum serviço externo está conectado ainda, e tudo fica salvo só neste aparelho. Na aba Ponte MOVA, o Flow já faz a ponte simulada entre MOVA Gestão e MOVA Connect — evento de um lado, regra no meio, ação do outro — sem tocar em nenhum sistema em produção.</p>
      <div className="actions">
        <button type="button" className="btn btn-light" onClick={props.onCreate}>Novo fluxo</button>
        <button type="button" className="btn btn-ghost-light" onClick={props.onOpenFlows}>Ver fluxos</button>
        <button type="button" className="btn btn-ghost-light" onClick={props.onOpenBridge}>Ponte Gestão ↔ Connect</button>
      </div>
    </section>
    <p className="muted bridge-overview">
      Ponte MOVA: {bridgeRules.filter((r) => r.enabled).length} regra(s) ativa(s) de {bridgeRules.length} ·{' '}
      {bridgeEvents.length} evento(s) simulado(s) recebido(s) ·{' '}
      {bridgeEvents.filter((e) => e.status === 'executado').length} executado(s).{' '}
      <button type="button" className="link-btn" onClick={props.onOpenBridge}>Abrir a ponte</button>
    </p>
    <div className="stat-grid" aria-label="Resumo">
      {cards.map((c) => (
        <article className="stat-card" key={c.label}>
          <span className="stat-value">{c.value}</span><h3>{c.label}</h3><p>{c.detail}</p>
        </article>
      ))}
    </div>
    <div className="two-col">
      <section aria-labelledby="ultimos-fluxos">
        <div className="section-heading"><h2 id="ultimos-fluxos">Últimos fluxos</h2>
          <button type="button" className="link-btn" onClick={props.onOpenFlows}>Ver todos</button></div>
        {workflows.length === 0 ? (
          <div className="empty"><p>Nenhum fluxo ainda.</p>
            <button type="button" className="btn btn-dark" onClick={props.onCreate}>Criar o primeiro fluxo</button></div>
        ) : (
          <ul className="plain-list">{workflows.slice(0, 5).map((w) => (
            <li key={w.id} className="row-card"><div><strong>{w.name}</strong>
              <span className="muted">{STATUS_LABELS[w.status]} · {w.steps.length} etapas · atualizado em {formatDate(w.updatedAt)}</span></div>
              <button type="button" className="btn btn-small" onClick={() => props.onRun(w)}>Executar</button></li>
          ))}</ul>
        )}
      </section>
      <section aria-labelledby="ultimas-execucoes">
        <div className="section-heading"><h2 id="ultimas-execucoes">Últimas execuções</h2></div>
        {executions.length === 0 ? (
          <div className="empty"><p>Nenhuma execução ainda. Execute um fluxo para ver o resultado aqui.</p></div>
        ) : (
          <ul className="plain-list">{executions.slice(0, 5).map((e) => (
            <li key={e.id} className="row-card"><div><strong>{e.workflowName}</strong>
              <span className="muted">{e.status === 'succeeded' ? 'Sucesso' : 'Falha'} · {formatDate(e.startedAt)} · {e.durationMs} ms</span></div>
              <button type="button" className="btn btn-small" onClick={() => props.onOpenExecution(e)}>Detalhes</button></li>
          ))}</ul>
        )}
      </section>
    </div>
  </>)
}

function FlowList(props: {
  workflows: StoredWorkflow[]; executions: StoredExecution[]
  onCreate: () => void; onEdit: (w: StoredWorkflow) => void; onRun: (w: StoredWorkflow) => void
  onDuplicate: (w: StoredWorkflow) => void; onDelete: (w: StoredWorkflow) => void
  onToggleStatus: (w: StoredWorkflow) => void
}) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string>('Todas')
  const filtered = props.workflows.filter((w) =>
    (category === 'Todas' || (w.category ?? 'Geral') === category) &&
    `${w.name} ${w.description} ${w.category ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
  return (<>
    <div className="toolbar">
      <div className="field grow"><label htmlFor="busca-fluxo">Buscar fluxo</label>
        <input id="busca-fluxo" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome, descrição ou área" /></div>
      <div className="field"><label htmlFor="categoria-fluxo">Área</label>
        <select id="categoria-fluxo" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="Todas">Todas as áreas</option>
          {WORKFLOW_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select></div>
      <button type="button" className="btn btn-dark" onClick={props.onCreate}>Novo fluxo</button>
    </div>
    {props.workflows.length === 0 ? (
      <div className="empty"><h2>Nenhum fluxo criado</h2>
        <p>Crie um fluxo com gatilho manual, valores e condições — sem precisar programar.</p>
        <button type="button" className="btn btn-dark" onClick={props.onCreate}>Criar fluxo</button></div>
    ) : filtered.length === 0 ? (
      <div className="empty"><p>Nenhum fluxo encontrado para essa busca/área.</p></div>
    ) : (
      <div className="flow-grid">{filtered.map((w) => {
        const runs = props.executions.filter((e) => e.workflowId === w.id)
        const issues = editorIssues(w)
        return (
          <article className="flow-card" key={w.id}>
            <div className="flow-card-head"><h2>{w.name}</h2>
              <span className={`badge badge-${w.status}`}>{STATUS_LABELS[w.status]}</span></div>
            <p className="muted small"><span className="badge">{w.category ?? 'Geral'}</span></p>
            <p className="muted">{w.description || 'Sem descrição.'}</p>
            <p className="muted small">{w.steps.length} etapas · {runs.length} execução(ões) · atualizado em {formatDate(w.updatedAt)}</p>
            {issues.length > 0 && <p className="warning" role="alert">Precisa de ajuste: {issues[0]}</p>}
            <div className="actions wrap">
              <button type="button" className="btn btn-dark btn-small" onClick={() => props.onRun(w)}>Executar</button>
              <button type="button" className="btn btn-small" onClick={() => props.onEdit(w)}>Editar</button>
              <button type="button" className="btn btn-small" onClick={() => props.onToggleStatus(w)}>{w.status === 'active' ? 'Pausar' : 'Ativar'}</button>
              <button type="button" className="btn btn-small" onClick={() => props.onDuplicate(w)}>Duplicar</button>
              <button type="button" className="btn btn-small btn-danger" onClick={() => props.onDelete(w)}>Excluir</button>
            </div>
          </article>
        )
      })}</div>
    )}
  </>)
}

function FlowEditor(props: {
  workflow: StoredWorkflow; onChange: (patch: Partial<StoredWorkflow>) => void
  onBack: () => void; onRun: () => void
}) {
  const { workflow } = props
  const issues = useMemo(() => [...new Set([
    ...editorIssues(workflow),
    ...validateWorkflow(toDefinition(workflow)).map((i) => i.message),
  ])], [workflow])
  const setSteps = (steps: EditorStep[]) => props.onChange({ steps })
  const patchStep = (id: string, patch: Partial<EditorStep>) =>
    setSteps(workflow.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  function addStep(type: 'set_values' | 'condition') {
    const steps = [...workflow.steps]
    steps.splice(Math.max(1, steps.length - 1), 0, makeStep(type)); setSteps(steps)
  }
  function moveStep(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 1 || target > workflow.steps.length - 2) return
    const steps = [...workflow.steps]; const [step] = steps.splice(index, 1)
    steps.splice(target, 0, step); setSteps(steps)
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); props.onBack() }}>
      <div className="toolbar">
        <button type="button" className="btn" onClick={props.onBack}>← Voltar para fluxos</button>
        <span className="muted small">As alterações são salvas automaticamente neste navegador.</span>
      </div>
      <section className="panel" aria-labelledby="dados-fluxo">
        <h2 id="dados-fluxo">Dados do fluxo</h2>
        <div className="form-grid">
          <div className="field"><label htmlFor="fluxo-nome">Nome</label>
            <input id="fluxo-nome" value={workflow.name} required
              onChange={(e) => props.onChange({ name: e.target.value })} /></div>
          <div className="field"><label htmlFor="fluxo-status">Situação</label>
            <select id="fluxo-status" value={workflow.status}
              onChange={(e) => props.onChange({ status: e.target.value as StoredWorkflow['status'] })}>
              <option value="draft">Rascunho</option><option value="active">Ativo</option><option value="paused">Pausado</option>
            </select></div>
          <div className="field"><label htmlFor="fluxo-categoria">Área do negócio</label>
            <select id="fluxo-categoria" value={workflow.category ?? 'Geral'}
              onChange={(e) => props.onChange({ category: e.target.value as WorkflowCategory })}>
              {WORKFLOW_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></div>
          <div className="field span-2"><label htmlFor="fluxo-descricao">Descrição</label>
            <textarea id="fluxo-descricao" rows={2} value={workflow.description}
              onChange={(e) => props.onChange({ description: e.target.value })} placeholder="Para que serve este fluxo?" /></div>
          <div className="field span-2">
            <label htmlFor="fluxo-entrada">Entrada de exemplo (uma por linha: chave = valor)</label>
            <textarea id="fluxo-entrada" rows={3} value={workflow.sampleInputText}
              onChange={(e) => props.onChange({ sampleInputText: e.target.value })}
              placeholder={'cliente = Maria\nvalor = 1500'} />
            <span className="hint">Esses valores aparecem preenchidos ao executar e podem ser trocados na hora.</span>
          </div>
        </div>
      </section>
      <section className="panel" aria-labelledby="etapas-fluxo">
        <div className="section-heading no-margin"><h2 id="etapas-fluxo">Etapas</h2>
          <div className="actions">
            <button type="button" className="btn btn-small" onClick={() => addStep('set_values')}>+ Definir valores</button>
            <button type="button" className="btn btn-small" onClick={() => addStep('condition')}>+ Condição</button>
          </div></div>
        <p className="muted">O fluxo roda de cima para baixo. Numa condição, só o ramo “sim” ou o ramo “não” é executado, e depois o fluxo continua para a próxima etapa.</p>
        <ol className="step-list">
          {workflow.steps.map((step, index) => {
            const fixed = step.type === 'manual_trigger' || step.type === 'finish'
            return (
              <li className="step-card" key={step.id}>
                <div className="step-head">
                  <span className="step-number" aria-hidden="true">{index + 1}</span>
                  <div className="field grow">
                    <label htmlFor={`etapa-${step.id}`}>{STEP_TYPE_LABELS[step.type]}</label>
                    <input id={`etapa-${step.id}`} value={step.label}
                      onChange={(e) => patchStep(step.id, { label: e.target.value })} />
                  </div>
                  {!fixed && (
                    <div className="actions">
                      <button type="button" className="btn btn-small" aria-label={`Mover "${step.label}" para cima`}
                        disabled={index <= 1} onClick={() => moveStep(index, -1)}>↑</button>
                      <button type="button" className="btn btn-small" aria-label={`Mover "${step.label}" para baixo`}
                        disabled={index >= workflow.steps.length - 2} onClick={() => moveStep(index, 1)}>↓</button>
                      <button type="button" className="btn btn-small btn-danger"
                        onClick={() => setSteps(workflow.steps.filter((s) => s.id !== step.id))}>Remover</button>
                    </div>
                  )}
                </div>
                {step.type === 'manual_trigger' && <p className="muted small">Começa quando você clica em Executar e informa a entrada.</p>}
                {step.type === 'finish' && <p className="muted small">Encerra o fluxo e guarda o resultado no histórico.</p>}
                {step.type === 'set_values' && (
                  <div className="field"><label htmlFor={`valores-${step.id}`}>Valores (chave = valor)</label>
                    <textarea id={`valores-${step.id}`} rows={3} value={step.valuesText}
                      onChange={(e) => patchStep(step.id, { valuesText: e.target.value })}
                      placeholder={'status = aprovado\nprioridade = alta'} /></div>
                )}
                {step.type === 'condition' && (
                  <div className="form-grid">
                    <div className="field"><label htmlFor={`campo-${step.id}`}>Campo da entrada</label>
                      <input id={`campo-${step.id}`} value={step.path} placeholder="valor"
                        onChange={(e) => patchStep(step.id, { path: e.target.value })} /></div>
                    <div className="field"><label htmlFor={`operador-${step.id}`}>Comparação</label>
                      <select id={`operador-${step.id}`} value={step.operator}
                        onChange={(e) => patchStep(step.id, { operator: e.target.value as ConditionOperator })}>
                        {(Object.keys(OPERATOR_LABELS) as ConditionOperator[]).map((op) => (
                          <option key={op} value={op}>{OPERATOR_LABELS[op]}</option>
                        ))}
                      </select></div>
                    {step.operator !== 'exists' && (
                      <div className="field"><label htmlFor={`comparar-${step.id}`}>Valor de comparação</label>
                        <input id={`comparar-${step.id}`} value={step.valueText} placeholder="5000"
                          onChange={(e) => patchStep(step.id, { valueText: e.target.value })} /></div>
                    )}
                    <div className="field"><label htmlFor={`sim-${step.id}`}>Se for verdade, definir</label>
                      <textarea id={`sim-${step.id}`} rows={3} value={step.trueValuesText}
                        onChange={(e) => patchStep(step.id, { trueValuesText: e.target.value })} /></div>
                    <div className="field"><label htmlFor={`nao-${step.id}`}>Se for falso, definir</label>
                      <textarea id={`nao-${step.id}`} rows={3} value={step.falseValuesText}
                        onChange={(e) => patchStep(step.id, { falseValuesText: e.target.value })} /></div>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </section>
      {issues.length > 0 ? (
        <section className="panel panel-error" aria-labelledby="problemas-fluxo">
          <h2 id="problemas-fluxo">Antes de executar, ajuste:</h2>
          <ul>{issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </section>
      ) : (
        <p className="notice notice-ok" role="status">Fluxo válido pelo motor de execução. Pode executar.</p>
      )}
      <div className="actions editor-actions">
        <button type="submit" className="btn btn-dark">Concluir edição</button>
        <button type="button" className="btn" disabled={issues.length > 0} onClick={props.onRun}>Executar agora</button>
      </div>
    </form>
  )
}

function RunPanel(props: { workflow: StoredWorkflow; onBack: () => void; onRun: (t: string) => void }) {
  const [inputText, setInputText] = useState(props.workflow.sampleInputText)
  const [busy, setBusy] = useState(false)
  const issues = editorIssues(props.workflow)
  const inputErrors = parseKeyValues(inputText).errors
  return (
    <section className="panel" aria-labelledby="executar-titulo">
      <div className="toolbar"><button type="button" className="btn" onClick={props.onBack}>← Voltar para fluxos</button></div>
      <h2 id="executar-titulo">{props.workflow.name}</h2>
      <p className="muted">{props.workflow.description || 'Sem descrição.'}</p>
      {props.workflow.status === 'paused' && (
        <p className="warning" role="alert">Este fluxo está pausado. Você ainda pode executar manualmente para testar; ative-o na lista de fluxos quando quiser deixá-lo valendo.</p>
      )}
      <ol className="run-steps">
        {props.workflow.steps.map((s) => (
          <li key={s.id}><strong>{s.label}</strong> <span className="muted">({STEP_TYPE_LABELS[s.type]})</span></li>
        ))}
      </ol>
      <div className="field">
        <label htmlFor="entrada-execucao">Entrada (uma por linha: chave = valor)</label>
        <textarea id="entrada-execucao" rows={5} value={inputText}
          onChange={(e) => setInputText(e.target.value)} placeholder={'cliente = Maria\nvalor = 1500'} />
        <span className="hint">Números, true/false e texto são reconhecidos automaticamente.</span>
      </div>
      {[...issues, ...inputErrors].length > 0 && (
        <div className="panel-error inline" role="alert">
          <ul>{[...issues, ...inputErrors].map((i) => <li key={i}>{i}</li>)}</ul>
        </div>
      )}
      <div className="actions">
        <button type="button" className="btn btn-dark"
          disabled={busy || issues.length > 0 || inputErrors.length > 0}
          onClick={() => { setBusy(true); props.onRun(inputText) }}>
          {busy ? 'Executando…' : 'Executar fluxo'}
        </button>
      </div>
    </section>
  )
}

function ExecutionList(props: {
  executions: StoredExecution[]; selected: StoredExecution | null
  onSelect: (e: StoredExecution | null) => void; onClear: () => void
}) {
  const { executions, selected } = props
  return (<>
    <div className="toolbar">
      <p className="muted">{executions.length} execução(ões) guardada(s) neste navegador (máximo de 200).</p>
      {executions.length > 0 && <button type="button" className="btn btn-danger" onClick={props.onClear}>Limpar histórico</button>}
    </div>
    {executions.length === 0 ? (
      <div className="empty"><h2>Nenhuma execução ainda</h2>
        <p>Execute um fluxo na aba Fluxos e o resultado, etapa por etapa, aparece aqui.</p></div>
    ) : (
      <div className="two-col executions-layout">
        <ul className="plain-list" aria-label="Histórico de execuções">
          {executions.map((e) => (
            <li key={e.id}>
              <button type="button" className={`execution-item ${selected?.id === e.id ? 'active' : ''}`}
                aria-pressed={selected?.id === e.id} onClick={() => props.onSelect(e)}>
                <strong>{e.workflowName}</strong>
                <span className="muted">{e.status === 'succeeded' ? '✅ Sucesso' : '❌ Falha'} · {formatDate(e.startedAt)} · {e.durationMs} ms · {e.steps.length} etapa(s)</span>
              </button>
            </li>
          ))}
        </ul>
        <section className="panel" aria-labelledby="detalhe-execucao">
          {selected ? (<>
            <h2 id="detalhe-execucao">{selected.workflowName}</h2>
            <p className="muted">{selected.status === 'succeeded' ? 'Concluída com sucesso' : 'Falhou'} · início {formatDate(selected.startedAt)} · duração {selected.durationMs} ms</p>
            {selected.error && <p className="warning" role="alert">Erro: {selected.error}</p>}
            <h3>Etapas executadas</h3>
            <ol className="step-results">
              {selected.steps.map((step) => (
                <li key={step.nodeId}>
                  <strong>{selected.stepLabels[step.nodeId] ?? step.nodeId}</strong>{' '}
                  <span className="muted">({STEP_TYPE_LABELS[step.type]})</span>
                  {step.output !== undefined && <pre>{JSON.stringify(step.output, null, 2)}</pre>}
                </li>
              ))}
            </ol>
            <h3>Entrada</h3><ValuesTable values={selected.input} />
            <h3>Variáveis finais</h3><ValuesTable values={selected.context} />
          </>) : <p className="muted">Escolha uma execução ao lado para ver os detalhes.</p>}
        </section>
      </div>
    )}
  </>)
}

function Integrations() {
  const items = [
    { name: 'CRM e vendas', status: 'Planejado', detail: 'Eventos como novo lead, proposta enviada, proposta sem resposta e venda fechada. Qualquer CRM ou planilha de vendas pode virar gatilho no futuro, por API ou webhook — nada conectado nesta versão.' },
    { name: 'WhatsApp, e-mail e atendimento', status: 'Planejado', detail: 'Follow-ups, confirmações e avisos ao cliente. Nenhuma mensagem é enviada ou recebida nesta versão; envio real exige backend, consentimento, LGPD e descadastramento.' },
    { name: 'Pagamentos e financeiro', status: 'Planejado', detail: 'Pagamento confirmado, boleto/pix vencendo, cobrança e recibo como gatilhos ou ações. Nenhum provedor de pagamento está conectado.' },
    { name: 'Agenda, tarefas e formulários', status: 'Planejado', detail: 'Agendamento criado, tarefa vencendo e formulário preenchido (site, landing page ou ferramenta externa) como início de fluxo.' },
    { name: 'APIs e webhooks genéricos', status: 'Planejado', detail: 'A forma universal de ligar qualquer negócio: um sistema avisa um evento, o Flow aplica a regra e chama outro sistema. O motor atual só executa etapas internas e determinísticas, sem chamar serviços externos nem executar código arbitrário.' },
    { name: 'MOVA Gestão', status: 'Ponte simulada', detail: 'Na aba Ponte MOVA já dá para simular eventos do Gestão (orçamento aprovado/sem resposta, agendamento, pagamento, estoque mínimo, prazo vencendo) e ações de volta (tarefa, orçamento rascunho, agenda, status). O Gestão real, em produção para MOVESCOLAR e JCS Móveis, ainda não está conectado: falta API/webhook de eventos, MOVA ID e permissões. O Flow não duplica o que o Gestão já faz por dentro.' },
    { name: 'MOVA Connect', status: 'Ponte simulada', detail: 'Na aba Ponte MOVA já dá para simular eventos do Connect (novo lead, resposta, aniversário, campanha, e-mail falhou) e ações de volta (mensagem, follow-up, registro de comunicação). O Connect real ainda não está conectado e nada é enviado: falta validar automação/envio, API, consentimento e descadastramento (LGPD).' },
    { name: 'MOVA ID (login compartilhado)', status: 'Proposto', detail: 'Identidade única proposta para o ecossistema, com permissões por produto e isolamento de dados entre apps e empresas. Ainda não existe no Flow: hoje não há login.' },
    { name: 'Banco de dados', status: 'Não conectado', detail: 'Hoje fluxos e execuções ficam no localStorage deste navegador. Banco (Neon, Supabase ou outro) exige decidir projeto, custo, isolamento por empresa e aplicar SQL com RLS/autorização revisadas.' },
    { name: 'Login e usuários (auth)', status: 'Não conectado', detail: 'Ainda não há contas nem permissões. Qualquer pessoa com acesso a este navegador vê os dados locais.' },
    { name: 'Hospedagem (Cloudflare ou outra)', status: 'Não publicado', detail: 'O código está no GitHub e roda localmente com npm run dev. Publicar exige escolher hospedagem e domínio.' },
  ]
  return (<>
    <section className="welcome">
      <p className="eyebrow">INTEGRAÇÕES</p>
      <h2>Nada conectado ainda — e isso é proposital.</h2>
      <p>Esta versão funciona 100% no navegador, com eventos simulados, para qualquer negócio testar a automação sem risco e sem tocar em nenhum sistema em produção. Abaixo está, sem maquiagem, o que falta conectar e o que cada conexão exige decidir.</p>
    </section>
    <div className="flow-grid">
      {items.map((item) => (
        <article className="flow-card" key={item.name}>
          <div className="flow-card-head"><h2>{item.name}</h2><span className="badge badge-paused">{item.status}</span></div>
          <p className="muted">{item.detail}</p>
        </article>
      ))}
    </div>
  </>)
}
