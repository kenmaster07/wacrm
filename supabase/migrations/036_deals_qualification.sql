-- ============================================================
-- Deal qualification (ChatPro Video 6 parity):
--   * deals.qualified_at — set when an agent marks a deal/lead
--     as qualified from the pipeline board's three-dot menu.
--   * deals.qualified_by — who qualified it, FK to profiles.id.
--
-- Idempotent: safe to run multiple times.
-- ============================================================

ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS qualified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS qualified_by UUID REFERENCES profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_deals_qualified_at ON deals(qualified_at) WHERE qualified_at IS NOT NULL;
