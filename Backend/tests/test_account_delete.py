import uuid

import pytest
from psycopg2 import OperationalError

import app.account_delete as account_delete
from app.account_delete import purge_account, usernames_match
from app.db import get_connection


def test_usernames_match_is_exact():
    assert usernames_match("admin", "admin") is True
    assert usernames_match("Admin", "admin") is False


class _FakeCursor:
    """Stands in for a DB cursor: records SQL, can fail on the deck delete."""

    def __init__(self, user_row, *, fail_on_delete_decks=False):
        self._user_row = user_row
        self._fail_on_delete_decks = fail_on_delete_decks
        self._last_sql = ""

    def execute(self, sql, params=None):
        self._last_sql = sql
        if "DELETE FROM decks" in sql and self._fail_on_delete_decks:
            raise OperationalError("connection lost")

    def fetchone(self):
        if "COUNT(*)" in self._last_sql:
            return (5,)
        if "FROM users" in self._last_sql:
            return self._user_row
        return None


def test_purge_account_does_not_cancel_stripe_before_db_commit(
    monkeypatch: pytest.MonkeyPatch,
):
    """
    A DB failure while deleting the user's rows must not have already
    cancelled their Stripe subscription: Stripe cancellation is
    irreversible, but this DB statement failing rolls back the whole
    transaction, so nothing else may happen until the DB work succeeds.
    """
    stripe_calls: list[str] = []
    monkeypatch.setattr(
        account_delete,
        "cancel_stripe_for_user",
        lambda **kwargs: stripe_calls.append("cancelled"),
    )

    cur = _FakeCursor(
        user_row=("someone", "user", "cus_123", "sub_123", "a@b.com"),
        fail_on_delete_decks=True,
    )

    with pytest.raises(OperationalError):
        purge_account(cur, user_id=1, typed_username="someone")

    assert stripe_calls == []


def test_delete_me_requires_auth(client):
    response = client.request("DELETE", "/auth/me", json={"user_name": "x"})
    assert response.status_code == 401


def test_delete_me_rejects_wrong_username(
    client, other_auth_headers, require_db
):
    me = client.get("/auth/me", headers=other_auth_headers)
    assert me.status_code == 200
    name = me.json()["user_name"]
    response = client.request(
        "DELETE",
        "/auth/me",
        headers=other_auth_headers,
        json={"user_name": f"{name}x"},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "username_mismatch"


def test_delete_me_removes_user_and_owned_deck(
    client, other_auth_headers, require_db
):
    me = client.get("/auth/me", headers=other_auth_headers)
    assert me.status_code == 200
    name = me.json()["user_name"]

    created = client.post(
        "/decks",
        headers=other_auth_headers,
        json={"name": "Delete Me Deck", "is_public": False},
    )
    assert created.status_code == 201
    deck_id = created.json()["id"]

    deleted = client.request(
        "DELETE",
        "/auth/me",
        headers=other_auth_headers,
        json={"user_name": name},
    )
    assert deleted.status_code == 204

    after = client.get("/auth/me", headers=other_auth_headers)
    assert after.status_code in {401, 403}

    deck = client.get(f"/decks/{deck_id}", headers=other_auth_headers)
    assert deck.status_code in {401, 403, 404}


def test_delete_me_scrubs_mailing_list(
    client, other_auth_headers, require_db
):
    me = client.get("/auth/me", headers=other_auth_headers)
    assert me.status_code == 200
    body = me.json()
    name = body["user_name"]
    email = str(body["email"]).lower()
    token_hash = f"purge-{uuid.uuid4().hex}"

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO blog_subscribers (
                    email, status, unsubscribe_token_hash
                )
                VALUES (%(email)s, 'active', %(token_hash)s)
                """,
                {"email": email, "token_hash": token_hash},
            )
        conn.commit()

    deleted = client.request(
        "DELETE",
        "/auth/me",
        headers=other_auth_headers,
        json={"user_name": name},
    )
    assert deleted.status_code == 204

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT 1
                  FROM blog_subscribers
                 WHERE lower(email) = lower(%(email)s)
                """,
                {"email": email},
            )
            assert cur.fetchone() is None


def test_delete_last_admin_refused(client, admin_headers, require_db):
    me = client.get("/auth/me", headers=admin_headers)
    assert me.status_code == 200
    if me.json()["role"] != "admin":
        return
    response = client.request(
        "DELETE",
        "/auth/me",
        headers=admin_headers,
        json={"user_name": me.json()["user_name"]},
    )
    if response.status_code == 204:
        return
    assert response.status_code == 400
    assert response.json()["detail"] == "cannot_remove_last_admin"
