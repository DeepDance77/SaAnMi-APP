"""Familienlogo auf der Startseite: Foto ohne Metadaten, Namen rundherum, nur Verwaltung ändert."""

import io

from PIL import Image


def _wide_jpeg_with_gps() -> bytes:
    img = Image.new("RGB", (2000, 1125), (30, 120, 200))  # Querformat wie ein Handyfoto
    exif = Image.Exif()
    gps = exif.get_ifd(0x8825)
    gps[2] = (36.0, 51.0, 0.0)
    gps[4] = (30.0, 42.0, 0.0)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    return buf.getvalue()


def test_logo_hochladen_ansehen_und_namen(client, make_user, login, db_ready):
    make_user("admin", "andreas")
    make_user("adult", "sabrina")
    make_user("child", "mia")
    make_user("guest", "oma")
    admin, _ = login("andreas")
    child, _ = login("mia")
    guest, _ = login("oma")

    assert client.get("/api/v1/family/logo-info").status_code == 401
    info = client.get("/api/v1/family/logo-info", headers=guest).json()
    # Ohne eigenen Text: Vornamen der Familie (ohne Gäste), Eltern zuerst
    assert info == {
        "has_logo": False,
        "caption": "Andreas · Sabrina · Mia",
        "custom_caption": None,
        "updated_at": None,
    }
    assert client.get("/api/v1/family/logo", headers=child).status_code == 404

    raw = _wide_jpeg_with_gps()
    files = {"file": ("urlaub.jpg", raw, "image/jpeg")}
    assert client.put("/api/v1/family/logo", headers=child, files=files).status_code == 403
    r = client.put("/api/v1/family/logo", headers=admin, files=files)
    assert r.status_code == 200 and r.json()["has_logo"] is True

    img = client.get("/api/v1/family/logo", headers=guest)
    assert img.status_code == 200 and img.headers["content-type"] == "image/webp"
    stored = Image.open(io.BytesIO(img.content))
    # Querformat bleibt erhalten (alle drei auf dem Bild), verkleinert, ohne GPS/EXIF
    assert stored.format == "WEBP" and stored.size == (1200, 675)
    assert not stored.getexif().get_ifd(0x8825) and not stored.info.get("exif")

    r = client.patch("/api/v1/family/logo", headers=admin, json={"caption": "  Familie Muntz  "})
    assert r.json()["caption"] == "Familie Muntz" and r.json()["custom_caption"] == "Familie Muntz"
    assert (
        client.patch("/api/v1/family/logo", headers=child, json={"caption": "x"}).status_code == 403
    )
    assert (
        client.patch("/api/v1/family/logo", headers=admin, json={"caption": "x" * 121}).status_code
        == 422
    )
    r = client.patch("/api/v1/family/logo", headers=admin, json={"caption": ""})
    assert r.json()["caption"] == "Andreas · Sabrina · Mia" and r.json()["custom_caption"] is None


def test_logo_ersetzen_entfernen_und_nur_bilder(client, make_user, login, db_ready):
    from pathlib import Path

    from app.core.config import get_settings

    make_user("admin", "andreas")
    admin, _ = login("andreas")
    folder = Path(get_settings().upload_dir) / "family"
    bad = {"file": ("x.pdf", b"%PDF-1.4 kein Bild", "application/pdf")}
    assert client.put("/api/v1/family/logo", headers=admin, files=bad).status_code == 415

    for _ in range(2):
        files = {"file": ("u.jpg", _wide_jpeg_with_gps(), "image/jpeg")}
        assert client.put("/api/v1/family/logo", headers=admin, files=files).status_code == 200
    assert len(list(folder.iterdir())) == 1  # altes Bild und Vorschau entfernt

    r = client.delete("/api/v1/family/logo", headers=admin)
    assert r.status_code == 200 and r.json()["has_logo"] is False
    assert list(folder.iterdir()) == []
    assert client.get("/api/v1/family/logo", headers=admin).status_code == 404
