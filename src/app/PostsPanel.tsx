import { useState } from 'react'
import {
  newDraft, parsePosts, parseTestimonials, postsKey, testimonialCard, testimonialsKey, weekDays,
  type PostDraft, type PostStatus, type Testimonial,
} from '../features/flowImprovements/posts.ts'

const STATUS: Record<PostStatus, string> = { para_revisar: 'Para revisar', aprovado: 'Aprovado', postado: 'Postado' }

/** Posts do projeto entregue, calendário da semana e depoimentos nota 5. Nada é publicado daqui:
 *  o post só sai quando você copiar a legenda e postar no Instagram. */
export function PostsPanel(props: {
  workspaceId: string
  onOpenEditor: (template: string, texts?: Record<string, string>) => void
}) {
  const [posts, setPosts] = useState<PostDraft[]>(() => parsePosts(localStorage.getItem(postsKey(props.workspaceId))))
  const [tests, setTests] = useState<Testimonial[]>(() => parseTestimonials(localStorage.getItem(testimonialsKey(props.workspaceId))))
  const [titulo, setTitulo] = useState(''); const [cidade, setCidade] = useState('Aracaju/SE'); const [detalhe, setDetalhe] = useState('')
  const [texto, setTexto] = useState(''); const [cliente, setCliente] = useState(''); const [nota, setNota] = useState(5)
  const [notice, setNotice] = useState<string | null>(null)
  const week = weekDays()

  function savePosts(next: PostDraft[]) {
    setPosts(next)
    try { localStorage.setItem(postsKey(props.workspaceId), JSON.stringify(next)) } catch { /* segue em memória */ }
  }
  function saveTests(next: Testimonial[]) {
    setTests(next)
    try { localStorage.setItem(testimonialsKey(props.workspaceId), JSON.stringify(next)) } catch { /* segue em memória */ }
  }
  const patch = (id: string, change: Partial<PostDraft>) => savePosts(posts.map((p) => (p.id === id ? { ...p, ...change } : p)))
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setNotice('Legenda copiada. É só colar no Instagram.') }
    catch { setNotice('Não consegui copiar sozinho: selecione o texto e copie manualmente.') }
  }

  return (
    <section className="panel" aria-labelledby="posts-titulo">
      <p className="eyebrow">POSTS · DEV</p>
      <h2 id="posts-titulo">Posts prontos para você revisar.</h2>
      <p className="muted">Crie o post de um projeto entregue, escolha o dia da semana e copie a legenda. Nada é publicado daqui.
        Quando o Gestão avisar “móvel entregue” pela Ponte, o rascunho poderá nascer sozinho; hoje você cria com um toque.</p>
      {notice && <p className="notice notice-ok" role="status">{notice}</p>}

      <h3>Novo post de projeto entregue</h3>
      <div className="field"><label htmlFor="post-titulo">Ambiente ou projeto</label>
        <input id="post-titulo" value={titulo} placeholder="Ex.: Cozinha planejada" onChange={(e) => setTitulo(e.target.value)} /></div>
      <div className="field"><label htmlFor="post-cidade">Cidade</label>
        <input id="post-cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} /></div>
      <div className="field"><label htmlFor="post-detalhe">Detalhe (opcional)</label>
        <input id="post-detalhe" value={detalhe} onChange={(e) => setDetalhe(e.target.value)} /></div>
      <div className="actions wrap">
        <button type="button" className="btn btn-dark" onClick={() => {
          savePosts([newDraft({ titulo, cidade, detalhe }), ...posts].slice(0, 100)); setTitulo(''); setDetalhe('')
          setNotice('Rascunho criado para revisar. Escolha o dia no calendário abaixo.')
        }}>Criar rascunho do post</button>
        <button type="button" className="btn" onClick={() => props.onOpenEditor('portfolio', titulo ? { titulo: titulo.toUpperCase() } : undefined)}>
          Montar fotos e carrossel</button>
      </div>

      <h3>Calendário da semana</h3>
      <p className="hint">Dias com ★ são sugestão (terça, quinta e sábado). Ajuste ao seu público.</p>
      <ul className="studio-layers">
        {week.map((day) => {
          const dayPosts = posts.filter((p) => p.dia === day.iso)
          return <li key={day.iso}><span className="studio-layer-name">{day.suggested ? '★ ' : ''}{day.label}
            <span>{dayPosts.length ? dayPosts.map((p) => `${p.titulo} (${STATUS[p.status]})`).join(' · ') : 'Livre'}</span></span></li>
        })}
      </ul>

      <h3>Rascunhos</h3>
      {posts.length === 0 ? <p className="muted">Nenhum rascunho ainda.</p> : posts.map((p) => (
        <article className="flow-card" key={p.id}>
          <h2>{p.titulo}</h2>
          <p className="hint">{STATUS[p.status]} · {p.cidade}</p>
          <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{p.legenda}</pre>
          <div className="field"><label htmlFor={`dia-${p.id}`}>Dia do post</label>
            <select id={`dia-${p.id}`} value={p.dia ?? ''} onChange={(e) => patch(p.id, { dia: e.target.value || null })}>
              <option value="">Sem dia</option>{week.map((d) => <option key={d.iso} value={d.iso}>{d.label}</option>)}
            </select></div>
          <div className="actions wrap">
            <button type="button" className="btn" onClick={() => void copy(p.legenda)}>Copiar legenda</button>
            {p.status === 'para_revisar' && <button type="button" className="btn" onClick={() => patch(p.id, { status: 'aprovado' })}>Aprovar</button>}
            {p.status === 'aprovado' && <button type="button" className="btn" onClick={() => patch(p.id, { status: 'postado' })}>Marcar como postado</button>}
            <button type="button" className="btn" onClick={() => savePosts(posts.filter((x) => x.id !== p.id))}>Apagar</button>
          </div>
        </article>))}

      <h3>Depoimentos viram card</h3>
      <p className="hint">Cole o depoimento do cliente. Só nota 5 vira card. Quando o Connect liberar a lista de notas, ela entra aqui.</p>
      <div className="field"><label htmlFor="dep-texto">Depoimento</label>
        <textarea id="dep-texto" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} /></div>
      <div className="field"><label htmlFor="dep-cliente">Nome do cliente</label>
        <input id="dep-cliente" value={cliente} onChange={(e) => setCliente(e.target.value)} /></div>
      <div className="field"><label htmlFor="dep-nota">Nota</label>
        <select id="dep-nota" value={nota} onChange={(e) => setNota(Number(e.target.value))}>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
      <button type="button" className="btn btn-dark" disabled={!texto.trim()} onClick={() => {
        saveTests([{ id: `dep-${Date.now()}`, texto, cliente, nota }, ...tests].slice(0, 100)); setTexto(''); setCliente('')
        setNotice(nota === 5 ? 'Depoimento salvo. Toque em Criar card.' : 'Depoimento salvo. Só nota 5 vira card.')
      }}>Salvar depoimento</button>
      {tests.map((t) => {
        const card = testimonialCard(t)
        return <article className="flow-card" key={t.id}>
          <p>“{t.texto}”</p><p className="hint">{t.cliente || 'Cliente'} · nota {t.nota}</p>
          <div className="actions wrap">
            {card && <button type="button" className="btn btn-dark" onClick={() => props.onOpenEditor('depoimentos', { titulo: card.titulo, cliente: card.cliente })}>
              Criar card</button>}
            <button type="button" className="btn" onClick={() => saveTests(tests.filter((x) => x.id !== t.id))}>Apagar</button>
          </div></article>
      })}
    </section>
  )
}
