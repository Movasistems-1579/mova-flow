// Missao 8.1 (Flow): metadata reproduzivel do harness, mesmo padrao de
// Connect (PR #5) e Gestao (PR #23).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  criarMetadataHarness, parseArgs, sha256Bytes,
} from './harness-metadata.mjs'

const SHA256_FIXTURE_V3 =
  'c8ff0c72b0c7a25371eaa5e385c6e13727ba690343a7e64278fb16b93a19de09'
const AGORA = new Date('2026-12-16T10:54:48.000Z')

test('metadata: especificacao completa com commit por argumento', () => {
  const m = criarMetadataHarness({
    pass: 51, fail: 0, skipped: 0, agora: AGORA, env: {},
    commitSha: 'C208DE5', comando: 'npm run test:worker',
  })
  assert.deepEqual(Object.keys(m).sort(), [
    'ambiente', 'artefatos', 'comando', 'commit_sha', 'data_utc',
    'harness_id', 'produto', 'resultado', 'runtime', 'simulados',
    'testes', 'versao_contrato',
  ])
  assert.equal(m.produto, 'mova-flow')
  assert.equal(m.harness_id, 'mova-flow-harness')
  assert.equal(m.versao_contrato, 3)
  assert.equal(m.commit_sha, 'c208de5')
  assert.equal(m.data_utc, '2026-12-16T10:54:48.000Z')
  assert.equal(m.runtime.node, process.version)
  assert.equal(m.ambiente, 'local')
  assert.equal(m.comando, 'npm run test:worker')
  assert.deepEqual(m.testes, { pass: 51, fail: 0, skipped: 0, total: 51 })
  assert.equal(m.resultado, 'pass')
  assert.equal(m.simulados, true)
  assert.deepEqual(m.artefatos, [{
    caminho: 'docs/contrato/ponte-connect-fixture.json',
    sha256: SHA256_FIXTURE_V3,
  }])
})

test('metadata: commit por env, ausente/invalido vira null, resultado fail', () => {
  const porEnv = criarMetadataHarness({
    pass: 1, fail: 1, skipped: 2, agora: AGORA,
    env: { GITHUB_SHA: 'a'.repeat(40) },
  })
  assert.equal(porEnv.commit_sha, 'a'.repeat(40))
  assert.equal(porEnv.resultado, 'fail')
  assert.equal(porEnv.testes.total, 4)
  // Nunca inventa SHA: sem fonte valida, commit_sha e null.
  assert.equal(criarMetadataHarness({ pass: 1, env: {} }).commit_sha, null)
  assert.equal(criarMetadataHarness({
    pass: 1, env: {}, commitSha: 'nao-e-sha!',
  }).commit_sha, null)
  assert.equal(criarMetadataHarness({ env: {} }).resultado, 'inconclusivo')
  assert.throws(() => criarMetadataHarness({ pass: -1, env: {} }), /pass/)
  assert.throws(() => criarMetadataHarness({
    pass: 1, env: {}, artefatos: ['docs/nao-existe.json'],
  }))
  assert.equal(sha256Bytes(Buffer.from('')),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
})

test('metadata: CLI imprime JSON e parseArgs valida argumentos', () => {
  assert.deepEqual(parseArgs(['--pass', '2', '--artefato', 'x.json']),
    { artefatos: ['x.json'], pass: '2' })
  assert.throws(() => parseArgs(['--desconhecido']), /desconhecido/)
  assert.throws(() => parseArgs(['--pass']), /falta valor/)
  const saida = execFileSync(process.execPath, [
    new URL('./harness-metadata.mjs', import.meta.url).pathname,
    '--pass', '51', '--fail', '0', '--skipped', '0',
    '--comando', 'npm run test:worker',
  ], { encoding: 'utf8', env: { ...process.env, GITHUB_SHA: '', COMMIT_SHA: '', HARNESS_COMMIT_SHA: '' } })
  const m = JSON.parse(saida)
  assert.equal(m.produto, 'mova-flow')
  assert.equal(m.commit_sha, null)
  assert.equal(m.resultado, 'pass')
  assert.equal(m.artefatos[0].sha256, SHA256_FIXTURE_V3)
})
