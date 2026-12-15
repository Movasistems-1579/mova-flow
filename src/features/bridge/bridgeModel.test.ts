import { describe, expect, it } from 'vitest'
import {
  BRIDGE_ACTIONS,
  BRIDGE_EVENTS,
  bridgeRuleIssues,
  evaluateBridgeCondition,
  processBridgeEvent,
  routeBridgeEvent,
  seedBridgeRules,
} from './bridgeModel'

describe('ponte MOVA (modelo local/simulado)', () => {
  it('catálogo cobre os dois sentidos e o caminho genérico', () => {
    const sources = new Set(BRIDGE_EVENTS.map((e) => e.source))
    expect(sources).toEqual(new Set(['gestao', 'connect', 'generic']))
    expect(BRIDGE_EVENTS.map((e) => e.type)).toContain('orcamento.aprovado')
    expect(BRIDGE_EVENTS.map((e) => e.type)).toContain('contato.novo_lead')
    const destinations = new Set(BRIDGE_ACTIONS.map((a) => a.destination))
    expect(destinations).toEqual(new Set(['connect', 'gestao', 'generic']))
  })

  it('regras de exemplo são válidas e cobrem Gestão→Connect e Connect→Gestão', () => {
    const rules = seedBridgeRules()
    expect(rules.length).toBeGreaterThanOrEqual(6)
    for (const rule of rules) expect(bridgeRuleIssues(rule)).toEqual([])
    const pairs = rules.map((r) => `${r.eventType}->${r.actionId}`)
    expect(pairs).toContain('orcamento.aprovado->connect.enviar_mensagem')
    expect(pairs).toContain('contato.novo_lead->gestao.criar_orcamento_rascunho')
  })

  it('condição simples compara número, texto, booleano e existência', () => {
    const payload = { dias_sem_resposta: 4, consentimento: true, cliente: 'Maria Silva' }
    expect(evaluateBridgeCondition(payload, { conditionPath: '', conditionOperator: 'gte', conditionValueText: '' })).toBe(true)
    expect(evaluateBridgeCondition(payload, { conditionPath: 'dias_sem_resposta', conditionOperator: 'gte', conditionValueText: '3' })).toBe(true)
    expect(evaluateBridgeCondition(payload, { conditionPath: 'dias_sem_resposta', conditionOperator: 'gte', conditionValueText: '7' })).toBe(false)
    expect(evaluateBridgeCondition(payload, { conditionPath: 'consentimento', conditionOperator: 'eq', conditionValueText: 'true' })).toBe(true)
    expect(evaluateBridgeCondition(payload, { conditionPath: 'cliente', conditionOperator: 'contains', conditionValueText: 'Maria' })).toBe(true)
    expect(evaluateBridgeCondition(payload, { conditionPath: 'telefone', conditionOperator: 'exists', conditionValueText: '' })).toBe(false)
  })

  it('roteia evento do Gestão para ação do Connect e executa simulado pelo motor', async () => {
    const record = await processBridgeEvent(
      'orcamento.aprovado',
      { cliente: 'Maria Silva', orcamento: 'ORC-1042', valor: 8500 },
      seedBridgeRules(),
    )
    expect(record.status).toBe('executado')
    expect(record.statusTrail).toEqual(['recebido', 'roteado', 'executado'])
    expect(record.source).toBe('gestao')
    expect(record.destination).toBe('connect')
    expect(record.actionId).toBe('connect.enviar_mensagem')
    expect(record.simulated).toBe(true)
    expect(record.result?.ponte_simulado).toBe(true)
    expect(record.result?.modelo).toBe('orcamento_aprovado')
  })

  it('roteia evento do Connect para ação do Gestão respeitando consentimento', async () => {
    const rules = seedBridgeRules()
    const comConsentimento = await processBridgeEvent(
      'contato.novo_lead',
      { nome: 'Fernanda Alves', consentimento: true },
      rules,
    )
    expect(comConsentimento.status).toBe('executado')
    expect(comConsentimento.destination).toBe('gestao')
    expect(comConsentimento.actionId).toBe('gestao.criar_orcamento_rascunho')

    const semConsentimento = await processBridgeEvent(
      'contato.novo_lead',
      { nome: 'Fernanda Alves', consentimento: false },
      rules,
    )
    expect(semConsentimento.status).toBe('ignorado')
    expect(semConsentimento.reason).toContain('condição não bateu')
  })

  it('evento sem regra, com regra pausada ou condição falsa é ignorado com motivo', async () => {
    const rules = seedBridgeRules()
    const semRegra = await processBridgeEvent('aniversario.hoje', { nome: 'João' }, rules)
    expect(semRegra.status).toBe('ignorado')
    expect(semRegra.reason).toContain('Nenhuma regra')

    const pausada = routeBridgeEvent('webhook.recebido', { valor: 10 }, rules)
    expect(pausada.rule).toBeNull()
    expect(pausada.reason).toContain('pausada')

    const condicaoFalsa = await processBridgeEvent(
      'orcamento.sem_resposta',
      { cliente: 'João Pedro', dias_sem_resposta: 1 },
      rules,
    )
    expect(condicaoFalsa.status).toBe('ignorado')
  })

  it('regra com valores de ação inválidos vira erro, sem executar ação', async () => {
    const [rule] = seedBridgeRules()
    const quebrada = { ...rule, actionValuesText: 'linha sem igual' }
    const record = await processBridgeEvent('orcamento.aprovado', { cliente: 'Maria' }, [quebrada])
    expect(record.status).toBe('erro')
    expect(record.error).toContain('chave = valor')
  })
})
