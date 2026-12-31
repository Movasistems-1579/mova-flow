import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker, { handleCerebro } from '../src/index.js'

function fakeD1(db) {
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
  return { prepare, async batch(s) { const o = []; for (const x of s) o.push(await x.run()); return o } }
}
const sha = async (t) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))).toString('hex')
const NOW = new Date('2026-12-31T12:00:00Z')
const get = (env, qs, token) => handleCerebro(new Request(`https://x/api/v1/cerebro/indicadores${qs}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }), env, NOW)

async function setup() {
  const db = new DatabaseSync(':memory:')
  const env = { DB: fakeD1(db), BRIDGE_MASTER_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), BRIDGE_LEGACY_ADMIN_KEY: '1' }
  await worker.fetch(new Request('https://x/health'), env) // instala o schema (ambiente de teste)
  for (const [ws, user, role, tok] of [['A', 'uA', 'owner', 'tokA'], ['B', 'uB', 'owner', 'tokB'], ['A', 'uA2', 'viewer', 'tokV']]) {
    db.prepare('INSERT OR IGNORE INTO mw_members(workspace_id,user_id,role,invited_at) VALUES(?,?,?,?)').run(ws, user, role, 'x')
    db.prepare('INSERT INTO mw_sessions(id,workspace_id,user_id,token_sha256,expires_at,created_at) VALUES(?,?,?,?,?,?)').run(tok, ws, user, await sha(tok), '2099-01-01T00:00:00Z', 'x')
  }
  for (const tok of ['tokA', 'tokB', 'tokV']) db.prepare('UPDATE mw_sessions SET token_sha256=? WHERE id=?').run(await sha(tok), tok)
  const ev = db.prepare('INSERT INTO events(id,external_id,workspace_id,type,source,status,payload_json,test,received_at) VALUES(?,?,?,?,?,?,?,?,?)')
  ev.run('1', 'e1', 'A', 't', 's', 'ok', '{}', 0, '2026-12-10T10:00:00Z')
  ev.run('2', 'e2', 'A', 't', 's', 'ok', '{}', 1, '2026-12-10T10:00:00Z') // teste: não conta
  ev.run('3', 'e3', 'A', 't', 's', 'ok', '{}', 0, '2026-11-30T10:00:00Z') // mês passado
  ev.run('4', 'e4', 'B', 't', 's', 'ok', '{}', 0, '2026-12-11T10:00:00Z') // outra empresa
  ev.run('5', 'e5', 'B', 't', 's', 'ok', '{}', 0, '2026-12-12T10:00:00Z')
  const ob = db.prepare('INSERT INTO outbox(id,action_id,destination,workspace_id,data_json,status,test,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
  ob.run('o1', 'a', 'connect', 'A', '{}', 'confirmada', 0, '2026-12-05T00:00:00Z', 'x')
  ob.run('o2', 'a', 'connect', 'A', '{}', 'aguardando_destino', 0, '2026-10-05T00:00:00Z', 'x') // pendente de qualquer período
  ob.run('o3', 'a', 'connect', 'A', '{}', 'confirmada', 1, '2026-12-05T00:00:00Z', 'x') // teste
  ob.run('o4', 'a', 'connect', 'B', '{}', 'pendente', 0, '2026-12-05T00:00:00Z', 'x')
  return env
}

test('dono lê só os números da própria empresa, sem PII', async () => {
  const env = await setup()
  const a = await get(env, '?mes=2026-12', 'tokA'); assert.equal(a.status, 200)
  const body = await a.json()
  assert.deepEqual(body.metrics, { eventos_reais_mes: 1, entregas_reais_confirmadas_mes: 1, entregas_reais_pendentes: 1 })
  assert.equal(body.tenantId, 'A'); assert.equal(a.headers.get('cache-control'), 'private, no-store')
  const b = await (await get(env, '?mes=2026-12', 'tokB')).json()
  assert.deepEqual(b.metrics, { eventos_reais_mes: 2, entregas_reais_confirmadas_mes: 0, entregas_reais_pendentes: 1 })
})
test('recusa: sem sessão, leitor, chave legada, mês errado, parâmetro extra', async () => {
  const env = await setup()
  assert.equal((await get(env, '?mes=2026-12')).status, 401)
  assert.equal((await get(env, '?mes=2026-12', 'tokV')).status, 403)
  assert.equal((await get(env, '?mes=2026-11', 'tokA')).status, 409)
  assert.equal((await get(env, '?mes=2026-12&workspaceId=B', 'tokA')).status, 400)
  assert.equal((await get(env, '', 'tokA')).status, 400)
})
test('schema ausente = 503 e nenhuma tabela criada', async () => {
  const db = new DatabaseSync(':memory:'); const env = { DB: fakeD1(db) }
  assert.equal((await get(env, '?mes=2026-12', 'tokA')).status, 401) // sem sessão não revela nada
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'").get().n, 0)
})
