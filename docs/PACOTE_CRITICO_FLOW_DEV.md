# Pacote crítico Flow/Ponte — site publicado, Ponte sem redeploy

Data: 2026-12-15 · Base: MOVA Flow v0.18.1 (`worker/`, `public/`) ·
Autorização do João: publicar somente a parte Flow/Ponte, sem tocar
Connect/Gestão/envio (envio continua desligado).
Backup anterior: `~/workspace/mova-pacote-critico-dev/backup-flow-antes-pacote-critico-20261215-232702.tar.gz`
(sha256 `47e84894fe3a0447d691f1ad10067a3940f3626648849140203bc97ec3a5e9bf`).

## O que foi implementado

1. **Ponte 0.15.1 versionável (`worker/`)** — `worker/wrangler.toml` agora
   versiona destinos dev/prod (`DEV_DESTINATION_URL_*`,
   `PROD_DESTINATION_URL_CONNECT`; `PROD_DESTINATION_URL_GESTAO` é secret em
   produção e não é var — ver conferência abaixo) e service bindings
   `CONNECT_SERVICE`, `CONNECT_DEV_SERVICE`,
   `GESTAO_DEV_SERVICE`, além do D1 e do cron. Segredos só como nomes em
   comentário (`wrangler secret put`), nenhum valor no repositório.
   O código (`worker/src/index.js`, `VERSION = '0.15.1'`) já separava teste só
   em dev × real só em produção e expunha `GET /health` com
   `destinationsConfigured`/`devDestinationsConfigured`; isso ficou documentado
   em `worker/README.md` e guardado por `worker/test/wrangler-config.test.mjs`.
2. **Ícones PNG + regeneração da logo oficial** — `scripts/generate-icons.py`
   (`npm run icons`, requer Pillow) regenera `public/apple-touch-icon.png`
   (180), `icon-192.png`, `icon-512.png` e `icon-maskable-512.png` (80%, zona
   segura) a partir da imagem oficial embutida em `public/mova-flow-icon.svg`:
   só redimensionamento proporcional sobre branco, sem girar/espelhar/
   redesenhar. Ícones regenerados neste pacote; `movescolar-logo.png` intacta.
3. **CI sem deploy** — `.github/workflows/ci.yml`: `npm ci`, typecheck,
   testes do app, engine+PWA, worker e build, em push/PR/manual, permissão só
   de leitura, nenhuma etapa de publicação. O workflow do GitHub Pages deixou
   de publicar em push: agora é só `workflow_dispatch` manual.
4. **PWA rebuild** — cache do service worker alinhado à versão
   (`mova-flow-v0.18.1`, antes 0.18.0) e build refeito localmente; guardas em
   `tests/pwa-assets.test.mjs` (tamanhos PNG, manifest, precache, CI sem
   deploy). Atalho local: `npm run verify`.

## Preservado (sem alteração neste pacote)

Logos MOVA Flow e MOVESCOLAR, Montserrat somente na aba Fotos, preset
MOVESCOLAR clássico como padrão, contratos da ponte (envelope v1, HMAC,
idempotência, consentimento) e comportamento do app. Connect/Gestão/envio não foram tocados.

## Conferência em produção e publicação (2026-12-15)

- Backup/registro de rollback local (fora do repo, sem segredos) com o
  deployment Pages anterior e a versão/deployment atuais do Worker da Ponte.
- Bindings conferidos na conta Cloudflare (só nomes/tipos, sem valores de
  secret): D1 `DB` → banco `mova-flow-bridge`, service bindings
  `CONNECT_SERVICE`/`CONNECT_DEV_SERVICE`/`GESTAO_DEV_SERVICE`, cron
  `* * * * *`, `compatibility_date` 2026-12-01 e URLs dev/prod do Connect
  batem com `worker/wrangler.toml`. Health da Ponte: 0.15.1, `claimed: true`,
  destinos gestão/connect `true`, dev gestão/connect `true`.
- **Ponte NÃO redeployada (pendente exata):** o código publicado diverge do
  local (hash/bytes diferentes), `PROD_DESTINATION_URL_GESTAO` e
  `PROD_DESTINATION_SECRET_GESTAO` existem em produção como secrets (o
  wrangler anterior definiria a URL como var vazia e apagaria o destino
  Gestão — corrigido neste pacote), `PROD_WEBHOOK_SECRET_CONNECT` não
  constava nos bindings e `database_id` segue placeholder. Reconciliar o
  código byte a byte e preservar D1/secrets/bindings/cron/claim/destinos
  antes de qualquer redeploy da Ponte.
- **Site Flow publicado** via Cloudflare Pages Direct Upload
  (https://mova-flow.pages.dev/), mesmo `dist/` v0.18.1: Fotos, preset
  MOVESCOLAR clássico padrão, logos e Montserrat preservados; ícones PNG
  em `public/` incluídos no upload. GitHub push não faz auto-deploy
  (Direct Upload manual).
- **CI no GitHub pendente de permissão:** `.github/workflows/ci.yml` (sem
  deploy) e `deploy-pages.yml` (só manual) estão no pacote local/ZIP, mas o
  push foi recusado com 403 (`Resource not accessible by integration`) —
  o app do GitHub não tem permissão de workflows neste repositório. Liberar
  essa permissão ou subir os dois arquivos manualmente para ativar a CI.
- Texto versionado no GitHub (`Movasistems-1579/mova-flow`) por snapshot:
  CI sem deploy, script de ícones e docs. **PNG binário não entra no
  snapshot** (limitação do conector): os ícones vivem em `public/` local,
  no ZIP e no site publicado, e são regeneráveis com `npm run icons`.

## Limitações

- A regeneração de ícones depende de Pillow (Python), fora do `npm ci`; a CI
  não regenera ícones, só verifica os PNG presentes localmente/no site.
- `database_id` do D1 continua placeholder no repositório público; o ID real
  ficou só no registro local de rollback.
