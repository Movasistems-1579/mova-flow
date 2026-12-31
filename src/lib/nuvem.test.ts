import { beforeEach, describe, expect, it } from 'vitest'
import { enviarParaNuvem } from './nuvem.ts'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = Object.assign(Object.create({
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}), {})
Object.defineProperty(localStorage, 'x', { value: 1 })

describe('enviarParaNuvem', () => {
  beforeEach(() => mem.clear())
  it('sobe projetos sem foto e usa a empresa do usuário', async () => {
    mem.set('mova.id.sessao', JSON.stringify({ access_token: 't' }))
    const ls = localStorage as unknown as Record<string, string>
    mem.set('mova-flow:creative-studio:v1:w', JSON.stringify({ project: { id: 'p1', title: 'Cozinha', design: 'data:image/png;base64,AAA', result: '' }, portfolio: [] }))
    ls['mova-flow:creative-studio:v1:w'] = '1' // Object.keys enxerga a chave
    const calls: { url: string; body?: string }[] = []
    const f = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body as string })
      if (url.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u1' }))
      if (url.includes('empresa_membros')) return new Response(JSON.stringify([{ empresa_id: 'E1' }]))
      return new Response('', { status: 201 })
    }) as unknown as typeof fetch
    const r = await enviarParaNuvem(f)
    expect(r.projetos).toBe(1); expect(r.fotosFicaramNoAparelho).toBe(1)
    const post = calls.find((c) => c.url.includes('flow_projetos'))!
    expect(post.body).toContain('"empresa_id":"E1"'); expect(post.body).not.toContain('data:image')
  })
  it('sem sessão não envia nada', async () => {
    await expect(enviarParaNuvem((() => { throw new Error('rede') }) as unknown as typeof fetch)).rejects.toThrow('MOVA ID')
  })
})
