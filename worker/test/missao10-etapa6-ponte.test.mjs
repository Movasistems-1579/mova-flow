// Etapa 6 — isolamento Alfa/Beta/Gama ponta a ponta na Ponte candidata,
// em D1 descartável local. Não toca a Ponte publicada 0.15.1.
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
async function seed(env, workspaceId, userId, role, token, expiresInMs = 3600_000) {
  const now = new Date().toISOString()
  await env.DB.prepare('INSERT OR IGNORE INTO mw_workspaces(id,name,slug,owner_id,plan,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
    .bind(workspaceId, workspaceId, workspaceId, userId, 'profissional', now, now).run()
  await env.DB.prepare('INSERT OR REPLACE INTO mw_members(workspace_id,user_id,role,invited_at) VALUES(?,?,?,?)')
    .bind(workspaceId, userId, role, now).run()
  await env.DB.prepare('INSERT INTO mw_sessions(id,workspace_id,user_id,token_sha256,expires_at,created_at) VALUES(?,?,?,?,?,?)')
    .bind(`sess_${workspaceId}_${userId}`, workspaceId, userId, await sha(token),
      new Date(Date.now() + expiresInMs).toISOString(), now).run()
}
const req = (path, token, init = {}) => new Request(`https://bridge.test${path}`, {
  ...init, headers: { 'content-type': 'application/json', cookie: `mova_flow_session=${token}`, ...(init.headers || {}) },
})
const rule = (id) => ({ id, name: id, enabled: true, eventType: 'orcamento.aprovado',
  conditionPath: '', conditionOperator: 'gte', conditionValueText: '', actionId: 'connect.enviar_mensagem' })

test('Etapa 6: Alfa/Beta/Gama isolados em regras, config, eventos e outbox', async () => {
  const env = { DB: fakeD1(), BRIDGE_MASTER_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    BRIDGE_ALLOWED_WORKSPACES: 'alfa,beta,gama', BRIDGE_ALLOWED_DESTINATION_HOSTS: 'destino.exemplo.com' }
  await worker.fetch(new Request('https://bridge.test/health'), env)
  for (const ws of ['alfa', 'beta', 'gama']) await seed(env, ws, `dono-${ws}`, 'owner', `sessao-${ws}`)
  await seed(env, 'gama', 'leitor-gama', 'viewer', 'sessao-leitor-gama')
  await seed(env, 'alfa', 'expirado-alfa', 'owner', 'sessao-expirada', -1000)

  const now = new Date().toISOString()
  for (const ws of ['alfa', 'beta', 'gama']) {
    await env.DB.prepare('INSERT INTO events(id,external_id,workspace_id,type,source,status,payload_json,test,received_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(`evt_${ws}`, `ext_${ws}`, ws, 'orcamento.aprovado', 'gestao', 'processado', '{}', 1, now).run()
    await env.DB.prepare('INSERT INTO outbox(id,action_id,destination,workspace_id,data_json,status,test,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(`out_${ws}`, 'connect.enviar_mensagem', 'connect', ws, '{}', 'aguardando_destino', 1, now, now).run()
  }
  for (const ws of ['alfa', 'beta', 'gama']) {
    const res = await worker.fetch(req('/rules', `sessao-${ws}`,
      { method: 'PUT', body: JSON.stringify({ rules: [rule(`regra_${ws}`)] }) }), env)
    assert.equal(res.status, 200, `PUT /rules ${ws}`)
    const cfg = await worker.fetch(req('/config', `sessao-${ws}`, { method: 'PUT', body: JSON.stringify({
      connect: { destinationUrl: 'https://destino.exemplo.com', destinationSecret: `segredo-${ws}` },
    }) }), env)
    assert.equal(cfg.status, 200, `PUT /config ${ws}`)
  }
  for (const ws of ['alfa', 'beta', 'gama']) {
    const rules = await (await worker.fetch(req('/rules', `sessao-${ws}`), env)).json()
    assert.equal(rules.workspaceId, ws)
    assert.deepEqual(rules.rules.filter((r) => r.id.startsWith('regra_')).map((r) => r.id), [`regra_${ws}`])
    const config = await (await worker.fetch(req('/config', `sessao-${ws}`), env)).json()
    assert.equal(config.config.connect.destinationSecretConfigured, true)
    assert.ok(!JSON.stringify(config).includes(`segredo-${ws}`))
    const events = await (await worker.fetch(req('/events', `sessao-${ws}`), env)).json()
    assert.deepEqual(events.events.map((e) => e.id), [`evt_${ws}`])
    assert.ok(events.events.every((e) => e.workspaceId === ws))
    const outbox = await (await worker.fetch(req('/outbox', `sessao-${ws}`), env)).json()
    assert.deepEqual(outbox.outbox.map((o) => o.id), [`out_${ws}`])
    assert.ok(outbox.outbox.every((o) => o.workspaceId === ws))
    // Pedir outra empresa por parâmetro é recusado, mesmo sendo dono da sua.
    const other = ws === 'alfa' ? 'beta' : 'alfa'
    assert.equal((await worker.fetch(req(`/events?workspaceId=${other}`, `sessao-${ws}`), env)).status, 403)
    assert.equal((await worker.fetch(req(`/outbox?workspaceId=${other}`, `sessao-${ws}`), env)).status, 403)
  }
  // Leitor de Gama não administra; sessão expirada e sem sessão são recusadas.
  assert.equal((await worker.fetch(req('/config', 'sessao-leitor-gama'), env)).status, 403)
  assert.equal((await worker.fetch(req('/rules', 'sessao-leitor-gama',
    { method: 'PUT', body: '{"rules":[]}' }), env)).status, 403)
  assert.equal((await worker.fetch(req('/rules', 'sessao-expirada'), env)).status, 401)
  assert.equal((await worker.fetch(new Request('https://bridge.test/rules'), env)).status, 401)
  // Regra de Gama sobrevive às tentativas do leitor.
  const gamaRules = await (await worker.fetch(req('/rules', 'sessao-gama'), env)).json()
  assert.ok(gamaRules.rules.some((r) => r.id === 'regra_gama'))
})
