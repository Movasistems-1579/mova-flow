import { generateCaption, MOVESCOLAR_WHATSAPP } from './improvements.ts'

/** Rascunhos de post, calendário da semana e depoimentos viram card. Tudo local, nada é publicado. */
export type PostStatus = 'para_revisar' | 'aprovado' | 'postado'
export interface PostDraft {
  id: string; titulo: string; cidade: string; legenda: string; status: PostStatus
  dia: string | null; criadoEm: string
}
export interface Testimonial { id: string; texto: string; cliente: string; nota: number }

export const postsKey = (ws: string) => `mova-flow-posts-v1:${ws || 'sem-empresa'}`
export const testimonialsKey = (ws: string) => `mova-flow-depoimentos-v1:${ws || 'sem-empresa'}`

function parseList<T>(raw: string | null, ok: (x: unknown) => boolean): T[] {
  try {
    const v = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? (v.filter(ok) as T[]).slice(0, 200) : []
  } catch { return [] }
}
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object'
export const parsePosts = (raw: string | null) => parseList<PostDraft>(raw,
  (x) => isObj(x) && typeof x.id === 'string' && typeof x.legenda === 'string')
export const parseTestimonials = (raw: string | null) => parseList<Testimonial>(raw,
  (x) => isObj(x) && typeof x.id === 'string' && typeof x.texto === 'string')

/** Projeto entregue → rascunho com legenda pronta (WhatsApp e hashtags), sempre "para revisar". */
export function newDraft(input: { titulo: string; cidade: string; detalhe?: string }, now = new Date()): PostDraft {
  const legenda = generateCaption({ ambiente: input.titulo, cidade: input.cidade, detalhe: input.detalhe,
    whatsapp: MOVESCOLAR_WHATSAPP }, 'emocional')
  return { id: `post-${now.getTime()}-${Math.floor(Math.random() * 1e4)}`, titulo: input.titulo.trim() || 'Projeto entregue',
    cidade: input.cidade.trim(), legenda, status: 'para_revisar', dia: null, criadoEm: now.toISOString() }
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** Segunda a domingo da semana de `today`. */
export function weekDays(today = new Date()): { iso: string; label: string; suggested: boolean }[] {
  const names = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7))
  return names.map((label, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)
    return { iso: iso(d), label: `${label} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`,
      suggested: i === 1 || i === 3 || i === 5 }
  })
}

/** Só nota 5 vira card; texto longo é cortado para caber no modelo Depoimentos. */
export function testimonialCard(t: Testimonial): { titulo: string; cliente: string } | null {
  if (t.nota !== 5) return null
  const texto = t.texto.trim().replace(/\s+/g, ' ')
  if (!texto) return null
  const short = texto.length > 90 ? `${texto.slice(0, 87).trimEnd()}…` : texto
  return { titulo: `“${short.toUpperCase()}”`, cliente: (t.cliente.trim() || 'Cliente MOVESCOLAR').toUpperCase() }
}
