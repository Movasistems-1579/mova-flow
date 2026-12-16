# MOVA Flow | 0.18.1 — automação para qualquer negócio + Ponte MOVA com backend no ar, aprovação e espera

![MOVA Flow](public/mova-flow-logo.svg)

Automação de processos para **qualquer negócio** — vendas, atendimento, financeiro,
operações, marketing e administrativo: **quando algo acontece, faça outra coisa**.
Comércio, serviços, clínicas, escritórios, oficinas, marcenarias, e-commerce ou uma
empresa de uma pessoa só: se existe uma rotina repetida com regra clara, ela pode virar fluxo.

O Flow orquestra eventos entre as ferramentas que a empresa já usa (CRM, WhatsApp, e-mail,
pagamentos, agenda, formulários, APIs/webhooks). Dentro do ecossistema MOVA, ele é a **ponte
entre o MOVA Gestão** (gestão para marcenarias, em produção) **e o MOVA Connect** (contatos e
comunicação): Gestão registra, Flow decide, Connect comunica — e no sentido inverso, Connect
escuta, Flow decide, Gestão age. Gestão e Connect são as primeiras integrações, não o limite
do produto: o mesmo desenho serve para qualquer negócio.

> **Estado atual (15/12/2026), sem maquiagem:** os fluxos funcionam no navegador
> (dados no `localStorage` deste aparelho) e a **Ponte MOVA tem backend real no ar**
> no Cloudflare (`https://mova-flow-bridge.jotav031501.workers.dev`, Worker + D1,
> plano gratuito, ponte 0.15.1): recebe webhooks assinados, valida envelope,
> deduplica, bloqueia sem consentimento/base legal, roteia pelas regras, grava
> histórico e entrega ações ao destino configurado com retry.
> **Gestão e Connect de produção estão ligados:** o Connect recebe e registra
> `aguardando_envio` (envio real desligado, nenhuma mensagem sai) e mostra os
> avisos na tela "Avisos", só para o dono; o Gestão emite sozinho quando um
> orçamento interno é aprovado (fila + despacho em até 1 minuto) — provado com
> caso real em 15/12/2026. Falta validar o envio real do Connect (provedor,
> consentimento/base legal, descadastramento) antes de qualquer mensagem sair.
> Estado completo e regras em `PROMPT_PARA_OUTRAS_IAS.md`.
> Site: https://mova-flow.pages.dev/

## O que já funciona no navegador

- **Visão geral** — contadores de fluxos (ativos/total) e execuções (sucesso/falha), últimos
  fluxos e últimas execuções, a partir dos dados locais.
- **Fluxos** — listar, buscar, filtrar por área do negócio (Vendas, Atendimento, Financeiro,
  Operações, Marketing, Administrativo, Geral), criar, editar (nome, descrição, área, situação,
  entrada de exemplo e
  etapas), duplicar, excluir com confirmação, ativar/pausar. Editor de etapas com gatilho
  manual, definir valores, condição (se/senão, com valores para cada ramo) e finalizar;
  reordenar e remover etapas; validação do editor + validador do motor, com erros em linguagem
  simples. Alterações salvam automaticamente no navegador.
- **Executar** — entrada editável em formato `chave = valor` (números, `true`/`false` e texto
  são reconhecidos), execução real pelo motor local e resultado etapa por etapa.
- **Execuções** — histórico persistido localmente (até 200), detalhe com status, duração,
  etapas executadas, entrada, variáveis finais e erro; limpar histórico.
- **Ponte MOVA com backend no ar** — a ponte Gestão ↔ Flow ↔ Connect com backend real
  no Cloudflare (Worker + D1), pronta para Gestão e Connect plugarem:
  catálogo de eventos dos dois sentidos (orçamento aprovado/sem resposta, agendamento,
  pagamento, estoque mínimo, prazo vencendo; novo lead, resposta, aniversário, campanha,
  e-mail falhou; mais webhook genérico), regras de roteamento editáveis
  (evento → condição → ação de destino), caixa de eventos com simulação de recebimento,
  status/trilha (recebido → roteado → executado/ignorado/erro/rejeitado) e ação executada
  pelo motor de fluxos. Envelope de webhook validado, idempotência (duplicado não executa
  duas vezes), assinatura HMAC-SHA256 com janela anti-replay, fila de ações de saída com
  retry/backoff, tela de preparação (URLs não secretas, ambiente, saúde da conexão, teste
  simulado e checklist do que falta). A tela Ponte MOVA mostra saúde/eventos/caixa de
  saída reais do backend, ativação com chave criada no navegador, testes reais marcados
  e configuração de destinos/segredos (cifrados no servidor). Gestão e Connect
  de produção estão plugados (orçamento aprovado emite sozinho; Connect registra
  `aguardando_envio` e mostra na tela Avisos só para o dono); envio real desligado.
  Contrato em `docs/MOVA_BRIDGE_CONTRACT.md` e passo a passo para ligar de verdade em
  `docs/MOVA_BRIDGE_GO_LIVE.md`.
- **Aprovação humana** — etapa que pausa o fluxo em “aguardando aprovação”, mostrando título,
  mensagem e variáveis do momento, com botões Aprovar/Recusar na caixa de aprovações.
  Aprovar continua do ponto onde parou; recusar segue o ramo de recusa. Decisão registrada
  localmente (usuário deste navegador, quando, tempo aguardando).
- **Espera** — etapa que aguarda duração (minutos/horas/dias), dias úteis ou até um horário.
  O estado “aguardando até …” fica salvo e sobrevive a recarregar; ao vencer, retoma ao
  reabrir o app. Na demonstração local dá para avançar agora, com registro. Não há
  agendamento em servidor nesta versão.
- **Integrações** — tela honesta do que está planejado/não conectado: CRM e vendas,
  WhatsApp/e-mail/atendimento, pagamentos e financeiro, agenda/tarefas/formulários, APIs e
  webhooks genéricos, MOVA Gestão, MOVA Connect, MOVA ID, banco de dados, login e hospedagem —
  e o que cada conexão exige decidir.
- **Templates com aprovação/espera** — “Proposta sem resposta → espera 2 dias → aprovação →
  follow-up” e “Pagamento confirmado → aprovação → confirmação ao cliente” já vêm prontos
  para testar pausa, decisão e retomada.
- **App de edição com aba Automação** — abre em Fotos/editor; menu Fotos, Modelos, Automação e Mais. Automação agrupa Ponte MOVA, fluxos, execuções e integrações sem trocar backend/dados locais. Editor de fotos MOVESCOLAR na aba Fotos com layout pronto da referência do João: fundo creme, topo MOVESCOLAR / MÓVEIS SOB MEDIDA, foto grande, logo oficial laranja no canto inferior direito, título e cidade editáveis. Escolher/trocar foto, arrastar para enquadrar, zoom, formato vertical 1080×1350 ou quadrado 1080×1080 e baixar PNG. Tudo no navegador; a foto não é enviada nem publicada. Tipografia da aba Fotos em Montserrat: títulos 500, subtítulos/textos 400 e informações secundárias 300, inclusive no PNG exportado. Photo Studio (0.18.1): presets de tipografia/layout MOVESCOLAR clássico (proporção do criado-mudo) e MOVESCOLAR amplo (opção anterior), selecionáveis em Texto ou Modelos; ajustes, 7 filtros com intensidade e antes/depois, textos múltiplos arrastáveis, camadas com desfazer/refazer, recorte/rotação/espelhamento, 10 modelos editáveis e exportação 1080×1350, 1080×1080, 1080×1920 e 1920×1080 em PNG/JPG com qualidade ajustável; salvamento local do projeto.
- **Templates iniciais genéricos** (só na primeira abertura, editáveis e excluíveis, agrupados
  por área): [Vendas] novo lead → qualificação e follow-up; [Vendas] proposta sem resposta →
  lembrete; [Financeiro] pagamento confirmado → confirmação e próxima tarefa; [Operações]
  pedido aprovado → operação e aviso ao cliente; [Marketing] cliente inativo/aniversário →
  reativação; [Administrativo] tarefa ou prazo vencendo → alerta. São demonstrações locais com
  eventos simulados, sem conexão real com nenhum sistema.

O Flow **não substitui** as ferramentas da empresa nem duplica o que elas já fazem por dentro
(por exemplo, no MOVA Gestão orçamento aprovado já gera parcelas, agenda, projeto e materiais;
no MOVA Connect, a automação de e-mail é dele). O papel do Flow é orquestrar eventos **entre**
sistemas, equipes e canais, com regra visível e histórico de cada execução.

## Design (0.11.0)

Polimento visual guiado pelas skills de design do João — `design_ui_ux`,
`estilos_de_design_frontend`, `site_premium_animado` e `animacoes_gsap`:

- Base minimalista preto e branco da logo oficial do MOVA, com tokens de cor por papel,
  espaçamento, raio, sombra e movimento em `src/styles.css`; um estilo base e acento contido,
  sem misturar linguagens nem usar o laranja do MOVA Gestão.
- Estados completos (normal, hover, foco visível, pressionado, desabilitado, vazio,
  sucesso/alerta/erro), alvos de toque de pelo menos 44px, contraste reforçado nos textos
  secundários e selos, e campos com fonte de 16px no celular para não dar zoom no iOS.
- Movimento com função em CSS, sem biblioteca nova: transição curta ao trocar de tela,
  entrada suave e escalonada dos primeiros cards, microinteração de botão/card e linha de
  fluxo finita no diagrama Gestão → Flow → Connect / Connect → Flow → Gestão, animando só
  `transform`/`opacity`. As skills reservam GSAP para timeline complexa ou scroll
  sincronizado, que este app de trabalho não tem; `prefers-reduced-motion` desliga o
  deslocamento e mostra o estado final.
- Responsivo pensado para o celular: navegação horizontal com encaixe, grades sem rolagem
  lateral, ações e campos em largura total quando ajuda o toque.


## Versão mobile + PWA (0.12.0)

Versão mobile de verdade, pensada para o iPhone, sem virar app de loja:

- **Barra inferior fixa** com as cinco seções (Início, Fluxos, Ponte, Execuções,
  Integrações), ícones e rótulos, alvos de toque de 56px+, seção ativa marcada e respeito
  à área segura do iPhone (`safe-area-inset`). Nenhuma funcionalidade do desktop some.
- **Telas mobile-first**: coluna única legível em 360–430px, ações principais em largura
  total ou em grade de dois botões ao alcance do polegar, editor de fluxo e de regras da
  ponte com campos de 16px (sem zoom automático no iOS), ações finais do editor grudadas
  acima da barra inferior, Ponte MOVA em coluna vertical (Gestão ↓ Flow ↓ Connect) e
  listas/tabelas sem rolagem horizontal. A marca MOVA nunca gira — só a seta de direção
  do evento aponta para baixo.
- **PWA instalável**: `public/manifest.webmanifest` (nome MOVA Flow, `display: standalone`,
  tema preto e branco, ícones a partir da logo oficial exata), meta tags Apple
  (`apple-mobile-web-app-capable`, título, barra de status, `apple-touch-icon`) e
  `public/sw.js`, service worker simples registrado só no build de produção. Navegação é
  rede-primeiro (cache só como reserva offline, para ninguém ficar preso em versão velha);
  estáticos do próprio site usam cache com revalidação. Só GET da mesma origem; dados do
  usuário continuam no `localStorage`, fora do cache.

**Para instalar no iPhone** (depois que houver hospedagem HTTPS — hoje ainda **não está
publicado**): abrir o endereço no Safari → Compartilhar → “Adicionar à Tela de Início”.
Aí o Flow abre em tela cheia, com a logo oficial, e funciona offline com os dados locais
depois da primeira visita. Sem hospedagem, dá para testar no computador com
`npm run build && npm run preview` e abrir pelo celular na mesma rede, mas a instalação
na tela de início e o offline completo exigem o endereço HTTPS publicado.

## Publicação (GitHub Pages)

O site é publicado pelo GitHub Actions (`.github/workflows/deploy-pages.yml`): em push na
`main`, instala dependências, roda typecheck/testes, gera o build e publica o `dist/` no
GitHub Pages, em `https://movasistems-1579.github.io/mova-flow/`. A base do Vite é relativa
(`./`), então assets, logo, manifest e service worker funcionam nesse subcaminho e também
localmente. Se o Pages ainda não estiver ativado no repositório, o clique que falta é:
**Settings → Pages → Build and deployment → Source: GitHub Actions**. Publicar o site
estático não conecta backend nem produção de Gestão/Connect: continua tudo local/simulado
no navegador de quem abre.

## Executar localmente

Requisitos: Node.js 20.19+ (ou LTS compatível) e npm.

```bash
npm install
npm run dev
```

Abra o endereço que o Vite mostrar (normalmente `http://localhost:5173`).
Não é preciso `.env` para usar a versão local. Não use credenciais de produção.

## Verificações

```bash
npm run typecheck   # TypeScript
npm test            # Vitest: validador + modelo do editor (src/**/*.test.ts)
npm run test:engine # testes do motor/fila com o runner nativo do Node (tests/*.test.mjs)
npm run build       # tsc + vite build (gera dist/)
npm run preview     # serve o build localmente
```

Verificado em 15/12/2026 neste ambiente: `npm install` concluiu (96 pacotes, gerou
`package-lock.json`), typecheck, testes e build executados — veja o relatório da entrega para os
números exatos.

## Arquitetura desta versão

- React 19 + TypeScript + Vite 6, sem biblioteca de UI nem roteador: navegação por estado entre
  Visão geral, Fluxos, Ponte MOVA, Integrações e Execuções.
- `src/features/bridge/bridgeModel.ts` — modelo tipado da ponte: fontes/destinos
  (`gestao`, `connect`, `generic`), catálogo de eventos e ações, regras de roteamento com
  condição simples e processamento simulado usando o motor de fluxos. Sem nenhuma chamada externa.
- `src/features/bridge/bridgeTransport.ts` — transporte da ponte preparada: envelope
  validado, idempotência, assinatura HMAC, fila de saída com retry, adaptadores
  (simulado padrão; HTTP atrás de interface) e saúde da conexão/checklist.
- Motor com pausa/retomada: aprovação humana e espera são nós do motor
  (`approval`/`wait` em `executeWorkflow.ts`); o estado pausado é persistido na execução
  e retomado inclusive depois de recarregar a página.
- Motor existente reaproveitado sem reescrita: `src/features/workflows/validateWorkflow.ts` e
  `executeWorkflow.ts` (`manual_trigger`, `set_values`, `condition`, `finish`). Não executa código
  arbitrário nem chama serviços externos.
- `src/features/workflows/editorModel.ts` — modelo do editor: uma condição vira condição +
  definir valores (sim) + definir valores (não) na definição do motor; leitura de `chave = valor`;
  fluxos de exemplo.
- `src/lib/localStore.ts` — persistência em `localStorage`
  (`mova-flow:v1:workflows`, `mova-flow:v1:executions`, `mova-flow:v1:bridge-rules`,
  `mova-flow:v1:bridge-events`, `mova-flow:v1:bridge-outbound-queue`,
  `mova-flow:v1:bridge-config`); exemplos só na primeira abertura. Configuração da ponte
  guardada aqui é só URL/ambiente/workspace — segredo nunca fica no navegador.
- `database/migrations/` e `docs/` — referência e especificações; **SQL não aplicado**.

## O que ainda depende de decisão (backend/integração)

Nada disto foi feito nesta versão, de propósito:

1. **Banco de dados** — Neon (projeto/branch exclusivos, teto de custo) ou Supabase, como nos
   outros produtos; aplicar SQL somente com RLS e políticas de autorização revisadas
   (`docs/SECURITY_REVIEW_GATE.md`, `docs/BRANCH_SETUP_CHECKLIST.md`).
2. **MOVA ID / auth** — login compartilhado proposto, permissões por produto e isolamento de dados.
3. **APIs de integração** — como cada sistema (CRM, pagamentos, agenda, formulários, Gestão,
   Connect) avisa eventos por webhook/API, autenticação entre serviços, idempotência e registro
   de execuções no servidor. Para a ponte Gestão↔Connect, o desenho proposto e o checklist do
   que cada produto precisa expor estão em `docs/MOVA_BRIDGE_CONTRACT.md` — nenhuma dessas APIs
   existe ainda.
4. **Envio real** — e-mail/WhatsApp com provedor definido, consentimento, LGPD e descadastramento;
   se o canal for o MOVA Connect, a automação de envio dele ainda precisa ser validada em produção.
5. **Hospedagem e domínio** — Cloudflare Pages ou outra; publicar só após testar, sem custo pago
   sem aprovação.

## Segurança

Não há credenciais no repositório. Os dados locais ficam no navegador de quem usa; limpar os dados
do site apaga fluxos e histórico. Não aplique o SQL até concluir RLS e políticas de autorização.

## Logo oficial

A identidade do app usa exatamente a marca oficial enviada pelo João: é a logo do **MOVA**
(preto e branco, M e O à esquerda, triângulo sólido apontando para a esquerda com o ponto
acima à direita, V embaixo à direita) com “FLOW” espaçado embaixo como nome do produto.
Sem redesenho, sem recriação em SVG/CSS, sem girar, espelhar ou distorcer: apenas recorte
das margens vazias e redimensionamento proporcional da imagem oficial. Ela aparece na
sidebar, no nó do Flow na Ponte MOVA e como favicon/ícone. Arquivos:
`public/mova-flow-logo.svg` (logo completa) e `public/mova-flow-icon.svg` (versão quadrada
para ícone) — contêineres SVG com a imagem oficial embutida, para o asset viajar junto com
o código no repositório. As setas `→` do diagrama da Ponte indicam a direção do evento e
não fazem parte da marca.


## Ícone na Tela de Início

O ícone de instalação usa PNG da logo oficial exata do MOVA (`apple-touch-icon.png` 180×180 para iOS, `icon-192.png` e `icon-512.png` no manifest, `icon-maskable-512.png` para máscara), porque o iOS não aceita SVG como apple-touch-icon. Só recorte de margem vazia e redimensionamento proporcional com fundo branco, sem girar, espelhar ou redesenhar a marca.

## Pacote crítico Flow/Ponte (15/12/2026)

Site v0.18.1 republicado via Cloudflare Pages Direct Upload (push no GitHub
não faz auto-deploy), com ícones PNG regeneráveis (`npm run icons`, a partir
da logo oficial), CI sem deploy (`.github/workflows/ci.yml`) e Ponte 0.15.1
versionável em `worker/`. A Ponte **não foi redeployada**: bindings conferidos
na conta, mas o código publicado diverge do local e
`PROD_DESTINATION_URL_GESTAO` é secret em produção — reconciliar antes de
redeployar, preservando D1/secrets/bindings/cron/claim/destinos. Detalhe em
`docs/PACOTE_CRITICO_FLOW_DEV.md`. PNG binário não entra no snapshot do
GitHub (limitação do conector): ícones vivem em `public/` local, no ZIP e no
site publicado. Envio real continua desligado; Connect/Gestão não tocados.

> CI: arquivos em `.github/workflows/` estão no ZIP/local; push recusado
> com 403 por falta de permissão de workflows do app do GitHub — liberar a
> permissão ou subir manualmente para ativar. Sem isso, a CI não roda.

> **Missão 4 (15/12/2026, não publicada):** site candidato 0.20.0-dev +
> Ponte candidata 0.18.0-dev na branch
> `feature/flow-origem-explicita-multiworkspace` (empilhada no PR #5) —
> origem explícita do envelope (id livre, sem prefixo `gestao_`), fixture
> compartilhada v2, integrações/credenciais/anti-escalação/revogação/
> persistência íntegra no multiworkspace dev. Detalhe em
> `docs/MISSAO4_FLOW_ORIGEM_MULTIWORKSPACE.md`. Produção 0.18.1/0.15.1 intacta.
>
> **Missão 3 (15/12/2026, não publicada):** site candidato 0.19.0-dev +
> Ponte candidata 0.17.0-dev na branch `feature/flow-multiworkspace`
> (empilhada no PR #3; PR #4 reconciliado nela) — workspaces genéricos
> isolados, fluxos/condições/ações, histórico/reexecução, webhooks HMAC,
> conectores por referência, permissões e limites de plano em dev local.
> Detalhe em `docs/MISSAO3_FLOW_MULTIWORKSPACE.md`. Produção 0.18.1/0.15.1 intacta.
>
> **Branch de finalização (15/12/2026, não publicada):** site candidato
> 0.18.3-dev + Ponte candidata 0.16.1-dev (P1, branch; produção 0.18.1/0.15.1 intacta) — claim atômico, minimização,
> LGPD base legal+finalidade, workspace/allowlist, retenção configurável,
> health mínimo, ErrorBoundary, headers/cache, Vite/Vitest atualizados e
> CI com lint/`npm audit` sem deploy. Produção segue site 0.18.1 e Ponte
> 0.15.1; Ponte não redeployar sem reconciliar byte a byte. Detalhe em
> `docs/FINALIZACAO_FLOW_PONTE_2026-12-15.md`.
