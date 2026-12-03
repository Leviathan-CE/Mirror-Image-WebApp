"""WebP grid / illustration path naming."""

from __future__ import annotations

from app.card_images import (
    art_webp_filename,
    grid_filename,
    relative_art_webp_path,
    relative_grid_path,
)


def test_grid_naming() -> None:
    assert grid_filename("hard_light", "42") == "hard_light_42_grid.webp"
    assert (
        relative_grid_path("aeratheas_clamity", "hard_light", "42")
        == "thumbnails/aeratheas_clamity/hard_light_42_grid.webp"
    )


def test_art_webp_naming() -> None:
    assert art_webp_filename("hard_light", "42") == "hard_light_42_art.webp"
    assert (
        relative_art_webp_path(
            "aeratheas_clamity", "hard_light", "42"
        )
        == "thumbnails/aeratheas_clamity/hard_light_42_art.webp"
    )
