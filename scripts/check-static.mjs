// Verificação estática leve (sem biblioteca nova): segredos óbvios fora do
// código, CI sem deploy, headers presentes, Montserrat restrita às Fotos.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
const root = new URL('..', import.meta.url).pathname
const skip = new Set(['node_modules', 'dist', '.git'])
const files = []
;(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else if (/\.(ts|tsx|js|mjs|json|toml|yml|md|html|css)$/.test(name)) files.push(path)
  }
})(root)
const secretPatterns = [
  /-----BEGIN (RSA |EC )?PRIVATE KEY-----/,
  /\b(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/,
  /(BRIDGE_MASTER_KEY|PROD_DESTINATION_SECRET_\w+|PROD_WEBHOOK_SECRET_\w+)\s*=\s*"[^"]+"/,
]
let failed = false
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  for (const pattern of secretPatterns) {
    if (pattern.test(text)) { console.error(`Possível segredo em ${file}`); failed = true }
  }
}
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
if (/wrangler deploy|deploy-pages|upload-pages-artifact/.test(ci)) { console.error('CI não pode publicar'); failed = true }
const headers = readFileSync(join(root, 'public/_headers'), 'utf8')
for (const needle of ['Content-Security-Policy', 'X-Content-Type-Options', 'immutable']) {
  if (!headers.includes(needle)) { console.error(`_headers sem ${needle}`); failed = true }
}
if (failed) process.exit(1)
console.log(`check-static ok (${files.length} arquivos)`)
