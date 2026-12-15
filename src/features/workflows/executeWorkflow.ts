import type { WorkflowDefinition, WorkflowNode } from './workflow-definition.ts'
import { validateWorkflow } from './validateWorkflow.ts'

export type ConditionOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'exists'
export interface WorkflowExecutionInput {
  input?: Record<string, unknown>
  maxSteps?: number
}
export interface WorkflowStepResult {
  nodeId: string
  type: WorkflowNode['type']
  status: 'succeeded'
  startedAt: string
  finishedAt: string
  output?: unknown
}
export type WorkflowExecutionResult =
  | { status: 'succeeded'; context: Record<string, unknown>; steps: WorkflowStepResult[] }
  | { status: 'failed'; context: Record<string, unknown>; steps: WorkflowStepResult[]; error: string }

const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

function assignSafe(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(source)) {
    if (!BLOCKED_KEYS.has(key)) target[key] = value
  }
}

function getPath(source: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => {
    if (value === null || typeof value !== 'object') return undefined
    return (value as Record<string, unknown>)[key]
  }, source)
}

function evaluateCondition(context: Record<string, unknown>, config: Record<string, unknown>): boolean {
  const path = typeof config.path === 'string' ? config.path : ''
  const operator = config.operator as ConditionOperator
  const actual = getPath(context, path)
  const expected = config.value
  switch (operator) {
    case 'eq': return actual === expected
    case 'neq': return actual !== expected
    case 'gt': return typeof actual === 'number' && typeof expected === 'number' && actual > expected
    case 'gte': return typeof actual === 'number' && typeof expected === 'number' && actual >= expected
    case 'lt': return typeof actual === 'number' && typeof expected === 'number' && actual < expected
    case 'lte': return typeof actual === 'number' && typeof expected === 'number' && actual <= expected
    case 'contains': return typeof actual === 'string' && typeof expected === 'string' && actual.includes(expected)
    case 'exists': return actual !== undefined && actual !== null
    default: throw new Error(`Operador de condição não suportado: ${String(operator)}`)
  }
}

function nextNodeId(
  definition: WorkflowDefinition,
  node: WorkflowNode,
  branch?: 'true' | 'false',
): string | undefined {
  const outgoing = definition.edges.filter((edge) => edge.from === node.id)
  if (node.type === 'condition') {
    return outgoing.find((edge) => edge.branch === branch)?.to
  }
  return outgoing.find((edge) => edge.branch === undefined)?.to
}

/** Executes only deterministic, in-process MVP nodes. It never evaluates arbitrary code or calls external services. */
export async function executeWorkflow(
  definition: WorkflowDefinition,
  options: WorkflowExecutionInput = {},
): Promise<WorkflowExecutionResult> {
  const issues = validateWorkflow(definition)
  const context: Record<string, unknown> = {}
  if (options.input) assignSafe(context, options.input)
  const steps: WorkflowStepResult[] = []
  if (issues.length) {
    return { status: 'failed', context, steps, error: issues.map((issue) => issue.message).join(' ') }
  }

  const nodes = new Map(definition.nodes.map((node) => [node.id, node]))
  const trigger = definition.nodes.find((node) => node.type === 'manual_trigger')
  if (!trigger) return { status: 'failed', context, steps, error: 'Gatilho manual não encontrado.' }

  let currentId: string | undefined = trigger.id
  const maxSteps = Math.min(Math.max(options.maxSteps ?? 50, 1), 100)
  const visited = new Set<string>()

  try {
    while (currentId) {
      if (steps.length >= maxSteps) throw new Error('Limite de etapas da execução excedido.')
      if (visited.has(currentId)) throw new Error('Ciclo detectado durante a execução.')
      visited.add(currentId)
      const node = nodes.get(currentId)
      if (!node) throw new Error(`Nó não encontrado: ${currentId}`)
      const startedAt = new Date().toISOString()
      let output: unknown
      let branch: 'true' | 'false' | undefined

      switch (node.type) {
        case 'manual_trigger':
          output = { received: true }
          break
        case 'set_values': {
          const values = node.config.values
          if (!values || typeof values !== 'object' || Array.isArray(values)) {
            throw new Error(`Configuração de valores inválida no nó ${node.id}.`)
          }
          assignSafe(context, values as Record<string, unknown>)
          output = values
          break
        }
        case 'condition':
          branch = evaluateCondition(context, node.config) ? 'true' : 'false'
          output = { result: branch === 'true' }
          break
        case 'finish':
          steps.push({ nodeId: node.id, type: node.type, status: 'succeeded', startedAt, finishedAt: new Date().toISOString(), output })
          return { status: 'succeeded', context, steps }
        default: {
          const unsupported: never = node.type
          throw new Error(`Tipo de nó não suportado: ${String(unsupported)}`)
        }
      }

      steps.push({ nodeId: node.id, type: node.type, status: 'succeeded', startedAt, finishedAt: new Date().toISOString(), output })
      currentId = nextNodeId(definition, node, branch)
      if (!currentId) throw new Error(`Próximo caminho não configurado após o nó ${node.id}.`)
    }
    throw new Error('O fluxo terminou sem um nó de finalização.')
  } catch (error) {
    return {
      status: 'failed',
      context,
      steps,
      error: error instanceof Error ? error.message : 'Falha desconhecida na execução.',
    }
  }
}
