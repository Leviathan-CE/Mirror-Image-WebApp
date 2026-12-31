"""Logged-in password change: re-auth, sessions, rate limit, notice."""

from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from psycopg2 import OperationalError

from app.db import get_connection
from app.email_tokens import send_password_changed_email
from app.main import app
from app.security import SESSION_COOKIE_NAME, hash_password


NEW_PASSWORD = "newpass456"


def _user(*, password: str | None = "testpass123") -> dict:
    suffix = uuid.uuid4().hex[:10]
    email = f"pwd_{suffix}@example.com"
    name = f"pwd_{suffix}"
    stored = None
    if password is not None:
        stored = hash_password(password)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO users (
                    user_name, email, password, role, is_active,
                    email_verification_sent, email_verification_received,
                    email_verified_at
                )
                VALUES (
                    %(name)s, %(email)s, %(password)s, 'user', TRUE,
                    TRUE, TRUE, NOW()
                )
                RETURNING id
                """,
                {
                    "name": name,
                    "email": email,
                    "password": stored,
                },
            )
            user_id = int(cur.fetchone()[0])
        conn.commit()
    return {
        "id": user_id,
        "email": email,
        "name": name,
        "password": password,
    }


def _unity(client: TestClient, account: dict) -> str:
    response = client.post(
        "/auth/login",
        json={
            "identifier": account["email"],
            "password": account["password"],
            "client": "unity",
        },
    )
    assert response.status_code == 200
    assert response.json()["user"]["has_password"] is True
    return response.json()["access_token"]


def _bearer(raw: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {raw}"}


def _password_hash(user_id: int) -> str | None:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT password
                  FROM users
                 WHERE id = %(id)s
                """,
                {"id": user_id},
            )
            row = cur.fetchone()
    if row is None:
        return None
    return row[0]


def _session_count(user_id: int) -> int:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT COUNT(*)
                  FROM user_sessions
                 WHERE user_id = %(id)s
                """,
                {"id": user_id},
            )
            return int(cur.fetchone()[0])


def _purge() -> None:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    DELETE FROM auth_rate_limits
                     WHERE purpose = 'password_change'
                    """
                )
                cur.execute(
                    """
                    DELETE FROM users
                     WHERE lower(email) LIKE 'pwd\\_%@example.com'
                           ESCAPE '\\'
                    """
                )
            conn.commit()
    except OperationalError:
        return


@pytest.fixture(scope="module", autouse=True)
def _purge_password_rows():
    _purge()
    yield
    _purge()


@pytest.fixture
def notice_calls(monkeypatch: pytest.MonkeyPatch) -> list[dict]:
    calls: list[dict] = []

    def _fake(*, to: str, user_name: str) -> None:
        calls.append({"to": to, "user_name": user_name})

    monkeypatch.setattr(
        "app.routers.auth.send_password_changed_email",
        _fake,
    )
    return calls


def test_notice_email_has_no_token_or_password(
    monkeypatch: pytest.MonkeyPatch,
):
    captured: dict = {}

    def _fake_send(**kwargs):
        captured.update(kwargs)

    monkeypatch.setattr(
        "app.email_tokens.send_email",
        _fake_send,
    )
    send_password_changed_email(
        to="owner@example.com",
        user_name="Pilot",
    )
    blob = (
        str(captured.get("subject", ""))
        + str(captured.get("text_body", ""))
        + str(captured.get("html_body", ""))
    )
    assert "token=" not in blob
    assert "testpass123" not in blob
    assert NEW_PASSWORD not in blob
    assert "/forgot-password" in blob
    assert captured["to"] == "owner@example.com"


def test_logged_out_change_is_rejected(
    client: TestClient, require_db: None
):
    response = client.post(
        "/auth/me/password",
        json={
            "current_password": "testpass123",
            "new_password": NEW_PASSWORD,
        },
    )
    assert response.status_code == 401


def test_wrong_current_password_keeps_hash_and_sessions(
    client: TestClient,
    require_db: None,
    notice_calls: list[dict],
):
    account = _user()
    raw = _unity(client, account)
    before_hash = _password_hash(account["id"])
    before_sessions = _session_count(account["id"])
    response = client.post(
        "/auth/me/password",
        headers=_bearer(raw),
        json={
            "current_password": "wrong-password",
            "new_password": NEW_PASSWORD,
        },
    )
    assert response.status_code == 401
    assert response.json()["detail"] == "invalid_credentials"
    assert _password_hash(account["id"]) == before_hash
    assert _session_count(account["id"]) == before_sessions
    assert notice_calls == []
    me = client.get("/auth/me", headers=_bearer(raw))
    assert me.status_code == 200
    assert "password" not in me.json()


def test_sixth_wrong_guess_is_rate_limited(
    client: TestClient, require_db: None
):
    account = _user()
    raw = _unity(client, account)
    payload = {
        "current_password": "wrong-password",
        "new_password": NEW_PASSWORD,
    }
    last_status = 0
    for _ in range(5):
        failed = client.post(
            "/auth/me/password",
            headers=_bearer(raw),
            json=payload,
        )
        last_status = failed.status_code
        assert failed.status_code == 401
    blocked = client.post(
        "/auth/me/password",
        headers=_bearer(raw),
        json=payload,
    )
    assert last_status == 401
    assert blocked.status_code == 429
    assert blocked.json()["detail"] == "rate_limited"


def test_google_only_account_cannot_change_password(
    client: TestClient, require_db: None
):
    account = _user(password=None)
    from app.sessions import insert_session

    with get_connection() as conn:
        with conn.cursor() as cur:
            raw = insert_session(cur, account["id"], unity=True)
        conn.commit()
    me = client.get("/auth/me", headers=_bearer(raw))
    assert me.status_code == 200
    assert me.json()["has_password"] is False
    response = client.post(
        "/auth/me/password",
        headers=_bearer(raw),
        json={
            "current_password": "anything1",
            "new_password": NEW_PASSWORD,
        },
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "password_not_set"
    assert _password_hash(account["id"]) is None


def test_same_password_is_rejected(
    client: TestClient, require_db: None, notice_calls: list[dict]
):
    account = _user()
    raw = _unity(client, account)
    response = client.post(
        "/auth/me/password",
        headers=_bearer(raw),
        json={
            "current_password": account["password"],
            "new_password": account["password"],
        },
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "password_unchanged"
    assert notice_calls == []


def test_success_rotates_sessions_and_sends_notice(
    client: TestClient,
    require_db: None,
    notice_calls: list[dict],
):
    account = _user()
    first = _unity(client, account)
    second = _unity(TestClient(app), account)
    changed = client.post(
        "/auth/me/password",
        headers=_bearer(first),
        json={
            "current_password": account["password"],
            "new_password": NEW_PASSWORD,
        },
    )
    assert changed.status_code == 200
    body = changed.json()
    assert body["ok"] is True
    assert "access_token" in body
    assert "current_password" not in body
    assert "new_password" not in body
    assert "password" not in body
    fresh = body["access_token"]
    assert client.get(
        "/auth/me", headers=_bearer(first)
    ).status_code == 401
    assert client.get(
        "/auth/me", headers=_bearer(second)
    ).status_code == 401
    me = client.get("/auth/me", headers=_bearer(fresh))
    assert me.status_code == 200
    assert me.json()["has_password"] is True
    old_login = client.post(
        "/auth/login",
        json={
            "identifier": account["email"],
            "password": account["password"],
        },
    )
    assert old_login.status_code == 401
    new_login = client.post(
        "/auth/login",
        json={
            "identifier": account["email"],
            "password": NEW_PASSWORD,
        },
    )
    assert new_login.status_code == 200
    assert len(notice_calls) == 1
    assert notice_calls[0]["to"] == account["email"]
    assert notice_calls[0]["user_name"] == account["name"]


def test_web_cookie_rotates_on_success(
    client: TestClient, require_db: None, notice_calls: list[dict]
):
    account = _user()
    logged_in = client.post(
        "/auth/login",
        json={
            "identifier": account["email"],
            "password": account["password"],
        },
    )
    assert logged_in.status_code == 200
    old_cookie = client.cookies.get(SESSION_COOKIE_NAME)
    assert old_cookie
    changed = client.post(
        "/auth/me/password",
        json={
            "current_password": account["password"],
            "new_password": NEW_PASSWORD,
        },
    )
    assert changed.status_code == 200
    assert "access_token" not in changed.json()
    new_cookie = client.cookies.get(SESSION_COOKIE_NAME)
    assert new_cookie
    assert new_cookie != old_cookie
    stale = TestClient(app)
    stale.cookies.set(SESSION_COOKIE_NAME, old_cookie)
    assert stale.get("/auth/me").status_code == 401
    assert client.get("/auth/me").status_code == 200
    assert len(notice_calls) == 1


def test_notice_failure_does_not_undo_change(
    client: TestClient,
    require_db: None,
    monkeypatch: pytest.MonkeyPatch,
):
    def _boom(*, to: str, user_name: str) -> None:
        raise RuntimeError("smtp down")

    monkeypatch.setattr(
        "app.routers.auth.send_password_changed_email",
        _boom,
    )
    account = _user()
    raw = _unity(client, account)
    changed = client.post(
        "/auth/me/password",
        headers=_bearer(raw),
        json={
            "current_password": account["password"],
            "new_password": NEW_PASSWORD,
        },
    )
    assert changed.status_code == 200
    login = client.post(
        "/auth/login",
        json={
            "identifier": account["email"],
            "password": NEW_PASSWORD,
            "client": "unity",
        },
    )
    assert login.status_code == 200
