-- ============================================================
-- 039_smart_campaigns.sql — ChatPro Video 8 parity: Smart Campaign
-- wizard (segments, anti-ban pacing, keyword smart-reply, completion
-- webhook).
--
-- Extends the EXISTING `broadcasts`/`broadcast_recipients` tables
-- (001_initial_schema.sql) rather than a parallel campaigns schema —
-- delivery tracking, aggregate-count triggers (003/005), and RLS are
-- all reused unchanged. `template_name` becomes nullable because a
-- smart campaign can send free-text `message_cards` instead of an
-- approved Meta template — the sender (src/lib/campaigns/) branches
-- on which one is set.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE broadcasts
  ALTER COLUMN template_name DROP NOT NULL;

ALTER TABLE broadcasts
  ADD COLUMN IF NOT EXISTS campaign_type text NOT NULL DEFAULT 'broadcast'
    CHECK (campaign_type IN ('broadcast', 'sequence', 'ab_test')),
  ADD COLUMN IF NOT EXISTS event_trigger text,

  -- Step 2: free-text message (mutually exclusive with template_name).
  -- [{ "text": "hola {{nombre}}...", "media_url": null }, ...]
  ADD COLUMN IF NOT EXISTS message_cards jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Step 3: audience.
  ADD COLUMN IF NOT EXISTS segment_type text NOT NULL DEFAULT 'all'
    CHECK (segment_type IN ('all', 'active_conversation', 'inactive_30d', 'by_tag')),
  ADD COLUMN IF NOT EXISTS segment_tag_id uuid REFERENCES tags(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS segment_flow_id uuid REFERENCES flows(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS respect_opt_out boolean NOT NULL DEFAULT true,

  -- Step 4: anti-ban pacing.
  ADD COLUMN IF NOT EXISTS delay_min_seconds integer NOT NULL DEFAULT 30
    CHECK (delay_min_seconds >= 1),
  ADD COLUMN IF NOT EXISTS delay_max_seconds integer NOT NULL DEFAULT 90
    CHECK (delay_max_seconds >= delay_min_seconds),
  ADD COLUMN IF NOT EXISTS daily_limit integer NOT NULL DEFAULT 0 CHECK (daily_limit >= 0),
  ADD COLUMN IF NOT EXISTS send_window_start time,
  ADD COLUMN IF NOT EXISTS send_window_end time,

  -- Step 5: advanced.
  ADD COLUMN IF NOT EXISTS smart_reply_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS smart_reply_keywords text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS smart_reply_flow_id uuid REFERENCES flows(id) ON DELETE SET NULL,
  -- Drip campaign steps are stored for the wizard's sake but NOT
  -- executed yet — see src/lib/campaigns/README or the wizard's own
  -- UI note. [{ "delay_hours": 24, "text": "...", "media_url": null }]
  ADD COLUMN IF NOT EXISTS drip_campaign_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS completion_webhook_url text,
  ADD COLUMN IF NOT EXISTS completion_webhook_sent_at timestamptz;

-- ============================================================
-- Per-recipient pacing: precomputed at launch time so the cron sender
-- doesn't need to reimplement delay/window/daily-limit math on every
-- tick — it just sends whatever is due.
-- ============================================================
ALTER TABLE broadcast_recipients
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_pending_schedule
  ON broadcast_recipients(broadcast_id, scheduled_at)
  WHERE status = 'pending';

-- ============================================================
-- Opt-out — "Respetar opt-out / lista negra" had no backing column
-- anywhere in the app before this.
-- ============================================================
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS opted_out boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS opted_out_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_contacts_opted_out ON contacts(account_id, opted_out)
  WHERE opted_out = true;
