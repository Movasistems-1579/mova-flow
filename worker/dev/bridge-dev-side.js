// Lado DEV da Ponte MOVA (Gestão dev ou Connect dev) — Worker separado de teste.
// Mesmo contrato das branches mova-flow-bridge-dev: receptor POST /bridge/actions
// com HMAC + idempotência persistida em D1, portão LGPD no Connect
// (aguardando_envio, NUNCA envia e-mail/WhatsApp) e emissor assinado de eventos
// de teste marcados simulated/test. Produção não é tocada por este Worker.
// Bindings: DB (D1 dev), BRIDGE_SERVICE (service binding p/ mova-flow-bridge),
// SIDE ('gestao'|'connect'), MOVA_BRIDGE_ENABLED='true' (só neste Worker dev),
// BRIDGE_URL; secrets BRIDGE_WEBHOOK_SECRET (assina emissão) e
// BRIDGE_DESTINATION_SECRET (confere ações recebidas da ponte).

const ALLOWED_EMIT = {
  gestao: ['orcamento.aprovado', 'orcamento.sem_resposta', 'pagamento.confirmado'],
  connect: ['contato.novo_lead', 'contato.respondeu', 'email.falhou'],
}
const SCHEMA = `CREATE TABLE IF NOT EXISTS actions_received (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, workspace_id TEXT, caused_by TEXT,
  status TEXT NOT NULL, data_json TEXT NOT NULL, simulated INTEGER NOT NULL DEFAULT 1,
  received_at TEXT NOT NULL)`

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}
function toHex(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('') }
async function sign(secret, timestamp, raw) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return `sha256=${toHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${raw}`)))}`
}
function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(String(a)); const y = new TextEncoder().encode(String(b))
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0)
  return diff === 0
}
async function verify(secret, timestamp, raw, signature) {
  if (!secret || !Number.isFinite(timestamp)) return false
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) return false
  return timingSafeEqual(await sign(secret, timestamp, raw), String(signature || '').trim())
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/$/, '') || '/'
    const side = env.SIDE
    if (env.MOVA_BRIDGE_ENABLED !== 'true') return json({ ok: false, error: 'Ponte desligada neste Worker.' }, 503)
    await env.DB.prepare(SCHEMA).run()

    if (path === '/' || path === '/health') {
      const row = await env.DB.prepare(
        `SELECT COUNT(*) AS n,
           SUM(CASE WHEN status='aguardando_envio' THEN 1 ELSE 0 END) AS aguardando,
           SUM(CASE WHEN status='registrada' THEN 1 ELSE 0 END) AS registradas,
           SUM(CASE WHEN status='bloqueado_sem_consentimento' THEN 1 ELSE 0 END) AS bloqueadas
         FROM actions_received`).first()
      return json({
        ok: true, service: `mova-${side}-bridge-dev`, side, dev: true, flag: true,
        counters: { actions: row?.n || 0, aguardando_envio: row?.aguardando || 0, registradas: row?.registradas || 0, bloqueadas: row?.bloqueadas || 0 },
        note: side === 'connect'
          ? 'Dev: ação fica aguardando_envio; nenhum e-mail/WhatsApp é enviado.'
          : 'Dev: ação fica registrada; Supabase de produção não é tocado.',
      })
    }

    if (path === '/bridge/actions' && request.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM actions_received ORDER BY received_at DESC LIMIT 50').all()
      return json({ ok: true, actions: results.map((r) => ({
        id: r.id, type: r.type, workspaceId: r.workspace_id, causedByEventId: r.caused_by,
        status: r.status, data: JSON.parse(r.data_json), simulated: r.simulated === 1, receivedAt: r.received_at,
      })) })
    }

    if (path === '/bridge/actions' && request.method === 'POST') {
      const raw = await request.text()
      const ok = await verify(env.BRIDGE_DESTINATION_SECRET,
        Number(request.headers.get('x-mova-timestamp')), raw, request.headers.get('x-mova-signature'))
      if (!ok) return json({ ok: false, error: 'Assinatura HMAC inválida ou fora da janela.' }, 401)
      let action
      try { action = JSON.parse(raw) } catch { return json({ ok: false, error: 'JSON inválido.' }, 400) }
      if (!action.id || !action.type) return json({ ok: false, error: 'Ação sem id/type.' }, 400)
      const existing = await env.DB.prepare('SELECT * FROM actions_received WHERE id=?').bind(action.id).first()
      if (existing) return json({ ok: true, duplicate: true, status: existing.status, message: 'Ação duplicada ignorada por idempotência.' })
      const evento = action.data?.evento || {}
      // Contrato canônico P1: só bases que o Connect reconhece; descadastrado bloqueia.
      const optedOut = evento.descadastrado === true || evento.opt_out === true || evento.unsubscribed === true || evento.bloqueado === true
      const consent = !optedOut && (evento.consentimento === true || (['execucao_contrato','procedimentos_preliminares_contrato','obrigacao_legal','exercicio_direitos','legitimo_interesse','consentimento'].includes(String(evento.base_legal||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[\s-]+/g,'_')) && typeof evento.finalidade === 'string' && evento.finalidade.trim().length >= 3))
      let status
      if (side === 'connect' && action.type === 'connect.enviar_mensagem' && !consent) {
        status = 'bloqueado_sem_consentimento'
      } else if (side === 'connect' && action.type === 'connect.enviar_mensagem') {
        status = 'aguardando_envio'
      } else {
        status = 'registrada'
      }
      await env.DB.prepare(
        'INSERT INTO actions_received (id,type,workspace_id,caused_by,status,data_json,simulated,received_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(action.id, action.type, action.workspaceId || null, action.causedByEventId || null,
          status, JSON.stringify(action.data || {}), action.simulated ? 1 : 0, new Date().toISOString()).run()
      return json({ ok: true, duplicate: false, status, id: action.id, type: action.type }, 202)
    }

    if (path === '/test/emit' && request.method === 'POST') {
      // Emissor de teste: só eventos do catálogo deste lado, sempre marcados
      // simulated/test, workspace dev-test. Assina com o secret deste Worker.
      let input
      try { input = await request.json() } catch { return json({ ok: false, error: 'JSON inválido.' }, 400) }
      if (!ALLOWED_EMIT[side]?.includes(input.type)) {
        return json({ ok: false, error: `Tipo não permitido para emissão dev de ${side}: ${String(input.type)}` }, 400)
      }
      if (typeof input.id !== 'string' || !input.id.trim()) return json({ ok: false, error: 'Informe id do evento de teste.' }, 400)
      const envelope = {
        version: 1, id: input.id.trim(), type: input.type, source: side,
        workspaceId: 'dev-test', occurredAt: new Date().toISOString(),
        data: { ...(input.data || {}), test: true, simulated: true }, simulated: true,
      }
      const raw = JSON.stringify(envelope)
      const ts = Math.floor(Date.now() / 1000)
      const headers = {
        'content-type': 'application/json',
        'x-mova-timestamp': String(ts),
        'x-mova-signature': await sign(env.BRIDGE_WEBHOOK_SECRET, ts, raw),
      }
      const target = `${env.BRIDGE_URL}/webhooks/${side}`
      const response = env.BRIDGE_SERVICE
        ? await env.BRIDGE_SERVICE.fetch(target, { method: 'POST', headers, body: raw })
        : await fetch(target, { method: 'POST', headers, body: raw })
      const bridge = await response.json().catch(() => ({}))
      return json({ ok: response.ok, emitted: envelope.id, type: envelope.type, bridgeStatus: response.status, bridge }, response.ok ? 202 : 502)
    }

    return json({ ok: false, error: 'Rota não encontrada.' }, 404)
  },
}
