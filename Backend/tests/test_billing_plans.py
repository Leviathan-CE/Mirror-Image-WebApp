"""Subscription plan cards follow each Stripe product's default price."""

from __future__ import annotations

import pytest
import stripe
from fastapi.testclient import TestClient

from app.routers import billing as billing_router


def _product(product_id: str, price: dict | None) -> stripe.Product:
    return stripe.Product.construct_from(
        {
            "id": product_id,
            "object": "product",
            "active": True,
            "default_price": price,
        },
        "sk_test_fake",
    )


def _price(price_id: str, cents: int, recurring: bool = True) -> dict:
    price = {
        "id": price_id,
        "object": "price",
        "active": True,
        "unit_amount": cents,
        "currency": "usd",
        "recurring": None,
    }
    if recurring:
        price["recurring"] = {"interval": "month"}
    return price


@pytest.fixture
def product_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_fake")
    monkeypatch.setenv("STRIPE_PRODUCT_ID_LVL_1", "prod_lvl1")
    monkeypatch.setenv("STRIPE_PRODUCT_ID_LVL_2", "prod_lvl2")
    monkeypatch.setenv("STRIPE_PRODUCT_ID_LVL_3", "prod_lvl3")


def _fake_products(
    monkeypatch: pytest.MonkeyPatch,
    prices: dict[str, dict | None],
) -> None:
    def fake_retrieve(product_id: str, expand: list[str]):
        assert expand == ["default_price"]
        return _product(product_id, prices[product_id])

    monkeypatch.setattr(
        billing_router.stripe.Product,
        "retrieve",
        fake_retrieve,
    )


def _plans_by_id(client: TestClient) -> dict[str, dict]:
    response = client.get("/billing/plans")
    assert response.status_code == 200
    body = response.json()
    return {plan["offer_id"]: plan for plan in body["plans"]}


def test_billing_plans_follows_product_default_price(
    client: TestClient,
    product_env: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    prices: dict[str, dict | None] = {
        "prod_lvl1": _price("price_lvl1", 450),
        "prod_lvl2": _price("price_lvl2", 1050),
        "prod_lvl3": _price("price_lvl3", 2500),
    }
    _fake_products(monkeypatch, prices)

    by_id = _plans_by_id(client)
    assert by_id["level1_archivist"]["unit_amount"] == 450
    assert by_id["level1_archivist"]["price_display"] == "$4.50 / month"
    assert by_id["level2_dataminer"]["unit_amount"] == 1050
    assert by_id["level2_dataminer"]["price_display"] == "$10.50 / month"
    assert by_id["level3_warmachine"]["unit_amount"] == 2500
    assert by_id["level3_warmachine"]["price_display"] == "$25 / month"

    prices["prod_lvl1"] = _price("price_lvl1_new", 600)
    by_id = _plans_by_id(client)
    assert by_id["level1_archivist"]["unit_amount"] == 600
    assert by_id["level1_archivist"]["price_display"] == "$6 / month"


def test_billing_plans_falls_back_when_stripe_fails(
    client: TestClient,
    product_env: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def boom(_product_id: str, expand: list[str]):
        raise stripe.StripeError("offline")

    monkeypatch.setattr(
        billing_router.stripe.Product,
        "retrieve",
        boom,
    )

    by_id = _plans_by_id(client)

    # Catalog fallbacks from stripe_offers.OFFERS.
    assert by_id["level1_archivist"]["unit_amount"] == 499
    assert by_id["level1_archivist"]["price_display"] == "$4.99 / month"


def test_billing_plans_falls_back_without_default_price(
    client: TestClient,
    product_env: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _fake_products(
        monkeypatch,
        {"prod_lvl1": None, "prod_lvl2": None, "prod_lvl3": None},
    )
    by_id = _plans_by_id(client)
    assert by_id["level1_archivist"]["unit_amount"] == 499


def test_subscription_price_requires_recurring_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _fake_products(
        monkeypatch,
        {
            "prod_ok": _price("price_ok", 500),
            "prod_once": _price("price_once", 500, recurring=False),
        },
    )
    resolve = billing_router._subscription_price_id_for_product
    assert resolve("prod_ok") == "price_ok"
    with pytest.raises(billing_router.HTTPException) as caught:
        resolve("prod_once")
    assert caught.value.detail == "stripe_default_price_not_recurring"


def test_pod_pricing_uses_product_default_prices(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_fake")
    monkeypatch.setenv("STRIPE_PRODUCT_ID_POD", "prod_pod")
    monkeypatch.setenv("STRIPE_PRODUCT_ID_POD_MIN", "prod_pod_min")
    _fake_products(
        monkeypatch,
        {
            "prod_pod": _price("price_pod", 30, recurring=False),
            "prod_pod_min": _price("price_min", 250, recurring=False),
        },
    )
    pricing = billing_router._resolve_pod_pricing()
    assert pricing.cents_per_card == 30
    assert pricing.min_cents == 250
