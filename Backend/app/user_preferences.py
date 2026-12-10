"""Validated account UI preferences (decks + card library)."""

from __future__ import annotations

from typing import Any

from psycopg2.extras import Json

from app.deck_defaults import DEFAULT_DECK_CATEGORY_NAMES, RESERVED_CATEGORY_NAMES
from app.decks.section_types import type_key, type_token
from app.profanity import contains_profanity

DECK_VIEWS = frozenset({"cards", "list"})
DECK_SORTS = frozenset({"type", "invoke", "name"})
LIBRARY_SORTS = frozenset(
    {"name", "name_desc", "invoke", "invoke_desc", "relevance"}
)
LIBRARY_PAGE_SIZES = frozenset({5, 10, 25, 50, 100, 150, 200})

BROWSE_WIDTH_MIN = 280
BROWSE_WIDTH_MAX = 2400
BROWSE_WIDTH_DEFAULT = 352
BROWSE_HEIGHT_MIN = 320
BROWSE_HEIGHT_MAX = 16000
BROWSE_HEIGHT_DEFAULT = 640
PREVIEW_PX_MIN = 72
PREVIEW_PX_MAX = 300
PREVIEW_PX_DEFAULT = 112

SECTION_NAME_MAX = 60
SECTION_COUNT_MIN = 1
SECTION_COUNT_MAX = 12
DEFAULT_START_SECTIONS = list(DEFAULT_DECK_CATEGORY_NAMES)
SECTION_TYPE_MAX = 12
# Catalogue spellings. Matching ignores case, so "Cyberspell" still hits.
DEFAULT_SECTION_TYPES: dict[str, list[str]] = {
    "entity": ["Entity"],
    "cyberspell": ["CyberSpell"],
}

DEFAULT_PREFERENCES: dict[str, Any] = {
    "deck_view": "cards",
    "deck_sort": "type",
    "deck_browse_width_px": BROWSE_WIDTH_DEFAULT,
    "deck_browse_height_px": BROWSE_HEIGHT_DEFAULT,
    "library_sort": "name",
    "library_page_size": 25,
    "library_preview_px": PREVIEW_PX_DEFAULT,
    "deck_start_sections": list(DEFAULT_START_SECTIONS),
    "deck_section_types": {
        key: list(types) for key, types in DEFAULT_SECTION_TYPES.items()
    },
    "notify_blog": True,
    "notify_cards": True,
    "notify_blog_email": False,
}


def _as_bool(value: Any, default: bool) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return default
    text = str(value).strip().lower()
    if text in ("true", "1", "on", "yes"):
        return True
    if text in ("false", "0", "off", "no"):
        return False
    return default


def _clamp_int(value: Any, lo: int, hi: int, default: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, number))


def _normalize_start_sections(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return list(DEFAULT_START_SECTIONS)
    out: list[str] = []
    seen: set[str] = set()
    for item in raw:
        name = str(item).strip()[:SECTION_NAME_MAX]
        if not name or contains_profanity(name):
            continue
        key = name.lower()
        if key in RESERVED_CATEGORY_NAMES or key in seen:
            continue
        seen.add(key)
        out.append(name)
        if len(out) >= SECTION_COUNT_MAX:
            break
    if len(out) < SECTION_COUNT_MIN:
        return list(DEFAULT_START_SECTIONS)
    return out


def _clean_type_list(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in raw:
        token = type_token(str(item))[:SECTION_NAME_MAX]
        if token == "":
            continue
        key = type_key(token)
        if key in seen:
            continue
        seen.add(key)
        out.append(token)
        if len(out) >= SECTION_TYPE_MAX:
            break
    return out


def _stored_type_list(stored: dict[str, Any], section_key: str) -> Any:
    if section_key in stored:
        return stored[section_key]
    for raw_key, value in stored.items():
        if type_key(str(raw_key)) == section_key:
            return value
    return None


def _normalize_section_types(
    raw: Any,
    section_names: list[str],
    present: bool,
) -> dict[str, list[str]]:
    """Types per starting section. Missing prefs use the built-in pair."""
    stored = raw if isinstance(raw, dict) else {}
    out: dict[str, list[str]] = {}
    for name in section_names:
        key = name.strip().casefold()
        if not present:
            source = DEFAULT_SECTION_TYPES.get(key, [])
        else:
            found = _stored_type_list(stored, key)
            source = [] if found is None else found
        out[key] = _clean_type_list(source)
    return out


def normalize_user_preferences(raw: Any) -> dict[str, Any]:
    """Allowlisted keys only; missing / invalid fields fall back to defaults."""
    data = raw if isinstance(raw, dict) else {}
    view = str(data.get("deck_view") or "").strip().lower()
    sort = str(data.get("deck_sort") or "").strip().lower()
    lib_sort = str(data.get("library_sort") or "").strip().lower()
    page = data.get("library_page_size")
    default_page = int(DEFAULT_PREFERENCES["library_page_size"])
    try:
        page_n = int(page) if page is not None else default_page
    except (TypeError, ValueError):
        page_n = default_page
    start_sections = _normalize_start_sections(data.get("deck_start_sections"))
    return {
        "deck_view": view if view in DECK_VIEWS else "cards",
        "deck_sort": sort if sort in DECK_SORTS else "type",
        "deck_browse_width_px": _clamp_int(
            data.get("deck_browse_width_px"),
            BROWSE_WIDTH_MIN,
            BROWSE_WIDTH_MAX,
            BROWSE_WIDTH_DEFAULT,
        ),
        "deck_browse_height_px": _clamp_int(
            data.get("deck_browse_height_px"),
            BROWSE_HEIGHT_MIN,
            BROWSE_HEIGHT_MAX,
            BROWSE_HEIGHT_DEFAULT,
        ),
        "library_sort": lib_sort if lib_sort in LIBRARY_SORTS else "name",
        "library_page_size": (
            page_n if page_n in LIBRARY_PAGE_SIZES else default_page
        ),
        "library_preview_px": _clamp_int(
            data.get("library_preview_px"),
            PREVIEW_PX_MIN,
            PREVIEW_PX_MAX,
            PREVIEW_PX_DEFAULT,
        ),
        "deck_start_sections": start_sections,
        "deck_section_types": _normalize_section_types(
            data.get("deck_section_types"),
            start_sections,
            "deck_section_types" in data,
        ),
        "notify_blog": _as_bool(data.get("notify_blog"), True),
        "notify_cards": _as_bool(data.get("notify_cards"), True),
        "notify_blog_email": _as_bool(
            data.get("notify_blog_email"),
            False,
        ),
    }


def preferences_are_unset(raw: Any) -> bool:
    return not isinstance(raw, dict) or len(raw) == 0


def merge_preference_patch(current: Any, patch: dict[str, Any] | None) -> dict[str, Any]:
    base = normalize_user_preferences(current)
    if not patch:
        return base
    merged = {**base, **{k: v for k, v in patch.items() if v is not None}}
    return normalize_user_preferences(merged)


def fetch_user_preferences_raw(cur, user_id: int) -> dict[str, Any]:
    """Stored JSON as-is ({} until the user has saved prefs)."""
    cur.execute(
        """
        SELECT COALESCE(preferences, '{}'::jsonb)
          FROM users
         WHERE id = %(user_id)s
        """,
        {"user_id": user_id},
    )
    row = cur.fetchone()
    raw = row[0] if row else {}
    return raw if isinstance(raw, dict) else {}


def fetch_user_preferences(cur, user_id: int) -> dict[str, Any]:
    return normalize_user_preferences(fetch_user_preferences_raw(cur, user_id))


def save_user_preferences(cur, user_id: int, prefs: dict[str, Any]) -> dict[str, Any]:
    normalized = normalize_user_preferences(prefs)
    cur.execute(
        """
        UPDATE users
           SET preferences = %(prefs)s::jsonb,
               updated_at = NOW()
         WHERE id = %(user_id)s
     RETURNING COALESCE(preferences, '{}'::jsonb)
        """,
        {"prefs": Json(normalized), "user_id": user_id},
    )
    row = cur.fetchone()
    return normalize_user_preferences(row[0] if row else normalized)
