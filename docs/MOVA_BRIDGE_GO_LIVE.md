# MOVA Flow | Ponte Gestão ↔ Connect — passo a passo para ligar de verdade

> **Estado em 15/12/2026 (0.14.0): backend da ponte NO AR** no Cloudflare
> (Worker `mova-flow-bridge` + D1 + cron de 1 min, plano gratuito), testado ponta
> a ponta com dados marcados e limpos depois. Falta plugar Gestão e Connect:
> emitir eventos assinados e expor `POST /bridge/actions` (kits em
> `MOVA_BRIDGE_KIT_GESTAO.md` / `MOVA_BRIDGE_KIT_CONNECT.md`), configurar URLs de
> destino e segredos na tela Ponte MOVA. Produção dos dois não foi tocada.

## 1. O que já está pronto no Flow

- Catálogo de eventos/ações e regras de roteamento (`bridgeModel.ts`), com exemplos
  Gestão→Connect, Connect→Gestão e genérico.
- Envelope de webhook v1 validado: versão, id (idempotência), tipo do catálogo, origem
  combinando com o tipo, `workspaceId`, `occurredAt` ISO e `data`. Malformado é
  **rejeitado com motivo**, visível na caixa de eventos.
- Idempotência: mesmo `id` recebido duas vezes vira **duplicado ignorado**, sem executar
  de novo.
- Assinatura HMAC-SHA256: headers `x-mova-timestamp` e `x-mova-signature: sha256=<hex>`,
  assinando `${timestamp}.${corpoBruto}`, comparação em tempo constante e janela de
  300s anti-replay. Interface assíncrona (Web Crypto) na borda; domínio continua síncrono.
- Fila de ações de saída persistida localmente: pendente → enviando → confirmada /
  aguardando retry (backoff 5s, 15s, 45s, 2min, teto 5min) / falhou no limite
  (padrão 5 tentativas), com retry manual.
- Adaptadores atrás de interface: `simulatedAdapter` (padrão, sem rede) e
  `httpAdapter` (POST `{baseUrl}/bridge/actions`), que **só** faria fetch se instanciado
  num backend com URL configurada. Sem URL, nada sai da máquina.
- Tela de preparação na aba Ponte MOVA: URLs base não secretas, ambiente dev/produção,
  workspace, saúde da conexão, teste em modo simulado, checklist e fila visível.
- Aprovação humana e espera como etapas de fluxo, com estado pausado persistido —
  úteis na ponte (ex.: aprovar antes de enviar follow-up; esperar 2 dias).

## 2. O que o MOVA Gestão precisa expor

Ambiente **dev separado da produção** (MOVESCOLAR/JCS) antes de qualquer teste, com
backup/restauração verificados. Produção não é ambiente de teste.

- [ ] Webhooks ou API de eventos, assinados com HMAC (headers acima), um `id` único por
      evento e `workspaceId` da empresa:
      `orcamento.aprovado`, `orcamento.sem_resposta`, `agendamento.criado`,
      `pagamento.confirmado`, `estoque.minimo`, `prazo.vencendo`.
- [ ] API de ações com validação e permissões por empresa/perfil (Administrador,
      Supervisor, Funcionário; RH/folha fora do escopo da ponte):
      criar tarefa, criar orçamento rascunho, registrar evento de agenda, atualizar status.
      Cada ação aceita `id` próprio + `causedByEventId` para deduplicar no destino.
- [ ] Resposta rápida (202) e processamento assíncrono quando demorar; erro de validação
      4xx estruturado, sem retry cego.

## 3. O que o MOVA Connect precisa expor e validar antes

- [ ] **Validar automação/envio em produção primeiro**: agendamento, limites do provedor,
      falhas, reprocessamento e registros de envio/falha auditáveis.
- [ ] **LGPD antes de qualquer envio real**: base legal/consentimento, finalidade clara,
      descadastramento funcionando, e `email.falhou`/descadastro parando novas tentativas
      para aquele endereço/canal.
- [ ] Webhooks ou API de eventos assinados:
      `contato.novo_lead`, `contato.respondeu`, `aniversario.hoje`, `campanha.resposta`,
      `email.falhou`.
- [ ] API de ações: enviar mensagem por modelo aprovado, agendar follow-up, registrar
      comunicação no histórico do contato — sempre respeitando consentimento/descadastro.
- [ ] Transportar o mínimo de dados pessoais: identificador e nome do contato bastam na
      maioria das regras; não copiar a base de contatos para o Flow.

## 4. O que o MOVA Flow ainda precisa (backend)

- [ ] Backend recebendo webhooks (verifica assinatura, valida envelope, deduplica por `id`,
      responde 202 e processa pela fila), com caixa de eventos, fila/retry e histórico
      **por workspace** no servidor.
- [ ] MOVA ID/login, permissões por produto e isolamento de dados por empresa.
- [ ] Banco decidido (Neon/Supabase), custo aprovado pelo João, SQL só com
      RLS/autorização revisadas. Nada pago sem aprovação.
- [ ] Hospedagem do backend e domínio escolhidos; o site estático pode ficar no GitHub
      Pages, mas webhook/fila/agendamento de espera exigem servidor.

## 5. Variáveis de ambiente (só nomes — valores nunca no repo/chat)

Backend do Flow (ambiente/cofre do servidor):

```text
MOVA_BRIDGE_ENVIRONMENT=dev
MOVA_BRIDGE_GESTAO_BASE_URL=
MOVA_BRIDGE_CONNECT_BASE_URL=
MOVA_BRIDGE_GESTAO_WEBHOOK_SECRET=
MOVA_BRIDGE_CONNECT_WEBHOOK_SECRET=
```

Frontend (Vite): apenas URLs públicas, **nunca segredo com prefixo `VITE_`**
(ver `.env.example`). Segredo de integração é criado no cofre do provedor, por
ambiente e por workspace quando possível, com rotação planejada.

## 6. Ordem segura de ativação

1. **Dev dos três lados**: Gestão dev, Connect dev, Flow backend dev. Nenhum dado real.
2. Criar segredos de dev no cofre; configurar URLs base de dev na tela de preparação.
3. Ligar **um sentido só** primeiro (sugestão: Gestão → Flow → Connect com
   `orcamento.aprovado` → registro de comunicação, sem envio ao cliente).
4. Rodar os testes de aceitação abaixo em dev. Só depois ligar o sentido inverso.
5. Ativar envio real do Connect por último, com consentimento/descadastramento provados
   e uma base pequena e legítima.
6. Produção: repetir com segredos próprios de produção, monitoramento de fila/falhas e
   plano de desligar a ponte sem derrubar Gestão/Connect.

## 7. Testes de aceitação ponta a ponta (dev)

- [ ] Evento válido assinado chega, roteia pela regra e a ação é confirmada no destino,
      com trilha completa no histórico (envelope, regra, pedido, resposta, horários).
- [ ] Mesmo evento reenviado (mesmo `id`) não executa duas vezes.
- [ ] Assinatura inválida, corpo adulterado e timestamp velho são rejeitados.
- [ ] Envelope malformado é rejeitado com motivo, sem executar regra.
- [ ] Destino fora do ar: ação entra em retry com backoff e confirma quando ele volta;
      no limite de tentativas, falha visível com retry manual.
- [ ] Evento de uma empresa nunca aparece nem age na outra (isolamento por workspace).
- [ ] `email.falhou` e descadastro param novas tentativas para aquele contato/canal.
- [ ] Aprovação humana pausa, aprovar continua, recusar segue o ramo de recusa; espera
      vencida retoma e espera não vencida não executa.
- [ ] Desligar a ponte (pausar regras/fila) não quebra Gestão nem Connect.

## 8. Critérios para chamar a ponte de "real"

Só é real quando, em ambiente dev e depois em produção: os três lados trocam eventos
assinados de verdade, idempotência e retry foram provados com falha induzida, o
histórico no servidor mostra a trilha completa por workspace, LGPD/descadastramento
estão funcionando no Connect, e existe monitoramento + forma de desligar. Antes disso,
o nome certo é **ponte preparada/simulada** — como está hoje.

## 9. Deploy dev executado em 15/12/2026 (aprovado pelo João)

- Ponte `mova-flow-bridge` v0.15.0: fallback DEV de destinos/segredos via
  bindings/secrets do próprio Worker (`DEV_DESTINATION_URL_*`,
  `DEV_DESTINATION_SECRET_*`, `DEV_WEBHOOK_SECRET_*`), usado só quando a
  configuração da tela (D1) está vazia. Evento de teste assinado só entrega a
  destino dev, nunca a destino de produção. Claim, D1, cron e
  `BRIDGE_MASTER_KEY` preservados; chave do navegador não foi pedida.
- Connect dev: `https://mova-connect-bridge-dev.jotav031501.workers.dev`
  (Worker separado + D1 dev, flag ligada só nele, `aguardando_envio`, sem
  e-mail/WhatsApp). Produção `mova-connect` intocada.
- Gestão dev: `https://mova-gestao-bridge-dev.jotav031501.workers.dev`
  (Worker separado + D1 dev, mesmo contrato da branch dev; Supabase de
  produção intocado, migration não aplicada).
- Teste atravessando (IDs `teste-dev-1797345651-*`, simulated/test):
  `orcamento.aprovado` Gestão dev → ponte → Connect dev `aguardando_envio`;
  `contato.novo_lead` e `contato.respondeu` Connect dev → ponte → Gestão dev
  `registrada`; duplicado ignorado; sem consentimento bloqueado (LGPD);
  sem assinatura 401. Contadores ponte: events 0→4 (4 de teste), outbox 3,
  delivered 3, waitingDestination 0. Dados de teste ficam marcados; limpeza
  pela tela Ponte MOVA (chave dele) quando quiser.
- Falta produção: destinos/segredos reais pela tela, Supabase dev do Gestão
  + migration, envio real Connect (Brevo) validado, merge aprovado das
  branches dev.
