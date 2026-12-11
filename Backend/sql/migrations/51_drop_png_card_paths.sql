-- Face + wash are Unity-encoded WebP only (card_grid_path /
-- illustration_webp_path). Drop unused PNG master columns.
--
-- Safety: a card whose only art lives in the legacy PNG columns has no
-- other source for that art. Dropping those columns before every such
-- card is backfilled into card_grid_path / illustration_webp_path would
-- permanently delete its art with no way to recover it. Refuse the drop
-- while any card still needs that backfill. Re-run this file once the
-- backfill is done; it is a no-op once the legacy columns are gone.
DO $$
DECLARE
  has_card_thumbnail boolean;
  has_illustration_thumbnail boolean;
  unmigrated_grid integer := 0;
  unmigrated_art integer := 0;
BEGIN
  SELECT EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_name = 'cards'
       AND column_name = 'card_thumbnail_path'
  ) INTO has_card_thumbnail;

  SELECT EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_name = 'cards'
       AND column_name = 'illustration_thumbnail_path'
  ) INTO has_illustration_thumbnail;

  IF has_card_thumbnail THEN
    EXECUTE
      'SELECT COUNT(*) FROM cards'
      ' WHERE card_thumbnail_path IS NOT NULL'
      '   AND card_grid_path IS NULL'
      INTO unmigrated_grid;
  END IF;

  IF has_illustration_thumbnail THEN
    EXECUTE
      'SELECT COUNT(*) FROM cards'
      ' WHERE illustration_thumbnail_path IS NOT NULL'
      '   AND illustration_webp_path IS NULL'
      INTO unmigrated_art;
  END IF;

  IF unmigrated_grid > 0 OR unmigrated_art > 0 THEN
    RAISE EXCEPTION
      'Refusing to drop legacy card image columns: % card(s) missing'
      ' card_grid_path, % card(s) missing illustration_webp_path.'
      ' Backfill those WebP columns for every card before re-running'
      ' this migration.',
      unmigrated_grid,
      unmigrated_art;
  END IF;
END $$;

ALTER TABLE cards
  DROP COLUMN IF EXISTS card_thumbnail_path,
  DROP COLUMN IF EXISTS card_thumbnail_mime_type,
  DROP COLUMN IF EXISTS illustration_thumbnail_path,
  DROP COLUMN IF EXISTS illustration_thumbnail_mime_type;

COMMENT ON COLUMN cards.card_grid_path IS
  'Framed face WebP from Unity (POST /cards/{id}/thumbnail or /grid).';
COMMENT ON COLUMN cards.illustration_webp_path IS
  'Illustration-only WebP from Unity (POST /cards/{id}/art); API card_art_path.';
