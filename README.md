# MOVA Flow | Fundação 0.4.0

Base técnica de desenvolvimento. Não é uma aplicação pronta para produção.

## Requisitos

- Node.js 20.19+ (ou versão LTS compatível)
- npm

## Executar localmente

```bash
npm install
cp .env.example .env
npm run dev
```

Não use credenciais de produção. O projeto ainda não está conectado ao Neon.

## Verificações

```bash
npm run typecheck
npm test
npm run build
```

As versões diretas estão fixadas em `package.json`. Ainda não há `package-lock.json`; por isso, use `npm install` até o lockfile ser gerado. A instalação neste ambiente não concluiu porque o acesso ao registry npm excedeu o limite de tempo. Typecheck, testes e build precisam ser repetidos após a instalação das dependências.

## Estado técnico

- Frontend React + TypeScript + Vite: scaffold inicial.
- Validador local de definições de fluxo: implementado.
- Testes unitários do validador: adicionados, ainda não executados.
- Motor de execução, API, backend e worker: especificados, ainda não implementados.
- SQL: referência inicial, não executada.
- Neon: somente inspeção read-only; nenhuma alteração realizada.
- GitHub/Cloudflare: não conectados.

## Segurança

Não há credenciais no repositório. Não aplique o SQL até concluir RLS e políticas de autorização. Leia `docs/SECURITY_REVIEW_GATE.md`, `docs/BRANCH_SETUP_CHECKLIST.md` e `docs/READY_FOR_USER_CHECKLIST.md` antes de conectar serviços.


## Motor de execução MVP

O executor local suporta `manual_trigger`, `set_values`, `condition` e `finish`. Ele valida a definição antes de executar, percorre somente o ramo escolhido em condições, registra o resultado de cada etapa e interrompe execuções que excedam o limite configurado. Não executa código arbitrário nem chama serviços externos.

- `npm test`: suíte Vitest completa (requer dependências instaladas).
- `npm run test:engine`: testes isolados do motor com Node.js 22.6+ e sem dependências externas.
