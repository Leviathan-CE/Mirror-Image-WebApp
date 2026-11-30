-- Low-bandwidth library grid derivative (WebP) for card faces.
ALTER TABLE cards
  ADD COLUMN IF NOT EXISTS card_grid_path TEXT DEFAULT NULL;

COMMENT ON COLUMN cards.card_grid_path IS
  'Small WebP grid face derived from card_thumbnail_path (library / deck tiles).';
