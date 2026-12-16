# Missão 9 — Reconciliação da Ponte MOVA Flow

Data da auditoria: 16/12/2026  
Branch: `audit/missao-9-worker-reconciliation`  
Base: `8e2b98abbfbf254c4475da954a8ca8d1f0127c03` (`main` no momento da criação)

## Limites desta etapa

Esta branch foi criada isoladamente a partir de `main`. Nenhuma alteração foi feita em `main`, Cloudflare, Worker publicado, D1, secrets, bindings, cron, destinos, MOVA Gestão ou MOVA Connect. Nenhum deploy, migration, backfill, envio, retry de outbox ou exclusão foi executado.

## Evidências observadas

1. O endpoint público `GET /health` do Worker `mova-flow-bridge` respondeu HTTP 200 e informou versão publicada `0.15.1`.
2. A mesma resposta informou `claimed: true`, destinos de produção Gestão/Connect configurados e destinos dev Gestão/Connect configurados. Destino genérico aparece como não configurado. Os valores secretos não foram lidos.
3. Os contadores apresentados pelo health eram: 10 eventos, 6 eventos de teste, 7 regras, 8 itens na outbox, 0 aguardando destino e 8 entregues/confirmados segundo a consulta resumida do endpoint. Esses números são apenas o retrato do health, não uma auditoria item a item.
4. O código versionado em `worker/src/index.js` declara `VERSION = '0.14.0'`, divergindo da versão 0.15.1 observada em produção.
5. O código versionado lido usa `destination_url_<destino>` e `destination_secret_<destino>` na tabela D1 `settings` por meio de `destinationConfig()`. O código também usa `webhook_secret_<origem>` nessa tabela. Isso não comprova que o artefato publicado tenha o mesmo comportamento.
6. O arquivo `worker/wrangler.toml` documenta Worker 0.15.1, mas mantém `database_id = "SUBSTITUIR_PELO_ID_DO_D1"`. Não é uma configuração pronta para deploy e não deve ser aplicada literalmente.
7. O mesmo TOML documenta service bindings para Connect produção e destinos dev, cron de um minuto, URLs dev/prod e observa que `PROD_DESTINATION_URL_GESTAO` existe em produção como secret. A documentação alerta para não sobrescrever esse valor durante redeploy.
8. `worker/README.md` descreve comportamento 0.15.1 e lista nomes esperados de secrets; também informa que `PROD_WEBHOOK_SECRET_CONNECT` não constava na lista de bindings observada em 15/12/2026.
9. `docs/MOVA_BRIDGE_GO_LIVE.md` ainda descreve o estado 0.14.0 e uma arquitetura anterior/parcial, incluindo checklist de backend como pendente. O documento não está reconciliado com a documentação 0.15.1 do Worker.
10. O pacote raiz está na versão 0.18.1. Portanto, há três referências de versão distintas: app 0.18.1, código Worker versionado 0.14.0 e Worker publicado/README/TOML 0.15.1.

## Conclusão técnica provisória

Não há base segura para redeploy. O risco principal é publicar o código versionado 0.14.0 ou aplicar o TOML incompleto sobre a produção 0.15.1, potencialmente alterando configuração de D1/destinos ou perdendo bindings/secrets. A reconciliação deve ser feita byte a byte contra o artefato publicado e contra a configuração real, sem imprimir valores secretos.

O campo `status: "no_ar"` retornado pelo health é uma constante literal no código versionado consultado. Isso explica o texto, mas não prova sozinho a saúde funcional de cada integração.

## Pendências de evidência

- Obter o hash/versão e o conteúdo exato do script publicado, sem executar nem alterar o Worker.
- Consultar metadata/settings do Worker para confirmar apenas nomes e tipos de bindings, sem ler valores secretos.
- Confirmar cron/schedules e associação do binding D1.
- Consultar metadados e esquema D1 por operação estritamente read-only; não executar SQL mutável.
- Comparar o artefato publicado com `worker/src/index.js` e identificar as mudanças introduzidas entre 0.14.0 e 0.15.1.
- Verificar os testes existentes para garantir que modo de teste nunca roteie para produção e que ações reais não caiam em dev.
- Preparar instruções de rollback com hash do script anterior e inventário de configuração, sem executar rollback.

## Próximos passos nesta branch

1. Completar coleta de evidências read-only.
2. Escrever uma matriz de divergências entre produção, código e documentação.
3. Propor a correção mínima e testes isolados.
4. Não criar PR, merge, deploy, migration ou alteração de produção sem autorização específica posterior.


## Achados adicionais da leitura do código versionado

11. **Desvio importante no fluxo de teste:** em `worker/src/index.js`, `attemptDelivery()` encerra imediatamente quando `action.test` é verdadeiro e grava `aguardando_destino`, com a mensagem de que não houve entrega. Nesse código 0.14.0, eventos de teste não são encaminhados para `DEV_DESTINATION_URL_*`. Isso contradiz a descrição 0.15.1 no README/TOML, que diz que testes podem ser entregues aos destinos DEV. Como o código versionado é antigo em relação ao Worker publicado, não concluir que produção tem o mesmo comportamento; é uma divergência que precisa ser confirmada no script publicado.
12. **Service bindings não reconciliados no código:** o trecho versionado de `attemptDelivery()` só usa `CONNECT_SERVICE`, e apenas quando o host é exatamente `mova-connect.jotav031501.workers.dev`. Não há uso visível de `CONNECT_DEV_SERVICE` nem `GESTAO_DEV_SERVICE` nesse trecho. Mais uma vez, isso caracteriza o código do repositório 0.14.0, não prova o comportamento do Worker 0.15.1.
13. **Configuração de destino não corresponde ao TOML documentado:** `destinationConfig()` no código 0.14.0 lê URLs e segredos cifrados das chaves `destination_url_<destino>` e `destination_secret_<destino>` no D1. O TOML/README 0.15.1 descreve variáveis e secrets de ambiente `PROD_DESTINATION_URL_*` e `DEV_DESTINATION_URL_*`. Não é seguro inferir precedência nem equivalência entre os dois mecanismos sem o código publicado.
14. **`status: "no_ar"` não é evidência de falha de conectividade:** a string é um literal retornado pelo código versionado no objeto de health. A resposta HTTP 200 e `ok: true` indicam que o endpoint respondeu, mas não provam o sucesso de cada integração.

## Risco e decisão

A divergência não é apenas cosmética de número de versão. O código versionado descreve comportamento de entrega, destino e service binding que difere do contrato documentado para 0.15.1. **Bloqueio mantido: não fazer deploy/redeploy a partir da branch ou do TOML atual.** A correção segura agora é coletar o script publicado e suas configurações read-only, depois portar a implementação correta para uma branch de correção e executar testes locais. Sem acesso de leitura autenticado à API Cloudflare, não há como afirmar que o código publicado foi corrigido nem produzir um rollback confiável.

## Bloqueio operacional restante

O token Cloudflare de leitura ainda não foi disponibilizado por canal seguro. Não foi solicitado nem aceito token em texto no chat. O arquivo temporário citado na tentativa de limpeza não existia no host; portanto, não há evidência de que tenha havido token armazenado ali. A revogação do token, se já criado no painel Cloudflare, precisa ser confirmada pelo proprietário no painel.
