# Missão 8.1 — Conclusão Flow/Ponte (dev, sem publicar)

Data: 16/12/2026 · Orçamento adicional: **R$ 0** · Produção intocada
(site 0.18.1, Ponte publicada 0.15.1 sem redeploy) · Trava de envio do
Connect desligada · Sem merge.

Branch `feature/flow-ponte-missao8-1-seguranca-fixture`, empilhada no
PR #6 (`c208de5`). PRs #5 do Connect e #23 da Gestão não foram alterados.

## 1. Fixture canônica v3 no Flow

- `docs/contrato/ponte-connect-fixture.json` byte a byte idêntica à do
  Connect, sha256
  `c8ff0c72b0c7a25371eaa5e385c6e13727ba690343a7e64278fb16b93a19de09`.
- 22 casos cobertos no Flow: 9 de envelope/origem executados na Ponte
  candidata (`validateEnvelope` + minimização + injeção de origem) e 13 de
  ação conferidos na semântica de origem que a Ponte entrega
  (`source`/`causedBySource`, aliases sem divergência, id opaco,
  `origem_consentimento` como único detalhe de captação, `workspaceId`
  identificando a empresa, nenhum usuário/claims atravessando).
- O portão LGPD de ação continua sendo do Connect, provado no PR #5 dele.
- Hash fixado em `worker/test/missao8-1-fixture-v3.test.mjs`: alterar a
  fixture quebra a suíte até Flow e Connect concordarem de novo.
- Teste antigo de origem adaptado de v2 para v3 sem remover cobertura.

## 2. Metadados de harness

- `scripts/harness-metadata.mjs`, mesmo padrão de Connect/Gestão: produto,
  harness, versão do contrato, commit SHA (argumento/env ou `null`, nunca
  inventado), data UTC, runtime, ambiente, comando, pass/fail/skipped,
  resultado, simulados e sha256 dos artefatos.
- Testes em `scripts/harness-metadata.test.mjs`, rodando em
  `npm run test:scripts` e no `npm run verify`.

## 3. SSRF da Ponte candidata — fail-closed

- Loopback (`localhost`, `127.0.0.1`, `[::1]`, `*.localhost`) só com
  `BRIDGE_ENVIRONMENT=dev` explícito; fora de dev é recusado mesmo se
  estiver na allowlist.
- Allowlist de hosts (`BRIDGE_ALLOWED_DESTINATION_HOSTS`) **obrigatória**
  para qualquer host sem service binding, em dev e em produção. Sem
  allowlist, nada entrega fora dos service bindings conhecidos.
- Privados, link-local, metadata de nuvem, CGNAT, multicast, IPv6
  privado/mapeado e formas numéricas (`0x7f000001`, `2130706433`,
  `0177.0.0.1`, `127.1`) recusados; hostname ambíguo (rótulo único,
  underscore, `%`, hífen nas bordas) recusado.
- Só HTTPS fora de dev, porta só 443, sem credencial/query/fragmento.
- Redirect nunca é seguido (`redirect: 'manual'`; 3xx vira falha
  permanente, sem destino pós-redirect para revalidar), timeout de 10s e
  corpo de resposta descartado com limite de 64 KiB.

### Limite honesto (DNS rebinding)

O Worker não resolve DNS de forma confiável antes do `fetch`, então um
hostname da allowlist que passe a resolver para IP privado **não é
detectável dentro do Worker**. A mitigação real é allowlist curta de hosts
conhecidos + service bindings Worker→Worker (sem DNS público). Os testes
locais provam a política de URL/allowlist/redirect, não a resolução DNS da
infraestrutura nem a Ponte publicada.

## 4. CORS restritivo

- Origem de produção: só `https://mova-flow.pages.dev`.
  `localhost:5173`/`127.0.0.1:5173` só em dev explícito.
- Origens extras só por allowlist explícita `BRIDGE_ALLOWED_ORIGINS`
  (HTTPS, sem curinga; loopback só em dev).
- Sem `Access-Control-Allow-Credentials`, sem curinga, sem refletir
  qualquer `Origin`: origem desconhecida não recebe ACAO.
- Preflight valida origem, método e headers; fora da lista = 403 sem ACAO.

## 5. Como reproduzir

```bash
npm run verify          # lint, typecheck, Vitest, engine, worker, scripts, build
npm run test:worker     # Ponte candidata: fixture v3 + SSRF/CORS + regressão
npm run test:scripts    # metadados do harness
node scripts/harness-metadata.mjs --pass <n> --fail <n> --skipped <n> \
  --comando "npm run verify" --commit <sha-ou-omitir>
```

## 6. Antes de qualquer publicação (fora desta missão)

Inventário/reconciliação da Ponte publicada 0.15.1, configurar
`BRIDGE_ALLOWED_WORKSPACES` e `BRIDGE_ALLOWED_DESTINATION_HOSTS` reais,
preservar secrets/bindings/cron/destinos, staging/E2E/iPhone/CI visível e
autorização expressa do João. Publicar a candidata sem allowlist de hosts
faria entregas fora de service binding falharem fechadas — de propósito.
