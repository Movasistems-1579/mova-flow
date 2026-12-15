export type ExecutionStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
export interface ExecutionSummary { id: string; workflowId: string; status: ExecutionStatus; startedAt: string | null; finishedAt: string | null; errorMessage: string | null }
