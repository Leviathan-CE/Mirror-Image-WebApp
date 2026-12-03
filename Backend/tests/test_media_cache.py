"""Split Cache-Control for published/preview vs not-published art."""

from __future__ import annotations

from app.media_cache import (
    LONG_CACHE_CONTROL,
    NO_STORE_CACHE_CONTROL,
    media_cache_control_for_key,
)


def test_unknown_key_is_no_store(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.media_cache.card_publish_status_for_media_key",
        lambda _key: None,
    )
    assert (
        media_cache_control_for_key("set/face.png")
        == NO_STORE_CACHE_CONTROL
    )


def test_not_published_is_no_store(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.media_cache.card_publish_status_for_media_key",
        lambda _key: "not published",
    )
    assert (
        media_cache_control_for_key("set/face.png")
        == NO_STORE_CACHE_CONTROL
    )


def test_published_and_preview_long_cache(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.media_cache.card_publish_status_for_media_key",
        lambda _key: "published",
    )
    assert (
        media_cache_control_for_key("set/face.png")
        == LONG_CACHE_CONTROL
    )
    monkeypatch.setattr(
        "app.media_cache.card_publish_status_for_media_key",
        lambda _key: "preview",
    )
    assert (
        media_cache_control_for_key("set/face.png")
        == LONG_CACHE_CONTROL
    )


def test_deck_and_system_keys_are_no_store() -> None:
    assert (
        media_cache_control_for_key("decks/1/cover.png")
        == NO_STORE_CACHE_CONTROL
    )
    assert (
        media_cache_control_for_key("system/card_back.webp")
        == NO_STORE_CACHE_CONTROL
    )
