# Portões de segurança antes de conectar o banco

1. **Identidade:** definir como o ID de usuário Better Auth será associado a `workspace_members`.
2. **Autorização:** toda operação deve verificar membership e papel no workspace no servidor.
3. **RLS:** habilitar RLS em tabelas multi-tenant e criar políticas testadas. Não aplicar a migration inicial sem esse complemento.
4. **Segredos:** armazenar credenciais fora das tabelas de configuração em texto puro; guardar apenas referências.
5. **HTTP nodes:** bloquear IPs privados/loopback/link-local, validar DNS e redirecionamentos, restringir portas e destinos, limitar tamanho e tempo de resposta.
6. **Execução:** executar no servidor/worker, nunca no browser; limitar concorrência, duração, payload e tentativas.
7. **Logs:** remover tokens, cookies, cabeçalhos de autorização e dados sensíveis.
8. **Auditoria:** registrar ator, workspace, ação e horário sem registrar segredos.
9. **Retenção:** definir prazo para execuções e payloads antes de produção.
10. **Produção:** exigir revisão e autorização separada para migrations e deploy.
