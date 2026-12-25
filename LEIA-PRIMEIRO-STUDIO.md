# MOVA Flow Studio 0.23.0-dev
Candidata de homologação. Preserva dashboard e editor da 0.22.1-dev (coleção marcenaria). Nova Oficina Criativa:
- Fichas de projetos e portfólio local por workspace; fotos JPEG/PNG/WebP, até 20 MB na entrada, redimensionadas para armazenamento.
- Vitrine de materiais: cadastro de referências, cor ilustrativa, tipo, fornecedor.
- Comparador deslizante projeto × resultado: duas imagens do usuário.
- Prancha PDF de uma página com foto, medidas, descrição, cliente e marca; anexar manualmente.
- Kit: quatro PNGs (feed, story, banner, carrossel), segundo card se houver duas fotos, vídeo sem áudio 720 × 1280, dependendo do MediaRecorder do navegador.
- Marca por workspace: identidade MOVESCOLAR oficial preexistente quando aplicável; logo próprio proporcional, nome, cor, tipografia.
- Registro manual de aprovação/ajustes: não é aceite digital, mensagem nem assinatura. Editar projeto/marca invalida o status da ficha atual.
- Dados ficam neste navegador, sem sincronização automática; limites do armazenamento local podem exigir exportação e limpeza pelo usuário. Nenhuma integração nova ou mudança na ponte, Supabase, Connect ou Gestão. Não há garantia de isolamento/segurança de servidor para os dados locais.
## Publicação
Não substitua a produção sem backup e aprovação de publicação da versão 0.23.0. Use o ZIP DIST na Cloudflare Pages, projeto mova-flow, não o Worker da ponte. Não mude secrets ou banco. Verifique a abertura, editor, exportações, projetos salvos, cache e possibilidade de rollback.
