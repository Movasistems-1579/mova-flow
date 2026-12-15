# Notas de implementação do motor MVP

## Escopo implementado

O executor está em `src/features/workflows/executeWorkflow.ts` e opera em memória, sem efeitos externos.

### Tipos de nó
- `manual_trigger`: inicia a execução com o contexto de entrada.
- `set_values`: mescla valores simples ao contexto, bloqueando chaves perigosas.
- `condition`: avalia um campo por caminho pontuado e escolhe a aresta `true` ou `false`.
- `finish`: encerra com sucesso.

### Operadores de condição
`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `contains` e `exists`.

### Proteções
- A definição passa por `validateWorkflow` antes de qualquer etapa.
- Limite padrão de 50 etapas, configurável até 100.
- Detecção defensiva de repetição de nó durante a execução.
- Sem `eval`, execução de JavaScript fornecido pelo usuário, rede, banco ou chamadas a integrações.
- Chaves `__proto__`, `prototype` e `constructor` são ignoradas ao copiar valores para o contexto.

## Limites conhecidos
- Execução síncrona em memória, sem fila durável ou worker.
- Sem retentativas, agendamento, concorrência, cancelamento ou timeout por integração.
- Sem persistência de logs ou resultados no banco.
- A validação atual exige que todos os nós estejam alcançáveis e que haja ao menos uma finalização alcançável; os dois ramos de uma condição precisam ser conectados a caminhos válidos.
- O executor não é ainda um motor de produção. Antes disso, precisa de fila, persistência, isolamento por workspace, idempotência, limites de recursos, observabilidade e revisão de segurança.
