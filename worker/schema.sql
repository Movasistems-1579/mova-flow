CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rules (id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, external_id TEXT NOT NULL, workspace_id TEXT NOT NULL,
  type TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL,
  payload_json TEXT NOT NULL, result_json TEXT, reason TEXT,
  rule_id TEXT, action_id TEXT, destination TEXT,
  test INTEGER NOT NULL DEFAULT 0, occurred_at TEXT, received_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY, action_id TEXT NOT NULL, destination TEXT NOT NULL,
  workspace_id TEXT NOT NULL, caused_by TEXT, rule_id TEXT, data_json TEXT NOT NULL,
  status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5,
  next_attempt_at TEXT, last_error TEXT, result_json TEXT,
  test INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  idempotency_key TEXT, claim_token TEXT, claim_expires_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_events_workspace_external ON events(workspace_id, external_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_idempotency ON outbox(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_events_received ON events(received_at DESC);
CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT NOT NULL, ip_hash TEXT NOT NULL, window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (bucket, ip_hash, window_start));
