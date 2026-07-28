-- ============================================================
-- 043_contact_lead_score.sql — ChatPro Video 1 parity: 0-100 lead
-- score per contact, seen in their "Directorio de Contactos" (global
-- audience) but with no schema anywhere in this app to source it
-- from — a genuine gap, not just a missing column on an existing
-- computed value.
--
-- Recomputed periodically (src/lib/contacts/score.ts +
-- /api/contacts/score-cron), not on every write — a heuristic score
-- doesn't need per-message freshness, and computing it inline on
-- every message insert would be wasted work for a value nobody's
-- looking at between dashboard/contacts-list views.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS lead_score INTEGER NOT NULL DEFAULT 0
    CHECK (lead_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS lead_score_updated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_contacts_lead_score ON contacts(account_id, lead_score DESC);
