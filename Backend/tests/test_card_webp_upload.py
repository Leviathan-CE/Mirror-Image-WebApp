"""Card face / art uploads must be client-encoded WebP (no PNG masters)."""

from __future__ import annotations

from io import BytesIO

from PIL import Image


def _webp_bytes(width: int = 64, height: int = 96) -> bytes:
    image = Image.new("RGB", (width, height), (10, 20, 30))
    buffer = BytesIO()
    image.save(buffer, format="WEBP", quality=75)
    return buffer.getvalue()


def _png_bytes(width: int = 64, height: int = 96) -> bytes:
    image = Image.new("RGB", (width, height), (10, 20, 30))
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def test_thumbnail_rejects_png(
    client, admin_headers, sample_card_id
):
    response = client.post(
        f"/cards/{sample_card_id}/thumbnail",
        headers=admin_headers,
        files={
            "file": ("face.png", _png_bytes(), "image/png"),
        },
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "grid_webp_required"


def test_thumbnail_accepts_webp_as_grid(
    client, admin_headers, sample_card_id
):
    response = client.post(
        f"/cards/{sample_card_id}/thumbnail",
        headers=admin_headers,
        files={
            "file": ("face.webp", _webp_bytes(), "image/webp"),
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body.get("card_grid_path")
    assert "sig=" in body["card_grid_path"]


def test_art_rejects_png(client, admin_headers, sample_card_id):
    response = client.post(
        f"/cards/{sample_card_id}/art",
        headers=admin_headers,
        files={
            "file": ("art.png", _png_bytes(), "image/png"),
        },
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "art_webp_required"


def test_art_accepts_webp(client, admin_headers, sample_card_id):
    response = client.post(
        f"/cards/{sample_card_id}/art",
        headers=admin_headers,
        files={
            "file": ("art.webp", _webp_bytes(128, 128), "image/webp"),
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body.get("card_art_webp_path") or body.get("card_art_path")
    path = body.get("card_art_webp_path") or body["card_art_path"]
    assert "sig=" in path
