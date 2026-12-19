# Missão 4 — Flow/Ponte: origem explícita + reconciliação + multi-tenancy (dev, sem publicar)

Branch `feature/flow-origem-explicita-multiworkspace`, empilhada sobre o
PR #5 (`feature/flow-multiworkspace`, Missão 3) → PR #3 → PR #2 (SSRF IPv6)
→ PR #1. Site candidato 0.20.0-dev, Ponte candidata 0.18.0-dev.
**Produção intacta:** site 0.18.1, Ponte publicada 0.15.1 sem redeploy,
sem merge, sem migration de produção, sem dado real, sem envio, sem custo.

## 1) Origem explícita — envelope é o único responsável

Fecha o FAIL do integrado da Missão 3: o Connect derivava a origem LGPD do
prefixo `gestao_` do id do evento; id sem prefixo nascia
`bloqueado_sem_consentimento`.

Contrato novo (fixture compartilhada v2 em
`docs/contrato/ponte-connect-fixture.json`):

- `envelope.source` é validado pela Ponte contra o catálogo de tipos, a rota
  `/webhooks/:source` e a assinatura HMAC (janela de 300 s). É a **única**
  autoridade de origem.
- A Ponte **injeta** `data.origem = envelope.source` após a minimização,
  grava no evento e entrega `acao.origem` + `acao.evento.origem`. Texto de
  regra (`origem = ...`) não redefine: o envelope vence.
- `data.origem`/`data.source` **divergente** do envelope = envelope
  rejeitado (400, fail-closed, anti-spoofing). Igual (inclusive "Gestão"
  com acento) é preservado/normalizado.
- Detalhe de captação vai em `origem_consentimento` (ex.: `formulario_site`),
  nunca em `origem`. Evento de teste da tela e testes antigos migraram.
- **Formato do id livre**: nenhum prefixo é exigido nem interpretado.
- Retry de ação legada (outbox gravada antes da injeção) recebe a origem do
  evento registrado (`events.source`) na entrega.
- Espelho no cliente: `validateBridgeEnvelope`/`makeBridgeEnvelope`
  (`src/features/bridge/bridgeTransport.ts`) aplicam a mesma regra.

**Estratégia única com o Connect (frente dona executa):** substituir a cópia
da fixture no Connect pela v2, ler `origem` explícita (já lê) e remover o
fallback `causedBy.startsWith('gestao_')` **só depois** do redeploy
homologado da Ponte — até lá ele é legado tolerado, nunca requisito. Nenhum
cherry-pick duplicado: o PR #4 continua incorporado via PR #5 (abaixo) e não
deve ser mergeado; fechar como incorporado após revisão.

Preservado: HMAC 300 s, idempotência por workspace+id, allowlist de
workspace fail-closed, minimização (contato/documento fora; descadastrado
atravessa e bloqueia), base legal canônica + finalidade, retry/backoff +
claim atômico, SSRF IPv4/IPv6 + allowlist de hosts + 3xx permanente (PR #2),
rate limit D1, retenção dry-run.

## 2) Reconciliação PR #3 × PR #4 (conferida de novo, sem duplicar)

Commits: PR #3 `30d95b0` sobre PR #2 `debff8b` sobre PR #1 `03586bf`;
PR #4 `f1b1275` sobre PR #1 (sem PR #2/#3). Linha única = PR #3 + conteúdo
único do PR #4, já incorporado no PR #5 `b1e7b2f` e retestado aqui:
campos `prova_ref/consentimento_em/contato_id/total_original/canal_aprovacao/
prazo_entrega/teste_sem_cliente_real`, bases `protecao_da_vida/
tutela_da_saude/protecao_do_credito`, aliases. Regressões do PR #4 não
voltam (allowlist vazia aberta, descadastrado sem bloquear, SSRF só IPv4,
rate em memória, retenção direta) — guarda em
`worker/test/contrato-reconciliado.test.mjs`. Nada válido descartado; nada
cherry-picked de novo nesta missão. Ordem de revisão/merge futuro (com
autorização): #1 → #2 → #3 → #5 → esta; #4 fechar como incorporado.

## 3) Multi-tenancy genérico (dev local, sem fachada de login)

Sobre o núcleo da Missão 3 (workspaces isolados, fluxos, execuções/logs
redigidos, histórico/reexecução, permissões, limites, auditoria encadeada,
exportação sem segredo, exclusão com nome exato):

- **Integrações por workspace** (`gestao/connect/webhook/connector/generic`):
  CRUD com permissões `integrations:read/write`, config sem segredo, URL só
  HTTPS pública (SSRF), conector vinculado só do próprio tenant; ID de outro
  tenant = `not_found` em ler/editar/excluir. Painel lista/cria integrações.
- **Credenciais**: `getConnector` isolado + rotação auditada da referência
  de cofre (`vault:…`); segredo em claro continua recusado em tudo.
- **Anti-escalação**: admin não cria/promove/remove admin (só o dono);
  `changeMemberRole` com dono protegido; editar fluxo não injeta conector
  de outro tenant (guarda que só existia na criação).
- **Sessão revogável**: `sessionId` + `revokeSession` (logout vale antes de
  expirar, persiste). Identidade real continua futura (MOVA ID/OIDC) — a
  sessão do núcleo segue objeto validado, sem login fingido.
- **Persistência com integridade**: formato versionado + checksum
  (`serializeStore`/`deserializeStore`); adulteração, registro órfão de
  outro workspace, segredo em claro ou auditoria quebrada recusam a carga
  inteira. Formato cru da Missão 3 ainda carrega pela mesma validação.
- Schema dev estendido (não aplicado): `mw_integrations`, `mw_sessions`
  (só hash do token), `mw_invitations` em
  `worker/schema-multiworkspace-dev.sql`.

Ninguém vê/edita/executa outro tenant: toda operação autoriza sessão +
vínculo + papel e filtra por `workspaceId`; negativos cobertos em teste
(fluxo, execução, conector, integração, membros, auditoria, exportação).

## 4) Preservado

Photo Studio, logo MOVESCOLAR exata, Montserrat só nas Fotos, preset
MOVESCOLAR clássico padrão, Fotos como tela principal, menu
Fotos/Modelos/Automação/Mais, mobile/PWA. Arquivos de foto/logo fora do diff.

## 5) Limites honestos / pendências

Sem login/servidor/banco multi-tenant ligados: painel em localStorage deste
navegador (agora íntegro), núcleo impõe o isolamento que o backend futuro
(Worker/D1 ou Supabase+RLS) deve replicar em staging. Ponte candidata não
redeployada: exige reconciliação byte a byte da 0.15.1, allowlists de
produção, fixture v2 adotada no Connect e autorização expressa. CI do
GitHub segue bloqueada por permissão de workflows (403 conhecido).
