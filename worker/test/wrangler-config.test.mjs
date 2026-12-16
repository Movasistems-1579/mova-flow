// Guarda do pacote crítico: a ponte 0.18.0-dev candidata precisa continuar versionável
// (destinos dev/prod + service bindings no wrangler.toml, sem segredo).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')
const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')

test('wrangler.toml versiona destinos dev/prod e service bindings', () => {
  for (const needle of [
    'DEV_DESTINATION_URL_CONNECT = "https://mova-connect-bridge-dev.jotav031501.workers.dev"',
    'DEV_DESTINATION_URL_GESTAO = "https://mova-gestao-bridge-dev.jotav031501.workers.dev"',
    'PROD_DESTINATION_URL_CONNECT = "https://mova-connect.jotav031501.workers.dev"',
    'binding = "CONNECT_SERVICE"',
    'binding = "CONNECT_DEV_SERVICE"',
    'binding = "GESTAO_DEV_SERVICE"',
    'binding = "DB"',
    'BRIDGE_RETENTION_DAYS = "90"',
  ]) assert.ok(toml.includes(needle), `faltando no wrangler.toml: ${needle}`)
})

test('wrangler.toml não contém segredo (só nomes em comentário)', () => {
  assert.ok(!/^\s*(BRIDGE_MASTER_KEY|DEV_|PROD_)[A-Z_]*SECRET[A-Z_]*\s*=/m.test(toml))
  // destino Gestão produção é secret: var (mesmo vazia) apagaria o destino
  assert.ok(!/^\s*PROD_DESTINATION_URL_GESTAO\s*=/m.test(toml))
  assert.ok(!/database_id\s*=\s*"(?!SUBSTITUIR)/.test(toml))
})

test('código da ponte declara 0.18.0-dev, health e teste só em dev', () => {
  assert.ok(source.includes("export const VERSION = '0.18.0-dev'"))
  assert.ok(source.includes("path === '/' || path === '/health'"))
  assert.ok(source.includes('devDestinationsConfigured'))
  assert.ok(source.includes('só destino dev recebe teste'))
  assert.ok(source.includes('env.CONNECT_SERVICE'))
  assert.ok(source.includes('env.CONNECT_DEV_SERVICE'))
})

test('entrypoint do Worker não expõe exports nomeados (workerd)', () => {
  const entry = readFileSync(new URL('../src/entry.js', import.meta.url), 'utf8')
  assert.ok(toml.includes('main = "src/entry.js"'))
  assert.ok(entry.includes('export default worker'))
  assert.ok(!/export (const|function|class|let|var)/.test(entry))
})
