-- ============================================================
-- 041_number_warmer.sql — ChatPro Video 7 parity: WhatsApp number
-- warmup (anti-ban ramp-up for a newly connected or long-idle number).
--
-- Deliberate deviation from the source video: ChatPro manages several
-- WhatsApp "bots" per account with tabs to switch between them.
-- wacrm's whatsapp_config carries a hard UNIQUE(account_id) — one
-- connected number per account, full stop (migration 017). So this is
-- ONE warmup session per account, not per-bot; the video's "Red
-- ChatPro" cross-tenant mode is dropped entirely (the memory notes
-- even ChatPro's own presenter doesn't use it, and it would mean
-- routing warmup traffic between unrelated accounts — a real privacy/
-- abuse surface this app has no reason to take on).
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS warmup_sessions (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id             uuid NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  template               text NOT NULL DEFAULT 'standard'
                           CHECK (template IN ('standard', 'aggressive', 'conservative', 'post_ban')),
  mode                   text NOT NULL DEFAULT 'seed_numbers'
                           CHECK (mode IN ('seed_numbers', 'my_contacts')),
  status                 text NOT NULL DEFAULT 'idle'
                           CHECK (status IN ('idle', 'running', 'paused', 'completed')),
  day                    integer NOT NULL DEFAULT 1,
  sent_today             integer NOT NULL DEFAULT 0,
  total_sent             integer NOT NULL DEFAULT 0,
  warmup_score           integer NOT NULL DEFAULT 0 CHECK (warmup_score BETWEEN 0 AND 100),
  send_window_start      time NOT NULL DEFAULT '08:00',
  send_window_end        time NOT NULL DEFAULT '21:00',
  pause_weekends         boolean NOT NULL DEFAULT false,
  notification_email     text,
  notification_whatsapp  text,
  started_at             timestamptz,
  last_sent_at           timestamptz,
  last_day_rollover_at   date,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS warmup_seed_numbers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES warmup_sessions(id) ON DELETE CASCADE,
  phone       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS warmup_messages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   uuid NOT NULL REFERENCES warmup_sessions(id) ON DELETE CASCADE,
  text         text NOT NULL CHECK (char_length(text) <= 200),
  usage_count  integer NOT NULL DEFAULT 0,
  is_default   boolean NOT NULL DEFAULT false,
  position     integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS warmup_message_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES warmup_sessions(id) ON DELETE CASCADE,
  to_phone    text NOT NULL,
  message_text text NOT NULL,
  sent_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS warmup_alerts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES warmup_sessions(id) ON DELETE CASCADE,
  type        text NOT NULL CHECK (type IN ('daily_limit_reached', 'template_completed', 'send_failed', 'paused')),
  message     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_warmup_seed_numbers_session ON warmup_seed_numbers(session_id);
CREATE INDEX IF NOT EXISTS idx_warmup_messages_session ON warmup_messages(session_id);
CREATE INDEX IF NOT EXISTS idx_warmup_message_log_session ON warmup_message_log(session_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_warmup_alerts_session ON warmup_alerts(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_warmup_sessions_running ON warmup_sessions(status) WHERE status = 'running';

ALTER TABLE warmup_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE warmup_seed_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE warmup_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE warmup_message_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE warmup_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS warmup_sessions_select ON warmup_sessions;
CREATE POLICY warmup_sessions_select ON warmup_sessions FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS warmup_sessions_write ON warmup_sessions;
CREATE POLICY warmup_sessions_write ON warmup_sessions FOR ALL USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS warmup_seed_numbers_all ON warmup_seed_numbers;
CREATE POLICY warmup_seed_numbers_all ON warmup_seed_numbers FOR ALL USING (
  EXISTS (SELECT 1 FROM warmup_sessions s WHERE s.id = warmup_seed_numbers.session_id AND is_account_member(s.account_id, 'agent'))
);

DROP POLICY IF EXISTS warmup_messages_all ON warmup_messages;
CREATE POLICY warmup_messages_all ON warmup_messages FOR ALL USING (
  EXISTS (SELECT 1 FROM warmup_sessions s WHERE s.id = warmup_messages.session_id AND is_account_member(s.account_id, 'agent'))
);

DROP POLICY IF EXISTS warmup_message_log_select ON warmup_message_log;
CREATE POLICY warmup_message_log_select ON warmup_message_log FOR SELECT USING (
  EXISTS (SELECT 1 FROM warmup_sessions s WHERE s.id = warmup_message_log.session_id AND is_account_member(s.account_id))
);

DROP POLICY IF EXISTS warmup_alerts_select ON warmup_alerts;
CREATE POLICY warmup_alerts_select ON warmup_alerts FOR SELECT USING (
  EXISTS (SELECT 1 FROM warmup_sessions s WHERE s.id = warmup_alerts.session_id AND is_account_member(s.account_id))
);
