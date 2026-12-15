# MOVA Flow | Arquitetura inicial

## Objetivo
Plataforma independente de automação de processos, integrações e acompanhamento de execuções, integrante do ecossistema MOVA Business.

## Princípios
- Código, dados e permissões próprios do MOVA Flow.
- Não compartilhar tabelas nem aplicar migrations em MOVA Gestão ou MOVA Connect.
- SSO com MOVA Business é uma meta, não uma integração presumida. O contrato de identidade entre apps precisa ser especificado e validado.
- Segredos nunca devem chegar ao navegador nem ser armazenados em texto puro.
- Toda execução deve registrar status, contexto e erros sem expor segredos.
- Evoluir o MVP em módulos pequenos, sem construir um motor complexo antes de validar requisitos.

## Stack proposta
- Frontend: React + TypeScript + Vite.
- Banco: PostgreSQL no projeto Neon indicado, somente após confirmar exclusividade e criar ambiente de desenvolvimento separado.
- Identidade: Neon Auth / Better Auth existente, sujeito a validação de compatibilidade e isolamento.
- Backend/execução: definir após especificar gatilhos, filas, webhooks e execução assíncrona. Não executar automações no frontend.
- Versionamento: repositório GitHub próprio.
- Hospedagem: Cloudflare Pages como opção futura, sem publicação nesta etapa.

## Domínios iniciais
1. Workspaces e membros.
2. Workflows e definições versionáveis.
3. Integrações e referências seguras a credenciais.
4. Execuções e registros de resultado/erro.

## Fluxo lógico
Um evento inicia a execução; o serviço carrega a versão publicada do fluxo; nós são executados com limites, timeout e retry; cada etapa registra estado; a execução termina como succeeded, failed ou cancelled.

## Fora do primeiro MVP
Construtor visual sofisticado, catálogo extenso de conectores, agentes autônomos com permissões amplas, marketplace, billing e SSO entre apps antes do contrato de identidade.
