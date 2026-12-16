# Prompt para outras IAs — Ecossistema MOVA (estado em 15/12/2026)

Cole este texto inteiro para outra IA (ChatGPT, Claude, Gemini, Lovable etc.)
antes de pedir qualquer trabalho no MOVA. Ele explica o que existe, o que já
funciona de verdade, o que ainda NÃO funciona e as regras que não podem ser
quebradas. Atualizado em 15/12/2026, depois do primeiro aviso real atravessar
a ponte e aparecer na tela do dono.

---

## Quem é o dono e como trabalhar com ele

- O dono é o **João**, da **MOVESCOLAR | Móveis Sob Medida** (móveis planejados
  em Aracaju/SE). Ele também usa o sistema na **JCS Móveis**.
- Fale **português brasileiro, de forma fácil e direta**. Frases curtas.
  Evite jargão; quando usar termo técnico, explique em uma linha.
- Ele trabalha muito pelo celular: **junte tudo e entregue de uma vez**.
  Não peça aprovação uma por uma. Avise nos marcos importantes e **na hora**
  se houver qualquer falha — nunca finja que algo funcionou.
- Antes de ação destrutiva, irreversível ou em produção: confirme com ele.
  Depois, reporte o resultado exato, com números reais.
- **Nunca peça senha, chave ou token no chat.** Credencial só pela tela/cofre
  seguro da ferramenta. Nunca coloque segredo em código, ZIP, log ou documento.
- **Nada pago sem aprovação prévia dele.** Hoje tudo roda em plano gratuito.
- Ele mandou 10 pacotes de "skills" que viraram 22 skills instaladas
  (design/UI-UX, GSAP, carrossel de Instagram, WhatsApp Business, YouTube SEO,
  NFS-e, e-mail frio, deploy etc.), auditadas antes de instalar. Use as de
  design ao mexer em tela, como foi feito no Flow e no Connect.

## O que é o MOVA

Três produtos independentes, um ecossistema só:

1. **MOVA Gestão** — gestão para marcenarias de móveis planejados, **em
   produção** para MOVESCOLAR e JCS Móveis: orçamentos (link de aprovação do
   cliente, assinatura na tela, plano de corte), financeiro, projetos/obras,
   estoque e fornecedores, RH/folha, agenda, documentos e relatórios.
   React + TypeScript, Supabase (Postgres, Auth, Edge Functions, RLS),
   Cloudflare Pages, PWA. Site: https://mova-gestao.pages.dev/
   Repositório privado: `Jotav031501-design/Mova-gestao-`.
2. **MOVA Connect** — contatos, relacionamento e comunicação: cadastro e
   importação de contatos (CSV/VCF), duplicados, aniversários/datas, campanhas
   e histórico de envios. Site estático em Cloudflare Worker falando com
   Supabase. Site: https://mova-connect.jotav031501.workers.dev/
   Repositório privado: `Jotav031501-design/Mova-Connect-`.
3. **MOVA Flow** — automação **genérica, para qualquer negócio** (não só
   marcenaria): "quando algo acontece, faça outra coisa". Dentro do
   ecossistema, é a **ponte entre Gestão e Connect**: Gestão registra o fato →
   Flow decide a regra → Connect comunica; e no sentido inverso, Connect
   escuta → Flow decide → Gestão age. Gestão e Connect são as primeiras
   integrações, não o limite do produto.
   Site: https://mova-flow.pages.dev/
   Repositório público: `Movasistems-1579/mova-flow`.

Regra de arquitetura: produtos independentes, sem compartilhar banco nem regra
de negócio indiscriminadamente. Gestão é dono do operacional/financeiro;
Connect é dono de contatos/comunicação; Flow orquestra. Um **MOVA ID**
(login único) é ideia futura, ainda não existe.

## A logo — regra firme

A marca é a **logo exata que o João enviou**: preto e branco, minimalista,
M e O à esquerda, um triângulo sólido apontando para a **esquerda** com um
ponto acima à direita, V embaixo à direita, e FLOW espaçado embaixo no Flow.
**Nunca rotacione, espelhe, distorça, redesenhe ou recrie em SVG/CSS.**
Só pode cortar margem branca vazia e redimensionar proporcionalmente.
Os arquivos da marca estão em `public/` no repositório do Flow (SVG com a
imagem oficial embutida e PNGs de ícone gerados dela).

## Estado real em 15/12/2026 — o que JÁ funciona

### MOVA Flow (site 0.18.1, ponte 0.15.1)

- Site no ar em https://mova-flow.pages.dev/ (Cloudflare Pages, publicação
  manual por Direct Upload — **push no GitHub não publica sozinho**).
  Também existe cópia no GitHub Pages:
  https://movasistems-1579.github.io/mova-flow/
- Fluxos no navegador: criar/editar/duplicar/excluir, modelos por área do
  negócio, execução pelo motor local, histórico salvo no aparelho.
- Etapa de **aprovação humana** (pausa o fluxo, aprovar continua, recusar
  segue o ramo de recusa) e etapa de **espera** (minutos/horas/dias, dias
  úteis ou até um horário; retoma ao reabrir — sem prometer agendamento
  de servidor).
- Tela mobile-first com barra inferior, PWA instalável, ícone da tela
  inicial do iPhone com a logo oficial.
- **Ponte MOVA com backend real** no Cloudflare (Worker + D1 + cron de
  1 minuto, plano gratuito): https://mova-flow-bridge.jotav031501.workers.dev
  (saúde em `/health`). Recebe webhooks assinados (HMAC-SHA256, janela
  anti-replay), valida o envelope, **duplicado não executa duas vezes**,
  bloqueia comunicação sem consentimento/base legal, roteia pelas regras,
  grava eventos e fila de saída, entrega ao destino com retry/backoff.
  A chave de ativação da ponte foi criada no navegador do João e fica só lá;
  segredos de destino ficam cifrados no servidor.

### A ponte em ambiente de teste (dev)

- Lados de teste separados (Workers + bancos próprios) cruzaram nos **dois
  sentidos** com dados marcados de teste: orçamento aprovado → Connect dev
  registrou "aguardando envio"; novo lead/resposta → Gestão dev registrou
  rascunho de orçamento/tarefa. Duplicado ignorado, sem consentimento
  bloqueado, sem assinatura recusado (401). Produção intocada nessa etapa.
- Simulação do caso "Dra. Cleia" rodou só em dev e nada foi enviado a ela.

### MOVA Connect de produção — ligado, sem enviar

- Receptor da ponte publicado no Connect real: recebe ação assinada, confere
  assinatura e o portão de LGPD (consentimento/base legal e descadastrado),
  e registra em banco próprio (D1) como **`aguardando_envio`**.
  **Envio real DESLIGADO** (`sendingEnabled: false`): nenhum e-mail ou
  WhatsApp sai. Contatos intocados. Saúde: `/bridge/health` no site do Connect.
- **Tela "Avisos"** publicada em 15/12/2026 com repaginada leve usando as
  skills de design do João (design_ui_ux, estilos_de_design_frontend,
  extrair_design_system, animacoes_gsap leve sem carregar a biblioteca):
  menu Avisos (barra de baixo no celular), cartão "Avisos para você" no
  início, lista do que chegou do Gestão — nome, empresa, título, orçamento,
  valor e horário quando vêm no evento; teste aparece marcado como teste;
  contato e endereço **não** aparecem.
- **Os avisos aparecem só para o João.** Não basta estar logado: o servidor
  confere sessão, papel admin e a conta do dono antes de entregar a lista.
  Sem login é negado; outro admin também é negado (testado). A conta real
  dele foi ligada aos avisos por uma liberação única já concluída por ele —
  nas próximas vezes é só entrar normalmente, sem código.

### MOVA Gestão de produção — ligado, com backup antes

- Supabase de produção conectado pelo caminho seguro (projeto da MOVESCOLAR).
  Antes de mexer: **backup lógico feito** (depois refeito antes do ponto do
  orçamento aprovado). Migration aplicada **só com as tabelas da ponte**
  (ações recebidas + fila de saída/outbox), RLS ligada e sem acesso público.
  Nenhuma tabela existente foi alterada.
- Edge Function `mova-bridge` publicada: emissor assinado e receptor de
  ações, segredos só nos cofres do servidor. Destino real do Gestão
  configurado na ponte. Teste marcado atravessou Gestão produção → ponte →
  Connect produção como `aguardando_envio`; duplicado ignorado; sem
  assinatura recusado; app conferido igual antes/depois; caminho de volta
  (rollback) pronto.
- O arquivo de ambiente do repositório do Gestão só contém variáveis
  públicas. O serviço Realtime do Supabase já aparecia não saudável antes
  dessas mudanças — não foi causado pela ponte.

### Ponto "orçamento aprovado" — emite sozinho

- Quando um orçamento **interno** entra em aprovado no Gestão (link do
  cliente, aprovação parcial, aprovação interna ou já criado aprovado), o
  evento `orcamento.aprovado` nasce na fila **na mesma transação** e é
  despachado assinado para a ponte em **até 1 minuto** (cron), com retry.
- Editar/salvar de novo um orçamento já aprovado **não emite outra vez**.
  Sair de aprovado e aprovar de novo gera evento novo.
- **Enviar documento sozinho não dispara nada.** O gatilho é a aprovação.
- A automação interna do Gestão ao aprovar (financeiro, agenda, projeto,
  materiais) continua como estava — a ponte **não duplica** isso.
- O evento leva cliente, código do orçamento, empresa, título, valor,
  aprovação parcial, canal, forma de pagamento e prazo. Não leva contato
  nem endereço. Base legal registrada como execução de contrato, finalidade
  de confirmação do orçamento aprovado, sem fingir consentimento.

### A prova real — caso Italo (15/12/2026)

- João aprovou um orçamento real do **Italo, da JCS**, às **14h43**.
- O aviso entrou sozinho na fila, saiu para a ponte e chegou ao Connect às
  **14h44** como **aguardando envio**. Aparece na tela Avisos só para o João.
- **Nenhuma mensagem saiu para o Italo** nem para cliente nenhum.

### Caso Dra. Cleia

- Orçamento fechado em **14/12/2026**, antes do ponto ser ligado: **não
  emite retroativamente** e enviar o documento agora também não dispara.
  Nada foi enviado a ela. Valor, projeto e prazo não foram informados —
  não invente. Para ela entrar no fluxo: registrar/aprovar o orçamento no
  Gestão com dados reais, ou reemissão marcada aprovada pelo João depois de
  confirmar contato e base de comunicação.

## O que ainda NÃO funciona / falta fazer

1. **Envio real do Connect desligado.** Falta validar: provedor de envio
   (o backend de envio, citado como Brevo, não está no repositório do
   Connect e nunca foi validado), chaves no cofre do servidor, limites,
   falhas e reprocessamento, contato certo para cada aviso,
   consentimento/base legal auditável por finalidade e descadastramento.
   Testar primeiro com o e-mail do próprio João, nunca direto com cliente.
   Só ligar o envio com aprovação expressa dele.
2. **Outros pontos de emissão do Gestão**, um por um via fila: orçamento
   sem resposta, agendamento criado, pagamento confirmado, estoque mínimo,
   prazo vencendo. E pontos do Connect: novo lead, cliente respondeu,
   aniversário, resposta de campanha, e-mail falhou. Hoje só o orçamento
   aprovado emite sozinho.
3. **MOVA ID** (login único) e permissões por produto: decisão futura.
4. **Publicação do Flow é manual** (Direct Upload no Cloudflare); push no
   GitHub não republica. Automatizar exige autorizar o app do Cloudflare na
   conta do repositório.
5. Código local do Flow neste ZIP: site **0.18.1** e ponte **0.15.1**, que é
   o que está no ar. O repositório público pode estar um passo atrás em
   arquivos de texto da ponte; binários de ícone (PNG) vivem no Cloudflare e
   neste ZIP, não no repositório. Gestão e Connect têm repositórios próprios
   privados — este ZIP é só do Flow, não contém código nem dados deles,
   nem backup de banco.
6. Fora do MOVA: Metricool e Upload-Post avisaram em 15/12/2026 que o
   Instagram @movescolarmoveis foi desconectado dos dois e post agendado
   falhou. João escolheu **deixar para depois** — não cobre reconexão sem
   ele pedir.

## Ideias já levantadas para melhorar o Connect (ainda não feitas)

- Botão "aprovar e enviar" dentro do próprio aviso, com prévia da mensagem.
- Fila de aprovação, busca por cliente e filtro por empresa nos avisos.
- Notificação no celular quando chegar orçamento aprovado.
- Modelos prontos: confirmação de orçamento, prazo, pagamento, pós-entrega,
  avaliação/indicação, reativar cliente antigo, orçamento sem resposta.
- Histórico por cliente juntando Gestão + Connect; tela única do ecossistema.
- Consentimento e descadastro visíveis e auditáveis; limpeza de duplicados.
- WhatsApp só com autorização do cliente (opt-in) e provedor oficial —
  nada de automação não oficial por QR code nem lista comprada.
- IA gerando rascunho de mensagem, sempre com aprovação humana antes de sair.

## Como rodar, testar e publicar o Flow

Pré-requisito: Node 20.19+.

```bash
npm install
npm run dev          # site local
npm run typecheck    # conferência de tipos
npm test             # testes do site (Vitest)
npm run test:engine  # testes do motor de fluxos
npm run test:worker  # testes da ponte (Worker)
npm run build        # gera dist/
```

- Publicar o site: subir o conteúdo de `dist/` no Cloudflare Pages
  (projeto `mova-flow`) por Direct Upload, com aprovação do João.
- Publicar a ponte: Worker em `worker/` (wrangler), preservando banco D1,
  cron de 1 minuto, ativação do dono e segredos do servidor. Nunca apague
  o banco nem troque segredo sem plano de volta.
- Documentos do projeto: `docs/MOVA_BRIDGE_CONTRACT.md` (contrato de
  eventos), `docs/MOVA_BRIDGE_GO_LIVE.md`, `docs/MOVA_BRIDGE_KIT_GESTAO.md`,
  `docs/MOVA_BRIDGE_KIT_CONNECT.md` e o `README.md`. Atenção: trechos
  antigos desses documentos podem dizer "não plugado" — vale este prompt,
  que é o estado de 15/12/2026.

## Regras firmes — não quebre

- **Produção se preserva.** Sem migration, mudança destrutiva, publicação ou
  alteração em produção sem autorização correspondente do João. Backup
  verificado antes, caminho de volta pronto, app conferido igual depois.
- **Nenhuma mensagem real** para cliente sem envio validado (provedor,
  limites, falhas), consentimento/base legal e descadastramento — e sem
  aprovação dele. Até lá, tudo fica `aguardando_envio`.
- **LGPD:** contato só com base legal/consentimento, finalidade clara,
  descadastro fácil, registro de envio e de falha. Nada de lista comprada.
- **Segredo nunca** em chat, código, repositório, ZIP, log ou tela. Só
  cofre do servidor. Variável pública de frontend nunca carrega segredo.
- **Logo exata**, sem redesenhar/rotacionar/espelhar (ver seção da logo).
- **Sem custo pago** sem aprovação prévia. Infraestrutura econômica primeiro.
- **Não confunda tela pronta com integração testada.** Só diga que funciona
  o que foi provado com teste ou uso real, com a evidência junto.
- **Dados de cliente são do João:** avisos só para ele, mínimo necessário
  na tela, nada de contato/endereço exposto sem necessidade.
- Entregue **tudo junto**, em português fácil, avisando marcos e falhas.

## Links úteis

- MOVA Flow: https://mova-flow.pages.dev/
- Ponte (saúde): https://mova-flow-bridge.jotav031501.workers.dev/health
- MOVA Connect: https://mova-connect.jotav031501.workers.dev/
- MOVA Gestão: https://mova-gestao.pages.dev/
- Repositórios: `Movasistems-1579/mova-flow` (público),
  `Jotav031501-design/Mova-gestao-` e `Jotav031501-design/Mova-Connect-`
  (privados).

---

Resumo em uma frase: **Gestão aprova → Flow decide → Connect guarda
aguardando envio só para o João ver** — a ponte está construída, provada
com caso real e segura; falta validar o envio para a mensagem sair de
verdade, com aprovação dele.


## Atualização 15/12/2026 — Editor de fotos no Flow

- Site **0.18.1** como app de edição que abre em Fotos/editor, menu Fotos, Modelos, Automação e Mais; Automação agrupa Ponte MOVA, fluxos, execuções e integrações sem trocar backend/dados locais. Tipografia Montserrat somente na aba Fotos: títulos 500, subtítulos/textos 400, informações secundárias 300, prévia e PNG; a regra tipográfica não muda cores/funções nem o restante do Flow. Photo Studio publicado na 0.18.1 com presets de tipografia/layout MOVESCOLAR clássico (criado-mudo) e amplo selecionáveis em Texto/Modelos (15/12/2026, autorização expressa do João): ajustes, filtros, textos, camadas, undo/redo, recorte, 10 modelos, exportação PNG/JPG em 4 formatos; limitações em docs/PHOTO_STUDIO_DEV_2026-12-15.md.
- Layout MOVESCOLAR da referência do João, logo oficial laranja exata no canto inferior direito da foto, textos editáveis, arrastar/zoom, PNG 1080×1350 ou 1080×1080.
- Tudo no navegador; foto não é enviada nem publicada pelo editor.

## Atualização 15/12/2026 — Pacote crítico Flow/Ponte

- Site Flow v0.18.1 republicado via Cloudflare Pages Direct Upload
  (https://mova-flow.pages.dev/); push no GitHub não faz auto-deploy.
  Fotos, preset MOVESCOLAR clássico padrão, logos e Montserrat preservados.
- CI sem deploy, ícones PNG regeneráveis com `npm run icons` e Ponte 0.15.1
  versionável em `worker/` (detalhe em `docs/PACOTE_CRITICO_FLOW_DEV.md`).
- Ponte **não redeployada**: código publicado diverge do local e
  `PROD_DESTINATION_URL_GESTAO` é secret em produção; reconciliar byte a
  byte preservando D1/secrets/bindings/cron/claim/destinos antes de redeploy.
- PNG binário não entra no snapshot do GitHub; ícones estão em `public/`
  local, no ZIP e no site. Envio continua desligado, sem segredos no pacote.

> CI: arquivos em `.github/workflows/` estão no ZIP/local; push recusado
> com 403 por falta de permissão de workflows do app do GitHub — liberar a
> permissão ou subir manualmente para ativar. Sem isso, a CI não roda.

## Atualização 15/12/2026 — Branch de finalização Flow/Ponte (dev, não publicada)

- Branch `finalizacao/mova-flow-2026-12-15` com site candidato 0.18.2 e
  Ponte candidata 0.16.0: claim atômico/idempotência concorrente,
  minimização de payload (contato/documento não atravessam), LGPD com
  base legal conhecida + finalidade, workspace validado + allowlist
  configurável, retenção 90/7 dias configurável, health público mínimo,
  logs sem segredo, ErrorBoundary, headers/cache, Vite 6.4.6/Vitest 3.2.7
  e CI sem deploy com lint + `npm audit`.
- **Produção intocada:** site 0.18.1, Ponte 0.15.1, destinos/secrets/D1/
  cron/claim preservados, envio desligado, sem merge/publicação.
  Reconciliar o código publicado da Ponte byte a byte antes de redeploy —
  roteiro em `docs/FINALIZACAO_FLOW_PONTE_2026-12-15.md`.
