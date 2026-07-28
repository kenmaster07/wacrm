-- ============================================================
-- Third WhatsApp coexistence provider: an unofficial multi-device QR
-- link (Baileys-style), alongside the existing 'meta' and 'ycloud'
-- providers on whatsapp_config.
--
-- WARNING — unofficial: this connection method is NOT the sanctioned
-- WhatsApp Cloud API / BSP path. It carries real risk of the number
-- being banned by WhatsApp. It also requires a separate always-on
-- companion service (see services/baileys-qr/) that holds the actual
-- multi-device socket — wacrm's serverless deployment only
-- orchestrates it over HTTP + a status-push webhook, it never holds
-- the socket itself.
--
-- Idempotent: safe to run multiple times.
-- ============================================================

ALTER TABLE whatsapp_config DROP CONSTRAINT IF EXISTS whatsapp_config_provider_check;
ALTER TABLE whatsapp_config
  ADD CONSTRAINT whatsapp_config_provider_check CHECK (provider IN ('meta', 'ycloud', 'baileys_qr'));

CREATE TABLE IF NOT EXISTS whatsapp_qr_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'waiting_scan', 'connected', 'expired', 'failed')),
  -- Data URL (image/png;base64,...) or raw QR string — whichever the
  -- companion service returns; the UI renders either.
  qr_payload TEXT,
  session_name TEXT,
  -- Populated once connected.
  phone TEXT,
  expires_at TIMESTAMPTZ,
  connected_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_qr_sessions_account ON whatsapp_qr_sessions(account_id);

ALTER TABLE whatsapp_qr_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_qr_sessions_select ON whatsapp_qr_sessions;
CREATE POLICY whatsapp_qr_sessions_select ON whatsapp_qr_sessions
  FOR SELECT USING (is_account_member(account_id));

-- Writes go through the service-role client only (the qr/start,
-- qr/regenerate, and companion-service webhook routes) — no direct
-- client-side INSERT/UPDATE/DELETE needed, so FOR ALL is intentionally
-- omitted here (mirrors the read-only-to-clients convention used by
-- other engine-owned tables like flow_runs).
