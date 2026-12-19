// Regressões P1 Missão 2.5: contrato descadastrado/base legal canônica,
// allowlist fail-closed, SSRF/DNS-rebinding, rate limit D1, retenção dry-run,
// reexecução de falha da outbox. Só dados fictícios, D1 falso em memória.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker, {
  attemptDelivery, checkRateLimit, hasCommunicationBasis, isDestinationHostAllowed,
  isPrivateHost, isWorkspaceAllowed, minimizePayload, normalizeLegalBasis,
  purgeExpired, validateDestinationUrl,
} from '../src/index.js'

function fakeD1() {
  const db = new DatabaseSync(':memory:')
  const prepare = (sql) => {
    let params = []
    const stmt = {
      bind(...a) { params = a; return stmt },
      async run() { const i = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(i.changes) } } },
      async first() { return db.prepare(sql).get(...params) || null },
      async all() { return { results: db.prepare(sql).all(...params) } },
    }
    return stmt
  }
  return { prepare, _db: db, async batch(ss) { const o = []; for (const s of ss) o.push(await s.run()); return o } }
}
const makeEnv = (extra = {}) => ({
  DB: fakeD1(), BRIDGE_MASTER_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
  BRIDGE_ALLOWED_WORKSPACES: 'empresa_teste', BRIDGE_LEGACY_ADMIN_KEY: '1', ...extra,
})
async function sha(t) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
async function claim(env, key = 'chave-p1-local') {
  const r = await worker.fetch(new Request('https://bridge.test/setup/claim', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ keyHash: await sha(key) }),
  }), env)
  assert.equal(r.status, 200); return key
}
const env_ = (data, id, ws = 'empresa_teste') => ({
  version: 1, id, type: 'orcamento.aprovado', source: 'gestao', workspaceId: ws,
  occurredAt: new Date().toISOString(), data: { ...data, test: true }, simulated: true,
})
const post = (env, key, body) => worker.fetch(new Request('https://bridge.test/webhooks/gestao', {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-mova-test': '1' },
  body: JSON.stringify(body),
}), env)

test('P1 descadastrado atravessa minimização e bloqueia (não nasce aprovável)', async () => {
  assert.equal(minimizePayload({ descadastrado: true, email: 'a@b.c' }).descadastrado, true)
  assert.equal(minimizePayload({ opt_out: true }).descadastrado, true)
  assert.equal(minimizePayload({ unsubscribed: true }).descadastrado, true)
  assert.equal(hasCommunicationBasis({ consentimento: true, descadastrado: true }), false)
  const env = makeEnv(); const key = await claim(env)
  const body = await (await post(env, key, env_(
    { consentimento: true, descadastrado: true, base_legal: 'execucao_contrato', finalidade: 'confirmar orçamento' },
    'evt_p1_desc'))).json()
  assert.equal(body.blocked, true)
  assert.match(body.message, /descadastrado/)
  assert.equal(body.event.payload.descadastrado, true)
  assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM outbox').get().n, 0)
})

test('P1 base legal: sinônimo entra, forma canônica do Connect atravessa', async () => {
  assert.equal(normalizeLegalBasis('execução de contrato'), 'execucao_contrato')
  assert.equal(normalizeLegalBasis('execucao_de_contrato'), 'execucao_contrato')
  assert.equal(normalizeLegalBasis('exercício regular de direitos'), 'exercicio_direitos')
  assert.equal(minimizePayload({ base_legal: 'Execução de Contrato' }).base_legal, 'execucao_contrato')
  // Reconciliado (Missao 3): a fixture canonica do Connect INCLUI
  // protecao_da_vida/tutela_da_saude/protecao_do_credito (PR #4 estava certo
  // aqui); base inventada continua bloqueada.
  assert.equal(hasCommunicationBasis({ base_legal: 'protecao_do_credito', finalidade: 'confirmar orçamento' }), true)
  assert.equal(hasCommunicationBasis({ base_legal: 'porque_sim', finalidade: 'confirmar orçamento' }), false)
  const env = makeEnv(); const key = await claim(env)
  const body = await (await post(env, key, env_(
    { base_legal: 'execução de contrato', finalidade: 'confirmar orçamento aprovado' }, 'evt_p1_base'))).json()
  assert.equal(body.outbox.data.evento.base_legal, 'execucao_contrato')
})

test('P1 allowlist vazia é fail-closed; legado só com opt-in explícito', async () => {
  assert.equal(isWorkspaceAllowed({}, 'empresa_teste'), false)
  assert.equal(isWorkspaceAllowed({ BRIDGE_ALLOWED_WORKSPACES: '' }, 'empresa_teste'), false)
  assert.equal(isWorkspaceAllowed({ BRIDGE_ALLOW_ANY_WORKSPACE: '1' }, 'empresa_teste'), true)
  assert.equal(isWorkspaceAllowed({ BRIDGE_ALLOWED_WORKSPACES: 'a,b' }, 'c'), false)
  const env = makeEnv({ BRIDGE_ALLOWED_WORKSPACES: '' }); const key = await claim(env)
  assert.equal((await post(env, key, env_({ consentimento: true }, 'evt_p1_ws'))).status, 403)
})

test('P1 SSRF: hosts privados/metadata e allowlist de destino (DNS rebinding)', () => {
  for (const h of ['127.0.0.1', '10.0.0.5', '172.16.0.1', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1',
    'metadata.google.internal', 'algo.local', 'algo.internal', 'localhost']) {
    assert.equal(isPrivateHost(h), true, h)
  }
  assert.equal(isPrivateHost('mova-connect.jotav031501.workers.dev'), false)
  assert.equal(validateDestinationUrl('https://169.254.169.254/').ok, false)
  assert.equal(validateDestinationUrl('https://exemplo.com@evil.com/').ok, false)
  // Dev sem allowlist: host público qualquer é recusado (rebinding não prova nada).
  assert.equal(isDestinationHostAllowed({ BRIDGE_ENVIRONMENT: 'dev' }, 'destino.exemplo.com'), false)
  assert.equal(isDestinationHostAllowed({ BRIDGE_ENVIRONMENT: 'dev' }, 'mova-connect-bridge-dev.jotav031501.workers.dev'), true)
  assert.equal(isDestinationHostAllowed(
    { BRIDGE_ENVIRONMENT: 'dev', BRIDGE_ALLOWED_DESTINATION_HOSTS: '*.exemplo.com' }, 'api.exemplo.com'), true)
  assert.equal(isDestinationHostAllowed(
    { BRIDGE_ALLOWED_DESTINATION_HOSTS: 'api.exemplo.com' }, 'outro.exemplo.com'), false)
})

test('P1 entrega recusa destino fora da allowlist e 3xx não é seguido', async () => {
  const env = makeEnv({ BRIDGE_ENVIRONMENT: 'dev' }); const key = await claim(env)
  await post(env, key, env_({ consentimento: true }, 'evt_p1_ssrf'))
  env.DEV_DESTINATION_URL_CONNECT = 'https://destino.exemplo.com'
  let called = 0
  const row = env.DB._db.prepare('SELECT * FROM outbox').get()
  assert.equal(await attemptDelivery(env, row, async () => { called++; return new Response('ok') }), 'falhou')
  assert.equal(called, 0)
  // Redirect: destino permitido responde 302 -> falha permanente, sem seguir.
  const env2 = makeEnv(); const key2 = await claim(env2)
  await post(env2, key2, env_({ consentimento: true }, 'evt_p1_redir'))
  env2.DEV_DESTINATION_URL_CONNECT = 'https://mova-connect-bridge-dev.jotav031501.workers.dev'
  env2.CONNECT_DEV_SERVICE = { async fetch() { return new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/' } }) } }
  const row2 = env2.DB._db.prepare('SELECT * FROM outbox').get()
  assert.equal(await attemptDelivery(env2, row2), 'falhou')
})

test('P1 rate limit conta no D1 (compartilhado entre isolates), sem IP em claro', async () => {
  const env = makeEnv(); await claim(env)
  const req = () => new Request('https://bridge.test/health', { headers: { 'cf-connecting-ip': '203.0.113.9' } })
  assert.equal(await checkRateLimit(env, req(), 'teste', 2), false)
  assert.equal(await checkRateLimit(env, req(), 'teste', 2), false)
  assert.equal(await checkRateLimit(env, req(), 'teste', 2), true)
  const row = env.DB._db.prepare("SELECT * FROM rate_limits WHERE bucket='teste'").get()
  assert.equal(row.count, 3)
  assert.ok(!JSON.stringify(row).includes('203.0.113.9'))
})

test('P1 retenção dry-run conta sem apagar; execução preserva fila viva', async () => {
  const env = makeEnv(); const key = await claim(env)
  await post(env, key, env_({ consentimento: true }, 'evt_p1_ret'))
  const old = new Date(Date.now() - 30 * 86400000).toISOString()
  env.DB._db.prepare('UPDATE events SET received_at=?').run(old)
  env.DB._db.prepare("UPDATE outbox SET status='falhou', updated_at=?").run(old)
  const dry = await purgeExpired(env, new Date(), { dryRun: true })
  assert.equal(dry.deletedEvents, 1); assert.equal(dry.dryRun, true)
  assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM events').get().n, 1)
  const real = await purgeExpired(env)
  assert.equal(real.deletedEvents, 1)
  assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM events').get().n, 0)
})

test('P1 reexecução de falha da outbox pelo endpoint admin', async () => {
  const env = makeEnv(); const key = await claim(env)
  const body = await (await post(env, key, env_({ consentimento: true }, 'evt_p1_retry'))).json()
  env.DB._db.prepare("UPDATE outbox SET status='falhou', attempts=5").run()
  env.DEV_DESTINATION_URL_CONNECT = 'https://mova-connect-bridge-dev.jotav031501.workers.dev'
  let received = 0
  env.CONNECT_DEV_SERVICE = { async fetch() { received++; return new Response('{"ok":true}', { status: 202 }) } }
  const res = await worker.fetch(new Request(`https://bridge.test/outbox/${body.outbox.id}/retry`, {
    method: 'POST', headers: { authorization: `Bearer ${key}` },
  }), env)
  assert.equal(res.status, 200)
  assert.equal((await res.json()).status, 'confirmada')
  assert.equal(received, 1)
})
