import type { ConditionOperator, WorkflowStepResult } from './executeWorkflow.ts'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from './workflow-definition.ts'
import type { WorkflowStatus } from './types.ts'

export type EditorStepType = 'manual_trigger' | 'set_values' | 'condition' | 'finish'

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
}

export interface StoredWorkflow {
  id: string
  name: string
  description: string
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
  status: 'succeeded' | 'failed'
  startedAt: string
  finishedAt: string
  durationMs: number
  input: Record<string, unknown>
  context: Record<string, unknown>
  steps: WorkflowStepResult[]
  /** Rótulos legíveis por nodeId, capturados na hora da execução. */
  stepLabels: Record<string, string>
  error: string | null
}

export const STEP_TYPE_LABELS: Record<EditorStepType, string> = {
  manual_trigger: 'Gatilho manual',
  set_values: 'Definir valores',
  condition: 'Condição (se / senão)',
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
    trueValuesText: type === 'condition' ? 'resultado = aprovado' : '',
    falseValuesText: type === 'condition' ? 'resultado = revisar' : '',
  }
}

export function blankWorkflow(): StoredWorkflow {
  const now = new Date().toISOString()
  return {
    id: newId('fluxo'),
    name: 'Novo fluxo',
    description: '',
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
    step.type === 'condition' ? [`${step.id}_sim`, `${step.id}_nao`] : [step.id]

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
  return [
    {
      ...base,
      id: newId('fluxo'),
      name: 'Orçamento aprovado no Gestão → follow-up no Connect',
      description:
        'Demonstração local, sem conexão real: quando um orçamento é aprovado no MOVA Gestão, o Flow prepararia o follow-up ao cliente pelo MOVA Connect. Não duplica parcelas, agenda, projeto nem lista de materiais, que já são do Gestão.',
      sampleInputText: 'origem = mova_gestao\nevento = orcamento_aprovado\ncliente = Maria Silva\nambiente = cozinha\nvalor = 8500',
      steps: [
        seedStep('manual_trigger', 'Evento: orçamento aprovado (simulado)'),
        seedStep('set_values', 'Registrar triagem', {
          valuesText: 'etapa = follow_up\ncanal_destino = mova_connect\nresponsavel = atendimento',
        }),
        seedStep('condition', 'Valor alto?', {
          path: 'valor',
          operator: 'gte',
          valueText: '5000',
          trueValuesText: 'prioridade = alta\nacao_connect = enviar agradecimento e confirmar proximos passos\nproxima_acao = ligar hoje',
          falseValuesText: 'prioridade = normal\nacao_connect = enviar agradecimento padrao\nproxima_acao = aguardar retorno do cliente',
        }),
        seedStep('finish', 'Follow-up preparado (não enviado)'),
      ],
    },
    {
      ...base,
      id: newId('fluxo'),
      name: 'Lead no Connect → tarefa/orçamento no Gestão',
      description:
        'Demonstração local, sem conexão real: um lead ou resposta de campanha no MOVA Connect viraria tarefa e rascunho de orçamento no MOVA Gestão, conforme o canal.',
      sampleInputText: 'origem = mova_connect\nevento = novo_lead\ncliente = Joao Pedro\ncanal = whatsapp\nmensagem = Quero um armario sob medida',
      steps: [
        seedStep('manual_trigger', 'Evento: novo lead (simulado)'),
        seedStep('condition', 'Veio do WhatsApp?', {
          path: 'canal',
          operator: 'eq',
          valueText: 'whatsapp',
          trueValuesText:
            'acao_gestao = criar tarefa de atendimento e rascunho de orcamento\nprazo_resposta = 1 hora',
          falseValuesText:
            'acao_gestao = criar tarefa para pedir o WhatsApp do cliente\nprazo_resposta = mesmo dia',
        }),
        seedStep('set_values', 'Marcar atendimento', {
          valuesText: 'destino = mova_gestao\netapa = primeiro_contato\nstatus = aguardando_cliente',
        }),
        seedStep('finish', 'Tarefa preparada (não criada)'),
      ],
    },
    {
      ...base,
      status: 'paused',
      id: newId('fluxo'),
      name: 'Prazo vencendo no Gestão → alerta ao cliente',
      description:
        'Demonstração local e pausada, sem conexão real: um prazo perto do vencimento no MOVA Gestão geraria alerta interno e comunicação registrada ao cliente pelo MOVA Connect.',
      sampleInputText: 'origem = mova_gestao\nevento = prazo_vencendo\npedido = MOV-1042\ncliente = Ana Costa\ndias_restantes = 2',
      steps: [
        seedStep('manual_trigger', 'Evento: prazo vencendo (simulado)'),
        seedStep('condition', 'Faltam 3 dias ou menos?', {
          path: 'dias_restantes',
          operator: 'lte',
          valueText: '3',
          trueValuesText: 'alerta = urgente\nacao_connect = avisar o cliente sobre o prazo\nproxima_acao = priorizar producao',
          falseValuesText: 'alerta = dentro do prazo\nacao_connect = nenhuma por enquanto\nproxima_acao = seguir cronograma normal',
        }),
        seedStep('finish', 'Alerta preparado (não enviado)'),
      ],
    },
    {
      ...base,
      id: newId('fluxo'),
      name: 'Estoque mínimo / preço do MDF subiu → alerta de compras',
      description:
        'Demonstração local, sem conexão real: o MOVA Gestão avisaria estoque no mínimo ou alta no preço do MDF, e o Flow prepararia o alerta de compras com a prioridade.',
      sampleInputText: 'origem = mova_gestao\nevento = estoque_minimo\nmaterial = MDF branco 15mm\nestoque_atual = 2\nestoque_minimo = 5',
      steps: [
        seedStep('manual_trigger', 'Evento: estoque/preço (simulado)'),
        seedStep('condition', 'Estoque abaixo do mínimo?', {
          path: 'estoque_atual',
          operator: 'lt',
          valueText: '5',
          trueValuesText: 'prioridade = alta\nacao = cotar material hoje e conferir preco do MDF',
          falseValuesText: 'prioridade = normal\nacao = acompanhar preco na proxima compra',
        }),
        seedStep('finish', 'Alerta de compras preparado (não enviado)'),
      ],
    },
    {
      ...base,
      status: 'paused',
      id: newId('fluxo'),
      name: 'Resumo diário: contas vencendo e orçamentos sem resposta',
      description:
        'Demonstração local e pausada, sem conexão real: todo dia o Flow montaria o resumo (serviços, contas vencendo, material para comprar, orçamentos sem resposta) para envio pelo canal que o João escolher.',
      sampleInputText: 'origem = mova_gestao\nevento = resumo_diario\ncontas_vencendo = 2\norcamentos_sem_resposta = 3',
      steps: [
        seedStep('manual_trigger', 'Evento: resumo diário (simulado)'),
        seedStep('condition', 'Tem orçamento sem resposta?', {
          path: 'orcamentos_sem_resposta',
          operator: 'gt',
          valueText: '0',
          trueValuesText: 'destaque = cobrar retorno dos orcamentos\nacao_connect = preparar follow-up aos clientes',
          falseValuesText: 'destaque = nenhum orcamento parado\nacao_connect = nenhuma por enquanto',
        }),
        seedStep('set_values', 'Montar resumo', {
          valuesText: 'resumo = servicos do dia, contas vencendo, material para comprar e orcamentos sem resposta',
        }),
        seedStep('finish', 'Resumo preparado (não enviado)'),
      ],
    },
  ]
}
