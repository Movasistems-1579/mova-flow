import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker from '../src/index.js'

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
  return { prepare, async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out } }
}
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('')
async function seed(env, workspaceId, userId, role, token) {
  const now = new Date().toISOString()
  await env.DB.prepare('INSERT OR IGNORE INTO mw_workspaces(id,name,slug,owner_id,plan,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
    .bind(workspaceId, workspaceId, workspaceId, userId, 'profissional', now, now).run()
  await env.DB.prepare('INSERT OR REPLACE INTO mw_members(workspace_id,user_id,role,invited_at) VALUES(?,?,?,?)')
    .bind(workspaceId, userId, role, now).run()
  await env.DB.prepare('INSERT INTO mw_sessions(id,workspace_id,user_id,token_sha256,expires_at,created_at) VALUES(?,?,?,?,?,?)')
    .bind(`sess_${workspaceId}_${userId}`, workspaceId, userId, await sha(token),
      new Date(Date.now() + 3600_000).toISOString(), now).run()
}
const req = (path, token, init = {}) => new Request(`https://bridge.test${path}`, {
  ...init, headers: { 'content-type': 'application/json', cookie: `mova_flow_session=${token}`, ...(init.headers || {}) },
})

test('Missão 10: sessão por empresa isola regras, config e eventos; legado desligado', async () => {
  const env = { DB: fakeD1(), BRIDGE_MASTER_KEY: Buffer.from(new Uint8Array(32).fill(9)).toString('base64'),
    BRIDGE_ALLOWED_WORKSPACES: 'alfa,beta', BRIDGE_ALLOWED_DESTINATION_HOSTS: 'destino.exemplo.com' }
  await worker.fetch(new Request('https://bridge.test/health'), env) // cria schema dev
  await seed(env, 'alfa', 'dono-alfa', 'owner', 'sessao-alfa')
  await seed(env, 'beta', 'dono-beta', 'owner', 'sessao-beta')
  await seed(env, 'alfa', 'leitor-alfa', 'viewer', 'sessao-leitor')

  const claim = await worker.fetch(new Request('https://bridge.test/setup/claim', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ keyHash: await sha('chave-legada') }),
  }), env)
  assert.equal(claim.status, 403)

  const rule = { id: 'regra_alfa', name: 'Alfa', enabled: true, eventType: 'orcamento.aprovado',
    conditionPath: '', conditionOperator: 'gte', conditionValueText: '', actionId: 'connect.enviar_mensagem' }
  let res = await worker.fetch(req('/rules', 'sessao-alfa', { method: 'PUT', body: JSON.stringify({ rules: [rule] }) }), env)
  assert.equal(res.status, 200)
  const betaRules = await (await worker.fetch(req('/rules', 'sessao-beta'), env)).json()
  assert.ok(!betaRules.rules.some((r) => r.id === 'regra_alfa'))
  assert.equal(betaRules.workspaceId, 'beta')

  res = await worker.fetch(req('/config', 'sessao-alfa', { method: 'PUT', body: JSON.stringify({
    connect: { destinationUrl: 'https://destino.exemplo.com', destinationSecret: 'segredo-alfa' },
  }) }), env)
  assert.equal(res.status, 200)
  const alfaConfig = await (await worker.fetch(req('/config', 'sessao-alfa'), env)).json()
  const betaConfig = await (await worker.fetch(req('/config', 'sessao-beta'), env)).json()
  assert.equal(alfaConfig.config.connect.destinationSecretConfigured, true)
  assert.equal(betaConfig.config.connect.destinationUrl, '')
  assert.ok(!JSON.stringify(alfaConfig).includes('segredo-alfa'))

  assert.equal((await worker.fetch(req('/config', 'sessao-leitor'), env)).status, 403)
  assert.equal((await worker.fetch(req('/rules', 'sessao-leitor', { method: 'PUT', body: '{"rules":[]}' }), env)).status, 403)
  assert.equal((await worker.fetch(req('/events?workspaceId=beta', 'sessao-alfa'), env)).status, 403)
  const health = await (await worker.fetch(req('/health', 'sessao-alfa'), env)).json()
  assert.equal(health.workspaceId, 'alfa'); assert.equal(health.authenticated, true)
})
