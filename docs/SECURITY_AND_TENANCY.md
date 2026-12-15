# MOVA Flow | Segurança, identidade e isolamento

**Status:** decisões propostas para revisão; nenhum controle foi aplicado no Neon.

## 1. Isolamento por workspace

Toda entidade operacional pertence a um `workspace_id`. Consultas, comandos e tarefas assíncronas devem validar a associação do usuário ao workspace no servidor. Não confiar em `workspace_id`, `role` ou `user_id` enviados pelo cliente sem revalidar a sessão e a membership.

## 2. Papéis propostos

| Papel | Permissões resumidas |
|---|---|
| `owner` | administrar workspace, membros, integrações e fluxos; transferir propriedade |
| `admin` | administrar membros (exceto owner), integrações e fluxos |
| `member` | criar, editar, publicar e executar fluxos conforme política do workspace |
| `viewer` | visualizar fluxos e execuções, sem alterar ou executar |

Permissões detalhadas devem ser aplicadas no backend. O front-end pode ocultar ações, mas não é uma barreira de segurança.

## 3. Neon Auth / Better Auth

O projeto Neon inspecionado já possui o schema `neon_auth` com tabelas gerenciadas pelo Better Auth. Não criar, renomear ou alterar tabelas desse schema nesta etapa. Antes de integrar:
- confirmar como o identificador estável do usuário autenticado chega ao backend;
- validar assinatura e emissor dos tokens conforme a configuração oficial do Neon Auth;
- mapear esse identificador para `workspace_members.user_id` sem converter para UUID por suposição;
- testar login, logout, expiração, recuperação e proteção de endpoints;
- não expor chaves administrativas nem credenciais de banco no browser.

O login compartilhado do MOVA Business é objetivo futuro. Não presumir SSO entre MOVA Flow, MOVA Gestão e MOVA Connect apenas por usarem o mesmo provedor.

## 4. Segredos e integrações

- Nunca armazenar tokens ou API keys em `config` JSON ou em texto puro.
- Guardar segredos em cofre apropriado ou serviço backend com criptografia e rotação; no banco, apenas referência opaca.
- Exibir segredo uma única vez quando criado, se aplicável; nunca retorná-lo em listagens.
- Redigir headers, URLs com credenciais e corpos sensíveis nos logs.
- Limitar permissões por integração e permitir revogação.

## 5. Segurança de HTTP e webhooks

Antes de liberar requisições HTTP configuráveis:
- bloquear loopback, redes privadas, link-local, endpoints de metadata e destinos internos;
- validar DNS e cada redirecionamento para reduzir SSRF;
- permitir apenas protocolos e portas aprovados;
- impor timeout, limite de resposta e rate limit;
- assinar webhooks de entrada, validar timestamp e prevenir replay;
- usar allowlist por workspace quando possível.

## 6. Execução segura

- Worker isolado do frontend e da API pública.
- Lista explícita de tipos de nó permitidos; sem `eval`, shell ou código arbitrário no MVP.
- Limites de CPU, memória, duração, payload e concorrência.
- Claim de jobs atômico, lease/heartbeat e recuperação de jobs abandonados.
- Logs com dados mínimos e mensagens sanitizadas.

## 7. Banco e políticas

O SQL atual é um rascunho. Antes de aplicação, revisar constraints, índices, versionamento, `node_runs`, idempotência e políticas de Row-Level Security. Não habilitar RLS com políticas improvisadas antes de validar o fluxo de identidade. Todas as operações sensíveis devem ter testes negativos entre workspaces.

## 8. Checklist de liberação

- [ ] Branch de desenvolvimento separada da produção.
- [ ] Backup e restauração testados.
- [ ] Contrato de identidade validado.
- [ ] RLS e autorização de backend testadas.
- [ ] Segredos fora do frontend, logs e Git.
- [ ] Proteção SSRF e rate limit testados antes de HTTP nodes.
- [ ] Retenção, exportação e exclusão de dados definidas.
- [ ] Auditoria de ações administrativas.
