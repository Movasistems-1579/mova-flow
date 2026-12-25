// Etapa 6 — regressão estática: Estúdio primeiro, menu mobile, logo,
// acessibilidade e mobile. Não substitui navegador/iPhone físico.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const shell = read('src/app/AppShell.tsx')
const account = read('src/app/AccountPanel.tsx')
const styles = read('src/styles.css')
const index = read('index.html')
const backend = read('src/features/bridge/bridgeBackend.ts')

test('abre em Estúdio e menu é Estúdio/Editor/Modelos/Automação/Mais nessa ordem', () => {
  assert.match(shell, /useState<Section>\('home'\)/)
  const labels = [...shell.matchAll(/\{ id: '(?:home|editor|models|automation|more)', label: '([^']+)' \}/g)]
    .map((m) => m[1])
  assert.deepEqual(labels.slice(0, 5), ['Estúdio', 'Editor', 'Modelos', 'Automação', 'Mais'])
  assert.match(shell, /className="mobile-nav" aria-label="Navegação principal no celular"/)
  assert.match(shell, /aria-current=\{active \? 'page' : undefined\}/)
})

test('logo MOVA exato presente com alt e dimensões; identidade preservada', () => {
  assert.ok(existsSync(new URL('../public/mova-flow-logo.svg', import.meta.url)))
  assert.ok(existsSync(new URL('../public/movescolar-logo.png', import.meta.url)))
  assert.match(shell, /mova-flow-logo\.svg`\} alt="MOVA Flow" width="484" height="647"/)
  assert.match(styles, /\.photo-editor\{font-family:Montserrat/); assert.match(shell, /studio-brand-name/)
})

test('login acessível: labels, autocomplete, status e alerta', () => {
  for (const id of ['auth-email', 'auth-senha', 'auth-empresa', 'auth-mfa', 'auth-convite']) {
    assert.match(account, new RegExp(`htmlFor="${id}"`))
    assert.match(account, new RegExp(`id="${id}"`))
  }
  assert.match(account, /autoComplete="email"/)
  assert.match(account, /autoComplete=\{mode === 'login' \? 'current-password' : 'new-password'\}/)
  assert.match(account, /role="status"/)
  assert.match(account, /role="alert"/)
  assert.match(account, /aria-labelledby="auth-titulo"/)
})

test('mobile: viewport cover, safe-area, alvos de 44px e movimento reduzido', () => {
  assert.match(index, /width=device-width, initial-scale=1\.0, viewport-fit=cover/)
  assert.match(styles, /env\(safe-area-inset-bottom\)/)
  assert.match(styles, /env\(safe-area-inset-top\)/)
  assert.ok((styles.match(/min-height:\s?44px/g) ?? []).length >= 8)
  assert.match(styles, /@media\(prefers-reduced-motion:reduce\)/)
  assert.match(styles, /@media\(max-width:680px\)/)
  assert.match(styles, /@media\(max-width:380px\)/)
})

test('nenhuma chave administrativa guardada no navegador', () => {
  assert.match(backend, /credentials: 'include'|credentials:"include"|credentials: "include"/)
  assert.match(backend, /apaga chave legada/)
  assert.doesNotMatch(backend, /JSON\.stringify\(\{[^}]*\bkey\b/)
  assert.match(backend, /JSON\.stringify\(\{ url: settings\.url \}\)/)
})
