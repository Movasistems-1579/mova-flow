import { describe, expect, it, vi } from 'vitest'
import { seedBridgeRules } from './bridgeModel'
import {
  computeBackoffMs,
  createOutboundAction,
  deriveConnectionHealth,
  httpAdapter,
  makeBridgeEnvelope,
  processOutboundQueue,
  receiveBridgeEnvelope,
  retryOutboundAction,
  signBridgePayload,
  simulatedAdapter,
  testConnectionSimulated,
  validateBridgeEnvelope,
  verifyBridgeSignature,
  DEFAULT_BRIDGE_CONFIG,
  type BridgeDestinationAdapter,
} from './bridgeTransport'

describe('ponte real preparada — envelope e idempotência', () => {
  it('aceita envelope válido e rejeita malformado com erro claro', () => {
    const ok = validateBridgeEnvelope(
      makeBridgeEnvelope('orcamento.aprovado', { cliente: 'Maria', valor: 8500 }, { id: 'evt_1' }),
    )
    expect(ok.ok).toBe(true)

    const semId = validateBridgeEnvelope({ version: 1, type: 'orcamento.aprovado', source: 'gestao', workspaceId: 'w1', occurredAt: new Date().toISOString(), data: {} })
    expect(semId.ok).toBe(false)
    if (!semId.ok) expect(semId.errors.join(' ')).toContain('idempotência')

    const origemErrada = validateBridgeEnvelope({
      version: 1, id: 'evt_2', type: 'orcamento.aprovado', source: 'connect',
      workspaceId: 'w1', occurredAt: new Date().toISOString(), data: {},
    })
    expect(origemErrada.ok).toBe(false)

    const foraDoCatalogo = validateBridgeEnvelope({
      version: 1, id: 'evt_3', type: 'inventado.agora', source: 'gestao',
      workspaceId: 'w1', occurredAt: new Date().toISOString(), data: {},
    })
    expect(foraDoCatalogo.ok).toBe(false)
  })

  it('origem explícita: envelope injeta data.origem; divergência rejeita (id livre, sem gestao_)', () => {
    const envelope = makeBridgeEnvelope('orcamento.aprovado',
      { cliente: 'Maria', valor: 8500 }, { id: 'orc-aprovado-0001' })
    expect(envelope.data.origem).toBe('gestao')
    const ok = validateBridgeEnvelope({ ...envelope, data: { cliente: 'Maria' } })
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.envelope.data.origem).toBe('gestao')
    const spoof = validateBridgeEnvelope({
      version: 1, id: 'evt_spoof', type: 'orcamento.aprovado', source: 'gestao',
      workspaceId: 'w1', occurredAt: new Date().toISOString(), data: { origem: 'connect' },
    })
    expect(spoof.ok).toBe(false)
    if (!spoof.ok) expect(spoof.errors.join(' ')).toContain('origem validada do envelope')
  })

  it('mesmo id duas vezes não executa duas vezes (duplicado ignorado)', async () => {
    const rules = seedBridgeRules()
    const envelope = makeBridgeEnvelope('orcamento.aprovado', { cliente: 'Maria', valor: 8500 }, { id: 'evt_dup' })
    const first = await receiveBridgeEnvelope(envelope, rules, [])
    expect(first.status).toBe('executado')
    expect(first.externalId).toBe('evt_dup')

    const second = await receiveBridgeEnvelope(envelope, rules, ['evt_dup'])
    expect(second.status).toBe('ignorado')
    expect(second.reason).toContain('duplicado')
  })

  it('envelope inválido vira registro rejeitado visível, sem executar regra', async () => {
    const record = await receiveBridgeEnvelope({ version: 99, type: 'orcamento.aprovado' }, seedBridgeRules(), [])
    expect(record.status).toBe('rejeitado')
    expect(record.reason).toContain('rejeitado')
  })
})

describe('ponte real preparada — assinatura HMAC (segredo só de teste local)', () => {
  const secret = 'segredo-de-teste-local-nao-real'
  const body = JSON.stringify({ id: 'evt_1', type: 'orcamento.aprovado' })

  it('assinatura válida confere; corpo adulterado e segredo errado falham', async () => {
    const ts = Math.floor(Date.now() / 1000)
    const signature = await signBridgePayload(secret, ts, body)
    expect(signature.startsWith('sha256=')).toBe(true)
    await expect(
      verifyBridgeSignature({ secret, timestampSeconds: ts, rawBody: body, signature }),
    ).resolves.toEqual({ ok: true })
    const adulterado = await verifyBridgeSignature({
      secret, timestampSeconds: ts, rawBody: body.replace('evt_1', 'evt_9'), signature,
    })
    expect(adulterado.ok).toBe(false)
    const segredoErrado = await verifyBridgeSignature({
      secret: 'outro-segredo-de-teste', timestampSeconds: ts, rawBody: body, signature,
    })
    expect(segredoErrado.ok).toBe(false)
  })

  it('timestamp fora da janela é rejeitado (anti-replay)', async () => {
    const ts = Math.floor(Date.now() / 1000) - 3600
    const signature = await signBridgePayload(secret, ts, body)
    const check = await verifyBridgeSignature({ secret, timestampSeconds: ts, rawBody: body, signature })
    expect(check.ok).toBe(false)
    if (!check.ok) expect(check.reason).toContain('replay')
  })
})

describe('ponte real preparada — fila de saída com retry', () => {
  it('adaptador simulado confirma sem rede', async () => {
    const action = createOutboundAction({ actionId: 'connect.enviar_mensagem', data: { modelo: 'confirmacao' } })
    const [done] = await processOutboundQueue([action], { connect: simulatedAdapter('connect') })
    expect(done.status).toBe('confirmada')
    expect(done.simulated).toBe(true)
    expect(done.attempts).toBe(1)
  })

  it('falha agenda retry com backoff e respeita o limite de tentativas', async () => {
    const failing: BridgeDestinationAdapter = {
      destination: 'gestao',
      mode: 'simulado',
      async send() {
        return { ok: false, simulated: true, error: 'destino indisponível (teste)' }
      },
    }
    const now = new Date('2026-12-15T12:00:00Z')
    let queue = [createOutboundAction({ actionId: 'gestao.criar_tarefa', data: {}, maxAttempts: 2, now })]
    queue = await processOutboundQueue(queue, { gestao: failing }, { now })
    expect(queue[0].status).toBe('aguardando_retry')
    expect(queue[0].attempts).toBe(1)
    expect(Date.parse(queue[0].nextAttemptAt!)).toBe(now.getTime() + computeBackoffMs(1))

    // Antes de vencer, não tenta de novo.
    queue = await processOutboundQueue(queue, { gestao: failing }, { now })
    expect(queue[0].attempts).toBe(1)

    const later = new Date(now.getTime() + computeBackoffMs(1) + 1000)
    queue = await processOutboundQueue(queue, { gestao: failing }, { now: later })
    expect(queue[0].status).toBe('falhou')
    expect(queue[0].attempts).toBe(2)

    // Retry manual reabre a ação.
    queue = retryOutboundAction(queue, queue[0].id, later)
    expect(queue[0].status).toBe('pendente')
    expect(queue[0].attempts).toBe(0)
  })

  it('adaptador HTTP sem URL configurada não chama rede nenhuma', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }))
    const adapter = httpAdapter({ destination: 'connect', fetchFn })
    const action = createOutboundAction({ actionId: 'connect.enviar_mensagem', data: {} })
    const result = await adapter.send(action)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('nada saiu da máquina')
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('adaptador HTTP configurado posta o pedido de ação (fetch de teste, sem rede real)', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 202 }))
    const adapter = httpAdapter({ destination: 'gestao', baseUrl: 'https://gestao-dev.exemplo.com/', fetchFn })
    const action = createOutboundAction({ actionId: 'gestao.criar_tarefa', data: { titulo: 'Retornar' } })
    const result = await adapter.send(action)
    expect(result.ok).toBe(true)
    expect(result.simulated).toBe(false)
    expect(fetchFn).toHaveBeenCalledWith(
      'https://gestao-dev.exemplo.com/bridge/actions',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

describe('ponte real preparada — saúde da conexão (simulada)', () => {
  it('sem URL é não configurado; com URL é configurado sem testar', () => {
    expect(deriveConnectionHealth(DEFAULT_BRIDGE_CONFIG, 'gestao').status).toBe('nao_configurado')
    const config = { ...DEFAULT_BRIDGE_CONFIG, gestaoBaseUrl: 'https://gestao-dev.exemplo.com' }
    expect(deriveConnectionHealth(config, 'gestao').status).toBe('configurado_sem_testar')
  })

  it('teste simulado valida URL sem chamar serviço real e diz isso', () => {
    const ok = testConnectionSimulated(
      { ...DEFAULT_BRIDGE_CONFIG, connectBaseUrl: 'https://connect-dev.exemplo.com' },
      'connect',
    )
    expect(ok.status).toBe('conectado')
    expect(ok.simulated).toBe(true)
    expect(ok.detail).toContain('NENHUMA chamada real')

    const http = testConnectionSimulated(
      { ...DEFAULT_BRIDGE_CONFIG, connectBaseUrl: 'http://connect.exemplo.com' },
      'connect',
    )
    expect(http.status).toBe('erro')
  })
})
