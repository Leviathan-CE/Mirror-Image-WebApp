"""
Stripe / store offer catalog.

Edit ``OFFERS`` to add or change products. Product *ids* still live in env
(test vs live differ); this file owns labels, copy, entitlements, and
local pricing rules (e.g. per-card print minimum).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Literal

OfferKind = Literal["subscription", "one_time"]


@dataclass(frozen=True)
class PerCardPricing:
    """One-time charge: max(min_cents, cards * cents_per_card)."""

    cents_per_card: int
    min_cents: int

    def amount_cents(self, card_count: int) -> int:
        if self.cents_per_card < 0 or self.min_cents < 0:
            raise ValueError("pricing_must_be_non_negative")
        if card_count <= 0:
            return int(self.min_cents)
        raw = int(card_count) * int(self.cents_per_card)
        return max(int(self.min_cents), raw)


@dataclass(frozen=True)
class Offer:
    id: str
    kind: OfferKind
    label: str
    tagline: str = ""
    features: tuple[str, ...] = ()
    # Env var that holds the Stripe Product id for this offer. The
    # product's default price is the amount charged.
    product_id_env: str | None = None
    # Written to users.subscription_type for this product's subscribers.
    subscription_type_label: str | None = None
    # Feature keys unlocked while this subscription is entitled.
    entitlements: tuple[str, ...] = ()
    per_card: PerCardPricing | None = None
    # Free print PDFs per calendar month; None = unlimited.
    print_downloads_per_month: int | None = None
    # Fallback marketing price if Stripe Price retrieve fails.
    # Live UI prefers the amount on the Stripe Price (see /billing/plans).
    display_amount_cents: int | None = None
    display_interval: str = "month"


# ---------------------------------------------------------------------------
# Catalog — add rows here
# ---------------------------------------------------------------------------

def _print_quota_feature(quota: int | None) -> str:
    if quota is None:
        return (
            "Unlimited print-and-play PDF downloads from your decks."
        )
    return (
        f"{quota} free print-and-play PDF downloads per month."
    )


OFFERS: tuple[Offer, ...] = (
    Offer(
        id="level1_archivist",
        kind="subscription",
        label="LEVEL 1 — ARCHIVIST",
        tagline=(
            "Support Mirror Image at the entry tier with a "
            "modest monthly print allowance."
        ),
        features=(
            _print_quota_feature(5),
            "Helping support solo development of Mirror Image.",
        ),
        product_id_env="STRIPE_PRODUCT_ID_LVL_1",
        subscription_type_label="LEVEL 1 — ARCHIVIST",
        entitlements=("deck_printout",),
        print_downloads_per_month=5,
        display_amount_cents=499,
    ),
    Offer(
        id="level2_dataminer",
        kind="subscription",
        label="LEVEL 2 — DATAMINER",
        tagline=(
            "More print downloads each month, plus duplex card "
            "backs for home printing."
        ),
        features=(
            _print_quota_feature(15),
            "Duplex card-back sheets for long-edge flip printing.",
            "Helping support solo development of Mirror Image.",
        ),
        product_id_env="STRIPE_PRODUCT_ID_LVL_2",
        subscription_type_label="LEVEL 2 — DATAMINER",
        entitlements=("deck_printout", "duplex_print"),
        print_downloads_per_month=15,
        display_amount_cents=999,
    ),
    Offer(
        id="level3_warmachine",
        kind="subscription",
        label="LEVEL 3 — WARMACHINE",
        tagline=(
            "Full supporter tier: unlimited print downloads and "
            "duplex card backs for your decks."
        ),
        features=(
            _print_quota_feature(None),
            "Duplex card-back sheets for long-edge flip printing.",
            "Helping support a solo developer and illustrator work full "
            "time on this project and bring it to life.",
        ),
        product_id_env="STRIPE_PRODUCT_ID_LVL_3",
        subscription_type_label="LEVEL 3 — WARMACHINE",
        entitlements=("deck_printout", "duplex_print"),
        print_downloads_per_month=None,
        display_amount_cents=1999,
    ),
    Offer(
        id="deck_print_download",
        kind="one_time",
        label="Deck print download",
        tagline=(
            "One-time download of a print-and-play PDF. "
            "Rates follow Stripe POD products when configured."
        ),
        # Floor product in Stripe. Unit env is STRIPE_PRODUCT_ID_POD.
        product_id_env="STRIPE_PRODUCT_ID_POD_MIN",
        per_card=PerCardPricing(cents_per_card=25, min_cents=199),
    ),
)

PRIMARY_SUBSCRIPTION_OFFER_ID = "level3_warmachine"
DECK_PRINT_OFFER_ID = "deck_print_download"
POD_UNIT_PRODUCT_ENV = "STRIPE_PRODUCT_ID_POD"


def all_offers() -> tuple[Offer, ...]:
    return OFFERS


def subscription_offers() -> tuple[Offer, ...]:
    return tuple(o for o in OFFERS if o.kind == "subscription")


def get_offer(offer_id: str) -> Offer | None:
    wanted = (offer_id or "").strip()
    if not wanted:
        return None
    for offer in OFFERS:
        if offer.id == wanted:
            return offer
    return None


def require_offer(offer_id: str) -> Offer:
    offer = get_offer(offer_id)
    if offer is None:
        raise KeyError(f"unknown_offer:{offer_id}")
    return offer


def primary_subscription_offer() -> Offer:
    return require_offer(PRIMARY_SUBSCRIPTION_OFFER_ID)


def deck_print_offer() -> Offer:
    return require_offer(DECK_PRINT_OFFER_ID)


def resolve_product_id(offer: Offer) -> str:
    """Read the Stripe Product id from the offer's env var (may be empty)."""
    if not offer.product_id_env:
        return ""
    return (os.environ.get(offer.product_id_env) or "").strip()


def resolve_pod_unit_product_id() -> str:
    """Stripe Product id for the per-card POD SKU (may be empty)."""
    return (os.environ.get(POD_UNIT_PRODUCT_ENV) or "").strip()


def offer_for_product_id(product_id: str) -> Offer | None:
    """Match a Stripe Product id to a catalog subscription offer."""
    wanted = (product_id or "").strip()
    if not wanted:
        return None
    for offer in subscription_offers():
        if resolve_product_id(offer) == wanted:
            return offer
    return None


def offer_for_subscription_type_label(label: str) -> Offer | None:
    """
    Match users.subscription_type (or similar) to a catalog offer.

    Compares against subscription_type_label, display label, and offer id.
    """
    wanted = (label or "").strip().casefold()
    if not wanted:
        return None
    for offer in subscription_offers():
        type_label = (
            offer.subscription_type_label or offer.label or ""
        ).strip().casefold()
        if type_label and type_label == wanted:
            return offer
        if (offer.label or "").strip().casefold() == wanted:
            return offer
        if offer.id.casefold() == wanted:
            return offer
    return None


def subscription_type_label(offer: Offer | None = None) -> str:
    target = offer or primary_subscription_offer()
    label = (target.subscription_type_label or target.label or "").strip()
    return label or "standard"


def catalog_pod_pricing() -> PerCardPricing:
    offer = deck_print_offer()
    if offer.per_card is None:
        raise ValueError("print_offer_missing_per_card_pricing")
    return offer.per_card


def print_amount_cents(
    card_count: int,
    pricing: PerCardPricing | None = None,
) -> int:
    rates = pricing if pricing is not None else catalog_pod_pricing()
    return rates.amount_cents(card_count)


def format_compact_cents(cents: int) -> str:
    """25 → 25¢; 199 → $1.99; 200 → $2."""
    if cents < 0:
        raise ValueError("cents_must_be_non_negative")
    if cents < 100:
        return f"{cents}¢"
    dollars = cents / 100
    if cents % 100 == 0:
        return f"${cents // 100}"
    return f"${dollars:.2f}"


def min_cards_for_unit_rate(
    cents_per_card: int,
    min_cents: int,
) -> int:
    """
    Smallest card count where cards * rate >= min.

    Help text uses “under N cards” for the floor (N from this value).
    """
    if cents_per_card <= 0:
        raise ValueError("invalid_cents_per_card")
    if min_cents <= 0:
        return 1
    return (min_cents + cents_per_card - 1) // cents_per_card


def format_print_download_help(
    pricing: PerCardPricing | None = None,
) -> str:
    """
    Subscribe / buy help: plan free-print quotas + one-time POD rates.
    """
    rates = pricing if pricing is not None else catalog_pod_pricing()
    quota_bits: list[str] = []
    for index, offer in enumerate(subscription_offers(), start=1):
        short = f"L{index}"
        quota = offer.print_downloads_per_month
        if quota is None:
            quota_bits.append(f"{short}: unlimited")
        else:
            quota_bits.append(f"{short}: {quota}/month")
    quota_clause = ", ".join(quota_bits)
    per = format_compact_cents(rates.cents_per_card)
    floor = format_compact_cents(rates.min_cents)
    under_n = min_cards_for_unit_rate(
        rates.cents_per_card,
        rates.min_cents,
    )
    return (
        f"Free prints follow your plan ({quota_clause}). "
        f"Past that, one-time download is {per} per card "
        f"({floor} minimum under {under_n} cards)."
    )


def resolve_subscription_offer(offer_id: str | None) -> Offer:
    """Resolve a subscription offer id, defaulting to the primary tier."""
    cleaned = (offer_id or "").strip()
    if not cleaned:
        return primary_subscription_offer()
    offer = get_offer(cleaned)
    if offer is None or offer.kind != "subscription":
        raise KeyError(f"unknown_subscription_offer:{cleaned}")
    return offer


def format_offer_price_display(offer: Offer) -> str:
    cents = offer.display_amount_cents
    if cents is None:
        return "—"
    dollars = cents / 100
    if cents % 100 == 0:
        money = f"${cents // 100}"
    else:
        money = f"${dollars:.2f}"
    interval = (offer.display_interval or "month").strip()
    return f"{money} / {interval}"
