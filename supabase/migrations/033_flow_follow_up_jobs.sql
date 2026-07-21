-- 033_flow_follow_up_jobs.sql
--
-- Due-message queue for flow follow-ups inside Meta's customer-care
-- window. The UI stores the follow-up intent on flows.trigger_config;
-- the engine materializes one job per flow_run so cron can send it once.

CREATE TABLE IF NOT EXISTS flow_follow_up_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  flow_id UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  flow_run_id UUID NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  run_at TIMESTAMPTZ NOT NULL,
  window_expires_at TIMESTAMPTZ NOT NULL,
  message_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'sent', 'skipped', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT flow_follow_up_message_not_blank CHECK (length(trim(message_text)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_flow_follow_up_jobs_due
  ON flow_follow_up_jobs(run_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_flow_follow_up_jobs_account
  ON flow_follow_up_jobs(account_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_flow_follow_up_jobs_one_per_run
  ON flow_follow_up_jobs(flow_run_id)
  WHERE status IN ('pending', 'running', 'sent');

DROP TRIGGER IF EXISTS set_updated_at ON flow_follow_up_jobs;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON flow_follow_up_jobs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE flow_follow_up_jobs ENABLE ROW LEVEL SECURITY;

-- Read-only for account members so future UI can show scheduled jobs.
-- Writes are service-role driven by the engine/cron.
DROP POLICY IF EXISTS flow_follow_up_jobs_select ON flow_follow_up_jobs;
CREATE POLICY flow_follow_up_jobs_select
  ON flow_follow_up_jobs FOR SELECT
  USING (is_account_member(account_id));
