# MOVA Flow | 0.8.1 — site funcional local

Camada de automação/orquestração do ecossistema MOVA: **quando algo acontece, faça outra coisa**.
O Flow fica entre o **MOVA Gestão** (gestão da marcenaria: orçamentos, financeiro, projetos,
estoque, agenda), o **MOVA Connect** (contatos, relacionamento e comunicação automatizada) e
serviços externos — com gatilhos, condições, etapas e histórico de execuções.

> **Estado atual, sem maquiagem:** esta versão funciona 100% no navegador, com dados salvos no
> `localStorage` deste aparelho. Gestão, Connect, banco de dados, login (MOVA ID) e hospedagem
> ainda **não** estão conectados. Os fluxos de exemplo simulam eventos dos outros produtos;
> nenhuma mensagem é enviada e nenhum dado de produção é tocado.

## O que já funciona no navegador

- **Visão geral** — contadores de fluxos (ativos/total) e execuções (sucesso/falha), últimos
  fluxos e últimas execuções, a partir dos dados locais.
- **Fluxos** — listar, buscar, criar, editar (nome, descrição, situação, entrada de exemplo e
  etapas), duplicar, excluir com confirmação, ativar/pausar. Editor de etapas com gatilho
  manual, definir valores, condição (se/senão, com valores para cada ramo) e finalizar;
  reordenar e remover etapas; validação do editor + validador do motor, com erros em linguagem
  simples. Alterações salvam automaticamente no navegador.
- **Executar** — entrada editável em formato `chave = valor` (números, `true`/`false` e texto
  são reconhecidos), execução real pelo motor local e resultado etapa por etapa.
- **Execuções** — histórico persistido localmente (até 200), detalhe com status, duração,
  etapas executadas, entrada, variáveis finais e erro; limpar histórico.
- **Integrações** — tela honesta do que está planejado/não conectado (Gestão, Connect, MOVA ID,
  Neon, auth, WhatsApp/Instagram/e-mail, APIs/webhooks, hospedagem) e do que cada conexão exige.
- **Exemplos iniciais** (só na primeira abertura, editáveis e excluíveis):
  orçamento aprovado no Gestão → follow-up no Connect; lead no Connect → tarefa/orçamento no
  Gestão; prazo vencendo no Gestão → alerta ao cliente; estoque mínimo/preço do MDF → alerta de
  compras; resumo diário com contas vencendo e orçamentos sem resposta. São demonstrações locais
  com eventos simulados, sem conexão real com Gestão ou Connect.

O Flow **não duplica** o que os outros produtos já fazem: no Gestão, orçamento aprovado já gera
parcelas, agenda, projeto e lista de materiais; no Connect, a automação de e-mail é dele. O papel
do Flow é orquestrar eventos **entre** produtos e serviços.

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
  Visão geral, Fluxos, Integrações e Execuções.
- Motor existente reaproveitado sem reescrita: `src/features/workflows/validateWorkflow.ts` e
  `executeWorkflow.ts` (`manual_trigger`, `set_values`, `condition`, `finish`). Não executa código
  arbitrário nem chama serviços externos.
- `src/features/workflows/editorModel.ts` — modelo do editor: uma condição vira condição +
  definir valores (sim) + definir valores (não) na definição do motor; leitura de `chave = valor`;
  fluxos de exemplo.
- `src/lib/localStore.ts` — persistência em `localStorage`
  (`mova-flow:v1:workflows`, `mova-flow:v1:executions`); exemplos só na primeira abertura.
- `database/migrations/` e `docs/` — referência e especificações; **SQL não aplicado**.

## O que ainda depende de decisão (backend/integração)

Nada disto foi feito nesta versão, de propósito:

1. **Banco de dados** — Neon (projeto/branch exclusivos, teto de custo) ou Supabase, como nos
   outros produtos; aplicar SQL somente com RLS e políticas de autorização revisadas
   (`docs/SECURITY_REVIEW_GATE.md`, `docs/BRANCH_SETUP_CHECKLIST.md`).
2. **MOVA ID / auth** — login compartilhado proposto, permissões por produto e isolamento de dados.
3. **APIs de integração** — como Gestão e Connect avisam eventos (webhook/API), autenticação
   entre produtos, idempotência e registro de execuções no servidor.
4. **Envio real** — e-mail/WhatsApp pelo Connect, com LGPD e descadastramento; automação de envio
   do Connect ainda não validada em produção.
5. **Hospedagem e domínio** — Cloudflare Pages ou outra; publicar só após testar, sem custo pago
   sem aprovação.

## Segurança

Não há credenciais no repositório. Os dados locais ficam no navegador de quem usa; limpar os dados
do site apaga fluxos e histórico. Não aplique o SQL até concluir RLS e políticas de autorização.
