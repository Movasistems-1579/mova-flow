// Envia (uma vez, repetível) os dados locais do usuário para as tabelas flow_* do MOVA ID.
// Idempotente: upsert por (empresa_id, origem_id). Fotos (data:) NÃO sobem nesta versão.
import { loadWorkflows } from './localStore.ts'

const URL_BASE = 'https://cxgjltphvjqaiifblpah.supabase.co'
const ANON = 'sb_publishable_yfOxgZ625gWda8cyReucjQ_r9PfnuD_'
const semFoto = (v: unknown): unknown => typeof v === 'string' && v.startsWith('data:') ? null : v

export interface ResultadoNuvem { fluxos: number; projetos: number; fotosFicaramNoAparelho: number }

export async function enviarParaNuvem(f: typeof fetch = fetch): Promise<ResultadoNuvem> {
  const sess = JSON.parse(localStorage.getItem('mova.id.sessao') || 'null') as { access_token: string } | null
  if (!sess) throw new Error('Entre com o MOVA ID para enviar.')
  const h = { apikey: ANON, authorization: `Bearer ${sess.access_token}`, 'content-type': 'application/json' }
  const rest = async (path: string, init?: RequestInit) => {
    const r = await f(`${URL_BASE}/rest/v1/${path}`, { ...init, headers: { ...h, ...(init?.headers as object) } })
    if (!r.ok) throw new Error('A nuvem recusou o envio. Seus dados continuam salvos no aparelho.')
    return r
  }
  const u = await (await f(`${URL_BASE}/auth/v1/user`, { headers: h })).json() as { id?: string }
  if (!u.id) throw new Error('Sessão expirada. Entre de novo.')
  const m = await (await rest(`empresa_membros?usuario_id=eq.${u.id}&ativo=eq.true&select=empresa_id&limit=1`)).json() as { empresa_id: string }[]
  const empresa = m[0]?.empresa_id
  if (!empresa) throw new Error('Seu usuário não está ligado a uma empresa.')
  const up = (tabela: string, linhas: object[]) => linhas.length
    ? rest(`${tabela}?on_conflict=empresa_id,origem_id`, { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(linhas) })
    : Promise.resolve()

  const fluxos = loadWorkflows().map((w) => ({ empresa_id: empresa, origem_id: w.id, nome: w.name, passos: w.steps, ativo: w.status === 'active' }))
  let fotos = 0
  const projetos: object[] = []
  for (const k of Object.keys(localStorage)) {
    if (!/^(u:[^:]+:)?mova-flow:creative-studio:v\d+:/.test(k)) continue
    const st = JSON.parse(localStorage.getItem(k) || 'null') as { project?: Record<string, unknown>; portfolio?: Record<string, unknown>[] } | null
    for (const p of [st?.project, ...(st?.portfolio || [])]) {
      if (!p || !p.id) continue
      const limpo = Object.fromEntries(Object.entries(p).map(([a, b]) => { if (typeof b === 'string' && b.startsWith('data:')) fotos++; return [a, semFoto(b)] }))
      projetos.push({ empresa_id: empresa, origem_id: String(p.id), nome: String(p.title || 'Sem nome'), estado: limpo })
    }
  }
  await up('flow_fluxos', fluxos); await up('flow_projetos', projetos)
  return { fluxos: fluxos.length, projetos: projetos.length, fotosFicaramNoAparelho: fotos }
}
