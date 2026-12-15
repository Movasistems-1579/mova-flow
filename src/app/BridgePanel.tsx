import { useMemo, useState } from 'react'
import type { ConditionOperator } from '../features/workflows/executeWorkflow.ts'
import { OPERATOR_LABELS, parseKeyValues } from '../features/workflows/editorModel.ts'
import {
  BRIDGE_ACTIONS,
  BRIDGE_EVENTS,
  BRIDGE_STATUS_LABELS,
  BRIDGE_SYSTEM_LABELS,
  blankBridgeRule,
  bridgeAction,
  bridgeEvent,
  bridgeRuleIssues,
  processBridgeEvent,
  type BridgeActionId,
  type BridgeEventRecord,
  type BridgeEventType,
  type BridgeRule,
  type BridgeSystem,
} from '../features/bridge/bridgeModel.ts'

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
  onRulesChange: (rules: BridgeRule[]) => void
  onEventsChange: (events: BridgeEventRecord[]) => void
  onNotice: (notice: string) => void
}) {
  const { rules, events } = props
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
  }), [rules, events])

  function chooseEvent(next: BridgeEventType) {
    setEventType(next)
    setPayloadText(bridgeEvent(next)?.samplePayloadText ?? '')
  }

  async function simulate() {
    if (payloadParsed.errors.length > 0) return
    setBusy(true)
    try {
      const record = await processBridgeEvent(eventType, payloadParsed.values, rules)
      props.onEventsChange([record, ...events])
      setSelectedEventId(record.id)
      props.onNotice(
        record.status === 'executado'
          ? `Evento ${record.eventType} roteado e executado (simulado) pela regra "${record.ruleName}". Nada saiu do navegador.`
          : record.status === 'ignorado'
            ? `Evento ${record.eventType} recebido e ignorado: ${record.reason}`
            : `Evento ${record.eventType} deu erro: ${record.error}`,
      )
    } finally {
      setBusy(false)
    }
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
        <p className="eyebrow">PONTE MOVA · SIMULADA NESTA VERSÃO</p>
        <h2 id="ponte-titulo">Gestão registra. Flow decide. Connect comunica.</h2>
        <p>
          A ponte liga o <strong>MOVA Gestão</strong> e o <strong>MOVA Connect</strong> sem duplicar o que
          cada um já faz por dentro — e o mesmo desenho serve para qualquer negócio, com CRM, formulário,
          pagamento ou webhook genérico no lugar. Aqui você simula o evento, a regra roteia e a ação é
          executada localmente pelo motor do Flow. <strong>Nada é enviado, criado ou chamado fora do
          navegador.</strong>
        </p>
        <div className="bridge-diagram" aria-label="Diagrama da ponte nos dois sentidos">
          {DIRECTIONS.map((d) => (
            <div className="bridge-lane" key={`${d.from}-${d.to}`}>
              <span className="bridge-node">{BRIDGE_SYSTEM_LABELS[d.from]}</span>
              <span className="bridge-arrow" aria-hidden="true">—▶</span>
              <span className="bridge-node bridge-node-flow">
                <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                  <path d="M14 8 L40 24 L14 40 Z" fill="currentColor" />
                </svg>
                MOVA Flow
              </span>
              <span className="bridge-arrow" aria-hidden="true">—▶</span>
              <span className="bridge-node">{BRIDGE_SYSTEM_LABELS[d.to]}</span>
              <p>{d.text}</p>
            </div>
          ))}
        </div>
        <ul className="bridge-status-list">
          <li><span className="badge badge-paused">Gestão: não conectado</span> Falta API/webhook de eventos, MOVA ID e permissões.</li>
          <li><span className="badge badge-paused">Connect: não conectado</span> Falta validar envio/automação, API, consentimento e descadastramento (LGPD).</li>
          <li><span className="badge badge-active">Flow: ponte simulada</span> Eventos, regras e ações já funcionam localmente, prontos para o transporte real.</li>
        </ul>
      </section>

      <div className="stat-grid" aria-label="Resumo da ponte">
        <article className="stat-card"><span className="stat-value">{counts.rules}</span><h3>Regras da ponte</h3><p>{counts.activeRules} ativa(s)</p></article>
        <article className="stat-card"><span className="stat-value">{counts.events}</span><h3>Eventos recebidos</h3><p>simulados, neste navegador</p></article>
        <article className="stat-card"><span className="stat-value">{counts.executed}</span><h3>Executados</h3><p>ação simulada concluída</p></article>
        <article className="stat-card"><span className="stat-value">{counts.ignored}</span><h3>Ignorados</h3><p>sem regra ou condição falsa</p></article>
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
        </div>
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
                    <span aria-hidden="true"> —▶ </span>
                    <strong>Flow</strong>
                    <span aria-hidden="true"> —▶ </span>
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
