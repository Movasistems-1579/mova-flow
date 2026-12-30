// MOVA ID: o login único do Gestão. Em produção o Flow só abre com sessão válida e
// cada usuário enxerga apenas os próprios dados locais (chaves "mova-flow*" ganham prefixo por usuário).
const GESTAO = 'https://mova-gestao.pages.dev'
const SUPABASE_URL = 'https://cxgjltphvjqaiifblpah.supabase.co'
const ANON = 'sb_publishable_yfOxgZ625gWda8cyReucjQ_r9PfnuD_' // chave pública (publishable) do Gestão
const CHAVE = 'mova.id.sessao'
const DONO = 'mova.id.flow.legado' // quem herdou os dados antigos deste aparelho

export const movaIdAtivo = import.meta.env.PROD && import.meta.env.VITE_MOVA_ID === '1'
const h = { apikey: ANON, 'content-type': 'application/json' }
interface Sessao { access_token: string; refresh_token: string; expires_at: number }
const ler = (): Sessao | null => { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null') } catch { return null } }

export function movaIdSair(): void {
  localStorage.removeItem(CHAVE)
  location.href = `${GESTAO}/id?app=flow&volta=${encodeURIComponent(location.origin + '/')}`
}

/** Prefixa por usuário as chaves do Flow. O primeiro usuário do aparelho herda os dados antigos (sem prefixo). */
export function herdarLegado(userId: string, store: Storage): void {
  const pref = `u:${userId}:`
  if (!store.getItem(DONO)) {
    store.setItem(DONO, userId)
    for (const k of Object.keys(store)) if (k.startsWith('mova-flow')) { store.setItem(pref + k, store.getItem(k) as string); store.removeItem(k) }
  }
}

export function separarPorUsuario(userId: string): void {
  herdarLegado(userId, localStorage)
  const meu = (k: string) => (k.startsWith('mova-flow') ? `u:${userId}:${k}` : k)
  const { getItem, setItem, removeItem } = Storage.prototype
  Storage.prototype.getItem = function (k: string) { return getItem.call(this, meu(k)) }
  Storage.prototype.setItem = function (k: string, v: string) { setItem.call(this, meu(k), v) }
  Storage.prototype.removeItem = function (k: string) { removeItem.call(this, meu(k)) }
}

/** Devolve o usuário logado, ou null se estiver redirecionando para o login / sem permissão (motivo em `bloqueio`). */
export async function movaIdEntrar(): Promise<{ id: string; email: string } | { bloqueio: string } | null> {
  const f = new URLSearchParams(location.hash.slice(1))
  if (f.get('movaid') && f.get('access_token')) {
    localStorage.setItem(CHAVE, JSON.stringify({ access_token: f.get('access_token'), refresh_token: f.get('refresh_token'), expires_at: Number(f.get('expires_at')) }))
    history.replaceState(null, '', location.pathname + location.search)
  }
  let s = ler()
  if (s && s.expires_at * 1000 < Date.now() + 60000) {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: h, body: JSON.stringify({ refresh_token: s.refresh_token }) })
    if (r.ok) { const n = await r.json(); s = { access_token: n.access_token, refresh_token: n.refresh_token, expires_at: n.expires_at }; localStorage.setItem(CHAVE, JSON.stringify(s)) } else s = null
  }
  if (!s) { movaIdSair(); return null }
  const auth = { ...h, authorization: `Bearer ${s.access_token}` }
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: auth })
  if (!u.ok) { movaIdSair(); return null }
  const user = await u.json() as { id: string; email: string }
  const p = await fetch(`${SUPABASE_URL}/rest/v1/rpc/mova_id_pode`, { method: 'POST', headers: auth, body: JSON.stringify({ produto: 'flow' }) })
  if (p.ok && (await p.json()) === false) return { bloqueio: 'Seu acesso ao MOVA Flow está desativado. Fale com o administrador da sua empresa.' }
  return { id: user.id, email: user.email }
}
