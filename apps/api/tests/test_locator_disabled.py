"""0.12.0: Familienkarte entfernt – Server-Teil abgeschaltet, gespeicherte Daten löschbar."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select

pytestmark = pytest.mark.integration


def test_standort_endpunkte_sind_abgeschaltet(client, make_user, login):
    make_user("admin", "andreas")
    h, _ = login("andreas")
    for method, path in [
        ("get", "/api/v1/location/family"),
        ("get", "/api/v1/location/settings"),
        ("put", "/api/v1/location/settings"),
        ("post", "/api/v1/location/updates"),
        ("get", "/api/v1/location/shortcut/abc/arrive"),
    ]:
        assert getattr(client, method)(path, headers=h).status_code in (404, 405), path


def test_cli_loescht_alle_standortdaten(monkeypatch, make_user, db):
    from fastapi.testclient import TestClient

    from app.cli import main
    from app.core.config import get_settings
    from app.main import create_app
    from app.modules.locator.models import LocationSettings, LocationUpdate
    from tests.conftest import STRONG_PASSWORD

    monkeypatch.setenv("LOCATOR_ENABLED", "true")
    get_settings.cache_clear()
    papa = make_user("adult", "papa")
    with TestClient(create_app()) as c:
        tok = c.post(
            "/api/v1/auth/login",
            json={"login": "papa", "password": STRONG_PASSWORD, "client": "native"},
        ).json()["access_token"]
        h = {"Authorization": f"Bearer {tok}"}
        assert (
            c.put("/api/v1/location/settings", headers=h, json={"sharing": "on"}).status_code == 200
        )
        db.expire_all()
        s = db.get(LocationSettings, papa.id)
        s.sharing_since = datetime.now(UTC) - timedelta(hours=1)
        db.commit()
        at = datetime.now(UTC) - timedelta(minutes=5)
        point = {
            "latitude": 52.52,
            "longitude": 13.405,
            "accuracy_m": 15,
            "recorded_at": at.isoformat(),
        }
        r = c.post("/api/v1/location/updates", headers=h, json={"points": [point]})
        assert r.status_code == 200, r.text
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(LocationUpdate)) == 1

    monkeypatch.setattr("builtins.input", lambda _: "nein")
    assert main(["locator-delete-data"]) == 1  # ohne Bestätigung nichts löschen
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(LocationUpdate)) == 1

    assert main(["locator-delete-data", "--yes"]) == 0
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(LocationUpdate)) == 0
    assert db.scalar(select(func.count()).select_from(LocationSettings)) == 0
