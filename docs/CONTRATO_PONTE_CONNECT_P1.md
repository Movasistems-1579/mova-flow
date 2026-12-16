# Contrapartida Ponte do contrato Ponte/Connect P1 (dev, sem redeploy)

Achados da homologação 15/12/2026 corrigidos neste branch empilhado na
finalização do Flow: a minimização descartava `descadastrado` (quem saiu
da lista nascia aprovável no Connect) e entregava base legal divergente
(`execucao_de_contrato`).

- Allowlist preserva `descadastrado`, `opt_out`, `bloqueado`,
  `categoria`, `prova_ref`, `consentimento_em`, `contato_id`,
  `total_original`, `canal_aprovacao`, `prazo_entrega`,
  `teste_sem_cliente_real`. E-mail/telefone/documento continuam fora.
- Base legal sai sempre canônica (`execucao_contrato`, forma do Gestão);
  apelidos normalizados na Ponte e também aceitos no Connect.
- Fixture compartilhada e contrato completo vivem no repo do Connect
  (`docs/contrato/ponte-connect-fixture.json`,
  `docs/contrato-ponte-connect.md`, PR P1 do Connect).

Sem merge, sem redeploy da Ponte publicada, sem tocar D1/secrets/
bindings/cron. Redeploy exige reconciliação byte a byte, Worker/D1 dev
e autorização específica.
