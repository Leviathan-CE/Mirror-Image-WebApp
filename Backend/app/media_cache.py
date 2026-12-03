"""Cache-Control policy for signed /media responses."""

from __future__ import annotations

import logging

from psycopg2 import OperationalError

from app.db import get_connection

logger = logging.getLogger(__name__)

# Published + preview art may be stored by the browser; ?v= busts on re-upload.
LONG_CACHE_CONTROL = "public, max-age=86400, immutable"
# Not-published / unknown / classified-adjacent stay uncached.
NO_STORE_CACHE_CONTROL = "no-store"

_LONG_CACHE_STATUSES = frozenset({"published", "preview"})


def card_publish_status_for_media_key(key: str) -> str | None:
    """
    Publish status for card art matching this media key, or None if not card art.

    Keys are storage_key form (no ``thumbnails/`` prefix). Matches full face,
    illustration, or grid path columns.
    """
    if not key:
        return None
    if key.startswith("decks/") or key.startswith("system/"):
        return None

    full = f"thumbnails/{key}"
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT COALESCE(pc.published, 'not published')
                      FROM cards c
                      LEFT JOIN publish_cards pc
                        ON pc.card_id = c.id
                     WHERE c.card_thumbnail_path IN (%(full)s, %(key)s)
                        OR c.illustration_thumbnail_path
                           IN (%(full)s, %(key)s)
                        OR c.illustration_webp_path
                           IN (%(full)s, %(key)s)
                        OR c.card_grid_path IN (%(full)s, %(key)s)
                     LIMIT 1
                    """,
                    {"full": full, "key": key},
                )
                row = cur.fetchone()
    except OperationalError as e:
        logger.warning("media cache status lookup failed: %s", e)
        return None
    except Exception as e:
        logger.warning("media cache status lookup error: %s", e)
        return None

    if row is None:
        return None
    return str(row[0]).strip().lower() if row[0] is not None else None


def media_cache_control_for_key(key: str) -> str:
    """
    Cache-Control for a signed media key.

    Published and preview card art → long public cache.
    Not published, unknown card match, deck covers, system → no-store.
    """
    status = card_publish_status_for_media_key(key)
    if status in _LONG_CACHE_STATUSES:
        return LONG_CACHE_CONTROL
    return NO_STORE_CACHE_CONTROL
