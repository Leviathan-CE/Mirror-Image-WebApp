"""Card face / illustration WebP path helpers.

Encode size and quality live in Unity (`CardWebPEncoder`).
The API stores client WebP bytes as-is under these names.
"""

from __future__ import annotations

GRID_SUFFIX = "grid"
ART_SUFFIX = "art"
WEBP_EXTENSION = ".webp"


def grid_filename(card_slug: str, id_slug: str) -> str:
    return f"{card_slug}_{id_slug}_{GRID_SUFFIX}{WEBP_EXTENSION}"


def relative_grid_path(
    set_slug: str,
    card_slug: str,
    id_slug: str,
) -> str:
    name = grid_filename(card_slug, id_slug)
    return f"thumbnails/{set_slug}/{name}"


def art_webp_filename(card_slug: str, id_slug: str) -> str:
    return f"{card_slug}_{id_slug}_{ART_SUFFIX}{WEBP_EXTENSION}"


def relative_art_webp_path(
    set_slug: str,
    card_slug: str,
    id_slug: str,
) -> str:
    name = art_webp_filename(card_slug, id_slug)
    return f"thumbnails/{set_slug}/{name}"
