# Finalização MOVA Flow + Ponte — branch de desenvolvimento (2026-12-15)

> **Nada aqui está publicado.** Site em produção segue **0.18.1**
> (https://mova-flow.pages.dev/, Direct Upload) e Ponte em produção segue
> **0.15.1** (health conferido em leitura: destinos Gestão/Connect `true`,
> 10 eventos, 8 entregues, 0 aguardando destino). Esta branch traz o site
> candidato **0.18.2** e a Ponte candidata **0.16.0** só em código/teste
> local. Sem merge, sem redeploy da Ponte, sem migration de produção, sem
> dado real, sem envio, sem credencial nova e sem custo.

Produtos independentes: Gestão, Connect e Flow/Ponte se falam por
API/webhook/evento assinado. **MOVA ID não existe** — é decisão futura.
Logo MOVA/MOVESCOLAR exatas preservadas; Montserrat só na aba Fotos;
preset MOVESCOLAR clássico segue padrão; mobile/PWA preservados.

## Inventário (estado anterior)

- Repo público `Movasistems-1579/mova-flow`, HEAD `8e2b98a` (pacote crítico
  `205c182` + nota de CI), nenhum PR aberto na conferência.
- Site React 19 + TypeScript + Vite, 3 dependências de produção
  (react, react-dom, @fontsource/montserrat); dados do app em `localStorage`.
- Ponte Worker + D1 + cron de 1 minuto; código local 0.15.1 versionável,
  mas **o código publicado diverge do local** e o destino Gestão de
  produção existe como secret — redeploy sem reconciliar apagaria destino.
- CI (`ci.yml`, sem deploy) existe no código, mas o push de workflows foi
  recusado com 403 (permissão do app do GitHub); Pages só manual.
- Ícones PNG fora do snapshot do GitHub; regeneráveis com `npm run icons`
  a partir da logo oficial embutida (Pillow fora do `npm ci`).

## Classificação

| Item | Classe |
|---|---|
| Fotos/Photo Studio, preset clássico, PWA mobile, fluxos locais, aprovação/espera locais | Concluído (publicado 0.18.1) |
| Ponte: envelope v1, HMAC anti-replay, idempotência, dev×prod, retry/backoff, caso real JCS → `aguardando_envio` | Concluído (produção 0.15.1) |
| Claim atômico de entrega, duplicidade concorrente, minimização de payload, base legal+finalidade, workspace validado/allowlist, retenção configurável, health público mínimo, logs sem segredo, SSRF em destino, ErrorBoundary, headers/cache, Vite/Vitest atualizados, CI com lint+`npm audit` | Melhoria implementada nesta branch (dev, sem publicar) |
| Login/workspace multi-empresa real, papéis/permissões por produto, MOVA ID | Não implementado (decisão futura; allowlist é só barreira) |
| Emissão dos demais eventos Gestão/Connect; Connect→Gestão automático; envio real | Incompleto — um ponto por vez, envio segue desligado |
| Reconciliar código publicado da Ponte byte a byte; ativar CI no GitHub (403); PNG no repo; `database_id` real fora do repo público | Bloqueado externo / exige autorização |
| Rate-limit distribuído, alerta/monitoramento, termos/privacidade, cobrança/onboarding SaaS | Não implementado |

## O que esta branch muda (só dev)

Ponte 0.16.0 candidata (`worker/`):

1. **Claim atômico**: entrega só de quem grava `claim_token` (60s);
   cron/retry simultâneos não duplicam; claim vencido libera; retry manual
   respeita entrega em andamento (409). Colunas aditivas
   (`idempotency_key`, `claim_token`, `claim_expires_at`) — em D1 existente
   entram por `ALTER TABLE` aditivo, sem apagar dado; unicidade de evento
   passa a ser por `(workspace_id, external_id)` em banco novo (legado
   global é mais estrito e continua compatível).
2. **Minimização**: só campos operacionais conhecidos gravam/atravessam;
   e-mail, telefone, documento, endereço e aninhados são descartados na
   entrada. Resposta do destino não é gravada (só status HTTP).
3. **LGPD**: comunicação exige `consentimento=true` **ou** base legal
   conhecida (ex.: execução de contrato) **+ finalidade** declarada.
   Base vazia/inventada bloqueia.
4. **Workspace**: formato validado; `BRIDGE_ALLOWED_WORKSPACES`
   (lista separada por vírgula) barra outra empresa com 403 quando
   configurado. Vazio mantém compatibilidade single-tenant atual —
   configurar é obrigatório antes de multi-empresa/redeploy.
   `/events` e `/outbox` aceitam filtro `?workspaceId=`.
5. **Retenção configurável**: `BRIDGE_RETENTION_DAYS=90` e
   `BRIDGE_TEST_RETENTION_DAYS=7` (vars sem segredo); cron apaga só
   terminal/teste vencido, nunca fila viva. `POST /admin/retention/run`
   (só chave admin) roda e devolve contadores. `0` desliga (não recomendado).
6. **Health/rate-limit/logs**: `/health` público devolve só
   ok/serviço/versão/status/claimed; contadores e destinos só com chave
   admin. Rate-limit em memória por isolate (documentado: não é
   distribuído) com `Retry-After`; CORS só reflete origem permitida;
   erro 500 genérico; log estruturado só com código/rota/status — sem
   payload, contato, assinatura ou chave. Claim de ativação atômico
   (`INSERT OR IGNORE`); destino configurado recusa URL privada/metadata/
   com credencial (SSRF).

Site 0.18.2 candidato:

7. **ErrorBoundary** com recarregar (sem tela branca, sem expor detalhe).
8. **`public/_headers`** (Cloudflare Pages): CSP restrita (conexão só à
   Ponte), `nosniff`, anti-frame, cache imutável em `/assets/*` e
   `no-cache` em `sw.js`. GitHub Pages ignora `_headers`.
9. **Dependências**: Vite 6.1.0 → 6.4.6, Vitest 3.0.5 → 3.2.7,
   @vitejs/plugin-react 4.3.4 → 4.7.0 (CVE do dev server; site publicado
   não era afetado — não expor `npm run dev` na rede).
10. **CI sem deploy**: `npm run lint` (verificação estática própria, sem
    biblioteca nova: segredo óbvio, CI sem publicação, headers) +
    `npm audit --audit-level=high` antes de typecheck/testes/build.
    Ativar no GitHub segue pendente da permissão de workflows (403).

## Reconciliação da Ponte — somente leitura, antes de qualquer redeploy

Não redeployar até cumprir, com autorização expressa do João:

1. Exportar o código **publicado** do Worker pela conta Cloudflare
   (dashboard/API autorizada) e comparar byte a byte/hash com
   `worker/src/index.js` desta branch; registrar divergências sem
   copiar segredo para chat/repo/log.
2. Conferir só **nomes/tipos** de bindings/secrets: D1 `DB`, service
   bindings `CONNECT_SERVICE`/`CONNECT_DEV_SERVICE`/`GESTAO_DEV_SERVICE`,
   cron `* * * * *`, `compatibility_date`, e que
   `PROD_DESTINATION_URL_GESTAO` continua secret (nunca var vazia) e
   `PROD_WEBHOOK_SECRET_CONNECT` — ausente na conferência de 15/12 — foi
   resolvido. `database_id` real fica fora do repo público.
3. Confirmar claim existente (só existência, nunca o hash/chave) e health
   (versão, destinos, contadores) antes/depois.
4. Testar a candidata em Worker/D1 de homologação (dev), com eventos
   marcados, duplicado, sem assinatura e sem base legal; só então decidir
   redeploy com backup do D1, rollback pronto e janela combinada.
5. Definir `BRIDGE_ALLOWED_WORKSPACES` com os workspaces reais e revisar
   retenção (90/7) antes de ligar o cron novo em produção.

## Testes (homologação local)

`npm run verify` = lint estático + typecheck + Vitest + engine/PWA/UI +
Worker + build. Novos testes cobrem claim de ativação/entrega, 401 sem
chave, health mínimo, allowlist de workspace, LGPD, minimização,
duplicidade concorrente, retenção, SSRF, mobile/headers/ErrorBoundary.
`npm audit` local pode ser recusado pelo registry do ambiente (403 já
observado); na CI do GitHub ele roda de verdade.

## Pendências, autorizações e custos

- Autorização do João para: merge, publicar site (Direct Upload),
  reconciliar/redeployar Ponte, ativar CI (permissão workflows),
  configurar allowlist/retenção em produção, qualquer envio real.
- Custo: R$ 0 nesta branch (sem serviço pago, sem biblioteca nova).
  Rate-limit distribuído/monitoramento/domínio podem custar — aprovar antes.
- Sem login multi-empresa, esta branch **não** torna o Flow SaaS vendável
  self-service; segue vendável assistido (Photo Studio + Ponte acompanhada).
