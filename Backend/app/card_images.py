"""Card face derivatives for low-bandwidth library grids."""

from __future__ import annotations

import logging
from io import BytesIO
from pathlib import Path

from PIL import Image

logger = logging.getLogger(__name__)

# Library / deck tile size — enough for ~200–300px CSS cards.
GRID_MAX_WIDTH = 400
GRID_WEBP_QUALITY = 75
GRID_SUFFIX = "grid"
GRID_EXTENSION = ".webp"


def grid_filename(card_slug: str, id_slug: str) -> str:
    return f"{card_slug}_{id_slug}_{GRID_SUFFIX}{GRID_EXTENSION}"


def relative_grid_path(
    set_slug: str,
    card_slug: str,
    id_slug: str,
) -> str:
    name = grid_filename(card_slug, id_slug)
    return f"thumbnails/{set_slug}/{name}"


def write_card_grid_webp(
    source_bytes: bytes,
    dest_path: Path,
    *,
    max_width: int = GRID_MAX_WIDTH,
    quality: int = GRID_WEBP_QUALITY,
) -> int:
    """
    Write a resized WebP grid face next to the full card face.

    Returns the number of bytes written.
    """
    if not source_bytes:
        raise ValueError("empty_source_image")
    if max_width <= 0:
        raise ValueError("invalid_max_width")

    with Image.open(BytesIO(source_bytes)) as image:
        image.load()
        if image.mode in ("P", "RGBA"):
            work = image.convert("RGBA")
        else:
            work = image.convert("RGB")

        width, height = work.size
        if width > max_width:
            ratio = max_width / width
            new_height = max(1, round(height * ratio))
            work = work.resize(
                (max_width, new_height),
                Image.Resampling.LANCZOS,
            )

        dest_path.parent.mkdir(parents=True, exist_ok=True)

        # Flatten alpha onto black for smaller RGB WebP.
        if work.mode == "RGBA":
            background = Image.new("RGB", work.size, (0, 0, 0))
            background.paste(work, mask=work.split()[3])
            work = background

        work.save(
            dest_path,
            format="WEBP",
            quality=quality,
            method=6,
        )

    size = dest_path.stat().st_size
    logger.info("wrote card grid %s (%s bytes)", dest_path, size)
    return size
