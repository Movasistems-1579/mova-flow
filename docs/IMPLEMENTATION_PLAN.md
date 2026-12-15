# MOVA Flow | Plano técnico de implementação

## Fase 0: preparação local (atual)
- [x] Estrutura inicial de frontend e domínios.
- [x] Arquitetura e roadmap.
- [x] Especificação do motor de automações.
- [x] Modelo de segurança e isolamento multi-workspace.
- [x] Contrato inicial de API.
- [x] Registro de decisões e dependências.
- [x] Tipos e validador inicial de definição de fluxo.
- [x] Checklist de criação segura da branch e portões de segurança.
- [ ] Instalar dependências e executar build/testes em ambiente local.

## Fase 1: ambiente isolado
- [ ] Confirmar exclusividade do projeto Neon.
- [ ] Criar branch de desenvolvimento sem compute inicialmente, após verificar custo.
- [ ] Criar repositório GitHub dedicado, privado por padrão.
- [ ] Fazer primeiro commit e configurar proteção de branch.
- [ ] Documentar como restaurar e descartar o ambiente de desenvolvimento.

## Fase 2: identidade e dados
- [ ] Validar integração Neon Auth/Better Auth.
- [ ] Definir workspace inicial e membership.
- [ ] Revisar e versionar schema SQL, incluindo workflow_versions, node_runs e idempotência.
- [ ] Implementar autorização no backend e políticas RLS.
- [ ] Testar isolamento entre workspaces com testes positivos e negativos.

## Fase 3: API e motor mínimo
- [ ] Implementar API autenticada.
- [x] Implementar validação inicial do grafo.
- [ ] Completar schemas de configuração dos nós e testes automatizados.
- [ ] Implementar fila e worker com claim atômico.
- [ ] Implementar `manual_trigger`, `set_values`, `condition` e `finish`.
- [ ] Implementar logs sanitizados, timeout, cancelamento e retry manual.

## Fase 4: interface funcional
- [ ] Conectar listagem e edição de fluxos à API.
- [ ] Criar formulário simples de definição, sem editor visual avançado.
- [ ] Criar publicação/versionamento.
- [ ] Criar tela de histórico e detalhe da execução.

## Fase 5: integrações controladas
- [ ] Implementar cofre/referência de segredos.
- [ ] Adicionar controles SSRF e allowlist.
- [ ] Habilitar primeiro conector externo piloto.
- [ ] Implementar webhooks com assinatura e proteção contra replay.

## Fase 6: homologação e produção
- [ ] Testes automatizados e de carga proporcionais ao MVP.
- [ ] Teste de backup/restauração e rollback.
- [ ] Revisão de segurança e privacidade.
- [ ] Estimativa de custos e limites de uso.
- [ ] Aprovação expressa antes de publicar.
