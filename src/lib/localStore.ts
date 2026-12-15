import {
  seedWorkflows,
  type StoredExecution,
  type StoredWorkflow,
} from '../features/workflows/editorModel.ts'
import {
  seedBridgeRules,
  type BridgeEventRecord,
  type BridgeRule,
} from '../features/bridge/bridgeModel.ts'
import {
  DEFAULT_BRIDGE_CONFIG,
  type BridgeConnectionConfig,
  type BridgeOutboundAction,
} from '../features/bridge/bridgeTransport.ts'

const WORKFLOWS_KEY = 'mova-flow:v1:workflows'
const EXECUTIONS_KEY = 'mova-flow:v1:executions'
const SEEDED_KEY = 'mova-flow:v1:seeded'
const BRIDGE_RULES_KEY = 'mova-flow:v1:bridge-rules'
const BRIDGE_EVENTS_KEY = 'mova-flow:v1:bridge-events'
const BRIDGE_SEEDED_KEY = 'mova-flow:v1:bridge-seeded'
const BRIDGE_QUEUE_KEY = 'mova-flow:v1:bridge-outbound-queue'
const BRIDGE_CONFIG_KEY = 'mova-flow:v1:bridge-config'

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Armazenamento cheio ou indisponível: o app continua em memória.
  }
}

function isWorkflow(value: unknown): value is StoredWorkflow {
  if (!value || typeof value !== 'object') return false
  const w = value as Partial<StoredWorkflow>
  return typeof w.id === 'string' && typeof w.name === 'string' && Array.isArray(w.steps)
}

function isExecution(value: unknown): value is StoredExecution {
  if (!value || typeof value !== 'object') return false
  const e = value as Partial<StoredExecution>
  return typeof e.id === 'string' && typeof e.workflowId === 'string' && Array.isArray(e.steps)
}

/** Na primeira abertura, cria os fluxos de exemplo. Depois, respeita o que o usuário deixou (inclusive lista vazia). */
export function loadWorkflows(): StoredWorkflow[] {
  const stored = readJson<unknown[]>(WORKFLOWS_KEY)
  if (Array.isArray(stored)) return stored.filter(isWorkflow)
  if (localStorage.getItem(SEEDED_KEY)) return []
  const seeds = seedWorkflows()
  writeJson(WORKFLOWS_KEY, seeds)
  try {
    localStorage.setItem(SEEDED_KEY, '1')
  } catch {
    /* sem persistência, os exemplos voltam na próxima abertura */
  }
  return seeds
}

export function saveWorkflows(workflows: StoredWorkflow[]): void {
  writeJson(WORKFLOWS_KEY, workflows)
  try {
    localStorage.setItem(SEEDED_KEY, '1')
  } catch {
    /* idem */
  }
}

export function loadExecutions(): StoredExecution[] {
  const stored = readJson<unknown[]>(EXECUTIONS_KEY)
  return Array.isArray(stored) ? stored.filter(isExecution) : []
}

export function saveExecutions(executions: StoredExecution[]): void {
  // Mantém o histórico enxuto para não estourar o localStorage.
  writeJson(EXECUTIONS_KEY, executions.slice(0, 200))
}

function isBridgeRule(value: unknown): value is BridgeRule {
  if (!value || typeof value !== 'object') return false
  const r = value as Partial<BridgeRule>
  return (
    typeof r.id === 'string' &&
    typeof r.name === 'string' &&
    typeof r.eventType === 'string' &&
    typeof r.actionId === 'string'
  )
}

function isBridgeEvent(value: unknown): value is BridgeEventRecord {
  if (!value || typeof value !== 'object') return false
  const e = value as Partial<BridgeEventRecord>
  return typeof e.id === 'string' && typeof e.eventType === 'string' && typeof e.status === 'string'
}

/** Na primeira abertura da ponte, cria as regras de exemplo Gestão↔Connect. Depois, respeita o usuário. */
export function loadBridgeRules(): BridgeRule[] {
  const stored = readJson<unknown[]>(BRIDGE_RULES_KEY)
  if (Array.isArray(stored)) return stored.filter(isBridgeRule)
  try {
    if (localStorage.getItem(BRIDGE_SEEDED_KEY)) return []
  } catch {
    /* sem persistência, os exemplos voltam na próxima abertura */
  }
  const seeds = seedBridgeRules()
  writeJson(BRIDGE_RULES_KEY, seeds)
  try {
    localStorage.setItem(BRIDGE_SEEDED_KEY, '1')
  } catch {
    /* idem */
  }
  return seeds
}

export function saveBridgeRules(rules: BridgeRule[]): void {
  writeJson(BRIDGE_RULES_KEY, rules)
  try {
    localStorage.setItem(BRIDGE_SEEDED_KEY, '1')
  } catch {
    /* idem */
  }
}

export function loadBridgeEvents(): BridgeEventRecord[] {
  const stored = readJson<unknown[]>(BRIDGE_EVENTS_KEY)
  return Array.isArray(stored) ? stored.filter(isBridgeEvent) : []
}

export function saveBridgeEvents(events: BridgeEventRecord[]): void {
  writeJson(BRIDGE_EVENTS_KEY, events.slice(0, 200))
}


function isOutboundAction(value: unknown): value is BridgeOutboundAction {
  if (!value || typeof value !== 'object') return false
  const a = value as Partial<BridgeOutboundAction>
  return typeof a.id === 'string' && typeof a.actionId === 'string' && typeof a.status === 'string'
}

/** Fila local de ações de saída da ponte (simulada nesta versão). */
export function loadBridgeQueue(): BridgeOutboundAction[] {
  const stored = readJson<unknown[]>(BRIDGE_QUEUE_KEY)
  return Array.isArray(stored) ? stored.filter(isOutboundAction) : []
}

export function saveBridgeQueue(queue: BridgeOutboundAction[]): void {
  writeJson(BRIDGE_QUEUE_KEY, queue.slice(0, 200))
}

/** Configuração NÃO secreta da ponte (URLs/ambiente/workspace). Segredo nunca fica aqui. */
export function loadBridgeConfig(): BridgeConnectionConfig {
  const stored = readJson<Partial<BridgeConnectionConfig>>(BRIDGE_CONFIG_KEY)
  if (!stored || typeof stored !== 'object') return { ...DEFAULT_BRIDGE_CONFIG }
  return {
    gestaoBaseUrl: typeof stored.gestaoBaseUrl === 'string' ? stored.gestaoBaseUrl : '',
    connectBaseUrl: typeof stored.connectBaseUrl === 'string' ? stored.connectBaseUrl : '',
    environment: stored.environment === 'producao' ? 'producao' : 'dev',
    workspaceId: typeof stored.workspaceId === 'string' && stored.workspaceId ? stored.workspaceId : 'workspace_local',
  }
}

export function saveBridgeConfig(config: BridgeConnectionConfig): void {
  writeJson(BRIDGE_CONFIG_KEY, config)
}
