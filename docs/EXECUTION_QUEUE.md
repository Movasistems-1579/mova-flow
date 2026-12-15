# Fila de execuções (v0.7.0)

## Escopo

A primeira fila é um componente em memória para orquestração local. Ela não é um worker distribuído e não persiste dados entre reinicializações.

## Comportamentos

- Aceita trabalhos com `workflowId` e objeto `input`.
- Mantém estados `queued`, `running`, `retrying`, `succeeded` e `failed`.
- Evita duplicação enquanto a chave de idempotência estiver registrada na instância.
- Executa um trabalho por vez por instância.
- Retenta falhas até o limite configurado (padrão 3, máximo 10).
- Guarda número de tentativas, datas, resultado e última mensagem de erro.
- Não usa timers nem chamadas externas; `runNext` é acionado explicitamente pelo chamador.

## Limitações conhecidas

- Estado perdido ao reiniciar o processo.
- Sem backoff ou agendamento temporal entre tentativas.
- O bloqueio de concorrência vale apenas para uma instância JavaScript.
- A cópia de `input` é rasa; objetos aninhados devem ser tratados como imutáveis pelo chamador.
- Ainda não há cancelamento, prioridade, dead-letter queue ou métricas.

## Próxima integração

Criar um adaptador persistente no backend usando tabela de execuções, transações/locks e chave única de idempotência por workspace. Não conectar esta fila em memória diretamente à produção.
