-- ============================================================
-- 040_flow_ai_key_rotation.sql — ChatPro Video 9 parity: per-flow
-- "API Key Propia" with multi-key rotation ("Key válida — N keys con
-- rotación") on the Motor IA tab, plus the 3 additional providers
-- (Gemini, Groq, DeepSeek) the flow_ai_config.provider CHECK already
-- allowed since migration 038 but had no working adapter for.
--
-- One row per key (not a comma-joined column) so each key tracks its
-- own rotation/rate-limit state independently — a 429 on key #2
-- shouldn't block key #1 and #3 from still being used.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS flow_ai_api_keys (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_ai_config_id   uuid NOT NULL REFERENCES flow_ai_config(id) ON DELETE CASCADE,
  account_id          uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- AES-256-GCM-encrypted, same convention as ai_configs.api_key.
  api_key_encrypted   text NOT NULL,
  is_valid            boolean NOT NULL DEFAULT true,
  last_validated_at   timestamptz,
  last_used_at        timestamptz,
  rate_limited_until  timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flow_ai_api_keys_config ON flow_ai_api_keys(flow_ai_config_id);

ALTER TABLE flow_ai_api_keys ENABLE ROW LEVEL SECURITY;

-- Tighter than flow_ai_config itself (admin+ for read, not just
-- write) — these rows hold encrypted secrets, not just settings.
DROP POLICY IF EXISTS flow_ai_api_keys_select ON flow_ai_api_keys;
CREATE POLICY flow_ai_api_keys_select ON flow_ai_api_keys FOR SELECT
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS flow_ai_api_keys_insert ON flow_ai_api_keys;
CREATE POLICY flow_ai_api_keys_insert ON flow_ai_api_keys FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS flow_ai_api_keys_delete ON flow_ai_api_keys;
CREATE POLICY flow_ai_api_keys_delete ON flow_ai_api_keys FOR DELETE
  USING (is_account_member(account_id, 'admin'));
