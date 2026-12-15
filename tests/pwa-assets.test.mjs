// Guarda do PWA: ícones PNG da logo oficial, manifest e cache do SW
// alinhados à versão do package.json (rebuild não pode regredir).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const pkg = JSON.parse(read('package.json'))
const manifest = JSON.parse(read('public/manifest.webmanifest'))

function pngSize(path) {
  const buf = readFileSync(new URL(path, root))
  assert.equal(buf.subarray(1, 4).toString(), 'PNG', `${path} não é PNG`)
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
}

test('ícones PNG existem nos tamanhos do manifest/index', () => {
  assert.deepEqual(pngSize('public/apple-touch-icon.png'), [180, 180])
  assert.deepEqual(pngSize('public/icon-192.png'), [192, 192])
  assert.deepEqual(pngSize('public/icon-512.png'), [512, 512])
  assert.deepEqual(pngSize('public/icon-maskable-512.png'), [512, 512])
  const srcs = manifest.icons.map((i) => i.src)
  for (const src of ['./icon-192.png', './icon-512.png', './icon-maskable-512.png'])
    assert.ok(srcs.includes(src), `manifest sem ${src}`)
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'))
})

test('regeneração dos ícones parte da logo oficial, sem redesenhar', () => {
  assert.ok(existsSync(new URL('scripts/generate-icons.py', root)))
  const script = read('scripts/generate-icons.py')
  assert.ok(script.includes('mova-flow-icon.svg'))
  assert.ok(script.includes('NÃO redesenhar'))
  assert.ok(existsSync(new URL('public/mova-flow-logo.svg', root)))
  assert.ok(existsSync(new URL('public/movescolar-logo.png', root)))
})

test('service worker usa a versão atual e precache dos ícones', () => {
  const sw = read('public/sw.js')
  assert.ok(sw.includes(`mova-flow-v${pkg.version}`), 'cache do SW fora da versão do package.json')
  for (const asset of ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'manifest.webmanifest'])
    assert.ok(sw.includes(asset), `SW sem precache de ${asset}`)
  const index = read('index.html')
  assert.ok(index.includes('apple-touch-icon.png') && index.includes('manifest.webmanifest'))
})

test('CI verifica sem deploy e Pages é só manual', () => {
  const ci = read('.github/workflows/ci.yml')
  for (const cmd of ['npm run typecheck', 'npm test', 'npm run test:engine', 'npm run test:worker', 'npm run build'])
    assert.ok(ci.includes(cmd), `CI sem ${cmd}`)
  assert.ok(!/deploy-pages|upload-pages-artifact|wrangler deploy/.test(ci), 'CI não pode publicar')
  const pages = read('.github/workflows/deploy-pages.yml')
  assert.ok(!/^\s*push:/m.test(pages), 'Pages não pode publicar em push')
  assert.ok(pages.includes('workflow_dispatch'))
})
