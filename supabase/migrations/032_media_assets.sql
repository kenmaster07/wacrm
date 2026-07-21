-- 032_media_assets.sql
--
-- Account-scoped media library for reusable flow/chat assets.
-- Storage remains the source of the actual file bytes (`flow-media` /
-- `chat-media` buckets); this table is the searchable catalog the UI can
-- reuse when building message sequences.

CREATE TABLE IF NOT EXISTS media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  bucket TEXT NOT NULL,
  storage_path TEXT,
  public_url TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video', 'audio', 'document')),
  filename TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT,
  source TEXT NOT NULL DEFAULT 'flow_builder',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT media_assets_public_url_not_blank CHECK (length(trim(public_url)) > 0),
  CONSTRAINT media_assets_filename_not_blank CHECK (length(trim(filename)) > 0),
  CONSTRAINT media_assets_bucket_not_blank CHECK (length(trim(bucket)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_media_assets_account_created
  ON media_assets(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_assets_account_type_created
  ON media_assets(account_id, media_type, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_media_assets_account_bucket_path
  ON media_assets(account_id, bucket, storage_path)
  WHERE storage_path IS NOT NULL;

DROP TRIGGER IF EXISTS set_updated_at ON media_assets;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON media_assets
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_assets_select ON media_assets;
CREATE POLICY media_assets_select
  ON media_assets FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS media_assets_insert ON media_assets;
CREATE POLICY media_assets_insert
  ON media_assets FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS media_assets_update ON media_assets;
CREATE POLICY media_assets_update
  ON media_assets FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS media_assets_delete ON media_assets;
CREATE POLICY media_assets_delete
  ON media_assets FOR DELETE
  USING (is_account_member(account_id, 'agent'));
