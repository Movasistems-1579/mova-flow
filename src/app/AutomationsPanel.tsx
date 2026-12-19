import { useMemo, useState } from 'react'
import {
  AUTOMATIONS, automationStorageKey, historyStorageKey, parseAutomationState, parseHistory,
  simulateAutomation, type AutomationHistoryEntry, type AutomationId, type AutomationState,
} from '../features/flowImprovements/improvements.ts'

const SAMPLES: Record<AutomationId, Record<string, string>> = {
  'orcamento-aprovado': { cliente: 'Maria (fictícia)' },
  'parcela-vencendo': { cliente: 'Maria (fictícia)', valor: 'R$ 500,00', vencimento: '20/12/2026' },
  'orcamento-parado-5d': { cliente: 'João Pedro (fictício)' },
  'movel-entregue-avaliacao': { cliente: 'Ana (fictícia)' },
}

/** Tela de automações (dev): liga/desliga cada aviso e mostra histórico.
 *  Nada é enviado: toda simulação fica aguardando aprovação humana.
 *  Para funcionar de verdade, Gestão precisa emitir os eventos e o Connect
 *  receber na fila de aprovação — contrato em docs/FLOW_MELHORIAS_CONTRATO.md. */
export function AutomationsPanel(props: { workspaceId: string; workspaceName?: string }) {
  const stateKey = automationStorageKey(props.workspaceId)
  const historyKey = historyStorageKey(props.workspaceId)
  const [state, setState] = useState<AutomationState>(() => parseAutomationState(localStorage.getItem(stateKey)))
  const [history, setHistory] = useState<AutomationHistoryEntry[]>(() => parseHistory(localStorage.getItem(historyKey)))
  const [notice, setNotice] = useState<string | null>(null)
  const waiting = useMemo(() => history.filter((h) => h.status === 'aguardando_aprovacao').length, [history])

  function toggle(id: AutomationId) {
    const next = { ...state, [id]: !state[id] }
    setState(next)
    try { localStorage.setItem(stateKey, JSON.stringify(next)) } catch { /* segue em memória */ }
    setNotice(next[id] ? 'Aviso ligado. Ele só prepara a mensagem; você aprova antes de qualquer envio.'
      : 'Aviso desligado. Nada será preparado para esse caso.')
  }
  function simulate(id: AutomationId) {
    const entry = simulateAutomation(id, state, SAMPLES[id])
    const next = [entry, ...history].slice(0, 50)
    setHistory(next)
    try { localStorage.setItem(historyKey, JSON.stringify(next)) } catch { /* segue em memória */ }
    setNotice(entry.status === 'aguardando_aprovacao'
      ? 'Simulação pronta: mensagem aguardando sua aprovação. Nada foi enviado.'
      : 'Esse aviso está desligado: nada foi preparado.')
  }

  return (
    <section className="panel" aria-labelledby="automacoes-titulo">
      <div className="section-heading no-margin">
        <div>
          <p className="eyebrow">AUTOMAÇÕES · DEV</p>
          <h2 id="automacoes-titulo">Avisos que preparam a mensagem e esperam você.</h2>
          <p className="muted">Empresa: {props.workspaceName ?? 'atual'}. Cada empresa tem os próprios avisos e histórico.
            Nenhuma mensagem sai sozinha: tudo fica aguardando aprovação humana.</p>
        </div>
        <span className="env-pill">{waiting} aguardando aprovação</span>
      </div>
      {notice && <p className="notice notice-ok" role="status">{notice}</p>}
      <div className="flow-grid automation-grid">
        {AUTOMATIONS.map((automation) => (
          <article className="flow-card" key={automation.id}>
            <h2>{automation.name}</h2>
            <p className="muted">{automation.when}</p>
            <p className="hint">Evento: {automation.eventType} · destino: fila de aprovação do Connect</p>
            <div className="actions wrap">
              <button type="button" className={state[automation.id] ? 'btn btn-dark' : 'btn'}
                aria-pressed={state[automation.id]} onClick={() => toggle(automation.id)}>
                {state[automation.id] ? 'Ligado' : 'Desligado'}
              </button>
              <button type="button" className="btn" onClick={() => simulate(automation.id)}>
                Simular com cliente fictício
              </button>
            </div>
          </article>
        ))}
      </div>
      <h3>Histórico do que o Flow fez</h3>
      {history.length === 0
        ? <p className="muted">Nada ainda. Use “Simular” para ver como o aviso aparece aqui.</p>
        : <ul className="studio-layers">
            {history.map((entry) => (
              <li key={entry.id}>
                <span className="studio-layer-name">
                  {AUTOMATIONS.find((a) => a.id === entry.automationId)?.name ?? entry.automationId}
                  <span>{new Date(entry.at).toLocaleString('pt-BR')} · {entry.cliente} ·{' '}
                    {entry.status === 'aguardando_aprovacao' ? 'aguardando aprovação' : 'desligado'}
                    {entry.simulated ? ' · simulação' : ''}</span>
                </span>
                <p className="muted">{entry.message}</p>
              </li>
            ))}
          </ul>}
      <p className="hint">Para valer de verdade, falta o Gestão emitir parcela vencendo, orçamento parado e entrega,
        e o Connect receber na fila. Hoje é simulação marcada, sem envio real.</p>
    </section>
  )
}
