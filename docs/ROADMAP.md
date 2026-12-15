# MOVA Flow | Etapas de implementação

## Preparado localmente
- [x] Estrutura React + TypeScript + Vite.
- [x] Esqueleto inicial de navegação e módulos.
- [x] Tipos de domínio.
- [x] Exemplo de variáveis de ambiente sem segredos.
- [x] Rascunho SQL inicial, não aplicado.
- [x] Documentação de arquitetura e limites de segurança.

## Pendente de confirmação/acesso
- [ ] Confirmar que `odd-leaf-06591031` é exclusivo do MOVA Flow.
- [ ] Criar branch `mova-flow-dev` a partir de `br-patient-leaf-b6czv8rj`, sem compute inicial; avaliar eventual cobrança de armazenamento.
- [ ] Criar repositório GitHub dedicado e definir acesso.
- [ ] Definir mapeamento do usuário Neon Auth para `workspace_members`.
- [ ] Revisar e aplicar migrations somente na branch de desenvolvimento aprovada.
- [ ] Configurar backend seguro para credenciais, webhooks e execução assíncrona.
- [ ] Testar autenticação, autorização por workspace e isolamento entre organizações.
- [ ] Escolher e configurar hospedagem após validação de custos.

## Critérios antes de produção
Backup/restauração testados; migrations revisadas; autorização e isolamento testados; segredos fora do frontend/repositório; logs sem tokens ou senhas; rollback documentado.
