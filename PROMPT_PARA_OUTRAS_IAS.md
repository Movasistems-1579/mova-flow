# Prompt para outra IA continuar o MOVA Flow

> Cole tudo abaixo da linha na outra IA, junto com o ZIP/código do projeto.
> Este arquivo também viaja no repositório e no ZIP do projeto.

---

Você vai continuar o desenvolvimento do **MOVA Flow**. Leia este prompt inteiro antes de
mexer em qualquer coisa, depois leia o `README.md`, `docs/MOVA_BRIDGE_CONTRACT.md` e
`docs/MOVA_BRIDGE_GO_LIVE.md` do projeto. Trabalhe em português brasileiro, de forma
direta, entregando pronto e com números reais do que foi testado. Não prometa o que não
existe e nunca finja integração que não foi feita.

## O que é o MOVA Flow

Automação de processos para **qualquer negócio** — vendas, atendimento, financeiro,
operações, marketing e administrativo: **quando algo acontece, faça outra coisa**.
Comércio, serviços, clínicas, escritórios, oficinas, marcenarias, e-commerce ou uma
empresa de uma pessoa só.

Dentro do ecossistema MOVA, o Flow é também a **ponte entre o MOVA Gestão e o
MOVA Connect**: Gestão registra, Flow decide, Connect comunica — e no sentido inverso,
Connect escuta, Flow decide, Gestão age. Gestão e Connect são as primeiras integrações,
não o limite do produto: o mesmo desenho serve para CRM, formulário, pagamento, agenda
ou webhook genérico de qualquer negócio.

## Ecossistema MOVA

- **MOVA Gestão** — gestão empresarial para marcenarias (orçamentos que o cliente aprova
  no celular, plano de corte/material por obra, estoque, financeiro, agenda, RH), em
  produção para MOVESCOLAR e JCS Móveis. Stack documentada: React + TypeScript,
  Supabase/PostgreSQL, Cloudflare Pages, PWA, permissões por perfil. Dentro dele,
  orçamento aprovado já gera parcelas, agenda, projeto e materiais — **o Flow não
  duplica isso**, só comunica entre sistemas.
- **MOVA Connect** — contatos, relacionamento e comunicação automatizada por e-mail
  (importação CSV/VCF, duplicados, aniversários, mensagens com IA, histórico de envios).
  Arquitetura definida com Supabase/Edge Functions/pg_cron/Resend/OpenAI, mas
  **automação/envio ainda NÃO validados em produção**. LGPD, consentimento e
  descadastramento são obrigatórios antes de qualquer envio real.
- **MOVA Flow** — este projeto: orquestração genérica + ponte entre os dois.
- **MOVA ID** — identidade compartilhada **proposta**, ainda não existe: login único,
  permissões por produto e isolamento de dados por empresa são desenho, não realidade.

## Estado real atual (versão 0.13.0) — seja honesto sobre isto

Funciona 100% no navegador, com dados no `localStorage` do aparelho. **Nenhum backend,
banco, login ou serviço externo está conectado. A ponte está PREPARADA, não conectada
em produção. Nenhuma API do Gestão ou do Connect foi confirmada como existente.**

O que já funciona localmente:

- **Visão geral** com contadores reais dos dados locais e painel “Aguardando você”.
- **Fluxos**: criar, editar, duplicar, excluir, ativar/pausar, filtrar por área do
  negócio, editor de etapas com validação em linguagem simples.
- **Etapas do motor**: gatilho manual, definir valores, condição (se/senão),
  **aprovação humana** e **espera**, finalizar.
  - Aprovação pausa o fluxo em “aguardando aprovação”, mostra título, mensagem e
    variáveis do momento, com botões Aprovar/Recusar na caixa de aprovações. Aprovar
    continua do ponto onde parou; recusar segue o ramo de recusa. Decisão registrada
    localmente como usuário do navegador (quem/quando/tempo aguardando) — nunca invente
    identidade real.
  - Espera aguarda duração (minutos/horas/dias), dias úteis ou até um horário. O estado
    “aguardando até …” é persistido, sobrevive a recarregar e retoma ao vencer, ao
    reabrir o app. Na demonstração local dá para avançar agora, com registro. **Não há
    agendamento em servidor** — não prometa isso.
- **Execuções**: histórico local (até 200) com detalhe por etapa, estado pausado
  persistido e fotografia da definição para retomar mesmo se o fluxo for editado.
- **Ponte MOVA preparada**: catálogo de eventos/ações dos dois sentidos + genérico,
  regras de roteamento editáveis, caixa de eventos e camada de transporte pronta e
  testada — envelope de webhook v1 validado (malformado rejeitado com motivo),
  idempotência por id (duplicado não executa duas vezes), assinatura HMAC-SHA256 com
  janela anti-replay, fila de ações de saída com retry/backoff/limite, adaptadores por
  destino (simulado é o padrão; HTTP existe atrás de interface e, sem URL configurada,
  nada sai da máquina), tela de preparação com URLs não secretas, ambiente dev/produção,
  saúde da conexão, teste em modo simulado e checklist do que falta.
- **Templates genéricos** editáveis, incluindo “Proposta sem resposta → espera 2 dias →
  aprovação → follow-up” e “Pagamento confirmado → aprovação → confirmação ao cliente”.
- **Mobile/PWA**: barra inferior no celular, telas mobile-first, manifest e service
  worker; instalável na tela de início depois de publicado em HTTPS.
- **Design**: preto e branco minimalista da logo, tokens consistentes, acessibilidade
  (toque 44px+, foco visível, contraste, `prefers-reduced-motion`), movimento em CSS.
- **Logo**: exatamente a marca oficial do MOVA enviada pelo dono do projeto — preto e
  branco, M e O à esquerda, triângulo sólido apontando **para a esquerda** com o ponto
  acima à direita, V embaixo à direita, “FLOW” espaçado embaixo como nome do produto.
  **Nunca gire, espelhe, distorça ou redesenhe a marca.** Só recorte de margem vazia e
  redimensionamento proporcional. Arquivos: `public/mova-flow-logo.svg` e
  `public/mova-flow-icon.svg` (contêineres SVG com a imagem oficial embutida).

## Stack e estrutura do código

React 19 + TypeScript + Vite 6, sem biblioteca de UI nem roteador (navegação por estado).
Testes com Vitest (`src/**/*.test.ts`) e runner nativo do Node (`tests/*.test.mjs`).

- `src/app/AppShell.tsx` — telas: Visão geral, Fluxos, editor, executar, Execuções
  (caixa de aprovações/esperas), Integrações, navegação mobile.
- `src/app/BridgePanel.tsx` — aba Ponte MOVA: diagrama, simulação de eventos, caixa de
  eventos, preparação para ligar, fila de saída e regras de roteamento.
- `src/features/workflows/` — motor (`executeWorkflow.ts`, com pausa/retomada de
  aprovação e espera), validador, modelo do editor e templates.
- `src/features/bridge/bridgeModel.ts` — domínio da ponte: fontes/destinos, catálogo,
  regras, roteamento. `bridgeTransport.ts` — transporte: envelope, idempotência, HMAC,
  fila/retry, adaptadores, saúde/checklist.
- `src/lib/localStore.ts` — persistência em `localStorage` (fluxos, execuções, regras,
  eventos, fila e configuração não secreta da ponte).
- `docs/` — contrato da ponte, passo a passo para ligar (`MOVA_BRIDGE_GO_LIVE.md`) e
  documentos de arquitetura/decisões. `database/migrations/` é referência: **SQL não
  aplicado**, não aplique sem RLS/autorização revisadas.

## Como rodar, testar e buildar

Requisitos: Node.js 20.19+ e npm.

```bash
npm install
npm run dev          # desenvolvimento
npm run typecheck    # TypeScript
npm test             # Vitest
npm run test:engine  # testes do motor/fila (Node)
npm run build        # gera dist/
npm run preview      # serve o build localmente
```

Não é preciso `.env` para a versão local. Nunca use credenciais de produção para testar.

## Repositório e publicação

- Repositório: `Movasistems-1579/mova-flow` no GitHub, branch `main`.
- Publicação do site estático: GitHub Pages via GitHub Actions
  (`.github/workflows/deploy-pages.yml`): push na `main` instala, testa, builda e publica
  o `dist/` em `https://movasistems-1579.github.io/mova-flow/`. A base do Vite é
  relativa (`./`) para funcionar nesse subcaminho e localmente. Se o Pages não estiver
  ativado: Settings → Pages → Source: GitHub Actions.
- Publicar o site **não** conecta backend nem produção de Gestão/Connect. Webhook, fila
  no servidor e agendamento de espera exigem backend futuro.

## Contratos da ponte (resumo — detalhes nos docs)

Eventos Gestão → Flow: `orcamento.aprovado`, `orcamento.sem_resposta`,
`agendamento.criado`, `pagamento.confirmado`, `estoque.minimo`, `prazo.vencendo`.
Eventos Connect → Flow: `contato.novo_lead`, `contato.respondeu`, `aniversario.hoje`,
`campanha.resposta`, `email.falhou`. Genérico: `webhook.recebido`.

Ações para o Connect: `connect.enviar_mensagem`, `connect.agendar_followup`,
`connect.registrar_comunicacao`. Ações para o Gestão: `gestao.criar_tarefa`,
`gestao.criar_orcamento_rascunho`, `gestao.registrar_evento_agenda`,
`gestao.atualizar_status`. Genérica: `generic.registrar_evento`.

Envelope v1: `{ version: 1, id, type, source, workspaceId, occurredAt, data, simulated }`.
Assinatura: headers `x-mova-timestamp` e `x-mova-signature: sha256=<hex>` de
HMAC-SHA256 sobre `${timestamp}.${corpoBruto}`, janela de 300s. Ação de saída:
`{ id, type, workspaceId, causedByEventId, ruleId, data, simulated }`, POST
`{baseUrl}/bridge/actions` no adaptador HTTP preparado.

## O que falta para ligar de verdade

1. Gestão expor, em ambiente **dev separado da produção**: webhooks/API de eventos
   assinados e API de ações com permissões por empresa/perfil.
2. Connect validar automação/envio em produção e expor eventos/ações, com LGPD,
   consentimento, descadastramento e registros auditáveis **antes** de envio real.
3. Backend do Flow: receber webhooks, caixa de eventos/fila/histórico por workspace no
   servidor, MOVA ID/login, permissões e isolamento de dados.
4. Banco decidido, hospedagem do backend e domínio, com teto de custo aprovado.
5. Segredos de integração criados no cofre/ambiente do servidor (nomes em
   `docs/MOVA_BRIDGE_GO_LIVE.md`), nunca no chat, repositório ou tela do app.
6. Testes de aceitação ponta a ponta em dev (duplicado, assinatura inválida, destino
   fora do ar com retry, isolamento por empresa, descadastro parando envio) e só então
   produção, um sentido de cada vez, envio real por último.

## Diretrizes firmes — não negocie estas

- **Custo baixo primeiro; nada pago sem aprovação explícita do João.**
- **Preservar produção**: nunca altere, conecte ou teste contra Gestão/Connect em
  produção sem autorização clara e ambiente dev separado. Backup/restauração antes.
- **Não fingir integração**: simulado se chama simulado, preparado se chama preparado.
  Só chame de “real/conectado” o que foi provado ponta a ponta.
- **Segredos fora do chat e do repositório**: senha, token e chave vão em cofre/variável
  de ambiente do servidor. Nunca peça segredo em conversa. Nunca coloque segredo com
  prefixo `VITE_` (isso vai para o navegador).
- **Confirmar antes de ação irreversível** (apagar em massa, publicar, enviar mensagem
  para terceiros, gastar dinheiro) e reportar o resultado exato depois.
- **LGPD**: comunicação ao cliente só com base legal/consentimento, finalidade clara e
  descadastramento funcionando. Transportar o mínimo de dados pessoais.
- **Logo exata**, como descrito acima. Identidade preto e branco; não use o laranja do
  MOVA Gestão no Flow.
- Testar antes de publicar; não confundir tela pronta com integração testada.
- Não execute código arbitrário do usuário nem chame serviço externo sem desenho,
  aprovação e teste em dev.

## Como trabalhar com o João

- Português, mensagens diretas e curtas; ele nomeia o trabalho, confirma quando
  perguntado e espera o resultado pronto e reportado com números reais.
- Quando ele repetir um pedido, entregue resposta nova e atual dizendo o que mudou.
- Não empilhe dicas não pedidas nem repita perguntas que ele deixou sem resposta.
  Alerta proativo só quando for fato concreto e acionável sobre o dinheiro/negócio dele.
- Se ele começar a brincadeira informal (“meu parceiro”), responda no mesmo tom, breve,
  sem forçar isso nas respostas de trabalho.
- Entregue o máximo verificável localmente; se travar em decisão, credencial, custo ou
  acesso a produção, entregue tudo o que dá e liste exatamente o bloqueio e o clique/
  decisão que falta — sem inventar que fez o que não fez.
