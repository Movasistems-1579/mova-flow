# MOVA Flow Photo Studio — desenvolvimento local (15/12/2026)

Estado: publicado em produção em 15/12/2026 como MOVA Flow 0.18.1, com autorização expressa do João. Ponte MOVA, banco e credenciais não foram alterados.

## Arquitetura
- `src/features/photoEditor/studioModel.ts`: formatos, ajustes, filtros, camadas, modelos, histórico, recorte, salvamento e nome de exportação.
- `src/features/photoEditor/studioRender.ts`: renderização canvas local, foto com ajustes/filtros, textos, logo oficial, formas, ícones, decorativos e antes/depois.
- `src/app/PhotoEditorPanel.tsx`: interface mobile-first da aba Fotos, ferramentas Foto/Ajustes/Filtros/Texto/Camadas/Modelos/Exportar, gestos de arrastar e pinça, salvamento local.
- `src/app/AppShell.tsx`: aba Modelos passa modelo escolhido ao editor; Automação/Ponte preservadas.
- `src/styles.css`: estilos do Photo Studio somente na aba Fotos, Montserrat 300/400/500.

## Implementado
Ajustes de brilho, contraste, saturação, temperatura, exposição, nitidez, sombras, realces, vinheta e desfoque; 7 filtros com intensidade e antes/depois; textos múltiplos arrastáveis com tamanho, peso Montserrat, cor, espaçamento, alinhamento, opacidade, sombra, contorno, rotação, duplicar/excluir; camadas de foto/texto/logo/formas/ícones/decorativos com ordem, ocultar, duplicar, bloquear, excluir, desfazer/refazer; recorte livre e proporções, zoom/enquadramento, rotação, espelhamento, moldura/margens/borda/cantos; 10 modelos editáveis; exportação 1080×1350, 1080×1080, 1080×1920 e 1920×1080 em PNG/JPG com qualidade JPG; salvamento local do projeto.

## Limitações reais
- Não houve teste físico em iPhone nesta etapa; teste foi build, testes automatizados e preview local HTTP.
- A cópia da foto salva no navegador é reduzida para até 1600 px para caber no armazenamento local; a exportação na mesma sessão usa a foto original em memória.
- Nitidez/sombras/realces são processamento canvas local aproximado, não motor RAW profissional.
- Fonte dos textos fica em Montserrat 300/400/500 para preservar a regra tipográfica da aba Fotos.
- Antes/depois usa segunda foto; comparação de filtro usa divisão antes/depois na foto principal.

## Testar
No iPhone: abrir https://mova-flow.pages.dev/ (atualizar a página se abrir versão antiga), aba Fotos. Local: `npm install`, `npm run dev -- --host 0.0.0.0`.

## Calibração tipográfica 0.18.1 (15/12/2026)

João comparou a cozinha exportada com o post do criado-mudo e pediu ajuste de tudo.
Escala MOVESCOLAR recalibrada pela referência 1080 × 1350 (marca 159 px, subtítulo
148 px, cidade 129 px): marca Montserrat 500 24 px condensada a 88%, subtítulo
400 16 px a 86%, título 500 18 px a 86% e cidade 300 16 px a 84%, tracking 0,
linhas do topo/rodapé nas posições da referência. Vale para os 10 modelos, os
4 formatos (escala pelo lado menor do canvas), prévia e PNG/JPG. Selecionável no editor (Texto ou Modelos) como preset **MOVESCOLAR clássico**;
a opção anterior continua como preset **MOVESCOLAR amplo**. Projeto salvo
antigo migra para o clássico preservando texto e cor. Logo, cores, funções e
Ponte intactos.
