# Kit de ligação da Ponte MOVA — MOVA Gestão

> **Estado em 15/12/2026: kit pronto para aplicar, nada aplicado ainda.**
> O MOVA Gestão está em produção (Cloudflare Pages + Supabase, MOVESCOLAR e
> JCS Móveis), mas o código dele **não está acessível** pelo GitHub conectado,
> então nenhum trecho deste documento foi inserido, testado ou ligado no
> Gestão. Não afirmamos que o Gestão já emite eventos ou recebe ações —
> ele **não** faz isso hoje, pelo que consta. Este kit é o que colar quando
> houver acesso ao código/ambiente dev do Gestão.
>
> Referências: contrato em `docs/MOVA_BRIDGE_CONTRACT.md`, ordem de ativação
> em `docs/MOVA_BRIDGE_GO_LIVE.md`. Backend da ponte em implementação no
> Cloudflare: Worker `mova-flow-bridge` (URL esperada
> `https://mova-flow-bridge.jotav031501.workers.dev`), D1, custo alvo R$ 0
> (plano gratuito), começando em dev/teste.

## 0. O que falta para aplicar (acesso)

Sem isto, o kit fica só no papel:

- [ ] Acesso ao repositório/código do MOVA Gestão (hoje não acessível pelo
      GitHub conectado) **ou** alguém com esse acesso para colar os trechos.
- [ ] Ambiente **dev separado da produção** do Gestão (projeto Supabase dev +
      deploy dev no Pages), com backup/restauração verificados. Produção
      (MOVESCOLAR/JCS) não é ambiente de teste.
- [ ] Acesso para criar secrets no ambiente dev (Supabase Edge Functions
      secrets / cofre) e, depois, os de produção — valores nunca no repo,
      nunca no chat, nunca no frontend.
- [ ] Confirmar com quem implementa o Worker `mova-flow-bridge`: URL final,
      nome/valor dos segredos por sentido (ver §2) e formato exato da
      resposta dos endpoints, antes de ligar qualquer sentido real.

## 1. Para onde o Gestão fala e de onde ele ouve

```text
Gestão ── POST /webhooks/gestao ──▶ Worker mova-flow-bridge (Flow)
Gestão ◀── POST {baseUrlDoGestao}/bridge/actions ── Worker (ações do Flow)
```

Endpoints do Worker relevantes para o Gestão:

| Método e rota | Uso pelo Gestão |
|---|---|
| `POST /webhooks/gestao` | Emitir os 6 eventos (§3), envelope v1 assinado |
| `GET /health` | Conferir se a ponte está no ar (sem segredo no corpo) |
| `GET /events`, `GET /outbox`, `POST /outbox/:id/retry` | Diagnóstico/retry da fila — uso operacional do Flow, não do Gestão em runtime |

Ações do Flow chegam em `POST {baseUrl}/bridge/actions`, onde `baseUrl` é a
URL base do Gestão configurada no Worker (dev primeiro). Se o receptor for
uma Supabase Edge Function chamada, por exemplo, `mova-bridge`, a base fica
`https://<projeto-dev>.supabase.co/functions/v1/mova-bridge` e a rota final
`.../mova-bridge/bridge/actions` — a função precisa tratar o sufixo
`/bridge/actions` (ver §5). Se um dia houver um Worker/Pages Function na
frente, a base é o domínio dev do Gestão e a rota é `/bridge/actions`.

## 2. Variáveis de ambiente (só nomes — valores só no cofre/ambiente)

No lado do Gestão (secrets da Edge Function / ambiente do servidor, **nunca**
variável `VITE_*`, nunca no frontend):

```text
MOVA_BRIDGE_ENABLED=false
MOVA_BRIDGE_ENVIRONMENT=dev
MOVA_FLOW_BRIDGE_URL=https://mova-flow-bridge.jotav031501.workers.dev
MOVA_BRIDGE_WORKSPACE_ID=
MOVA_BRIDGE_GESTAO_WEBHOOK_SECRET=
MOVA_BRIDGE_FLOW_TO_GESTAO_SECRET=
```

- `MOVA_BRIDGE_GESTAO_WEBHOOK_SECRET`: assina os eventos Gestão → Flow.
  O mesmo valor precisa estar configurado no Worker para verificar.
- `MOVA_BRIDGE_FLOW_TO_GESTAO_SECRET`: verifica as ações Flow → Gestão.
  Confirmar com o backend se ele usa um segredo por sentido (recomendado)
  ou um único segredo por par; se for único, os dois nomes recebem o mesmo
  valor no cofre — o código abaixo não muda.
- `MOVA_BRIDGE_WORKSPACE_ID`: identificador da empresa/workspace no Gestão
  (uma por empresa; MOVESCOLAR e JCS não compartilham workspace nem segredo
  de produção sem decisão explícita).
- `MOVA_BRIDGE_ENABLED=false` é o botão de desligar: com `false`, nada é
  emitido e ações recebidas respondem `503` sem efeito — sem derrubar o
  Gestão.
- Segredos de dev e de produção são **diferentes**, criados no cofre de cada
  ambiente, com rotação planejada. Nenhum valor real neste documento.

## 3. Eventos que o Gestão emite (6)

Envelope v1 (igual para todos):

```json
{
  "version": 1,
  "id": "evt_<uuid-ou-ulid>",
  "type": "orcamento.aprovado",
  "source": "gestao",
  "workspaceId": "<workspace-da-empresa>",
  "occurredAt": "2026-12-15T12:00:00-03:00",
  "data": { },
  "simulated": false
}
```

| `type` | Quando emitir | `data` mínimo (exemplo sem dado real) |
|---|---|---|
| `orcamento.aprovado` | Cliente aprovou (link/assinatura), após gravar a aprovação | `cliente`, `orcamento`, `valor`, `canal_aprovacao`, `contato_id` |
| `orcamento.sem_resposta` | Varredura diária: enviado há N dias sem retorno (1x por orçamento por janela) | `cliente`, `orcamento`, `dias_sem_resposta`, `valor`, `contato_id` |
| `agendamento.criado` | Visita/medição/entrega/instalação criada na agenda | `cliente`, `tipo`, `data`, `turno`, `bairro`, `contato_id` |
| `pagamento.confirmado` | Parcela/pagamento baixado no financeiro | `cliente`, `valor`, `forma_pagamento`, `parcela`, `contato_id` |
| `estoque.minimo` | Material atingiu o mínimo ou preço subiu (sem repetir a cada leitura) | `material`, `estoque_atual`, `estoque_minimo`, `preco_subiu` |
| `prazo.vencendo` | Conta/tarefa/projeto/entrega a N dias do vencimento | `titulo`, `dias_restantes`, `responsavel` |

Regras de payload (LGPD e minimização):

- Mandar só o necessário para a regra do Flow decidir: identificador do
  contato e, quando a regra precisa, nome. **Não** mandar CPF, endereço
  completo, dados bancários, folha/RH ou a base de clientes.
- `valor` financeiro só nos eventos em que a regra usa valor
  (`orcamento.*`, `pagamento.confirmado`); não copiar o financeiro do
  Gestão para o Connect via ponte.
- `id` é a chave de idempotência: **o mesmo fato reenviado usa o mesmo
  `id`** (retry não duplica); fato novo, `id` novo. Gerar o `id` uma vez e
  guardá-lo junto do registro de saída (§4.2) antes de enviar.
- Eventos de varredura (`orcamento.sem_resposta`, `estoque.minimo`,
  `prazo.vencendo`) precisam de trava de "já avisei" no Gestão (ex.: campo
  `bridge_notified_at` por registro/janela), senão cada varredura vira spam
  de eventos novos com `id` novo — idempotência não salva isso.

## 4. Emitir eventos — trechos prontos

### 4.1 Assinatura e envio (TypeScript / fetch, Web Crypto)

Compatível com Supabase Edge Function (Deno) e Cloudflare Worker. Assinatura:
headers `x-mova-timestamp` (segundos Unix) e
`x-mova-signature: sha256=<hex do HMAC-SHA256 de "<timestamp>.<corpoBruto>">`.
O corpo assinado tem que ser **exatamente** o corpo enviado — serializar uma
vez e reusar a string.

```ts
// movaBridgeEmit.ts — roda SÓ no servidor (Edge Function). Nunca no frontend.
const env = (name: string) => Deno.env.get(name) ?? "";

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type GestaoEventType =
  | "orcamento.aprovado" | "orcamento.sem_resposta" | "agendamento.criado"
  | "pagamento.confirmado" | "estoque.minimo" | "prazo.vencendo";

export async function emitGestaoEvent(input: {
  id: string;                       // gerado 1x e guardado no outbox (§4.2)
  type: GestaoEventType;
  data: Record<string, unknown>;    // mínimo necessário, sem dado sensível
  test?: boolean;                   // true só em dev/teste
}): Promise<{ ok: boolean; status: number; duplicate?: boolean }> {
  if (env("MOVA_BRIDGE_ENABLED") !== "true") return { ok: false, status: 0 };

  const envelope = {
    version: 1,
    id: input.id,
    type: input.type,
    source: "gestao",
    workspaceId: env("MOVA_BRIDGE_WORKSPACE_ID"),
    occurredAt: new Date().toISOString(),
    data: input.test ? { ...input.data, test: true } : input.data,
    simulated: input.test === true,
  };
  const rawBody = JSON.stringify(envelope);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = `sha256=${await hmacHex(
    env("MOVA_BRIDGE_GESTAO_WEBHOOK_SECRET"), `${timestamp}.${rawBody}`,
  )}`;

  const res = await fetch(`${env("MOVA_FLOW_BRIDGE_URL")}/webhooks/gestao`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-mova-timestamp": timestamp,
      "x-mova-signature": signature,
      ...(input.test ? { "x-mova-test": "1" } : {}),
    },
    body: rawBody,
  });
  const body = await res.json().catch(() => ({}));
  // 2xx = aceito (inclusive duplicado já registrado). 4xx = corrigir payload,
  // não retentar cego. 429/5xx/rede = retentar com backoff e o MESMO id.
  return { ok: res.ok, status: res.status, duplicate: body?.duplicate === true };
}
```

Modo teste: header `x-mova-test: 1` + `Authorization: Bearer <chave de acesso>` **e** `data.test=true`/`simulated=true`
no envelope. Em produção, nunca enviar modo teste com dado real, e evento de
teste não pode gerar efeito real no destino.

Chamada de exemplo (dados fictícios), no ponto em que a aprovação já foi
gravada — nunca antes de gravar, senão a ponte avisa um fato que pode não
existir:

```ts
await emitGestaoEvent({
  id: outboxRow.id, // ver §4.2
  type: "orcamento.aprovado",
  data: {
    cliente: "Maria Silva", orcamento: "ORC-1042", valor: 8500,
    canal_aprovacao: "link", contato_id: "contato_456",
  },
});
```

### 4.2 Outbox no Supabase (recomendado — não perder evento)

Emitir direto no meio da transação do orçamento acopla o Gestão à ponte:
se o Worker cair, ou o orçamento falha junto, ou o evento some. Padrão
seguro: gravar a intenção numa tabela `bridge_outbox` na mesma transação do
fato e um despachante (Edge Function agendada via `pg_cron` ou chamada após
gravar) envia com retry. SQL de referência para o projeto **dev** primeiro,
com RLS ligada e sem acesso de `anon`/`authenticated` (só `service_role` no
servidor):

```sql
create table if not exists public.bridge_outbox (
  id text primary key,              -- evt_<uuid>, chave de idempotência
  type text not null,
  workspace_id text not null,
  data jsonb not null,
  status text not null default 'pending',  -- pending|sent|failed
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.bridge_outbox enable row level security;
-- Sem policies para anon/authenticated: só service_role (servidor) acessa.
```

Despachante (resumo): selecionar `pending` com `attempts < 5`, chamar
`emitGestaoEvent` com o `id` gravado, marcar `sent` em 2xx; em 429/5xx/rede,
incrementar `attempts` e reagendar com backoff (ex.: 1min, 5min, 15min,
1h); em 4xx de validação, marcar `failed` com o motivo (corrigir payload,
não retentar). Log sem segredo e sem payload sensível.

Alternativa mínima sem tabela (só para o primeiro teste em dev): chamar
`emitGestaoEvent` logo após gravar o fato, com `id` gerado na hora e
`try/catch` que **não** derruba a operação do Gestão. Aceitável para provar
o caminho em dev; não é o desenho de produção.

## 5. Receber ações — `POST /bridge/actions`

Ações que o Flow pode pedir ao Gestão (contrato §3.2):

| `type` | Efeito no Gestão | `data` esperado (exemplo) |
|---|---|---|
| `gestao.criar_tarefa` | Criar tarefa interna | `titulo`, `responsavel`, `prioridade` |
| `gestao.criar_orcamento_rascunho` | Abrir orçamento em rascunho a partir de lead | `origem`, `status: "rascunho"`, `responsavel`, `contato_id` |
| `gestao.registrar_evento_agenda` | Criar evento na agenda | `tipo`, `turno`, `responsavel`, `contato_id` |
| `gestao.atualizar_status` | Atualizar status de registro | `novo_status`, `origem`, `contato_id` |

Envelope da ação recebido:

```json
{
  "id": "act_<uuid-ou-ulid>",
  "type": "gestao.criar_tarefa",
  "workspaceId": "<workspace-da-empresa>",
  "causedByEventId": "evt_<id-do-evento-que-causou>",
  "ruleId": "regra_789",
  "data": { "titulo": "Retornar cliente", "responsavel": "vendas", "prioridade": "alta" },
  "simulated": false
}
```

Obrigatório no receptor:

1. **Verificar assinatura** com `MOVA_BRIDGE_FLOW_TO_GESTAO_SECRET`, mesmos
   headers `x-mova-timestamp`/`x-mova-signature`, janela anti-replay de
   300s, comparação em tempo constante. Assinatura inválida ou timestamp
   velho → `401`, sem efeito.
2. **Validar** método/rota, JSON, `type` dentro da lista acima,
   `workspaceId` igual ao workspace desta instalação e campos mínimos de
   `data` por tipo. Inválido → `400`/`422` com erro estruturado, sem efeito
   e sem retry cego do outro lado.
3. **Idempotência**: tabela `bridge_inbox` com `id` da ação como chave
   primária. Se o `id` já existe, responder `200 { ok: true, duplicate:
   true, remoteId: <id já criado> }` **sem executar de novo**. Gravar a
   linha antes/junto do efeito, na mesma transação quando possível.
4. **Permissões/escopo**: a ponte age com escopo mínimo de integração, não
   como Administrador disfarçado. Só os 4 tipos acima; nada de RH/folha,
   nada de apagar registro, nada de baixar pagamento. `responsavel` precisa
   existir e ter perfil compatível (Administrador/Supervisor/Funcionário)
   naquela empresa; empresa/workspace divergente → `403`.
5. **Modo teste**: se `simulated: true`, `data.test === true` ou header
   `x-mova-test: 1` + `Authorization: Bearer <chave de acesso>`, validar tudo e responder `202 { ok: true, simulated:
   true }` **sem criar tarefa/orçamento/agenda de verdade**.
6. **Resposta**: sucesso `202 { ok: true, remoteId: "<id do registro
   criado>", duplicate: false }`; erro `4xx/5xx { ok: false, error: {
   code, message } }` sem vazar segredo/stack. Responder rápido; trabalho
   demorado vai para fila interna, não segura a requisição.

Trecho de referência (Supabase Edge Function `mova-bridge`; os `TODO`
marcam onde entram as tabelas/funções reais do Gestão, que só quem tem o
código conhece):

```ts
// supabase/functions/mova-bridge/index.ts — servidor apenas.
const env = (n: string) => Deno.env.get(n) ?? "";
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function verifySignature(req: Request, rawBody: string): Promise<boolean> {
  const ts = req.headers.get("x-mova-timestamp") ?? "";
  const given = req.headers.get("x-mova-signature") ?? "";
  const tsNum = Number(ts);
  if (!ts || !given.startsWith("sha256=") || !Number.isFinite(tsNum)) return false;
  if (Math.abs(Date.now() / 1000 - tsNum) > 300) return false; // anti-replay
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(env("MOVA_BRIDGE_FLOW_TO_GESTAO_SECRET")),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${rawBody}`));
  const expected = "sha256=" + [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== given.length) return false;
  let diff = 0; // comparação em tempo constante
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

const ACTION_TYPES = new Set([
  "gestao.criar_tarefa", "gestao.criar_orcamento_rascunho",
  "gestao.registrar_evento_agenda", "gestao.atualizar_status",
]);

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method !== "POST" || !url.pathname.endsWith("/bridge/actions"))
    return json(404, { ok: false, error: { code: "not_found", message: "rota inválida" } });
  if (env("MOVA_BRIDGE_ENABLED") !== "true")
    return json(503, { ok: false, error: { code: "bridge_disabled", message: "ponte desligada" } });

  const rawBody = await req.text(); // corpo bruto: assinar/verificar ANTES de parsear
  if (!(await verifySignature(req, rawBody)))
    return json(401, { ok: false, error: { code: "bad_signature", message: "assinatura inválida" } });

  let action: any;
  try { action = JSON.parse(rawBody); }
  catch { return json(400, { ok: false, error: { code: "bad_json", message: "JSON inválido" } }); }

  if (!action?.id || !ACTION_TYPES.has(action.type) || typeof action.data !== "object")
    return json(422, { ok: false, error: { code: "invalid_action", message: "ação inválida" } });
  if (action.workspaceId !== env("MOVA_BRIDGE_WORKSPACE_ID"))
    return json(403, { ok: false, error: { code: "wrong_workspace", message: "workspace divergente" } });

  const isTest = action.simulated === true || action.data?.test === true
    || req.headers.get("x-mova-test") === "1";
  if (isTest) return json(202, { ok: true, simulated: true, duplicate: false });

  // TODO(Gestão): bridge_inbox — se action.id já existe, retornar
  //   json(200, { ok: true, duplicate: true, remoteId: <já criado> })
  // TODO(Gestão): validar data por tipo + responsavel/perfil na empresa.
  // TODO(Gestão): executar UMA vez (criar tarefa/rascunho/agenda/status)
  //   e gravar bridge_inbox(id, type, caused_by, remote_id) na transação.
  const remoteId = "<id-do-registro-criado>";
  return json(202, { ok: true, remoteId, duplicate: false });
});
```

Tabela de idempotência de entrada (dev primeiro, RLS ligada, só servidor):

```sql
create table if not exists public.bridge_inbox (
  id text primary key,              -- act_<...> recebido do Flow
  type text not null,
  workspace_id text not null,
  caused_by_event_id text,
  remote_id text,
  received_at timestamptz not null default now()
);
alter table public.bridge_inbox enable row level security;
-- Sem policies para anon/authenticated: só service_role (servidor) acessa.
```

## 6. Ordem dev → produção

1. **Dev dos três lados** (Gestão dev, Connect dev, Worker dev/teste), sem
   dado real, custo R$ 0. Criar segredos de dev no cofre de cada lado.
2. Subir o receptor `POST /bridge/actions` em dev e configurar a `baseUrl`
   dev do Gestão no Worker; testar ação em modo teste (`simulated: true`)
   — valida assinatura/rota sem criar nada.
3. Emitir **um** evento em modo teste (`x-mova-test: 1` + `Authorization: Bearer <chave de acesso>`,
   `data.test=true`, `simulated=true`) e conferir em `GET /events`.
4. Ligar um sentido só, sem efeito no cliente: sugestão do go-live,
   `orcamento.aprovado` → `connect.registrar_comunicacao` (só registro).
5. Rodar os testes de aceitação (§7) em dev, incluindo falha induzida.
   Só depois ligar o sentido inverso (Connect → Flow → Gestão) e os
   demais eventos, um por vez.
6. Produção: segredos próprios de produção, `MOVA_BRIDGE_ENABLED=true`
   primeiro para uma empresa/workspace, monitoramento de
   `bridge_outbox`/`bridge_inbox` e da fila do Worker (`GET /outbox`,
   retry manual), e plano de desligar (`MOVA_BRIDGE_ENABLED=false`) sem
   derrubar o Gestão. Envio real ao cliente pelo Connect é a última etapa
   e depende do kit do Connect (consentimento/descadastramento).

## 7. Checklist de aceitação (dev, antes de produção)

- [ ] Evento válido assinado chega ao Worker, roteia e a ação confirma no
      destino, com trilha no histórico (`GET /events` / `GET /outbox`).
- [ ] Mesmo evento reenviado (mesmo `id`) não executa duas vezes; mesma
      ação reentregue (mesmo `act_...`) responde `duplicate: true`.
- [ ] Assinatura inválida, corpo adulterado e timestamp velho → `401`.
- [ ] Envelope/ação malformados → `4xx` com motivo, sem efeito, sem retry.
- [ ] Modo teste não cria tarefa/orçamento/agenda nem dispara cliente.
- [ ] Worker fora do ar: outbox segura e reenvia com backoff; no limite,
      falha visível para retry manual.
- [ ] Workspace de uma empresa nunca age na outra (`403` em divergência).
- [ ] `MOVA_BRIDGE_ENABLED=false` desliga emissão e recepção sem quebrar
      orçamento, financeiro, agenda ou estoque do Gestão.
- [ ] Nenhum segredo no repo/frontend/log; logs sem dado sensível.
- [ ] Backup/restauração do Gestão verificados antes de produção.

## 8. O que este kit NÃO faz

- Não altera produção, não cria segredo, não liga sentido nenhum.
- Não presume tabela, função ou rota existente no Gestão: nomes como
  `bridge_outbox`/`bridge_inbox` são propostas a adaptar ao esquema real
  quando houver acesso ao código.
- Não substitui MOVA ID/permissões por produto nem a validação LGPD do
  Connect; é a ligação mínima, com escopo mínimo, para sair da simulação
  em dev.

> **Atualização 15/12/2026:** kit aplicado em branch dev
> `mova-flow-bridge-dev` do repositório `Jotav031501-design/Mova-gestao-`
> (commit `6c4b40e`), atrás de flag desligada. Produção não foi tocada;
> falta ambiente dev Supabase, migration aplicada, secrets e ativação da ponte.
> Detalhes em `docs/ponte-mova-flow.md` naquele repositório.
