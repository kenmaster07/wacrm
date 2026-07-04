-- 031_whatsapp_provider.sql
-- ---------------------------------------------------------------------------
-- Add a provider switch to whatsapp_config so an account can send/receive
-- through EITHER the Meta Cloud API (default, unchanged) OR YCloud (a BSP
-- that supports WhatsApp coexistence — business app on the phone + API).
--
-- Additive and backward-compatible: every existing row defaults to 'meta',
-- so the current Meta path behaves exactly as before. Nothing here touches
-- phone_number_id / access_token semantics for Meta.
-- ---------------------------------------------------------------------------

-- Which backend this account talks to.
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'meta'
    CHECK (provider IN ('meta', 'ycloud'));

-- YCloud requires the sender's phone in E.164 (e.g. +59171234567) on every
-- send. Meta identifies the sender by phone_number_id instead, so this stays
-- NULL for Meta rows. For YCloud rows the API key is stored (encrypted) in the
-- existing access_token column, mirroring how the Meta token is stored.
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS ycloud_from TEXT;

-- Secret used to verify the HMAC-SHA256 signature YCloud puts on every
-- webhook POST (header carries a timestamp `t` and signature `s`; the signed
-- payload is `{t}.{raw body}`). Stored encrypted (AES-256-GCM) like the token.
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS webhook_secret TEXT;
