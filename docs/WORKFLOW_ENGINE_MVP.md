# MOVA Flow | Especificação do motor de automações (MVP)

**Status:** especificação para revisão. Não implementada nem aplicada ao banco.

## 1. Objetivo do MVP

Permitir que um workspace crie um fluxo simples, publique uma versão imutável e acompanhe suas execuções. O MVP prioriza previsibilidade, rastreabilidade e segurança em vez de um construtor visual avançado.

## 2. Modelo mental

- **Workflow:** automação identificável dentro de um workspace.
- **Versão:** definição imutável do fluxo publicada para execução.
- **Trigger:** evento que inicia o fluxo (manual no MVP; webhook agendado fica para fase posterior).
- **Node:** unidade de trabalho.
- **Edge:** ligação entre nós, definindo a sequência.
- **Execution:** uma tentativa de executar uma versão do fluxo.
- **Node run:** resultado individual de um nó dentro de uma execução.

## 3. Escopo funcional inicial

### Incluído
- Criar, editar, duplicar, pausar e arquivar fluxos.
- Validar a definição antes de publicar.
- Publicar versões numeradas e imutáveis.
- Executar manualmente uma versão publicada.
- Consultar histórico, duração, status e erro resumido.
- Repetir uma execução falha manualmente, criando uma nova execução relacionada.
- Limites de segurança: timeout, tamanho máximo de payload, limite de nós e limite de tentativas.

### Fora do MVP
- Editor visual drag-and-drop avançado.
- Execução de código arbitrário fornecido pelo usuário.
- Agentes autônomos com acesso amplo.
- Marketplace e cobrança por tarefas.
- Orquestração distribuída complexa, paralelismo irrestrito e loops sem limite.
- Conectores que exijam credenciais reais antes de existir cofre de segredos.

## 4. Nós iniciais

| Tipo | Função | Entrada | Saída |
|---|---|---|---|
| `manual_trigger` | Inicia execução pelo usuário | payload JSON opcional | contexto inicial |
| `set_values` | Define ou transforma campos simples | objeto + mapeamentos permitidos | objeto atualizado |
| `condition` | Avalia comparação simples | valor, operador, referência | ramo `true` ou `false` |
| `http_request` | Chama endpoint autorizado | método, URL permitida, headers secretos referenciados, body | status, headers permitidos, body limitado |
| `send_email` | Envia e-mail por provedor configurado | destinatário, assunto, conteúdo | id do provedor e status |
| `finish` | Encerra o fluxo | resultado final | status concluído |

`http_request` e `send_email` só podem ser habilitados depois de implementar cofre de segredos, allowlist/controles SSRF, rate limit e backend executor. Antes disso, ficam apenas especificados.

## 5. Definição de fluxo (contrato lógico)

```json
{
  "schemaVersion": 1,
  "name": "Exemplo de fluxo",
  "trigger": { "type": "manual_trigger", "config": {} },
  "nodes": [
    { "id": "start", "type": "manual_trigger", "config": {} },
    { "id": "finish", "type": "finish", "config": {} }
  ],
  "edges": [{ "from": "start", "to": "finish" }]
}
```

Regras de validação:
- `schemaVersion` obrigatório e suportado.
- IDs de nós únicos; todas as arestas apontam para nós existentes.
- Exatamente um trigger por fluxo no MVP.
- Deve existir caminho do trigger até `finish`.
- Sem ciclos no MVP.
- Tipos e configurações validados por schemas versionados no backend.
- Limites iniciais propostos: 30 nós por fluxo, payload de entrada até 256 KB, execução até 60 segundos e até 2 tentativas automáticas apenas para falhas transitórias explicitamente classificadas. Valores sujeitos a teste e ajuste.

## 6. Ciclo de vida da execução

1. Receber solicitação e autenticar o ator.
2. Confirmar membership e permissão no workspace.
3. Carregar a versão publicada, nunca o rascunho mutável.
4. Validar novamente schema, limites e permissões.
5. Criar execution com status `queued` e snapshot da versão.
6. Worker reivindica a execução de forma atômica e muda para `running`.
7. Executar nós em ordem topológica, persistindo `node_runs` e eventos de log sem segredos.
8. Finalizar como `succeeded`, `failed` ou `cancelled`, gravando timestamps e resumo seguro.

A execução não acontece no navegador. O navegador apenas solicita, acompanha e exibe resultados.

## 7. Idempotência, retry e cancelamento

- Solicitações de execução aceitam `idempotency_key` por workspace para evitar duplicação por clique/reenvio.
- Retry manual cria nova execution com `retry_of_execution_id`; não sobrescreve histórico.
- Retry automático somente para erros transitórios conhecidos, com backoff e limite curto.
- Cancelamento é cooperativo: impede iniciar novos nós e sinaliza ao worker. Não promete interromper uma chamada externa já aceita pelo provedor.
- Ações externas devem usar chave idempotente quando o provedor suportar.

## 8. Estados

- Workflow: `draft`, `published`, `paused`, `archived`.
- Execution: `queued`, `running`, `succeeded`, `failed`, `cancelled`.
- Node run: `pending`, `running`, `succeeded`, `failed`, `skipped`, `cancelled`.

A nomenclatura final deve ser alinhada com o SQL antes de qualquer migration. O SQL inicial atual usa `active` no workflow e ainda não tem tabelas de versões ou node runs; este documento propõe a evolução, não altera o banco.

## 9. Observabilidade

Cada execução deve registrar: workflow e versão, workspace, ator/gatilho, timestamps, duração, status, nó atual e erro sanitizado. Não registrar tokens, senhas, cookies, cabeçalhos de autorização ou conteúdo sensível desnecessário. Definir retenção e política de remoção antes de produção.

## 10. Critérios de aceite

- Um membro autorizado cria um fluxo simples e salva rascunho.
- Publicar cria versão imutável; editar depois não altera execução anterior.
- Usuário sem acesso ao workspace não consegue consultar nem executar seus fluxos.
- Uma execução manual percorre trigger → finish e registra histórico.
- Definição inválida não pode ser publicada.
- Falha de nó produz status e mensagem segura, sem vazar segredos.
- Reenvio com mesma chave idempotente não cria execução duplicada.
- Cancelamento e retry preservam histórico.
