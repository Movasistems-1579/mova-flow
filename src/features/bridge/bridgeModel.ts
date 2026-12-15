import { executeWorkflow, type ConditionOperator } from '../workflows/executeWorkflow.ts'
import { newId, parseKeyValues, parseScalar } from '../workflows/editorModel.ts'

/**
 * Ponte MOVA — contratos LOCAIS/SIMULADOS entre MOVA Gestão, MOVA Flow e MOVA Connect.
 *
 * Nada aqui chama API, webhook, banco, e-mail ou WhatsApp de verdade. Este modelo
 * define o formato dos eventos, das regras de roteamento e das ações para que, quando
 * Gestão e Connect expuserem APIs/webhooks reais (ver docs/MOVA_BRIDGE_CONTRACT.md),
 * a troca seja só da camada de transporte — não das regras.
 *
 * O núcleo continua genérico: além de `gestao` e `connect`, qualquer sistema pode
 * entrar como fonte/destino `generic` (CRM, formulário, pagamento, webhook próprio).
 */

export type BridgeSystem = 'gestao' | 'connect' | 'generic'

export const BRIDGE_SYSTEM_LABELS: Record<BridgeSystem, string> = {
  gestao: 'MOVA Gestão',
  connect: 'MOVA Connect',
  generic: 'Sistema genérico / webhook',
}

export type BridgeEventType =
  // Gestão → Flow
  | 'orcamento.aprovado'
  | 'orcamento.sem_resposta'
  | 'agendamento.criado'
  | 'pagamento.confirmado'
  | 'estoque.minimo'
  | 'prazo.vencendo'
  // Connect → Flow
  | 'contato.novo_lead'
  | 'contato.respondeu'
  | 'aniversario.hoje'
  | 'campanha.resposta'
  | 'email.falhou'
  // Genérico → Flow (qualquer negócio)
  | 'webhook.recebido'

export interface BridgeEventDefinition {
  type: BridgeEventType
  source: BridgeSystem
  label: string
  description: string
  /** Payload de exemplo (sem dados reais), no formato chave = valor da UI. */
  samplePayloadText: string
}

export const BRIDGE_EVENTS: BridgeEventDefinition[] = [
  {
    type: 'orcamento.aprovado',
    source: 'gestao',
    label: 'Orçamento aprovado',
    description:
      'Cliente aprovou o orçamento no Gestão. O Gestão já gera parcelas, agenda, projeto e materiais por dentro — a ponte só avisa o outro lado (ex.: confirmação ao cliente pelo Connect).',
    samplePayloadText:
      'cliente = Maria Silva\norcamento = ORC-1042\nvalor = 8500\ncanal_aprovacao = link',
  },
  {
    type: 'orcamento.sem_resposta',
    source: 'gestao',
    label: 'Orçamento sem resposta',
    description: 'Orçamento enviado e sem retorno há alguns dias, para follow-up educado.',
    samplePayloadText: 'cliente = João Pedro\norcamento = ORC-1043\ndias_sem_resposta = 4\nvalor = 3200',
  },
  {
    type: 'agendamento.criado',
    source: 'gestao',
    label: 'Agendamento criado',
    description: 'Visita, medição, entrega ou instalação agendada na agenda do Gestão.',
    samplePayloadText:
      'cliente = Ana Costa\ntipo = medicao\ndata = 2026-12-20\nturno = manha\nbairro = Centro',
  },
  {
    type: 'pagamento.confirmado',
    source: 'gestao',
    label: 'Pagamento confirmado',
    description: 'Parcela ou pagamento baixado no financeiro do Gestão.',
    samplePayloadText: 'cliente = Carlos Lima\nvalor = 1500\nforma_pagamento = pix\nparcela = 1',
  },
  {
    type: 'estoque.minimo',
    source: 'gestao',
    label: 'Estoque mínimo atingido',
    description: 'Material chegou ao estoque mínimo (ou preço subiu) e precisa de reposição.',
    samplePayloadText: 'material = Chapa MDF 15mm\nestoque_atual = 2\nestoque_minimo = 5\npreco_subiu = true',
  },
  {
    type: 'prazo.vencendo',
    source: 'gestao',
    label: 'Prazo vencendo',
    description: 'Conta, tarefa, projeto ou entrega perto do vencimento.',
    samplePayloadText: 'titulo = Entrega cozinha\ndias_restantes = 2\nresponsavel = operacoes',
  },
  {
    type: 'contato.novo_lead',
    source: 'connect',
    label: 'Novo lead / contato',
    description: 'Contato novo entrou no Connect (importação, formulário, campanha ou cadastro).',
    samplePayloadText: 'nome = Fernanda Alves\norigem = campanha\ninteresse = orcamento\nconsentimento = true',
  },
  {
    type: 'contato.respondeu',
    source: 'connect',
    label: 'Contato respondeu',
    description: 'Cliente respondeu a uma comunicação do Connect e espera retorno.',
    samplePayloadText: 'nome = Maria Silva\ncanal = email\nassunto = Orcamento aprovado\nurgente = false',
  },
  {
    type: 'aniversario.hoje',
    source: 'connect',
    label: 'Aniversário hoje',
    description:
      'Aniversário ou data comemorativa registrada no Connect. Envio real exige consentimento e descadastramento (LGPD).',
    samplePayloadText: 'nome = João Pedro\ntipo_data = aniversario\nconsentimento = true',
  },
  {
    type: 'campanha.resposta',
    source: 'connect',
    label: 'Resposta de campanha',
    description: 'Contato interagiu com uma campanha/comunicação do Connect.',
    samplePayloadText: 'nome = Ana Costa\ncampanha = fim_de_ano\ninteresse = alto\nconsentimento = true',
  },
  {
    type: 'email.falhou',
    source: 'connect',
    label: 'E-mail falhou',
    description: 'Envio do Connect falhou (endereço inválido, caixa cheia, limite) e precisa de tratamento.',
    samplePayloadText: 'nome = Carlos Lima\nmotivo = endereco_invalido\ntentativas = 2',
  },
  {
    type: 'webhook.recebido',
    source: 'generic',
    label: 'Webhook genérico recebido',
    description:
      'Evento de qualquer sistema externo (CRM, formulário, pagamento, agenda). É o caminho genérico para negócios fora do ecossistema MOVA.',
    samplePayloadText: 'origem = formulario_site\nevento = novo_pedido\ncliente = Loja Exemplo\nvalor = 990',
  },
]

export type BridgeActionId =
  // Destino: Connect
  | 'connect.enviar_mensagem'
  | 'connect.agendar_followup'
  | 'connect.registrar_comunicacao'
  // Destino: Gestão
  | 'gestao.criar_tarefa'
  | 'gestao.criar_orcamento_rascunho'
  | 'gestao.registrar_evento_agenda'
  | 'gestao.atualizar_status'
  // Destino genérico
  | 'generic.registrar_evento'

export interface BridgeActionDefinition {
  id: BridgeActionId
  destination: BridgeSystem
  label: string
  description: string
  sampleValuesText: string
}

export const BRIDGE_ACTIONS: BridgeActionDefinition[] = [
  {
    id: 'connect.enviar_mensagem',
    destination: 'connect',
    label: 'Enviar mensagem pelo Connect (simulado)',
    description:
      'Prepararia uma mensagem no Connect. Nesta versão nada é enviado; envio real exige validar o Connect, consentimento e descadastramento.',
    sampleValuesText: 'canal = email\nmodelo = confirmacao\nprioridade = normal',
  },
  {
    id: 'connect.agendar_followup',
    destination: 'connect',
    label: 'Agendar follow-up no Connect (simulado)',
    description: 'Criaria um lembrete de retorno para o contato no Connect.',
    sampleValuesText: 'em_dias = 2\nresponsavel = atendimento\nmotivo = retorno_orcamento',
  },
  {
    id: 'connect.registrar_comunicacao',
    destination: 'connect',
    label: 'Registrar comunicação no Connect (simulado)',
    description: 'Gravaria no histórico do contato que algo aconteceu do outro lado da ponte.',
    sampleValuesText: 'tipo = registro\nresumo = evento_recebido_do_gestao',
  },
  {
    id: 'gestao.criar_tarefa',
    destination: 'gestao',
    label: 'Criar tarefa no Gestão (simulado)',
    description: 'Criaria uma tarefa interna no Gestão para a equipe agir.',
    sampleValuesText: 'titulo = Retornar cliente\nresponsavel = vendas\nprioridade = alta',
  },
  {
    id: 'gestao.criar_orcamento_rascunho',
    destination: 'gestao',
    label: 'Criar orçamento rascunho no Gestão (simulado)',
    description: 'Abriria um orçamento em rascunho no Gestão a partir de um lead do Connect.',
    sampleValuesText: 'origem = connect\nstatus = rascunho\nresponsavel = vendas',
  },
  {
    id: 'gestao.registrar_evento_agenda',
    destination: 'gestao',
    label: 'Registrar evento na agenda do Gestão (simulado)',
    description: 'Criaria um evento (visita, medição, entrega, retorno) na agenda do Gestão.',
    sampleValuesText: 'tipo = retorno\nturno = manha\nresponsavel = operacoes',
  },
  {
    id: 'gestao.atualizar_status',
    destination: 'gestao',
    label: 'Atualizar status no Gestão (simulado)',
    description: 'Atualizaria o status de um registro no Gestão (ex.: contato respondeu, e-mail inválido).',
    sampleValuesText: 'novo_status = aguardando_retorno\norigem = connect',
  },
  {
    id: 'generic.registrar_evento',
    destination: 'generic',
    label: 'Registrar evento (genérico, simulado)',
    description: 'Apenas registra o resultado da regra, sem destino externo. Útil para qualquer negócio testar a ponte.',
    sampleValuesText: 'registro = evento_processado\nprioridade = normal',
  },
]

export function bridgeEvent(type: string): BridgeEventDefinition | undefined {
  return BRIDGE_EVENTS.find((e) => e.type === type)
}

export function bridgeAction(id: string): BridgeActionDefinition | undefined {
  return BRIDGE_ACTIONS.find((a) => a.id === id)
}

export interface BridgeRule {
  id: string
  name: string
  description: string
  enabled: boolean
  eventType: BridgeEventType
  /** Campo do payload comparado; vazio = sempre roteia. */
  conditionPath: string
  conditionOperator: ConditionOperator
  conditionValueText: string
  actionId: BridgeActionId
  /** Valores da ação, chave = valor. */
  actionValuesText: string
  createdAt: string
  updatedAt: string
}

export type BridgeEventStatus = 'recebido' | 'roteado' | 'executado' | 'ignorado' | 'erro' | 'rejeitado'

export const BRIDGE_STATUS_LABELS: Record<BridgeEventStatus, string> = {
  recebido: 'Recebido',
  roteado: 'Roteado',
  executado: 'Executado (simulado)',
  ignorado: 'Ignorado',
  erro: 'Erro',
  rejeitado: 'Rejeitado (envelope inválido)',
}

export interface BridgeEventRecord {
  id: string
  /** Id do evento na origem (envelope), chave de idempotência. */
  externalId?: string | null
  workspaceId?: string | null
  occurredAt?: string | null
  eventType: BridgeEventType
  source: BridgeSystem
  receivedAt: string
  payload: Record<string, unknown>
  status: BridgeEventStatus
  /** Trilha de status percorrida, ex.: recebido → roteado → executado. */
  statusTrail: BridgeEventStatus[]
  ruleId: string | null
  ruleName: string | null
  actionId: BridgeActionId | null
  actionLabel: string | null
  destination: BridgeSystem | null
  /** Resultado simulado da ação + variáveis finais do motor, quando executou. */
  result: Record<string, unknown> | null
  reason: string | null
  error: string | null
  simulated: true
}

export function blankBridgeRule(): BridgeRule {
  const now = new Date().toISOString()
  return {
    id: newId('regra'),
    name: 'Nova regra da ponte',
    description: '',
    enabled: true,
    eventType: 'orcamento.aprovado',
    conditionPath: '',
    conditionOperator: 'gte',
    conditionValueText: '',
    actionId: 'connect.enviar_mensagem',
    actionValuesText: 'canal = email\nmodelo = confirmacao\nprioridade = normal',
    createdAt: now,
    updatedAt: now,
  }
}

function seedRule(patch: Partial<BridgeRule> & Pick<BridgeRule, 'name' | 'eventType' | 'actionId'>): BridgeRule {
  const now = new Date().toISOString()
  return {
    id: newId('regra'),
    description: '',
    enabled: true,
    conditionPath: '',
    conditionOperator: 'gte',
    conditionValueText: '',
    actionValuesText: bridgeAction(patch.actionId)?.sampleValuesText ?? 'registro = evento_processado',
    createdAt: now,
    updatedAt: now,
    ...patch,
  }
}

/** Regras de exemplo da ponte. Demonstração local: nada é enviado nem criado fora daqui. */
export function seedBridgeRules(): BridgeRule[] {
  const demo = 'Demonstração local da ponte: nenhum dado sai do navegador.'
  return [
    seedRule({
      name: 'Gestão → Connect: orçamento aprovado avisa o cliente',
      description: `${demo} Orçamento aprovado no Gestão prepara a confirmação pelo Connect. O Gestão continua gerando parcelas/agenda/projeto por dentro; a ponte só comunica.`,
      eventType: 'orcamento.aprovado',
      actionId: 'connect.enviar_mensagem',
      actionValuesText: 'canal = email\nmodelo = orcamento_aprovado\nprioridade = alta',
    }),
    seedRule({
      name: 'Gestão → Connect: orçamento parado vira follow-up',
      description: `${demo} Só roteia se estiver há 3 dias ou mais sem resposta.`,
      eventType: 'orcamento.sem_resposta',
      conditionPath: 'dias_sem_resposta',
      conditionOperator: 'gte',
      conditionValueText: '3',
      actionId: 'connect.agendar_followup',
      actionValuesText: 'em_dias = 1\nresponsavel = vendas\nmotivo = orcamento_sem_resposta',
    }),
    seedRule({
      name: 'Gestão → Connect: pagamento confirmado agradece',
      description: `${demo} Pagamento baixado no Gestão prepara confirmação e agradecimento pelo Connect.`,
      eventType: 'pagamento.confirmado',
      actionId: 'connect.registrar_comunicacao',
      actionValuesText: 'tipo = pagamento_confirmado\nresumo = agradecer_e_confirmar_recebimento',
    }),
    seedRule({
      name: 'Connect → Gestão: novo lead vira orçamento rascunho',
      description: `${demo} Lead que entrou no Connect abre um orçamento em rascunho no Gestão para a equipe completar.`,
      eventType: 'contato.novo_lead',
      conditionPath: 'consentimento',
      conditionOperator: 'eq',
      conditionValueText: 'true',
      actionId: 'gestao.criar_orcamento_rascunho',
      actionValuesText: 'origem = connect\nstatus = rascunho\nresponsavel = vendas',
    }),
    seedRule({
      name: 'Connect → Gestão: cliente respondeu vira tarefa',
      description: `${demo} Resposta do cliente no Connect vira tarefa de retorno no Gestão.`,
      eventType: 'contato.respondeu',
      actionId: 'gestao.criar_tarefa',
      actionValuesText: 'titulo = Retornar cliente que respondeu\nresponsavel = atendimento\nprioridade = alta',
    }),
    seedRule({
      name: 'Connect → Gestão: e-mail falhou marca o cadastro',
      description: `${demo} Falha de envio no Connect sinaliza o Gestão para corrigir o contato, sem insistir no mesmo endereço.`,
      eventType: 'email.falhou',
      actionId: 'gestao.atualizar_status',
      actionValuesText: 'novo_status = contato_revisar\norigem = connect_email_falhou',
    }),
    seedRule({
      name: 'Genérico: webhook recebido só registra',
      description: `${demo} Qualquer sistema externo pode entrar pela mesma ponte, sem depender do ecossistema MOVA.`,
      eventType: 'webhook.recebido',
      actionId: 'generic.registrar_evento',
      actionValuesText: 'registro = webhook_processado\nprioridade = normal',
      enabled: false,
    }),
  ]
}

/** Erros de edição de uma regra, em linguagem simples. */
export function bridgeRuleIssues(rule: BridgeRule): string[] {
  const issues: string[] = []
  if (!rule.name.trim()) issues.push('Dê um nome à regra.')
  if (!bridgeEvent(rule.eventType)) issues.push('Escolha um evento de origem válido.')
  if (!bridgeAction(rule.actionId)) issues.push('Escolha uma ação de destino válida.')
  if (rule.conditionPath.trim() && rule.conditionOperator !== 'exists' && !rule.conditionValueText.trim())
    issues.push('Informe o valor de comparação da condição, ou apague o campo para sempre rotear.')
  const parsed = parseKeyValues(rule.actionValuesText)
  if (Object.keys(parsed.values).length === 0)
    issues.push('Informe ao menos um valor da ação (chave = valor).')
  issues.push(...parsed.errors.map((e) => `Valores da ação: ${e}`))
  return issues
}

function getPath(source: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => {
    if (value === null || typeof value !== 'object') return undefined
    return (value as Record<string, unknown>)[key]
  }, source)
}

/** Condição simples da regra sobre o payload. Sem campo = sempre verdadeiro. */
export function evaluateBridgeCondition(
  payload: Record<string, unknown>,
  rule: Pick<BridgeRule, 'conditionPath' | 'conditionOperator' | 'conditionValueText'>,
): boolean {
  const path = rule.conditionPath.trim()
  if (!path) return true
  const actual = getPath(payload, path)
  const expected = parseScalar(rule.conditionValueText)
  switch (rule.conditionOperator) {
    case 'eq': return actual === expected
    case 'neq': return actual !== expected
    case 'gt': return typeof actual === 'number' && typeof expected === 'number' && actual > expected
    case 'gte': return typeof actual === 'number' && typeof expected === 'number' && actual >= expected
    case 'lt': return typeof actual === 'number' && typeof expected === 'number' && actual < expected
    case 'lte': return typeof actual === 'number' && typeof expected === 'number' && actual <= expected
    case 'contains':
      return typeof actual === 'string' && typeof expected === 'string' && actual.includes(expected)
    case 'exists': return actual !== undefined && actual !== null
    default: return false
  }
}

export interface BridgeRoute {
  rule: BridgeRule | null
  reason: string
}

/** Primeira regra ativa do evento cuja condição passa. Sem regra aplicável = ignorado, com motivo. */
export function routeBridgeEvent(
  eventType: BridgeEventType,
  payload: Record<string, unknown>,
  rules: BridgeRule[],
): BridgeRoute {
  const forEvent = rules.filter((r) => r.eventType === eventType)
  if (forEvent.length === 0)
    return { rule: null, reason: `Nenhuma regra da ponte escuta o evento ${eventType}.` }
  const enabled = forEvent.filter((r) => r.enabled)
  if (enabled.length === 0)
    return { rule: null, reason: `Há regra para ${eventType}, mas ela está pausada.` }
  const matched = enabled.find((r) => evaluateBridgeCondition(payload, r))
  if (!matched)
    return { rule: null, reason: `Regra(s) ativa(s) para ${eventType}, mas a condição não bateu com os dados do evento.` }
  return { rule: matched, reason: `Roteado pela regra "${matched.name}".` }
}

/**
 * Processa um evento da ponte localmente:
 * recebido → roteado → executado (simulado), ignorado ou erro.
 * A execução usa o motor de fluxos existente (gatilho → condição → valores da ação → finalizar),
 * sem nenhuma chamada externa.
 */
export async function processBridgeEvent(
  eventType: BridgeEventType,
  payload: Record<string, unknown>,
  rules: BridgeRule[],
): Promise<BridgeEventRecord> {
  const definition = bridgeEvent(eventType)
  const base: BridgeEventRecord = {
    id: newId('evento'),
    eventType,
    source: definition?.source ?? 'generic',
    receivedAt: new Date().toISOString(),
    payload,
    status: 'recebido',
    statusTrail: ['recebido'],
    ruleId: null,
    ruleName: null,
    actionId: null,
    actionLabel: null,
    destination: null,
    result: null,
    reason: null,
    error: null,
    simulated: true,
  }

  const { rule, reason } = routeBridgeEvent(eventType, payload, rules)
  if (!rule) {
    return { ...base, status: 'ignorado', statusTrail: ['recebido', 'ignorado'], reason }
  }

  const action = bridgeAction(rule.actionId)
  const routed: BridgeEventRecord = {
    ...base,
    status: 'roteado',
    statusTrail: ['recebido', 'roteado'],
    ruleId: rule.id,
    ruleName: rule.name,
    actionId: rule.actionId,
    actionLabel: action?.label ?? rule.actionId,
    destination: action?.destination ?? null,
    reason,
  }

  const issues = bridgeRuleIssues(rule)
  if (issues.length > 0) {
    return {
      ...routed,
      status: 'erro',
      statusTrail: ['recebido', 'roteado', 'erro'],
      error: issues.join(' '),
    }
  }

  const actionValues = parseKeyValues(rule.actionValuesText).values
  const hasCondition = rule.conditionPath.trim().length > 0
  const result = await executeWorkflow(
    {
      schemaVersion: 1,
      name: rule.name,
      trigger: { type: 'manual_trigger', config: {} },
      nodes: [
        { id: 'inicio', type: 'manual_trigger', config: { label: `Evento ${eventType}` } },
        ...(hasCondition
          ? [
              {
                id: 'condicao',
                type: 'condition' as const,
                config: {
                  label: 'Condição da regra',
                  path: rule.conditionPath.trim(),
                  operator: rule.conditionOperator,
                  value: parseScalar(rule.conditionValueText),
                },
              },
            ]
          : []),
        {
          id: 'acao',
          type: 'set_values',
          config: { label: action?.label ?? rule.actionId, values: actionValues },
        },
        ...(hasCondition
          ? [
              {
                id: 'sem_acao',
                type: 'set_values' as const,
                config: { label: 'Condição não bateu', values: { ponte_resultado: 'condicao_nao_bateu' } },
              },
            ]
          : []),
        { id: 'fim', type: 'finish', config: { label: 'Finalizar' } },
      ],
      edges: hasCondition
        ? [
            { from: 'inicio', to: 'condicao' },
            { from: 'condicao', to: 'acao', branch: 'true' as const },
            { from: 'condicao', to: 'sem_acao', branch: 'false' as const },
            { from: 'acao', to: 'fim' },
            { from: 'sem_acao', to: 'fim' },
          ]
        : [
            { from: 'inicio', to: 'acao' },
            { from: 'acao', to: 'fim' },
          ],
    },
    { input: { ...payload, ponte_evento: eventType, ponte_origem: base.source } },
  )

  if (result.status === 'failed') {
    return {
      ...routed,
      status: 'erro',
      statusTrail: ['recebido', 'roteado', 'erro'],
      result: result.context,
      error: result.error,
    }
  }

  return {
    ...routed,
    status: 'executado',
    statusTrail: ['recebido', 'roteado', 'executado'],
    result: {
      ...result.context,
      ponte_acao: rule.actionId,
      ponte_destino: action?.destination ?? null,
      ponte_simulado: true,
      ponte_observacao:
        'Ação simulada localmente: nada foi enviado ao Connect, criado no Gestão ou chamado fora do navegador.',
    },
  }
}
