# MOVA Flow | Registro de decisões e pendências

## Decisões já estabelecidas

1. MOVA Flow é um produto independente dentro do ecossistema MOVA Business.
2. MOVA Gestão e MOVA Connect não devem ser alterados durante a preparação do Flow.
3. A produção Neon identificada como `br-patient-leaf-b6czv8rj` não deve receber migrations ou código experimental.
4. A identidade compartilhada do MOVA Business é uma meta arquitetural, não uma integração pronta.
5. A prioridade imediata é fundação técnica e documentação; refinamento visual foi adiado.
6. Stack inicial proposta: React + TypeScript + Vite; Neon/PostgreSQL; GitHub; hospedagem a escolher depois de avaliar custo.

## Pendências que exigem decisão ou autorização

| Item | Por que depende de confirmação |
|---|---|
| Confirmar exclusividade do projeto Neon `odd-leaf-06591031` para MOVA Flow | Evita misturar dados de outros produtos |
| Criar branch `mova-flow-dev` | Escrita no projeto externo e possível armazenamento adicional |
| Criar repositório GitHub e escolher organização/visibilidade | Publicação de código e definição de acesso |
| Aplicar migrations | Altera estrutura do banco, mesmo em desenvolvimento |
| Definir SSO MOVA Business | Exige contrato entre aplicações e decisão de identidade |
| Escolher backend/worker | Impacta custo, operação e segurança |
| Publicar em hospedagem | Pode expor serviço e gerar cobrança |

## Recomendação técnica provisória

Começar com execução manual e um worker único de baixa concorrência, sem scheduler, sem execução paralela e sem conectores externos habilitados. Só adicionar gatilhos agendados e webhooks depois de validar a fila, a idempotência, a segurança e o custo operacional.

## Perguntas a resolver na etapa de integração

- O projeto Neon atual contém somente recursos destinados ao MOVA Flow?
- Qual conta/organização GitHub deve ser proprietária do repositório?
- O primeiro piloto será interno à MOVESCOLAR ou multiempresa desde o primeiro dia?
- O primeiro fluxo real deve automatizar qual processo de negócio?
