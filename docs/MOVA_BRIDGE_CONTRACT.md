# MOVA Flow | Contrato da Ponte Gestão ↔ Flow ↔ Connect

> **Estado em 15/12/2026 (0.14.0): backend da ponte NO AR** em
> `https://mova-flow-bridge.jotav031501.workers.dev` (Cloudflare Worker + D1):
> `POST /webhooks/gestao|connect|generic`, `GET /health`, `GET /events`,
> `GET /outbox`, retry e entrega em `{destino}/bridge/actions`. Modo de teste
> exige chave de acesso (`Authorization: Bearer`) + `x-mova-test: 1` ou
> `simulated: true`; webhook real exige assinatura HMAC com o segredo da origem.
> **Gestão e Connect ainda não emitem/recebem** — ver kits de ligação.

## 1. Papel de cada produto

| Produto | Responsabilidade | O que a ponte **não** duplica |
|---|---|---|
| MOVA Gestão | Registro operacional/financeiro da marcenaria (orçamentos, financeiro, projetos, estoque, agenda, RH), em produção para MOVESCOLAR e JCS Móveis | Orçamento aprovado já gera parcelas, agenda, projeto e lista de materiais dentro do Gestão |
| MOVA Connect | Contatos, relacionamento e comunicação automatizada por e-mail (aniversários, campanhas, histórico de envios), automação ainda não validada em produção | A automação de e-mail e o descadastramento são do Connect |
| MOVA Flow | Orquestração genérica: recebe evento, aplica regra (condição), executa ação em outro sistema e guarda histórico | Não é ERP, não é CRM, não é disparador de mensagens |

O núcleo do Flow continua **genérico para qualquer negócio**: Gestão e Connect são as
primeiras fontes/destinos da ponte; CRM, formulário, pagamento, agenda ou webhook
próprio entram pelo mesmo desenho como fonte/destino `generic`.

Frase-guia: **Gestão registra. Flow decide. Connect comunica.** E no sentido inverso:
**Connect escuta. Flow decide. Gestão age.**

## 2. Eventos (origem → Flow)

Formato proposto do envelope de evento (JSON). `id` é a chave de idempotência (ver §5).

```json
{
  "id": "evt_01J...ULID",
  "type": "orcamento.aprovado",
  "source": "gestao",
  "workspaceId": "empresa_123",
  "occurredAt": "2026-12-15T12:00:00-03:00",
  "actor": { "type": "cliente", "id": "contato_456" },
  "data": { "cliente": "Maria Silva", "orcamento": "ORC-1042", "valor": 8500 },
  "simulated": false
}
```

Na simulação local, `data` é o que a UI lê como `chave = valor` e `simulated` é sempre
verdadeiro no registro. Payloads abaixo são **exemplos sem dados reais**.

### 2.1 Gestão → Flow

| Tipo | Quando | `data` de exemplo |
|---|---|---|
| `orcamento.aprovado` | Cliente aprovou orçamento (link/assinatura) | `cliente`, `orcamento`, `valor`, `canal_aprovacao` |
| `orcamento.sem_resposta` | Orçamento enviado sem retorno há N dias | `cliente`, `orcamento`, `dias_sem_resposta`, `valor` |
| `agendamento.criado` | Visita/medição/entrega/instalação agendada | `cliente`, `tipo`, `data`, `turno`, `bairro` |
| `pagamento.confirmado` | Parcela/pagamento baixado no financeiro | `cliente`, `valor`, `forma_pagamento`, `parcela` |
| `estoque.minimo` | Material no estoque mínimo ou preço subiu | `material`, `estoque_atual`, `estoque_minimo`, `preco_subiu` |
| `prazo.vencendo` | Conta/tarefa/projeto/entrega perto do vencimento | `titulo`, `dias_restantes`, `responsavel` |

### 2.2 Connect → Flow

| Tipo | Quando | `data` de exemplo |
|---|---|---|
| `contato.novo_lead` | Contato/lead novo entrou no Connect | `nome`, `origem`, `interesse`, `consentimento` |
| `contato.respondeu` | Cliente respondeu a uma comunicação | `nome`, `canal`, `assunto`, `urgente` |
| `aniversario.hoje` | Aniversário/data comemorativa do dia | `nome`, `tipo_data`, `consentimento` |
| `campanha.resposta` | Contato interagiu com campanha | `nome`, `campanha`, `interesse`, `consentimento` |
| `email.falhou` | Envio falhou (endereço inválido, caixa cheia, limite) | `nome`, `motivo`, `tentativas` |

### 2.3 Genérico → Flow

| Tipo | Quando | `data` de exemplo |
|---|---|---|
| `webhook.recebido` | Qualquer sistema externo avisou um evento | `origem`, `evento`, campos livres do negócio |

## 3. Ações (Flow → destino)

Formato proposto do pedido de ação. O destino responde com o id do registro criado ou
com erro estruturado; o Flow guarda pedido e resposta no histórico da execução.

```json
{
  "id": "act_01J...ULID",
  "type": "connect.enviar_mensagem",
  "workspaceId": "empresa_123",
  "causedByEventId": "evt_01J...ULID",
  "ruleId": "regra_789",
  "data": { "canal": "email", "modelo": "orcamento_aprovado", "prioridade": "alta" },
  "simulated": false
}
```

### 3.1 Destino Connect

| Ação | Efeito esperado no Connect |
|---|---|
| `connect.enviar_mensagem` | Preparar/enviar mensagem por modelo aprovado, respeitando consentimento e descadastramento |
| `connect.agendar_followup` | Criar lembrete de retorno para o contato |
| `connect.registrar_comunicacao` | Gravar no histórico do contato o que aconteceu do outro lado |

### 3.2 Destino Gestão

| Ação | Efeito esperado no Gestão |
|---|---|
| `gestao.criar_tarefa` | Criar tarefa interna com responsável e prioridade |
| `gestao.criar_orcamento_rascunho` | Abrir orçamento em rascunho a partir de lead |
| `gestao.registrar_evento_agenda` | Criar evento na agenda (visita, medição, entrega, retorno) |
| `gestao.atualizar_status` | Atualizar status de registro (ex.: contato a revisar após `email.falhou`) |

### 3.3 Destino genérico

| Ação | Efeito esperado |
|---|---|
| `generic.registrar_evento` | Só registrar o resultado da regra, sem destino externo |

## 4. Regra de roteamento

```text
evento de origem  →  condição simples sobre data  →  ação de destino
orcamento.sem_resposta   dias_sem_resposta >= 3      connect.agendar_followup
contato.novo_lead        consentimento == true       gestao.criar_orcamento_rascunho
```

- Sem condição, a regra sempre roteia o evento.
- Regra pausada não roteia. Evento sem regra aplicável é **ignorado com motivo**,
  nunca executado “no chute”.
- A primeira regra ativa cuja condição passa é a que executa (ordem da lista). Se um
  dia forem necessárias várias ações por evento, isso vira fluxo com várias etapas —
  o motor de fluxos já suporta — e não várias regras disputando o mesmo evento.
- Status do evento na ponte: `recebido → roteado → executado | ignorado | erro`,
  com trilha e motivo guardados.

## 5. Autenticação, idempotência e retries (proposto)

Nada disto existe ainda; é o desenho a aprovar antes de ligar qualquer coisa real.

- **Identidade:** MOVA ID compartilhado proposto, com permissões por produto e
  isolamento de dados por empresa/workspace. Um produto nunca lê o banco do outro;
  só conversa por API/webhook com escopo mínimo.
- **Autenticação entre produtos:** credencial própria por integração/workspace
  (ex.: token de serviço + assinatura HMAC do corpo do webhook), guardada como secret
  no provedor — nunca no frontend, nunca no repositório, nunca pelo chat.
- **Idempotência:** `id` do evento é único por origem. Reentrega do mesmo `id` não
  executa a regra de novo; o Flow responde com o resultado já registrado. Ação também
  carrega `id` próprio e `causedByEventId` para o destino deduplicar.
- **Retries:** origem reenvia com backoff em falha de rede/5xx; destino responde
  rápido (202) e processa de forma assíncrona quando o envio for demorado. Erro de
  validação (4xx) não é retentado sem corrigir o payload.
- **Ordenação:** não presumir ordem de chegada; regras que dependem de estado devem
  consultar o estado atual no produto dono do dado antes de agir.

## 6. Histórico e auditoria

Cada evento da ponte guarda, no mínimo: envelope recebido, regra aplicada (ou motivo
de ignorar), pedido de ação, resposta do destino, status final, horários e se foi
simulado ou real. Logs **sem** tokens, senhas ou conteúdo sensível desnecessário.
Na versão local, esse histórico fica no `localStorage` (caixa de eventos da ponte,
máximo de 200); na versão real, fica no servidor, por workspace, com retenção definida.

## 7. LGPD, consentimento e descadastramento

- Comunicação ao cliente só com base legal/consentimento aplicável, finalidade clara e
  mecanismo de descadastramento funcionando **antes** de qualquer envio real pelo Connect.
- A ponte transporta o mínimo de dados pessoais necessário para a regra; nome e
  identificador do contato bastam na maioria dos casos — não copiar a base de contatos
  do Connect para o Flow nem os dados financeiros do Gestão para o Connect.
- `email.falhou` e descadastro devem parar novas tentativas para aquele endereço/canal.
- **Contrato canônico (P1 15/12/2026):** `descadastrado=true` (ou sinônimos
  `opt_out`/`unsubscribed`/`bloqueado`) atravessa a minimização e bloqueia na
  Ponte; `base_legal` só atravessa na forma canônica que o Connect reconhece
  (`execucao_contrato`, não `execucao_de_contrato`). Ver
  `docs/P1_FLOW_PONTE_2026-12-15.md`.
- Permissões por produto e por perfil (no Gestão: Administrador, Supervisor,
  Funcionário; RH/folha restrito) continuam valendo: a ponte age com o escopo da
  integração, não com acesso total disfarçado.

## 8. O que cada produto precisaria expor (checklist para virar real)

### MOVA Gestão
- [ ] Webhooks ou API de eventos: `orcamento.aprovado`, `orcamento.sem_resposta`,
      `agendamento.criado`, `pagamento.confirmado`, `estoque.minimo`, `prazo.vencendo`.
- [ ] API de ações: criar tarefa, criar orçamento rascunho, registrar evento de agenda,
      atualizar status — com validação e permissões por empresa/perfil.
- [ ] Ambiente de desenvolvimento separado da produção (MOVESCOLAR/JCS) para testar a
      ponte sem tocar em dado real; backup/restauração verificados antes.

### MOVA Connect
- [ ] Validar automação/envio em produção (agendamento, limites, falhas, reprocessamento).
- [ ] Webhooks ou API de eventos: `contato.novo_lead`, `contato.respondeu`,
      `aniversario.hoje`, `campanha.resposta`, `email.falhou`.
- [ ] API de ações: enviar mensagem por modelo, agendar follow-up, registrar comunicação.
- [ ] Consentimento, descadastramento e registros de envio/falha auditáveis (LGPD).

### MOVA Flow
- [ ] Backend com caixa de eventos persistente, fila/retry e histórico por workspace.
- [ ] MOVA ID/login, permissões por produto e isolamento de dados.
- [ ] Banco decidido (Neon/Supabase), custo aprovado, SQL só com RLS/autorização revisadas.
- [ ] Hospedagem/domínio escolhidos; publicar só após testar, sem custo pago sem aprovação.

## 9. O que já está pronto (0.14.0 — backend da ponte no ar)

- Catálogo tipado de eventos e ações (`src/features/bridge/bridgeModel.ts`), com os
  mesmos nomes deste contrato.
- Regras de roteamento editáveis com exemplos Gestão→Connect, Connect→Gestão e genérico.
- Caixa de eventos com simulação, status/trilha, motivo de ignorar e resultado da ação
  executada pelo motor de fluxos existente — tudo local, `simulated: true`.
- Testes do modelo da ponte (roteamento, condição, sem regra, pausada, ação simulada, erro).
- Camada de transporte pronta e testada (`src/features/bridge/bridgeTransport.ts`):
  envelope v1 validado (malformado rejeitado com motivo), idempotência por `id`
  (duplicado ignorado), assinatura HMAC-SHA256 com janela anti-replay, fila de ações
  de saída com retry/backoff/limite e adaptadores por destino (simulado padrão;
  HTTP atrás de interface, sem URL nada sai da máquina), saúde da conexão e checklist
  de ativação na tela. Passo a passo em `docs/MOVA_BRIDGE_GO_LIVE.md`.

Trocar a simulação pela integração real deve significar trocar **transporte e
credenciais**, não reescrever regras, eventos ou ações.
