import { describe, expect, it } from 'vitest'
import { herdarLegado } from './movaId.ts'

describe('herdarLegado', () => {
  it('primeiro usuário herda dados antigos; outro usuário não os vê', () => {
    const mem = new Map<string, string>([['mova-flow:v1:workflows', '[1]'], ['outro', 'x']])
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } as unknown as Storage
    Object.defineProperty(store, 'length', { get: () => mem.size })
    // Object.keys(store) precisa listar as chaves, como o Storage real
    for (const k of mem.keys()) (store as unknown as Record<string, string>)[k] = mem.get(k)!
    expect(() => herdarLegado('a', store)).not.toThrow()
    expect(mem.get('u:a:mova-flow:v1:workflows')).toBe('[1]')
    expect(mem.has('mova-flow:v1:workflows')).toBe(false)
    expect(mem.get('mova.id.flow.legado')).toBe('a')
  })
})

describe('segundo usuário', () => {
  it('não herda: dono do legado já definido', () => {
    const mem = new Map<string, string>([['mova.id.flow.legado', 'a'], ['mova-flow:x', '1']])
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } as unknown as Storage
    herdarLegado('b', store)
    expect(mem.has('u:b:mova-flow:x')).toBe(false)
  })
})
