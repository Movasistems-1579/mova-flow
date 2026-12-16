// CI local reproduzível (P1): mesma sequência do workflow, sem deploy.
// Uso: npm run ci:local [-- --audit]  (audit estrito só com a flag; neste
// ambiente o registry já recusou com 403 policy_denied — não fingimos verde).
import { spawnSync } from 'node:child_process'
const steps = [
  ['lint estático', ['run', 'lint']],
  ['typecheck', ['run', 'typecheck']],
  ['testes app (vitest)', ['test']],
  ['testes engine/PWA/UI', ['run', 'test:engine']],
  ['testes ponte/worker', ['run', 'test:worker']],
  ['build (sem publicar)', ['run', 'build']],
]
if (process.argv.includes('--audit')) steps.splice(1, 0, ['npm audit (high)', ['audit', '--audit-level=high']])
for (const [name, args] of steps) {
  console.log(`\n== CI local: ${name} ==`)
  const r = spawnSync('npm', args, { stdio: 'inherit' })
  if (r.status !== 0) { console.error(`CI local FALHOU em: ${name}`); process.exit(r.status || 1) }
}
console.log('\nCI local OK (sem deploy, sem publicação).')
