import type { ConditionOperator, PendingStep, WaitMode, WaitUnit, WorkflowStepResult } from './executeWorkflow.ts'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from './workflow-definition.ts'
import type { WorkflowStatus } from './types.ts'

export type EditorStepType = 'manual_trigger' | 'set_values' | 'condition' | 'approval' | 'wait' | 'finish'

export interface EditorStep {
  id: string
  type: EditorStepType
  label: string
  /** Texto "chave = valor", uma linha por valor (set_values). */
  valuesText: string
  /** Condição */
  path: string
  operator: ConditionOperator
  valueText: string
  trueValuesText: string
  falseValuesText: string
  /** Aprovação humana (opcional p/ etapas salvas em versões anteriores). */
  approvalTitle?: string
  approvalMessage?: string
  /** Espera (opcional p/ etapas salvas em versões anteriores). */
  waitMode?: WaitMode
  waitAmount?: number
  waitUnit?: WaitUnit
  waitUntilTime?: string
}

export const WORKFLOW_CATEGORIES = [
  'Vendas',
  'Atendimento',
  'Financeiro',
  'Operações',
  'Marketing',
  'Administrativo',
  'Geral',
] as const

export type WorkflowCategory = (typeof WORKFLOW_CATEGORIES)[number]

export interface StoredWorkflow {
  id: string
  name: string
  description: string
  /** Área do negócio (templates genéricos); opcional para fluxos salvos em versões anteriores. */
  category?: WorkflowCategory
  status: WorkflowStatus
  createdAt: string
  updatedAt: string
  steps: EditorStep[]
  sampleInputText: string
}

export interface StoredExecution {
  id: string
  workflowId: string
  workflowName: string
  status: 'succeeded' | 'failed' | 'waiting_approval' | 'waiting' | 'rejected'
  startedAt: string
  finishedAt: string
  durationMs: number
  input: Record<string, unknown>
  context: Record<string, unknown>
  steps: WorkflowStepResult[]
  /** Rótulos legíveis por nodeId, capturados na hora da execução. */
  stepLabels: Record<string, string>
  error: string | null
  /** Pausa atual (aprovação/espera), persistida para sobreviver a recarregar. */
  pending?: PendingStep | null
  /** Fotografia da definição na hora da execução, para retomar mesmo se o fluxo for editado. */
  definition?: WorkflowDefinition | null
}

export const EXECUTION_STATUS_LABELS: Record<StoredExecution['status'], string> = {
  succeeded: 'Concluída com sucesso',
  failed: 'Falhou',
  waiting_approval: 'Aguardando aprovação',
  waiting: 'Aguardando (espera)',
  rejected: 'Encerrada por recusa',
}

export const STEP_TYPE_LABELS: Record<EditorStepType, string> = {
  manual_trigger: 'Gatilho manual',
  set_values: 'Definir valores',
  condition: 'Condição (se / senão)',
  approval: 'Aprovação humana',
  wait: 'Esperar',
  finish: 'Finalizar',
}

export const OPERATOR_LABELS: Record<ConditionOperator, string> = {
  eq: 'é igual a',
  neq: 'é diferente de',
  gt: 'é maior que',
  gte: 'é maior ou igual a',
  lt: 'é menor que',
  lte: 'é menor ou igual a',
  contains: 'contém o texto',
  exists: 'existe (foi preenchido)',
}

let counter = 0
export function newId(prefix: string): string {
  counter += 1
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${random}${counter}`
}

export function makeStep(type: EditorStepType, label?: string): EditorStep {
  return {
    id: newId('etapa'),
    type,
    label: label ?? STEP_TYPE_LABELS[type],
    valuesText: type === 'set_values' ? 'status = novo' : '',
    path: type === 'condition' ? 'valor' : '',
    operator: 'gte',
    valueText: type === 'condition' ? '1000' : '',
    trueValuesText:
      type === 'condition' ? 'resultado = aprovado' : type === 'approval' ? 'aprovacao = aprovada\nproxima_acao = seguir o fluxo' : '',
    falseValuesText:
      type === 'condition' ? 'resultado = revisar' : type === 'approval' ? 'aprovacao = recusada\nproxima_acao = encerrar e registrar o motivo' : '',
    approvalTitle: type === 'approval' ? 'Aprovar esta ação?' : '',
    approvalMessage:
      type === 'approval' ? 'Confira os dados da execução e aprove para o fluxo continuar, ou recuse para seguir o ramo de recusa.' : '',
    waitMode: 'duration',
    waitAmount: type === 'wait' ? 2 : 1,
    waitUnit: 'days',
    waitUntilTime: '09:00',
  }
}

export function blankWorkflow(): StoredWorkflow {
  const now = new Date().toISOString()
  return {
    id: newId('fluxo'),
    name: 'Novo fluxo',
    description: '',
    category: 'Geral',
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    sampleInputText: 'cliente = Maria\nvalor = 1500',
    steps: [
      makeStep('manual_trigger', 'Início manual'),
      makeStep('set_values', 'Marcar como novo'),
      makeStep('finish', 'Finalizar'),
    ],
  }
}

/** Converte "1500", "true", "\"texto\"" ou texto puro em valor JS. */
export function parseScalar(raw: string): unknown {
  const text = raw.trim()
  if (text === 'true') return true
  if (text === 'false') return false
  if (text === 'null') return null
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text)
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1)
  }
  return text
}

export interface ParseResult {
  values: Record<string, unknown>
  errors: string[]
}

/** Lê linhas "chave = valor". Linhas vazias e comentários com # são ignorados. */
export function parseKeyValues(text: string): ParseResult {
  const values: Record<string, unknown> = {}
  const errors: string[] = []
  text.split('\n').forEach((line, index) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const eq = trimmed.indexOf('=')
    if (eq <= 0) {
      errors.push(`Linha ${index + 1}: use o formato chave = valor.`)
      return
    }
    const key = trimmed.slice(0, eq).trim()
    if (!/^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(key)) {
      errors.push(`Linha ${index + 1}: chave "${key}" inválida (use letras, números e _).`)
      return
    }
    if (['__proto__', 'prototype', 'constructor'].includes(key)) {
      errors.push(`Linha ${index + 1}: chave "${key}" não é permitida.`)
      return
    }
    values[key] = parseScalar(trimmed.slice(eq + 1))
  })
  return { values, errors }
}

export function formatKeyValues(values: Record<string, unknown>): string {
  return Object.entries(values)
    .map(([key, value]) => `${key} = ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join('\n')
}

/** Erros de edição (antes mesmo do validador do motor), em linguagem simples. */
export function editorIssues(workflow: StoredWorkflow): string[] {
  const issues: string[] = []
  if (!workflow.name.trim()) issues.push('Dê um nome ao fluxo.')
  const triggers = workflow.steps.filter((s) => s.type === 'manual_trigger')
  const finishes = workflow.steps.filter((s) => s.type === 'finish')
  if (triggers.length !== 1) issues.push('O fluxo precisa de exatamente um gatilho manual.')
  if (finishes.length !== 1) issues.push('O fluxo precisa de exatamente uma etapa de finalizar.')
  if (workflow.steps[0]?.type !== 'manual_trigger')
    issues.push('A primeira etapa deve ser o gatilho manual.')
  if (workflow.steps[workflow.steps.length - 1]?.type !== 'finish')
    issues.push('A última etapa deve ser finalizar.')
  for (const step of workflow.steps) {
    const label = step.label.trim() || STEP_TYPE_LABELS[step.type]
    if (step.type === 'set_values') {
      const parsed = parseKeyValues(step.valuesText)
      if (Object.keys(parsed.values).length === 0)
        issues.push(`"${label}": informe ao menos um valor (chave = valor).`)
      issues.push(...parsed.errors.map((e) => `"${label}": ${e}`))
    }
    if (step.type === 'condition') {
      if (!step.path.trim())
        issues.push(`"${label}": informe qual campo será comparado (ex.: valor).`)
      if (step.operator !== 'exists' && !step.valueText.trim())
        issues.push(`"${label}": informe o valor de comparação.`)
      for (const [name, text] of [
        ['se for verdade', step.trueValuesText],
        ['se for falso', step.falseValuesText],
      ] as const) {
        const parsed = parseKeyValues(text)
        if (Object.keys(parsed.values).length === 0)
          issues.push(`"${label}" (${name}): informe ao menos um valor (chave = valor).`)
        issues.push(...parsed.errors.map((e) => `"${label}" (${name}): ${e}`))
      }
    }
    if (step.type === 'approval') {
      if (!(step.approvalTitle ?? '').trim())
        issues.push(`"${label}": informe o título do que será aprovado.`)
      for (const [name, text] of [
        ['se aprovar', step.trueValuesText],
        ['se recusar', step.falseValuesText],
      ] as const) {
        const parsed = parseKeyValues(text)
        if (Object.keys(parsed.values).length === 0)
          issues.push(`"${label}" (${name}): informe ao menos um valor (chave = valor).`)
        issues.push(...parsed.errors.map((e) => `"${label}" (${name}): ${e}`))
      }
    }
    if (step.type === 'wait') {
      const mode = step.waitMode ?? 'duration'
      if (mode === 'until_time') {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(step.waitUntilTime ?? ''))
          issues.push(`"${label}": informe um horário válido para esperar até (HH:MM).`)
      } else if (!step.waitAmount || !Number.isFinite(step.waitAmount) || step.waitAmount <= 0) {
        issues.push(`"${label}": informe uma duração de espera maior que zero.`)
      }
    }
  }
  const input = parseKeyValues(workflow.sampleInputText)
  issues.push(...input.errors.map((e) => `Entrada de exemplo: ${e}`))
  return issues
}

/**
 * Converte as etapas do editor na definição que o motor executa.
 * Uma condição vira 3 nós: condição + definir valores (sim) + definir valores (não),
 * e os dois ramos voltam para a próxima etapa.
 */
export function toDefinition(workflow: StoredWorkflow): WorkflowDefinition {
  const nodes: WorkflowNode[] = []
  const edges: WorkflowEdge[] = []
  const entryId = (step: EditorStep) => step.id
  const exitIds = (step: EditorStep): string[] =>
    step.type === 'condition' || step.type === 'approval' ? [`${step.id}_sim`, `${step.id}_nao`] : [step.id]

  workflow.steps.forEach((step, index) => {
    if (step.type === 'condition') {
      nodes.push({
        id: step.id,
        type: 'condition',
        config: {
          label: step.label,
          path: step.path.trim(),
          operator: step.operator,
          value: parseScalar(step.valueText),
        },
      })
      nodes.push({
        id: `${step.id}_sim`,
        type: 'set_values',
        config: { label: `${step.label} — sim`, values: parseKeyValues(step.trueValuesText).values },
      })
      nodes.push({
        id: `${step.id}_nao`,
        type: 'set_values',
        config: { label: `${step.label} — não`, values: parseKeyValues(step.falseValuesText).values },
      })
      edges.push({ from: step.id, to: `${step.id}_sim`, branch: 'true' })
      edges.push({ from: step.id, to: `${step.id}_nao`, branch: 'false' })
    } else if (step.type === 'approval') {
      nodes.push({
        id: step.id,
        type: 'approval',
        config: {
          label: step.label,
          title: (step.approvalTitle ?? '').trim() || step.label,
          message: step.approvalMessage ?? '',
        },
      })
      nodes.push({
        id: `${step.id}_sim`,
        type: 'set_values',
        config: { label: `${step.label} — aprovada`, values: parseKeyValues(step.trueValuesText).values },
      })
      nodes.push({
        id: `${step.id}_nao`,
        type: 'set_values',
        config: { label: `${step.label} — recusada`, values: parseKeyValues(step.falseValuesText).values },
      })
      edges.push({ from: step.id, to: `${step.id}_sim`, branch: 'true' })
      edges.push({ from: step.id, to: `${step.id}_nao`, branch: 'false' })
    } else if (step.type === 'wait') {
      nodes.push({
        id: step.id,
        type: 'wait',
        config: {
          label: step.label,
          mode: step.waitMode ?? 'duration',
          amount: step.waitAmount ?? 1,
          unit: step.waitUnit ?? 'days',
          untilTime: step.waitUntilTime ?? '09:00',
        },
      })
    } else if (step.type === 'set_values') {
      nodes.push({
        id: step.id,
        type: 'set_values',
        config: { label: step.label, values: parseKeyValues(step.valuesText).values },
      })
    } else {
      nodes.push({ id: step.id, type: step.type, config: { label: step.label } })
    }

    const next = workflow.steps[index + 1]
    if (next) {
      for (const from of exitIds(step)) edges.push({ from, to: entryId(next) })
    }
  })

  return {
    schemaVersion: 1,
    name: workflow.name.trim(),
    trigger: { type: 'manual_trigger', config: {} },
    nodes,
    edges,
  }
}

export function stepLabels(workflow: StoredWorkflow): Record<string, string> {
  const labels: Record<string, string> = {}
  for (const step of workflow.steps) {
    labels[step.id] = step.label.trim() || STEP_TYPE_LABELS[step.type]
    if (step.type === 'condition') {
      labels[`${step.id}_sim`] = `${labels[step.id]} — sim`
      labels[`${step.id}_nao`] = `${labels[step.id]} — não`
    }
    if (step.type === 'approval') {
      labels[`${step.id}_sim`] = `${labels[step.id]} — aprovada`
      labels[`${step.id}_nao`] = `${labels[step.id]} — recusada`
    }
  }
  return labels
}

function seedStep(
  type: EditorStepType,
  label: string,
  patch: Partial<EditorStep> = {},
): EditorStep {
  return { ...makeStep(type, label), ...patch }
}

export function seedWorkflows(): StoredWorkflow[] {
  const now = new Date().toISOString()
  const base = { status: 'active' as WorkflowStatus, createdAt: now, updatedAt: now }
  const demo =
    'Template genérico de demonstração local, sem conexão real: nenhum dado sai do navegador e nenhuma mensagem é enviada. Edite ou exclua livremente.'
  return [
    {
      ...base,
      category: 'Vendas' as WorkflowCategory,
      id: newId('fluxo'),
      name: 'Novo lead → qualificação e follow-up',
      description: `[Vendas] ${demo} Quando um lead chega (site, WhatsApp, indicação ou campanha), o Flow classifica a oportunidade e prepara o próximo contato.`,
      sampleInputText: 'origem = site\nevento = novo_lead\ncliente = Maria Silva\ncanal = whatsapp\nvalor_potencial = 8500',
      steps: [
        seedStep('manual_trigger', 'Evento: novo lead (simulado)'),
        seedStep('set_values', 'Registrar triagem', {
          valuesText: 'etapa = qualificacao\nresponsavel = vendas\nstatus = novo_lead',
        }),
        seedStep('condition', 'Oportunidade de valor alto?', {
          path: 'valor_potencial',
          operator: 'gte',
          valueText: '5000',
          trueValuesText: 'prioridade = alta\nacao = contato personalizado hoje\nproxima_acao = ligar e agendar reuniao',
          falseValuesText: 'prioridade = normal\nacao = enviar apresentacao e perguntas de qualificacao\nproxima_acao = aguardar retorno do cliente',
        }),
        seedStep('finish', 'Follow-up preparado (não enviado)'),
      ],
    },
    {
      ...base,
      category: 'Vendas' as WorkflowCategory,
      id: newId('fluxo'),
      name: 'Proposta sem resposta → espera, aprovação e follow-up',
      description: `[Vendas] ${demo} Proposta enviada e sem retorno há alguns dias vira lembrete educado e tarefa para o responsável.`,
      sampleInputText: 'evento = proposta_sem_resposta\ncliente = Joao Pedro\nproposta = PROP-1042\ndias_sem_resposta = 4\nvalor = 3200',
      steps: [
        seedStep('manual_trigger', 'Evento: proposta parada (simulado)'),
        seedStep('wait', 'Esperar 2 dias antes do follow-up', {
          waitMode: 'duration', waitAmount: 2, waitUnit: 'days',
        }),
        seedStep('condition', 'Está há 3 dias ou mais sem resposta?', {
          path: 'dias_sem_resposta',
          operator: 'gte',
          valueText: '3',
          trueValuesText: 'prioridade = alta\nacao = enviar lembrete e oferecer tirar duvidas\nproxima_acao = ligar amanha se nao responder',
          falseValuesText: 'prioridade = normal\nacao = aguardar mais um pouco\nproxima_acao = revisar em 2 dias',
        }),
        seedStep('approval', 'Aprovar o follow-up', {
          approvalTitle: 'Enviar follow-up desta proposta?',
          approvalMessage: 'A proposta ficou sem resposta. Aprove para preparar o lembrete educado, ou recuse para encerrar sem insistir.',
          trueValuesText: 'aprovacao = aprovada\nacao = enviar lembrete e oferecer tirar duvidas',
          falseValuesText: 'aprovacao = recusada\nacao = nao insistir\nproxima_acao = registrar recusa e encerrar',
        }),
        seedStep('finish', 'Lembrete preparado (não enviado)'),
      ],
    },
    {
      ...base,
      category: 'Financeiro' as WorkflowCategory,
      id: newId('fluxo'),
      name: 'Pagamento confirmado → aprovação e confirmação ao cliente',
      description: `[Financeiro] ${demo} Pagamento confirmado gera confirmação ao cliente, baixa na rotina financeira e a próxima tarefa da equipe.`,
      sampleInputText: 'evento = pagamento_confirmado\ncliente = Ana Costa\nvalor = 1500\nforma_pagamento = pix',
      steps: [
        seedStep('manual_trigger', 'Evento: pagamento confirmado (simulado)'),
        seedStep('set_values', 'Registrar pagamento', {
          valuesText: 'etapa = pos_pagamento\nstatus_financeiro = pago\nresponsavel = financeiro',
        }),
        seedStep('condition', 'Valor de 1000 ou mais?', {
          path: 'valor',
          operator: 'gte',
          valueText: '1000',
          trueValuesText: 'prioridade = alta\nacao = enviar confirmacao e recibo\nproxima_acao = agendar entrega ou inicio do servico',
          falseValuesText: 'prioridade = normal\nacao = enviar confirmacao padrao\nproxima_acao = seguir fluxo normal do pedido',
        }),
        seedStep('approval', 'Aprovar a confirmação ao cliente', {
          approvalTitle: 'Confirmar o pagamento ao cliente?',
          approvalMessage: 'Confira cliente e valor. Aprove para preparar a confirmação e a próxima tarefa, ou recuse para revisar antes de avisar.',
          trueValuesText: 'aprovacao = aprovada\nacao = enviar confirmacao ao cliente',
          falseValuesText: 'aprovacao = recusada\nacao = revisar pagamento antes de confirmar',
        }),
        seedStep('finish', 'Confirmação preparada (não enviada)'),
      ],
    },
    {
      ...base,
      category: 'Operações' as WorkflowCategory,
      id: newId('fluxo'),
      name: 'Pedido aprovado → operação e aviso ao cliente',
      description: `[Operações] ${demo} Pedido ou serviço aprovado entra na operação com responsável e prazo, e o cliente recebe o aviso de próximos passos. Serve para comércio, serviços, clínicas, oficinas, marcenarias e qualquer negócio que entrega algo.`,
      sampleInputText: 'evento = pedido_aprovado\ncliente = Carlos Lima\npedido = PED-208\nvalor = 4200\nprazo_dias = 7',
      steps: [
        seedStep('manual_trigger', 'Evento: pedido aprovado (simulado)'),
        seedStep('set_values', 'Abrir operação', {
          valuesText: 'etapa = operacao\nstatus = em_andamento\nresponsavel = operacoes',
        }),
        seedStep('condition', 'Prazo curto (até 7 dias)?', {
          path: 'prazo_dias',
          operator: 'lte',
          valueText: '7',
          trueValuesText: 'prioridade = alta\nacao = avisar cliente e priorizar na fila\nproxima_acao = confirmar prazo com a equipe hoje',
          falseValuesText: 'prioridade = normal\nacao = avisar cliente com o cronograma\nproxima_acao = seguir fila normal',
        }),
        seedStep('finish', 'Operação preparada (não criada fora daqui)'),
      ],
    },
    {
      ...base,
      category: 'Marketing' as WorkflowCategory,
      id: newId('fluxo'),
      name: 'Cliente inativo ou aniversário → reativação',
      description: `[Marketing/Atendimento] ${demo} Cliente sem comprar há muito tempo, ou fazendo aniversário, entra numa ação de relacionamento com consentimento e opção de descadastro quando houver envio real.`,
      sampleInputText: 'evento = cliente_inativo\ncliente = Fernanda Alves\ndias_inativo = 120\naniversario_este_mes = true',
      steps: [
        seedStep('manual_trigger', 'Evento: reativação (simulado)'),
        seedStep('condition', 'Inativo há 90 dias ou mais?', {
          path: 'dias_inativo',
          operator: 'gte',
          valueText: '90',
          trueValuesText: 'prioridade = alta\nacao = mensagem de reativacao com beneficio\nproxima_acao = acompanhar resposta por 7 dias',
          falseValuesText: 'prioridade = normal\nacao = mensagem de relacionamento ou aniversario\nproxima_acao = manter na rotina de contato',
        }),
        seedStep('finish', 'Reativação preparada (não enviada)'),
      ],
    },
    {
      ...base,
      status: 'paused',
      category: 'Administrativo' as WorkflowCategory,
      id: newId('fluxo'),
      name: 'Tarefa ou prazo vencendo → alerta',
      description: `[Administrativo/Operações] ${demo} Tarefa, contrato, conta ou prazo perto do vencimento gera alerta interno antes de virar problema.`,
      sampleInputText: 'evento = prazo_vencendo\ntarefa = Renovar contrato\nresponsavel = administrativo\ndias_restantes = 2',
      steps: [
        seedStep('manual_trigger', 'Evento: prazo vencendo (simulado)'),
        seedStep('condition', 'Faltam 3 dias ou menos?', {
          path: 'dias_restantes',
          operator: 'lte',
          valueText: '3',
          trueValuesText: 'alerta = urgente\nacao = avisar responsavel e gestor\nproxima_acao = resolver ou renegociar hoje',
          falseValuesText: 'alerta = dentro do prazo\nacao = nenhuma por enquanto\nproxima_acao = seguir acompanhamento normal',
        }),
        seedStep('finish', 'Alerta preparado (não enviado)'),
      ],
    },
  ]
}
