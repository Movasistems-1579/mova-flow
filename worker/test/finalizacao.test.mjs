// Homologação local da finalização: auth/permissões, workspace, LGPD,
// minimização, claim atômico, duplicidade concorrente, retenção, health.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker, { attemptDelivery, hasCommunicationBasis, minimizePayload, purgeExpired, validateEnvelope } from '../src/index.js'

function fakeD1() {
  const db = new DatabaseSync(':memory:')
  const prepare = (sql) => {
    let params = []
    const stmt = {
      bind(...args) { params = args; return stmt },
      async run() { const i = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(i.changes) } } },
      async first() { return db.prepare(sql).get(...params) || null },
      async all() { return { results: db.prepare(sql).all(...params) } },
    }
    return stmt
  }
  return { prepare, _db: db, async batch(stmts) { const o = []; for (const s of stmts) o.push(await s.run()); return o } }
}
const makeEnv = (extra = {}) => ({ DB: fakeD1(), BRIDGE_MASTER_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), BRIDGE_ALLOWED_WORKSPACES: 'empresa_teste,movescolar,jcs,dev-test', BRIDGE_LEGACY_ADMIN_KEY: '1', ...extra })
async function sha256Hex(t) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
async function claim(env, key = 'chave-local-finalizacao') {
  const res = await worker.fetch(new Request('https://bridge.test/setup/claim', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ keyHash: await sha256Hex(key) }),
  }), env)
  assert.equal(res.status, 200); return key
}
const envelope = (data, id, workspaceId = 'empresa_teste') => ({
  version: 1, id, type: 'orcamento.aprovado', source: 'gestao', workspaceId,
  occurredAt: new Date().toISOString(), data: { ...data, test: true }, simulated: true,
})
const post = (env, key, body) => worker.fetch(new Request('https://bridge.test/webhooks/gestao', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-mova-test': '1' },
  body: JSON.stringify(body),
}), env)

test('claim é atômico: segunda ativação é recusada; admin sem chave é 401', async () => {
  const env = makeEnv(); await claim(env)
  const again = await worker.fetch(new Request('https://bridge.test/setup/claim', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ keyHash: await sha256Hex('outra-chave') }),
  }), env)
  assert.equal(again.status, 409)
  assert.equal((await worker.fetch(new Request('https://bridge.test/events'), env)).status, 401)
  assert.equal((await worker.fetch(new Request('https://bridge.test/config'), env)).status, 401)
})

test('health público é mínimo; detalhe só com chave', async () => {
  const env = makeEnv(); const key = await claim(env)
  const pub = await (await worker.fetch(new Request('https://bridge.test/health'), env)).json()
  assert.equal(pub.ok, true); assert.equal(pub.counters, undefined); assert.equal(pub.destinationsConfigured, undefined)
  const priv = await (await worker.fetch(new Request('https://bridge.test/health', { headers: { authorization: `Bearer ${key}` } }), env)).json()
  assert.equal(typeof priv.counters.events, 'number')
})

test('workspace: formato validado e allowlist barra outra empresa', async () => {
  assert.equal(validateEnvelope(envelope({}, 'e1', 'empresa com espaço'), 'gestao').ok, false)
  const env = makeEnv({ BRIDGE_ALLOWED_WORKSPACES: 'movescolar,jcs' }); const key = await claim(env)
  const res = await post(env, key, envelope({ consentimento: true }, 'evt_ws_1', 'outra_empresa'))
  assert.equal(res.status, 403)
  const ok = await post(env, key, envelope({ consentimento: true }, 'evt_ws_2', 'movescolar'))
  assert.equal(ok.status, 202)
})

test('LGPD: base inventada/vazia bloqueia; execução de contrato + finalidade passa', async () => {
  assert.equal(hasCommunicationBasis({ base_legal: 'porque sim', finalidade: 'avisar' }), false)
  assert.equal(hasCommunicationBasis({ base_legal: '', finalidade: 'avisar cliente' }), false)
  assert.equal(hasCommunicationBasis({ base_legal: 'execução de contrato' }), false)
  assert.equal(hasCommunicationBasis({ base_legal: 'execução de contrato', finalidade: 'confirmar orçamento aprovado' }), true)
  const env = makeEnv(); const key = await claim(env)
  const blocked = await (await post(env, key, envelope({ base_legal: 'qualquer', finalidade: 'x y z' }, 'evt_lgpd_1'))).json()
  assert.equal(blocked.blocked, true)
  const ok = await (await post(env, key, envelope({ base_legal: 'execução de contrato', finalidade: 'confirmar orçamento aprovado' }, 'evt_lgpd_2'))).json()
  assert.equal(ok.outbox.actionId, 'connect.enviar_mensagem')
})

test('minimização: contato/documento/endereço não gravam nem atravessam', async () => {
  const clean = minimizePayload({ cliente: 'A', email: 'a@b.c', telefone: '123', cpf: '000', endereco: { rua: 'x' }, valor: 10, segredo: 'y' })
  assert.deepEqual(clean, { cliente: 'A', valor: 10 })
  const env = makeEnv(); const key = await claim(env)
  const body = await (await post(env, key, envelope({ cliente: 'Teste', email: 'a@b.c', consentimento: true }, 'evt_min_1'))).json()
  assert.equal(body.event.payload.email, undefined)
  assert.equal(body.outbox.data.evento.email, undefined)
})

test('duplicidade concorrente gera uma só ação', async () => {
  const env = makeEnv(); const key = await claim(env)
  const ev = envelope({ consentimento: true }, 'evt_dup_concorrente')
  const [a, b] = await Promise.all([post(env, key, ev), post(env, key, ev)])
  const bodies = [await a.json(), await b.json()]
  assert.equal(bodies.filter((x) => x.duplicate).length, 1)
  const outbox = await (await worker.fetch(new Request('https://bridge.test/outbox', { headers: { authorization: `Bearer ${key}` } }), env)).json()
  assert.equal(outbox.outbox.length, 1)
})

test('claim atômico de entrega: duas entregas simultâneas, destino recebe uma', async () => {
  const env = makeEnv(); const key = await claim(env)
  await post(env, key, envelope({ consentimento: true }, 'evt_claim_1'))
  const row = env.DB._db.prepare('SELECT * FROM outbox').get()
  let received = 0
  env.DEV_DESTINATION_URL_CONNECT = 'https://mova-connect-bridge-dev.jotav031501.workers.dev'
  env.CONNECT_DEV_SERVICE = { async fetch() { received++; await new Promise((r) => setTimeout(r, 30)); return new Response('{"ok":true}', { status: 202 }) } }
  const results = await Promise.all([attemptDelivery(env, row), attemptDelivery(env, row)])
  assert.equal(received, 1)
  assert.ok(results.includes('confirmada') && results.includes('em_entrega'))
})

test('retenção apaga terminal/teste vencido e preserva fila viva', async () => {
  const env = makeEnv({ BRIDGE_RETENTION_DAYS: '90', BRIDGE_TEST_RETENTION_DAYS: '7' })
  const key = await claim(env)
  await post(env, key, envelope({ consentimento: true }, 'evt_ret_1'))
  const old = new Date(Date.now() - 30 * 86400000).toISOString()
  env.DB._db.prepare('UPDATE events SET received_at=?').run(old)
  env.DB._db.prepare("UPDATE outbox SET status='aguardando_destino', updated_at=?").run(old)
  const purged = await purgeExpired(env)
  assert.equal(purged.deletedEvents, 1)
  // aguardando_destino de teste vencido sai; pendente real nunca sai (abaixo)
  env.DB._db.prepare("INSERT INTO outbox(id,action_id,destination,workspace_id,data_json,status,test,created_at,updated_at) VALUES('act_viva','connect.enviar_mensagem','connect','empresa_teste','{}','pendente',0,?,?)").run(old, old)
  await purgeExpired(env)
  assert.equal(env.DB._db.prepare("SELECT COUNT(*) n FROM outbox WHERE id='act_viva'").get().n, 1)
})

test('config recusa destino privado/metadata (SSRF)', async () => {
  const env = makeEnv(); const key = await claim(env)
  for (const url of ['https://169.254.169.254/latest', 'https://metadata.google.internal/', 'http://exemplo.com', 'https://user:pass@exemplo.com',
    'https://[::1]', 'https://[::]', 'https://[fe80::1]', 'https://[fd00::1]', 'https://[::ffff:127.0.0.1]']) {
    const res = await worker.fetch(new Request('https://bridge.test/config', {
      method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ connect: { destinationUrl: url } }),
    }), env)
    assert.equal(res.status, 400, url)
  }
})
