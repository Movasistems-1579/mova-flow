# MOVA Flow Studio · 0.22.1-dev — Coleção Marcenaria
Candidata visual aprovada nos testes locais, baseada em main f2a36823e96fcceef987f445f2105e45bf7b2257. Publicação do site solicitada pelo proprietário; Ponte, banco, Gestão e Connect expressamente fora do escopo. Sem custo adicional.

## Entrega
- Nova dashboard Studio e identidade editorial, navegação desktop/mobile e seis atalhos reais do editor; marca oficial preservada.
- Galeria Coleção Marcenaria: Ambiente em destaque, Detalhes & acabamento, Prancha para cliente, Projeto entregue, Projeto × resultado, Story de obra. Campos, fotos, camadas, tipografia e cores editáveis; miniaturas desenhadas pelo canvas real sobre ilustrações sintéticas (não representam obras reais nem entram no projeto).
- Os 13 modelos anteriores continuam na categoria Outros modelos. Formatos nativos preservados, inclusive 1920×1080 e 1080×1920.
- Proteção de troca de modelo: alerta antes de substituir layout/texto do projeto salvo; fotografia preservada.
- Cache e pacote v0.22.1-dev. Sem mudança na Ponte, dados ou motor de automação.

## Testes
npm run verify: PASS lint, typecheck, 112 Vitest, 20 Node, 53 Worker, 8 scripts = 193 testes; build PASS.
Chromium real: 6 modelos com formatos corretos, demais 13 disponíveis, importação de foto sintética e exportação PNG 1080×1350; 0 erros JS. O pacote HTML independente também passou no mesmo roteiro offline. Para homologar, use scripts/studio-marcenaria-browser.cjs com playwright-core disponível e MOVA_BROWSER_EXECUTABLE; ambiente de teste local, sem chamadas reais.

## Publicação (escopo restrito)
1. Compare os arquivos R$0 com main e a versão atualmente publicada. Não mesclar outros PRs de segurança/integração nem atualizar Worker.
2. Antes do deploy, confirme o projeto exato Cloudflare Pages mova-flow, deployment atual, backup completo do artefato do site e opção de rollback. Não avançar se versão atual estiver divergente do esperado ou outra IA estiver publicando.
3. Homologue o novo dist/ em preview, desktop e iPhone; abra editor e fluxo salvo, exporte arte de teste. Confirmar que a produção continua com envios reais desligados.
4. Publique exclusivamente dist/ no projeto existente via Direct Upload. Não publicar worker/, database/, .env, secrets, docs ou código-fonte. Não publicar outro projeto.
5. Confirme deploy concluído, nova versão/cache, URL https://mova-flow.pages.dev/, checagem dos hashes dos assets e teste de navegação. Se falhar, rollback ao deployment anterior.
6. Não aplicar migrations nem alterar Cloudflare Worker/D1, destinos, cron, secrets, banco e dados. Não enviar mensagens reais. Nenhum custo pago.

A publicação não foi realizada pelo assistente: Cloudflare dashboard não abriu a autenticação (erro de verificação persistente após uma recarga); GET automatizado da URL pública também retornou 403 neste ambiente. Não confundir build aprovado com implantação verificada. Não há backup confirmado do deployment publicado; validar na conta antes de publicar.
