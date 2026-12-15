export type WorkflowStatus = 'draft' | 'active' | 'paused' | 'archived'
export interface WorkflowSummary { id: string; name: string; description: string | null; status: WorkflowStatus; createdAt: string; updatedAt: string }
