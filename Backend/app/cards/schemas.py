"""Shared card catalogue projections used by decks, library, and playtester."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class CardSummary(BaseModel):
    """
    Shared catalogue projection — the card half of a deck entry, and the
    base of library / admin detail rows.

    Keep this aligned with Frontend ``CardSummary`` in ``lib/api/cards.ts``.
    """

    id: int
    card_name: str
    card_art_path: str | None = None
    # Full-card face (DB: card_thumbnail_path) for overlay / print / play.
    card_thumbnail_path: str | None = None
    # Small WebP grid face for library / deck / admin tiles.
    card_grid_path: str | None = None
    # Illustration-only WebP (DB: illustration_webp_path).
    card_art_webp_path: str | None = None
    # Epoch seconds from cards.updated_at — bust browser image cache.
    # Stored in DB as illustration_thumbnail_path.
    card_art_version: int | None = None
    invoke_cost: int = 0
    # Invoke-cost icon list (LIF, MET, GEN2, …) — used by playtester Accumulate.
    cost: list[Any] = Field(default_factory=list)
    threat_level: str = "0"
    types_line: str = ""
    super_types: list[Any] = Field(default_factory=list)
    sub_types: list[Any] = Field(default_factory=list)
    is_pilot: bool = False
    is_augment: bool = False
    has_invoke_cost: bool = False
    has_tlv: bool = False
    # Pilot starting values (also present on other cards; usually 0).
    hand_size: int = 0
    ram_capacity: int = 0
    power_capacity: int = 0
    metal_capacity: int = 0
    spirit_capacity: int = 0
    steel_capacity: int = 0
    time_capacity: int = 0
    # Starting life total on pilots (not a resource token).
    lif_capacity: int = 0
    # Printed keyword abilities (Blitz, Stealth, …).
    keywords: list[Any] = Field(default_factory=list)


class CardLibraryItem(CardSummary):
    """
    Catalogue browse / detail row = summary + set/rarity/text metadata.

    Used by the public library and as the base of admin card detail.
    Keep aligned with Frontend ``CardLibraryItem`` in ``lib/api/cards.ts``.
    """

    card_set_name: str
    rarity: str
    description: str = ""
    keywords: list[Any] = Field(default_factory=list)
    show_help_text: bool = True
    # publish_cards.published — used for the PREVIEW ribbon.
    published: str | None = None


class CardLibraryTile(BaseModel):
    """
    Slim library grid row — identity + grid WebP + preview flag.

    Full text / capacities load via GET /cards/{id} on detail or add.
    Keep aligned with Frontend ``CardLibraryTile`` in ``lib/api/cards.ts``.
    """

    id: int
    card_name: str
    card_grid_path: str | None = None
    card_art_version: int | None = None
    # publish_cards.published — used for the PREVIEW ribbon.
    published: str | None = None
