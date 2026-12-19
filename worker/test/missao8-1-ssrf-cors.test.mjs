// Missao 8.1 (Ponte candidata 0.18.0-dev, ambiente descartavel, sem rede):
// SSRF fail-closed + CORS restritivo. Nenhuma requisicao sai daqui: fetch e
// sempre fake e destinos sao ficticios. Teste unitario/integrado local NAO
// e prova de seguranca da infraestrutura publicada (0.15.1 intocada) nem
// de resolucao DNS real — ver limites em docs/MISSAO8_1_FLOW_PONTE.md.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker, {
  attemptDelivery, consumeLimitedBody, isDestinationHostAllowed,
  isOriginAllowed, isPrivateHost, validateDestinationUrl,
} from '../src/index.js'

const DEV = { BRIDGE_ENVIRONMENT: 'dev' }
const PROD = {}
const ALLOW = { BRIDGE_ALLOWED_DESTINATION_HOSTS: 'api.exemplo.com,*.parceiro.exemplo.com' }

test('SSRF: loopback/localhost so em dev explicito', () => {
  for (const url of [
    'http://localhost:8787', 'https://localhost', 'http://127.0.0.1:8787',
    'http://[::1]:8787', 'https://app.localhost', 'http://localhost.:8787',
  ]) {
    assert.equal(validateDestinationUrl(url, PROD).ok, false, `prod ${url}`)
    assert.equal(validateDestinationUrl(url, { BRIDGE_ENVIRONMENT: 'producao' }).ok, false, url)
  }
  for (const url of ['http://localhost:8787', 'https://localhost', 'http://127.0.0.1:8787', 'http://[::1]:8787']) {
    assert.equal(validateDestinationUrl(url, DEV).ok, true, `dev ${url}`)
  }
  // Allowlist nao libera loopback fora de dev.
  assert.equal(isDestinationHostAllowed(
    { BRIDGE_ALLOWED_DESTINATION_HOSTS: 'localhost,127.0.0.1' }, 'localhost'), false)
  assert.equal(isDestinationHostAllowed(DEV, 'localhost'), true)
  assert.equal(isDestinationHostAllowed(PROD, '127.0.0.1'), false)
})

test('SSRF: privados, link-local, metadata e formas numericas recusados', () => {
  const recusados = [
    'https://10.0.0.5', 'https://172.16.0.1', 'https://172.31.255.255',
    'https://192.168.1.1', 'https://169.254.169.254/latest/meta-data',
    'https://metadata.google.internal', 'https://100.64.0.1',
    'https://0.0.0.0', 'https://224.0.0.1', 'https://[::1]', 'https://[::]',
    'https://[fe80::1]', 'https://[fd00::1]', 'https://[::ffff:127.0.0.1]',
    'https://[::ffff:7f00:1]', 'https://algo.local', 'https://algo.internal',
    'https://algo.lan', 'https://0x7f000001', 'https://2130706433',
    'https://0177.0.0.1', 'https://127.1', 'https://192.168.1',
  ]
  for (const url of recusados) {
    assert.equal(validateDestinationUrl(url, PROD).ok, false, url)
    // Em dev so loopback puro e liberado; privado/metadata nunca.
    const loopbackDev = ['https://[::1]', 'https://0x7f000001', 'https://2130706433',
      'https://0177.0.0.1', 'https://127.1'].includes(url)
    assert.equal(validateDestinationUrl(url, DEV).ok, loopbackDev, `dev ${url}`)
    assert.equal(isDestinationHostAllowed(
      { ...ALLOW, BRIDGE_ALLOWED_DESTINATION_HOSTS: '*' }, new URL(url).hostname), false, url)
  }
  for (const h of ['10.0.0.5', '169.254.169.254', '::1', 'fe80::1', 'metadata.google.internal']) {
    assert.equal(isPrivateHost(h), true, h)
  }
})

test('SSRF: protocolos, credencial, query, porta e hostname ambiguo', () => {
  for (const url of [
    'http://api.exemplo.com', 'ftp://api.exemplo.com', 'file:///etc/passwd',
    'gopher://api.exemplo.com', 'https://user:pass@api.exemplo.com',
    'https://api.exemplo.com@evil.exemplo.com', 'https://api.exemplo.com/?x=1',
    'https://api.exemplo.com/#frag', 'https://api.exemplo.com:8443',
    'https://api.exemplo.com:22', 'https://intranet', 'https://-api.exemplo.com',
    'https://api_exemplo.com', 'https://api..exemplo.com', 'nao-e-url', '',
    'https://api.exemplo.com%2e.evil.com',
  ]) {
    assert.equal(validateDestinationUrl(url, PROD).ok, false, url)
  }
  assert.equal(validateDestinationUrl('https://api.exemplo.com', PROD).ok, true)
  assert.equal(validateDestinationUrl('https://api.exemplo.com:443', PROD).ok, true)
  assert.equal(validateDestinationUrl('https://api.exemplo.com/base', PROD).ok, true)
})

test('SSRF: allowlist obrigatoria fora de service binding (fail-closed)', () => {
  // Sem allowlist: nenhum host publico, dev ou producao.
  assert.equal(isDestinationHostAllowed(PROD, 'api.exemplo.com'), false)
  assert.equal(isDestinationHostAllowed(DEV, 'api.exemplo.com'), false)
  assert.equal(isDestinationHostAllowed({}, 'mova-connect.jotav031501.workers.dev'), true)
  assert.equal(isDestinationHostAllowed({}, 'mova-connect-bridge-dev.jotav031501.workers.dev'), true)
  // Com allowlist explicita: exato e curinga de subdominio, sem dominio pelado.
  assert.equal(isDestinationHostAllowed(ALLOW, 'api.exemplo.com'), true)
  assert.equal(isDestinationHostAllowed(ALLOW, 'outro.exemplo.com'), false)
  assert.equal(isDestinationHostAllowed(ALLOW, 'hooks.parceiro.exemplo.com'), true)
  assert.equal(isDestinationHostAllowed(ALLOW, 'parceiro.exemplo.com'), false)
  assert.equal(isDestinationHostAllowed(ALLOW, 'evilparceiro.exemplo.com'), false)
  assert.equal(isDestinationHostAllowed(ALLOW, 'api.exemplo.com.evil.com'), false)
  assert.equal(isDestinationHostAllowed(ALLOW, ''), false)
})

function fakeD1() {
  const db = new DatabaseSync(':memory:')
  const prepare = (sql) => {
    let params = []
    const stmt = {
      bind(...args) { params = args; return stmt },
      async run() {
        const info = db.prepare(sql).run(...params)
        return { success: true, meta: { changes: Number(info.changes) } }
      },
      async first() { return db.prepare(sql).get(...params) || null },
      async all() { return { results: db.prepare(sql).all(...params) } },
    }
    return stmt
  }
  return { prepare, _db: db, async batch(ss) { const o = []; for (const s of ss) o.push(await s.run()); return o } }
}
const makeEnv = (extra = {}) => ({
  DB: fakeD1(),
  BRIDGE_MASTER_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
  BRIDGE_ALLOWED_WORKSPACES: 'empresa_teste', BRIDGE_LEGACY_ADMIN_KEY: '1',
  ...extra,
})
async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
async function claim(env, key = 'chave-de-teste-local') {
  const res = await worker.fetch(new Request('https://bridge.test/setup/claim', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ keyHash: await sha256Hex(key) }),
  }), env)
  assert.equal(res.status, 200)
  return key
}
async function postTest(env, key, id) {
  const res = await worker.fetch(new Request('https://bridge.test/webhooks/gestao', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-mova-test': '1' },
    body: JSON.stringify({
      version: 1, id, type: 'orcamento.aprovado', source: 'gestao',
      workspaceId: 'empresa_teste', occurredAt: new Date().toISOString(), simulated: true,
      data: {
        cliente: 'Cliente Ficticio', orcamento: 'ORC-FICT-001', valor: 8500,
        base_legal: 'execucao_contrato', finalidade: 'confirmacao_orcamento_aprovado',
        modelo: 'orcamento_aprovado', test: true,
      },
    }),
  }), env)
  assert.equal(res.status, 202)
  return env.DB._db.prepare('SELECT * FROM outbox').get()
}

test('SSRF entrega: destino publico sem allowlist nao chama fetch (prod e dev)', async () => {
  for (const extra of [{}, DEV]) {
    const env = makeEnv(extra); const key = await claim(env)
    const row = await postTest(env, key, 'evt_ssrf_sem_allowlist')
    env.DEV_DESTINATION_URL_CONNECT = 'https://api.exemplo.com'
    let called = 0
    const status = await attemptDelivery(env, row, async () => { called++; return new Response('ok') })
    assert.equal(status, 'falhou')
    assert.equal(called, 0)
  }
})

test('SSRF entrega: localhost em producao nao chama fetch; em dev entrega', async () => {
  const envProd = makeEnv(); const keyProd = await claim(envProd)
  const rowProd = await postTest(envProd, keyProd, 'evt_ssrf_localhost_prod')
  envProd.DEV_DESTINATION_URL_CONNECT = 'http://localhost:8787'
  let called = 0
  assert.equal(await attemptDelivery(envProd, rowProd,
    async () => { called++; return new Response('ok') }), 'falhou')
  assert.equal(called, 0)

  const envDev = makeEnv(DEV); const keyDev = await claim(envDev)
  const rowDev = await postTest(envDev, keyDev, 'evt_ssrf_localhost_dev')
  envDev.DEV_DESTINATION_URL_CONNECT = 'http://localhost:8787'
  let seen = null
  const status = await attemptDelivery(envDev, rowDev, async (url, init) => {
    seen = { url, redirect: init.redirect }
    return new Response('{"ok":true}', { status: 202 })
  })
  assert.equal(status, 'confirmada')
  assert.equal(seen.url, 'http://localhost:8787/bridge/actions')
  assert.equal(seen.redirect, 'manual')
})

test('SSRF entrega: redirect 3xx nao e seguido e vira falha permanente', async () => {
  const env = makeEnv({ ...DEV, BRIDGE_ALLOWED_DESTINATION_HOSTS: 'api.exemplo.com' })
  const key = await claim(env)
  const row = await postTest(env, key, 'evt_ssrf_redirect')
  env.DEV_DESTINATION_URL_CONNECT = 'https://api.exemplo.com'
  let called = 0
  const status = await attemptDelivery(env, row, async (url, init) => {
    called++
    assert.equal(init.redirect, 'manual')
    return new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/' } })
  })
  assert.equal(status, 'falhou')
  assert.equal(called, 1)
  const after = env.DB._db.prepare('SELECT status FROM outbox').get()
  assert.equal(after.status, 'falhou')
})

test('SSRF entrega: corpo de resposta gigante e descartado com limite', async () => {
  let cancelled = false
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(32 * 1024).fill(65)) },
    cancel() { cancelled = true },
  })
  const total = await consumeLimitedBody(new Response(stream), 64 * 1024)
  assert.ok(total > 64 * 1024 && total <= 96 * 1024, `total=${total}`)
  assert.equal(cancelled, true)
})

const preflight = (env, headers) => worker.fetch(
  new Request('https://bridge.test/health', { method: 'OPTIONS', headers }), env)

test('CORS: origem publicada autorizada, desconhecida sem ACAO', async () => {
  const env = makeEnv(); await claim(env)
  const ok = await preflight(env, {
    origin: 'https://mova-flow.pages.dev',
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'content-type, authorization',
  })
  assert.equal(ok.status, 204)
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://mova-flow.pages.dev')
  assert.equal(ok.headers.get('access-control-allow-credentials'), 'true')
  assert.ok(!ok.headers.get('access-control-allow-origin').includes('*'))

  for (const origin of [
    'https://evil.exemplo.com', 'https://mova-flow.pages.dev.evil.com',
    'http://mova-flow.pages.dev', 'null', 'https://sub.mova-flow.pages.dev',
  ]) {
    const res = await preflight(env, { origin, 'access-control-request-method': 'POST' })
    assert.equal(res.status, 403, origin)
    assert.equal(res.headers.get('access-control-allow-origin'), null, origin)
  }
  // Resposta normal tambem nao reflete origem desconhecida.
  const health = await worker.fetch(new Request('https://bridge.test/health', {
    headers: { origin: 'https://evil.exemplo.com' },
  }), env)
  assert.equal(health.headers.get('access-control-allow-origin'), null)
  const healthOk = await worker.fetch(new Request('https://bridge.test/health', {
    headers: { origin: 'https://mova-flow.pages.dev' },
  }), env)
  assert.equal(healthOk.headers.get('access-control-allow-origin'), 'https://mova-flow.pages.dev')
  assert.equal(healthOk.headers.get('access-control-allow-credentials'), 'true')
})

test('CORS: localhost so em dev; metodo/header fora da lista recusado', async () => {
  const envProd = makeEnv(); await claim(envProd)
  const prod = await preflight(envProd, {
    origin: 'http://localhost:5173', 'access-control-request-method': 'POST',
  })
  assert.equal(prod.status, 403)
  assert.equal(prod.headers.get('access-control-allow-origin'), null)
  assert.equal(isOriginAllowed(PROD, 'http://127.0.0.1:5173'), false)

  const envDev = makeEnv(DEV); await claim(envDev)
  const dev = await preflight(envDev, {
    origin: 'http://localhost:5173', 'access-control-request-method': 'POST',
  })
  assert.equal(dev.status, 204)
  assert.equal(dev.headers.get('access-control-allow-origin'), 'http://localhost:5173')

  for (const headers of [
    { origin: 'https://mova-flow.pages.dev', 'access-control-request-method': 'PATCH' },
    { origin: 'https://mova-flow.pages.dev', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-evil' },
    { origin: 'https://mova-flow.pages.dev', 'access-control-request-method': 'POST', 'access-control-request-headers': 'cookie' },
  ]) {
    const res = await preflight(envProd, headers)
    assert.equal(res.status, 403, JSON.stringify(headers))
    assert.equal(res.headers.get('access-control-allow-origin'), null)
  }
})

test('CORS: allowlist extra explicita sem curinga nem http publico', () => {
  const env = { BRIDGE_ALLOWED_ORIGINS: 'https://app.exemplo.com,*,http://app2.exemplo.com,https://localhost:5173' }
  assert.equal(isOriginAllowed(env, 'https://app.exemplo.com'), true)
  assert.equal(isOriginAllowed(env, 'https://evil.exemplo.com'), false)
  assert.equal(isOriginAllowed(env, 'http://app2.exemplo.com'), false)
  assert.equal(isOriginAllowed(env, 'https://localhost:5173'), false)
  assert.equal(isOriginAllowed({ ...DEV, ...env }, 'https://localhost:5173'), true)
  assert.equal(isOriginAllowed(env, ''), false)
  assert.equal(isOriginAllowed(env, 'https://mova-flow.pages.dev'), true)
})
