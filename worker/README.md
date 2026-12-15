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
