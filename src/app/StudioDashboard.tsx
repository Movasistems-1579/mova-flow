import type { ReactNode } from 'react'

export type StudioEntry = 'foto' | 'camadas' | 'carrossel' | 'video' | 'legenda' | 'antesdepois'
type Props = {
  workspace: string
  stats: { flows: number; active: number; executions: number; waitingApproval: number }
  onEditor: (tool: StudioEntry) => void
  onModels: () => void
  onAutomation: () => void
  onExecutions: () => void
  onCreative: () => void
  onBrandPost: () => void
}
const paths: Record<string, ReactNode> = {
  foto: <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3 17 6-6 4 4 3-3 5 5"/></>,
  camadas: <><path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/></>,
  carrossel: <><rect x="7" y="4" width="10" height="16" rx="2"/><path d="M4 7H2v10h2M20 7h2v10h-2"/></>,
  video: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9 5 3-5 3Z"/></>,
  legenda: <><path d="M4 5h16v12H9l-5 4V5ZM8 9h8M8 13h5"/></>,
  antesdepois: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M5 15l4-4M15 15l4-4"/></>,
}
export function StudioIcon({ name }: { name: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? <path d="M5 12h14M12 5v14"/>}</svg>
}

const tools: { id: StudioEntry; title: string; detail: string; type: string }[] = [
  { id: 'foto', title: 'Editor de fotos', detail: 'Ajuste, recorte e acabamento', type: '01 / Imagem' },
  { id: 'camadas', title: 'Composição livre', detail: 'Texto, formas e camadas', type: '02 / Design' },
  { id: 'carrossel', title: 'Carrosséis', detail: 'Organize imagens de uma obra', type: '03 / Coleção' },
  { id: 'video', title: 'Vídeos & reels', detail: 'Crie com as suas fotografias', type: '04 / Movimento' },
  { id: 'antesdepois', title: 'Antes e depois', detail: 'Mostre a transformação', type: '05 / Comparativo' },
  { id: 'legenda', title: 'Legendas', detail: 'Prepare textos para divulgação', type: '06 / Texto' },
]
export function StudioDashboard({ workspace, stats, onEditor, onModels, onAutomation, onExecutions, onCreative, onBrandPost }: Props) {
  return <div className="studio-dashboard" aria-label="Dashboard MOVA Flow Studio">
    <section className="studio-hero">
      <div className="studio-hero-copy">
        <div className="studio-edition"><span className="studio-live-dot"/> ESPAÇO DE CRIAÇÃO <span className="studio-edition-separator"/> {workspace}</div>
        <h2>Ideias ganham<br/><em>forma.</em></h2>
        <p>Seu espaço para transformar imagens em apresentações, histórias e conteúdo de marca.</p>
        <div className="studio-hero-actions">
          <button className="studio-primary" onClick={() => onEditor('foto')}><StudioIcon name="foto"/> Abrir estúdio <span>↗</span></button>
          <button className="studio-secondary" onClick={onModels}>Explorar modelos <span>→</span></button>
        </div>
        <button className="studio-secondary" onClick={onBrandPost}>Posts institucionais <span>↗</span></button>
        <button className="studio-secondary" onClick={onCreative}>Oficina criativa <span>↗</span></button>
        <small>Trabalhe com suas fotos. A edição é local e a publicação permanece sob seu controle.</small>
      </div>
      <div className="studio-hero-art" aria-hidden="true">
        <div className="studio-art-grid"/>
        <div className="studio-art-marker studio-art-marker-t">MOVA / LAB &nbsp; 01</div>
        <div className="studio-art-marker studio-art-marker-b">1080 × 1350 &nbsp; / &nbsp; COMPOSIÇÃO</div>
        <div className="studio-art-paper studio-art-paper-back"><div className="studio-art-arc"/><div className="studio-art-paper-caption">F O R M A &nbsp; / &nbsp; 01</div></div>
        <div className="studio-art-paper studio-art-paper-front">
          <div className="studio-art-paper-head"><span>ESTÚDIO<br/>DE CRIAÇÃO</span><span>01—26</span></div>
          <div className="studio-art-scene"><i/><b/><span/></div>
          <strong>MATÉRIA<span>&</span> FORMA.</strong>
          <div className="studio-art-paper-caption">DESIGN COM INTENÇÃO</div>
        </div>
        <div className="studio-art-select"><i/><i/><i/><i/></div>
        <div className="studio-art-swatches"><span/><span/><span/><span/></div>
      </div>
    </section>
    <section className="studio-tool-section">
      <div className="studio-section-heading"><div><span>01 / FERRAMENTAS</span><h2>Crie do seu jeito.</h2></div><span className="studio-section-note">Ferramentas do estúdio</span></div>
      <div className="studio-tool-grid">{tools.map((tool) => <button key={tool.id} className="studio-tool-card" onClick={() => onEditor(tool.id)}>
        <span className="studio-tool-index">{tool.type}</span><div className="studio-tool-icon"><StudioIcon name={tool.id}/></div>
        <span className="studio-tool-arrow" aria-hidden="true">↗</span><strong>{tool.title}</strong><span className="studio-tool-detail">{tool.detail}</span>
      </button>)}</div>
    </section>
    <section className="studio-operations creative-dashboard-link">
      <div className="studio-ops-copy"><span>02 / OFICINA CRIATIVA</span><h2>Da marcenaria<br/>à apresentação.</h2><p>Portfólio, materiais, marca, comparativos, catálogo PDF e divulgação.</p><button onClick={onCreative} className="studio-primary">Abrir oficina criativa <span>↗</span></button></div>
      <div className="studio-ops-metrics"><span>MOVA / CRIAÇÃO SOB MEDIDA</span><div className="studio-metric-row"><div><strong>07</strong><span>Ferramentas</span></div><div><strong>04</strong><span>Formatos de mídia</span></div><div><strong>01</strong><span>Marca por empresa</span></div></div></div>
    </section>
    <section className="studio-operations">
      <div className="studio-ops-copy"><span>03 / AUTOMAÇÃO</span><h2>Criação e operação.<br/>No mesmo lugar.</h2><p>Seus fluxos, a Ponte MOVA e as aprovações continuam disponíveis.</p><button onClick={onAutomation} className="studio-secondary">Abrir automação <span>→</span></button></div>
      <div className="studio-ops-metrics"><span>ESTE APARELHO · DADOS LOCAIS</span><div className="studio-metric-row">
        <div><strong>{stats.active}</strong><span>Fluxos ativos</span></div>
        <div><strong>{stats.executions}</strong><span>Execuções</span></div>
        <div><strong>{stats.waitingApproval}</strong><span>Aprovações</span></div>
      </div><button className="studio-metric-link" onClick={onExecutions}>Ver histórico de execuções <span>↗</span></button></div>
    </section>
  </div>
}
