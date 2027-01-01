# Cérebro → Flow Implementation Plan
> Use superpowers:executing-plans. Test-first; separate candidate from deployed apps; no production changes.
Goal: uma transferência direta de rascunho institucional editável.
Spec: ../specs/2027-01-01-cerebro-flow-design.md
- [ ] Testar contrato: UUID, marcas, origens, campos vazios, limites, dados excedentes, armazenamento isolado, duplicata, cota, erro.
- [ ] Implementar contrato e persistência local sem substituir rascunhos antigos.
- [ ] Ligar transferência ao AppShell e editor, com aprovação desmarcada, lista de rascunhos locais e nenhuma ação de publicação.
- [ ] Adicionar envio no Cérebro privado, exclusivamente origin Flow, confirmar conteúdo público, timeout e confirmação de gravação.
- [ ] Teste Chromium nas duas origens; regressão integral Flow + Cérebro; backup e prévia, aguardar GO.
