-- MOVA Flow multiworkspace — schema DEV (Missao 3). NAO aplicado em nenhum
-- D1/banco: rascunho para Worker/D1 dev local e revisao. Producao intocada.
-- Regra central: toda tabela de tenant carrega workspace_id e toda query do
-- backend filtra por ele a partir da sessao validada (nunca do corpo).
CREATE TABLE IF NOT EXISTS mw_workspaces (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL,
  owner_id TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'inicial',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mw_members (
  workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL,
  invited_at TEXT NOT NULL, PRIMARY KEY (workspace_id, user_id));
CREATE TABLE IF NOT EXISTS mw_flows (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
  trigger_json TEXT NOT NULL, conditions_json TEXT NOT NULL DEFAULT '[]',
  actions_json TEXT NOT NULL DEFAULT '[]', version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mw_flows_workspace ON mw_flows(workspace_id);
CREATE TABLE IF NOT EXISTS mw_connectors (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL, credential_ref TEXT NOT NULL, credential_hint TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mw_connectors_workspace ON mw_connectors(workspace_id);
CREATE TABLE IF NOT EXISTS mw_executions (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, flow_id TEXT NOT NULL,
  status TEXT NOT NULL, input_json TEXT NOT NULL, output_json TEXT NOT NULL DEFAULT '{}',
  logs_json TEXT NOT NULL DEFAULT '[]', idempotency_key TEXT, rerun_of TEXT,
  started_at TEXT NOT NULL, finished_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mw_exec_idempotency
  ON mw_executions(workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mw_exec_workspace ON mw_executions(workspace_id, started_at DESC);
CREATE TABLE IF NOT EXISTS mw_audit (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, actor_id TEXT NOT NULL,
  action TEXT NOT NULL, target_id TEXT NOT NULL, at TEXT NOT NULL,
  hash TEXT NOT NULL, prev_hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mw_audit_workspace ON mw_audit(workspace_id, at);
CREATE TABLE IF NOT EXISTS mw_rate_limits (
  workspace_id TEXT NOT NULL, bucket TEXT NOT NULL, window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (workspace_id, bucket, window_start));

-- Missao 4 (dev, nao aplicado): integracoes, sessoes revogaveis e convites.
-- Sessao guarda so o HASH do token; identidade real vem do provedor futuro
-- (MOVA ID/OIDC) — esta tabela e a fronteira de revogacao, nao um login.
CREATE TABLE IF NOT EXISTS mw_integrations (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'configurada',
  connector_id TEXT, config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mw_integrations_workspace ON mw_integrations(workspace_id);
CREATE TABLE IF NOT EXISTS mw_sessions (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL,
  token_sha256 TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL,
  revoked_at TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mw_sessions_workspace_user ON mw_sessions(workspace_id, user_id);
CREATE TABLE IF NOT EXISTS mw_invitations (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, email_sha256 TEXT NOT NULL,
  role TEXT NOT NULL, token_sha256 TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL, accepted_at TEXT, created_by TEXT NOT NULL,
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mw_invitations_workspace ON mw_invitations(workspace_id);
