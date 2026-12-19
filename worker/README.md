# MOVA Flow Bridge (Cloudflare Worker + D1)

Backend real da Ponte MOVA: recebe webhooks do Gestão/Connect/genérico, valida
envelope v1, exige assinatura HMAC (ou modo de teste com chave de acesso),
deduplica por `id`, bloqueia comunicação sem consentimento, roteia pelas regras,
grava evento e ação no D1 e entrega em `{destino}/bridge/actions` quando a URL
de destino está configurada. Sem destino, a ação fica `aguardando_destino`.

## Endpoints

- `GET /health` — estado, versão e contadores (público, sem dados pessoais).
- `POST /setup/claim` — ativa a ponte uma única vez com o hash da chave criada no navegador.
- `POST /webhooks/gestao|connect|generic` — entrada de eventos.
- `GET /events`, `GET /outbox` — histórico (chave de acesso).
- `POST /outbox/:id/retry`, `POST /outbox/process` — entrega/retry (chave).
- `GET|PUT /rules`, `GET|PUT /config` — regras e destinos/segredos cifrados (chave).
- `DELETE /admin/test-data` — limpa eventos/ações de teste (chave).

Cron de 1 minuto processa a caixa de saída vencida.

## Publicar

Pré-requisitos: conta Cloudflare, D1 `mova-flow-bridge` criado e secret
`BRIDGE_MASTER_KEY` (32 bytes aleatórios em base64) só como secret do Worker.
Ajuste `database_id` em `wrangler.toml` e rode `wrangler deploy`, ou publique
pela API do Cloudflare com binding D1 + secret + cron. Nunca coloque segredo
neste repositório, no ZIP ou no chat.

Testes: `npm run test:worker` na raiz do projeto.

## Destinos dev × produção (0.15.1, versionável)

`wrangler.toml` versiona os destinos públicos e os service bindings; segredos
ficam só como secrets do Worker. Separação estrita em `destinationConfig`
(`src/index.js`), coberta por `worker/test/bridge-worker.test.mjs`:

- **Teste só em dev:** ação `simulated/test` só entrega a
  `DEV_DESTINATION_URL_CONNECT` / `DEV_DESTINATION_URL_GESTAO`; sem destino dev,
  fica `aguardando_destino` — nunca entrega a produção.
- **Real só em produção:** ação real entrega ao destino configurado na tela
  (D1, cifrado) ou ao fallback `PROD_DESTINATION_URL_CONNECT` /
  `PROD_DESTINATION_URL_GESTAO`. Conferido na conta em 2026-12-15:
  `PROD_DESTINATION_URL_GESTAO` existe em produção como **secret** (health
  `gestao: true`), por isso não é definido em `[vars]` no `wrangler.toml` —
  uma var vazia sobrescreveria/apagaria esse destino num redeploy.
- **Service bindings:** `CONNECT_SERVICE` (produção), `CONNECT_DEV_SERVICE` e
  `GESTAO_DEV_SERVICE` (dev), escolhidos pelo host do destino em
  `attemptDelivery`.
- **Health:** `GET /health` (e `/`) retorna `version: "0.15.1"`,
  `destinationsConfigured` e `devDestinationsConfigured` (só booleanos, sem
  segredo nem dado pessoal) e contadores.

Segredos esperados (nomes apenas): `BRIDGE_MASTER_KEY`,
`DEV_DESTINATION_SECRET_CONNECT`, `DEV_DESTINATION_SECRET_GESTAO`,
`DEV_WEBHOOK_SECRET_GESTAO`, `DEV_WEBHOOK_SECRET_CONNECT`,
`PROD_DESTINATION_SECRET_CONNECT`, `PROD_DESTINATION_SECRET_GESTAO`,
`PROD_DESTINATION_URL_GESTAO` (secret), `PROD_WEBHOOK_SECRET_GESTAO`.
`PROD_WEBHOOK_SECRET_CONNECT` não constava na lista de bindings conferida
em 2026-12-15 — reconciliar antes de qualquer redeploy.

> **Conferência em produção (2026-12-15, sem redeploy da Ponte):** bindings
> D1 `DB`, service bindings, cron de 1 min, `compatibility_date` e URLs
> dev/prod do Connect batem com este arquivo; health 0.15.1 `claimed: true`,
> destinos gestão/connect e dev gestão/connect `true`. **Porém** o código
> publicado diverge do local (hash/bytes diferentes) e
> `PROD_DESTINATION_URL_GESTAO` é secret em produção, então a Ponte **não
> foi redeployada** — reconciliar o código byte a byte e preservar
> D1/secrets/bindings/cron/claim/destinos antes de qualquer redeploy.
> `database_id` segue placeholder neste arquivo (ID real só no registro
> local de rollback, fora do repositório público).

## Candidata 0.16.0 (branch de finalização, não publicada)

Claim atômico de entrega, minimização de payload, LGPD base legal +
finalidade, workspace/allowlist (`BRIDGE_ALLOWED_WORKSPACES`), retenção
configurável (`BRIDGE_RETENTION_DAYS`/`BRIDGE_TEST_RETENTION_DAYS`),
health público mínimo (detalhe só com chave admin) e logs sem segredo.
Produção segue 0.15.1: não redeployar sem reconciliar o código publicado
byte a byte preservando D1/secrets/bindings/cron/claim/destinos — ver
`docs/FINALIZACAO_FLOW_PONTE_2026-12-15.md`.
