"""Rollen, Rechte, Benutzerverwaltung, Profil, Profilbilder, Protokoll, CLI."""

import io

import pytest
from PIL import Image

from tests.conftest import STRONG_PASSWORD

pytestmark = pytest.mark.integration


def _new_user(**over):
    data = {
        "username": "mia",
        "email": "mia@example.de",
        "first_name": "Mia",
        "last_name": "Muster",
        "role": "child",
        "password": STRONG_PASSWORD,
    }
    data.update(over)
    return data


def test_admin_legt_benutzer_an_erwachsener_nicht(client, make_user, login):
    make_user("admin", "admin")
    make_user("adult", "papa")
    admin, _ = login("admin")
    adult, _ = login("papa")
    assert client.post("/api/v1/admin/users", headers=adult, json=_new_user()).status_code == 403
    r = client.post("/api/v1/admin/users", headers=admin, json=_new_user())
    assert r.status_code == 201
    assert r.json()["role"] == "child" and "password" not in r.json()
    dup = client.post("/api/v1/admin/users", headers=admin, json=_new_user(email="x@example.de"))
    assert dup.status_code == 409
    weak = client.post(
        "/api/v1/admin/users", headers=admin, json=_new_user(username="b", password="kurz")
    )
    assert weak.status_code == 422
    same = client.post(
        "/api/v1/admin/users",
        headers=admin,
        json=_new_user(username="lena.lang", email="l@example.de", password="lena.lang"),
    )
    assert same.status_code in (400, 422)


def test_familienliste_ohne_email_und_gast_ohne_zugriff(client, make_user, login):
    make_user("child", "mia")
    make_user("guest", "oma")
    child, _ = login("mia")
    guest, _ = login("oma")
    r = client.get("/api/v1/users", headers=child)
    assert r.status_code == 200
    assert {u["username"] for u in r.json()} == {"mia", "oma"}
    assert all("email" not in u for u in r.json())
    assert client.get("/api/v1/users", headers=guest).status_code == 403
    assert client.get("/api/v1/admin/users", headers=child).status_code == 403


def test_letzter_admin_ist_geschuetzt(client, make_user, login):
    admin_user = make_user("admin", "admin")
    admin, _ = login("admin")
    uid = admin_user.id
    assert (
        client.patch(
            f"/api/v1/admin/users/{uid}", headers=admin, json={"role": "adult"}
        ).status_code
        == 409
    )
    assert (
        client.patch(
            f"/api/v1/admin/users/{uid}", headers=admin, json={"is_active": False}
        ).status_code
        == 409
    )
    assert client.delete(f"/api/v1/admin/users/{uid}", headers=admin).status_code == 409
    # Zweiter Admin: der erste darf trotzdem sich selbst nicht herabstufen/löschen
    second = make_user("admin", "admin2")
    assert client.delete(f"/api/v1/admin/users/{uid}", headers=admin).status_code == 409
    admin2, _ = login("admin2")
    assert (
        client.patch(
            f"/api/v1/admin/users/{uid}", headers=admin2, json={"role": "adult"}
        ).status_code
        == 200
    )
    assert client.delete(f"/api/v1/admin/users/{second.id}", headers=admin2).status_code == 409


def test_deaktivieren_beendet_sitzungen(client, make_user, login):
    make_user("admin", "admin")
    papa = make_user("adult", "papa")
    admin, _ = login("admin")
    papa_h, _ = login("papa")
    assert client.get("/api/v1/me", headers=papa_h).status_code == 200
    r = client.patch(f"/api/v1/admin/users/{papa.id}", headers=admin, json={"is_active": False})
    assert r.status_code == 200 and r.json()["is_active"] is False
    assert client.get("/api/v1/me", headers=papa_h).status_code == 401


def test_individuelle_rechte_ueberschreiben_rolle(client, make_user, login):
    make_user("admin", "admin")
    mia = make_user("child", "mia")
    admin, _ = login("admin")
    child, _ = login("mia")
    me = client.get("/api/v1/me", headers=child).json()
    assert me["permissions"]["budget"] == []
    assert "create" in me["permissions"]["calendar"]
    r = client.put(
        f"/api/v1/admin/users/{mia.id}/permissions",
        headers=admin,
        json={
            "overrides": [
                {"area": "budget", "action": "read", "allowed": True},
                {"area": "calendar", "action": "create", "allowed": False},
                {
                    "area": "calendar",
                    "action": "read",
                    "allowed": True,
                },  # = Standard, wird nicht gespeichert
            ]
        },
    )
    assert r.status_code == 200
    view = r.json()
    assert len(view["overrides"]) == 2
    assert view["effective"]["budget"] == ["read"]
    assert "create" not in view["effective"]["calendar"]
    me = client.get("/api/v1/me", headers=child).json()  # wirkt sofort, ohne neue Anmeldung
    assert me["permissions"]["budget"] == ["read"]
    bad = client.put(
        f"/api/v1/admin/users/{mia.id}/permissions",
        headers=admin,
        json={"overrides": [{"area": "gibtsnicht", "action": "read", "allowed": True}]},
    )
    assert bad.status_code == 422


def test_verwalter_ohne_adminrolle_kann_keine_admins_verwalten(client, make_user, login):
    admin_user = make_user("admin", "admin")
    papa = make_user("adult", "papa")
    admin, _ = login("admin")
    client.put(
        f"/api/v1/admin/users/{papa.id}/permissions",
        headers=admin,
        json={"overrides": [{"area": "users", "action": "manage", "allowed": True}]},
    )
    papa_h, _ = login("papa")
    assert client.get("/api/v1/admin/users", headers=papa_h).status_code == 200
    assert client.post("/api/v1/admin/users", headers=papa_h, json=_new_user()).status_code == 201
    assert (
        client.post(
            "/api/v1/admin/users",
            headers=papa_h,
            json=_new_user(username="xx2", email="x2@example.de", role="admin"),
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/v1/admin/users/{admin_user.id}", headers=papa_h, json={"first_name": "Hack"}
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/v1/admin/users/{admin_user.id}/password",
            headers=papa_h,
            json={"new_password": "Gekapert-12345"},
        ).status_code
        == 403
    )


def test_familien_sind_getrennt(client, make_user, login, db):
    from app.modules.users import service

    other = service.create_family(db, "Andere Familie")
    db.commit()
    fremd = make_user("adult", "fremd", family_id=other.id)
    make_user("admin", "admin")
    admin, _ = login("admin")
    assert client.get(f"/api/v1/admin/users/{fremd.id}", headers=admin).status_code == 404
    assert client.get(f"/api/v1/users/{fremd.id}", headers=admin).status_code == 404
    assert "fremd" not in {u["username"] for u in client.get("/api/v1/users", headers=admin).json()}


def test_profil_und_einstellungen_bearbeiten(client, make_user, login):
    make_user("adult", "papa")
    h, _ = login("papa")
    r = client.patch(
        "/api/v1/me",
        headers=h,
        json={
            "first_name": "Andreas",
            "settings": {"theme": "dark"},
            "notification_settings": {"locator_departures": False},
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["first_name"] == "Andreas" and body["settings"]["theme"] == "dark"
    assert body["notification_settings"]["locator_departures"] is False
    assert body["notification_settings"]["messages"] is True
    assert client.patch("/api/v1/me", headers=h, json={"role": "admin"}).status_code == 422
    assert (
        client.patch("/api/v1/me", headers=h, json={"settings": {"theme": "pink"}}).status_code
        == 422
    )


def _jpeg_with_gps() -> bytes:
    img = Image.new("RGB", (800, 600), (200, 50, 50))
    exif = Image.Exif()
    exif[0x010F] = "Testkamera"  # Hersteller
    gps = exif.get_ifd(0x8825)
    gps[2] = (52.0, 31.0, 0.0)  # Breitengrad
    gps[4] = (13.0, 24.0, 0.0)  # Längengrad
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    return buf.getvalue()


def test_profilbild_wird_geprueft_und_ohne_metadaten_gespeichert(client, make_user, login):
    make_user("adult", "papa")
    make_user("child", "mia")
    make_user("guest", "oma")
    h, me = login("papa")
    raw = _jpeg_with_gps()
    assert Image.open(io.BytesIO(raw)).getexif().get_ifd(0x8825)  # Testbild hat GPS
    r = client.put("/api/v1/me/avatar", headers=h, files={"file": ("foto.jpg", raw, "image/jpeg")})
    assert r.status_code == 200 and r.json()["has_avatar"] is True
    uid = me["user"]["id"]
    child, _ = login("mia")
    img = client.get(f"/api/v1/users/{uid}/avatar", headers=child)
    assert img.status_code == 200 and img.headers["content-type"] == "image/webp"
    stored = Image.open(io.BytesIO(img.content))
    assert stored.format == "WEBP" and stored.size == (512, 512)
    assert not stored.getexif()  # keine Metadaten mehr
    guest, _ = login("oma")
    assert client.get(f"/api/v1/users/{uid}/avatar", headers=guest).status_code == 403
    fake = client.put(
        "/api/v1/me/avatar",
        headers=h,
        files={"file": ("boese.jpg", b"<script>alert(1)</script>", "image/jpeg")},
    )
    assert fake.status_code == 415
    gif = io.BytesIO()
    Image.new("RGB", (10, 10)).save(gif, format="GIF")
    assert (
        client.put(
            "/api/v1/me/avatar", headers=h, files={"file": ("a.gif", gif.getvalue(), "image/gif")}
        ).status_code
        == 415
    )
    assert client.delete("/api/v1/me/avatar", headers=h).json()["has_avatar"] is False
    assert client.get(f"/api/v1/users/{uid}/avatar", headers=h).status_code == 404


def test_admin_setzt_passwort_und_beendet_sitzungen(client, make_user, login):
    make_user("admin", "admin")
    papa = make_user("adult", "papa")
    admin, _ = login("admin")
    papa_h, _ = login("papa")
    r = client.put(
        f"/api/v1/admin/users/{papa.id}/password",
        headers=admin,
        json={"new_password": "Neu-Gesetzt-789"},
    )
    assert r.status_code == 204
    assert client.get("/api/v1/me", headers=papa_h).status_code == 401
    login("papa", "Neu-Gesetzt-789")


def test_sicherheitsprotokoll_enthaelt_ereignisse_ohne_geheimnisse(client, make_user, login):
    make_user("admin", "admin")
    client.post("/api/v1/auth/login", json={"login": "admin", "password": "falsches-pw-1"})
    admin, _ = login("admin")
    events = client.get("/api/v1/admin/security-events", headers=admin).json()
    types = {e["event_type"] for e in events}
    assert {"login_failed", "login_success"} <= types
    dump = str(events)
    assert "falsches-pw-1" not in dump and STRONG_PASSWORD not in dump


def test_benutzer_loeschen(client, make_user, login):
    make_user("admin", "admin")
    papa = make_user("adult", "papa")
    admin, _ = login("admin")
    assert client.delete(f"/api/v1/admin/users/{papa.id}", headers=admin).status_code == 204
    assert client.get(f"/api/v1/admin/users/{papa.id}", headers=admin).status_code == 404
    r = client.post("/api/v1/auth/login", json={"login": "papa", "password": STRONG_PASSWORD})
    assert r.status_code == 401


def test_cli_legt_admin_an_und_setzt_passwort_zurueck(client, db_ready, monkeypatch, login):
    from app import cli

    monkeypatch.setenv("SAANMI_NEW_PASSWORD", "Start-Passwort-2026")
    rc = cli.main(
        [
            "create-admin",
            "--family-name",
            "Familie Muster",
            "--username",
            "andreas",
            "--email",
            "andreas@example.de",
            "--first-name",
            "Andreas",
            "--last-name",
            "Muster",
        ]
    )
    assert rc == 0
    h, body = login("andreas", "Start-Passwort-2026")
    assert body["user"]["role"] == "admin"
    monkeypatch.setenv("SAANMI_NEW_PASSWORD", "Notfall-Passwort-1")
    assert cli.main(["reset-password", "--username", "andreas"]) == 0
    assert client.get("/api/v1/me", headers=h).status_code == 401
    login("andreas", "Notfall-Passwort-1")
    monkeypatch.setenv("SAANMI_NEW_PASSWORD", "kurz")
    assert cli.main(["reset-password", "--username", "andreas"]) == 2


def test_dashboard_einstellungen_werden_geprueft_und_gespeichert(client, make_user, login):
    make_user("adult", "papa")
    h, body = login("papa")
    assert body["user"]["settings"]["dashboard_widgets"] is None  # Standardauswahl
    r = client.patch(
        "/api/v1/me",
        headers=h,
        json={"settings": {"theme": "dark", "dashboard_widgets": ["tasks", "family"]}},
    )
    assert r.status_code == 200
    assert r.json()["settings"] == {
        "theme": "dark",
        "dashboard_widgets": ["tasks", "family"],
        "show_online": True,
    }
    dup = client.patch(
        "/api/v1/me", headers=h, json={"settings": {"dashboard_widgets": ["tasks", "tasks"]}}
    )
    assert dup.status_code == 422
    unknown = client.patch(
        "/api/v1/me", headers=h, json={"settings": {"dashboard_widgets": ["kasino"]}}
    )
    assert unknown.status_code == 422
    # 0.16.0: Urlaub und Wunschlisten sind gültige Kacheln
    neu = client.patch(
        "/api/v1/me", headers=h, json={"settings": {"dashboard_widgets": ["wishlists", "trips"]}}
    )
    assert neu.status_code == 200
    client.patch(
        "/api/v1/me", headers=h, json={"settings": {"dashboard_widgets": ["tasks", "family"]}}
    )
    assert client.get("/api/v1/me", headers=h).json()["settings"]["dashboard_widgets"] == [
        "tasks",
        "family",
    ]
