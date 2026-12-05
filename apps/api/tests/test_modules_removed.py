"""0.14.0: Dokumente, Galerie und Haushaltsbudget aus der App entfernt.

Die Endpunkte sind standardmäßig abgeschaltet; vorhandene Daten lassen sich gezielt löschen.
"""

import io
from pathlib import Path

import pytest
from PIL import Image
from sqlalchemy import func, select

from tests.conftest import STRONG_PASSWORD

pytestmark = pytest.mark.integration


def test_bereiche_sind_abgeschaltet(client, make_user, login):
    make_user("admin", "andreas")
    h, _ = login("andreas")
    for path in ["/documents", "/gallery/albums", "/budget/books", "/location/family"]:
        assert client.get(f"/api/v1{path}", headers=h).status_code == 404, path
    # Urlaub, Pinnwand, Einkauf … bleiben
    for path in ["/trips", "/board", "/shopping/lists", "/conversations"]:
        assert client.get(f"/api/v1{path}", headers=h).status_code == 200, path


def _jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (60, 40), (10, 120, 200)).save(buf, format="JPEG")
    return buf.getvalue()


def test_daten_der_entfernten_bereiche_loeschen(monkeypatch, make_user, db):
    from fastapi.testclient import TestClient

    from app.cli import main
    from app.core.config import get_settings
    from app.main import create_app
    from app.modules.budget.models import BudgetBook, BudgetEntry
    from app.modules.documents.models import Document
    from app.modules.gallery.models import Album, Photo

    for name in ("DOCUMENTS_ENABLED", "GALLERY_ENABLED", "BUDGET_ENABLED"):
        monkeypatch.setenv(name, "true")
    get_settings.cache_clear()
    make_user("admin", "andreas")
    with TestClient(create_app()) as c:
        tok = c.post(
            "/api/v1/auth/login",
            json={"login": "andreas", "password": STRONG_PASSWORD, "client": "native"},
        ).json()["access_token"]
        h = {"Authorization": f"Bearer {tok}"}
        pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
        r = c.post(
            "/api/v1/documents",
            headers=h,
            data={"title": "Vertrag"},
            files={"file": ("v.pdf", pdf, "application/pdf")},
        )
        assert r.status_code == 201, r.text
        album = c.post("/api/v1/gallery/albums", headers=h, json={"title": "Urlaub"}).json()
        r = c.post(
            f"/api/v1/gallery/albums/{album['id']}/photos",
            headers=h,
            files=[("photos", ("a.jpg", _jpeg(), "image/jpeg"))],
        )
        assert r.status_code == 201, r.text
        book = c.post("/api/v1/budget/books", headers=h, json={"name": "Haushalt"}).json()
        r = c.post(
            f"/api/v1/budget/books/{book['id']}/entries",
            headers=h,
            json={"kind": "expense", "amount_cents": 1234, "booked_on": "2026-12-01"},
        )
        assert r.status_code == 201, r.text

    root = Path(get_settings().upload_dir)
    files_before = [p for p in root.rglob("*") if p.is_file()]
    assert files_before  # Dokument + Foto + Vorschau liegen auf der Platte

    def count(model):
        db.expire_all()
        return db.scalar(select(func.count()).select_from(model))

    monkeypatch.setattr("builtins.input", lambda _: "nein")
    assert main(["delete-module-data", "documents"]) == 1  # ohne Bestätigung nichts
    assert count(Document) == 1

    assert main(["delete-module-data", "documents", "--yes"]) == 0
    assert count(Document) == 0
    assert main(["delete-module-data", "gallery", "--yes"]) == 0
    assert count(Album) == 0 and count(Photo) == 0
    assert main(["delete-module-data", "budget", "--yes"]) == 0
    assert count(BudgetBook) == 0 and count(BudgetEntry) == 0
    assert not [p for p in files_before if p.exists()]  # alle Dateien entfernt
