# Contrapartida Ponte do contrato Ponte/Connect P1 — reconciliada (Missão 3)

Linha escolhida: **PR #3 `fix/mova-flow-bridge-contract`** (empilhada sobre
PR #2 homologação SSRF IPv6 → PR #1 finalização), acrescida do que só o
PR #4 `fix/mova-ponte-contrato-connect-p1` tinha. O PR #4 nasceu da
finalização (sem PR #2/#3) e, sozinho, regrediria: allowlist de workspace
vazia aberta, descadastrado atravessando mas **sem bloquear**, rate limit só
em memória, sem SSRF de destino/allowlist de hosts, sem retenção dry-run e
sem timeout/redirect manual no service binding. Por isso ele **não** é a
linha; o conteúdo único dele foi incorporado aqui:

- Allowlist da minimização preserva também `prova_ref`, `consentimento_em`,
  `contato_id`, `total_original`, `canal_aprovacao`, `prazo_entrega`,
  `teste_sem_cliente_real` (e-mail/telefone/documento continuam fora).
- Bases legais canônicas incluem `protecao_da_vida`, `tutela_da_saude`,
  `protecao_do_credito`; aliases `cumprimento(_de)_obrigacao_legal` e
  `procedimentos_preliminares_relacionados_a_contrato` normalizam.
- Fixture compartilhada e contrato completo vivem no repo do Connect
  (`docs/contrato/ponte-connect-fixture.json`, `docs/contrato-ponte-connect.md`).

Preservado do PR #3/#2: descadastrado/opt-out/bloqueado bloqueia (vence
consentimento), allowlist fail-closed, SSRF IPv4/IPv6 + allowlist de hosts +
3xx permanente, rate limit D1 com IP em hash, retenção dry-run em lotes,
reexecutar falha, entrypoint workerd, backup local sem segredo.

Prova: `worker/test/contrato-reconciliado.test.mjs`. Sem merge, sem redeploy
da Ponte publicada (0.15.1), sem tocar D1/secrets/bindings/cron. Redeploy
exige reconciliação byte a byte, Worker/D1 dev e autorização específica.

## Origem explícita (Missão 4, fixture v2)

O envelope validado é o único responsável pela origem: a Ponte injeta
`data.origem = envelope.source` (evento e ação), rejeita `data.origem`/
`data.source` divergente (400) e não interpreta prefixo de id — id sem
`gestao_` atravessa normalmente. Detalhe de captação vai em
`origem_consentimento`. Fixture compartilhada v2:
`docs/contrato/ponte-connect-fixture.json` (o Connect substitui a cópia dele
por esta versão e remove o fallback por prefixo só após o redeploy
homologado da Ponte). Detalhe: `docs/MISSAO4_FLOW_ORIGEM_MULTIWORKSPACE.md`.
