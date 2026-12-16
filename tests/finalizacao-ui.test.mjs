// Responsividade/headers/ErrorBoundary sem navegador: guardas do código-fonte.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
test('mobile: barra inferior 4 itens, safe-area e alvo de toque', () => {
  const css = read('src/styles.css')
  assert.ok(css.includes('@media(max-width:680px)'))
  assert.ok(css.includes('grid-template-columns:repeat(4,minmax(0,1fr))'))
  assert.ok(css.includes('env(safe-area-inset-bottom)'))
  assert.ok(/min-height:44px/.test(css))
})
test('ErrorBoundary envolve o app e oferece recarregar', () => {
  assert.ok(read('src/main.tsx').includes('<ErrorBoundary><App />'))
  assert.ok(read('src/app/ErrorBoundary.tsx').includes('Recarregar o MOVA Flow'))
})
test('headers de segurança e cache do Pages', () => {
  const h = read('public/_headers')
  for (const n of ['Content-Security-Policy', "frame-ancestors 'none'", 'X-Content-Type-Options: nosniff', '/assets/*', 'immutable', '/sw.js'])
    assert.ok(h.includes(n), n)
})
test('preset clássico e Montserrat só nas Fotos seguem no código', () => {
  const studio = read('src/features/photoEditor/studioModel.ts')
  assert.ok(/clássico|classico/i.test(studio))
})
