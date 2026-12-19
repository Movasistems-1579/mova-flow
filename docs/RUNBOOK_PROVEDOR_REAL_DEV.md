# Runbook — ligar o provedor real do MOVA Flow (dev separado)

Preparação da Missão 10 (16/12/2026). **Nada disto foi executado ainda:**
nenhum projeto externo criado, nenhuma credencial pedida ou usada, produção
e Ponte 0.15.1 intocadas. Executar só com autorização específica de João,
passo a passo, conferindo conta/projeto antes de cada escrita.

## Decisão base
Supabase Auth + Postgres/RLS num **projeto dev separado** (nunca o projeto
MOVESCOLAR de produção), cadastro fechado por convite, adaptador em
`src/features/auth/supabaseProvider.ts` atrás da fronteira `VerifiedIdentity`
(trocar pelo futuro MOVA ID = trocar o adaptador, não as telas).

## Checklist agrupado (uma rodada, nesta ordem)
1. **Criar projeto dev** na conta Supabase de João: nome ex. `mova-flow-dev`,
   região `sa-east-1` (São Paulo, mesma do projeto atual), plano gratuito.
   Confirmar limites/custos do plano gratuito na tela antes de confirmar —
   se pedir cartão ou cobrança, parar e avisar João.
2. **Auth → desligar cadastro público** ("Allow new users to sign up" = off).
   Cadastro só por convite do app; `FLOW_PUBLIC_SIGNUP=false`.
3. **URLs de redirect**: Site URL = URL dev/staging do Flow;
   Redirect URLs = `http://localhost:5173/**` (dev local) e a URL de
   staging quando existir. Nunca URL de produção nesta fase.
4. **Templates de e-mail** (confirmar conta, convite, reset): texto em
   português, marca MOVA, link apontando para a URL dev/staging acima.
   Remetente padrão do Supabase serve para teste; domínio próprio é
   decisão posterior (custo/DNS), não bloquear o dev.
5. **Schema/RLS só no dev**: aplicar `database/migrations/0001_initial_schema.sql`
   e depois `0002_missao10_identidade_rls_dev.sql` no SQL editor do projeto
   **dev**, conferindo o nome do projeto na tela antes de rodar. Revisar
   policies e testar com dois usuários fictícios (Alfa/Beta) antes de
   qualquer dado real. Nunca aplicar no projeto MOVESCOLAR de produção.
6. **Chaves pelo fluxo seguro** (nunca chat, nunca commit, nunca foto):
   - URL do projeto + chave anon/publishable → `.env.local`
     (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_FLOW_APP_URL`,
     `MOVA_FLOW_ENV=dev`, `FLOW_PUBLIC_SIGNUP=false`).
   - Chave service_role/secret → só cofre do servidor/Worker
     (`SUPABASE_SERVICE_ROLE_KEY`), sem prefixo `VITE_`.
   - `FLOW_BRIDGE_SESSION_SECRET` (≥32 caracteres) → só servidor/Ponte.
   `parseProviderConfig` recusa produção, cadastro público ligado,
   service_role no navegador e segredo com prefixo `VITE_`.
7. **Bootstrap do primeiro dono**: criar o usuário de João pelo painel do
   projeto dev (Auth → Add user, e-mail confirmado), criar a empresa dele
   vazia e o vínculo `owner` via SQL/servidor — MOVESCOLAR/JCS só no
   ambiente dele, cliente novo sempre vazio. Sem senha em chat.
8. **Convite de teste**: dono convida e-mail de teste → pessoa verifica
   e-mail → aceita → entra como editor → dono rebaixa/remove → sessão cai.
   Repetir o isolamento Alfa/Beta/Gama da Etapa 6 contra o provedor real.
9. **Sessão da Ponte**: servidor do app valida o access_token no provedor,
   lê papel/empresa do vínculo e emite a sessão curta assinada
   (`issueBridgeSession`); a Ponte candidata valida com
   `verifyBridgeSession`. Cliente nunca escolhe papel/empresa.

## Backup/rollback
- Antes de aplicar schema: exportar o estado do projeto dev (SQL dump pelo
  painel/CLI) — projeto novo e vazio, rollback = apagar o projeto dev.
- O app publicado (0.18.1) e a Ponte 0.15.1 não mudam nesta ligação;
  rollback do dev não toca produção em nenhum cenário.
- Guardar fora do repositório: nome do projeto dev, região e data de
  criação (sem chaves) no checkpoint da missão.

## Critérios de aceite (antes de pensar em publicar)
- [ ] Cadastro público recusado pelo provedor e pela configuração do app
- [ ] Login só com e-mail verificado; convite vinculado, expira, uso único
- [ ] Alfa/Beta/Gama isolados no banco real (RLS) e na Ponte candidata
- [ ] Papel/empresa sempre do vínculo; claim editável não eleva acesso
- [ ] Sessão revogada/expirada recusada no app e na Ponte
- [ ] E2E em navegador + tamanho de iPhone + iPhone físico + CI remoto
- [ ] Ponte candidata reconciliada com a publicada 0.15.1 (Missão 9)
- [ ] Custos/limites gratuitos confirmados por escrito; R$ 0 mantido

## Custos a confirmar antes de qualquer cobrança
Plano gratuito do Supabase tem limites (projetos, banco, usuários ativos,
e-mails por hora) e projeto gratuito pode pausar por inatividade — confirmar
os números vigentes na tela de criação e registrar no checkpoint. Se o dev
precisar de plano pago, parar e pedir decisão de João; nada é contratado
automaticamente.

## Registro de execução — 16/12/2026 (bloqueado no passo 1)
Tentativa autorizada de criar `mova-flow-dev` em `sa-east-1` via
Management API retornou **HTTP 403 Forbidden**; releitura confirmou que
nenhum projeto foi criado e MOVESCOLAR/produção ficou intocado (R$ 0).
Causa provável: token sem `organization_projects_create`. Liberar no
painel (Account → Access Tokens): Projects Write + Auth Write +
Database Write + Secrets Read na organização, pelo fluxo seguro, e
reexecutar este runbook do passo 1. Detalhe:
`../../RELATORIO_PROVEDOR_REAL_DEV_LIGADO.md`.
