import { useEffect, useMemo, useState } from 'react'
import type { ConditionOperator } from '../features/workflows/executeWorkflow.ts'
import { OPERATOR_LABELS, parseKeyValues } from '../features/workflows/editorModel.ts'
import {
  CONNECTION_STATUS_LABELS,
  GO_LIVE_CHECKLIST,
  OUTBOUND_STATUS_LABELS,
  deriveConnectionHealth,
  makeBridgeEnvelope,
  outboundFromEventRecord,
  processOutboundQueue,
  receiveBridgeEnvelope,
  retryOutboundAction,
  simulatedAdapter,
  testConnectionSimulated,
  type BridgeConnectionConfig,
  type BridgeOutboundAction,
  type ConnectionHealth,
} from '../features/bridge/bridgeTransport.ts'
import {
  BRIDGE_ACTIONS,
  BRIDGE_EVENTS,
  BRIDGE_STATUS_LABELS,
  BRIDGE_SYSTEM_LABELS,
  blankBridgeRule,
  bridgeAction,
  bridgeEvent,
  bridgeRuleIssues,
  type BridgeActionId,
  type BridgeEventRecord,
  type BridgeEventType,
  type BridgeRule,
  type BridgeSystem,
} from '../features/bridge/bridgeModel.ts'
import {
  claimBridge,
  fetchBridgeHealth,
  fetchRemoteBridgeData,
  generateBridgeKey,
  loadBridgeBackendSettings,
  purgeRemoteTestData,
  retryRemoteOutbox,
  saveBridgeBackendSettings,
  saveRemoteConfig,
  sendRemoteTestEvent,
  syncRemoteRules,
  type BridgeBackendSettings,
  type BridgeHealth,
  type RemoteBridgeConfig,
  type RemoteBridgeEvent,
  type RemoteOutboxAction,
} from '../features/bridge/bridgeBackend.ts'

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

const DIRECTIONS: { from: BridgeSystem; to: BridgeSystem; text: string }[] = [
  {
    from: 'gestao',
    to: 'connect',
    text: 'Orçamento aprovado, pagamento, agendamento ou prazo no Gestão viram comunicação e follow-up no Connect.',
  },
  {
    from: 'connect',
    to: 'gestao',
    text: 'Lead, resposta, aniversário ou falha de e-mail no Connect viram tarefa, orçamento rascunho ou agenda no Gestão.',
  },
]

export function BridgePanel(props: {
  rules: BridgeRule[]
  events: BridgeEventRecord[]
  queue: BridgeOutboundAction[]
  config: BridgeConnectionConfig
  onRulesChange: (rules: BridgeRule[]) => void
  onEventsChange: (events: BridgeEventRecord[]) => void
  onQueueChange: (queue: BridgeOutboundAction[]) => void
  onConfigChange: (config: BridgeConnectionConfig) => void
  onNotice: (notice: string) => void
}) {
  const { rules, events, queue, config } = props
  const [health, setHealth] = useState<Partial<Record<BridgeSystem, ConnectionHealth>>>({})
  const [lastEnvelopeId, setLastEnvelopeId] = useState<string | null>(null)
  const [eventType, setEventType] = useState<BridgeEventType>('orcamento.aprovado')
  const [payloadText, setPayloadText] = useState(
    () => bridgeEvent('orcamento.aprovado')?.samplePayloadText ?? '',
  )
  const [busy, setBusy] = useState(false)
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)

  const selectedEvent = events.find((e) => e.id === selectedEventId) ?? events[0] ?? null
  const editingRule = rules.find((r) => r.id === editingRuleId) ?? null
  const payloadParsed = useMemo(() => parseKeyValues(payloadText), [payloadText])
  const counts = useMemo(() => ({
    rules: rules.length,
    activeRules: rules.filter((r) => r.enabled).length,
    events: events.length,
    executed: events.filter((e) => e.status === 'executado').length,
    ignored: events.filter((e) => e.status === 'ignorado').length,
    rejected: events.filter((e) => e.status === 'rejeitado').length,
    queued: queue.filter((a) => a.status === 'pendente' || a.status === 'aguardando_retry').length,
  }), [rules, events, queue])

  function chooseEvent(next: BridgeEventType) {
    setEventType(next)
    setPayloadText(bridgeEvent(next)?.samplePayloadText ?? '')
  }

  async function receiveEnvelope(envelope: unknown, noticePrefix = '') {
    setBusy(true)
    try {
      const seenIds = events.map((e) => e.externalId).filter((id): id is string => Boolean(id))
      const record = await receiveBridgeEnvelope(envelope, rules, seenIds)
      props.onEventsChange([record, ...events])
      setSelectedEventId(record.id)
      if (record.externalId) setLastEnvelopeId(record.externalId)
      const outbound = outboundFromEventRecord(record, rules.find((r) => r.id === record.ruleId))
      if (outbound) props.onQueueChange([outbound, ...queue])
      props.onNotice(
        noticePrefix +
          (record.status === 'executado'
            ? `Evento ${record.eventType} roteado e executado (simulado) pela regra "${record.ruleName}". Ação entrou na fila de saída simulada. Nada saiu do navegador.`
            : record.status === 'rejeitado'
              ? `Envelope rejeitado: ${record.error}`
              : record.status === 'ignorado'
                ? `Evento ${record.eventType} recebido e ignorado: ${record.reason}`
                : `Evento ${record.eventType} deu erro: ${record.error}`),
      )
      return record
    } finally {
      setBusy(false)
    }
  }

  async function simulate() {
    if (payloadParsed.errors.length > 0) return
    await receiveEnvelope(
      makeBridgeEnvelope(eventType, payloadParsed.values, { workspaceId: config.workspaceId }),
    )
  }

  async function simulateDuplicate() {
    if (!lastEnvelopeId || payloadParsed.errors.length > 0) return
    await receiveEnvelope(
      makeBridgeEnvelope(eventType, payloadParsed.values, {
        id: lastEnvelopeId,
        workspaceId: config.workspaceId,
      }),
      'Reenvio do mesmo evento: ',
    )
  }

  async function simulateInvalid() {
    await receiveEnvelope({ version: 99, type: eventType, source: 'gestao', data: payloadParsed.values })
  }

  async function processQueue() {
    const updated = await processOutboundQueue(queue, {
      gestao: simulatedAdapter('gestao'),
      connect: simulatedAdapter('connect'),
      generic: simulatedAdapter('generic'),
    })
    props.onQueueChange(updated)
    const confirmed = updated.filter((a) => a.status === 'confirmada').length
    props.onNotice(
      `Fila de saída processada em modo simulado: ${confirmed} ação(ões) confirmada(s) localmente. Nenhuma chamada real foi feita.`,
    )
  }

  function updateRule(id: string, patch: Partial<BridgeRule>) {
    props.onRulesChange(
      rules.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)),
    )
  }

  function createRule() {
    const rule = blankBridgeRule()
    props.onRulesChange([rule, ...rules])
    setEditingRuleId(rule.id)
  }

  function deleteRule(rule: BridgeRule) {
    if (!window.confirm(`Excluir a regra "${rule.name}"? Os eventos já recebidos continuam na caixa da ponte.`)) return
    props.onRulesChange(rules.filter((r) => r.id !== rule.id))
    if (editingRuleId === rule.id) setEditingRuleId(null)
    props.onNotice(`Regra "${rule.name}" excluída.`)
  }

  return (
    <>
      <section className="welcome" aria-labelledby="ponte-titulo">
        <p className="eyebrow">PONTE MOVA · BACKEND NO AR, GESTÃO E CONNECT PRONTOS PARA PLUGAR</p>
        <h2 id="ponte-titulo">Gestão registra. Flow decide. Connect comunica.</h2>
        <p>
          A ponte liga o <strong>MOVA Gestão</strong> e o <strong>MOVA Connect</strong> sem duplicar o que
          cada um já faz por dentro — e o mesmo desenho serve para qualquer negócio, com CRM, formulário,
          pagamento ou webhook genérico no lugar. Aqui você simula o evento, a regra roteia e a ação é
          executada localmente pelo motor do Flow. <strong>O backend da ponte já está no ar</strong>
          (Cloudflare Worker + D1): recebe webhook assinado, valida, deduplica, roteia, grava e
          entrega a ação quando o destino está configurado. Gestão e Connect ainda precisam plugar
          nos endereços abaixo — até lá, a simulação local continua separada e nada é fingido.
        </p>
        <div className="bridge-diagram" aria-label="Diagrama da ponte nos dois sentidos">
          {DIRECTIONS.map((d) => (
            <div className="bridge-lane" key={`${d.from}-${d.to}`}>
              <span className="bridge-node">{BRIDGE_SYSTEM_LABELS[d.from]}</span>
              <span className="bridge-arrow" aria-hidden="true">→</span>
              <span className="bridge-node bridge-node-flow">
                <img className="bridge-logo" src={`${import.meta.env.BASE_URL}mova-flow-icon.svg`} alt="" width="512" height="512" aria-hidden="true" />
                MOVA Flow
              </span>
              <span className="bridge-arrow" aria-hidden="true">→</span>
              <span className="bridge-node">{BRIDGE_SYSTEM_LABELS[d.to]}</span>
              <p>{d.text}</p>
            </div>
          ))}
        </div>
        <ul className="bridge-status-list">
          <li><span className="badge badge-paused">Gestão: {CONNECTION_STATUS_LABELS[deriveConnectionHealth(config, 'gestao', health.gestao).status]}</span> Falta API/webhook de eventos em dev, MOVA ID e permissões.</li>
          <li><span className="badge badge-paused">Connect: {CONNECTION_STATUS_LABELS[deriveConnectionHealth(config, 'connect', health.connect).status]}</span> Falta validar envio/automação, API, consentimento e descadastramento (LGPD).</li>
          <li><span className="badge badge-active">Flow: backend no ar</span> Webhook, idempotência, assinatura HMAC, fila com retry e histórico no servidor. Ative abaixo com a sua chave.</li>
        </ul>
      </section>

      <RemoteBridgeSection rules={rules} workspaceId={config.workspaceId} onNotice={props.onNotice} />

      <div className="stat-grid" aria-label="Resumo da ponte local">
        <article className="stat-card"><span className="stat-value">{counts.rules}</span><h3>Regras da ponte</h3><p>{counts.activeRules} ativa(s)</p></article>
        <article className="stat-card"><span className="stat-value">{counts.events}</span><h3>Eventos recebidos</h3><p>simulados, neste navegador</p></article>
        <article className="stat-card"><span className="stat-value">{counts.executed}</span><h3>Executados</h3><p>ação simulada concluída</p></article>
        <article className="stat-card"><span className="stat-value">{counts.ignored + counts.rejected}</span><h3>Ignorados/rejeitados</h3><p>duplicado, sem regra ou envelope inválido</p></article>
        <article className="stat-card"><span className="stat-value">{counts.queued}</span><h3>Na fila de saída</h3><p>ações aguardando envio simulado</p></article>
      </div>

      <section className="panel" aria-labelledby="simular-evento">
        <h2 id="simular-evento">Simular recebimento de evento</h2>
        <p className="muted">
          Escolha um evento como se ele tivesse chegado do Gestão, do Connect ou de um sistema genérico,
          ajuste os dados e receba. A regra ativa correspondente roteia e executa a ação simulada.
        </p>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="ponte-evento">Evento de origem</label>
            <select id="ponte-evento" value={eventType} onChange={(e) => chooseEvent(e.target.value as BridgeEventType)}>
              {(['gestao', 'connect', 'generic'] as BridgeSystem[]).map((system) => (
                <optgroup key={system} label={BRIDGE_SYSTEM_LABELS[system]}>
                  {BRIDGE_EVENTS.filter((e) => e.source === system).map((e) => (
                    <option key={e.type} value={e.type}>{e.label} ({e.type})</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <span className="hint">{bridgeEvent(eventType)?.description}</span>
          </div>
          <div className="field">
            <label htmlFor="ponte-payload">Dados do evento (chave = valor)</label>
            <textarea id="ponte-payload" rows={5} value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)} />
            <span className="hint">Dados de exemplo, sem informação real. Troque os valores para testar a condição das regras.</span>
          </div>
        </div>
        {payloadParsed.errors.length > 0 && (
          <div className="panel-error inline" role="alert">
            <ul>{payloadParsed.errors.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
        <div className="actions">
          <button type="button" className="btn btn-dark" disabled={busy || payloadParsed.errors.length > 0}
            onClick={() => void simulate()}>
            {busy ? 'Recebendo…' : 'Receber e rotear evento'}
          </button>
          <button type="button" className="btn" disabled={busy || !lastEnvelopeId || payloadParsed.errors.length > 0}
            onClick={() => void simulateDuplicate()}>
            Reenviar mesmo evento (testar duplicado)
          </button>
          <button type="button" className="btn" disabled={busy}
            onClick={() => void simulateInvalid()}>
            Simular envelope inválido
          </button>
        </div>
        <p className="muted small">
          Cada recebimento passa pela validação do envelope e pela idempotência: reenviar o mesmo id
          não executa duas vezes, e envelope malformado é rejeitado com motivo, visível na caixa abaixo.
        </p>
      </section>

      <section aria-labelledby="caixa-eventos">
        <div className="toolbar">
          <h2 id="caixa-eventos" className="bridge-heading">Caixa de eventos da ponte</h2>
          {events.length > 0 && (
            <button type="button" className="btn btn-danger"
              onClick={() => {
                if (window.confirm('Limpar a caixa de eventos da ponte deste navegador?')) {
                  props.onEventsChange([]); setSelectedEventId(null)
                  props.onNotice('Caixa de eventos da ponte limpa.')
                }
              }}>Limpar eventos</button>
          )}
        </div>
        {events.length === 0 ? (
          <div className="empty">
            <h2>Nenhum evento recebido ainda</h2>
            <p>Simule um evento acima — por exemplo, um orçamento aprovado no Gestão — e veja a ponte rotear para o Connect.</p>
          </div>
        ) : (
          <div className="two-col executions-layout">
            <ul className="plain-list" aria-label="Eventos recebidos pela ponte">
              {events.map((e) => (
                <li key={e.id}>
                  <button type="button" className={`execution-item ${selectedEvent?.id === e.id ? 'active' : ''}`}
                    aria-pressed={selectedEvent?.id === e.id} onClick={() => setSelectedEventId(e.id)}>
                    <strong>{bridgeEvent(e.eventType)?.label ?? e.eventType}</strong>
                    <span className="muted">
                      {BRIDGE_SYSTEM_LABELS[e.source]} → {e.destination ? BRIDGE_SYSTEM_LABELS[e.destination] : 'sem destino'} ·{' '}
                      {BRIDGE_STATUS_LABELS[e.status]} · {formatDate(e.receivedAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <section className="panel" aria-labelledby="detalhe-evento">
              {selectedEvent ? (
                <>
                  <h2 id="detalhe-evento">{bridgeEvent(selectedEvent.eventType)?.label ?? selectedEvent.eventType}</h2>
                  <p className="muted">
                    <code>{selectedEvent.eventType}</code> · origem {BRIDGE_SYSTEM_LABELS[selectedEvent.source]} ·{' '}
                    {formatDate(selectedEvent.receivedAt)}
                    {selectedEvent.externalId && <> · id do evento <code>{selectedEvent.externalId}</code></>}
                    {selectedEvent.workspaceId && <> · workspace <code>{selectedEvent.workspaceId}</code></>}
                  </p>
                  <p>
                    <span className={`badge ${selectedEvent.status === 'executado' ? 'badge-active' : selectedEvent.status === 'erro' ? 'badge-draft' : 'badge-paused'}`}>
                      {BRIDGE_STATUS_LABELS[selectedEvent.status]}
                    </span>{' '}
                    <span className="muted small">{selectedEvent.statusTrail.join(' → ')}</span>
                  </p>
                  {selectedEvent.ruleName && <p className="muted">Regra: <strong>{selectedEvent.ruleName}</strong></p>}
                  {selectedEvent.actionLabel && (
                    <p className="muted">Ação: <strong>{selectedEvent.actionLabel}</strong>
                      {selectedEvent.destination ? ` · destino ${BRIDGE_SYSTEM_LABELS[selectedEvent.destination]}` : ''}</p>
                  )}
                  {selectedEvent.reason && <p className="muted">{selectedEvent.reason}</p>}
                  {selectedEvent.error && <p className="warning" role="alert">Erro: {selectedEvent.error}</p>}
                  <h3>Dados recebidos</h3>
                  <ValuesTable values={selectedEvent.payload} />
                  {selectedEvent.result && (
                    <>
                      <h3>Resultado da ação simulada</h3>
                      <ValuesTable values={selectedEvent.result} />
                    </>
                  )}
                </>
              ) : <p className="muted">Escolha um evento ao lado para ver os detalhes.</p>}
            </section>
          </div>
        )}
      </section>


      <section className="panel" aria-labelledby="preparacao-ponte">
        <h2 id="preparacao-ponte">Preparação para ligar de verdade</h2>
        <p className="muted">
          Configuração <strong>não secreta</strong>, salva só neste navegador. Segredos de integração vão em
          variáveis de ambiente/cofre do servidor — <strong>nunca nesta tela, nunca no chat, nunca no
          repositório</strong>. Sem backend e sem o outro produto expondo a API, nada sai da máquina:
          o teste abaixo é simulado/local e diz isso no resultado.
        </p>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="ponte-url-gestao">URL base do MOVA Gestão (dev, quando existir)</label>
            <input id="ponte-url-gestao" inputMode="url" placeholder="https://gestao-dev.exemplo.com"
              value={config.gestaoBaseUrl}
              onChange={(e) => props.onConfigChange({ ...config, gestaoBaseUrl: e.target.value })} />
            <span className="hint">{deriveConnectionHealth(config, 'gestao', health.gestao).detail}</span>
          </div>
          <div className="field">
            <label htmlFor="ponte-url-connect">URL base do MOVA Connect (dev, quando existir)</label>
            <input id="ponte-url-connect" inputMode="url" placeholder="https://connect-dev.exemplo.com"
              value={config.connectBaseUrl}
              onChange={(e) => props.onConfigChange({ ...config, connectBaseUrl: e.target.value })} />
            <span className="hint">{deriveConnectionHealth(config, 'connect', health.connect).detail}</span>
          </div>
          <div className="field">
            <label htmlFor="ponte-ambiente">Ambiente</label>
            <select id="ponte-ambiente" value={config.environment}
              onChange={(e) => props.onConfigChange({ ...config, environment: e.target.value as BridgeConnectionConfig['environment'] })}>
              <option value="dev">Desenvolvimento (começar por aqui)</option>
              <option value="producao">Produção (só depois de validar em dev)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="ponte-workspace">Workspace/empresa</label>
            <input id="ponte-workspace" value={config.workspaceId}
              onChange={(e) => props.onConfigChange({ ...config, workspaceId: e.target.value })} />
            <span className="hint">Vai no envelope de cada evento para isolar os dados por empresa.</span>
          </div>
        </div>
        <div className="actions wrap">
          {(['gestao', 'connect'] as BridgeSystem[]).map((system) => {
            const h = deriveConnectionHealth(config, system, health[system])
            return (
              <span key={system} className="actions wrap">
                <span className={`badge ${h.status === 'conectado' ? 'badge-active' : h.status === 'erro' ? 'badge-draft' : 'badge-paused'}`}>
                  {BRIDGE_SYSTEM_LABELS[system]}: {CONNECTION_STATUS_LABELS[h.status]}{h.simulated && h.status === 'conectado' ? ' (simulado)' : ''}
                </span>
                <button type="button" className="btn btn-small"
                  onClick={() => {
                    const result = testConnectionSimulated(config, system)
                    setHealth((prev) => ({ ...prev, [system]: result }))
                    props.onNotice(`${BRIDGE_SYSTEM_LABELS[system]}: ${result.detail}`)
                  }}>
                  Testar em modo simulado
                </button>
              </span>
            )
          })}
        </div>
        <h3>O que falta para ligar cada lado</h3>
        <ul className="checklist">
          {GO_LIVE_CHECKLIST.map((item) => (
            <li key={item.label}>
              <span aria-hidden="true">{item.done ? '✅' : '⬜'}</span>{' '}
              <strong>{item.label}</strong> <span className="muted">— {item.detail}</span>
            </li>
          ))}
        </ul>
        <p className="muted small">
          Passo a passo completo, variáveis de ambiente (só nomes) e testes de aceitação em
          <code> docs/MOVA_BRIDGE_GO_LIVE.md</code> no repositório.
        </p>
      </section>

      <section className="panel" aria-labelledby="fila-saida">
        <div className="section-heading no-margin">
          <h2 id="fila-saida">Fila de ações de saída</h2>
          <button type="button" className="btn btn-small" disabled={queue.length === 0}
            onClick={() => void processQueue()}>
            Processar fila (simulado)
          </button>
        </div>
        <p className="muted">
          Quando um evento executa, a ação para o outro lado entra nesta fila local persistida, com
          tentativas, backoff e limite. Nesta versão o envio é simulado e nada sai da máquina; o
          adaptador HTTP real existe atrás da mesma interface para o backend futuro.
        </p>
        {queue.length === 0 ? (
          <p className="muted">Nenhuma ação na fila ainda. Simule um evento acima e a ação roteada aparece aqui.</p>
        ) : (
          <ul className="plain-list">
            {queue.map((action) => (
              <li key={action.id} className="row-card">
                <div>
                  <strong>{bridgeAction(action.actionId)?.label ?? action.actionId}</strong>
                  <span className="muted">
                    destino {BRIDGE_SYSTEM_LABELS[action.destination]} · {OUTBOUND_STATUS_LABELS[action.status]} ·{' '}
                    tentativa {action.attempts}/{action.maxAttempts}
                    {action.nextAttemptAt && action.status === 'aguardando_retry'
                      ? ` · próxima em ${formatDate(action.nextAttemptAt)}` : ''}
                    {action.simulated ? ' · simulado' : ''}
                  </span>
                  {action.lastError && <span className="warning">Último erro: {action.lastError}</span>}
                </div>
                {(action.status === 'falhou' || action.status === 'aguardando_retry') && (
                  <button type="button" className="btn btn-small"
                    onClick={() => {
                      props.onQueueChange(retryOutboundAction(queue, action.id))
                      props.onNotice('Ação recolocada na fila para nova tentativa simulada.')
                    }}>
                    Tentar de novo
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="regras-ponte">
        <div className="toolbar">
          <div>
            <h2 id="regras-ponte" className="bridge-heading">Regras de roteamento</h2>
            <p className="muted">Evento de origem → condição simples → ação de destino. Exemplos editáveis e excluíveis.</p>
          </div>
          <button type="button" className="btn btn-dark" onClick={createRule}>Nova regra</button>
        </div>
        {rules.length === 0 ? (
          <div className="empty"><h2>Nenhuma regra da ponte</h2>
            <p>Crie uma regra para decidir o que acontece quando um evento chega.</p>
            <button type="button" className="btn btn-dark" onClick={createRule}>Criar regra</button></div>
        ) : (
          <div className="flow-grid">
            {rules.map((rule) => {
              const issues = bridgeRuleIssues(rule)
              const event = bridgeEvent(rule.eventType)
              const action = bridgeAction(rule.actionId)
              return (
                <article className="flow-card" key={rule.id}>
                  <div className="flow-card-head">
                    <h2>{rule.name}</h2>
                    <span className={`badge ${rule.enabled ? 'badge-active' : 'badge-paused'}`}>
                      {rule.enabled ? 'Ativa' : 'Pausada'}
                    </span>
                  </div>
                  <p className="bridge-route">
                    <strong>{event ? BRIDGE_SYSTEM_LABELS[event.source] : '?'}</strong> · {event?.label ?? rule.eventType}
                    <span aria-hidden="true"> → </span>
                    <strong>Flow</strong>
                    <span aria-hidden="true"> → </span>
                    <strong>{action ? BRIDGE_SYSTEM_LABELS[action.destination] : '?'}</strong> · {action?.label ?? rule.actionId}
                  </p>
                  {rule.conditionPath.trim() && (
                    <p className="muted small">
                      Condição: <code>{rule.conditionPath}</code> {OPERATOR_LABELS[rule.conditionOperator]}{' '}
                      {rule.conditionOperator === 'exists' ? '' : <code>{rule.conditionValueText}</code>}
                    </p>
                  )}
                  <p className="muted">{rule.description || 'Sem descrição.'}</p>
                  {issues.length > 0 && <p className="warning" role="alert">Precisa de ajuste: {issues[0]}</p>}
                  <div className="actions wrap">
                    <button type="button" className="btn btn-small"
                      onClick={() => { chooseEvent(rule.eventType); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
                      Simular este evento
                    </button>
                    <button type="button" className="btn btn-small"
                      onClick={() => setEditingRuleId(editingRuleId === rule.id ? null : rule.id)}>
                      {editingRuleId === rule.id ? 'Fechar edição' : 'Editar'}
                    </button>
                    <button type="button" className="btn btn-small"
                      onClick={() => updateRule(rule.id, { enabled: !rule.enabled })}>
                      {rule.enabled ? 'Pausar' : 'Ativar'}
                    </button>
                    <button type="button" className="btn btn-small btn-danger" onClick={() => deleteRule(rule)}>Excluir</button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
        {editingRule && (
          <BridgeRuleEditor
            key={editingRule.id}
            rule={editingRule}
            onChange={(patch) => updateRule(editingRule.id, patch)}
            onClose={() => setEditingRuleId(null)}
          />
        )}
      </section>
    </>
  )
}

function RemoteBridgeSection(props: {
  rules: BridgeRule[]
  workspaceId: string
  onNotice: (notice: string) => void
}) {
  const [settings, setSettings] = useState<BridgeBackendSettings>(() => loadBridgeBackendSettings())
  const [keyInput, setKeyInput] = useState('')
  const [health, setHealth] = useState<BridgeHealth | null>(null)
  const [events, setEvents] = useState<RemoteBridgeEvent[]>([])
  const [outbox, setOutbox] = useState<RemoteOutboxAction[]>([])
  const [remoteConfig, setRemoteConfig] = useState<RemoteBridgeConfig | null>(null)
  const [destinationUrls, setDestinationUrls] = useState<Record<string, string>>({})
  const [secrets, setSecrets] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const connected = Boolean(settings.key)

  async function refresh(nextSettings = settings) {
    setBusy(true); setError(null)
    try {
      const h = await fetchBridgeHealth(nextSettings)
      setHealth(h)
      if (nextSettings.key) {
        const data = await fetchRemoteBridgeData(nextSettings)
        setEvents(data.events); setOutbox(data.outbox); setRemoteConfig(data.config)
        setDestinationUrls(Object.fromEntries(Object.entries(data.config).map(([k, v]) => [k, v.destinationUrl])))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não consegui falar com o backend da ponte.')
    } finally { setBusy(false) }
  }

  useEffect(() => { void refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function persist(next: BridgeBackendSettings) {
    setSettings(next); saveBridgeBackendSettings(next)
  }

  async function activate() {
    const key = generateBridgeKey()
    setBusy(true); setError(null)
    try {
      await claimBridge(settings, key)
      const next = { ...settings, key }
      persist(next)
      props.onNotice('Ponte ativada: chave criada e guardada só neste navegador. Guarde uma cópia segura dela.')
      await refresh(next)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não consegui ativar a ponte.')
    } finally { setBusy(false) }
  }

  async function useExistingKey() {
    if (!keyInput.trim()) return
    const next = { ...settings, key: keyInput.trim() }
    persist(next); setKeyInput('')
    await refresh(next)
  }

  async function sendTest(source: 'gestao' | 'connect') {
    setBusy(true); setError(null)
    try {
      const envelope = source === 'gestao'
        ? makeBridgeEnvelope('orcamento.aprovado',
            { cliente: 'Cliente Teste', orcamento: 'ORC-TESTE', valor: 100, consentimento: true, test: true },
            { workspaceId: props.workspaceId || 'empresa_teste', simulated: true })
        : makeBridgeEnvelope('contato.novo_lead',
            { nome: 'Lead Teste', origem_consentimento: 'teste', interesse: 'orcamento', consentimento: true, test: true },
            { workspaceId: props.workspaceId || 'empresa_teste', simulated: true })
      const result = await sendRemoteTestEvent(settings, source, envelope)
      props.onNotice(result.message)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao enviar evento de teste.')
    } finally { setBusy(false) }
  }

  async function saveDestinations() {
    setBusy(true); setError(null)
    try {
      const payload: Record<string, Record<string, string>> = {}
      for (const system of ['gestao', 'connect', 'generic']) {
        payload[system] = { destinationUrl: destinationUrls[system] || '' }
        if (secrets[`webhook_${system}`]) payload[system].webhookSecret = secrets[`webhook_${system}`]
        if (secrets[`destination_${system}`]) payload[system].destinationSecret = secrets[`destination_${system}`]
      }
      await saveRemoteConfig(settings, payload)
      setSecrets({})
      props.onNotice('Destinos da ponte salvos no servidor. Segredos ficaram cifrados e não voltam para a tela.')
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao salvar destinos.')
    } finally { setBusy(false) }
  }

  return (
    <section className="panel" aria-labelledby="ponte-real">
      <div className="section-heading no-margin">
        <h2 id="ponte-real">Ponte real no servidor</h2>
        <span className={`badge ${health ? 'badge-active' : 'badge-paused'}`}>
          {health ? `Backend no ar · v${health.version}` : 'Verificando backend…'}
        </span>
      </div>
      <p className="muted">
        Backend em <code>{settings.url}</code>. Gestão e Connect emitem para{' '}
        <code>/webhooks/gestao</code> e <code>/webhooks/connect</code> com assinatura HMAC; a ação
        gerada é entregue em <code>{'{destino}'}/bridge/actions</code> quando a URL do destino está
        configurada. Sem destino, ela fica <strong>aguardando destino</strong> — nada é fingido como enviado.
      </p>
      {health?.counters && health.destinationsConfigured && (
        <p className="muted">
          Saúde real: {health.counters.events} evento(s) no servidor · {health.counters.outbox} ação(ões)
          na caixa de saída · {health.counters.waitingDestination} aguardando destino ·{' '}
          {health.counters.delivered} entregue(s) · destinos configurados:{' '}
          {Object.entries(health.destinationsConfigured).filter(([, v]) => v).map(([k]) => k).join(', ') || 'nenhum ainda'}.
        </p>
      )}
      {error && <p className="warning" role="alert">{error}</p>}

      {!connected ? (
        <div>
          <p className="muted">
            {health && !health.claimed
              ? 'A ponte ainda não foi ativada. Ative uma vez: a chave de acesso é criada aqui e fica guardada só neste navegador.'
              : 'A ponte já foi ativada. Cole a chave de acesso guardada para ver eventos e caixa de saída reais.'}
          </p>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ponte-backend-url">Endereço do backend da ponte</label>
              <input id="ponte-backend-url" inputMode="url" value={settings.url}
                onChange={(e) => persist({ ...settings, url: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="ponte-chave">Chave de acesso (se já tiver)</label>
              <input id="ponte-chave" type="password" autoComplete="off" value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)} placeholder="Cole a chave guardada" />
            </div>
          </div>
          <div className="actions wrap">
            {health && !health.claimed && (
              <button type="button" className="btn btn-dark" disabled={busy} onClick={() => void activate()}>
                Ativar a ponte neste navegador
              </button>
            )}
            <button type="button" className="btn" disabled={busy || !keyInput.trim()} onClick={() => void useExistingKey()}>
              Usar chave guardada
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void refresh()}>
              Verificar saúde
            </button>
          </div>
        </div>
      ) : (
        <div>
          <div className="actions wrap">
            <button type="button" className="btn btn-dark" disabled={busy} onClick={() => void sendTest('gestao')}>
              Testar Gestão → Connect no servidor
            </button>
            <button type="button" className="btn btn-dark" disabled={busy} onClick={() => void sendTest('connect')}>
              Testar Connect → Gestão no servidor
            </button>
            <button type="button" className="btn" disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await syncRemoteRules(settings, props.rules)
                  props.onNotice('Regras desta tela sincronizadas com o servidor da ponte.')
                  await refresh()
                } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao sincronizar regras.') }
                finally { setBusy(false) }
              }}>
              Sincronizar regras com o servidor
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void refresh()}>Atualizar</button>
            <button type="button" className="btn" disabled={busy}
              onClick={async () => {
                const r = await purgeRemoteTestData(settings)
                props.onNotice(`Dados de teste limpos no servidor: ${r.deletedEvents} evento(s), ${r.deletedOutbox} ação(ões).`)
                await refresh()
              }}>
              Limpar dados de teste
            </button>
            <button type="button" className="btn btn-danger" disabled={busy}
              onClick={() => { persist({ ...settings, key: '' }); setEvents([]); setOutbox([]) }}>
              Esquecer chave neste navegador
            </button>
          </div>

          <h3>Eventos reais no servidor</h3>
          {events.length === 0 ? <p className="muted">Nenhum evento no servidor ainda. Use um dos testes acima.</p> : (
            <ul className="plain-list">
              {events.slice(0, 20).map((e) => (
                <li key={e.id} className="row-card"><div>
                  <strong>{e.type}</strong>
                  <span className="muted">{e.source} → {e.destination || 'sem destino'} · {e.status}
                    {e.test ? ' · teste' : ''} · {formatDate(e.receivedAt)}</span>
                  {e.reason && <span className="muted">{e.reason}</span>}
                </div></li>
              ))}
            </ul>
          )}

          <h3>Caixa de saída real</h3>
          {outbox.length === 0 ? <p className="muted">Nenhuma ação gerada ainda.</p> : (
            <ul className="plain-list">
              {outbox.slice(0, 20).map((a) => (
                <li key={a.id} className="row-card"><div>
                  <strong>{a.actionId}</strong>
                  <span className="muted">destino {a.destination} · {a.status} · tentativa {a.attempts}/{a.maxAttempts}
                    {a.test ? ' · teste' : ''}</span>
                  {a.lastError && <span className="warning">{a.lastError}</span>}
                </div>
                {(a.status === 'falhou' || a.status === 'aguardando_retry' || a.status === 'aguardando_destino') && (
                  <button type="button" className="btn btn-small" disabled={busy}
                    onClick={async () => { await retryRemoteOutbox(settings, a.id); await refresh() }}>
                    Tentar entregar
                  </button>
                )}</li>
              ))}
            </ul>
          )}

          <h3>Destinos e segredos de integração</h3>
          <p className="muted">
            URL de destino é para onde a ponte entrega a ação. Segredo de webhook valida quem emite;
            segredo de destino assina a entrega. Segredos são cifrados no servidor e nunca voltam
            para esta tela — campo vazio mantém o que já está salvo.
          </p>
          <div className="form-grid">
            {(['gestao', 'connect', 'generic'] as const).map((system) => (
              <div className="field" key={system}>
                <label htmlFor={`destino-${system}`}>URL de destino — {BRIDGE_SYSTEM_LABELS[system]}</label>
                <input id={`destino-${system}`} inputMode="url" placeholder="https://sistema-dev.exemplo.com"
                  value={destinationUrls[system] || ''}
                  onChange={(e) => setDestinationUrls({ ...destinationUrls, [system]: e.target.value })} />
                <span className="hint">
                  Webhook: {remoteConfig?.[system]?.webhookSecretConfigured ? 'segredo salvo' : 'sem segredo'} ·
                  Destino: {remoteConfig?.[system]?.destinationSecretConfigured ? 'segredo salvo' : 'sem segredo'}
                </span>
                <input type="password" autoComplete="off" aria-label={`Novo segredo de webhook ${system}`}
                  placeholder="Novo segredo de webhook (opcional)"
                  value={secrets[`webhook_${system}`] || ''}
                  onChange={(e) => setSecrets({ ...secrets, [`webhook_${system}`]: e.target.value })} />
                <input type="password" autoComplete="off" aria-label={`Novo segredo de destino ${system}`}
                  placeholder="Novo segredo de destino (opcional)"
                  value={secrets[`destination_${system}`] || ''}
                  onChange={(e) => setSecrets({ ...secrets, [`destination_${system}`]: e.target.value })} />
              </div>
            ))}
          </div>
          <div className="actions">
            <button type="button" className="btn btn-dark" disabled={busy} onClick={() => void saveDestinations()}>
              Salvar destinos no servidor
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function BridgeRuleEditor(props: {
  rule: BridgeRule
  onChange: (patch: Partial<BridgeRule>) => void
  onClose: () => void
}) {
  const { rule } = props
  const issues = bridgeRuleIssues(rule)
  return (
    <section className="panel" aria-labelledby="editar-regra">
      <div className="section-heading no-margin">
        <h2 id="editar-regra">Editar regra da ponte</h2>
        <button type="button" className="btn btn-small" onClick={props.onClose}>Concluir</button>
      </div>
      <p className="muted small">As alterações são salvas automaticamente neste navegador.</p>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="regra-nome">Nome</label>
          <input id="regra-nome" value={rule.name} required
            onChange={(e) => props.onChange({ name: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="regra-situacao">Situação</label>
          <select id="regra-situacao" value={rule.enabled ? 'ativa' : 'pausada'}
            onChange={(e) => props.onChange({ enabled: e.target.value === 'ativa' })}>
            <option value="ativa">Ativa</option>
            <option value="pausada">Pausada</option>
          </select>
        </div>
        <div className="field span-2">
          <label htmlFor="regra-descricao">Descrição</label>
          <textarea id="regra-descricao" rows={2} value={rule.description}
            onChange={(e) => props.onChange({ description: e.target.value })}
            placeholder="O que esta regra faz, em linguagem simples?" />
        </div>
        <div className="field">
          <label htmlFor="regra-evento">Evento de origem</label>
          <select id="regra-evento" value={rule.eventType}
            onChange={(e) => props.onChange({ eventType: e.target.value as BridgeEventType })}>
            {(['gestao', 'connect', 'generic'] as BridgeSystem[]).map((system) => (
              <optgroup key={system} label={BRIDGE_SYSTEM_LABELS[system]}>
                {BRIDGE_EVENTS.filter((e) => e.source === system).map((e) => (
                  <option key={e.type} value={e.type}>{e.label} ({e.type})</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="regra-acao">Ação de destino (simulada)</label>
          <select id="regra-acao" value={rule.actionId}
            onChange={(e) => {
              const actionId = e.target.value as BridgeActionId
              props.onChange({
                actionId,
                actionValuesText: bridgeAction(actionId)?.sampleValuesText ?? rule.actionValuesText,
              })
            }}>
            {(['connect', 'gestao', 'generic'] as BridgeSystem[]).map((system) => (
              <optgroup key={system} label={BRIDGE_SYSTEM_LABELS[system]}>
                {BRIDGE_ACTIONS.filter((a) => a.destination === system).map((a) => (
                  <option key={a.id} value={a.id}>{a.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <span className="hint">{bridgeAction(rule.actionId)?.description}</span>
        </div>
        <div className="field">
          <label htmlFor="regra-condicao-campo">Condição: campo do evento (opcional)</label>
          <input id="regra-condicao-campo" value={rule.conditionPath} placeholder="dias_sem_resposta"
            onChange={(e) => props.onChange({ conditionPath: e.target.value })} />
          <span className="hint">Vazio = a regra sempre roteia esse evento.</span>
        </div>
        <div className="field">
          <label htmlFor="regra-condicao-operador">Comparação</label>
          <select id="regra-condicao-operador" value={rule.conditionOperator}
            onChange={(e) => props.onChange({ conditionOperator: e.target.value as ConditionOperator })}>
            {(Object.keys(OPERATOR_LABELS) as ConditionOperator[]).map((op) => (
              <option key={op} value={op}>{OPERATOR_LABELS[op]}</option>
            ))}
          </select>
        </div>
        {rule.conditionOperator !== 'exists' && (
          <div className="field">
            <label htmlFor="regra-condicao-valor">Valor de comparação</label>
            <input id="regra-condicao-valor" value={rule.conditionValueText} placeholder="3"
              onChange={(e) => props.onChange({ conditionValueText: e.target.value })} />
          </div>
        )}
        <div className="field">
          <label htmlFor="regra-acao-valores">Valores da ação (chave = valor)</label>
          <textarea id="regra-acao-valores" rows={4} value={rule.actionValuesText}
            onChange={(e) => props.onChange({ actionValuesText: e.target.value })} />
        </div>
      </div>
      {issues.length > 0 ? (
        <div className="panel-error inline" role="alert">
          <ul>{issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </div>
      ) : (
        <p className="notice notice-ok" role="status">Regra válida. Simule o evento acima para ver a ponte funcionar.</p>
      )}
    </section>
  )
}
