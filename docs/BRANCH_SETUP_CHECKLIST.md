# Checklist para configurar `mova-flow-dev`

## Identificadores já conhecidos

- Neon project: `odd-leaf-06591031`
- Organization: `org-misty-unit-88972246`
- Parent branch: `br-patient-leaf-b6czv8rj` (`production`)
- Database: `neondb`
- Region: `aws-sa-east-1`

## Antes de criar

- [ ] Confirmar que o projeto Neon é exclusivo do MOVA Flow.
- [ ] Conferir novamente plano, limites e possíveis custos de armazenamento/compute.
- [ ] Aprovar expressamente a criação da branch.
- [ ] Criar `mova-flow-dev` como filha de `production`, sem compute inicialmente.
- [ ] Confirmar que `production` continua como default e não foi modificada.
- [ ] Inspecionar a nova branch e verificar que o schema `public` está vazio.
- [ ] Obter conexão da branch de desenvolvimento por mecanismo seguro, sem expor senha em chat.

## Depois da criação

- [ ] Configurar variáveis locais em `.env` (não versionar o arquivo).
- [ ] Revisar autenticação Neon Auth/Better Auth antes de integrar.
- [ ] Revisar o SQL e implementar RLS/policies antes de qualquer migration.
- [ ] Fazer backup/exportação lógica do schema de desenvolvimento antes de mudanças relevantes.
- [ ] Manter deploy desativado até aprovação específica.

## Proibido nesta etapa

- Alterar `production`.
- Mudar a branch default.
- Executar migrations na branch principal.
- Criar compute sem verificar custo e autorização.
- Publicar no Cloudflare ou conectar sistemas MOVA existentes.
