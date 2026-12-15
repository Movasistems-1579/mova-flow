import type { WorkflowDefinition, WorkflowNode } from './workflow-definition.ts'
import { validateWorkflow } from './validateWorkflow.ts'

export type ConditionOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'exists'

export type ApprovalDecision = 'approved' | 'rejected'
export type WaitMode = 'duration' | 'business_days' | 'until_time'
export type WaitUnit = 'minutes' | 'hours' | 'days'

export interface PendingApproval {
  kind: 'approval'
  nodeId: string
  title: string
  message: string
  requestedAt: string
  /** Variáveis no momento da pausa, para a pessoa decidir com contexto. */
  variables: Record<string, unknown>
}

export interface PendingWait {
  kind: 'wait'
  nodeId: string
  label: string
  requestedAt: string
  resumeAt: string
  description: string
}

export type PendingStep = PendingApproval | PendingWait

export interface WorkflowResumeInput {
  /** Nó onde a execução pausou (aprovação ou espera). */
  nodeId: string
  context: Record<string, unknown>
  steps: WorkflowStepResult[]
  /** Decisão humana, quando a pausa é de aprovação. */
  decision?: ApprovalDecision
  /** Quem decidiu, registrado localmente. Nunca invente identidade real. */
  decidedBy?: string
  /** Avançar uma espera antes do vencimento (demonstração local, rotulada). */
  advanceWaitNow?: boolean
}

export interface WorkflowExecutionInput {
  input?: Record<string, unknown>
  maxSteps?: number
  /** Relógio injetável para testes e retomada de esperas. */
  now?: Date | string
  resume?: WorkflowResumeInput
}

export interface WorkflowStepResult {
  nodeId: string
  type: WorkflowNode['type']
  status: 'succeeded' | 'waiting_approval' | 'waiting' | 'rejected'
  startedAt: string
  finishedAt: string
  output?: unknown
}

export type WorkflowExecutionResult =
  | { status: 'succeeded'; context: Record<string, unknown>; steps: WorkflowStepResult[] }
  | { status: 'failed'; context: Record<string, unknown>; steps: WorkflowStepResult[]; error: string }
  | { status: 'rejected'; context: Record<string, unknown>; steps: WorkflowStepResult[]; error: string }
  | { status: 'waiting_approval'; context: Record<string, unknown>; steps: WorkflowStepResult[]; pending: PendingApproval }
  | { status: 'waiting'; context: Record<string, unknown>; steps: WorkflowStepResult[]; pending: PendingWait }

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
  if (node.type === 'condition' || node.type === 'approval') {
    return outgoing.find((edge) => edge.branch === branch)?.to
  }
  return outgoing.find((edge) => edge.branch === undefined)?.to
}

const UNIT_MS: Record<WaitUnit, number> = {
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
}

export const WAIT_UNIT_LABELS: Record<WaitUnit, string> = {
  minutes: 'minuto(s)',
  hours: 'hora(s)',
  days: 'dia(s)',
}

/** Calcula quando uma espera vence, a partir de um instante. Sem agendador de servidor: quem chama guarda e retoma. */
export function computeWaitResumeAt(config: Record<string, unknown>, from: Date): Date {
  const mode = (typeof config.mode === 'string' ? config.mode : 'duration') as WaitMode
  if (mode === 'until_time') {
    const until = typeof config.untilTime === 'string' ? config.untilTime : '09:00'
    const [h, m] = until.split(':').map(Number)
    const target = new Date(from)
    target.setHours(h || 0, m || 0, 0, 0)
    if (target.getTime() <= from.getTime()) target.setDate(target.getDate() + 1)
    return target
  }
  const amount = typeof config.amount === 'number' && config.amount > 0 ? config.amount : 1
  if (mode === 'business_days') {
    const target = new Date(from)
    let remaining = Math.ceil(amount)
    while (remaining > 0) {
      target.setDate(target.getDate() + 1)
      const day = target.getDay()
      if (day !== 0 && day !== 6) remaining -= 1
    }
    return target
  }
  const unit = (typeof config.unit === 'string' ? config.unit : 'days') as WaitUnit
  return new Date(from.getTime() + amount * (UNIT_MS[unit] ?? UNIT_MS.days))
}

export function describeWait(config: Record<string, unknown>): string {
  const mode = (typeof config.mode === 'string' ? config.mode : 'duration') as WaitMode
  if (mode === 'until_time') return `até às ${String(config.untilTime ?? '09:00')} (próxima ocorrência)`
  const amount = typeof config.amount === 'number' ? config.amount : 1
  if (mode === 'business_days') return `${amount} dia(s) útil(eis)`
  const unit = (typeof config.unit === 'string' ? config.unit : 'days') as WaitUnit
  return `${amount} ${WAIT_UNIT_LABELS[unit] ?? 'dia(s)'}`
}

/**
 * Executa apenas nós determinísticos locais. Nunca avalia código arbitrário nem chama
 * serviços externos. Aprovação e espera PAUSAM a execução devolvendo o estado pendente;
 * quem chama persiste esse estado e retoma com `resume` — inclusive depois de recarregar.
 * Não há agendador de servidor nesta versão: espera vencida retoma quando o app abre/verifica.
 */
export async function executeWorkflow(
  definition: WorkflowDefinition,
  options: WorkflowExecutionInput = {},
): Promise<WorkflowExecutionResult> {
  const issues = validateWorkflow(definition)
  const now = options.now ? new Date(options.now) : new Date()
  const context: Record<string, unknown> = {}
  if (options.resume) assignSafe(context, options.resume.context)
  else if (options.input) assignSafe(context, options.input)
  const steps: WorkflowStepResult[] = options.resume ? [...options.resume.steps] : []
  if (issues.length) {
    return { status: 'failed', context, steps, error: issues.map((issue) => issue.message).join(' ') }
  }

  const nodes = new Map(definition.nodes.map((node) => [node.id, node]))
  const trigger = definition.nodes.find((node) => node.type === 'manual_trigger')
  if (!trigger) return { status: 'failed', context, steps, error: 'Gatilho manual não encontrado.' }

  let currentId: string | undefined = options.resume ? options.resume.nodeId : trigger.id
  const maxSteps = Math.min(Math.max(options.maxSteps ?? 50, 1), 100)
  const visited = new Set<string>(steps.filter((s) => s.status === 'succeeded').map((s) => s.nodeId))
  let resumePending = Boolean(options.resume)

  try {
    while (currentId) {
      if (steps.filter((s) => s.status === 'succeeded').length >= maxSteps)
        throw new Error('Limite de etapas da execução excedido.')
      const isResumeNode = resumePending && currentId === options.resume?.nodeId
      if (!isResumeNode && visited.has(currentId)) throw new Error('Ciclo detectado durante a execução.')
      visited.add(currentId)
      const node = nodes.get(currentId)
      if (!node) throw new Error(`Nó não encontrado: ${currentId}`)
      const startedAt = now.toISOString()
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
        case 'approval': {
          const title = typeof node.config.title === 'string' ? node.config.title : 'Aprovação necessária'
          const message = typeof node.config.message === 'string' ? node.config.message : ''
          const decision = isResumeNode ? options.resume?.decision : undefined
          if (!decision) {
            const pending: PendingApproval = {
              kind: 'approval',
              nodeId: node.id,
              title,
              message,
              requestedAt: startedAt,
              variables: { ...context },
            }
            steps.push({
              nodeId: node.id, type: node.type, status: 'waiting_approval',
              startedAt, finishedAt: startedAt,
              output: { aguardando_aprovacao: true, titulo: title, mensagem: message },
            })
            return { status: 'waiting_approval', context, steps, pending }
          }
          const requestedAt =
            [...steps].reverse().find((s) => s.nodeId === node.id && s.status === 'waiting_approval')?.startedAt
          const waitedMs = requestedAt ? Math.max(0, now.getTime() - new Date(requestedAt).getTime()) : 0
          const decidedBy = options.resume?.decidedBy ?? 'Usuário local (neste navegador)'
          assignSafe(context, {
            aprovacao_decisao: decision === 'approved' ? 'aprovada' : 'recusada',
            aprovacao_titulo: title,
            aprovacao_decidido_por: decidedBy,
            aprovacao_decidido_em: startedAt,
            aprovacao_tempo_aguardando_ms: waitedMs,
          })
          output = {
            decisao: decision === 'approved' ? 'aprovada' : 'recusada',
            titulo: title,
            decidido_por: decidedBy,
            decidido_em: startedAt,
            tempo_aguardando_ms: waitedMs,
          }
          branch = decision === 'approved' ? 'true' : 'false'
          const nextAfterApproval = nextNodeId(definition, node, branch)
          steps.push({
            nodeId: node.id, type: node.type,
            status: decision === 'approved' ? 'succeeded' : 'rejected',
            startedAt, finishedAt: startedAt, output,
          })
          if (!nextAfterApproval) {
            if (decision === 'rejected') {
              return {
                status: 'rejected', context, steps,
                error: `Aprovação recusada: ${title}. Fluxo encerrado sem ramo de recusa.`,
              }
            }
            throw new Error(`Próximo caminho não configurado após o nó ${node.id}.`)
          }
          resumePending = false
          currentId = nextAfterApproval
          continue
        }
        case 'wait': {
          const label = typeof node.config.label === 'string' ? node.config.label : 'Esperar'
          const previousWait = [...steps].reverse().find(
            (s) => s.nodeId === node.id && s.status === 'waiting',
          )
          const previousResumeAt =
            previousWait && previousWait.output && typeof previousWait.output === 'object'
              ? (previousWait.output as Record<string, unknown>).aguardando_ate
              : undefined
          const resumeAt =
            isResumeNode && typeof previousResumeAt === 'string'
              ? new Date(previousResumeAt)
              : computeWaitResumeAt(node.config, now)
          const due = now.getTime() >= resumeAt.getTime()
          const advanced = Boolean(isResumeNode && options.resume?.advanceWaitNow && !due)
          if (!due && !advanced) {
            const pending: PendingWait = {
              kind: 'wait',
              nodeId: node.id,
              label,
              requestedAt: previousWait?.startedAt ?? startedAt,
              resumeAt: resumeAt.toISOString(),
              description: describeWait(node.config),
            }
            if (!isResumeNode) {
              steps.push({
                nodeId: node.id, type: node.type, status: 'waiting',
                startedAt, finishedAt: startedAt,
                output: { aguardando_ate: pending.resumeAt, espera: pending.description },
              })
            }
            return { status: 'waiting', context, steps, pending }
          }
          assignSafe(context, {
            espera_concluida_em: startedAt,
            espera_avancada_na_demonstracao: advanced,
          })
          output = {
            espera: describeWait(node.config),
            aguardando_ate: resumeAt.toISOString(),
            concluida_em: startedAt,
            avancada_antes_do_vencimento_na_demonstracao_local: advanced,
          }
          break
        }
        case 'finish':
          steps.push({ nodeId: node.id, type: node.type, status: 'succeeded', startedAt, finishedAt: startedAt, output })
          return { status: 'succeeded', context, steps }
        default: {
          const unsupported: never = node.type
          throw new Error(`Tipo de nó não suportado: ${String(unsupported)}`)
        }
      }

      steps.push({ nodeId: node.id, type: node.type, status: 'succeeded', startedAt, finishedAt: startedAt, output })
      resumePending = false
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
