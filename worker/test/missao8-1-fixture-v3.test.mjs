// Missao 8.1 (Flow/Ponte candidata, dev, dados ficticios): compatibilidade
// com a fixture canonica v3 compartilhada com o Connect (PR #5 do Connect).
// O hash abaixo e o contrato: qualquer alteracao futura na fixture quebra
// este teste nos dois repos ate os dois lados concordarem de novo.
// Escopo honesto: aqui prova-se o lado Ponte/Flow (envelope de evento,
// injecao de origem, minimizacao). O portao LGPD de acao e do Connect e
// e provado la; os 13 casos de acao sao conferidos estruturalmente e na
// semantica de origem que a Ponte deve entregar.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  applyValidatedOrigin, hasCommunicationBasis, minimizePayload,
  validateEnvelope,
} from '../src/index.js'

const SHA256_FIXTURE_V3 =
  'c8ff0c72b0c7a25371eaa5e385c6e13727ba690343a7e64278fb16b93a19de09'
const bytes = readFileSync(
  new URL('../../docs/contrato/ponte-connect-fixture.json', import.meta.url))
const fixture = JSON.parse(bytes.toString('utf8'))

function chavesRecursivas(valor, saida = []) {
  if (Array.isArray(valor)) {
    for (const item of valor) chavesRecursivas(item, saida)
  } else if (valor && typeof valor === 'object') {
    for (const [chave, item] of Object.entries(valor)) {
      saida.push(chave)
      chavesRecursivas(item, saida)
    }
  }
  return saida
}

test('fixture canonica v3: hash, versao e estrutura identica a do Connect', () => {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), SHA256_FIXTURE_V3)
  assert.equal(fixture.contrato, 'ponte-connect')
  assert.equal(fixture.versao, 3)
  assert.equal(fixture.origem.evento.campo, 'source')
  assert.deepEqual(fixture.origem.evento.valores, ['gestao', 'connect', 'generic'])
  assert.equal(fixture.origem.acao.campo_canonico, 'causedBySource')
  assert.deepEqual(fixture.origem.acao.aliases_aceitos, ['source', 'origemEvento'])
  assert.match(fixture.origem.detalhe_captacao, /origem_consentimento/)
  assert.deepEqual(fixture.envelope_evento.obrigatorios,
    ['version=1', 'id', 'type', 'source', 'workspaceId', 'occurredAt', 'data'])
  assert.deepEqual(fixture.envelope_acao.obrigatorios,
    ['id', 'type', 'workspaceId', 'data'])
  assert.deepEqual(fixture.envelope_acao.obrigatorios_quando_causedByEventId,
    ['causedBySource'])
  assert.equal(fixture.casos.length, 13)
  assert.equal(fixture.casos_envelope_origem.length, 9)
  const nomes = [...fixture.casos, ...fixture.casos_envelope_origem].map((c) => c.nome)
  assert.equal(nomes.length, 22)
  assert.equal(new Set(nomes).size, 22, 'nomes de caso unicos')
})

test('identificacao: workspaceId identifica a empresa, sem usuario/claims', () => {
  assert.match(fixture.identificacao.empresa, /workspaceId/)
  assert.match(fixture.identificacao.usuario, /nenhum campo de usuario\/claims/)
  assert.match(fixture.identificacao.claims, /sem claims JWT/)
  const proibidas = new Set([
    'usuario', 'user', 'userId', 'user_id', 'claims', 'jwt', 'sub', 'aud',
    'senha', 'password', 'token', 'secret', 'segredo',
  ])
  for (const caso of [...fixture.casos, ...fixture.casos_envelope_origem]) {
    assert.equal(typeof caso.envelope.workspaceId, 'string', caso.nome)
    assert.ok(caso.envelope.workspaceId.length > 0, caso.nome)
    for (const chave of chavesRecursivas([caso.envelope, caso.data])) {
      assert.equal(proibidas.has(chave), false, `${caso.nome}: ${chave}`)
    }
  }
})

test('9 casos de envelope/origem executados na Ponte candidata', () => {
  for (const caso of fixture.casos_envelope_origem) {
    const envelope = { occurredAt: new Date().toISOString(), ...caso.envelope }
    const v = validateEnvelope(envelope, envelope.source)
    assert.equal(v.ok, caso.esperado.ok, `${caso.nome}: ${v.errors?.join(' ')}`)
    if (!v.ok) continue
    const data = applyValidatedOrigin(minimizePayload(v.envelope.data), v.envelope.source)
    // Origem injetada e sempre o source do envelope, nunca prefixo do id.
    assert.equal(data.origem, caso.esperado.origem_injetada, caso.nome)
    assert.equal(data.origem, envelope.source, caso.nome)
    if (caso.esperado.origem_consentimento) {
      assert.equal(data.origem_consentimento, caso.esperado.origem_consentimento, caso.nome)
    }
    if (caso.esperado.descadastrado || caso.esperado.bloqueia_comunicacao) {
      assert.equal(data.descadastrado, true, caso.nome)
      assert.equal(hasCommunicationBasis(data), false, caso.nome)
    }
  }
})

test('13 casos de acao: semantica de origem que a Ponte deve entregar', () => {
  for (const caso of fixture.casos) {
    const { envelope, data, esperado } = caso
    for (const campo of ['id', 'type', 'workspaceId']) {
      assert.equal(typeof envelope[campo], 'string', `${caso.nome}.${campo}`)
    }
    assert.ok(data && typeof data === 'object', caso.nome)
    const declaradas = [envelope.causedBySource, envelope.source, envelope.origemEvento]
      .filter((v) => v != null)
    if (esperado.envelope_valido) {
      // Com causedByEventId, origem explicita valida e sem divergencia
      // entre campo canonico e aliases (id opaco, prefixo nao conta).
      if (envelope.causedByEventId) {
        assert.ok(declaradas.length > 0, caso.nome)
        assert.ok(declaradas.every((v) => v === esperado.origemEvento), caso.nome)
        assert.ok(fixture.origem.acao.valores.includes(esperado.origemEvento), caso.nome)
      }
      // Minimizacao + injecao da Ponte: data.origem = origem do evento e
      // detalhe de captacao sobrevive so em origem_consentimento.
      const entregue = applyValidatedOrigin(minimizePayload(data), esperado.origemEvento)
      assert.equal(entregue.origem, esperado.origemEvento, caso.nome)
      if (data.origem_consentimento) {
        assert.equal(entregue.origem_consentimento, data.origem_consentimento, caso.nome)
      }
      for (const campo of fixture.campos_que_a_minimizacao_da_ponte_deve_preservar) {
        if (campo in data && campo !== 'origem') {
          // base_legal e normalizada para a forma canonica da fixture.
          const esperadoCampo = campo === 'base_legal' && esperado.baseLegal
            ? esperado.baseLegal : data[campo]
          assert.deepEqual(entregue[campo], esperadoCampo, `${caso.nome}.${campo}`)
        }
      }
    } else {
      // Envelope recusado: origem ausente, invalida ou divergente.
      assert.equal(typeof esperado.codigo, 'string', caso.nome)
      const valida = declaradas.length > 0
        && declaradas.every((v) => fixture.origem.acao.valores.includes(v))
        && new Set(declaradas).size === 1
      assert.equal(valida, false, caso.nome)
    }
    if (data.categoria === 'marketing') {
      assert.equal('origem' in data, false, caso.nome)
      assert.equal(data.origem_consentimento, 'formulario_site', caso.nome)
    }
  }
  const marketingOk = fixture.casos.find((c) => c.nome === 'marketing_com_prova_passa')
  assert.equal(marketingOk.esperado.origem, 'formulario_site')
  assert.equal(marketingOk.esperado.origemEvento, 'connect')
})
