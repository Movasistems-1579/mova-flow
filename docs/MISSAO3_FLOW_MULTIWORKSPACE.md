# Missão 3 — MOVA Flow multiworkspace + Ponte reconciliada (dev, sem publicar)

Branch `feature/flow-multiworkspace`, empilhada sobre o PR #3
(`fix/mova-flow-bridge-contract` → PR #2 SSRF IPv6 → PR #1 finalização).
Site candidato 0.19.0-dev, Ponte candidata 0.17.0-dev. **Produção intacta:**
site 0.18.1, Ponte publicada 0.15.1 sem redeploy, sem merge, sem migration
de produção, sem dado real, sem envio, sem custo.

## Reconciliação PR #3 × PR #4
Ver `docs/CONTRATO_PONTE_CONNECT_P1.md`. Linha = PR #3 + conteúdo único do
PR #4 (campos/bases/aliases). Conflitos resolvidos a favor da segurança do
PR #3 (fail-closed, bloqueio de descadastrado, SSRF, rate D1, dry-run).

## Produto genérico (qualquer negócio)
Núcleo puro `src/features/multiworkspace/multiworkspace.ts` + painel
`src/app/WorkspacesPanel.tsx` (Automação → Workspaces):

- Workspaces independentes, nascem vazios/isolados; troca de workspace;
  exportação sem segredo; exclusão com nome exato + lápide de auditoria.
- Fluxos por workspace: gatilhos manual/webhook/evento/agendado, condições
  seguras (sem eval, sem `__proto__`), ações log/variável/webhook/conector/
  comunicação LGPD; duplicar (nasce pausado), pausar/ativar, excluir.
- Histórico/logs redigidos (e-mail/documento/telefone/segredo fora),
  reexecução com linhagem, idempotência por workspace, rate limit.
- Webhooks: HMAC SHA-256 com janela anti-replay; URL de saída só HTTPS
  público (SSRF IPv4/IPv6 igual à Ponte). No dev local nada chama rede:
  webhook/conector/comunicação ficam "enfileirados" no log.
- Conectores com credencial só por referência de cofre (`vault:…`) + dica
  mascarada; segredo em claro é recusado em fluxo/conector/exportação.
- Permissões owner/admin/editor/operator/viewer; papel vale o vínculo, não
  o declarado na sessão; sessão expirada/estranha recusada; ID de outro
  workspace = não encontrado (sem vazar existência).
- Limites de plano (inicial/profissional/empresarial/personalizado):
  workspaces, membros, fluxos, conectores, execuções/mês, retenção.
- Auditoria append-only encadeada por hash, sem dado sensível; retenção com
  dry-run. Schema dev em `worker/schema-multiworkspace-dev.sql` (não aplicado).

## Ponte MOVA (integração específica, separada)
Gestão ↔ Connect continua na Ponte: HMAC, idempotência, LGPD
(descadastrado bloqueia; base legal canônica + finalidade), rate limit D1,
SSRF/allowlist, logs sem dado sensível, Worker/D1 dev local. O produto
genérico não substitui a Ponte; ela é um conector/integração dele.

## Preservado
Photo Studio, logo MOVESCOLAR exata, Montserrat só nas Fotos, preset
MOVESCOLAR clássico padrão, Fotos como tela principal, menu
Fotos/Modelos/Automação/Mais, mobile/PWA.

## Limites honestos / pendências
Sem login/servidor/banco multi-tenant ligados: o painel guarda em
localStorage deste navegador e o núcleo impõe o isolamento que o backend
futuro deve replicar (sessão real/MOVA ID, Worker/D1 ou Supabase+RLS,
cofre de credenciais, fila de entrega, agendador, cobrança). Nada disso foi
publicado nem deve ir a produção sem homologação staging e autorização.
