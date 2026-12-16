// Contrato Ponte/Connect P1 (homologação 2026-12-15): minimização
// preserva descadastro/LGPD e base legal sai canônica. Fixture
// compartilhada vive no repo do Connect (docs/contrato/).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasCommunicationBasis, minimizePayload, normalizeLegalBasis } from '../src/index.js'

test('minimização preserva descadastrado/opt_out/bloqueado e metadados LGPD', () => {
  const clean = minimizePayload({
    cliente: 'Cliente Fictício', email: 'a@exemplo.invalid', cpf: '000',
    descadastrado: true, opt_out: true, bloqueado: false,
    categoria: 'transacional', prova_ref: 'form-1',
    consentimento_em: '2026-12-01T12:00:00-03:00', contato_id: 'c-1',
    total_original: 9000, canal_aprovacao: 'link_cliente',
    prazo_entrega: '30 dias', teste_sem_cliente_real: true,
    base_legal: 'execução de contrato', finalidade: 'confirmacao_orcamento_aprovado',
  })
  assert.equal(clean.descadastrado, true)
  assert.equal(clean.opt_out, true)
  assert.equal(clean.bloqueado, false)
  assert.equal(clean.categoria, 'transacional')
  assert.equal(clean.total_original, 9000)
  assert.equal(clean.canal_aprovacao, 'link_cliente')
  assert.equal(clean.prazo_entrega, '30 dias')
  assert.equal(clean.email, undefined)
  assert.equal(clean.cpf, undefined)
})

test('base legal sai canônica; Gestão (forma certa) não muda', () => {
  assert.equal(normalizeLegalBasis('execucao_de_contrato'), 'execucao_contrato')
  assert.equal(normalizeLegalBasis('execução de contrato'), 'execucao_contrato')
  assert.equal(normalizeLegalBasis('execucao_contrato'), 'execucao_contrato')
  assert.equal(minimizePayload({ base_legal: 'execucao_de_contrato' }).base_legal, 'execucao_contrato')
  assert.equal(hasCommunicationBasis({ base_legal: 'execucao_de_contrato', finalidade: 'confirmar orçamento' }), true)
  assert.equal(hasCommunicationBasis({ base_legal: 'porque sim', finalidade: 'confirmar orçamento' }), false)
})
