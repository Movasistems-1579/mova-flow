// Origem explícita (Missão 4): envelope validado é o único responsável.
// Fecha o FAIL da Missão 3 (origem LGPD derivada do prefixo `gestao_` do id):
// id sem prefixo atravessa com origem injetada; divergência declarada rejeita.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker, {
  applyValidatedOrigin, attemptDelivery, hasCommunicationBasis,
  minimizePayload, validateEnvelope,
} from '../src/index.js'

const fixture = JSON.parse(readFileSync(
  new URL('../../docs/contrato/ponte-connect-fixture.json', import.meta.url), 'utf8'))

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
  return { prepare, async batch(stmts) { const o = []; for (const s of stmts) o.push(await s.run()); return o } }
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
const postTest = (env, key, source, body) => worker.fetch(
  new Request(`https://bridge.test/webhooks/${source}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-mova-test': '1' },
    body: JSON.stringify(body),
  }), env)
const envelope = (id, data) => ({
  version: 1, id, type: 'orcamento.aprovado', source: 'gestao',
  workspaceId: 'empresa_teste', occurredAt: new Date().toISOString(),
  data: { ...data, test: true }, simulated: true,
})
const LGPD_OK = {
  cliente: 'Cliente Ficticio', orcamento: 'ORC-FICT-001', valor: 8500,
  base_legal: 'execucao_contrato', finalidade: 'confirmacao_orcamento_aprovado',
  modelo: 'orcamento_aprovado',
}

test('fixture canonica v3 (Missao 8.1): casos de envelope/origem', () => {
  assert.equal(fixture.versao, 3)
  assert.equal(fixture.casos_envelope_origem.length, 9)
  for (const caso of fixture.casos_envelope_origem) {
    const env = { occurredAt: new Date().toISOString(), ...caso.envelope }
    const v = validateEnvelope(env, env.source)
    assert.equal(v.ok, caso.esperado.ok, `${caso.nome}: ${v.errors?.join(' ')}`)
    if (!v.ok) continue
    const data = applyValidatedOrigin(minimizePayload(v.envelope.data), v.envelope.source)
    assert.equal(data.origem, caso.esperado.origem_injetada, caso.nome)
    if (caso.esperado.origem_consentimento) {
      assert.equal(data.origem_consentimento, caso.esperado.origem_consentimento, caso.nome)
    }
    if (caso.esperado.bloqueia_comunicacao || caso.esperado.descadastrado) {
      assert.equal(data.descadastrado, true, caso.nome)
      assert.equal(hasCommunicationBasis(data), false, caso.nome)
    }
  }
})

test('ponta a ponta: id SEM gestao_ roteia com origem gestao injetada (evento + ação)', async () => {
  const env = makeEnv(); const key = await claim(env)
  const res = await postTest(env, key, 'gestao', envelope('orc-aprovado-0001', LGPD_OK))
  assert.equal(res.status, 202)
  const body = await res.json()
  assert.equal(body.event.payload.origem, 'gestao')
  assert.equal(body.outbox.data.origem, 'gestao')
  assert.equal(body.outbox.data.evento.origem, 'gestao')
  assert.equal(body.outbox.data.evento.base_legal, 'execucao_contrato')
  // Idempotência preservada com o mesmo id livre.
  const dup = await (await postTest(env, key, 'gestao', envelope('orc-aprovado-0001', LGPD_OK))).json()
  assert.equal(dup.duplicate, true)
})

test('spoofing: data.origem divergente rejeita 400 e não cria ação', async () => {
  const env = makeEnv(); const key = await claim(env)
  const res = await postTest(env, key, 'gestao',
    envelope('evt-spoof', { ...LGPD_OK, origem: 'connect' }))
  assert.equal(res.status, 400)
  const body = await res.json()
  assert.match(body.error, /origem validada do envelope/)
  const outbox = await (await worker.fetch(new Request('https://bridge.test/outbox', {
    headers: { authorization: `Bearer ${key}` },
  }), env)).json()
  assert.equal(outbox.outbox.length, 0)
})

test('descadastrado com id sem prefixo bloqueia já com origem injetada', async () => {
  const env = makeEnv(); const key = await claim(env)
  const res = await postTest(env, key, 'gestao',
    envelope('orc-0009', { ...LGPD_OK, descadastrado: true }))
  const body = await res.json()
  assert.equal(body.blocked, true)
  assert.equal(body.event.payload.origem, 'gestao')
  assert.equal(body.event.payload.descadastrado, true)
})

test('retry legado: outbox sem origem recebe a do evento registrado na entrega', async () => {
  const env = makeEnv()
  const key = await claim(env)
  const res = await postTest(env, key, 'gestao', envelope('legado-1', LGPD_OK))
  assert.equal(res.status, 202)
  // Destino dev só depois do POST: a entrega inicial fica aguardando e
  // nenhuma chamada de rede real acontece neste teste.
  env.BRIDGE_ENVIRONMENT = 'dev'
  env.BRIDGE_ALLOWED_DESTINATION_HOSTS = 'destino.exemplo.com'
  env.DEV_DESTINATION_URL_CONNECT = 'https://destino.exemplo.com'
  // Simula ação gravada antes da Missão 4: apaga a origem do data_json.
  const row = await env.DB.prepare('SELECT * FROM outbox').first()
  const data = JSON.parse(row.data_json)
  delete data.origem; delete data.evento.origem
  await env.DB.prepare("UPDATE outbox SET data_json=?, status='aguardando_retry' WHERE id=?")
    .bind(JSON.stringify(data), row.id).run()
  let delivered = null
  const fresh = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(row.id).first()
  const status = await attemptDelivery(env, fresh, async (url, init) => {
    delivered = JSON.parse(init.body)
    return new Response('{}', { status: 200 })
  })
  assert.equal(status, 'confirmada')
  assert.equal(delivered.causedByEventId, 'legado-1')
  assert.equal(delivered.causedBySource, 'gestao')
  assert.equal(delivered.data.origem, 'gestao')
  assert.equal(delivered.data.evento.origem, 'gestao')
})

test('email opcional passa ao Connect mas não aparece no retorno nem na auditoria',async()=>{
 const env=makeEnv(); const key=await claim(env)
 const res=await postTest(env,key,'gestao',envelope('orc-email-0001',{...LGPD_OK,cliente_email:'cliente@example.invalid'}))
 assert.equal(res.status,202);const b=await res.json()
 assert.equal(b.event.payload.cliente_email,undefined);assert.equal(b.outbox.data.evento.cliente_email,undefined)
 env.BRIDGE_ENVIRONMENT='dev';env.BRIDGE_ALLOWED_DESTINATION_HOSTS='destino.exemplo.com';env.DEV_DESTINATION_URL_CONNECT='https://destino.exemplo.com'
 const row=await env.DB.prepare('SELECT * FROM outbox').first()
 assert.equal(JSON.parse(row.data_json).evento.cliente_email,'cliente@example.invalid')
 let sent;const status=await attemptDelivery(env,row,async(url,init)=>{sent=JSON.parse(init.body);return new Response('{}',{status:200})})
 assert.equal(status,'confirmada');assert.equal(sent.data.evento.cliente_email,'cliente@example.invalid')
 const audit=await(await worker.fetch(new Request('https://bridge.test/events',{headers:{authorization:`Bearer ${key}`}}),env)).json()
 assert.equal(audit.events[0].payload.cliente_email,undefined)
})
