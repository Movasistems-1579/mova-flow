import type {
  WorkflowDefinition,
  WorkflowValidationIssue,
} from './workflow-definition.ts'

const MAX_NODES = 30
const MAX_EDGES = 60
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/

/** Validates the MVP workflow graph. It does not execute user-supplied code. */
export function validateWorkflow(
  definition: WorkflowDefinition,
): WorkflowValidationIssue[] {
  const issues: WorkflowValidationIssue[] = []

  if (definition.schemaVersion !== 1) {
    issues.push({ code: 'UNSUPPORTED_SCHEMA', message: 'Versão de definição não suportada.' })
  }
  if (!definition.name.trim()) {
    issues.push({ code: 'EMPTY_NAME', message: 'O fluxo precisa ter um nome.' })
  }
  if (definition.nodes.length === 0 || definition.nodes.length > MAX_NODES) {
    issues.push({ code: 'NODE_LIMIT', message: `O fluxo deve ter entre 1 e ${MAX_NODES} nós.` })
  }
  if (definition.edges.length > MAX_EDGES) {
    issues.push({ code: 'EDGE_LIMIT', message: `O fluxo pode ter no máximo ${MAX_EDGES} conexões.` })
  }

  const nodesById = new Map<string, (typeof definition.nodes)[number]>()
  for (const node of definition.nodes) {
    if (!ID_PATTERN.test(node.id)) {
      issues.push({ code: 'INVALID_NODE_ID', message: 'Identificador de nó inválido.', nodeId: node.id })
    }
    if (nodesById.has(node.id)) {
      issues.push({ code: 'DUPLICATE_NODE_ID', message: 'Identificador de nó duplicado.', nodeId: node.id })
    }
    nodesById.set(node.id, node)
  }

  const triggers = definition.nodes.filter((node) => node.type === 'manual_trigger')
  const finishes = definition.nodes.filter((node) => node.type === 'finish')
  if (triggers.length !== 1) {
    issues.push({ code: 'TRIGGER_COUNT', message: 'O fluxo precisa ter exatamente um gatilho manual.' })
  }
  if (finishes.length < 1) {
    issues.push({ code: 'MISSING_FINISH', message: 'O fluxo precisa ter ao menos um nó de finalização.' })
  }
  if (definition.trigger.type !== 'manual_trigger') {
    issues.push({ code: 'TRIGGER_MISMATCH', message: 'O gatilho declarado não é suportado no MVP.' })
  }

  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, number>()
  for (const edge of definition.edges) {
    if (!nodesById.has(edge.from) || !nodesById.has(edge.to)) {
      issues.push({ code: 'DANGLING_EDGE', message: `Conexão ${edge.from} → ${edge.to} aponta para nó inexistente.` })
      continue
    }
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to])
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1)
  }

  if (triggers.length === 1) {
    const trigger = triggers[0]
    if ((incoming.get(trigger.id) ?? 0) > 0) {
      issues.push({ code: 'TRIGGER_HAS_INPUT', message: 'O gatilho não pode receber conexões.', nodeId: trigger.id })
    }
    const reachable = new Set<string>()
    const visiting = new Set<string>()
    const visited = new Set<string>()
    let hasCycle = false

    const walk = (nodeId: string): void => {
      if (visiting.has(nodeId)) {
        hasCycle = true
        return
      }
      if (visited.has(nodeId)) return
      visiting.add(nodeId)
      reachable.add(nodeId)
      for (const next of outgoing.get(nodeId) ?? []) walk(next)
      visiting.delete(nodeId)
      visited.add(nodeId)
    }

    walk(trigger.id)
    if (hasCycle) {
      issues.push({ code: 'CYCLE_DETECTED', message: 'Ciclos não são permitidos no MVP.' })
    }
    if (!finishes.some((node) => reachable.has(node.id))) {
      issues.push({ code: 'FINISH_UNREACHABLE', message: 'É necessário um caminho do gatilho até a finalização.' })
    }
    for (const node of definition.nodes) {
      if (!reachable.has(node.id)) {
        issues.push({ code: 'UNREACHABLE_NODE', message: 'Existe um nó que não pode ser alcançado pelo gatilho.', nodeId: node.id })
      }
    }
  }

  for (const node of definition.nodes) {
    if (node.type === 'manual_trigger' && node.id !== triggers[0]?.id) continue
    if (!['manual_trigger', 'set_values', 'condition', 'approval', 'wait', 'finish'].includes(node.type)) {
      issues.push({ code: 'UNSUPPORTED_NODE', message: 'Tipo de nó não suportado no MVP.', nodeId: node.id })
    }
  }

  for (const node of definition.nodes) {
    if (node.type === 'approval') {
      const title = node.config.title
      if (typeof title !== 'string' || !title.trim())
        issues.push({ code: 'APPROVAL_TITLE', message: 'A etapa de aprovação precisa de um título claro do que será aprovado.', nodeId: node.id })
    }
    if (node.type === 'wait') {
      const mode = node.config.mode
      if (mode === 'until_time') {
        const until = node.config.untilTime
        if (typeof until !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(until))
          issues.push({ code: 'WAIT_UNTIL_TIME', message: 'A espera até horário precisa de um horário válido (HH:MM).', nodeId: node.id })
      } else if (mode === 'duration' || mode === 'business_days' || mode === undefined) {
        const amount = node.config.amount
        if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0)
          issues.push({ code: 'WAIT_AMOUNT', message: 'A etapa de espera precisa de uma duração maior que zero.', nodeId: node.id })
        const unit = node.config.unit
        if (mode !== 'business_days' && unit !== undefined && !['minutes', 'hours', 'days'].includes(String(unit)))
          issues.push({ code: 'WAIT_UNIT', message: 'Unidade de espera inválida (minutos, horas ou dias).', nodeId: node.id })
      } else {
        issues.push({ code: 'WAIT_MODE', message: 'Modo de espera não suportado.', nodeId: node.id })
      }
    }
  }

  return issues
}
