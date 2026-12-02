def test_health_liefert_ok(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["app"] == "SaAnMi APP"
    assert body["version"] == "0.1.0"
    assert body["environment"] == "test"


def test_sicherheitsheader_sind_gesetzt(client):
    r = client.get("/api/v1/health")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert r.headers["Cache-Control"] == "no-store"


def test_readiness_ohne_datenbank_liefert_503(client):
    # conftest setzt eine absichtlich unerreichbare DATABASE_URL
    r = client.get("/api/v1/health/ready")
    assert r.status_code == 503
    assert r.json()["database"] == "unavailable"


def test_unbekannte_route_404(client):
    assert client.get("/api/v1/gibt-es-nicht").status_code == 404


def test_websocket_ping_pong(client):
    with client.websocket_connect("/api/v1/ws") as ws:
        assert ws.receive_json() == {"type": "welcome", "protocol": 1}
        ws.send_text("ping")
        assert ws.receive_json() == {"type": "pong"}
        ws.send_text("irgendwas")
        assert ws.receive_json()["type"] == "error"


def test_api_doku_in_produktion_deaktiviert(monkeypatch):
    from fastapi.testclient import TestClient

    from app.core.config import get_settings
    from app.main import create_app

    monkeypatch.setenv("SAANMI_ENV", "production")
    monkeypatch.setenv("SECRET_KEY", "y" * 48)
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://u:sicher@127.0.0.1:1/x")
    get_settings.cache_clear()
    with TestClient(create_app()) as c:
        assert c.get("/api/v1/docs").status_code == 404
        assert c.get("/api/v1/openapi.json").status_code == 404
