"""Card creation and thumbnail upload API routes."""

import logging
import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import (
    AliasChoices,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)
from psycopg2 import InterfaceError, OperationalError, ProgrammingError
from psycopg2.errors import CheckViolation, DataError, NotNullViolation, UniqueViolation
from psycopg2.extras import Json, RealDictCursor

from app.db import get_connection
from app.card_library_query import apply_catalogue_filters, catalogue_order_sql
from app.card_publish import (
    catalogue_visibility_sql,
    get_optional_include_preview,
    get_optional_publish_bypass,
)
from app.cards.schemas import CardLibraryItem, CardLibraryTile
from app.card_images import (
    art_webp_filename,
    grid_filename,
    relative_art_webp_path,
    relative_grid_path,
)
from app.media_urls import signed_media_path
from app.inbox_pubsub import publish_inbox_changed
from app.notifications import (
    emit_card_change,
    fetch_card_notify_state,
)
from app.security import (
    get_current_staff_user_id,
    get_optional_user_id,
)
from app.play_visibility import resolve_room_member_visibility

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/cards", tags=["cards"])


class CardCreate(BaseModel):
    """Payload used to create a new card record."""

    model_config = ConfigDict(populate_by_name=True)

    # Unity CardCreatePayload: public Int32 ID → JSON key "ID" (barcode id, required).
    id: int = Field(gt=0, validation_alias=AliasChoices("id", "Id", "ID"))
    
    is_deprecated: bool = False   
    card_name: str = ""

    cost: list[Any] = Field(default_factory=list)
    invoke_cost: int = Field(default=0, ge=0)
    
    super_types: list[Any] = Field(default_factory=list)
    sub_types: list[Any] = Field(default_factory=list)
    types_line: str = ""
    
    keywords: list[Any] = Field(default_factory=list)

    show_help_text: bool = True
    description: str = ""
    
    rarity: str = "Common"

    artist_name: str = "Levi Boswell AI assisted"
    card_number: int = 0
    card_count: int = -1
    legal_info: str = "© 2026 Leviathan Creative Entertiament."
    card_set_name: str = "unassigned"
    card_printing: str = "standard"

    is_pilot: bool = False
    is_augment: bool = False
    has_invoke_cost: bool = False
    has_tlv: bool = False

    # Unity CardData.Threat_level is string (e.g. "0", "3").
    threat_level: str = Field(
        default="0",
        validation_alias=AliasChoices("threat_level", "Threat_level", "atk"),
    )

    @field_validator("threat_level", mode="before")
    @classmethod
    def _threat_level_as_str(cls, value: Any) -> str:
        if value is None:
            return "0"
        return str(value).strip() or "0"

    ram_capacity: int = Field(default=0, ge=0)
    power_capacity: int = Field(
        default=0,
        ge=0,
        validation_alias=AliasChoices("power_capacity", "pow_capacity"),
    )
    metal_capacity: int = Field(
        default=0,
        ge=0,
        validation_alias=AliasChoices("metal_capacity", "met_capacity"),
    )
    spirit_capacity: int = Field(default=0, ge=0)
    steel_capacity: int = Field(
        default=0,
        ge=0,
        validation_alias=AliasChoices("steel_capacity", "stl_capacity"),
    )
    time_capacity: int = Field(
        default=0,
        ge=0,
        validation_alias=AliasChoices("time_capacity", "tim_capacity"),
    )
    lif_capacity: int = Field(default=0, ge=0)
    hand_size: int = Field(default=0, ge=0)

    lagality: str = "Legal"

    @model_validator(mode="before")
    @classmethod
    def _normalize_capacity_keys(cls, value: Any) -> Any:
        """Unity keys vary in case (TIM_capacity vs tim_capacity). One table for all colours."""
        if not isinstance(value, dict):
            return value
        lowered: dict[str, Any] = {}
        for raw_key, raw_val in value.items():
            lowered[str(raw_key).strip().lower()] = raw_val

        aliases = {
            "ram_capacity": ("ram_capacity",),
            "power_capacity": ("power_capacity", "pow_capacity"),
            "metal_capacity": ("metal_capacity", "met_capacity"),
            "spirit_capacity": ("spirit_capacity",),
            "steel_capacity": ("steel_capacity", "stl_capacity"),
            "time_capacity": ("time_capacity", "tim_capacity"),
            "lif_capacity": ("lif_capacity",),
            "hand_size": ("hand_size",),
        }
        out = dict(value)
        for canonical, names in aliases.items():
            picked = [
                lowered[name]
                for name in names
                if name in lowered and lowered[name] is not None
            ]
            if not picked:
                continue
            nums = []
            for item in picked:
                try:
                    n = int(item)
                except (TypeError, ValueError):
                    continue
                if n >= 0:
                    nums.append(n)
            if nums:
                out[canonical] = max(nums)
        return out


class CardCreated(BaseModel):
    """Response returned after a card is inserted successfully."""

    model_config = ConfigDict(serialize_by_alias=True)

    id: int = Field(serialization_alias="ID")
    card_name: str


class CardThumbnailUploaded(BaseModel):
    """
    Response after a card-face WebP grid upload.

    Legacy field name ``thumbnail_path`` holds the signed grid WebP path.
    """

    id: int
    thumbnail_path: str
    thumbnail_size_bytes: int
    card_grid_path: str | None = None


class CardArtUploaded(BaseModel):
    """
    Response after illustration WebP upload.

    ``card_art_path`` is the signed illustration WebP path (no PNG on disk).
    """

    id: int
    card_art_path: str
    card_art_size_bytes: int
    card_art_version: int | None = None
    card_art_webp_path: str | None = None



class CardByNameResponse(BaseModel):
    """Full card payload returned when querying by id or name."""

    model_config = ConfigDict(populate_by_name=True, serialize_by_alias=True)

    id: int = Field(serialization_alias="ID", validation_alias=AliasChoices("id", "Id", "ID"))
    is_deprecated: bool
    card_set_name: str
    card_name: str
    cost: list[Any]
    invoke_cost: int
    super_types: list[Any]
    sub_types: list[Any]
    types_line: str
    keywords: list[Any]
    show_help_text: bool
    description: str
    rarity: str
    artist_name: str
    card_number: int
    card_count: int
    legal_info: str
    card_printing: str
    is_pilot: bool
    is_augment: bool
    has_invoke_cost: bool = False
    has_tlv: bool = False
    threat_level: str
    ram_capacity: int
    power_capacity: int
    metal_capacity: int
    spirit_capacity: int
    steel_capacity: int
    time_capacity: int
    lif_capacity: int
    hand_size: int
    lagality: str
    card_art_path: str | None = None
    card_art_mime_type: str | None = None
    card_art_webp_path: str | None = None
    card_thumbnail_path: str | None = None
    card_grid_path: str | None = None
    card_art_version: int | None = None


# cards.* only — JOIN filter tables must not appear in the SELECT list.
_CARD_SELECT_SQL = """
    SELECT cards.*
      FROM cards
"""


def _card_cursor(conn):
    """Dict rows so the mapper can read column names, not indexes."""
    return conn.cursor(cursor_factory=RealDictCursor)


def _card_row_to_response(row) -> CardByNameResponse:
    if row is None:
        raise ValueError("card_row_required")
    return CardByNameResponse(
        id=row["id"],
        is_deprecated=row["is_deprecated"],
        card_set_name=row["card_set_name"],
        card_name=row["card_name"],
        cost=row["cost"],
        invoke_cost=row["invoke_cost"],
        super_types=row["super_types"],
        sub_types=row["sub_types"],
        types_line=row["types_line"],
        keywords=row["keywords"],
        show_help_text=row["show_help_text"],
        description=row["description"],
        rarity=row["rarity"],
        artist_name=row["artist_name"],
        card_number=row["card_number"],
        card_count=row["card_count"],
        legal_info=row["legal_info"],
        card_printing=row["card_printing"],
        is_pilot=row["is_pilot"],
        is_augment=row["is_augment"],
        has_invoke_cost=bool(row["has_invoke_cost"]),
        has_tlv=bool(row["has_tlv"]),
        threat_level=row["threat_level"],
        ram_capacity=row["ram_capacity"],
        power_capacity=row["power_capacity"],
        metal_capacity=row["metal_capacity"],
        spirit_capacity=row["spirit_capacity"],
        steel_capacity=row["steel_capacity"],
        time_capacity=row["time_capacity"],
        lif_capacity=row["lif_capacity"],
        hand_size=row["hand_size"],
        lagality=row["lagality"],
        card_art_path=signed_media_path(
            row.get("illustration_webp_path")
            or row["illustration_thumbnail_path"]
        ),
        card_art_mime_type=(
            "image/webp"
            if row.get("illustration_webp_path")
            else row["illustration_thumbnail_mime_type"]
        ),
        card_art_webp_path=signed_media_path(
            row.get("illustration_webp_path")
        ),
        card_thumbnail_path=signed_media_path(
            row.get("card_thumbnail_path")
        ),
        card_grid_path=signed_media_path(
            row.get("card_grid_path")
        ),
        card_art_version=_row_art_version(row),
    )


def _row_art_version(row) -> int | None:
    updated = row.get("updated_at")
    if updated is None:
        return None
    if hasattr(updated, "timestamp"):
        return int(updated.timestamp())
    try:
        return int(updated)
    except (TypeError, ValueError):
        return None


def _library_row_to_item(row) -> CardLibraryItem:
    if row is None:
        raise ValueError("library_row_required")
    version = row["card_art_version"]
    published_raw = None
    if hasattr(row, "get"):
        published_raw = row.get("published")
    elif "published" in row:
        published_raw = row["published"]
    published = (
        str(published_raw).strip() if published_raw is not None else None
    )
    return CardLibraryItem(
        id=int(row["id"]),
        card_name=row["card_name"],
        card_set_name=row["card_set_name"],
        rarity=row["rarity"],
        invoke_cost=int(row["invoke_cost"] or 0),
        cost=list(row["cost"] or []),
        super_types=list(row["super_types"] or []),
        sub_types=list(row["sub_types"] or []),
        types_line=row["types_line"] or "",
        description=row["description"] or "",
        keywords=list(row["keywords"] or []),
        show_help_text=bool(row["show_help_text"]),
        threat_level=str(row["threat_level"] if row["threat_level"] is not None else "0"),
        card_art_path=signed_media_path(
            row.get("illustration_webp_path")
            or row["illustration_thumbnail_path"]
        ),
        card_art_webp_path=signed_media_path(
            row.get("illustration_webp_path")
        ),
        card_thumbnail_path=signed_media_path(
            row["card_thumbnail_path"]
        ),
        card_grid_path=signed_media_path(row["card_grid_path"]),
        card_art_version=int(version) if version is not None else None,
        is_pilot=bool(row["is_pilot"]),
        is_augment=bool(row["is_augment"]),
        hand_size=int(row["hand_size"] or 0),
        ram_capacity=int(row["ram_capacity"] or 0),
        power_capacity=int(row["power_capacity"] or 0),
        metal_capacity=int(row["metal_capacity"] or 0),
        spirit_capacity=int(row["spirit_capacity"] or 0),
        steel_capacity=int(row["steel_capacity"] or 0),
        time_capacity=int(row["time_capacity"] or 0),
        lif_capacity=int(row["lif_capacity"] or 0),
        has_invoke_cost=bool(row["has_invoke_cost"]),
        has_tlv=bool(row["has_tlv"]),
        published=published,
    )

class CardAllResponse(BaseModel):
    items: list[CardByNameResponse]
    
def _fetch_card_row(cur, sql: str, params: dict):
    cur.execute(sql, params)
    return cur.fetchone()


def _slugify(value: str) -> str:
    """Convert a string into a filesystem-safe lowercase slug."""

    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", value.strip().lower())
    return slug.strip("_") or "unassigned"


@router.post("/", response_model=CardCreated, status_code=201)
def create_card(
    body: CardCreate,
    _admin_id: int = Depends(get_current_staff_user_id),
):
    """Create a card row in Postgres and return its id and name. Staff only."""

    insert_cols = {
        "id": body.id,
        "is_deprecated": body.is_deprecated,
        "card_set_name": body.card_set_name,
        "card_name": body.card_name,
        "cost": Json(body.cost),
        "invoke_cost": body.invoke_cost,
        "super_types": Json(body.super_types),
        "sub_types": Json(body.sub_types),
        "types_line": body.types_line,
        "keywords": Json(body.keywords),
        "show_help_text": body.show_help_text,
        "description": body.description,
        "rarity": body.rarity,
        "artist_name": body.artist_name,
        "card_number": body.card_number,
        "card_count": body.card_count,
        "legal_info": body.legal_info,
        "card_printing": body.card_printing,
        "is_pilot": body.is_pilot,
        "is_augment": body.is_augment,
        "has_tlv": body.has_tlv,
        "has_invoke_cost": body.has_invoke_cost,
        "threat_level": body.threat_level,
        "ram_capacity": body.ram_capacity,
        "power_capacity": body.power_capacity,
        "metal_capacity": body.metal_capacity,
        "spirit_capacity": body.spirit_capacity,
        "steel_capacity": body.steel_capacity,
        "time_capacity": body.time_capacity,
        "lif_capacity": body.lif_capacity,
        "hand_size": body.hand_size,
        "lagality": body.lagality,
    }

    columns = ", ".join(insert_cols.keys())
    placeholders = ", ".join(f"%({k})s" for k in insert_cols.keys())
    update_assignments = ", ".join(
        f"{col} = EXCLUDED.{col}" for col in insert_cols if col != "id"
    )
    sql = f"""
        INSERT INTO cards ({columns})
        VALUES ({placeholders})
        ON CONFLICT (id) DO UPDATE SET
            {update_assignments},
            updated_at = NOW()
        RETURNING id, card_name
    """

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                old_state = fetch_card_notify_state(cur, body.id)
                cur.execute(sql, insert_cols)
                row = cur.fetchone()
                new_state = fetch_card_notify_state(cur, int(row[0]))
                event_id = emit_card_change(cur, old_state, new_state)
            conn.commit()
        if event_id is not None:
            publish_inbox_changed(event_id=event_id)
    except UniqueViolation as e:
        logger.warning("card duplicate id: %s", e)
        raise HTTPException(status_code=409, detail="card_id_already_exists") from e
    except CheckViolation as e:
        logger.warning("card check constraint: %s", e)
        raise HTTPException(status_code=400, detail="constraint_violation") from e
    except NotNullViolation as e:
        logger.warning("card null violation: %s", e)
        raise HTTPException(status_code=400, detail="missing_required_field") from e
    except DataError as e:
        logger.warning("card data error: %s", e)
        raise HTTPException(status_code=400, detail="invalid_card_data") from e
    except OperationalError as e:
        logger.warning("db error on card insert: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except Exception as e:
        logger.exception("unexpected error on card insert: %s", e)
        raise HTTPException(status_code=500, detail="card_insert_failed") from e

    return CardCreated(id=row[0], card_name=row[1])


class CardSearchHit(BaseModel):
    """Compact card row for typeahead search results."""

    id: int
    card_name: str
    card_set_name: str
    rarity: str
    card_art_path: str | None = None
    card_thumbnail_path: str | None = None
    card_grid_path: str | None = None
    card_art_version: int | None = None


@router.get("/search", response_model=list[CardSearchHit])
def search_cards(
    q: str = Query(min_length=1, max_length=80),
    limit: int = Query(default=12, ge=1, le=40),
    publish_bypass: bool = Depends(get_optional_publish_bypass),
    include_preview: bool = Depends(get_optional_include_preview),
):
    """
    Typeahead search by card name.

    Prefers prefix matches, then substring matches.
    Skips deprecated cards. Non-subscribers only see published cards;
    subscribers also see preview; admins and unpublished_cards grantees
    see the full catalogue.
    """
    needle = q.strip()
    if not needle:
        return []

    visibility = catalogue_visibility_sql(
        "c", bypass=publish_bypass, include_preview=include_preview
    )

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT
                        c.id,
                        c.card_name,
                        c.card_set_name,
                        c.rarity,
                        c.illustration_thumbnail_path,
                        c.card_thumbnail_path,
                        c.card_grid_path,
                        EXTRACT(EPOCH FROM c.updated_at)::bigint
                      FROM cards c
                     WHERE c.is_deprecated = false
                       AND {visibility}
                       AND c.card_name ILIKE %(pattern)s
                     ORDER BY
                       CASE
                         WHEN c.card_name ILIKE %(prefix)s THEN 0
                         ELSE 1
                       END,
                       LENGTH(c.card_name) ASC,
                       c.card_name ASC
                     LIMIT %(limit)s
                    """,
                    {
                        "pattern": f"%{needle}%",
                        "prefix": f"{needle}%",
                        "limit": limit,
                    },
                )
                rows = cur.fetchall()
    except OperationalError as e:
        logger.warning("db error on card search: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except Exception as e:
        logger.exception("unexpected error on card search: %s", e)
        raise HTTPException(status_code=500, detail="card_search_failed") from e

    return [
        CardSearchHit(
            id=int(row[0]),
            card_name=row[1],
            card_set_name=row[2],
            rarity=row[3],
            card_art_path=signed_media_path(row[4]),
            card_thumbnail_path=signed_media_path(row[5]),
            card_grid_path=signed_media_path(row[6]),
            card_art_version=(
                int(row[7]) if row[7] is not None else None
            ),
        )
        for row in rows
    ]


class CardLibraryResponse(BaseModel):
    items: list[CardLibraryItem]
    total: int
    limit: int
    offset: int


class CardLibraryTilesResponse(BaseModel):
    items: list[CardLibraryTile]
    total: int
    limit: int
    offset: int


class CardLibraryFacets(BaseModel):
    colors: list[str]
    super_types: list[str]
    sub_types: list[str]
    types_lines: list[str]
    invoke_cost_min: int
    invoke_cost_max: int


_COLOR_COST_TOKENS = ("LIF", "MET", "POW", "RAM", "TIM", "STL")


@router.get("/facets", response_model=CardLibraryFacets)
def card_library_facets(
    publish_bypass: bool = Depends(get_optional_publish_bypass),
    include_preview: bool = Depends(get_optional_include_preview),
):
    """Distinct filter values for the card library UI."""
    visibility = catalogue_visibility_sql(
        "cards", bypass=publish_bypass, include_preview=include_preview
    )
    visibility_c = catalogue_visibility_sql(
        "c", bypass=publish_bypass, include_preview=include_preview
    )
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT MIN(invoke_cost), MAX(invoke_cost)
                      FROM cards
                     WHERE is_deprecated = false
                       AND {visibility}
                    """
                )
                cost_row = cur.fetchone()
                invoke_min = int(cost_row[0] or 0)
                invoke_max = int(cost_row[1] or 0)

                # Always expose the full colour set (even if unused in current data).
                colors = list(_COLOR_COST_TOKENS)

                cur.execute(
                    f"""
                    SELECT DISTINCT token.value
                      FROM cards c,
                           LATERAL jsonb_array_elements_text(c.super_types) AS token(value)
                     WHERE c.is_deprecated = false
                       AND {visibility_c}
                       AND BTRIM(token.value) <> ''
                     ORDER BY 1
                    """
                )
                super_types = [row[0] for row in cur.fetchall()]

                cur.execute(
                    f"""
                    SELECT DISTINCT token.value
                      FROM cards c,
                           LATERAL jsonb_array_elements_text(c.sub_types) AS token(value)
                     WHERE c.is_deprecated = false
                       AND {visibility_c}
                       AND BTRIM(token.value) <> ''
                     ORDER BY 1
                    """
                )
                sub_types = [row[0] for row in cur.fetchall()]

                cur.execute(
                    f"""
                    SELECT DISTINCT BTRIM(types_line)
                      FROM cards
                     WHERE is_deprecated = false
                       AND {visibility}
                       AND BTRIM(types_line) <> ''
                     ORDER BY 1
                    """
                )
                types_lines = [row[0] for row in cur.fetchall()]
    except OperationalError as e:
        logger.warning("db error on card facets: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except Exception as e:
        logger.exception("unexpected error on card facets: %s", e)
        raise HTTPException(status_code=500, detail="card_facets_failed") from e

    return CardLibraryFacets(
        colors=colors,
        super_types=super_types,
        sub_types=sub_types,
        types_lines=types_lines,
        invoke_cost_min=invoke_min,
        invoke_cost_max=invoke_max,
    )


@router.get("/library", response_model=CardLibraryResponse)
def browse_card_library(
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
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    sort: str = Query(
        default="name",
        description="Result order: name | name_desc | invoke | invoke_desc | relevance",
    ),
    room: str | None = Query(
        default=None,
        max_length=16,
        description=(
            "Playtest room code. Seated callers may load unpublished Resource "
            "tokens so both seats can spawn opening pips. Ignored unless you "
            "are seated in that live room; other super types stay gated."
        ),
    ),
    publish_bypass: bool = Depends(get_optional_publish_bypass),
    include_preview: bool = Depends(get_optional_include_preview),
    user_id: int | None = Depends(get_optional_user_id),
):
    """
    Browse / filter the card catalogue.

    `sort=name` (default) is A–Z; `sort=invoke` is invoke cost then name;
    `sort=relevance` uses prefix-first ranking when `q` is set.
    Non-subscribers only see published cards; subscribers also see preview;
    admins and unpublished_cards grantees see the full catalogue. A live
    playtest room unlocks unpublished Resource tokens for seated players only.
    """
    filter_where: list[str] = []
    params: dict[str, Any] = {"limit": limit, "offset": offset}

    filter_state = apply_catalogue_filters(
        filter_where,
        params,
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

    try:
        with get_connection() as conn:
            with _card_cursor(conn) as cur:
                pooled = resolve_room_member_visibility(
                    cur, code=room, user_id=user_id
                )
                is_resource = (super_type or "").strip().lower() == "resource"
                visibility = catalogue_visibility_sql(
                    "cards",
                    bypass=publish_bypass or (pooled is not None and is_resource),
                    include_preview=(
                        include_preview or bool(pooled and pooled.include_preview)
                    ),
                )
                where_sql = " AND ".join(
                    ["is_deprecated = false", visibility, *filter_where]
                )
                order_sql = catalogue_order_sql(
                    filter_state.has_name_query,
                    sort=sort,
                    has_sub_type_query=filter_state.has_sub_type_query,
                )

                cur.execute(
                    f"SELECT COUNT(*)::int AS total FROM cards WHERE {where_sql}",
                    params,
                )
                total = int(cur.fetchone()["total"])

                cur.execute(
                    f"""
                    SELECT
                        cards.id,
                        cards.card_name,
                        cards.card_set_name,
                        cards.rarity,
                        cards.invoke_cost,
                        cards.cost,
                        cards.super_types,
                        cards.sub_types,
                        cards.types_line,
                        cards.description,
                        cards.keywords,
                        cards.show_help_text,
                        cards.threat_level,
                        cards.illustration_thumbnail_path,
                        cards.illustration_webp_path,
                        cards.card_thumbnail_path,
                        cards.card_grid_path,
                        EXTRACT(EPOCH FROM cards.updated_at)::bigint
                            AS card_art_version,
                        cards.is_pilot,
                        cards.is_augment,
                        cards.hand_size,
                        cards.ram_capacity,
                        cards.power_capacity,
                        cards.metal_capacity,
                        cards.spirit_capacity,
                        cards.steel_capacity,
                        cards.time_capacity,
                        cards.lif_capacity,
                        cards.has_invoke_cost,
                        cards.has_tlv,
                        pc.published
                      FROM cards
                      LEFT JOIN publish_cards pc
                        ON pc.card_id = cards.id
                     WHERE {where_sql}
                     ORDER BY {order_sql}
                     LIMIT %(limit)s OFFSET %(offset)s
                    """,
                    params,
                )
                rows = cur.fetchall()
    except OperationalError as e:
        logger.warning("db error on card library: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except Exception as e:
        logger.exception("unexpected error on card library: %s", e)
        raise HTTPException(status_code=500, detail="card_library_failed") from e

    items = [_library_row_to_item(row) for row in rows]
    return CardLibraryResponse(items=items, total=total, limit=limit, offset=offset)


@router.get("/library/tiles", response_model=CardLibraryTilesResponse)
def browse_card_library_tiles(
    q: str | None = Query(default=None, max_length=80),
    description: str | None = Query(default=None, max_length=200),
    invoke_cost_min: int | None = Query(default=None, ge=0, le=99),
    invoke_cost_max: int | None = Query(default=None, ge=0, le=99),
    color: list[str] | None = Query(default=None),
    types_line: str | None = Query(default=None, max_length=80),
    super_type: str | None = Query(default=None, max_length=60),
    sub_type: str | None = Query(default=None, max_length=60),
    card_printing: list[str] | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    sort: str = Query(
        default="name",
        description=(
            "Result order: name | name_desc | invoke | "
            "invoke_desc | relevance"
        ),
    ),
    room: str | None = Query(default=None, max_length=16),
    publish_bypass: bool = Depends(get_optional_publish_bypass),
    include_preview: bool = Depends(get_optional_include_preview),
    user_id: int | None = Depends(get_optional_user_id),
):
    """
    Slim library grid rows (id + grid WebP + preview flag).

    Same filters / visibility as /cards/library. Full card text loads
    via GET /cards/{id} when the client opens detail or adds to a deck.
    """
    filter_where: list[str] = []
    params: dict[str, Any] = {
        "limit": limit,
        "offset": offset,
    }

    filter_state = apply_catalogue_filters(
        filter_where,
        params,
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

    try:
        with get_connection() as conn:
            with _card_cursor(conn) as cur:
                pooled = resolve_room_member_visibility(
                    cur, code=room, user_id=user_id
                )
                is_resource = (
                    (super_type or "").strip().lower() == "resource"
                )
                visibility = catalogue_visibility_sql(
                    "cards",
                    bypass=publish_bypass
                    or (pooled is not None and is_resource),
                    include_preview=(
                        include_preview
                        or bool(pooled and pooled.include_preview)
                    ),
                )
                where_sql = " AND ".join(
                    [
                        "is_deprecated = false",
                        visibility,
                        *filter_where,
                    ]
                )
                order_sql = catalogue_order_sql(
                    filter_state.has_name_query,
                    sort=sort,
                    has_sub_type_query=filter_state.has_sub_type_query,
                )

                cur.execute(
                    f"""
                    SELECT COUNT(*)::int AS total
                      FROM cards
                     WHERE {where_sql}
                    """,
                    params,
                )
                total = int(cur.fetchone()["total"])

                cur.execute(
                    f"""
                    SELECT
                        cards.id,
                        cards.card_name,
                        cards.card_grid_path,
                        EXTRACT(EPOCH FROM cards.updated_at)::bigint
                            AS card_art_version,
                        pc.published
                      FROM cards
                      LEFT JOIN publish_cards pc
                        ON pc.card_id = cards.id
                     WHERE {where_sql}
                     ORDER BY {order_sql}
                     LIMIT %(limit)s OFFSET %(offset)s
                    """,
                    params,
                )
                rows = cur.fetchall()
    except OperationalError as e:
        logger.warning("db error on card library tiles: %s", e)
        raise HTTPException(
            status_code=503,
            detail="database_unavailable",
        ) from e
    except Exception as e:
        logger.exception(
            "unexpected error on card library tiles: %s",
            e,
        )
        raise HTTPException(
            status_code=500,
            detail="card_library_tiles_failed",
        ) from e

    items: list[CardLibraryTile] = []
    for row in rows:
        version = row["card_art_version"]
        published_raw = row["published"]
        published = None
        if published_raw is not None:
            published = str(published_raw).strip()
        items.append(
            CardLibraryTile(
                id=int(row["id"]),
                card_name=row["card_name"],
                card_grid_path=signed_media_path(
                    row["card_grid_path"]
                ),
                card_art_version=(
                    int(version) if version is not None else None
                ),
                published=published,
            )
        )

    return CardLibraryTilesResponse(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
    )


# Unity catalogue dump: GET {origin}/cards/all_cards
# Off until set-unlock is shared with by-id / by-name / library.
# @router.get("/all_cards", response_model=CardAllResponse)
def get_all_cards(
    user_id: int | None = Depends(get_optional_user_id),
    publish_bypass: bool = Depends(get_optional_publish_bypass),
    include_preview: bool = Depends(get_optional_include_preview),
):
    """_summary_
    Fetch all cards based on player unlock state of content based on the cards set name
    if not logged in only grabs published cards.
    returns the card data 
    and returns the thumnail image of the card in 
    admin and devs get full db access
    """
    visibility = catalogue_visibility_sql(
        "cards",
        bypass=publish_bypass,
        include_preview=include_preview,
    )

    # Staff / grant bypass and guests share the no-JOIN select.
    sql = (
        _CARD_SELECT_SQL
        + " WHERE cards.is_deprecated = false"
        + f" AND {visibility}"
    )
    params: dict[str, Any] = {}
    if not publish_bypass and user_id is not None:
        sql = (
            "SELECT cards.* FROM cards"
            + """
                JOIN upgrades u ON u.upgrade_content = cards.card_set_name
                JOIN user_has_upgrades uhu
                  ON uhu.upgrade_id = u.id
                 AND uhu.user_id = %(user_id)s
               WHERE cards.is_deprecated = false
            """
            + f" AND {visibility}"
            + " AND uhu.unlock = true"
        )
        params = {"user_id": user_id}

    try:
        with get_connection() as conn:
            with _card_cursor(conn) as cur:
                cur.execute(sql, params)
                rows = cur.fetchall()
        items = [_card_row_to_response(row) for row in rows]
    except HTTPException:
        raise
    except (OperationalError, InterfaceError) as e:
        logger.warning("db error on all_cards: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except ProgrammingError as e:
        logger.exception("sql error on all_cards: %s", e)
        raise HTTPException(status_code=500, detail="card_sql_failed") from e
    except KeyError as e:
        logger.exception("all_cards row missing column %s", e)
        raise HTTPException(
            status_code=500, detail="card_row_missing_column"
        ) from e
    except (TypeError, ValueError) as e:
        logger.exception("all_cards row has a bad cell: %s", e)
        raise HTTPException(status_code=500, detail="card_row_invalid") from e
    except Exception as e:
        logger.exception("unexpected error on all_cards: %s", e)
        raise HTTPException(status_code=500, detail="card_unexpected_error") from e

    return CardAllResponse(items=items)
    
    


@router.get("/{card_id}", response_model=CardByNameResponse)
def get_card_by_id(
    card_id: int,
    publish_bypass: bool = Depends(get_optional_publish_bypass),
    include_preview: bool = Depends(get_optional_include_preview),
):
    """Fetch a card by primary key (Unity barcode id)."""
    if card_id <= 0:
        raise HTTPException(status_code=400, detail="invalid_card_id")

    sql = (
        _CARD_SELECT_SQL
        + " WHERE id = %(card_id)s"
        + f" AND {catalogue_visibility_sql('cards', bypass=publish_bypass, include_preview=include_preview)}"
    )
    try:
        with get_connection() as conn:
            with _card_cursor(conn) as cur:
                row = _fetch_card_row(cur, sql, {"card_id": card_id})
    except OperationalError as e:
        logger.warning("db error on card by-id query: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except Exception as e:
        logger.exception("unexpected error on card by-id query: %s", e)
        raise HTTPException(status_code=500, detail="card_fetch_failed") from e

    if row is None:
        raise HTTPException(status_code=404, detail="card_not_found")

    return _card_row_to_response(row)


@router.get("/by-name/{card_name}", response_model=CardByNameResponse)
def get_card_by_name(
    card_name: str,
    publish_bypass: bool = Depends(get_optional_publish_bypass),
    include_preview: bool = Depends(get_optional_include_preview),
):
    """Fetch a card by exact card name (case-insensitive)."""
    normalized_name = card_name.replace("+", " ").strip()

    sql = (
        _CARD_SELECT_SQL
        + " WHERE LOWER(card_name) = LOWER(%(card_name)s)"
        + f" AND {catalogue_visibility_sql('cards', bypass=publish_bypass, include_preview=include_preview)}"
        + " ORDER BY id DESC LIMIT 1"
    )
    try:
        with get_connection() as conn:
            with _card_cursor(conn) as cur:
                row = _fetch_card_row(cur, sql, {"card_name": normalized_name})
    except OperationalError as e:
        logger.warning("db error on card by-name query: %s", e)
        raise HTTPException(status_code=503, detail="database_unavailable") from e
    except Exception as e:
        logger.exception("unexpected error on card by-name query: %s", e)
        raise HTTPException(status_code=500, detail="card_fetch_failed") from e

    if row is None:
        raise HTTPException(status_code=404, detail="card_not_found")

    return _card_row_to_response(row)


@router.post("/{card_id}/thumbnail", response_model=CardThumbnailUploaded)
async def upload_card_thumbnail(
    card_id: int,
    file: UploadFile = File(...),
    _admin_id: int = Depends(get_current_staff_user_id),
):
    """
    Upload a card-face **WebP** (Unity encodes from ``Assets/!thumbnail``).

    Stores ``card_grid_path`` only — full PNG faces are not kept on the
    server. Legacy path name ``/thumbnail`` is kept for Unity clients.
    """
    relative_path, size_bytes, _version = await _store_webp_derivative(
        card_id,
        file,
        kind="grid",
    )
    signed = signed_media_path(relative_path) or relative_path
    return CardThumbnailUploaded(
        id=card_id,
        thumbnail_path=signed,
        thumbnail_size_bytes=size_bytes,
        card_grid_path=signed,
    )


@router.post("/{card_id}/grid", response_model=CardThumbnailUploaded)
async def upload_card_grid(
    card_id: int,
    file: UploadFile = File(...),
    _admin_id: int = Depends(get_current_staff_user_id),
):
    """Upload card-face WebP into ``card_grid_path`` (alias of /thumbnail)."""
    return await upload_card_thumbnail(card_id, file, _admin_id)


@router.post("/{card_id}/art", response_model=CardArtUploaded)
async def upload_card_art(
    card_id: int,
    file: UploadFile = File(...),
    _admin_id: int = Depends(get_current_staff_user_id),
):
    """
    Upload illustration-only **WebP** (Unity encodes from ``!thumb_art``).

    Stores ``illustration_webp_path`` only — source PNGs stay in Unity.
    """
    relative_path, size_bytes, version = await _store_webp_derivative(
        card_id,
        file,
        kind="art",
    )
    signed = signed_media_path(relative_path) or relative_path
    return CardArtUploaded(
        id=card_id,
        card_art_path=signed,
        card_art_size_bytes=size_bytes,
        card_art_version=version,
        card_art_webp_path=signed,
    )


async def _store_webp_derivative(
    card_id: int,
    file: UploadFile,
    *,
    kind: str,
) -> tuple[str, int, int | None]:
    """
    Store a client-encoded WebP as grid face or illustration wash.

    ``kind`` is ``grid`` or ``art``. PNG/JPEG uploads are rejected — Unity
    must encode before POST so the server never keeps full masters.
    """
    if kind not in ("grid", "art"):
        raise HTTPException(status_code=500, detail="invalid_image_kind")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail=f"empty_{kind}_file")

    max_size = 4 * 1024 * 1024
    if len(data) > max_size:
        raise HTTPException(status_code=413, detail=f"{kind}_too_large")

    from app.announcement_sanitize import sniff_image

    sniffed = sniff_image(data)
    if sniffed is None or sniffed[1] != "image/webp":
        raise HTTPException(
            status_code=400,
            detail=f"{kind}_webp_required",
        )

    select_sql = """
        SELECT id, card_set_name, card_name
          FROM cards
         WHERE id = %(card_id)s
    """
    if kind == "grid":
        update_sql = """
            UPDATE cards
               SET card_grid_path = %(stored_path)s,
                   card_thumbnail_path = NULL,
                   card_thumbnail_mime_type = NULL,
                   updated_at = NOW()
             WHERE id = %(card_id)s
        """
    else:
        update_sql = """
            UPDATE cards
               SET illustration_webp_path = %(stored_path)s,
                   illustration_thumbnail_path = NULL,
                   illustration_thumbnail_mime_type = NULL,
                   updated_at = NOW()
             WHERE id = %(card_id)s
        """

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(select_sql, {"card_id": card_id})
                row = cur.fetchone()
                if row is None:
                    raise HTTPException(
                        status_code=404,
                        detail="card_not_found",
                    )

                _, card_set_name, card_name = row
                set_slug = _slugify(card_set_name)
                card_slug = _slugify(card_name)
                id_slug = _slugify(str(card_id))

                base_dir = (
                    Path(__file__).resolve().parent.parent / "thumbnails"
                )
                set_dir = base_dir / set_slug
                set_dir.mkdir(parents=True, exist_ok=True)

                if kind == "grid":
                    file_name = grid_filename(card_slug, id_slug)
                    relative_path = relative_grid_path(
                        set_slug, card_slug, id_slug
                    )
                    glob_pat = f"{card_slug}_{id_slug}_grid*"
                else:
                    file_name = art_webp_filename(card_slug, id_slug)
                    relative_path = relative_art_webp_path(
                        set_slug, card_slug, id_slug
                    )
                    glob_pat = f"{card_slug}_{id_slug}_art*"

                file_path = set_dir / file_name
                file_path.write_bytes(data)

                for old in set_dir.glob(glob_pat):
                    if old.resolve() == file_path.resolve():
                        continue
                    try:
                        old.unlink()
                    except OSError:
                        pass

                # Drop leftover full-face / illustration PNG masters.
                for pattern in (
                    f"{card_slug}_{id_slug}_thumbnail.*",
                    f"{card_slug}_{id_slug}_thumb_art.*",
                ):
                    for old in set_dir.glob(pattern):
                        try:
                            old.unlink()
                        except OSError:
                            pass

                cur.execute(
                    update_sql,
                    {
                        "stored_path": relative_path,
                        "card_id": card_id,
                    },
                )
                cur.execute(
                    """
                    SELECT EXTRACT(EPOCH FROM updated_at)::bigint
                      FROM cards
                     WHERE id = %(card_id)s
                    """,
                    {"card_id": card_id},
                )
                version_row = cur.fetchone()
            conn.commit()
    except OperationalError as e:
        logger.warning("db error on %s upload: %s", kind, e)
        raise HTTPException(
            status_code=503,
            detail="database_unavailable",
        ) from e
    except OSError as e:
        logger.warning("%s file write error: %s", kind, e)
        raise HTTPException(
            status_code=500,
            detail=f"{kind}_write_failed",
        ) from e

    version = (
        int(version_row[0])
        if version_row and version_row[0] is not None
        else None
    )
    return relative_path, len(data), version


