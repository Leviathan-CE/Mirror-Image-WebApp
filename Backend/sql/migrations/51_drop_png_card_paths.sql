-- Face + wash are Unity-encoded WebP only (card_grid_path /
-- illustration_webp_path). Drop unused PNG master columns.
ALTER TABLE cards
  DROP COLUMN IF EXISTS card_thumbnail_path,
  DROP COLUMN IF EXISTS card_thumbnail_mime_type,
  DROP COLUMN IF EXISTS illustration_thumbnail_path,
  DROP COLUMN IF EXISTS illustration_thumbnail_mime_type;

COMMENT ON COLUMN cards.card_grid_path IS
  'Framed face WebP from Unity (POST /cards/{id}/thumbnail or /grid).';
COMMENT ON COLUMN cards.illustration_webp_path IS
  'Illustration-only WebP from Unity (POST /cards/{id}/art); API card_art_path.';
