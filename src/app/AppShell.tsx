import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { StudioDashboard, StudioIcon, type StudioEntry } from './StudioDashboard.tsx'
import {CEREBRO_ORIGIN,handoffNonce,isHandoffMessage,makeDraft,saveHandoff,mobileTicket,redeemMobileTicket,type SavedHandoff} from '../features/brandPost/cerebroHandoff'
import type { StudioFormat } from '../features/photoEditor/studioModel.ts'
import {
  executeWorkflow, type ApprovalDecision, type ConditionOperator, type WaitMode, type WaitUnit,
  type WorkflowExecutionResult,
} from '../features/workflows/executeWorkflow.ts'
import { validateWorkflow } from '../features/workflows/validateWorkflow.ts'
import {
  EXECUTION_STATUS_LABELS, OPERATOR_LABELS, STEP_TYPE_LABELS, WORKFLOW_CATEGORIES, blankWorkflow,
  editorIssues, makeStep, newId, parseKeyValues, stepLabels, toDefinition,
  type EditorStep, type StoredExecution, type StoredWorkflow, type WorkflowCategory,
} from '../features/workflows/editorModel.ts'
const BrandPostPanel = lazy(() => import('./BrandPostPanel').then(m=>({default:m.BrandPostPanel})))
const CreativeStudioPanel = lazy(() => import('./CreativeStudioPanel').then(m=>({default:m.CreativeStudioPanel})))
const ModelGallery = lazy(() => import('./ModelGallery.tsx').then(m=>({default:m.ModelGallery})))
const BridgePanel = lazy(() => import('./BridgePanel.tsx').then((m) => ({ default: m.BridgePanel })))
const PhotoEditorPanel = lazy(() => import('./PhotoEditorPanel.tsx').then((m) => ({ default: m.PhotoEditorPanel })))
const WorkspacesPanel = lazy(() => import('./WorkspacesPanel.tsx').then((m) => ({ default: m.WorkspacesPanel })))
const PostsPanel = lazy(() => import('./PostsPanel.tsx').then((m) => ({ default: m.PostsPanel })))
const AutomationsPanel = lazy(() => import('./AutomationsPanel.tsx').then((m) => ({ default: m.AutomationsPanel })))
import { AccountPanel, AuthGate, type AccountContext } from './AccountPanel.tsx'
import type { BridgeEventRecord, BridgeRule } from '../features/bridge/bridgeModel.ts'
import {
  loadBridgeConfig, loadBridgeEvents, loadBridgeQueue, loadBridgeRules, loadExecutions, loadWorkflows,
  saveBridgeConfig, saveBridgeEvents, saveBridgeQueue, saveBridgeRules, saveExecutions, saveWorkflows,
  buildLocalBackup, parseLocalBackup,
} from '../lib/localStore.ts'
import type { BridgeConnectionConfig, BridgeOutboundAction } from '../features/bridge/bridgeTransport.ts'

type Section = 'brandpost' | 'creative' | 'home' | 'editor' | 'models' | 'automation' | 'more' | 'overview' | 'flows' | 'bridge' | 'integrations' | 'executions' | 'workspaces' | 'account'
type PrimarySection = 'home' | 'editor' | 'models' | 'automation' | 'more'
const SECTIONS: { id: PrimarySection; label: string }[] = [
  { id: 'home', label: 'Estúdio' },
  { id: 'editor', label: 'Editor' },
  { id: 'models', label: 'Modelos' },
  { id: 'automation', label: 'Automação' },
  { id: 'more', label: 'Mais' },
]
const SECTION_TITLES: Record<Section, string> = {
  brandpost: 'Posts institucionais', creative: 'Oficina criativa', home: 'Seu estúdio', editor: 'Editor criativo', models: 'Modelos', automation: 'Automação', more: 'Mais',
  overview: 'Automação', flows: 'Fluxos', bridge: 'Ponte MOVA', workspaces: 'Workspaces',
  integrations: 'Integrações', executions: 'Execuções', account: 'Conta e empresa',
}
const MOBILE_NAV: { id: PrimarySection; label: string; icon: string }[] = [
  { id: 'home', label: 'Estúdio', icon: 'M3 11l9-8 9 8v10h-6v-7H9v7H3z' },
  { id: 'editor', label: 'Editor', icon: 'M4 5h16v14H4zM4 15l5-5 3 3 3-3 5 5M9 9h.01' },
  { id: 'models', label: 'Modelos', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { id: 'automation', label: 'Automação', icon: 'M6 3v6a3 3 0 0 0 3 3h9M18 21v-6a3 3 0 0 0-3-3H6M15 8l3 4-3 4M9 16l-3-4 3-4' },
  { id: 'more', label: 'Mais', icon: 'M5 12h.01M12 12h.01M19 12h.01' },
]
function primarySection(section: Section): PrimarySection {
  if (section === 'creative' || section === 'brandpost') return 'home'
  if (section === 'home' || section === 'editor' || section === 'models' || section === 'more') return section
  return 'automation'
}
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
  return <AuthGate>{(ctx) => <AppShellInner ctx={ctx} />}</AuthGate>
}
function AppShellInner(props: { ctx: AccountContext }) {
  const { ctx } = props
  const [section, setSection] = useState<Section>('home')
  const [receivedPost,setReceivedPost]=useState<(SavedHandoff&{workspaceId:string})|null>(null)
  const [mobileRequest]=useState(()=>({ticket:mobileTicket(window.location.hash),workspaceId:ctx.account.workspace.id}))
  const [studioTool, setStudioTool] = useState<StudioEntry>('foto')
  const [editorFormat, setEditorFormat] = useState<StudioFormat>('vertical')
  const [editorTemplate, setEditorTemplate] = useState<string | undefined>(undefined)
  const [editorTexts, setEditorTexts] = useState<Record<string, string> | undefined>(undefined)
  const [workflows, setWorkflows] = useState<StoredWorkflow[]>(() => loadWorkflows())
  const [executions, setExecutions] = useState<StoredExecution[]>(() => loadExecutions())
  const [bridgeRules, setBridgeRules] = useState<BridgeRule[]>(() => loadBridgeRules())
  const [bridgeEvents, setBridgeEvents] = useState<BridgeEventRecord[]>(() => loadBridgeEvents())
  const [bridgeQueue, setBridgeQueue] = useState<BridgeOutboundAction[]>(() => loadBridgeQueue())
  const [bridgeConfig, setBridgeConfig] = useState<BridgeConnectionConfig>(() => loadBridgeConfig())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(()=>{
    const ticket=mobileRequest.ticket;if(!ticket)return
    if(window.location.hash.startsWith('#cerebro-mobile='))history.replaceState(null,'',location.pathname+location.search)
    if(ctx.account.session.role==='viewer'||ctx.account.workspace.id!==mobileRequest.workspaceId){setNotice('Recebimento indisponível nesta empresa ou perfil.');return}
    let done=false;const controller=new AbortController();const timer=window.setTimeout(()=>controller.abort(),15000)
    setNotice('Recebendo rascunho do Cérebro…')
    void redeemMobileTicket(ticket,controller.signal).then(packet=>{
      if(done)return
      const post=makeDraft(packet),saved=saveHandoff(window.localStorage,ctx.account.workspace.id,packet.nonce,post)
      if(saved){setReceivedPost({id:packet.nonce,post,workspaceId:ctx.account.workspace.id});setSection('brandpost');setNotice('Rascunho do Cérebro salvo nesta empresa, ainda sem aprovação.')}
      else setNotice('Não foi possível salvar neste aparelho. O original permanece no Cérebro.')
    }).catch(()=>{if(!done)setNotice('Link expirado ou conexão indisponível. Volte ao Cérebro e tente novamente.')}).finally(()=>clearTimeout(timer))
    return()=>{done=true;controller.abort();clearTimeout(timer)}
  },[mobileRequest,ctx.account.workspace.id,ctx.account.session.role])
  useEffect(()=>{
    const nonce=handoffNonce(window.location.hash), opener=window.opener as Window|null
    if(!nonce||!opener||ctx.account.session.role==='viewer')return
    let done=false
    function receive(event:MessageEvent){
      if(done)return
      const packet=isHandoffMessage(event,opener,nonce!)
      if(!packet)return
      const post=makeDraft(packet)
      const saved=saveHandoff(window.localStorage,ctx.account.workspace.id,packet.nonce,post)
      done=true
      clearInterval(ping);clearTimeout(expire)
      window.removeEventListener('message',receive)
      history.replaceState(null,'',location.pathname+location.search)
      if(saved){setReceivedPost({id:packet.nonce,post,workspaceId:ctx.account.workspace.id});setSection('brandpost');setNotice('Rascunho do Cérebro salvo nesta empresa, ainda sem aprovação.')}
      else setNotice('O rascunho não foi salvo: armazenamento cheio ou incompatível. O original permanece no Cérebro.')
      opener!.postMessage({type:'mova.flow.result.v1',nonce,ok:saved},CEREBRO_ORIGIN)
      window.opener=null
    }
    const ready=()=>opener.postMessage({type:'mova.flow.ready.v1',nonce},CEREBRO_ORIGIN)
    window.addEventListener('message',receive)
    const ping=window.setInterval(ready,500)
    const expire=window.setTimeout(()=>{done=true;clearInterval(ping);window.removeEventListener('message',receive);setNotice('A transferência expirou. Volte ao Cérebro e tente novamente.')},60000)
    ready()
    return()=>{done=true;clearInterval(ping);clearTimeout(expire);window.removeEventListener('message',receive)}
  },[ctx.account.workspace.id,ctx.account.session.role])
  useEffect(() => saveWorkflows(workflows), [workflows])
  useEffect(() => saveExecutions(executions), [executions])
  useEffect(() => saveBridgeRules(bridgeRules), [bridgeRules])
  useEffect(() => saveBridgeEvents(bridgeEvents), [bridgeEvents])
  useEffect(() => saveBridgeQueue(bridgeQueue), [bridgeQueue])
  useEffect(() => saveBridgeConfig(bridgeConfig), [bridgeConfig])
  const editing = workflows.find((w) => w.id === editingId) ?? null
  const running = workflows.find((w) => w.id === runningId) ?? null
  const selectedExecution = executions.find((e) => e.id === selectedExecutionId) ?? null
  const stats = useMemo(() => ({
    flows: workflows.length,
    active: workflows.filter((w) => w.status === 'active').length,
    executions: executions.length,
    succeeded: executions.filter((e) => e.status === 'succeeded').length,
    failed: executions.filter((e) => e.status === 'failed').length,
    waitingApproval: executions.filter((e) => e.status === 'waiting_approval').length,
    waiting: executions.filter((e) => e.status === 'waiting').length,
  }), [workflows, executions])

  function go(next: Section) {
    setSection(next); setEditingId(null); setRunningId(null); setSelectedExecutionId(null); setNotice(null)
  }
  function openStudioTool(tool: StudioEntry) {
    setStudioTool(tool); setEditorTemplate(undefined); setEditorTexts(undefined); go('editor')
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
  function executionFromResult(
    workflow: StoredWorkflow,
    input: Record<string, unknown>,
    startedAt: string,
    result: WorkflowExecutionResult,
    existing?: StoredExecution,
  ): StoredExecution {
    const definition = existing?.definition ?? toDefinition(workflow)
    return {
      id: existing?.id ?? newId('execucao'),
      workflowId: workflow.id,
      workflowName: workflow.name,
      status: result.status,
      startedAt: existing?.startedAt ?? startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Math.max(0, Date.now() - Date.parse(existing?.startedAt ?? startedAt)),
      input: existing?.input ?? input,
      context: result.context,
      steps: result.steps,
      stepLabels: existing?.stepLabels ?? stepLabels(workflow),
      error: result.status === 'failed' || result.status === 'rejected' ? result.error : null,
      pending: result.status === 'waiting_approval' || result.status === 'waiting' ? result.pending : null,
      definition,
    }
  }
  function noticeForExecution(workflowName: string, result: WorkflowExecutionResult): string {
    if (result.status === 'succeeded') return `Fluxo "${workflowName}" executado com sucesso.`
    if (result.status === 'waiting_approval')
      return `Fluxo "${workflowName}" pausou aguardando aprovação: ${result.pending.title} Decida na caixa de aprovações.`
    if (result.status === 'waiting')
      return `Fluxo "${workflowName}" aguardando até ${formatDate(result.pending.resumeAt)} (${result.pending.description}). Ele retoma ao vencer, ao reabrir o app.`
    if (result.status === 'rejected') return `Fluxo "${workflowName}" encerrado por recusa.`
    return `Fluxo "${workflowName}" falhou: ${result.error}`
  }
  async function runWorkflow(workflow: StoredWorkflow, inputText: string) {
    const parsed = parseKeyValues(inputText)
    const startedAt = new Date().toISOString()
    const result = await executeWorkflow(toDefinition(workflow), { input: parsed.values })
    const execution = executionFromResult(workflow, parsed.values, startedAt, result)
    setExecutions((p) => [execution, ...p]); setSelectedExecutionId(execution.id)
    setRunningId(null); setSection('executions')
    setNotice(noticeForExecution(workflow.name, result))
  }
  async function resumeExecution(
    execution: StoredExecution,
    opts: { decision?: ApprovalDecision; advanceWaitNow?: boolean },
  ) {
    const workflow = workflows.find((w) => w.id === execution.workflowId)
    const definition = execution.definition ?? (workflow ? toDefinition(workflow) : null)
    if (!definition || !execution.pending) {
      setNotice('Não foi possível retomar: a definição guardada desta execução não está disponível.')
      return
    }
    const result = await executeWorkflow(definition, {
      resume: {
        nodeId: execution.pending.nodeId,
        context: execution.context,
        steps: execution.steps,
        decision: opts.decision,
        decidedBy: 'Usuário local (neste navegador)',
        advanceWaitNow: opts.advanceWaitNow,
      },
    })
    const fallbackWorkflow: StoredWorkflow = workflow ?? {
      id: execution.workflowId, name: execution.workflowName, description: '', status: 'active',
      createdAt: execution.startedAt, updatedAt: execution.startedAt, steps: [], sampleInputText: '',
    }
    const updated = executionFromResult(fallbackWorkflow, execution.input, execution.startedAt, result, execution)
    setExecutions((p) => p.map((e) => (e.id === execution.id ? updated : e)))
    setSelectedExecutionId(execution.id)
    setNotice(noticeForExecution(execution.workflowName, result))
  }
  async function rerunExecution(execution: StoredExecution) {
    const workflow = workflows.find((w) => w.id === execution.workflowId)
    const definition = execution.definition ?? (workflow ? toDefinition(workflow) : null)
    if (!definition) {
      setNotice('Não foi possível reexecutar: a definição guardada desta execução não está disponível.')
      return
    }
    const startedAt = new Date().toISOString()
    const result = await executeWorkflow(definition, { input: execution.input })
    const fallback: StoredWorkflow = workflow ?? {
      id: execution.workflowId, name: execution.workflowName, description: '', status: 'active',
      createdAt: execution.startedAt, updatedAt: execution.startedAt, steps: [], sampleInputText: '',
    }
    const fresh = executionFromResult(fallback, execution.input, startedAt, result)
    fresh.definition = definition
    setExecutions((p) => [fresh, ...p]); setSelectedExecutionId(fresh.id)
    setNotice(`Reexecução de "${execution.workflowName}" com a mesma entrada: ${noticeForExecution(execution.workflowName, result)}`)
  }
  function exportBackup() {
    const backup = buildLocalBackup({ workflows, executions, bridgeRules })
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `mova-flow-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click()
    URL.revokeObjectURL(url)
    setNotice('Backup local exportado (fluxos, execuções e regras; sem chave nem segredo).')
  }
  async function importBackup(file: File) {
    const parsed = parseLocalBackup(await file.text())
    if (!parsed.ok) { setNotice(`Importação recusada: ${parsed.error}`); return }
    const b = parsed.backup
    if (!window.confirm(`Substituir os dados deste navegador pelo backup de ${b.exportedAt}? (${b.workflows.length} fluxo(s), ${b.executions.length} execução(ões), ${b.bridgeRules.length} regra(s))`)) return
    setWorkflows(b.workflows); setExecutions(b.executions); setBridgeRules(b.bridgeRules)
    setSelectedExecutionId(null)
    setNotice('Backup local importado. A chave da ponte não faz parte do backup.')
  }
  // Esperas vencidas retomam ao abrir o app e na verificação periódica (sem servidor).
  useEffect(() => {
    const checkDueWaits = () => {
      const due = executions.filter(
        (e) => e.status === 'waiting' && e.pending?.kind === 'wait' && Date.parse(e.pending.resumeAt) <= Date.now(),
      )
      for (const execution of due) void resumeExecution(execution, {})
    }
    checkDueWaits()
    const timer = window.setInterval(checkDueWaits, 30_000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [executions.length])
  const title = SECTION_TITLES[section]
  return (
    <main className={`shell flow-studio-shell ${section === 'home' ? 'studio-home-shell' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src={`${import.meta.env.BASE_URL}mova-flow-logo.svg`} alt="MOVA Flow" width="484" height="647" /><div className="studio-brand-name">MOVA <b>FLOW</b><small>S T U D I O</small></div>
        </div>
        <p className="eyebrow">SEU ESPAÇO DE TRABALHO</p>
        <nav aria-label="Navegação principal">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" className={`nav-item ${primarySection(section) === s.id ? 'active' : ''}`}
              aria-current={primarySection(section) === s.id ? 'page' : undefined} onClick={() => go(s.id)}>
              <span className="studio-nav-icon" aria-hidden="true">{s.id === 'home' ? '⌂' : s.id === 'models' ? '▥' : s.id === 'automation' ? '↝' : s.id === 'more' ? '⋯' : <StudioIcon name="foto"/>}</span>{s.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot"><span className="studio-foot-kicker"><span/> AMBIENTE LOCAL</span><br />Criação e automação.<br />Ecossistema MOVA.</div>
      </aside>
      <section className="content">
        <header className="topbar">
          <div><span className="eyebrow">MOVA FLOW STUDIO</span>
            <h1>{editing ? 'Editar fluxo' : running ? 'Executar fluxo' : title}</h1></div>
          <span className="env-pill"><span className="studio-live-dot"/> {ctx.account.workspace.name}</span>
          <button type="button" className="btn btn-small" onClick={() => void ctx.logout()}>Sair</button>
        </header>
        {notice && <p className="notice" role="status">{notice}</p>}
        <div className="view" key={editing ? `edit-${editing.id}` : running ? `run-${running.id}` : section}>
        {['flows', 'bridge', 'executions', 'integrations', 'workspaces'].includes(section) && !editing && !running && (
          <div className="toolbar automation-back">
            <button type="button" className="btn" onClick={() => go('automation')}>← Automação</button>
          </div>
        )}
        {section === 'home' && !editing && !running && <StudioDashboard workspace={ctx.account.workspace.name} stats={stats} onEditor={openStudioTool} onModels={() => go('models')} onAutomation={() => go('automation')} onExecutions={() => go('executions')} onCreative={() => go('creative')} onBrandPost={() => go('brandpost')} />}
        {section === 'brandpost' && !editing && !running && <Suspense fallback={<p className="muted">Abrindo posts…</p>}><BrandPostPanel key={ctx.account.workspace.id+'-'+(receivedPost?.workspaceId===ctx.account.workspace.id?receivedPost.id:'')} initialPost={ctx.account.session.role!=='viewer'&&receivedPost?.workspaceId===ctx.account.workspace.id?receivedPost.post:undefined} workspaceId={ctx.account.workspace.id} readOnly={ctx.account.session.role === 'viewer'} /></Suspense>}
        {section === 'creative' && !editing && !running && <Suspense fallback={<p className="muted">Abrindo oficina…</p>}><CreativeStudioPanel key={ctx.account.workspace.id} workspaceId={ctx.account.workspace.id} workspaceName={ctx.account.workspace.name} readOnly={ctx.account.session.role === 'viewer'} /></Suspense>}
        {section === 'models' && !editing && !running && (
          <Suspense fallback={<p className="muted">Abrindo galeria…</p>}><ModelGallery onOpenEditor={(format, template) => { setStudioTool('foto'); setEditorFormat(format); setEditorTemplate(template); setEditorTexts(undefined); go('editor') }} /></Suspense>
        )}
        {section === 'automation' && !editing && !running && (<>
          <AutomationHub stats={stats} bridgeRules={bridgeRules} bridgeEvents={bridgeEvents}
            onOpenBridge={() => go('bridge')} onOpenFlows={() => go('flows')}
            onOpenExecutions={() => go('executions')} onOpenIntegrations={() => go('integrations')} onOpenWorkspaces={() => go('workspaces')}
            onCreate={createWorkflow} />
          <Suspense fallback={<p className="muted">Abrindo automações…</p>}>
            <AutomationsPanel workspaceId={ctx.account.workspace.id} workspaceName={ctx.account.workspace.name} />
            <PostsPanel workspaceId={ctx.account.workspace.id}
              onOpenEditor={(template, texts) => { setStudioTool('foto'); setEditorFormat('vertical'); setEditorTemplate(template); setEditorTexts(texts); go('editor') }} />
          </Suspense>
          <Overview stats={stats} workflows={workflows} executions={executions}
            bridgeRules={bridgeRules} bridgeEvents={bridgeEvents}
            onCreate={createWorkflow} onOpenFlows={() => go('flows')} onOpenBridge={() => go('bridge')}
            onOpenExecutions={() => go('executions')} onOpenEditor={() => go('editor')}
            onRun={(w) => { setSection('flows'); setRunningId(w.id) }}
            onOpenExecution={(e) => { setSection('executions'); setSelectedExecutionId(e.id) }} />
        </>)}
        {section === 'more' && !editing && !running && (
          <More onOpenEditor={() => go('editor')} onOpenModels={() => go('models')}
            onOpenAutomation={() => go('automation')} onOpenBridge={() => go('bridge')} onOpenAccount={() => go('account')}
            onExportBackup={exportBackup} onImportBackup={(f) => void importBackup(f)} />
        )}
        {section === 'overview' && !editing && !running && (
          <Overview stats={stats} workflows={workflows} executions={executions}
            bridgeRules={bridgeRules} bridgeEvents={bridgeEvents}
            onCreate={createWorkflow} onOpenFlows={() => go('flows')} onOpenBridge={() => go('bridge')}
            onOpenExecutions={() => go('executions')} onOpenEditor={() => go('editor')}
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
          <Suspense fallback={<p className="muted">Abrindo a Ponte MOVA…</p>}>
          <BridgePanel rules={bridgeRules} events={bridgeEvents}
            queue={bridgeQueue} config={bridgeConfig}
            onRulesChange={setBridgeRules} onEventsChange={setBridgeEvents}
            onQueueChange={setBridgeQueue} onConfigChange={setBridgeConfig}
            onNotice={setNotice} />
          </Suspense>
        )}
        {section === 'editor' && !editing && !running && (
          <Suspense fallback={<p className="muted">Abrindo o editor de fotos…</p>}><PhotoEditorPanel initialTool={studioTool} key={`${studioTool}-${editorFormat}-${editorTemplate ?? 'salvo'}-${JSON.stringify(editorTexts ?? {})}`} initialFormat={editorFormat} initialTemplate={editorTemplate} initialTexts={editorTexts} /></Suspense>
        )}
        {section === 'integrations' && !editing && !running && <Integrations />}
        {section === 'account' && !editing && !running && (
          <AccountPanel ctx={ctx} onNotice={setNotice} />
        )}
        {section === 'workspaces' && !editing && !running && (
          <Suspense fallback={<p className="muted">Abrindo workspaces…</p>}>
            <WorkspacesPanel onNotice={setNotice} store={ctx.service.store}
              userId={ctx.account.user.id} workspaceId={ctx.account.workspace.id}
              persistExternal={ctx.persist}
              onWorkspaceChange={(id) => { void ctx.service.switchWorkspace(ctx.account.token, id).then(ctx.setAccount).catch((e) => setNotice(e instanceof Error ? e.message : 'Não foi possível trocar de empresa.')) }} />
          </Suspense>
        )}
        {section === 'executions' && !editing && !running && (
          <ExecutionList executions={executions} selected={selectedExecution}
            onSelect={(e) => setSelectedExecutionId(e?.id ?? null)}
            onApprove={(e) => void resumeExecution(e, { decision: 'approved' })}
            onReject={(e) => void resumeExecution(e, { decision: 'rejected' })}
            onAdvanceWait={(e) => void resumeExecution(e, { advanceWaitNow: true })}
            onRerun={(e) => void rerunExecution(e)}
            onClear={() => {
              if (window.confirm('Limpar todo o histórico de execuções deste navegador?')) {
                setExecutions([]); setSelectedExecutionId(null); setNotice('Histórico de execuções limpo.')
              }
            }} />
        )}
        </div>
        <footer>M O V A&nbsp; B U S I N E S S <span>·</span> MOVA FLOW STUDIO · PRÉVIA DE DESIGN</footer>
      </section>
      <nav className="mobile-nav" aria-label="Navegação principal no celular">
        {MOBILE_NAV.map((item) => {
          const active = primarySection(section) === item.id || ((editing || running) && item.id === 'automation')
          return (
            <button key={item.id} type="button" className={`mobile-nav-item ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined} aria-label={item.label}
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

function AutomationHub(props: {
  stats: { flows: number; active: number; executions: number; waitingApproval: number; waiting: number }
  bridgeRules: BridgeRule[]; bridgeEvents: BridgeEventRecord[]
  onOpenBridge: () => void; onOpenFlows: () => void; onOpenExecutions: () => void
  onOpenIntegrations: () => void; onOpenWorkspaces: () => void; onCreate: () => void
}) {
  const cards = [
    { name: 'Ponte MOVA', detail: `${props.bridgeRules.filter((r) => r.enabled).length} regra(s) ativa(s) · Gestão ↔ Connect`, action: props.onOpenBridge, label: 'Abrir ponte' },
    { name: 'Fluxos', detail: `${props.stats.flows} fluxo(s) · ${props.stats.active} ativo(s) neste navegador`, action: props.onOpenFlows, label: 'Ver fluxos' },
    { name: 'Execuções', detail: `${props.stats.executions} execução(ões) · ${props.stats.waitingApproval + props.stats.waiting} aguardando você`, action: props.onOpenExecutions, label: 'Ver execuções' },
    { name: 'Integrações', detail: 'O que está ligado, o que falta plugar e os limites reais.', action: props.onOpenIntegrations, label: 'Ver integrações' },
    { name: 'Workspaces', detail: 'Empresas independentes, fluxos, histórico e limites (dev local).', action: props.onOpenWorkspaces, label: 'Abrir workspaces' },
  ]
  return (
    <section className="automation-hub" aria-labelledby="automacao-titulo">
      <div className="section-heading no-margin">
        <div><p className="eyebrow">AUTOMAÇÃO</p><h2 id="automacao-titulo">Ponte, fluxos e execuções em um só lugar.</h2></div>
        <button type="button" className="btn btn-dark" onClick={props.onCreate}>Novo fluxo</button>
      </div>
      <div className="flow-grid automation-grid">
        {cards.map((card) => (
          <article className="flow-card" key={card.name}>
            <h2>{card.name}</h2><p className="muted">{card.detail}</p>
            <button type="button" className="btn" onClick={card.action}>{card.label}</button>
          </article>
        ))}
      </div>
    </section>
  )
}

function More(props: {
  onOpenEditor: () => void; onOpenModels: () => void; onOpenAutomation: () => void; onOpenBridge: () => void; onOpenAccount: () => void
  onExportBackup: () => void; onImportBackup: (file: File) => void
}) {
  return (<>
    <section className="welcome">
      <p className="eyebrow">MAIS</p>
      <h2>MOVA Flow</h2>
      <p>App de edição de fotos MOVESCOLAR com uma aba de Automação para a Ponte MOVA, fluxos, execuções e integrações.</p>
      <div className="actions">
        <button type="button" className="btn btn-light" onClick={props.onOpenEditor}>Editar foto</button>
        <button type="button" className="btn btn-ghost-light" onClick={props.onOpenModels}>Modelos</button>
        <button type="button" className="btn btn-ghost-light" onClick={props.onOpenAutomation}>Automação</button>
      </div>
    </section>
    <div className="flow-grid more-grid">
      <article className="flow-card"><h2>Onde ficam os dados</h2>
        <p className="muted">Fotos editadas ficam só neste aparelho. Nesta candidata dev, conta/empresa ficam em ambiente descartável local; produção e Ponte 0.15.1 não são tocadas.</p></article>
      <article className="flow-card"><h2>Ponte MOVA</h2>
        <p className="muted">Gestão e Connect se falam pela ponte, com aprovação e registro. Mensagem real só sai depois das validações e da sua aprovação.</p>
        <button type="button" className="btn" onClick={props.onOpenBridge}>Abrir Ponte MOVA</button></article>
      <article className="flow-card"><h2>Backup local</h2>
        <p className="muted">Exporte fluxos, execuções e regras deste navegador (sem chave nem segredo) e importe em outro aparelho. Com login dev por convite; sessão fica só em memória e some ao recarregar.</p>
        <div className="actions wrap">
          <button type="button" className="btn" onClick={props.onExportBackup}>Exportar backup</button>
          <label className="btn">Importar backup
            <input type="file" accept="application/json" hidden
              onChange={(e) => { const f = e.target.files?.[0]; if (f) props.onImportBackup(f); e.target.value = '' }} />
          </label>
        </div></article>
      <article className="flow-card"><h2>Conta e empresa</h2>
        <p className="muted">Empresa ativa, pessoas, convites, papéis, MFA e importação local explícita.</p>
        <button type="button" className="btn" onClick={props.onOpenAccount}>Abrir conta e empresa</button></article>
      <article className="flow-card"><h2>Versão</h2>
        <p className="muted">MOVA Flow Studio 0.24.0-dev · Posts institucionais, Photo Studio e automações preservados.</p></article>
    </div>
  </>)
}


function Overview(props: {
  stats: { flows: number; active: number; executions: number; succeeded: number; failed: number; waitingApproval: number; waiting: number }
  workflows: StoredWorkflow[]; executions: StoredExecution[]
  bridgeRules: BridgeRule[]; bridgeEvents: BridgeEventRecord[]
  onCreate: () => void; onOpenFlows: () => void; onOpenBridge: () => void; onOpenExecutions: () => void; onOpenEditor: () => void
  onRun: (w: StoredWorkflow) => void; onOpenExecution: (e: StoredExecution) => void
}) {
  const { stats, workflows, executions, bridgeRules, bridgeEvents } = props
  const cards = [
    { label: 'Fluxos', value: stats.flows, detail: `${stats.active} ativo(s)` },
    { label: 'Execuções', value: stats.executions, detail: 'neste navegador' },
    { label: 'Com sucesso', value: stats.succeeded, detail: 'execuções concluídas' },
    { label: 'Com falha', value: stats.failed, detail: 'execuções com erro' },
    { label: 'Aguardando você', value: stats.waitingApproval + stats.waiting, detail: `${stats.waitingApproval} aprovação(ões) · ${stats.waiting} espera(s)` },
  ]
  return (<>
    <section className="welcome">
      <p className="eyebrow">AUTOMAÇÃO DE PROCESSOS</p>
      <h2>Seus processos, em um só fluxo.</h2>
      <p>Automação para qualquer negócio — vendas, atendimento, financeiro, operações, marketing e administrativo: quando algo acontece, faça outra coisa. Você cria e executa fluxos no navegador e, na aba Ponte MOVA, o backend real no Cloudflare recebe eventos, roteia pelas regras, grava histórico e entrega ações quando o destino está configurado. Gestão e Connect ainda precisam plugar nos endereços da ponte; a simulação local continua separada.</p>
      <div className="actions">
        <button type="button" className="btn btn-light" onClick={props.onCreate}>Novo fluxo</button>
        <button type="button" className="btn btn-ghost-light" onClick={props.onOpenFlows}>Ver fluxos</button>
        <button type="button" className="btn btn-ghost-light" onClick={props.onOpenBridge}>Ponte Gestão ↔ Connect</button>
        <button type="button" className="btn btn-ghost-light" onClick={props.onOpenEditor}>Editor de fotos MOVESCOLAR</button>
      </div>
    </section>
    <p className="muted bridge-overview">
      Ponte MOVA: {bridgeRules.filter((r) => r.enabled).length} regra(s) ativa(s) de {bridgeRules.length} ·{' '}
      {bridgeEvents.length} evento(s) simulado(s) recebido(s) ·{' '}
      {bridgeEvents.filter((e) => e.status === 'executado').length} executado(s).{' '}
      <button type="button" className="link-btn" onClick={props.onOpenBridge}>Abrir a ponte</button>
    </p>
    {(stats.waitingApproval > 0 || stats.waiting > 0) && (
      <section className="panel" aria-labelledby="aguardando-voce">
        <h2 id="aguardando-voce">Aguardando você</h2>
        <p className="muted">
          {stats.waitingApproval > 0 && <>{stats.waitingApproval} fluxo(s) parado(s) esperando sua aprovação. </>}
          {stats.waiting > 0 && <>{stats.waiting} fluxo(s) em espera programada, retomando ao vencer.</>}
        </p>
        <button type="button" className="btn btn-dark" onClick={props.onOpenExecutions}>Abrir caixa de aprovações e esperas</button>
      </section>
    )}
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
              <span className="muted">{EXECUTION_STATUS_LABELS[e.status]} · {formatDate(e.startedAt)}</span></div>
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
  function addStep(type: 'set_values' | 'condition' | 'approval' | 'wait') {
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
            <button type="button" className="btn btn-small" onClick={() => addStep('approval')}>+ Aprovação</button>
            <button type="button" className="btn btn-small" onClick={() => addStep('wait')}>+ Esperar</button>
          </div></div>
        <p className="muted">O fluxo roda de cima para baixo. Numa condição, só o ramo “sim” ou o ramo “não” é executado. Na aprovação, o fluxo pausa até você aprovar ou recusar. Na espera, ele aguarda o prazo e retoma ao vencer (ao reabrir o app), sem agendamento em servidor nesta versão.</p>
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
                {step.type === 'approval' && (
                  <div className="form-grid">
                    <div className="field span-2"><label htmlFor={`aprovacao-titulo-${step.id}`}>O que será aprovado? (título)</label>
                      <input id={`aprovacao-titulo-${step.id}`} value={step.approvalTitle ?? ''}
                        placeholder="Enviar follow-up desta proposta?"
                        onChange={(e) => patchStep(step.id, { approvalTitle: e.target.value })} /></div>
                    <div className="field span-2"><label htmlFor={`aprovacao-msg-${step.id}`}>Mensagem para quem aprova</label>
                      <textarea id={`aprovacao-msg-${step.id}`} rows={2} value={step.approvalMessage ?? ''}
                        placeholder="Confira os dados e aprove para continuar, ou recuse para seguir o ramo de recusa."
                        onChange={(e) => patchStep(step.id, { approvalMessage: e.target.value })} />
                      <span className="hint">Ao executar, o fluxo pausa em “aguardando aprovação” mostrando as variáveis do momento, com botões Aprovar e Recusar.</span></div>
                    <div className="field"><label htmlFor={`aprovada-${step.id}`}>Se aprovar, definir</label>
                      <textarea id={`aprovada-${step.id}`} rows={3} value={step.trueValuesText}
                        onChange={(e) => patchStep(step.id, { trueValuesText: e.target.value })} /></div>
                    <div className="field"><label htmlFor={`recusada-${step.id}`}>Se recusar, definir</label>
                      <textarea id={`recusada-${step.id}`} rows={3} value={step.falseValuesText}
                        onChange={(e) => patchStep(step.id, { falseValuesText: e.target.value })} /></div>
                  </div>
                )}
                {step.type === 'wait' && (
                  <div className="form-grid">
                    <div className="field"><label htmlFor={`espera-modo-${step.id}`}>Tipo de espera</label>
                      <select id={`espera-modo-${step.id}`} value={step.waitMode ?? 'duration'}
                        onChange={(e) => patchStep(step.id, { waitMode: e.target.value as WaitMode })}>
                        <option value="duration">Aguardar uma duração</option>
                        <option value="business_days">Aguardar dias úteis</option>
                        <option value="until_time">Aguardar até um horário</option>
                      </select></div>
                    {(step.waitMode ?? 'duration') !== 'until_time' && (
                      <div className="field"><label htmlFor={`espera-qtd-${step.id}`}>Quantidade</label>
                        <input id={`espera-qtd-${step.id}`} type="number" min="1" step="1"
                          value={step.waitAmount ?? 1}
                          onChange={(e) => patchStep(step.id, { waitAmount: Number(e.target.value) })} /></div>
                    )}
                    {(step.waitMode ?? 'duration') === 'duration' && (
                      <div className="field"><label htmlFor={`espera-unidade-${step.id}`}>Unidade</label>
                        <select id={`espera-unidade-${step.id}`} value={step.waitUnit ?? 'days'}
                          onChange={(e) => patchStep(step.id, { waitUnit: e.target.value as WaitUnit })}>
                          <option value="minutes">minutos</option>
                          <option value="hours">horas</option>
                          <option value="days">dias</option>
                        </select></div>
                    )}
                    {(step.waitMode ?? 'duration') === 'until_time' && (
                      <div className="field"><label htmlFor={`espera-horario-${step.id}`}>Esperar até às</label>
                        <input id={`espera-horario-${step.id}`} type="time" value={step.waitUntilTime ?? '09:00'}
                          onChange={(e) => patchStep(step.id, { waitUntilTime: e.target.value })} /></div>
                    )}
                    <p className="muted small span-2">A espera fica salva neste navegador e retoma quando vencer, ao reabrir o app. Não há agendamento em servidor nesta versão; na demonstração local dá para avançar agora, com registro.</p>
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
  onApprove: (e: StoredExecution) => void; onReject: (e: StoredExecution) => void
  onAdvanceWait: (e: StoredExecution) => void; onRerun: (e: StoredExecution) => void
}) {
  const { executions, selected } = props
  const approvals = executions.filter((e) => e.status === 'waiting_approval' && e.pending?.kind === 'approval')
  const waits = executions.filter((e) => e.status === 'waiting' && e.pending?.kind === 'wait')
  return (<>
    {(approvals.length > 0 || waits.length > 0) && (
      <section className="panel" aria-labelledby="caixa-aprovacoes">
        <h2 id="caixa-aprovacoes">Caixa de aprovações e esperas</h2>
        {approvals.map((e) => e.pending?.kind === 'approval' && (
          <article className="row-card" key={e.id}>
            <div>
              <strong>{e.pending.title}</strong>
              <span className="muted">{e.workflowName} · aguardando desde {formatDate(e.pending.requestedAt)}</span>
              {e.pending.message && <span className="muted">{e.pending.message}</span>}
              <ValuesTable values={e.pending.variables} />
            </div>
            <div className="actions wrap">
              <button type="button" className="btn btn-dark" onClick={() => props.onApprove(e)}>Aprovar e continuar</button>
              <button type="button" className="btn btn-danger" onClick={() => props.onReject(e)}>Recusar</button>
              <button type="button" className="btn" onClick={() => props.onSelect(e)}>Detalhes</button>
            </div>
          </article>
        ))}
        {waits.map((e) => e.pending?.kind === 'wait' && (
          <article className="row-card" key={e.id}>
            <div>
              <strong>{e.workflowName} — aguardando</strong>
              <span className="muted">Retoma em {formatDate(e.pending.resumeAt)} ({e.pending.description}). Sem agendamento em servidor: retoma ao vencer, ao reabrir o app.</span>
            </div>
            <div className="actions wrap">
              <button type="button" className="btn" onClick={() => props.onAdvanceWait(e)}>Avançar agora (demonstração local)</button>
              <button type="button" className="btn" onClick={() => props.onSelect(e)}>Detalhes</button>
            </div>
          </article>
        ))}
      </section>
    )}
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
                <span className="muted">{EXECUTION_STATUS_LABELS[e.status]} · {formatDate(e.startedAt)} · {e.steps.length} etapa(s)</span>
              </button>
            </li>
          ))}
        </ul>
        <section className="panel" aria-labelledby="detalhe-execucao">
          {selected ? (<>
            <h2 id="detalhe-execucao">{selected.workflowName}</h2>
            <p className="muted">{EXECUTION_STATUS_LABELS[selected.status]} · início {formatDate(selected.startedAt)}</p>
            {selected.error && <p className="warning" role="alert">{selected.error}</p>}
            {(selected.status === 'failed' || selected.status === 'rejected') && (
              <div className="actions wrap">
                <button type="button" className="btn btn-dark" onClick={() => props.onRerun(selected)}>
                  Executar de novo com a mesma entrada
                </button>
              </div>
            )}
            {selected.pending?.kind === 'approval' && (
              <div className="panel-error inline">
                <p><strong>{selected.pending.title}</strong></p>
                {selected.pending.message && <p className="muted">{selected.pending.message}</p>}
                <p className="muted small">Aguardando desde {formatDate(selected.pending.requestedAt)}. A decisão é registrada localmente como usuário deste navegador.</p>
                <div className="actions wrap">
                  <button type="button" className="btn btn-dark" onClick={() => props.onApprove(selected)}>Aprovar e continuar</button>
                  <button type="button" className="btn btn-danger" onClick={() => props.onReject(selected)}>Recusar</button>
                </div>
              </div>
            )}
            {selected.pending?.kind === 'wait' && (
              <div className="panel-error inline">
                <p><strong>Aguardando até {formatDate(selected.pending.resumeAt)}</strong> ({selected.pending.description})</p>
                <p className="muted small">A espera sobrevive a recarregar a página e retoma ao vencer, ao reabrir o app. Não há agendamento em servidor nesta versão.</p>
                <div className="actions wrap">
                  <button type="button" className="btn" onClick={() => props.onAdvanceWait(selected)}>Avançar agora (demonstração local)</button>
                </div>
              </div>
            )}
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
    { name: 'MOVA Gestão', status: 'Backend da ponte no ar; Gestão pronto para plugar', detail: 'O backend da ponte recebe webhooks assinados do Gestão, roteia e gera ações para o Connect, e entrega ações de volta quando a URL de destino do Gestão estiver configurada. O Gestão real ainda precisa emitir os eventos e expor POST /bridge/actions — kit pronto em docs/MOVA_BRIDGE_KIT_GESTAO.md. Produção MOVESCOLAR/JCS não foi tocada.' },
    { name: 'MOVA Connect', status: 'Backend da ponte no ar; Connect pronto para plugar', detail: 'O backend da ponte recebe webhooks assinados do Connect, bloqueia comunicação sem consentimento, roteia para o Gestão e entrega ações ao Connect quando a URL de destino estiver configurada. O Connect real ainda precisa emitir eventos e expor POST /bridge/actions com consentimento/descadastramento — kit pronto em docs/MOVA_BRIDGE_KIT_CONNECT.md. Nenhuma mensagem real é enviada sem esse plugue.' },
    { name: 'MOVA ID (login compartilhado)', status: 'Proposto', detail: 'Identidade única proposta para o ecossistema, com permissões por produto e isolamento de dados entre apps e empresas. Ainda não existe no Flow: hoje não há login.' },
    { name: 'Banco de dados', status: 'Não conectado', detail: 'Hoje fluxos e execuções ficam no localStorage deste navegador. Banco (Neon, Supabase ou outro) exige decidir projeto, custo, isolamento por empresa e aplicar SQL com RLS/autorização revisadas.' },
    { name: 'Login e usuários (auth)', status: 'Não conectado', detail: 'Ainda não há contas nem permissões. Qualquer pessoa com acesso a este navegador vê os dados locais.' },
    { name: 'Hospedagem (Cloudflare ou outra)', status: 'Não publicado', detail: 'O código está no GitHub e roda localmente com npm run dev. Publicar exige escolher hospedagem e domínio.' },
  ]
  return (<>
    <section className="welcome">
      <p className="eyebrow">INTEGRAÇÕES</p>
      <h2>Nada conectado ainda — e isso é proposital.</h2>
      <p>Os fluxos funcionam no navegador e a Ponte MOVA tem backend real no Cloudflare. Abaixo está, sem maquiagem, o que já está no ar e o que cada sistema ainda precisa plugar.</p>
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
