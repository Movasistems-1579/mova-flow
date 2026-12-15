const sections = [
  { label: 'Visão geral', detail: 'Resumo das automações e da atividade.' },
  { label: 'Fluxos', detail: 'Criação e organização de processos automatizados.' },
  { label: 'Integrações', detail: 'Conexões com serviços, APIs e webhooks.' },
  { label: 'Execuções', detail: 'Histórico, status e diagnóstico das execuções.' },
]
export function AppShell() {
  return <main className="shell"><aside className="sidebar"><div className="brand">MOVA<span>FLOW</span></div><p className="eyebrow">WORKSPACE</p><nav aria-label="Navegação principal">{sections.map((s,i)=><button className={`nav-item ${i===0?'active':''}`} key={s.label}><span className="nav-dot" />{s.label}</button>)}</nav><div className="sidebar-foot">Ambiente de desenvolvimento</div></aside><section className="content"><header className="topbar"><div><span className="eyebrow">MOVA BUSINESS / PRODUTOS</span><h1>Visão geral</h1></div><span className="env-pill">FUNDAÇÃO · NÃO CONECTADO</span></header><section className="welcome"><p className="eyebrow">AUTOMAÇÃO DE PROCESSOS</p><h2>Seus processos, em um só fluxo.</h2><p>A fundação do MOVA Flow está preparada. As conexões e os dados serão ativados somente no ambiente de desenvolvimento autorizado.</p></section><div className="section-heading"><h2>Módulos da plataforma</h2><span>Estrutura inicial</span></div><div className="module-grid">{sections.map((s,i)=><article className="module-card" key={s.label}><span className="module-number">0{i+1}</span><h3>{s.label}</h3><p>{s.detail}</p><span className="module-status">Planejado</span></article>)}</div><footer>M O V A&nbsp; B U S I N E S S <span>·</span> MOVA FLOW · VERSÃO 0.5.0</footer></section></main>
}
