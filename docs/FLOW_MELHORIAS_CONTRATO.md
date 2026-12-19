# Contrato dos novos avisos — MOVA Flow (dev, 18/12/2026)

Nada aqui envia mensagem sozinho. Todo aviso nasce `aguardando_aprovacao`
na fila do Connect e só sai com aprovação humana, consentimento e
descadastramento validados.

## Eventos que o Gestão precisa emitir (ainda não emite)

| Evento | Quando | Dados mínimos |
|---|---|---|
| `parcela.vencendo` | parcela vence em até 3 dias | empresa, cliente, valor, vencimento, orçamento |
| `orcamento.parado_5d` | orçamento enviado há 5 dias sem resposta | empresa, cliente, orçamento, dias, valor |
| `movel.entregue` | entrega/montagem concluída | empresa, cliente, projeto/orçamento, data |

`orcamento.aprovado` já emite hoje pela Ponte publicada.

## O que o Flow já faz nesta candidata dev

- Catálogo dos 4 avisos com modelo de mensagem editável no código
  (`src/features/flowImprovements/improvements.ts`).
- Tela Automação: ligar/desligar cada aviso por empresa e histórico
  local do que foi preparado, quando e para quem (simulação marcada).
- Simulação com cliente fictício gera rascunho `aguardando_aprovacao`.

## O que falta para valer de verdade

1. Gestão emitir os 3 eventos novos pela outbox/Ponte, um ponto por vez.
2. Ponte rotear para o Connect por empresa, com idempotência.
3. Connect mostrar na fila de Avisos do dono e só enviar após aprovação,
   com consentimento/descadastramento (Outlook bloqueado até 28/12/2026).
4. Homologação em staging + teste no iPhone antes de publicar.
