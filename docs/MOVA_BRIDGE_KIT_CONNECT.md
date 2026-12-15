# Kit de ligação da Ponte MOVA — MOVA Connect

> **Estado em 15/12/2026: kit pronto para aplicar, nada aplicado ainda.**
> O MOVA Connect tem um Worker `mova-connect` no ar, mas o código e a API
> dele **não estão acessíveis** para nós, e a automação/envio do Connect
> ainda **não foi validada em produção**. Não afirmamos que o Connect já
> emite eventos, recebe ações ou envia com consentimento/descadastramento
> funcionando — nada disso foi confirmado. Este kit é o que colar quando
> houver acesso ao código/ambiente dev do Connect.
>
> Referências: contrato em `docs/MOVA_BRIDGE_CONTRACT.md`, ordem de ativação
> em `docs/MOVA_BRIDGE_GO_LIVE.md`, lado do Gestão em
> `docs/MOVA_BRIDGE_KIT_GESTAO.md`. Backend da ponte em implementação no
> Cloudflare: Worker `mova-flow-bridge` (URL esperada
> `https://mova-flow-bridge.jotav031501.workers.dev`), D1, custo alvo R$ 0
> (plano gratuito), começando em dev/teste.
>
> **Regra que vem antes de tudo:** nenhum envio real a cliente sem base
> legal/consentimento aplicável, finalidade clara e descadastramento
> funcionando e provado em dev. A ponte não contorna isso — ela só pede;
> quem decide se pode enviar é o Connect (§5).

## 0. O que falta para aplicar (acesso)

Sem isto, o kit fica só no papel:

- [ ] Acesso ao repositório/código do Worker `mova-connect` (hoje não
      acessível) **ou** alguém com esse acesso para colar os trechos.
- [ ] Ambiente **dev separado** do Connect (Worker dev + base de contatos
      fictícia), sem os ~8.000 contatos reais e sem provedor de e-mail
      disparando para fora. Produção não é ambiente de teste.
- [ ] Acesso para criar secrets no Worker dev (`wrangler secret` / painel
      Cloudflare) e, depois, os de produção — valores nunca no repo, nunca
      no chat, nunca no frontend.
- [ ] Confirmar com quem implementa o Worker `mova-flow-bridge`: URL final,
      nome/valor dos segredos por sentido (ver §2) e formato exato da
      resposta dos endpoints, antes de ligar qualquer sentido real.
- [ ] Validar a automação/envio do próprio Connect (agendamento, limites do
      provedor, falhas, reprocessamento, registro auditável) — a ponte não
      valida isso por ele.

## 1. Para onde o Connect fala e de onde ele ouve

```text
Connect ── POST /webhooks/connect ──▶ Worker mova-flow-bridge (Flow)
Connect ◀── POST {baseUrlDoConnect}/bridge/actions ── Worker (ações do Flow)
```

Endpoints do Worker relevantes para o Connect:

| Método e rota | Uso pelo Connect |
|---|---|
| `POST /webhooks/connect` | Emitir os 5 eventos (§3), envelope v1 assinado |
| `GET /health` | Conferir se a ponte está no ar (sem segredo no corpo) |
| `GET /events`, `GET /outbox`, `POST /outbox/:id/retry` | Diagnóstico/retry da fila — uso operacional do Flow, não do Connect em runtime |

Ações do Flow chegam em `POST {baseUrl}/bridge/actions`, onde `baseUrl` é a
URL base do Connect configurada no Worker (dev primeiro; ex.:
`https://mova-connect-dev.<conta>.workers.dev`, rota final
`.../bridge/actions`). O Worker `mova-connect` precisa ganhar essa rota —
hoje não sabemos se ela existe; presumir que **não**.

## 2. Variáveis de ambiente / secrets (só nomes — valores só no cofre)

No lado do Connect (secrets do Worker, **nunca** variável pública do
frontend):

```text
MOVA_BRIDGE_ENABLED=false
MOVA_BRIDGE_ENVIRONMENT=dev
MOVA_FLOW_BRIDGE_URL=https://mova-flow-bridge.jotav031501.workers.dev
MOVA_BRIDGE_WORKSPACE_ID=
MOVA_BRIDGE_CONNECT_WEBHOOK_SECRET=
MOVA_BRIDGE_FLOW_TO_CONNECT_SECRET=
```

- `MOVA_BRIDGE_CONNECT_WEBHOOK_SECRET`: assina os eventos Connect → Flow.
  O mesmo valor precisa estar configurado no Worker da ponte para verificar.
- `MOVA_BRIDGE_FLOW_TO_CONNECT_SECRET`: verifica as ações Flow → Connect.
  Confirmar com o backend se ele usa um segredo por sentido (recomendado)
  ou um único segredo por par; se for único, os dois nomes recebem o mesmo
  valor no cofre — o código abaixo não muda.
- `MOVA_BRIDGE_WORKSPACE_ID`: workspace/empresa dona dos contatos; contato
  de um workspace nunca recebe ação de outro.
- `MOVA_BRIDGE_ENABLED=false` é o botão de desligar: nada é emitido e ações
  recebidas respondem `503` sem efeito — sem derrubar o Connect.
- Segredos de dev e de produção são **diferentes**, criados no cofre de cada
  ambiente, com rotação planejada. Nenhum valor real neste documento.

## 3. Eventos que o Connect emite (5)

Envelope v1 (igual para todos):

```json
{
  "version": 1,
  "id": "evt_<uuid-ou-ulid>",
  "type": "contato.novo_lead",
  "source": "connect",
  "workspaceId": "<workspace-da-empresa>",
  "occurredAt": "2026-12-15T12:00:00-03:00",
  "data": { },
  "simulated": false
}
```

| `type` | Quando emitir | `data` mínimo (exemplo sem dado real) |
|---|---|---|
| `contato.novo_lead` | Contato/lead novo entrou (formulário, campanha, cadastro, importação legítima) | `nome`, `origem`, `interesse`, `consentimento`, `contato_id` |
| `contato.respondeu` | Cliente respondeu a uma comunicação | `nome`, `canal`, `assunto`, `urgente`, `contato_id` |
| `aniversario.hoje` | Aniversário/data comemorativa do dia (varredura diária, 1x por contato/data/ano) | `nome`, `tipo_data`, `consentimento`, `contato_id` |
| `campanha.resposta` | Contato interagiu com campanha/comunicação | `nome`, `campanha`, `interesse`, `consentimento`, `contato_id` |
| `email.falhou` | Envio falhou (endereço inválido, caixa cheia, limite do provedor) | `nome`, `motivo`, `tentativas`, `contato_id` |

Regras de payload e de emissão (LGPD e minimização):

- Mandar só o necessário para a regra decidir: `contato_id` e, quando
  preciso, nome. **Não** copiar a base de contatos para o Flow, não mandar
  e-mail/telefone no evento se a regra não precisa (quem envia é o Connect,
  que já tem o endereço), nunca mandar dado sensível ou conteúdo integral
  de resposta do cliente — `assunto`/`urgente` bastam para rotear.
- `consentimento` no evento é o estado **no momento do fato**; ele não
  autoriza envio futuro sozinho. Antes de enviar, o Connect reconfere o
  estado atual (§5) — consentimento pode ter sido revogado no meio.
- `id` é a chave de idempotência: **o mesmo fato reenviado usa o mesmo
  `id`** (retry não duplica); fato novo, `id` novo. Gerar o `id` uma vez e
  guardá-lo junto do registro de saída antes de enviar.
- Varredura diária (`aniversario.hoje`) precisa de trava "já avisei hoje"
  por contato/data; importação em massa **não** emite um `contato.novo_lead`
  por linha importada sem decisão explícita (viraria enxurrada de regras e,
  potencialmente, de contatos sem base legal).
- `email.falhou` não é só aviso para a ponte: ao emitir, o Connect já marca
  o endereço/canal para **parar novas tentativas** (§5.3). A ponte pode
  pedir `gestao.atualizar_status`, mas quem para de tentar é o Connect.

## 4. Emitir eventos — trecho pronto (TypeScript / fetch, Worker)

Web Crypto, igual em Cloudflare Worker e Supabase Edge Function. Assinatura:
headers `x-mova-timestamp` (segundos Unix) e
`x-mova-signature: sha256=<hex do HMAC-SHA256 de "<timestamp>.<corpoBruto>">`.
O corpo assinado tem que ser **exatamente** o corpo enviado — serializar uma
vez e reusar a string.

```ts
// movaBridgeEmit.ts — roda SÓ no Worker. Nunca no frontend.
// `env` é o objeto de bindings/secrets do Worker (não process.env).
export interface BridgeEnv {
  MOVA_BRIDGE_ENABLED?: string;
  MOVA_FLOW_BRIDGE_URL?: string;
  MOVA_BRIDGE_WORKSPACE_ID?: string;
  MOVA_BRIDGE_CONNECT_WEBHOOK_SECRET?: string;
  MOVA_BRIDGE_FLOW_TO_CONNECT_SECRET?: string;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type ConnectEventType =
  | "contato.novo_lead" | "contato.respondeu" | "aniversario.hoje"
  | "campanha.resposta" | "email.falhou";

export async function emitConnectEvent(env: BridgeEnv, input: {
  id: string;                       // gerado 1x e guardado no registro de saída
  type: ConnectEventType;
  data: Record<string, unknown>;    // mínimo necessário, sem base de contatos
  test?: boolean;                   // true só em dev/teste
}): Promise<{ ok: boolean; status: number; duplicate?: boolean }> {
  if (env.MOVA_BRIDGE_ENABLED !== "true") return { ok: false, status: 0 };

  const envelope = {
    version: 1,
    id: input.id,
    type: input.type,
    source: "connect",
    workspaceId: env.MOVA_BRIDGE_WORKSPACE_ID ?? "",
    occurredAt: new Date().toISOString(),
    data: input.test ? { ...input.data, test: true } : input.data,
    simulated: input.test === true,
  };
  const rawBody = JSON.stringify(envelope);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = `sha256=${await hmacHex(
    env.MOVA_BRIDGE_CONNECT_WEBHOOK_SECRET ?? "", `${timestamp}.${rawBody}`,
  )}`;

  const res = await fetch(`${env.MOVA_FLOW_BRIDGE_URL}/webhooks/connect`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-mova-timestamp": timestamp,
      "x-mova-signature": signature,
      ...(input.test ? { "x-mova-test": "1" } : {}),
    },
    body: rawBody,
  });
  const body: any = await res.json().catch(() => ({}));
  // 2xx = aceito (inclusive duplicado). 4xx = corrigir payload, sem retry
  // cego. 429/5xx/rede = retentar com backoff e o MESMO id, a partir de um
  // registro de saída persistido (D1/fila do Connect), nunca perdendo o fato
  // nem segurando a resposta ao cliente/formulário.
  return { ok: res.ok, status: res.status, duplicate: body?.duplicate === true };
}
```

Modo teste: header `x-mova-test: 1` + `Authorization: Bearer <chave de acesso>` **e** `data.test=true`/`simulated=true`
no envelope. Em produção, nunca enviar modo teste com dado real, e evento de
teste não pode gerar efeito real no destino.

Chamada de exemplo (dados fictícios), depois de gravar o lead e o
consentimento no Connect — nunca antes de gravar:

```ts
await emitConnectEvent(env, {
  id: outboxRow.id, // id persistido no registro de saída
  type: "contato.novo_lead",
  data: {
    nome: "Fernanda Alves", origem: "campanha", interesse: "orcamento",
    consentimento: true, contato_id: "contato_789",
  },
});
```

## 5. Receber ações — `POST /bridge/actions`

Ações que o Flow pode pedir ao Connect (contrato §3.1):

| `type` | Efeito no Connect | `data` esperado (exemplo) |
|---|---|---|
| `connect.enviar_mensagem` | Preparar/enviar mensagem por modelo aprovado | `canal`, `modelo`, `prioridade`, `contato_id` |
| `connect.agendar_followup` | Criar lembrete de retorno | `em_dias`, `responsavel`, `motivo`, `contato_id` |
| `connect.registrar_comunicacao` | Gravar no histórico do contato | `tipo`, `resumo`, `contato_id` |

Envelope da ação recebido:

```json
{
  "id": "act_<uuid-ou-ulid>",
  "type": "connect.enviar_mensagem",
  "workspaceId": "<workspace-da-empresa>",
  "causedByEventId": "evt_<id-do-evento-que-causou>",
  "ruleId": "regra_789",
  "data": { "canal": "email", "modelo": "orcamento_aprovado", "prioridade": "alta", "contato_id": "contato_456" },
  "simulated": false
}
```

### 5.1 Portão de consentimento/descadastramento (antes de enviar)

`connect.enviar_mensagem` só envia se **todas** as conferências passarem, na
hora do envio (não na hora em que a regra rodou):

1. Contato existe, pertence ao `workspaceId` da ação e o canal pedido é um
   canal que ele tem cadastrado.
2. Há base legal/consentimento vigente para **aquela finalidade**
   (ex.: confirmação de orçamento ≠ campanha promocional) e ele não se
   descadastrou daquele canal/finalidade. Descadastramento tem que
   funcionar de verdade (link/processo provado em dev) antes do primeiro
   envio real.
3. O endereço/canal não está na lista de supressão (descadastro,
   `email.falhou` definitivo, reclamação de spam).
4. `modelo` é um modelo aprovado existente no Connect — a ponte pede por
   nome de modelo, não manda texto livre para disparar; variáveis do modelo
   vêm do registro do Connect, com o mínimo de dado pessoal.
5. Limites do provedor e janela de horário/frequência do Connect valem
   mesmo com `prioridade: "alta"`; prioridade ordena fila, não fura regra.

Se qualquer conferência falhar: **não enviar**, responder de forma
estruturada e auditável, ex.:
`200 { ok: true, remoteId: null, skipped: "sem_consentimento" }`
(ou `skipped: "descadastrado" | "suprimido" | "modelo_inexistente"`), e
registrar no histórico do contato. Isso não é erro para retry: retentar não
cria consentimento. `connect.agendar_followup` e
`connect.registrar_comunicacao` não enviam nada ao cliente, mas também
respeitam workspace e existência do contato.

### 5.2 `email.falhou` para tentativas

- Falha definitiva (endereço inválido/inexistente, descadastro, spam):
  suprimir o endereço/canal na hora, cancelar envios agendados para ele e
  emitir `email.falhou` uma vez com `motivo` e `tentativas`.
- Falha temporária (caixa cheia, limite do provedor): retry limitado com
  backoff dentro do Connect; ao esgotar, tratar como definitiva para aquele
  envio e emitir `email.falhou`. Nunca loop infinito de tentativa.
- Nenhuma ação da ponte reativa endereço suprimido; reativação só por ação
  explícita e legítima do contato/operador no Connect, com registro.

### 5.3 Receptor: assinatura, validação, idempotência, permissões

1. **Verificar assinatura** com `MOVA_BRIDGE_FLOW_TO_CONNECT_SECRET`,
   mesmos headers `x-mova-timestamp`/`x-mova-signature`, janela anti-replay
   de 300s, comparação em tempo constante. Inválida/velha → `401`, sem
   efeito.
2. **Validar** método/rota, JSON, `type` dentro da lista acima,
   `workspaceId` igual ao desta instalação e campos mínimos por tipo
   (incl. `contato_id`). Inválido → `400`/`422` estruturado, sem efeito.
3. **Idempotência**: registro de ações recebidas com `id` como chave única
   (D1/banco do Connect). Reentrega do mesmo `id` →
   `200 { ok: true, duplicate: true, remoteId: <já criado> }` **sem enviar
   de novo** — mensagem duplicada ao cliente é o erro que isto evita.
   Gravar a linha antes/junto do efeito.
4. **Permissões/escopo**: só os 3 tipos acima, escopo mínimo de integração.
   Nada de importar/exportar base, apagar contato ou disparar campanha em
   massa pela ponte; campanha continua sendo decisão dentro do Connect.
5. **Modo teste**: `simulated: true`, `data.test === true` ou header
   `x-mova-test: 1` + `Authorization: Bearer <chave de acesso>` → validar tudo e responder
   `202 { ok: true, simulated: true }` **sem enviar mensagem nem agendar
   nada de verdade**.
6. **Resposta**: sucesso `202 { ok: true, remoteId: "<id do envio/registro>",
   duplicate: false }`; pulado por consentimento/supressão conforme §5.1;
   erro `4xx/5xx { ok: false, error: { code, message } }` sem vazar
   segredo/stack. Responder rápido; envio entra na fila do Connect.

Trecho de referência (rota no Worker `mova-connect`; os `TODO` marcam onde
entram contato/consentimento/fila reais, que só quem tem o código conhece):

```ts
// Rota POST /bridge/actions no Worker do Connect — servidor apenas.
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function verifySignature(env: BridgeEnv, req: Request, rawBody: string): Promise<boolean> {
  const ts = req.headers.get("x-mova-timestamp") ?? "";
  const given = req.headers.get("x-mova-signature") ?? "";
  const tsNum = Number(ts);
  if (!ts || !given.startsWith("sha256=") || !Number.isFinite(tsNum)) return false;
  if (Math.abs(Date.now() / 1000 - tsNum) > 300) return false; // anti-replay
  const expected = "sha256=" + await hmacHex(
    env.MOVA_BRIDGE_FLOW_TO_CONNECT_SECRET ?? "", `${ts}.${rawBody}`,
  );
  if (expected.length !== given.length) return false;
  let diff = 0; // comparação em tempo constante
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

const ACTION_TYPES = new Set([
  "connect.enviar_mensagem", "connect.agendar_followup",
  "connect.registrar_comunicacao",
]);

export async function handleBridgeActions(env: BridgeEnv, req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (req.method !== "POST" || !url.pathname.endsWith("/bridge/actions"))
    return json(404, { ok: false, error: { code: "not_found", message: "rota inválida" } });
  if (env.MOVA_BRIDGE_ENABLED !== "true")
    return json(503, { ok: false, error: { code: "bridge_disabled", message: "ponte desligada" } });

  const rawBody = await req.text(); // corpo bruto: verificar ANTES de parsear
  if (!(await verifySignature(env, req, rawBody)))
    return json(401, { ok: false, error: { code: "bad_signature", message: "assinatura inválida" } });

  let action: any;
  try { action = JSON.parse(rawBody); }
  catch { return json(400, { ok: false, error: { code: "bad_json", message: "JSON inválido" } }); }

  if (!action?.id || !ACTION_TYPES.has(action.type) || typeof action.data !== "object"
      || !action.data?.contato_id)
    return json(422, { ok: false, error: { code: "invalid_action", message: "ação inválida" } });
  if (action.workspaceId !== env.MOVA_BRIDGE_WORKSPACE_ID)
    return json(403, { ok: false, error: { code: "wrong_workspace", message: "workspace divergente" } });

  const isTest = action.simulated === true || action.data?.test === true
    || req.headers.get("x-mova-test") === "1";
  if (isTest) return json(202, { ok: true, simulated: true, duplicate: false });

  // TODO(Connect): se action.id já foi processado, retornar
  //   json(200, { ok: true, duplicate: true, remoteId: <já criado> })
  // TODO(Connect): carregar contato do workspace; se não existe -> 422.
  // TODO(Connect): para connect.enviar_mensagem, aplicar o portão do §5.1
  //   (consentimento vigente p/ finalidade, descadastro, supressão,
  //   modelo aprovado, limites) ANTES de enfileirar; se barrar, registrar
  //   no histórico e responder 200 { ok:true, skipped:"<motivo>" }.
  // TODO(Connect): executar UMA vez (enfileirar envio / follow-up /
  //   registro) e gravar action.id + remoteId na mesma operação.
  const remoteId = "<id-do-envio-ou-registro>";
  return json(202, { ok: true, remoteId, duplicate: false });
}
```

## 6. Ordem dev → produção

1. **Dev dos três lados** (Connect dev com contatos fictícios, Gestão dev,
   Worker dev/teste), sem dado real e sem provedor disparando para fora,
   custo R$ 0. Criar segredos de dev no cofre de cada lado.
2. Provar no Connect dev, **antes da ponte**: consentimento registrado,
   descadastramento funcionando, supressão por `email.falhou`, limites e
   registro auditável de envio/falha.
3. Subir o receptor `POST /bridge/actions` em dev e configurar a `baseUrl`
   dev do Connect no Worker da ponte; testar ação em modo teste
   (`simulated: true`) — valida assinatura/rota sem enviar nada.
4. Emitir **um** evento em modo teste (`x-mova-test: 1` + `Authorization: Bearer <chave de acesso>`,
   `data.test=true`, `simulated=true`) e conferir em `GET /events`.
5. Ligar um sentido só, sem envio ao cliente: sugestão do go-live,
   `orcamento.aprovado` → `connect.registrar_comunicacao` (só histórico).
   Depois o sentido inverso (ex.: `contato.novo_lead` com
   `consentimento == true` → `gestao.criar_orcamento_rascunho`).
6. `connect.enviar_mensagem` real é a **última** etapa: base pequena e
   legítima, modelo aprovado, consentimento/descadastramento provados,
   monitoramento de falhas/supressões. Produção com segredos próprios,
   `MOVA_BRIDGE_ENABLED=true` por workspace, fila do Worker acompanhada
   (`GET /outbox`, retry manual) e plano de desligar
   (`MOVA_BRIDGE_ENABLED=false`) sem derrubar o Connect.

## 7. Checklist de aceitação (dev, antes de produção)

- [ ] Evento válido assinado chega ao Worker, roteia e a ação confirma no
      destino, com trilha no histórico (`GET /events` / `GET /outbox`).
- [ ] Mesmo evento reenviado (mesmo `id`) não executa duas vezes; mesma
      ação reentregue (mesmo `act_...`) responde `duplicate: true` e
      **não** manda mensagem duplicada.
- [ ] Assinatura inválida, corpo adulterado e timestamp velho → `401`.
- [ ] Envelope/ação malformados → `4xx` com motivo, sem efeito, sem retry.
- [ ] Modo teste não envia mensagem, não agenda follow-up real.
- [ ] Contato sem consentimento, descadastrado ou suprimido recebe
      `skipped` auditável — e nenhuma mensagem.
- [ ] `email.falhou` definitivo suprime o endereço, cancela agendados e
      para novas tentativas; temporário tem retry limitado.
- [ ] Workspace de uma empresa nunca age em contato de outra (`403`).
- [ ] Worker da ponte fora do ar: registro de saída segura e reenvia com
      backoff; no limite, falha visível para retry manual.
- [ ] `MOVA_BRIDGE_ENABLED=false` desliga emissão e recepção sem quebrar
      contatos, campanhas ou histórico do Connect.
- [ ] Nenhum segredo no repo/frontend/log; logs sem e-mail/telefone
      desnecessário e sem conteúdo de resposta do cliente.

## 8. O que este kit NÃO faz

- Não altera o Worker `mova-connect` no ar, não cria segredo, não envia
  mensagem, não liga sentido nenhum.
- Não presume rota, tabela ou API existente no Connect: nomes e `TODO`s são
  propostas a adaptar ao código real quando houver acesso.
- Não valida a automação/envio do Connect nem substitui a revisão LGPD
  (base legal, finalidade, retenção, direitos do titular); é a ligação
  mínima, com escopo mínimo, para sair da simulação em dev — com o portão
  de consentimento dentro do Connect, onde ele tem que estar.

> **Atualização 15/12/2026:** kit aplicado em branch dev
> `mova-flow-bridge-dev` do repositório `Jotav031501-design/Mova-Connect-`
> (commit `a29ad38`), atrás de flag desligada, sem envio real de e-mail.
> Produção não foi tocada; falta deploy dev, secrets, ativação da ponte e
> validação do envio (Brevo). Detalhes em `docs/ponte-mova-flow.md` naquele repositório.
