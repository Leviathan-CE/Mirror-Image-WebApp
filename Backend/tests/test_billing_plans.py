"""Subscription plan cards prefer live Stripe Price amounts."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient


class _FakePrice:
    def __init__(self, data: dict):
        self._data = data

    def to_dict(self) -> dict:
        return dict(self._data)


def test_billing_plans_uses_stripe_unit_amount(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_fake")
    monkeypatch.setenv("STRIPE_PRICE_ID_LVL_1", "price_lvl1")
    monkeypatch.setenv("STRIPE_PRICE_ID_LVL_2", "price_lvl2")
    monkeypatch.setenv("STRIPE_PRICE_ID_LVL_3", "price_lvl3")

    amounts = {
        "price_lvl1": 450,
        "price_lvl2": 1050,
        "price_lvl3": 2500,
    }

    def fake_retrieve(price_id: str):
        cents = amounts[price_id]
        return _FakePrice(
            {
                "unit_amount": cents,
                "currency": "usd",
                "recurring": {"interval": "month"},
            }
        )

    monkeypatch.setattr(
        "app.routers.billing.stripe.Price.retrieve",
        fake_retrieve,
    )

    response = client.get("/billing/plans")
    assert response.status_code == 200
    body = response.json()
    by_id = {p["offer_id"]: p for p in body["plans"]}

    assert by_id["level1_archivist"]["unit_amount"] == 450
    assert by_id["level1_archivist"]["price_display"] == "$4.50 / month"
    assert by_id["level2_dataminer"]["unit_amount"] == 1050
    assert by_id["level2_dataminer"]["price_display"] == "$10.50 / month"
    assert by_id["level3_warmachine"]["unit_amount"] == 2500
    assert by_id["level3_warmachine"]["price_display"] == "$25 / month"


def test_billing_plans_falls_back_when_stripe_fails(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_fake")
    monkeypatch.setenv("STRIPE_PRICE_ID_LVL_1", "price_lvl1")
    monkeypatch.setenv("STRIPE_PRICE_ID_LVL_2", "price_lvl2")
    monkeypatch.setenv("STRIPE_PRICE_ID_LVL_3", "price_lvl3")

    import stripe

    def boom(_price_id: str):
        raise stripe.error.StripeError("offline")

    monkeypatch.setattr(
        "app.routers.billing.stripe.Price.retrieve",
        boom,
    )

    response = client.get("/billing/plans")
    assert response.status_code == 200
    body = response.json()
    by_id = {p["offer_id"]: p for p in body["plans"]}

    # Catalog fallbacks from stripe_offers.OFFERS.
    assert by_id["level1_archivist"]["unit_amount"] == 499
    assert by_id["level1_archivist"]["price_display"] == "$4.99 / month"
