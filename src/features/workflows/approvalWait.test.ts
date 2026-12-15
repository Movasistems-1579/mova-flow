import { describe, expect, it } from 'vitest'
import { computeWaitResumeAt, executeWorkflow } from './executeWorkflow'
import { editorIssues, parseKeyValues, seedWorkflows, toDefinition, type StoredWorkflow } from './editorModel'
import { validateWorkflow } from './validateWorkflow'

function seedByName(part: string): StoredWorkflow {
  const seed = seedWorkflows().find((w) => w.name.includes(part))
  if (!seed) throw new Error(`template não encontrado: ${part}`)
  return seed
}

describe('aprovação humana e espera nos fluxos', () => {
  it('templates com aprovação/espera são válidos', () => {
    for (const seed of seedWorkflows()) {
      expect(editorIssues(seed)).toEqual([])
      expect(validateWorkflow(toDefinition(seed))).toEqual([])
    }
  })

  it('pagamento pausa em aguardando aprovação, aprovar continua do ponto onde parou', async () => {
    const workflow = seedByName('Pagamento confirmado')
    const definition = toDefinition(workflow)
    const input = parseKeyValues(workflow.sampleInputText).values
    const paused = await executeWorkflow(definition, { input })
    expect(paused.status).toBe('waiting_approval')
    if (paused.status !== 'waiting_approval') throw new Error('deveria pausar')
    expect(paused.pending.title).toContain('Confirmar o pagamento')
    expect(paused.pending.variables.cliente).toBe('Ana Costa')
    // Ainda não executou a confirmação.
    expect(paused.context.aprovacao).toBeUndefined()

    const resumed = await executeWorkflow(definition, {
      resume: {
        nodeId: paused.pending.nodeId,
        context: paused.context,
        steps: paused.steps,
        decision: 'approved',
      },
    })
    expect(resumed.status).toBe('succeeded')
    expect(resumed.context.aprovacao_decisao).toBe('aprovada')
    expect(resumed.context.aprovacao).toBe('aprovada')
    expect(resumed.context.aprovacao_decidido_por).toContain('Usuário local')
    expect(typeof resumed.context.aprovacao_tempo_aguardando_ms).toBe('number')
  })

  it('recusar segue o ramo de recusa e registra a decisão', async () => {
    const workflow = seedByName('Pagamento confirmado')
    const definition = toDefinition(workflow)
    const paused = await executeWorkflow(definition, {
      input: parseKeyValues(workflow.sampleInputText).values,
    })
    if (paused.status !== 'waiting_approval') throw new Error('deveria pausar')
    const resumed = await executeWorkflow(definition, {
      resume: {
        nodeId: paused.pending.nodeId,
        context: paused.context,
        steps: paused.steps,
        decision: 'rejected',
      },
    })
    expect(resumed.status).toBe('succeeded')
    expect(resumed.context.aprovacao_decisao).toBe('recusada')
    expect(resumed.context.acao).toContain('revisar pagamento')
  })

  it('proposta espera 2 dias: não vencida não executa, vencida retoma e pede aprovação', async () => {
    const workflow = seedByName('Proposta sem resposta')
    const definition = toDefinition(workflow)
    const start = new Date('2026-12-15T12:00:00Z')
    const waiting = await executeWorkflow(definition, {
      input: parseKeyValues(workflow.sampleInputText).values,
      now: start,
    })
    expect(waiting.status).toBe('waiting')
    if (waiting.status !== 'waiting') throw new Error('deveria esperar')
    expect(Date.parse(waiting.pending.resumeAt)).toBe(start.getTime() + 2 * 86_400_000)

    // Retomar antes de vencer continua esperando, sem executar o resto.
    const stillWaiting = await executeWorkflow(definition, {
      now: new Date(start.getTime() + 86_400_000),
      resume: { nodeId: waiting.pending.nodeId, context: waiting.context, steps: waiting.steps },
    })
    expect(stillWaiting.status).toBe('waiting')

    // Depois de vencer, retoma e cai na aprovação do follow-up.
    const due = await executeWorkflow(definition, {
      now: new Date(start.getTime() + 2 * 86_400_000 + 1000),
      resume: { nodeId: waiting.pending.nodeId, context: waiting.context, steps: waiting.steps },
    })
    expect(due.status).toBe('waiting_approval')
    if (due.status !== 'waiting_approval') throw new Error('deveria pedir aprovação')
    expect(due.pending.title).toContain('follow-up')

    const approved = await executeWorkflow(definition, {
      now: new Date(start.getTime() + 2 * 86_400_000 + 2000),
      resume: {
        nodeId: due.pending.nodeId,
        context: due.context,
        steps: due.steps,
        decision: 'approved',
      },
    })
    expect(approved.status).toBe('succeeded')
  })

  it('avançar agora na demonstração local retoma a espera e fica registrado', async () => {
    const workflow = seedByName('Proposta sem resposta')
    const definition = toDefinition(workflow)
    const waiting = await executeWorkflow(definition, {
      input: parseKeyValues(workflow.sampleInputText).values,
      now: new Date('2026-12-15T12:00:00Z'),
    })
    if (waiting.status !== 'waiting') throw new Error('deveria esperar')
    const advanced = await executeWorkflow(definition, {
      now: new Date('2026-12-15T12:05:00Z'),
      resume: {
        nodeId: waiting.pending.nodeId,
        context: waiting.context,
        steps: waiting.steps,
        advanceWaitNow: true,
      },
    })
    expect(advanced.status).toBe('waiting_approval')
    expect(advanced.context.espera_avancada_na_demonstracao).toBe(true)
  })

  it('espera em dias úteis pula fim de semana e até horário vai para a próxima ocorrência', () => {
    // Sexta-feira 2026-12-18 12:00 UTC + 1 dia útil = segunda 2026-12-21.
    const friday = new Date('2026-12-18T12:00:00')
    const business = computeWaitResumeAt({ mode: 'business_days', amount: 1 }, friday)
    expect(business.getDay()).toBe(1)
    expect(business.getDate()).toBe(21)

    const morning = new Date('2026-12-15T08:00:00')
    expect(computeWaitResumeAt({ mode: 'until_time', untilTime: '09:00' }, morning).getHours()).toBe(9)
    const afternoon = new Date('2026-12-15T15:00:00')
    const nextDay = computeWaitResumeAt({ mode: 'until_time', untilTime: '09:00' }, afternoon)
    expect(nextDay.getDate()).toBe(16)
  })
})
