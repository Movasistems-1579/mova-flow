export type WorkflowNodeType =
  | 'manual_trigger'
  | 'set_values'
  | 'condition'
  | 'approval'
  | 'wait'
  | 'finish'

export interface WorkflowNode {
  id: string
  type: WorkflowNodeType
  config: Record<string, unknown>
}

export interface WorkflowEdge {
  from: string
  to: string
  branch?: 'true' | 'false'
}

export interface WorkflowDefinition {
  schemaVersion: 1
  name: string
  trigger: { type: 'manual_trigger'; config: Record<string, unknown> }
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
}

export interface WorkflowValidationIssue {
  code: string
  message: string
  nodeId?: string
}
