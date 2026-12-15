# MOVA Flow | Pendências para a sessão com o responsável

Este documento reúne somente decisões e acessos que não devem ser presumidos pela equipe técnica.

## Já preparado sem acesso externo
- [x] Estrutura React + TypeScript + Vite.
- [x] Documentação de arquitetura, API, segurança, tenancy e motor MVP.
- [x] SQL inicial de referência, não aplicado.
- [x] Validador local de definições de fluxo.
- [x] Testes automatizados do validador adicionados ao projeto.
- [x] Dependências com versões fixadas para builds reproduzíveis.
- [x] Checklist de branch e variáveis de ambiente.

## Decisões necessárias
1. Confirmar se `odd-leaf-06591031` será exclusivo do MOVA Flow.
2. Autorizar a criação de `mova-flow-dev` a partir de `production`.
3. Definir teto de custo aceitável para Neon (idealmente R$ 0 enquanto protótipo).
4. Confirmar qual conta/organização GitHub deve receber o repositório e seu nome.
5. Confirmar se o MVP usará Neon Auth (Better Auth já presente no projeto) como identidade inicial.
6. Definir e-mail remetente e provedor apenas quando o módulo de e-mail entrar no escopo; não compartilhar senhas ou chaves no chat.

## Acessos que o responsável fará
- Autorizar a conexão do Neon já conectado e aprovar a criação da branch.
- Autorizar/conectar GitHub se ainda não estiver conectado.
- Criar secrets/variáveis nos painéis dos provedores quando chegar a fase de integração.

## Regras de segurança mantidas
- Não alterar `production` nem torná-la branch de desenvolvimento.
- Não executar migrations antes de revisar identidade, RLS e políticas multi-tenant.
- Não publicar no Cloudflare sem autorização explícita.
- Não reutilizar dados de MOVA Gestão ou MOVA Connect.
- Não enviar credenciais privadas pelo chat.
