import { describe, expect, it } from 'vitest'
import { buildLocalBackup, parseLocalBackup } from './localStore.ts'

describe('backup local P1', () => {
  it('exporta sem segredo e importa com checksum', () => {
    const backup = buildLocalBackup({
      workflows: [{ id: 'f1', name: 'Fluxo', steps: [], secret: 'nao-pode' } as never],
      executions: [],
      bridgeRules: [],
    }, '2026-12-15T00:00:00.000Z')
    expect(JSON.stringify(backup)).not.toContain('nao-pode')
    const parsed = parseLocalBackup(JSON.stringify(backup))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.backup.workflows).toHaveLength(1)
  })
  it('recusa arquivo adulterado e de outro app', () => {
    const backup = buildLocalBackup({ workflows: [], executions: [], bridgeRules: [] })
    const tampered = { ...backup, workflows: [{ id: 'x', name: 'X', steps: [] }] }
    expect(parseLocalBackup(JSON.stringify(tampered)).ok).toBe(false)
    expect(parseLocalBackup('{"app":"outro","version":1}').ok).toBe(false)
    expect(parseLocalBackup('não-json').ok).toBe(false)
  })
})
