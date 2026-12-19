import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker, { signPayload, validateEnvelope, verifySignature } from '../src/index.js'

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
  return {
    prepare,
    async batch(statements) {
      const out = []
      for (const s of statements) out.push(await s.run())
      return out
    },
  }
}

function makeEnv() {
  return {
    DB: fakeD1(),
    // Chave mestra só de teste local, gerada para este arquivo.
    BRIDGE_MASTER_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    BRIDGE_ALLOWED_WORKSPACES: 'empresa_teste,movescolar,jcs,dev-test', BRIDGE_LEGACY_ADMIN_KEY: '1',
  }
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function claim(env, key = 'chave-de-teste-local') {
  const res = await worker.fetch(new Request('https://bridge.test/setup/claim', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://mova-flow.pages.dev' },
    body: JSON.stringify({ keyHash: await sha256Hex(key) }),
  }), env)
  assert.equal(res.status, 200)
  return key
}

function envelope(type, source, data, id) {
  return {
    version: 1, id, type, source, workspaceId: 'empresa_teste',
    occurredAt: new Date().toISOString(), data: { ...data, test: true }, simulated: true,
  }
}

async function postTest(env, key, source, body) {
  return worker.fetch(new Request(`https://bridge.test/webhooks/${source}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', origin: 'https://mova-flow.pages.dev',
      authorization: `Bearer ${key}`, 'x-mova-test': '1',
    },
    body: JSON.stringify(body),
  }), env)
}

test('envelope válido e inválido', () => {
  assert.equal(validateEnvelope(envelope('orcamento.aprovado', 'gestao', {}, 'e1'), 'gestao').ok, true)
  assert.equal(validateEnvelope({ version: 9 }, 'gestao').ok, false)
  assert.equal(validateEnvelope(envelope('contato.novo_lead', 'connect', {}, 'e2'), 'gestao').ok, false)
})

test('assinatura HMAC válida, adulterada e velha', async () => {
  const ts = Math.floor(Date.now() / 1000)
  const sig = await signPayload('segredo-teste', ts, '{"a":1}')
  assert.equal((await verifySignature('segredo-teste', ts, '{"a":1}', sig)).ok, true)
  assert.equal((await verifySignature('segredo-teste', ts, '{"a":2}', sig)).ok, false)
  assert.equal((await verifySignature('segredo-teste', ts - 1000, '{"a":1}', sig)).ok, false)
})

test('ponte ponta a ponta: Gestão→Connect, Connect→Gestão, duplicado e consentimento', async () => {
  const env = makeEnv()
  const key = await claim(env)

  const health = await (await worker.fetch(new Request('https://bridge.test/health', { headers: { authorization: `Bearer ${key}` } }), env)).json()
  assert.equal(health.ok, true)
  assert.equal(health.counters.rules, 7)

  const approved = envelope('orcamento.aprovado', 'gestao',
    { cliente: 'Cliente Teste', orcamento: 'ORC-TESTE', valor: 100, consentimento: true }, 'evt_teste_gestao_1')
  let res = await postTest(env, key, 'gestao', approved)
  assert.equal(res.status, 202)
  let body = await res.json()
  assert.equal(body.event.status, 'roteado')
  assert.equal(body.outbox.actionId, 'connect.enviar_mensagem')
  assert.equal(body.outbox.status, 'aguardando_destino')
  assert.equal(body.outbox.test, true)

  res = await postTest(env, key, 'gestao', approved)
  body = await res.json()
  assert.equal(body.duplicate, true)

  const lead = envelope('contato.novo_lead', 'connect',
    { nome: 'Lead Teste', origem_consentimento: 'teste', consentimento: true }, 'evt_teste_connect_1')
  res = await postTest(env, key, 'connect', lead)
  body = await res.json()
  assert.equal(body.outbox.actionId, 'gestao.criar_orcamento_rascunho')
  assert.equal(body.outbox.destination, 'gestao')

  const noConsent = envelope('contato.novo_lead', 'connect',
    { nome: 'Sem Consentimento', origem_consentimento: 'teste', consentimento: false }, 'evt_teste_sem_consentimento')
  res = await postTest(env, key, 'connect', noConsent)
  body = await res.json()
  assert.equal(body.blocked, true)
  assert.equal(body.event.status, 'bloqueado_sem_consentimento')
  assert.equal(body.outbox, undefined)

  const events = await (await worker.fetch(new Request('https://bridge.test/events', {
    headers: { authorization: `Bearer ${key}` },
  }), env)).json()
  assert.equal(events.events.length, 3)

  const unauthenticated = await worker.fetch(new Request('https://bridge.test/events'), env)
  assert.equal(unauthenticated.status, 401)

  const purge = await (await worker.fetch(new Request('https://bridge.test/admin/test-data', {
    method: 'DELETE', headers: { authorization: `Bearer ${key}` },
  }), env)).json()
  assert.equal(purge.deletedEvents, 3)
  assert.equal(purge.deletedOutbox, 2)
})

test('webhook real sem assinatura é recusado', async () => {
  const env = makeEnv()
  await claim(env)
  const body = envelope('orcamento.aprovado', 'gestao', { consentimento: true }, 'evt_real_sem_assinatura')
  delete body.simulated
  delete body.data.test
  const res = await worker.fetch(new Request('https://bridge.test/webhooks/gestao', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), env)
  assert.equal(res.status, 401)
})

test('teste assinado atravessa só até destino dev (fallback de bindings)', async () => {
  const env = makeEnv()
  await claim(env)
  const received = []
  env.DEV_DESTINATION_URL_CONNECT = 'https://mova-connect-bridge-dev.jotav031501.workers.dev'
  env.DEV_DESTINATION_SECRET_CONNECT = 'segredo-destino-dev-teste'
  env.DEV_WEBHOOK_SECRET_GESTAO = 'segredo-webhook-dev-teste'
  env.CONNECT_DEV_SERVICE = {
    async fetch(url, init) {
      received.push({ url, body: JSON.parse(init.body), headers: init.headers })
      return new Response(JSON.stringify({ ok: true, status: 'aguardando_envio' }), { status: 202 })
    },
  }
  const body = envelope('orcamento.aprovado', 'gestao',
    { cliente: 'Cliente Teste Dev', consentimento: true }, 'evt_dev_assinado_1')
  const raw = JSON.stringify(body)
  const ts = Math.floor(Date.now() / 1000)
  const res = await worker.fetch(new Request('https://bridge.test/webhooks/gestao', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-mova-timestamp': String(ts),
      'x-mova-signature': await signPayload(env.DEV_WEBHOOK_SECRET_GESTAO, ts, raw),
    },
    body: raw,
  }), env)
  assert.equal(res.status, 202)
  const out = await res.json()
  assert.equal(out.event.status, 'executado')
  assert.equal(out.outbox.status, 'confirmada')
  assert.equal(out.outbox.test, true)
  assert.equal(received.length, 1)
  assert.equal(received[0].body.simulated, true)
  assert.equal(received[0].body.type, 'connect.enviar_mensagem')
  const check = await verifySignature(env.DEV_DESTINATION_SECRET_CONNECT,
    Number(received[0].headers['x-mova-timestamp']), JSON.stringify(received[0].body),
    received[0].headers['x-mova-signature'])
  assert.equal(check.ok, true)
  const health = await (await worker.fetch(new Request('https://bridge.test/health', { headers: { authorization: 'Bearer chave-de-teste-local' } }), env)).json()
  assert.equal(health.destinationsConfigured.connect, false)
  assert.equal(health.devDestinationsConfigured.connect, true)
  assert.equal(health.destinationsConfigured.gestao, false)
})

test('produção do Connect: real entrega ao destino PROD, teste continua no dev, segredo dev não assina real', async () => {
  const env = makeEnv()
  await claim(env)
  const receivedProd = []
  const receivedDev = []
  env.PROD_DESTINATION_URL_CONNECT = 'https://mova-connect.jotav031501.workers.dev'
  env.PROD_DESTINATION_SECRET_CONNECT = 'segredo-destino-prod-teste'
  env.PROD_WEBHOOK_SECRET_GESTAO = 'segredo-webhook-prod-teste'
  env.DEV_DESTINATION_URL_CONNECT = 'https://mova-connect-bridge-dev.jotav031501.workers.dev'
  env.DEV_DESTINATION_SECRET_CONNECT = 'segredo-destino-dev-teste'
  env.DEV_WEBHOOK_SECRET_GESTAO = 'segredo-webhook-dev-teste'
  env.CONNECT_SERVICE = {
    async fetch(url, init) {
      receivedProd.push({ url, body: JSON.parse(init.body), headers: init.headers })
      return new Response(JSON.stringify({ ok: true, status: 'aguardando_envio' }), { status: 202 })
    },
  }
  env.CONNECT_DEV_SERVICE = {
    async fetch(url, init) {
      receivedDev.push({ url, body: JSON.parse(init.body), headers: init.headers })
      return new Response(JSON.stringify({ ok: true, status: 'aguardando_envio' }), { status: 202 })
    },
  }
  async function postSigned(body, secret) {
    const raw = JSON.stringify(body)
    const ts = Math.floor(Date.now() / 1000)
    return worker.fetch(new Request('https://bridge.test/webhooks/gestao', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-mova-timestamp': String(ts),
        'x-mova-signature': await signPayload(secret, ts, raw),
      },
      body: raw,
    }), env)
  }

  const real = envelope('orcamento.aprovado', 'gestao',
    { cliente: 'Cliente Real Teste', consentimento: true }, 'evt_prod_assinado_1')
  delete real.simulated
  delete real.data.test
  let res = await postSigned(real, env.PROD_WEBHOOK_SECRET_GESTAO)
  assert.equal(res.status, 202)
  let out = await res.json()
  assert.equal(out.event.status, 'executado')
  assert.equal(out.outbox.test, false)
  assert.equal(receivedProd.length, 1)
  assert.equal(receivedProd[0].body.simulated, false)
  assert.equal(receivedDev.length, 0)

  const simulated = envelope('orcamento.aprovado', 'gestao',
    { cliente: 'Cliente Simulado', consentimento: true }, 'evt_simulado_com_prod_1')
  res = await postSigned(simulated, env.DEV_WEBHOOK_SECRET_GESTAO)
  assert.equal(res.status, 202)
  out = await res.json()
  assert.equal(out.outbox.test, true)
  assert.equal(receivedProd.length, 1)
  assert.equal(receivedDev.length, 1)
  assert.equal(receivedDev[0].body.simulated, true)

  const realWithDevSecret = envelope('orcamento.aprovado', 'gestao',
    { cliente: 'Não Deve Passar', consentimento: true }, 'evt_real_segredo_dev_1')
  delete realWithDevSecret.simulated
  delete realWithDevSecret.data.test
  res = await postSigned(realWithDevSecret, env.DEV_WEBHOOK_SECRET_GESTAO)
  assert.equal(res.status, 401)
  assert.equal(receivedProd.length, 1)

  const health = await (await worker.fetch(new Request('https://bridge.test/health', { headers: { authorization: 'Bearer chave-de-teste-local' } }), env)).json()
  assert.equal(health.version, '0.19.0-dev')
  assert.equal(health.destinationsConfigured.connect, true)
  assert.equal(health.devDestinationsConfigured.connect, true)
})
