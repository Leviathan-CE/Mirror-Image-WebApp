-- Low-bandwidth illustration-only WebP (no card frame).
ALTER TABLE cards
  ADD COLUMN IF NOT EXISTS illustration_webp_path TEXT DEFAULT NULL;

COMMENT ON COLUMN cards.illustration_webp_path IS
  'WebP derivative of illustration_thumbnail_path (deck wash / UI art).';
