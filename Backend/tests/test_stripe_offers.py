"""Offer catalog helpers (no Stripe network)."""

from __future__ import annotations

import pytest

from app.stripe_offers import (
    DECK_PRINT_OFFER_ID,
    PRIMARY_SUBSCRIPTION_OFFER_ID,
    PerCardPricing,
    format_print_download_help,
    get_offer,
    offer_for_product_id,
    offer_for_subscription_type_label,
    print_amount_cents,
    primary_subscription_offer,
    resolve_pod_unit_product_id,
    resolve_product_id,
    subscription_offers,
    subscription_type_label,
)
from app.subscription import default_subscription_type, stripe_product_id


def test_primary_subscription_offer_fields():
    offer = primary_subscription_offer()
    assert offer.id == PRIMARY_SUBSCRIPTION_OFFER_ID
    assert offer.id == "level3_warmachine"
    assert offer.kind == "subscription"
    assert offer.label
    assert offer.features
    assert "deck_printout" in offer.entitlements
    assert offer.print_downloads_per_month is None
    assert offer.product_id_env == "STRIPE_PRODUCT_ID_LVL_3"


def test_three_subscription_tiers_exist():
    ids = {offer.id for offer in subscription_offers()}
    assert ids == {
        "level1_archivist",
        "level2_dataminer",
        "level3_warmachine",
    }
    lvl1 = get_offer("level1_archivist")
    lvl2 = get_offer("level2_dataminer")
    lvl3 = get_offer("level3_warmachine")
    assert lvl1 is not None and lvl1.print_downloads_per_month == 5
    assert lvl2 is not None and lvl2.print_downloads_per_month == 15
    assert "preview_cards" not in lvl1.entitlements
    assert "duplex_print" not in lvl1.entitlements
    assert "duplex_print" in lvl2.entitlements
    assert lvl3 is not None and "duplex_print" in lvl3.entitlements


def test_print_amount_uses_minimum_under_8_cards():
    # 25¢/card; $1.99 floor → under 8 cards stay at 199
    assert print_amount_cents(1) == 199
    assert print_amount_cents(7) == 199
    assert print_amount_cents(8) == 200
    assert print_amount_cents(40) == 1000


def test_print_download_help_tracks_quotas_and_rates():
    help_text = format_print_download_help()
    assert "L1: 5/month" in help_text
    assert "L2: 15/month" in help_text
    assert "L3: unlimited" in help_text
    assert "25¢ per card" in help_text
    assert "$1.99 minimum under 8 cards" in help_text

    custom = format_print_download_help(
        PerCardPricing(cents_per_card=30, min_cents=250)
    )
    assert "30¢ per card" in custom
    assert "$2.50 minimum under 9 cards" in custom


def test_subscription_type_comes_from_catalog_not_env(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("STRIPE_SUBSCRIPTION_TYPE", "should-be-ignored")
    assert default_subscription_type() == subscription_type_label()
    assert "WARMACHINE" in default_subscription_type().upper()


def test_product_id_reads_offer_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("STRIPE_PRODUCT_ID_LVL_3", "prod_sub_test")
    assert stripe_product_id() == "prod_sub_test"
    print_offer = get_offer(DECK_PRINT_OFFER_ID)
    assert print_offer is not None
    monkeypatch.setenv("STRIPE_PRODUCT_ID_POD_MIN", "prod_pod_min_test")
    monkeypatch.setenv("STRIPE_PRODUCT_ID_POD", "prod_pod_unit_test")
    assert resolve_product_id(print_offer) == "prod_pod_min_test"
    assert resolve_pod_unit_product_id() == "prod_pod_unit_test"


def test_offer_for_product_id_matches_tier(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("STRIPE_PRODUCT_ID_LVL_1", "prod_lvl1")
    monkeypatch.setenv("STRIPE_PRODUCT_ID_LVL_2", "prod_lvl2")
    monkeypatch.setenv("STRIPE_PRODUCT_ID_LVL_3", "prod_lvl3")
    assert offer_for_product_id("prod_lvl1").id == "level1_archivist"
    assert offer_for_product_id("prod_lvl2").id == "level2_dataminer"
    assert offer_for_product_id("prod_lvl3").id == "level3_warmachine"
    assert offer_for_product_id("prod_unknown") is None


def test_offer_for_subscription_type_label_matches_tiers():
    lvl1 = offer_for_subscription_type_label("LEVEL 1 — ARCHIVIST")
    lvl2 = offer_for_subscription_type_label("LEVEL 2 — DATAMINER")
    lvl3 = offer_for_subscription_type_label("LEVEL 3 — WARMACHINE")
    assert lvl1 is not None and lvl1.print_downloads_per_month == 5
    assert lvl2 is not None and lvl2.print_downloads_per_month == 15
    assert lvl3 is not None and lvl3.print_downloads_per_month is None
    assert offer_for_subscription_type_label("level1_archivist") is not None
    assert offer_for_subscription_type_label("nope") is None
