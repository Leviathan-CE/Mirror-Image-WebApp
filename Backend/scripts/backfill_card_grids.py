#!/usr/bin/env python3
"""Generate card_grid_path WebP faces for existing full-face uploads.

Safe to re-run. Skips cards with no full face on disk.

Usage (from Backend/):
  python scripts/backfill_card_grids.py --dry-run --limit 5
  python scripts/backfill_card_grids.py --set aeratheas_clamity
  python scripts/backfill_card_grids.py
"""

from __future__ import annotations

import argparse
import logging
import re
import sys
from pathlib import Path

# Allow `python scripts/backfill_card_grids.py` from Backend/.
_BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.card_images import write_card_grid_webp  # noqa: E402
from app.db import get_connection  # noqa: E402

logger = logging.getLogger("backfill_card_grids")

THUMBNAILS_DIR = _BACKEND_ROOT / "app" / "thumbnails"


def _resolve_face_file(stored_path: str) -> Path | None:
    if not stored_path:
        return None
    key = stored_path.replace("\\", "/").lstrip("/")
    if key.lower().startswith("thumbnails/"):
        key = key[len("thumbnails/") :]
    candidate = (THUMBNAILS_DIR / key).resolve()
    try:
        base = THUMBNAILS_DIR.resolve()
    except OSError:
        return None
    if not candidate.is_relative_to(base):
        return None
    if not candidate.is_file():
        return None
    return candidate


def backfill(
    *,
    dry_run: bool,
    limit: int | None,
    set_slug: str | None,
    force: bool,
) -> int:
    where = ["c.card_thumbnail_path IS NOT NULL"]
    params: dict = {}
    if set_slug:
        where.append(
            "c.card_thumbnail_path LIKE %(set_pattern)s"
        )
        params["set_pattern"] = f"thumbnails/{set_slug}/%"
    if not force:
        where.append(
            "(c.card_grid_path IS NULL OR BTRIM(c.card_grid_path) = '')"
        )

    sql = f"""
        SELECT
            c.id,
            c.card_thumbnail_path,
            c.card_grid_path
          FROM cards c
         WHERE {" AND ".join(where)}
         ORDER BY c.id ASC
    """
    if limit is not None and limit > 0:
        sql += " LIMIT %(limit)s"
        params["limit"] = limit

    processed = 0
    written = 0
    skipped = 0
    failed = 0

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()

        for row in rows:
            card_id = int(row[0])
            thumb_path = row[1] or ""
            processed += 1

            face = _resolve_face_file(thumb_path)
            if face is None:
                logger.warning(
                    "skip card %s — missing face file (%s)",
                    card_id,
                    thumb_path,
                )
                skipped += 1
                continue

            # Sibling of the on-disk face so legacy names stay aligned.
            face_stem = face.name
            if "_thumbnail." in face_stem.lower():
                base = re.sub(
                    r"_thumbnail\.[^.]+$",
                    "",
                    face_stem,
                    flags=re.IGNORECASE,
                )
            else:
                base = face.stem
            grid_name = f"{base}_grid.webp"
            set_dir = face.parent
            try:
                set_rel = set_dir.relative_to(THUMBNAILS_DIR)
                set_slug_val = set_rel.as_posix()
            except ValueError:
                logger.warning(
                    "skip card %s — face outside thumbnails dir",
                    card_id,
                )
                skipped += 1
                continue
            grid_rel = f"thumbnails/{set_slug_val}/{grid_name}"
            grid_file = set_dir / grid_name

            if dry_run:
                logger.info(
                    "dry-run card %s → %s (from %s, %s bytes)",
                    card_id,
                    grid_rel,
                    face.name,
                    face.stat().st_size,
                )
                written += 1
                continue

            try:
                data = face.read_bytes()
                write_card_grid_webp(data, grid_file)
            except Exception as e:
                logger.error(
                    "grid failed for card %s: %s",
                    card_id,
                    e,
                )
                failed += 1
                continue

            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE cards
                       SET card_grid_path = %(grid_path)s,
                           updated_at = NOW()
                     WHERE id = %(card_id)s
                    """,
                    {
                        "grid_path": grid_rel,
                        "card_id": card_id,
                    },
                )
            conn.commit()
            written += 1
            logger.info(
                "card %s grid → %s (%s bytes)",
                card_id,
                grid_rel,
                grid_file.stat().st_size,
            )

    logger.info(
        "done processed=%s written=%s skipped=%s failed=%s dry_run=%s",
        processed,
        written,
        skipped,
        failed,
        dry_run,
    )
    return 0 if failed == 0 else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Backfill WebP card grid faces.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Log work without writing files or DB.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Max cards to process.",
    )
    parser.add_argument(
        "--set",
        dest="set_slug",
        default=None,
        help="Only this set slug (e.g. aeratheas_clamity).",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Regenerate even when card_grid_path is set.",
    )
    parser.add_argument(
        "-v",
        "--verbose",
        action="store_true",
        help="Debug logging.",
    )
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(levelname)s %(message)s",
    )
    return backfill(
        dry_run=args.dry_run,
        limit=args.limit,
        set_slug=args.set_slug,
        force=args.force,
    )


if __name__ == "__main__":
    raise SystemExit(main())
