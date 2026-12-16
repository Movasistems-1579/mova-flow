// Guarda do pacote crítico: a ponte 0.15.1 precisa manter isolamento real entre dev e produção.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { destinationConfig } from '../src/index.js'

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
  ]) assert.ok(toml.includes(needle), `faltando no wrangler.toml: ${needle}`)
})

test('wrangler.toml não contém segredo (só nomes em comentário)', () => {
  assert.ok(!/^\\s*(BRIDGE_MASTER_KEY|DEV_|PROD_)[A-Z_]*SECRET[A-Z_]*\\s*=/m.test(toml))
  // destino Gestão produção é secret: var (mesmo vazia) apagaria o destino
  assert.ok(!/^\\s*PROD_DESTINATION_URL_GESTAO\\s*=/m.test(toml))
  assert.ok(!/database_id\\s*=\\s*"(?!SUBSTITUIR)/.test(toml))
})

test('modo de teste só resolve destino e segredo DEV', async () => {
  const env = {
    DEV_DESTINATION_URL_CONNECT: 'https://mova-connect-bridge-dev.jotav031501.workers.dev',
    DEV_DESTINATION_SECRET_CONNECT: 'segredo-dev',
    PROD_DESTINATION_URL_CONNECT: 'https://mova-connect.jotav031501.workers.dev',
    PROD_DESTINATION_SECRET_CONNECT: 'segredo-prod',
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ value: 'https://destino-configurado-na-producao.example' }) }) }) },
  }
  const config = await destinationConfig(env, 'connect', true)
  assert.equal(config.url, env.DEV_DESTINATION_URL_CONNECT)
  assert.equal(config.secret, 'segredo-dev')
  assert.notEqual(config.url, env.PROD_DESTINATION_URL_CONNECT)
})

test('modo real usa configuração de produção e não consulta destino DEV', async () => {
  const env = {
    PROD_DESTINATION_URL_CONNECT: 'https://mova-connect.jotav031501.workers.dev',
    PROD_DESTINATION_SECRET_CONNECT: 'segredo-prod',
    DEV_DESTINATION_URL_CONNECT: 'https://mova-connect-bridge-dev.jotav031501.workers.dev',
    DEV_DESTINATION_SECRET_CONNECT: 'segredo-dev',
    DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
  }
  const config = await destinationConfig(env, 'connect', false)
  assert.equal(config.url, env.PROD_DESTINATION_URL_CONNECT)
  assert.equal(config.secret, 'segredo-prod')
  assert.notEqual(config.url, env.DEV_DESTINATION_URL_CONNECT)
})

test('código da ponte declara 0.15.1, health e roteamento isolado', () => {
  assert.ok(source.includes("export const VERSION = '0.15.1'"))
  assert.ok(source.includes("path === '/' || path === '/health'"))
  assert.ok(source.includes('devDestinationsConfigured'))
  assert.ok(source.includes('só destino dev recebe teste'))
  assert.ok(source.includes('env.CONNECT_SERVICE'))
  assert.ok(source.includes('env.CONNECT_DEV_SERVICE'))
  assert.ok(source.includes('env.GESTAO_DEV_SERVICE'))
  assert.ok(source.includes('simulated: action.test === 1 || action.test === true'))
})
