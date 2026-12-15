export type ExecutionJobStatus = 'queued' | 'running' | 'retrying' | 'succeeded' | 'failed'

export interface ExecutionJobInput {
  workflowId: string
  input: Record<string, unknown>
  idempotencyKey?: string
}

export interface ExecutionJob {
  id: string
  workflowId: string
  input: Record<string, unknown>
  idempotencyKey?: string
  status: ExecutionJobStatus
  attempts: number
  createdAt: string
  updatedAt: string
  output?: unknown
  error?: string
}

export interface ExecutionQueueOptions {
  maxAttempts?: number
}

export type ExecutionHandler = (input: Record<string, unknown>, workflowId: string) => Promise<unknown>

/** In-memory queue for local orchestration. Persistence and distributed locking belong to the backend adapter. */
export class ExecutionQueue {
  private readonly jobs = new Map<string, ExecutionJob>()
  private readonly idempotency = new Map<string, string>()
  private sequence = 0
  private running = false
  private readonly maxAttempts: number

  constructor(options: ExecutionQueueOptions = {}) {
    this.maxAttempts = Math.min(Math.max(Math.floor(options.maxAttempts ?? 3), 1), 10)
  }

  enqueue(input: ExecutionJobInput): ExecutionJob {
    if (!input.workflowId.trim()) throw new Error('O identificador do fluxo é obrigatório.')
    if (!input.input || typeof input.input !== 'object' || Array.isArray(input.input)) {
      throw new Error('A entrada da execução deve ser um objeto.')
    }
    const key = input.idempotencyKey?.trim()
    if (key) {
      const existingId = this.idempotency.get(key)
      const existing = existingId ? this.jobs.get(existingId) : undefined
      if (existing) return this.copy(existing)
    }

    this.sequence += 1
    const now = new Date().toISOString()
    const job: ExecutionJob = {
      id: `exec-${this.sequence}`,
      workflowId: input.workflowId,
      input: { ...input.input },
      ...(key ? { idempotencyKey: key } : {}),
      status: 'queued',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    }
    this.jobs.set(job.id, job)
    if (key) this.idempotency.set(key, job.id)
    return this.copy(job)
  }

  get(id: string): ExecutionJob | undefined {
    const job = this.jobs.get(id)
    return job ? this.copy(job) : undefined
  }

  list(): ExecutionJob[] {
    return [...this.jobs.values()].map((job) => this.copy(job))
  }

  async runNext(handler: ExecutionHandler): Promise<ExecutionJob | null> {
    if (this.running) return null
    const job = [...this.jobs.values()].find((item) => item.status === 'queued' || item.status === 'retrying')
    if (!job) return null

    this.running = true
    job.status = 'running'
    job.attempts += 1
    job.updatedAt = new Date().toISOString()
    try {
      job.output = await handler({ ...job.input }, job.workflowId)
      job.error = undefined
      job.status = 'succeeded'
    } catch (error) {
      job.error = error instanceof Error ? error.message : 'Falha desconhecida na execução.'
      job.status = job.attempts >= this.maxAttempts ? 'failed' : 'retrying'
    } finally {
      job.updatedAt = new Date().toISOString()
      this.running = false
    }
    return this.copy(job)
  }

  private copy(job: ExecutionJob): ExecutionJob {
    return { ...job, input: { ...job.input } }
  }
}
