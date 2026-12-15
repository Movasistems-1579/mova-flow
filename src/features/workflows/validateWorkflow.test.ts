import { describe, expect, it } from 'vitest'
import { validateWorkflow } from './validateWorkflow'
import type { WorkflowDefinition } from './workflow-definition'

const validFlow: WorkflowDefinition = {
  schemaVersion: 1,
  name: 'Fluxo de teste',
  trigger: { type: 'manual_trigger', config: {} },
  nodes: [
    { id: 'start', type: 'manual_trigger', config: {} },
    { id: 'finish', type: 'finish', config: {} },
  ],
  edges: [{ from: 'start', to: 'finish' }],
}

describe('validateWorkflow', () => {
  it('accepts a manual trigger connected to finish', () => {
    expect(validateWorkflow(validFlow)).toEqual([])
  })

  it('rejects an empty name', () => {
    expect(validateWorkflow({ ...validFlow, name: '  ' }).map((x) => x.code)).toContain('EMPTY_NAME')
  })

  it('requires exactly one trigger', () => {
    const noTrigger = { ...validFlow, nodes: [{ id: 'finish', type: 'finish' as const, config: {} }], edges: [] }
    expect(validateWorkflow(noTrigger).map((x) => x.code)).toContain('TRIGGER_COUNT')

    const twoTriggers = {
      ...validFlow,
      nodes: [
        ...validFlow.nodes,
        { id: 'start2', type: 'manual_trigger' as const, config: {} },
      ],
    }
    expect(validateWorkflow(twoTriggers).map((x) => x.code)).toContain('TRIGGER_COUNT')
  })

  it('rejects an edge pointing to a missing node', () => {
    const result = validateWorkflow({ ...validFlow, edges: [{ from: 'start', to: 'missing' }] })
    expect(result.map((x) => x.code)).toContain('DANGLING_EDGE')
    expect(result.map((x) => x.code)).toContain('FINISH_UNREACHABLE')
  })

  it('rejects cycles', () => {
    const cyclic = {
      ...validFlow,
      nodes: [
        ...validFlow.nodes,
        { id: 'step', type: 'set_values' as const, config: {} },
      ],
      edges: [
        { from: 'start', to: 'step' },
        { from: 'step', to: 'start' },
        { from: 'step', to: 'finish' },
      ],
    }
    expect(validateWorkflow(cyclic).map((x) => x.code)).toContain('CYCLE_DETECTED')
  })

  it('rejects unreachable nodes', () => {
    const disconnected = {
      ...validFlow,
      nodes: [...validFlow.nodes, { id: 'orphan', type: 'set_values' as const, config: {} }],
    }
    expect(validateWorkflow(disconnected).map((x) => x.code)).toContain('UNREACHABLE_NODE')
  })

  it('rejects a missing finish path', () => {
    const disconnectedFinish = { ...validFlow, edges: [] }
    expect(validateWorkflow(disconnectedFinish).map((x) => x.code)).toContain('FINISH_UNREACHABLE')
  })

  it('rejects duplicate node IDs', () => {
    const duplicate = {
      ...validFlow,
      nodes: [...validFlow.nodes, { id: 'start', type: 'set_values' as const, config: {} }],
    }
    expect(validateWorkflow(duplicate).map((x) => x.code)).toContain('DUPLICATE_NODE_ID')
  })

  it('rejects unsupported node types at runtime', () => {
    const unsupported = {
      ...validFlow,
      nodes: [...validFlow.nodes, { id: 'http', type: 'http_request' as never, config: {} }],
      edges: [...validFlow.edges, { from: 'finish', to: 'http' }],
    }
    expect(validateWorkflow(unsupported).map((x) => x.code)).toContain('UNSUPPORTED_NODE')
  })
})
