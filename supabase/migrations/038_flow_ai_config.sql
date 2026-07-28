-- ============================================================
-- 038_flow_ai_config.sql — per-flow AI configuration (8 tabs)
--
-- ChatPro Video 3 parity: a flow can carry its own AI setup layered
-- on top of the account's `ai_configs` (029) — the account still
-- supplies the BYO provider key, this table only overrides prompt,
-- model tuning, persona, memory window, and a few behavioural flags.
-- Consumed by `src/lib/ai/flow-config.ts` and dispatched from the
-- flow engine's fallback path (`src/lib/ai/flow-reply.ts`) — when a
-- flow's rigid node graph doesn't match the customer's reply and
-- `is_active` is true here, the AI answers instead of reprompting.
--
-- One row per flow (UNIQUE flow_id). `account_id` is denormalized
-- from `flows.account_id` so RLS doesn't need a join, same
-- convention as `flow_runs`/`flow_nodes`.
--
-- RLS mirrors `ai_configs`: any member (viewer+) may read (the flow
-- editor needs to show the current config), only admin+ may write.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS flow_ai_config (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id                uuid NOT NULL UNIQUE REFERENCES flows(id) ON DELETE CASCADE,
  account_id             uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,

  -- Tab 1: Prompt
  is_active              boolean NOT NULL DEFAULT false,
  system_prompt          text CHECK (char_length(system_prompt) <= 5000),

  -- Tab 2: Motor IA
  -- 'auto' + gemini/groq/deepseek are UI-selectable per the ChatPro
  -- spec but only openai/anthropic actually generate today — see
  -- src/lib/ai/flow-reply.ts. Wiring the rest is Video 09's scope.
  provider               text NOT NULL DEFAULT 'auto'
                           CHECK (provider IN ('auto', 'openai', 'anthropic', 'gemini', 'groq', 'deepseek')),
  model                  text,
  intelligence_level     text NOT NULL DEFAULT 'equilibrado'
                           CHECK (intelligence_level IN ('veloz', 'equilibrado', 'experto', 'razonador')),
  temperature            numeric(3,2) NOT NULL DEFAULT 0.70 CHECK (temperature BETWEEN 0 AND 1),
  max_tokens             integer NOT NULL DEFAULT 500 CHECK (max_tokens BETWEEN 50 AND 4000),

  -- Tab 3: Personalidad
  assistant_name         text,
  forced_language         text,
  welcome_message        text,
  negative_instructions  text,
  -- [{ "user": "...", "assistant": "..." }, ...]
  few_shot_examples      jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Tab 4: Memoria
  memory_window          integer NOT NULL DEFAULT 4 CHECK (memory_window BETWEEN 1 AND 20),

  -- Tab 5: Visión
  vision_enabled         boolean NOT NULL DEFAULT false,

  -- Tab 6: Escalamiento
  escalation_enabled     boolean NOT NULL DEFAULT false,
  escalation_keywords    text[] NOT NULL DEFAULT '{}',
  ai_hours_enabled       boolean NOT NULL DEFAULT false,
  ai_hours_start         time,
  ai_hours_end           time,

  -- Tab 7: Voz — selection only; see flow_ai_config table comment
  -- and BaileysQr-style disclosure in the UI for what's NOT wired
  -- (no TTS provider integrated yet, so this stores intent only).
  voice_enabled          boolean NOT NULL DEFAULT false,
  voice_id               text,

  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flow_ai_config_account ON flow_ai_config(account_id);

ALTER TABLE flow_ai_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS flow_ai_config_select ON flow_ai_config;
CREATE POLICY flow_ai_config_select ON flow_ai_config FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS flow_ai_config_insert ON flow_ai_config;
CREATE POLICY flow_ai_config_insert ON flow_ai_config FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS flow_ai_config_update ON flow_ai_config;
CREATE POLICY flow_ai_config_update ON flow_ai_config FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS flow_ai_config_delete ON flow_ai_config;
CREATE POLICY flow_ai_config_delete ON flow_ai_config FOR DELETE
  USING (is_account_member(account_id, 'admin'));

CREATE OR REPLACE FUNCTION public.update_flow_ai_config_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS flow_ai_config_updated_at ON flow_ai_config;
CREATE TRIGGER flow_ai_config_updated_at
  BEFORE UPDATE ON flow_ai_config
  FOR EACH ROW
  EXECUTE FUNCTION public.update_flow_ai_config_updated_at();

-- ============================================================
-- Tab 8: Multimedia — file items with a per-item trigger mode.
-- ============================================================

CREATE TABLE IF NOT EXISTS flow_ai_multimedia_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_ai_config_id uuid NOT NULL REFERENCES flow_ai_config(id) ON DELETE CASCADE,
  account_id       uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  media_type       text NOT NULL CHECK (media_type IN ('image', 'video', 'audio', 'document')),
  media_url        text NOT NULL,
  caption          text,
  response_text    text CHECK (char_length(response_text) <= 2000),
  trigger_mode     text NOT NULL DEFAULT 'always'
                     CHECK (trigger_mode IN ('keywords', 'always', 'manual')),
  trigger_keywords text[] NOT NULL DEFAULT '{}',
  position         integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flow_ai_multimedia_config ON flow_ai_multimedia_items(flow_ai_config_id);

ALTER TABLE flow_ai_multimedia_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS flow_ai_multimedia_select ON flow_ai_multimedia_items;
CREATE POLICY flow_ai_multimedia_select ON flow_ai_multimedia_items FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS flow_ai_multimedia_insert ON flow_ai_multimedia_items;
CREATE POLICY flow_ai_multimedia_insert ON flow_ai_multimedia_items FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS flow_ai_multimedia_update ON flow_ai_multimedia_items;
CREATE POLICY flow_ai_multimedia_update ON flow_ai_multimedia_items FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS flow_ai_multimedia_delete ON flow_ai_multimedia_items;
CREATE POLICY flow_ai_multimedia_delete ON flow_ai_multimedia_items FOR DELETE
  USING (is_account_member(account_id, 'admin'));
