import { defineConfig } from 'vitest/config'

// Os testes em tests/*.test.mjs são do runner nativo do Node (npm run test:engine),
// não do Vitest. O Vitest cobre apenas os testes junto ao código-fonte.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
})
