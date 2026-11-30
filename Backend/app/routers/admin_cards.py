"""Admin-only catalogue card routes (publish status + lagality bulk tools)."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from psycopg2 import OperationalError

from app.card_library_query import apply_catalogue_filters, catalogue_order_sql
from app.cards.schemas import CardLibraryItem
from app.db import get_connection
from app.media_urls import signed_media_path
from app.inbox_pubsub import publish_inbox_changed
from app.notifications import (
    emit_card_change,
    fetch_card_notify_states,
)
from app.security import get_current_staff_user_id

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/cards/admin", tags=["admin-cards"])

PUBLISH_STATUSES = ("published", "preview", "not published")


class AdminCardItem(BaseModel):
    """Catalogue row for the admin cards DB console."""

    id: int
    card_name: str
    super_types: list[str] = Field(default_factory=list)
    card_set_name: str
    rarity: str
    lagality: str
    published: str
    is_deprecated: bool = False
    card_art_path: str | None = None
    card_thumbnail_path: str | None = None
    card_grid_path: str | None = None
    card_art_version: int | None = None


class AdminCardLibraryResponse(BaseModel):
    items: list[AdminCardItem]
    total: int
    limit: int
    offset: int


class AdminCardBulkUpdate(BaseModel):
    """Apply publish status and/or lagality to many cards at once."""

    card_ids: list[int] = Field(min_length=1, max_length=5000)
    published: str | None = None
    lagality: str | None = None

    @field_validator("published")
    @classmethod
    def _check_published(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value not in PUBLISH_STATUSES:
            raise ValueError("invalid_published_status")
        return value

    @field_validator("lagality")
    @classmethod
    def _check_lagality(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned or len(cleaned) > 60:
            raise ValueError("invalid_lagality")
        return cleaned

    @field_validator("card_ids")
    @classmethod
    def _unique_positive_ids(cls, value: list[int]) -> list[int]:
        seen: set[int] = set()
        out: list[int] = []
        for card_id in value:
            if card_id <= 0:
                raise ValueError("invalid_card_id")
            if card_id not in seen:
                seen.add(card_id)
                out.append(card_id)
        return out


class AdminCardBulkResult(BaseModel):
    updated: int


class AdminCardDeleteRequest(BaseModel):
    """Permanently remove catalogue cards (and deck references via CASCADE)."""

    card_ids: list[int] = Field(min_length=1, max_length=5000)

    @field_validator("card_ids")
    @classmethod
    def _unique_positive_ids(cls, value: list[int]) -> list[int]:
        seen: set[int] = set()
        out: list[int] = []
        for card_id in value:
            if card_id <= 0:
                raise ValueError("invalid_card_id")
            if card_id not in seen:
                seen.add(card_id)
                out.append(card_id)
        return out


class AdminCardDeleteResult(BaseModel):
    deleted: int
    skipped: int = 0


@router.get("/library", response_model=AdminCardLibraryResponse)
def admin_browse_cards(
    q: str | None = Query(default=None, max_length=80),
    description: str | None = Query(default=None, max_length=200),
    invoke_cost_min: int | None = Query(default=None, ge=0, le=99),
    invoke_cost_max: int | None = Query(default=None, ge=0, le=99),
    color: list[str] | None = Query(default=None),
    types_line: str | None = Query(default=None, max_length=80),
    super_type: str | None = Query(default=None, max_length=60),
    sub_type: str | None = Query(default=None, max_length=60),
    card_printing: list[str] | None = Query(
        default=None,
        description=(
            "Finish filter (OR). Repeat param. Names: standard, full_art, "
            "alt_art, alt_art_bordered, alt_art_stamped — or codes 1/4/7/8/10."
        ),
    ),
    published: str | None = Query(
        default=None,
        description="Filter by publish status: published | preview | not published",
    ),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    sort: str = Query(
        default="name",
        description="Result order: name | name_desc | invoke | invoke_desc | relevance",
    ),
    _admin_id: int = Depends(get_current_staff_user_id),
):
    """
    Admin catalogue browse.

    Same filter surface as `/cards/library` (name, description, colours,
    invoke cost, type line, super/sub types, printing), plus optional
    publish status. Includes deprecated cards and publish/lagality fields;
    no publish gate.
    """
    if published is not None and published not in PUBLISH_STATUSES:
        raise HTTPException(status_code=400, detail="invalid_published_status")

    where = ["TRUE"]
    params: dict[str, Any] = {"limit": limit, "offset": offset}

    filter_state = apply_catalogue_filters(
        where,
        params,
        alias="c",
        q=q,
        description=description,
        invoke_cost_min=invoke_cost_min,
        invoke_cost_max=invoke_cost_max,
        color=color,
        types_line=types_line,
        super_type=super_type,
        sub_type=sub_type,
        card_printing=card_printing,
    )

    if published is not None:
        # Missing publish_cards row counts as "not published".
        where.append(
            "COALESCE(p.published, 'not published') = %(published)s"
        )
        params["published"] = published

    where_sql = " AND ".join(where)
    order_sql = catalogue_order_sql(
        filter_state.has_name_query,
        alias="c",
        sort=sort,
        has_sub_type_query=filter_state.has_sub_type_query,
    )

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT COUNT(*)::int
                      FROM cards c
                      LEFT JOIN publish_cards p ON p.card_id = c.id
                     WHERE {where_sql}
                    """,
                    params,
                )
                total = int(cur.fetchone()[0])

                cur.execute(
                    f"""
                    SELECT
                        c.id,
                        c.card_name,
                        c.card_set_name,
                        c.rarity,
                        c.lagality,
                        COALESCE(p.published, 'not published'),
                        c.is_deprecated,
                        c.illustration_thumbnail_path,
                        c.card_thumbnail_path,
                        c.card_grid_path,
                        EXTRACT(EPOCH FROM c.updated_at)::bigint,
                        c.super_types
                      FROM cards c
                      LEFT JOIN publish_cards p ON p.card_id = c.id
                     WHERE {where_sql}
                     ORDER BY {order_sql}
                     LIMIT %(limit)s OFFSET %(offset)s
                    """,
                    params,
                )
                rows = cur.fetchall()
    except OperationalError as e:
        logger.warning("db error on admin card library: %s", e)
        raise HTTPException(
            status_code=503,
            detail="database_unavailable",
        ) from e
    except Exception as e:
        logger.exception(
            "unexpected error on admin card library: %s",
            e,
        )
        raise HTTPException(
            status_code=500,
            detail="admin_card_library_failed",
        ) from e

    items = [
        AdminCardItem(
            id=int(row[0]),
            card_name=row[1],
            card_set_name=row[2],
            rarity=row[3],
            lagality=row[4] or "Legal",
            published=row[5] or "not published",
            is_deprecated=bool(row[6]),
            card_art_path=signed_media_path(row[7]),
            card_thumbnail_path=signed_media_path(row[8]),
            card_grid_path=signed_media_path(row[9]),
            card_art_version=(
                int(row[10]) if row[10] is not None else None
            ),
            super_types=list(row[11] or []),
        )
        for row in rows
    ]
    return AdminCardLibraryResponse(
        items=items, total=total, limit=limit, offset=offset
    )


class AdminCardDetail(CardLibraryItem):
    """Admin detail overlay = library card row + publish / lagality flags."""

    lagality: str = "Legal"
    published: str = "not published"
    is_deprecated: bool = False


@router.get("/library/{card_id}", response_model=AdminCardDetail)
def admin_get_card(
    card_id: int,
    _admin_id: int = Depends(get_current_staff_user_id),
):
    """Full card detail for the admin DB overlay (no publish gate)."""
    if card_id <= 0:
        raise HTTPException(status_code=400, detail="invalid_card_id")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        c.id,
                        c.card_name,
                        c.card_set_name,
                        c.rarity,
                        c.invoke_cost,
                        c.cost,
                        c.super_types,
                        c.sub_types,
                        c.types_line,
                        c.description,
                        c.keywords,
                        c.show_help_text,
                        c.threat_level,
                        c.illustration_thumbnail_path,
                        c.card_thumbnail_path,
                        c.card_grid_path,
                        EXTRACT(EPOCH FROM c.updated_at)::bigint,
                        c.is_pilot,
                        c.is_augment,
                        c.hand_size,
                        c.ram_capacity,
                        c.power_capacity,
                        c.metal_capacity,
                        c.spirit_capacity,
                        c.steel_capacity,
                        c.time_capacity,
                        c.lif_capacity,
                        c.has_invoke_cost,
                        c.has_tlv,
                        c.lagality,
                        COALESCE(p.published, 'not published'),
                        c.is_deprecated
                      FROM cards c
                      LEFT JOIN publish_cards p ON p.card_id = c.id
                     WHERE c.id = %(card_id)s
                    """,
                    {"card_id": card_id},
                )
                row = cur.fetchone()
    except OperationalError as e:
        logger.warning("db error on admin card detail: %s", e)
        raise HTTPException(
            status_code=503,
            detail="database_unavailable",
        ) from e
    except Exception as e:
        logger.exception(
            "unexpected error on admin card detail: %s",
            e,
        )
        raise HTTPException(
            status_code=500,
            detail="admin_card_detail_failed",
        ) from e

    if row is None:
        raise HTTPException(status_code=404, detail="card_not_found")

    return AdminCardDetail(
        id=int(row[0]),
        card_name=row[1],
        card_set_name=row[2],
        rarity=row[3],
        invoke_cost=int(row[4] or 0),
        cost=list(row[5] or []),
        super_types=list(row[6] or []),
        sub_types=list(row[7] or []),
        types_line=row[8] or "",
        description=row[9] or "",
        keywords=list(row[10] or []),
        show_help_text=bool(row[11]),
        threat_level=str(row[12] if row[12] is not None else "0"),
        card_art_path=signed_media_path(row[13]),
        card_thumbnail_path=signed_media_path(row[14]),
        card_grid_path=signed_media_path(row[15]),
        card_art_version=(
            int(row[16]) if row[16] is not None else None
        ),
        is_pilot=bool(row[17]),
        is_augment=bool(row[18]),
        hand_size=int(row[19] or 0),
        ram_capacity=int(row[20] or 0),
        power_capacity=int(row[21] or 0),
        metal_capacity=int(row[22] or 0),
        spirit_capacity=int(row[23] or 0),
        steel_capacity=int(row[24] or 0),
        time_capacity=int(row[25] or 0),
        lif_capacity=int(row[26] or 0),
        has_invoke_cost=bool(row[27]),
        has_tlv=bool(row[28]),
        lagality=row[29] or "Legal",
        published=row[30] or "not published",
        is_deprecated=bool(row[31]),
    )


@router.patch("/bulk", response_model=AdminCardBulkResult)
def admin_bulk_update_cards(
    body: AdminCardBulkUpdate,
    _admin_id: int = Depends(get_current_staff_user_id),
):
    """Set publish status and/or lagality on selected catalogue cards."""
    if body.published is None and body.lagality is None:
        raise HTTPException(status_code=400, detail="nothing_to_update")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                updated = 0
                old_states = fetch_card_notify_states(cur, body.card_ids)
                if body.lagality is not None:
                    cur.execute(
                        """
                        UPDATE cards
                           SET lagality = %(lagality)s,
                               updated_at = NOW()
                         WHERE id = ANY(%(ids)s)
                        """,
                        {"lagality": body.lagality, "ids": body.card_ids},
                    )
                    updated = max(updated, cur.rowcount)

                if body.published is not None:
                    cur.execute(
                        """
                        INSERT INTO publish_cards (card_id, published)
                        SELECT id, %(published)s
                          FROM cards
                         WHERE id = ANY(%(ids)s)
                        ON CONFLICT (card_id) DO UPDATE
                           SET published = EXCLUDED.published
                        """,
                        {"published": body.published, "ids": body.card_ids},
                    )
                    updated = max(updated, cur.rowcount)
                new_states = fetch_card_notify_states(cur, body.card_ids)
                published_event = False
                for card_id in body.card_ids:
                    event_id = emit_card_change(
                        cur,
                        old_states.get(card_id),
                        new_states.get(card_id),
                    )
                    if event_id is not None:
                        published_event = True
            conn.commit()
        if published_event:
            publish_inbox_changed()
    except OperationalError as e:
        logger.warning("db error on admin bulk update: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except Exception as e:
        logger.exception("unexpected error on admin bulk update: %s", e)
        raise HTTPException(status_code=500, detail="admin_bulk_update_failed") from e

    return AdminCardBulkResult(updated=updated)


@router.post("/delete", response_model=AdminCardDeleteResult)
def admin_delete_cards(
    body: AdminCardDeleteRequest,
    _admin_id: int = Depends(get_current_staff_user_id),
):
    """Permanently delete selected catalogue cards (skips ids that no longer exist)."""
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id
                      FROM cards
                     WHERE id = ANY(%(ids)s)
                    """,
                    {"ids": body.card_ids},
                )
                existing_ids = [int(row[0]) for row in cur.fetchall()]
                skipped = len(body.card_ids) - len(existing_ids)
                old_states = fetch_card_notify_states(cur, existing_ids)
                published_event = False
                for card_id in existing_ids:
                    event_id = emit_card_change(
                        cur,
                        old_states.get(card_id),
                        None,
                    )
                    if event_id is not None:
                        published_event = True

                deleted = 0
                if existing_ids:
                    cur.execute(
                        """
                        DELETE FROM cards
                         WHERE id = ANY(%(ids)s)
                        """,
                        {"ids": existing_ids},
                    )
                    deleted = int(cur.rowcount or 0)
            conn.commit()
        if published_event:
            publish_inbox_changed()
    except OperationalError as e:
        logger.warning("db error on admin card delete: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except Exception as e:
        logger.exception("unexpected error on admin card delete: %s", e)
        raise HTTPException(status_code=500, detail="admin_card_delete_failed") from e

    return AdminCardDeleteResult(deleted=deleted, skipped=skipped)
