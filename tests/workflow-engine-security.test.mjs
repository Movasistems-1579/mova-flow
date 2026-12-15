import test from 'node:test'
import assert from 'node:assert/strict'
import { executeWorkflow } from '../src/features/workflows/executeWorkflow.ts'

const flow = (nodes, edges) => ({ schemaVersion: 1, name: 'Seguro', trigger: { type: 'manual_trigger', config: {} }, nodes, edges })

test('bloqueia chaves perigosas ao aplicar valores ao contexto', async () => {
  const definition = flow([
    { id: 'start', type: 'manual_trigger', config: {} },
    { id: 'set', type: 'set_values', config: { values: JSON.parse('{"safe":"ok","__proto__":{"polluted":true}}') } },
    { id: 'end', type: 'finish', config: {} },
  ], [{ from: 'start', to: 'set' }, { from: 'set', to: 'end' }])
  const result = await executeWorkflow(definition)
  assert.equal(result.status, 'succeeded')
  assert.equal(result.context.safe, 'ok')
  assert.equal({}.polluted, undefined)
  assert.equal(Object.hasOwn(result.context, '__proto__'), false)
  assert.equal(Object.getPrototypeOf(result.context), Object.prototype)
})

test('interrompe execução que ultrapassa o limite de etapas', async () => {
  const definition = flow([
    { id: 'start', type: 'manual_trigger', config: {} },
    { id: 'set', type: 'set_values', config: { values: { ready: true } } },
    { id: 'end', type: 'finish', config: {} },
  ], [{ from: 'start', to: 'set' }, { from: 'set', to: 'end' }])
  const result = await executeWorkflow(definition, { maxSteps: 1 })
  assert.equal(result.status, 'failed')
  assert.match(result.error, /limite/i)
})
