// Missao 8.1 (Flow): metadata reproduzivel de uma execucao do harness.
//
// Mesma especificacao dos outros produtos MOVA: produto, harness id,
// versao do contrato, commit SHA (argumento/env ou null), data UTC,
// runtime, ambiente, comando, pass/fail/skipped, resultado, simulados e
// sha256 dos artefatos. Sem rede, sem secrets, sem envio: so le arquivos
// locais para o hash e imprime JSON no stdout.
//
// Uso:
//   node scripts/harness-metadata.mjs --pass 51 --fail 0 --skipped 0
//   node scripts/harness-metadata.mjs --pass 51 --fail 0 \
//     --commit <sha> --comando "npm run verify" \
//     --artefato docs/contrato/ponte-connect-fixture.json
// Commit tambem pode vir de COMMIT_SHA, GITHUB_SHA ou HARNESS_COMMIT_SHA;
// sem nenhum, commit_sha e null (nunca inventado).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PRODUTO = 'mova-flow'
export const HARNESS_ID = 'mova-flow-harness'
export const ARTEFATO_PADRAO = 'docs/contrato/ponte-connect-fixture.json'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

export function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function inteiroNaoNegativo(valor, campo) {
  const n = valor == null ? 0 : Number(valor)
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`${campo} deve ser inteiro >= 0 (recebido: ${valor})`)
  }
  return n
}

function commitValido(valor) {
  if (valor == null) return null
  const texto = String(valor).trim().toLowerCase()
  if (!texto) return null
  // SHA hex (curto ou completo); qualquer outra coisa nao e commit.
  return /^[0-9a-f]{7,64}$/.test(texto) ? texto : null
}

export function versaoContratoFixture(raiz = RAIZ) {
  const fixture = JSON.parse(
    readFileSync(join(raiz, ARTEFATO_PADRAO), 'utf8'))
  return fixture.versao
}

export function criarMetadataHarness(opcoes = {}) {
  const env = opcoes.env ?? process.env
  const raiz = opcoes.raiz ?? RAIZ
  const pass = inteiroNaoNegativo(opcoes.pass, 'pass')
  const fail = inteiroNaoNegativo(opcoes.fail, 'fail')
  const skipped = inteiroNaoNegativo(opcoes.skipped, 'skipped')
  const agora = opcoes.agora instanceof Date ? opcoes.agora : new Date()
  const caminhos = opcoes.artefatos?.length ? opcoes.artefatos : [ARTEFATO_PADRAO]
  const artefatos = caminhos.map((caminho) => {
    const absoluto = isAbsolute(caminho) ? caminho : resolve(raiz, caminho)
    return { caminho, sha256: sha256Bytes(readFileSync(absoluto)) }
  })
  return {
    produto: PRODUTO,
    harness_id: HARNESS_ID,
    versao_contrato: opcoes.versaoContrato ?? versaoContratoFixture(raiz),
    commit_sha: commitValido(opcoes.commitSha
      ?? env.HARNESS_COMMIT_SHA ?? env.COMMIT_SHA ?? env.GITHUB_SHA ?? null),
    data_utc: agora.toISOString(),
    runtime: {
      node: process.version,
      plataforma: process.platform,
      arquitetura: process.arch,
    },
    ambiente: opcoes.ambiente ?? env.HARNESS_AMBIENTE ?? env.NODE_ENV ?? 'local',
    comando: opcoes.comando ?? 'npm run verify',
    testes: { pass, fail, skipped, total: pass + fail + skipped },
    resultado: fail > 0 ? 'fail' : pass > 0 ? 'pass' : 'inconclusivo',
    // Harness local com mocks/dados ficticios sobre a Ponte candidata;
    // nada e enviado e producao (site 0.18.1, Ponte 0.15.1) nao e tocada.
    simulados: true,
    artefatos,
  }
}

export function parseArgs(argv) {
  const opcoes = { artefatos: [] }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const valor = () => {
      if (i + 1 >= argv.length) throw new Error(`falta valor para ${arg}`)
      return argv[++i]
    }
    if (arg === '--pass') opcoes.pass = valor()
    else if (arg === '--fail') opcoes.fail = valor()
    else if (arg === '--skipped') opcoes.skipped = valor()
    else if (arg === '--commit') opcoes.commitSha = valor()
    else if (arg === '--comando') opcoes.comando = valor()
    else if (arg === '--ambiente') opcoes.ambiente = valor()
    else if (arg === '--artefato') opcoes.artefatos.push(valor())
    else throw new Error(`argumento desconhecido: ${arg}`)
  }
  return opcoes
}

const executadoDireto = process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (executadoDireto) {
  try {
    const metadata = criarMetadataHarness(parseArgs(process.argv.slice(2)))
    console.log(JSON.stringify(metadata, null, 2))
    if (metadata.resultado === 'fail') process.exitCode = 1
  } catch (erro) {
    console.error(`harness-metadata: ${erro.message}`)
    process.exitCode = 2
  }
}
