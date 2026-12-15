import test from 'node:test'
import assert from 'node:assert/strict'
import { ExecutionQueue } from '../src/features/executions/executionQueue.ts'

test('enfileira uma execução e conclui quando o executor tem sucesso', async () => {
  const queue = new ExecutionQueue()
  const job = queue.enqueue({ workflowId: 'wf-1', input: { order: 42 }, idempotencyKey: 'order-42' })
  const result = await queue.runNext(async (payload) => ({ accepted: payload.order === 42 }))

  assert.equal(result?.status, 'succeeded')
  assert.equal(result?.attempts, 1)
  assert.deepEqual(result?.output, { accepted: true })
  assert.equal(queue.get(job.id)?.status, 'succeeded')
})

test('não duplica trabalhos com a mesma chave de idempotência', () => {
  const queue = new ExecutionQueue()
  const first = queue.enqueue({ workflowId: 'wf-1', input: {}, idempotencyKey: 'same-key' })
  const second = queue.enqueue({ workflowId: 'wf-1', input: { changed: true }, idempotencyKey: 'same-key' })
  assert.equal(second.id, first.id)
  assert.equal(queue.list().length, 1)
})

test('retenta falhas até o limite e então marca como failed', async () => {
  const queue = new ExecutionQueue({ maxAttempts: 3 })
  const job = queue.enqueue({ workflowId: 'wf-2', input: {} })
  const handler = async () => { throw new Error('serviço indisponível') }

  const first = await queue.runNext(handler)
  const second = await queue.runNext(handler)
  const third = await queue.runNext(handler)

  assert.equal(first?.status, 'retrying')
  assert.equal(second?.status, 'retrying')
  assert.equal(third?.status, 'failed')
  assert.equal(third?.attempts, 3)
  assert.equal(queue.get(job.id)?.error, 'serviço indisponível')
})

test('retorna null quando a fila não tem trabalho pendente', async () => {
  const queue = new ExecutionQueue()
  assert.equal(await queue.runNext(async () => 'unused'), null)
})
