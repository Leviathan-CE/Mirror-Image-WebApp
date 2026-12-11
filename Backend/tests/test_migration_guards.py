"""Safety guard in migrations/51_drop_png_card_paths.sql.

Regression test: a `cards` row whose only art lives in the legacy
`card_thumbnail_path` / `illustration_thumbnail_path` columns must block
the destructive column drop, instead of silently losing that art forever
(no backfill tool reads those columns anymore). See
Backend/sql/migrations/51_drop_png_card_paths.sql.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from psycopg2.errors import RaiseException

from app.db import get_connection

_MIGRATION_SQL = (
    Path(__file__).resolve().parents[1]
    / "sql"
    / "migrations"
    / "51_drop_png_card_paths.sql"
).read_text()


def _make_scratch_cards_table(cur) -> None:
    # A session-local temp table named "cards" shadows the real
    # public.cards table for unqualified references in this connection,
    # so the migration's unqualified "cards" resolves here instead.
    cur.execute(
        """
        CREATE TEMP TABLE cards (
            card_grid_path TEXT,
            card_thumbnail_path TEXT,
            card_thumbnail_mime_type TEXT,
            illustration_webp_path TEXT,
            illustration_thumbnail_path TEXT,
            illustration_thumbnail_mime_type TEXT
        )
        """
    )


def _scratch_column_names(cur) -> set[str]:
    cur.execute(
        """
        SELECT column_name
          FROM information_schema.columns
         WHERE table_name = 'cards'
           AND table_schema LIKE 'pg_temp%'
        """
    )
    return {row[0] for row in cur.fetchall()}


def _run_migration_expecting_block(cur) -> None:
    # A savepoint lets us recover the transaction after the expected
    # RAISE EXCEPTION, instead of leaving it aborted for the rest of
    # this test's queries.
    cur.execute("SAVEPOINT before_migration")
    with pytest.raises(RaiseException):
        cur.execute(_MIGRATION_SQL)
    cur.execute("ROLLBACK TO SAVEPOINT before_migration")


def test_guard_blocks_drop_when_grid_not_backfilled(require_db: None) -> None:
    with get_connection() as conn:
        with conn.cursor() as cur:
            _make_scratch_cards_table(cur)
            cur.execute(
                """
                INSERT INTO cards (card_grid_path, card_thumbnail_path)
                VALUES (NULL, 'thumbnails/set/old_face.png')
                """
            )
            _run_migration_expecting_block(cur)
            columns = _scratch_column_names(cur)
    assert "card_thumbnail_path" in columns


def test_guard_blocks_drop_when_illustration_not_backfilled(
    require_db: None,
) -> None:
    with get_connection() as conn:
        with conn.cursor() as cur:
            _make_scratch_cards_table(cur)
            cur.execute(
                """
                INSERT INTO cards (
                    card_grid_path,
                    illustration_webp_path,
                    illustration_thumbnail_path
                ) VALUES (
                    'thumbnails/set/new_grid.webp',
                    NULL,
                    'thumbnails/set/old_wash.png'
                )
                """
            )
            _run_migration_expecting_block(cur)
            columns = _scratch_column_names(cur)
    assert "illustration_thumbnail_path" in columns


def test_guard_allows_drop_once_fully_backfilled(require_db: None) -> None:
    with get_connection() as conn:
        with conn.cursor() as cur:
            _make_scratch_cards_table(cur)
            cur.execute(
                """
                INSERT INTO cards (
                    card_grid_path,
                    card_thumbnail_path,
                    illustration_webp_path,
                    illustration_thumbnail_path
                ) VALUES (
                    'thumbnails/set/new_grid.webp',
                    'thumbnails/set/old_face.png',
                    'thumbnails/set/new_wash.webp',
                    'thumbnails/set/old_wash.png'
                )
                """
            )
            cur.execute(_MIGRATION_SQL)
            columns = _scratch_column_names(cur)
    assert "card_thumbnail_path" not in columns
    assert "card_thumbnail_mime_type" not in columns
    assert "illustration_thumbnail_path" not in columns
    assert "illustration_thumbnail_mime_type" not in columns
    assert "card_grid_path" in columns
    assert "illustration_webp_path" in columns


def test_guard_is_a_noop_once_legacy_columns_are_gone(
    require_db: None,
) -> None:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TEMP TABLE cards (
                    card_grid_path TEXT,
                    illustration_webp_path TEXT
                )
                """
            )
            cur.execute(
                """
                INSERT INTO cards (card_grid_path, illustration_webp_path)
                VALUES (NULL, NULL)
                """
            )
            cur.execute(_MIGRATION_SQL)
