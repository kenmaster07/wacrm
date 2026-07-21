-- 034_commerce_events.sql
--
-- Lightweight commercial event log. Step 6 records "sale detected"
-- without creating pipeline deals yet; Step 9 can consume these rows to
-- create/update deals once pipeline mapping is configured.

CREATE TABLE IF NOT EXISTS commerce_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  flow_id UUID REFERENCES flows(id) ON DELETE SET NULL,
  flow_run_id UUID REFERENCES flow_runs(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('sale_detected', 'payment_proof_received')),
  source TEXT NOT NULL DEFAULT 'flow',
  confidence NUMERIC(4,3) NOT NULL DEFAULT 0.800,
  summary TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commerce_events_account_created
  ON commerce_events(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commerce_events_contact_created
  ON commerce_events(contact_id, created_at DESC);

ALTER TABLE commerce_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS commerce_events_select ON commerce_events;
CREATE POLICY commerce_events_select
  ON commerce_events FOR SELECT
  USING (is_account_member(account_id));

-- Extend flow_run_events audit types introduced by the scheduler and
-- commerce steps. Constraint name is Postgres' default for this column.
ALTER TABLE flow_run_events
  DROP CONSTRAINT IF EXISTS flow_run_events_event_type_check;

ALTER TABLE flow_run_events
  ADD CONSTRAINT flow_run_events_event_type_check CHECK (event_type IN (
    'started',
    'node_entered',
    'message_sent',
    'reply_received',
    'fallback_fired',
    'handoff',
    'timeout',
    'error',
    'completed',
    'follow_up_sent',
    'follow_up_failed',
    'sale_detected'
  ));
