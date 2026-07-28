-- ============================================================
-- 042_payments_ocr.sql — ChatPro Video 5 parity: manual payment
-- registration, payment type, approval status, and surfacing rejected
-- OCR attempts (previously silently dropped — see webhook/route.ts).
--
-- Extends the existing commerce_events/deals plumbing (034, 001)
-- rather than a parallel payments table — commerce_events was already
-- explicitly designed as the event log both the automatic AI-vision
-- path and this manual path feed into.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE commerce_events
  DROP CONSTRAINT IF EXISTS commerce_events_event_type_check;
ALTER TABLE commerce_events
  ADD CONSTRAINT commerce_events_event_type_check
  CHECK (event_type IN ('sale_detected', 'payment_proof_received', 'manual_payment'));

ALTER TABLE commerce_events
  ADD COLUMN IF NOT EXISTS payment_type TEXT NOT NULL DEFAULT 'normal'
    CHECK (payment_type IN ('normal', 'upsell', 'remarketing')),
  -- NULL = not yet evaluated (only used transiently); every row this
  -- app writes going forward sets one of the three.
  ADD COLUMN IF NOT EXISTS approval_status TEXT
    CHECK (approval_status IN ('approved', 'rejected', 'manual'));

CREATE INDEX IF NOT EXISTS idx_commerce_events_flow_type
  ON commerce_events(flow_id, event_type)
  WHERE event_type IN ('payment_proof_received', 'manual_payment');

-- INSERT was missing entirely (only SELECT existed — every write so
-- far went through the service-role webhook path). The manual
-- "Registrar Pago" modal writes through the caller's own RLS-scoped
-- client, so it needs one.
DROP POLICY IF EXISTS commerce_events_insert ON commerce_events;
CREATE POLICY commerce_events_insert
  ON commerce_events FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

-- Carries the same type breakdown onto the deal itself so the
-- pipeline board and any deal-level reporting can group by it too,
-- not just the commerce_events log.
ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS payment_type TEXT
    CHECK (payment_type IN ('normal', 'upsell', 'remarketing'));
