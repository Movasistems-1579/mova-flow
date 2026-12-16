# P1 MOVA Flow/Ponte — Missão 2.5 (15/12/2026, dev, sem publicar)

Branch empilhada sobre PR #2 (homologação) → PR #1 (finalização).
Site candidato 0.18.3-dev; Ponte candidata 0.16.1-dev. Produção intacta:
site 0.18.1 e Ponte publicada 0.15.1 **sem redeploy**. Sem merge, migration
de produção, dado real, envio ou custo.

## Correções

1. **Descadastrado não some mais.** `descadastrado`/`opt_out`/`unsubscribed`/
   `bloqueado` atravessam a minimização (normalizados para
   `descadastrado=true`) e bloqueiam na Ponte antes de nascer ação — antes o
   campo era descartado e o Connect recebia `aguardando_envio` aprovável.
2. **Base legal canônica única Ponte↔Connect.** Entrada aceita sinônimos
   ("execução de contrato", `execucao_de_contrato`), mas só grava/atravessa a
   forma que o Connect reconhece: `consentimento`, `execucao_contrato`,
   `procedimentos_preliminares_contrato`, `obrigacao_legal`,
   `exercicio_direitos`, `legitimo_interesse`. Bases fora desse vocabulário
   (ex.: `protecao_do_credito`) não passam mais na Ponte para comunicação.
3. **Allowlist de workspace fail-closed.** Vazia = 403 para todos. Legado
   single-tenant só com opt-in explícito `BRIDGE_ALLOW_ANY_WORKSPACE=1`
   (nunca multi-empresa). Antes de redeploy: definir
   `BRIDGE_ALLOWED_WORKSPACES` com os workspaces reais.
4. **SSRF/DNS rebinding em camadas.** URL pública validada na config e de
   novo na entrega (IPv4 privado/CGNAT/metadata, IPv6 loopback/ULA/link-local/
   mapeado, `.local/.internal/.home/.lan`, credencial/query); redirect manual
   e 3xx = falha permanente; `BRIDGE_ALLOWED_DESTINATION_HOSTS` (suporta
   `*.dominio`) quando configurada e **obrigatória em dev**
   (`BRIDGE_ENVIRONMENT=dev`) para destino sem service binding. Limite
   honesto: Worker não resolve DNS antes do fetch — rebinding de host
   permitido continua mitigado por allowlist + service binding + sem
   redirect, não eliminado por resolução.
5. **Rate limit no D1.** Contador atômico compartilhado entre isolates
   (tabela `rate_limits`, IP só como hash), fallback em memória se o D1
   falhar. Não substitui rate limiting de borda para abuso volumétrico.
6. **Retenção com dry-run.** `POST /admin/retention/run?dry_run=1` conta sem
   apagar; expurgo em lotes de 1000, só terminal/teste vencido (90/7 dias),
   fila viva preservada; limpa janelas velhas de rate limit.
7. **Reexecutar falha.** Execução local que falhou tem botão "Executar de
   novo com a mesma entrada" (nova execução, histórico preservado); outbox
   da Ponte já tinha retry e ganhou regressão.
8. **Entrypoint do Worker.** Homologação local com workerd achou: exports
   nomeados em `src/index.js` quebram o runtime ("Incorrect type for map
   entry 'VERSION'"). Deploy passa a usar `src/entry.js` (só default);
   `index.js` mantém exports para testes.
9. **CI local reproduzível.** `npm run ci:local` (lint, typecheck, 51
   vitest, 20 engine/UI, 27 worker, build). Workflow corrigido para Node 22
   (`node:sqlite` exige ≥22.5; Node 20 quebraria). Push de workflow pode
   seguir recusado com 403 — nesse caso subir manualmente; CI do GitHub
   **não** é afirmada verde sem check visível. `npm audit` local já recusou
   com 403 do registry: roda com `npm run ci:local -- --audit` onde houver
   acesso, e no workflow.
10. **Persistência segura (correção) + auth (plano).** Backup local
    exportável/importável em Mais → Backup local (fluxos, execuções, regras;
    checksum; tetos; **sem chave/segredo** — chaves com cara de segredo são
    removidas). Login continua **inexistente**: não fingimos auth com PIN
    local. Plano: MOVA ID (provedor único, sessão httpOnly, papéis por
    produto, `workspace_id` em toda tabela do Flow, RLS/autorização no
    servidor, migração do localStorage com consentimento) — decisão de
    produto/custo do João antes de vender como SaaS.

## Homologação Worker/D1 dev (local, sem conta/custo)

`wrangler dev --local` (workerd + D1 local) com a candidata: health
0.16.1-dev, claim, descadastrado bloqueado, base canônica atravessando,
workspace fora da allowlist 403, retenção dry-run. Nenhum Worker/D1 foi
criado na conta Cloudflare e nada foi publicado.

## Reconciliação da Ponte publicada 0.15.1 (plano/evidência, sem redeploy)

Evidência existente (finalização/homologação 15/12): publicada saudável,
diverge do código local, `PROD_DESTINATION_URL_GESTAO` é secret, destinos
Gestão/Connect configurados. Antes de qualquer redeploy, com autorização
expressa e janela combinada:

1. Exportar (somente leitura) código/config/bindings/cron da versão
   publicada e diff byte a byte contra a candidata; registrar hashes.
2. Preservar D1 (sem apagar/recriar), secrets (inclusive destino Gestão),
   service bindings e cron; definir `BRIDGE_ALLOWED_WORKSPACES`,
   `BRIDGE_ENVIRONMENT`, retenção e allowlist de hosts de destino.
3. Backup/export do D1 e plano de volta (versão anterior) ensaiado.
4. Homologar a candidata em Worker/D1 dev na conta (se autorizado) com
   eventos marcados; só então redeploy em janela, health/contadores antes
   e depois, evento marcado ponta a ponta até `aguardando_envio`.
5. Trava de envio do Connect continua desligada; nada é enviado.

## Classificação

- **Corrigido em dev:** contrato descadastrado/base legal, allowlist
  fail-closed, SSRF/allowlist de destino, rate limit D1, retenção dry-run,
  reexecutar falha, entrypoint workerd, CI local/Node 22, backup local.
- **Pendente de decisão/autorização:** reconciliação+redeploy da Ponte,
  allowlist/retention de produção, CI do GitHub (permissão de workflows),
  login/MOVA ID e persistência em servidor, Worker/D1 dev na conta.
- **Não pronto:** merge/publicação/venda SaaS sem os itens acima.
