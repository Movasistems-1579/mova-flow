# Flow: dados no servidor (desenho, NADA aplicado)

Objetivo: o cliente abre o Flow em qualquer aparelho e vê os mesmos projetos. Hoje tudo fica no `localStorage`.

## Onde guardar
Supabase do MOVA ID (o mesmo do Gestão), para reaproveitar o login e a empresa (`empresa_id`) já existentes. Fotos em Storage, não na tabela.

## Tabelas (prefixo `flow_`)
| Tabela | Colunas principais | Substitui |
|---|---|---|
| `flow_projetos` | id, empresa_id, criado_por, nome, estado jsonb, atualizado_em | `mova-flow-photo-studio-dev-v1`, fichas da Oficina |
| `flow_fluxos` | id, empresa_id, nome, passos jsonb, ativo | `mova-flow:v1:workflows` |
| `flow_execucoes` | id, empresa_id, fluxo_id, estado, criado_em | `mova-flow:v1:executions` |
| `flow_marca` | empresa_id (PK), nome, cor, logo_path, whatsapp | marca por workspace |
| `flow_regras_ponte` | id, empresa_id, regra jsonb | `bridge-rules` |

Bucket privado `flow-fotos`, caminho `empresa_id/projeto_id/arquivo`.

## Separação por empresa
- Toda linha tem `empresa_id`. RLS ligada em todas as tabelas.
- Política: `empresa_id in (select empresa_id from membros_empresa where user_id = auth.uid())`; escrita só para papéis dono/admin/editor; leitor só lê.
- Storage: política com o primeiro trecho do caminho = `empresa_id` de uma empresa do usuário.
- Bloqueio por produto continua em `mova_id_pode('flow')`.

## Migração dos dados locais
Botão "Enviar meus dados para a nuvem" (uma vez): lê as chaves do usuário (já separadas por `u:<id>:`) e grava nas tabelas. Local vira cache; em conflito vale o `atualizado_em` mais novo.

## Antes de aplicar
Conferir o esquema real de produção (nomes de `membros_empresa`), rodar primeiro no projeto de teste, e só então a migration em produção com OK do João.
