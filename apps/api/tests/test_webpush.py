"""Web-Push (kostenlos, auch für iPhones als Home-Bildschirm-Web-App) und ehrlicher Status."""

import json
from datetime import UTC, datetime

import pytest
from sqlalchemy import select

pytestmark = pytest.mark.integration

ENDPOINT = "https://web.push.apple.com/QGuQyavXutnMH-tbQqv8l2eJ5bbJxOKeC1xSLZp5vgtv"
KEYS = {
    "p256dh": "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1X"
    "bjhazAkj7I99e8QcYP7DkM",
    "auth": "tBHItJI5svbpez7KI4CCXg",
}


def _web_device(client, headers, endpoint=ENDPOINT):
    return client.post(
        "/api/v1/devices",
        headers=headers,
        json={
            "platform": "web",
            "push_token": endpoint,
            "web_push_keys": KEYS,
            "device_name": "iPhone (Web-App)",
        },
    )


@pytest.fixture
def vapid(monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setenv("VAPID_PUBLIC_KEY", "BPublicKeyForTests")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "private-key-for-tests")
    monkeypatch.setenv("VAPID_SUBJECT", "mailto:test@example.de")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_web_geraet_anmelden_und_pruefen(client, make_user, login):
    make_user("adult", "papa")
    h, _ = login("papa")
    r = _web_device(client, h)
    assert r.status_code == 201, r.text
    assert r.json()["platform"] == "web"
    # Ohne Schlüssel, mit http oder mit Expo-Token: abgelehnt
    bad = [
        {"platform": "web", "push_token": ENDPOINT},
        {"platform": "web", "push_token": "http://example.de/x", "web_push_keys": KEYS},
        {"platform": "web", "push_token": "ExponentPushToken[abc]", "web_push_keys": KEYS},
        {
            "platform": "android",
            "push_token": "ExponentPushToken[abcdefghij]",
            "web_push_keys": KEYS,
        },
        {
            "platform": "web",
            "push_token": ENDPOINT,
            "web_push_keys": {"p256dh": "kurz", "auth": "x"},
        },
    ]
    for body in bad:
        assert client.post("/api/v1/devices", headers=h, json=body).status_code == 422, body


def test_oeffentlicher_schluessel_nur_wenn_eingerichtet(client, make_user, login, monkeypatch):
    from app.core.config import get_settings

    make_user("adult", "papa")
    h, _ = login("papa")
    assert client.get("/api/v1/devices/web-push-key", headers=h).json() == {"public_key": None}
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "BPub")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "priv")
    monkeypatch.setenv("VAPID_SUBJECT", "mailto:a@b.de")
    get_settings.cache_clear()
    assert client.get("/api/v1/devices/web-push-key", headers=h).json() == {"public_key": "BPub"}
    assert client.get("/api/v1/devices/web-push-key").status_code == 401
    get_settings.cache_clear()


def _notify(db, user):
    from app.modules.notifications.service import notify

    notify(
        db,
        family_id=user.family_id,
        recipients=[user.id],
        type="message",
        title="Neue Nachricht von Mama",
        body="Bring bitte Milch mit",
        data={"kind": "message", "conversation_id": "c1"},
        dedupe_key=f"t:{datetime.now(UTC).timestamp()}",
    )
    db.commit()


def _deliveries(db):
    from app.modules.notifications.models import NotificationDelivery

    db.expire_all()
    return db.scalars(select(NotificationDelivery)).all()


def test_versand_ehrlicher_status(client, make_user, login, db, vapid, monkeypatch):
    import httpx

    from app import worker
    from app.modules.notifications.models import Device

    papa = make_user("adult", "papa")
    h, _ = login("papa")
    _web_device(client, h)
    sent = []

    def fake(endpoint, keys, payload, ttl):
        sent.append((endpoint, keys, json.loads(payload), ttl))
        return 201

    monkeypatch.setattr(worker, "web_push", fake)
    _notify(db, papa)
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))) as http:
        assert worker.send_queued(db, http, datetime.now(UTC)) == 1
    (d,) = _deliveries(db)
    # 201 = vom Push-Dienst (Apple/Google/Mozilla) angenommen, NICHT „auf dem Gerät angezeigt“
    assert d.status == "delivered_to_provider"
    endpoint, keys, payload, ttl = sent[0]
    assert endpoint == ENDPOINT and keys == KEYS and ttl == 24 * 3600
    assert payload["title"] == "Neue Nachricht von Mama"
    assert payload["data"]["kind"] == "message" and "notification_id" in payload["data"]
    # Quittungsabfrage (nur Expo) fasst Web-Zustellungen nicht an
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))) as http:
        assert worker.check_receipts(db, http, datetime(2099, 1, 1, tzinfo=UTC)) == 0

    # Abo im Browser widerrufen (410): Zustellung fehlgeschlagen, Gerät deaktiviert
    monkeypatch.setattr(worker, "web_push", lambda *a, **k: 410)
    _notify(db, papa)
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))) as http:
        worker.send_queued(db, http, datetime.now(UTC))
    last = [x for x in _deliveries(db) if x.status != "delivered_to_provider"][0]
    assert last.status == "failed" and "nicht mehr gültig" in last.error
    assert db.scalar(select(Device)).disabled_at is not None


def test_versand_fehler_wird_wiederholt_oder_ehrlich_abgelehnt(
    client, make_user, login, db, monkeypatch
):
    import httpx

    from app import worker
    from app.core.config import get_settings

    papa = make_user("adult", "papa")
    h, _ = login("papa")
    _web_device(client, h)

    def offline(*a, **k):
        raise ConnectionError("offline")

    # Web-Push nicht eingerichtet: sofort ehrlich „fehlgeschlagen“ statt „gesendet“
    get_settings.cache_clear()
    _notify(db, papa)
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))) as http:
        worker.send_queued(db, http, datetime.now(UTC))
    (d,) = _deliveries(db)
    assert d.status == "failed" and "nicht eingerichtet" in d.error

    monkeypatch.setenv("VAPID_PUBLIC_KEY", "BPub")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "priv")
    monkeypatch.setenv("VAPID_SUBJECT", "mailto:a@b.de")
    get_settings.cache_clear()
    monkeypatch.setattr(worker, "web_push", offline)
    _notify(db, papa)
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))) as http:
        worker.send_queued(db, http, datetime.now(UTC))
    pending = [x for x in _deliveries(db) if x.status == "queued"]
    assert len(pending) == 1 and pending[0].attempts == 1 and "nicht erreichbar" in pending[0].error
    get_settings.cache_clear()


def test_echter_web_push_wird_verschluesselt(monkeypatch):
    """Echte Verschlüsselung und VAPID-Signatur (pywebpush), nur der HTTP-Versand ist ersetzt."""
    import base64

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    from app import worker
    from app.core.config import get_settings

    def b64(b):
        return base64.urlsafe_b64encode(b).rstrip(b"=").decode()

    server = ec.generate_private_key(ec.SECP256R1())
    browser = ec.generate_private_key(ec.SECP256R1())
    monkeypatch.setenv(
        "VAPID_PRIVATE_KEY", b64(server.private_numbers().private_value.to_bytes(32, "big"))
    )
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "x")
    monkeypatch.setenv("VAPID_SUBJECT", "mailto:a@b.de")
    get_settings.cache_clear()
    captured = {}

    class Resp:
        status_code = 201
        text = ""
        headers: dict = {}

    def fake_post(url, data=None, headers=None, timeout=None, **kw):
        captured.update(url=url, data=data, headers=headers)
        return Resp()

    import requests

    monkeypatch.setattr(requests, "post", fake_post)
    keys = {
        "p256dh": b64(
            browser.public_key().public_bytes(
                serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
            )
        ),
        "auth": b64(b"0123456789abcdef"),
    }
    status = worker.web_push(ENDPOINT, keys, json.dumps({"title": "Geheim"}), ttl=60)
    assert status == 201
    assert captured["url"] == ENDPOINT
    assert captured["headers"]["content-encoding"] == "aes128gcm"
    assert captured["headers"]["authorization"].startswith("vapid t=")
    assert b"Geheim" not in captured["data"]  # Inhalt ist verschlüsselt
    get_settings.cache_clear()
