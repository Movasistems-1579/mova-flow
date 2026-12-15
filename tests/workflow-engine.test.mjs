import test from 'node:test'
import assert from 'node:assert/strict'
import { executeWorkflow } from '../src/features/workflows/executeWorkflow.ts'

const base = (nodes, edges) => ({
  schemaVersion: 1,
  name: 'Teste de fluxo',
  trigger: { type: 'manual_trigger', config: {} },
  nodes,
  edges,
})

test('executa gatilho, define valores e finaliza', async () => {
  const definition = base([
    { id: 'start', type: 'manual_trigger', config: {} },
    { id: 'set', type: 'set_values', config: { values: { customer: 'Ana', total: 120 } } },
    { id: 'end', type: 'finish', config: {} },
  ], [{ from: 'start', to: 'set' }, { from: 'set', to: 'end' }])

  const result = await executeWorkflow(definition, { input: { source: 'manual' } })
  assert.equal(result.status, 'succeeded')
  assert.deepEqual(result.context, { source: 'manual', customer: 'Ana', total: 120 })
  assert.deepEqual(result.steps.map((step) => step.nodeId), ['start', 'set', 'end'])
})

test('segue o ramo verdadeiro de uma condição', async () => {
  const definition = base([
    { id: 'start', type: 'manual_trigger', config: {} },
    { id: 'check', type: 'condition', config: { path: 'amount', operator: 'gte', value: 100 } },
    { id: 'yes', type: 'set_values', config: { values: { approved: true } } },
    { id: 'no', type: 'set_values', config: { values: { approved: false } } },
    { id: 'end', type: 'finish', config: {} },
  ], [
    { from: 'start', to: 'check' },
    { from: 'check', to: 'yes', branch: 'true' },
    { from: 'check', to: 'no', branch: 'false' },
    { from: 'yes', to: 'end' },
    { from: 'no', to: 'end' },
  ])

  const result = await executeWorkflow(definition, { input: { amount: 150 } })
  assert.equal(result.status, 'succeeded')
  assert.equal(result.context.approved, true)
  assert.equal(result.steps.some((step) => step.nodeId === 'no'), false)
})

test('rejeita condição sem os dois caminhos antes de executar', async () => {
  const definition = base([
    { id: 'start', type: 'manual_trigger', config: {} },
    { id: 'check', type: 'condition', config: { path: 'amount', operator: 'gt', value: 10 } },
    { id: 'end', type: 'finish', config: {} },
  ], [{ from: 'start', to: 'check' }])

  const result = await executeWorkflow(definition, { input: { amount: 20 } })
  assert.equal(result.status, 'failed')
  assert.match(result.error, /caminho|alcançado/i)
})

test('rejeita definição inválida antes de executar', async () => {
  const definition = base([{ id: 'start', type: 'manual_trigger', config: {} }], [])
  const result = await executeWorkflow(definition)
  assert.equal(result.status, 'failed')
  assert.match(result.error, /finalização/i)
})
