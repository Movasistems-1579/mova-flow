# Relatório de testes MOVA Flow v0.7.0

Data: 2026-12-15

## Testes executados

Comando: `node --experimental-strip-types --test tests/*.test.mjs`

Resultado observado: 10 testes aprovados, 0 falhas, 0 ignorados.

Cobertura exercitada:
- execução de gatilho, atribuição de valores e finalização;
- seleção do ramo verdadeiro de condição;
- rejeição de fluxo inválido;
- proteção contra chaves perigosas;
- limite de etapas;
- fila com conclusão bem-sucedida;
- idempotência;
- retentativas e falha final;
- fila vazia.

## Não executado

- `npm install` / `npm ci`: dependências não instaladas neste ambiente;
- `npm run typecheck` e `npm run build`: dependências de React/Vite e tipos não disponíveis localmente;
- integração com Neon, autenticação, GitHub ou Cloudflare: não iniciada.

Os testes acima validam os módulos executados com o suporte de TypeScript nativo do Node 22. Não equivalem a um build completo da aplicação.
