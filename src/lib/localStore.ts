import {
  seedWorkflows,
  type StoredExecution,
  type StoredWorkflow,
} from '../features/workflows/editorModel.ts'

const WORKFLOWS_KEY = 'mova-flow:v1:workflows'
const EXECUTIONS_KEY = 'mova-flow:v1:executions'
const SEEDED_KEY = 'mova-flow:v1:seeded'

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
