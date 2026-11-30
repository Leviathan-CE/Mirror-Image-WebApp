"""WebP grid derivative for library / deck tiles."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

from PIL import Image

from app.card_images import (
    GRID_MAX_WIDTH,
    grid_filename,
    relative_grid_path,
    write_card_grid_webp,
)


def _png_bytes(width: int, height: int) -> bytes:
    image = Image.new("RGB", (width, height), (20, 40, 80))
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def test_grid_naming() -> None:
    assert grid_filename("hard_light", "42") == "hard_light_42_grid.webp"
    assert (
        relative_grid_path("aeratheas_clamity", "hard_light", "42")
        == "thumbnails/aeratheas_clamity/hard_light_42_grid.webp"
    )


def test_write_card_grid_webp_resizes(tmp_path: Path) -> None:
    source = _png_bytes(900, 1200)
    dest = tmp_path / "face_grid.webp"

    size = write_card_grid_webp(source, dest)

    assert size > 0
    assert dest.is_file()
    with Image.open(dest) as out:
        assert out.format == "WEBP"
        assert out.size[0] == GRID_MAX_WIDTH
        assert out.size[1] == 533
