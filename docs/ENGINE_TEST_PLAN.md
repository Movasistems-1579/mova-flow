# Plano de testes do motor MVP

## Cobertura local inicial
- Fluxo válido `manual_trigger → finish`.
- Nome vazio.
- Ausência ou duplicidade de gatilho.
- Aresta pendente para nó inexistente.
- Ciclo no grafo.
- Nó inalcançável.
- Finalização inalcançável.
- ID duplicado.
- Tipo de nó não suportado.

## Comandos
```bash
npm ci
npm run typecheck
npm test
npm run build
```

## Critérios antes de conectar banco
- Todos os testes locais passam.
- TypeScript sem erros.
- Build de produção local concluído.
- Revisão de RLS e autorização por workspace concluída.
- Mapeamento de identidade Neon Auth aprovado.

## Testes ainda não implementados
- Integração com PostgreSQL/Neon.
- Isolamento entre workspaces (RLS).
- API autenticada e permissões por papel.
- Worker, fila, retries, idempotência e cancelamento.
- SSRF, rate limiting e armazenamento seguro de segredos.
