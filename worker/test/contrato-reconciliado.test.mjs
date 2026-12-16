// Reconciliação PR #3 x PR #4 (Missão 3): linha escolhida = PR #3 (empilhada
// sobre PR #2 SSRF IPv6), acrescida do que só o PR #4 tinha. Regressões do
// PR #4 (allowlist vazia aberta, descadastrado sem bloqueio) NÃO voltam.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  hasCommunicationBasis, isPrivateHost, isWorkspaceAllowed,
  minimizePayload, normalizeLegalBasis,
} from '../src/index.js'

test('campos únicos do PR #4 atravessam a minimização; contato/documento não', () => {
  const clean = minimizePayload({
    email: 'a@exemplo.invalid', cpf: '000', descadastrado: true,
    prova_ref: 'form-1', consentimento_em: '2026-12-01T12:00:00-03:00',
    contato_id: 'c-1', total_original: 9000, canal_aprovacao: 'link_cliente',
    prazo_entrega: '30 dias', teste_sem_cliente_real: true,
    base_legal: 'execução de contrato', finalidade: 'confirmacao_orcamento',
  })
  assert.equal(clean.prova_ref, 'form-1')
  assert.equal(clean.total_original, 9000)
  assert.equal(clean.canal_aprovacao, 'link_cliente')
  assert.equal(clean.prazo_entrega, '30 dias')
  assert.equal(clean.base_legal, 'execucao_contrato')
  assert.equal(clean.email, undefined); assert.equal(clean.cpf, undefined)
})

test('bases legais únicas do PR #4 + aliases reconciliados', () => {
  for (const base of ['protecao_da_vida', 'tutela_da_saude', 'protecao_do_credito']) {
    assert.equal(hasCommunicationBasis({ base_legal: base, finalidade: 'finalidade declarada' }), true, base)
  }
  assert.equal(normalizeLegalBasis('cumprimento de obrigação legal'), 'obrigacao_legal')
  assert.equal(normalizeLegalBasis('procedimentos preliminares relacionados a contrato'), 'procedimentos_preliminares_contrato')
})

test('sem regressão do PR #4: descadastrado bloqueia e allowlist vazia é fail-closed', () => {
  assert.equal(hasCommunicationBasis({ descadastrado: true, consentimento: true }), false)
  assert.equal(hasCommunicationBasis({ opt_out: true, base_legal: 'execucao_contrato', finalidade: 'confirmar' }), false)
  assert.equal(isWorkspaceAllowed({}, 'qualquer'), false)
  assert.equal(isWorkspaceAllowed({ BRIDGE_ALLOW_ANY_WORKSPACE: '1' }, 'legado'), true)
})

test('SSRF IPv6 do PR #2 preservado na linha reconciliada', () => {
  for (const host of ['::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
    assert.equal(isPrivateHost(host), true, host)
  }
})
