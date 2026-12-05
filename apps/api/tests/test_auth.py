"""Anmeldung, Sitzungen, Token-Rotation, Sperren, Rate Limiting, WebSocket-Anmeldung."""

from datetime import UTC, datetime, timedelta

import jwt
import pytest
from sqlalchemy import select
from starlette.websockets import WebSocketDisconnect

from tests.conftest import STRONG_PASSWORD

pytestmark = pytest.mark.integration


def _events(db, event_type):
    from app.modules.users.models import SecurityEvent

    db.expire_all()
    return list(db.scalars(select(SecurityEvent).where(SecurityEvent.event_type == event_type)))


def test_login_native_liefert_tokens_und_rechte(client, make_user, db):
    make_user("adult", "andreas")
    r = client.post("/api/v1/auth/login", json={"login": "andreas", "password": STRONG_PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer" and body["expires_in"] == 15 * 60
    assert body["refresh_token"]  # native: im Antworttext
    assert body["user"]["username"] == "andreas"
    assert "password_hash" not in body["user"]
    assert "manage" not in body["user"]["permissions"]["users"]
    assert len(_events(db, "login_success")) == 1


def test_login_mit_email_und_beliebiger_schreibweise(client, make_user, login):
    make_user("adult", "Sabrina")
    login("SABRINA@EXAMPLE.DE")
    login("sabrina")


def test_falsches_passwort_und_unbekannter_benutzer_gleiche_meldung(client, make_user):
    make_user("adult", "mia")
    a = client.post("/api/v1/auth/login", json={"login": "mia", "password": "falsch-falsch"})
    b = client.post("/api/v1/auth/login", json={"login": "niemand", "password": "falsch-falsch"})
    assert a.status_code == b.status_code == 401
    assert a.json()["detail"] == b.json()["detail"]


def test_kontosperre_nach_fehlversuchen_und_entsperren(client, make_user, login, db):
    make_user("admin", "admin")
    make_user("child", "mia")
    for _ in range(5):
        client.post("/api/v1/auth/login", json={"login": "mia", "password": "falsch-falsch"})
    # Jetzt gesperrt – auch mit richtigem Passwort
    r = client.post("/api/v1/auth/login", json={"login": "mia", "password": STRONG_PASSWORD})
    assert r.status_code == 423
    assert len(_events(db, "account_locked")) == 1
    headers, _ = login("admin")
    users = client.get("/api/v1/admin/users", headers=headers).json()
    mia = next(u for u in users if u["username"] == "mia")
    assert mia["locked_until"] is not None
    assert (
        client.post(f"/api/v1/admin/users/{mia['id']}/unlock", headers=headers).status_code == 200
    )
    login("mia")


def test_deaktivierter_benutzer_kann_sich_nicht_anmelden(client, make_user, db):
    u = make_user("adult", "inaktiv")
    u.is_active = False
    db.commit()
    r = client.post("/api/v1/auth/login", json={"login": "inaktiv", "password": STRONG_PASSWORD})
    assert r.status_code == 401


def test_geschuetzte_route_ohne_oder_mit_ungueltigem_token(client, make_user, login, db_ready):
    assert client.get("/api/v1/me").status_code == 401
    assert client.get("/api/v1/me", headers={"Authorization": "Bearer quatsch"}).status_code == 401
    make_user("adult", "andreas")
    _, body = login("andreas")
    # Abgelaufenes Token mit gültiger Signatur
    from app.core.config import get_settings

    claims = jwt.decode(body["access_token"], options={"verify_signature": False})
    claims["exp"] = datetime.now(UTC) - timedelta(seconds=1)
    expired = jwt.encode(claims, get_settings().secret_key, algorithm="HS256")
    assert (
        client.get("/api/v1/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401
    )
    # Manipuliertes Token (falscher Schlüssel)
    forged = jwt.encode(
        {**claims, "exp": datetime.now(UTC) + timedelta(hours=1)}, "x" * 40, "HS256"
    )
    assert (
        client.get("/api/v1/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 401
    )


def test_refresh_rotation_und_erkennung_wiederverwendeter_tokens(client, make_user, login, db):
    make_user("adult", "andreas")
    headers, body = login("andreas")
    old = body["refresh_token"]
    r = client.post("/api/v1/auth/refresh", json={"refresh_token": old})
    assert r.status_code == 200
    new = r.json()["refresh_token"]
    assert new != old
    new_headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/api/v1/me", headers=new_headers).status_code == 200
    # Altes Token erneut benutzt -> Diebstahlverdacht -> alle Sitzungen beendet
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": old}).status_code == 401
    assert len(_events(db, "token_reuse_detected")) == 1
    assert client.get("/api/v1/me", headers=new_headers).status_code == 401
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": new}).status_code == 401


def test_web_login_nutzt_httponly_cookie(client, make_user):
    make_user("adult", "andreas")
    r = client.post(
        "/api/v1/auth/login",
        json={"login": "andreas", "password": STRONG_PASSWORD, "client": "web"},
    )
    assert r.status_code == 200
    assert r.json()["refresh_token"] is None
    cookie = r.headers["set-cookie"]
    assert "saanmi_refresh=" in cookie and "HttpOnly" in cookie
    assert "SameSite=strict" in cookie and "Path=/api/v1/auth" in cookie
    # Ohne Client-Header (CSRF-Schutz) keine Erneuerung
    assert client.post("/api/v1/auth/refresh").status_code == 401
    r2 = client.post("/api/v1/auth/refresh", headers={"X-SaAnMi-Client": "web"})
    assert r2.status_code == 200 and r2.json()["refresh_token"] is None


def test_logout_beendet_sitzung(client, make_user, login):
    make_user("adult", "andreas")
    headers, body = login("andreas")
    assert client.post("/api/v1/auth/logout", headers=headers).status_code == 204
    assert client.get("/api/v1/me", headers=headers).status_code == 401
    assert (
        client.post(
            "/api/v1/auth/refresh", json={"refresh_token": body["refresh_token"]}
        ).status_code
        == 401
    )


def test_rate_limit_beim_login(client, db_ready):
    codes = [
        client.post("/api/v1/auth/login", json={"login": "x", "password": "y"}).status_code
        for _ in range(11)
    ]
    assert codes[:10] == [401] * 10
    assert codes[10] == 429


def test_passwort_aendern_meldet_andere_geraete_ab(client, make_user, login):
    make_user("adult", "andreas")
    h1, _ = login("andreas")
    h2, _ = login("andreas")
    bad = client.put(
        "/api/v1/me/password",
        headers=h1,
        json={"current_password": "falsch", "new_password": "Neues-Passwort-456"},
    )
    assert bad.status_code == 400
    weak = client.put(
        "/api/v1/me/password",
        headers=h1,
        json={"current_password": STRONG_PASSWORD, "new_password": "kurz"},
    )
    assert weak.status_code == 422
    ok = client.put(
        "/api/v1/me/password",
        headers=h1,
        json={"current_password": STRONG_PASSWORD, "new_password": "Neues-Passwort-456"},
    )
    assert ok.status_code == 204
    assert client.get("/api/v1/me", headers=h1).status_code == 200  # dieses Gerät bleibt
    assert client.get("/api/v1/me", headers=h2).status_code == 401  # anderes Gerät abgemeldet
    login("andreas", "Neues-Passwort-456")


def test_sitzungen_anzeigen_und_beenden(client, make_user, login):
    make_user("adult", "andreas")
    h1, _ = login("andreas")
    h2, _ = login("andreas")
    sessions = client.get("/api/v1/me/sessions", headers=h1).json()
    assert len(sessions) == 2 and sum(s["current"] for s in sessions) == 1
    other = next(s for s in sessions if not s["current"])
    assert client.delete(f"/api/v1/me/sessions/{other['id']}", headers=h1).status_code == 204
    assert client.get("/api/v1/me", headers=h2).status_code == 401


def test_websocket_verlangt_anmeldung(client, make_user, login):
    with client.websocket_connect("/api/v1/ws") as ws:
        ws.send_text('{"type":"auth","token":"falsch"}')
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
        assert exc.value.code == 4401
    make_user("adult", "andreas")
    _, body = login("andreas")
    with client.websocket_connect("/api/v1/ws") as ws:
        ws.send_json({"type": "auth", "token": body["access_token"]})
        welcome = ws.receive_json()
        assert welcome["type"] == "welcome" and welcome["protocol"] == 3
        ws.send_text("ping")
        assert ws.receive_json() == {"type": "pong"}


def test_zwei_browser_tabs_erneuern_gleichzeitig_ohne_abmeldung(client, make_user, db):
    """Zwei Tabs teilen ein Cookie; der zweite kommt mit dem gerade ersetzten Token an."""
    from app.modules.users.models import AuthSession

    make_user("adult", "andreas")
    web = {"X-SaAnMi-Client": "web"}
    r = client.post(
        "/api/v1/auth/login",
        json={"login": "andreas", "password": STRONG_PASSWORD, "client": "web"},
    )
    old = r.cookies.get("saanmi_refresh")
    assert old
    # Tab 1 erneuert (Cookie wird rotiert)
    client.cookies.set("saanmi_refresh", old, path="/api/v1/auth")
    r1 = client.post("/api/v1/auth/refresh", headers=web)
    assert r1.status_code == 200
    new = r1.cookies.get("saanmi_refresh")
    assert new and new != old
    # Tab 2 kommt Sekundenbruchteile später noch mit dem alten Cookie
    client.cookies.clear()
    client.cookies.set("saanmi_refresh", old, path="/api/v1/auth")
    r2 = client.post("/api/v1/auth/refresh", headers=web)
    assert r2.status_code == 200
    assert "set-cookie" not in r2.headers  # das neue Cookie aus Tab 1 bleibt gültig
    h2 = {"Authorization": f"Bearer {r2.json()['access_token']}"}
    assert client.get("/api/v1/me", headers=h2).status_code == 200
    assert _events(db, "token_reuse_detected") == []
    # Das neue Cookie funktioniert weiter
    client.cookies.clear()
    client.cookies.set("saanmi_refresh", new, path="/api/v1/auth")
    r3 = client.post("/api/v1/auth/refresh", headers=web)
    assert r3.status_code == 200
    newest = r3.cookies.get("saanmi_refresh")

    # Nach dem kurzen Fenster gilt ein ersetztes Token wieder als gestohlen
    session = db.scalar(select(AuthSession))
    session.last_used_at = datetime.now(UTC) - timedelta(minutes=5)
    db.commit()
    client.cookies.clear()
    client.cookies.set("saanmi_refresh", new, path="/api/v1/auth")
    assert client.post("/api/v1/auth/refresh", headers=web).status_code == 401
    assert len(_events(db, "token_reuse_detected")) == 1
    client.cookies.clear()
    client.cookies.set("saanmi_refresh", newest, path="/api/v1/auth")
    assert client.post("/api/v1/auth/refresh", headers=web).status_code == 401
