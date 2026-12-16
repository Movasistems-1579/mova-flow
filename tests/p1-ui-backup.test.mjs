// P1: reexecutar falha + backup local sem segredo (guardas de código-fonte;
// a lógica pura do backup é exercitada via build/parse no teste de engine).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
test('execução que falhou tem botão de reexecutar com a mesma entrada', () => {
  const app = read('src/app/AppShell.tsx')
  assert.ok(app.includes('Executar de novo com a mesma entrada'))
  assert.ok(app.includes('rerunExecution'))
  assert.ok(app.includes('input: execution.input'))
})
test('backup local exporta/importa sem chave nem segredo, com checksum', () => {
  const store = read('src/lib/localStore.ts')
  assert.ok(store.includes('buildLocalBackup') && store.includes('parseLocalBackup'))
  assert.ok(store.includes('SECRET_KEY_RE'))
  assert.ok(store.includes('Checksum não confere'))
  const app = read('src/app/AppShell.tsx')
  assert.ok(app.includes('Exportar backup') && app.includes('Importar backup'))
})
