"""0.13.0 Live-Chat: Online-Status, „schreibt …“, Nachrichten verschwinden nach 72 Stunden."""

import contextlib
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select

pytestmark = pytest.mark.integration


@pytest.fixture
def sockets():
    """Offene WebSockets am Testende sicher schließen (auch wenn eine Prüfung scheitert)."""
    opened = []
    yield opened
    for ws in opened:
        with contextlib.suppress(Exception):
            ws.close()
        with contextlib.suppress(Exception):
            ws.__exit__(None, None, None)


def _ws(client, body, sockets):
    ws = client.websocket_connect("/api/v1/ws")
    ws.__enter__()
    sockets.append(ws)
    ws.send_json({"type": "auth", "token": body["access_token"]})
    assert ws.receive_json()["type"] == "welcome"
    return ws


def _no_more_events(ws):
    """Bis zum Pong darf nichts anderes ankommen."""
    ws.send_text("ping")
    assert ws.receive_json() == {"type": "pong"}


def _presence(client, h):
    return {p["user_id"]: p for p in client.get("/api/v1/presence", headers=h).json()}


def test_online_status_live_und_zuletzt_online(client, make_user, login, sockets):
    papa = make_user("adult", "papa")
    make_user("adult", "mama")
    make_user("guest", "oma")
    papa_h, papa_b = login("papa")
    mama_h, mama_b = login("mama")
    _, oma_b = login("oma")

    mama = _ws(client, mama_b, sockets)
    oma = _ws(client, oma_b, sockets)  # Gast hat kein users:read -> keine Online-Meldungen
    assert mama.receive_json()["online"] is True  # … aber Oma selbst ist sichtbar online
    assert _presence(client, mama_h)[str(papa.id)]["online"] is False

    p1 = _ws(client, papa_b, sockets)
    ev = mama.receive_json()
    assert ev == {"type": "presence", "user_id": str(papa.id), "online": True, "last_seen_at": None}
    assert _presence(client, mama_h)[str(papa.id)]["online"] is True
    _no_more_events(p1)  # eigene Meldung bekommt man nicht

    # Zweites Gerät: bleibt online, keine doppelte Meldung
    p2 = _ws(client, papa_b, sockets)
    p2.send_json({"type": "presence", "active": False})  # zweites Gerät im Hintergrund
    _no_more_events(mama)

    # App am ersten Gerät in den Hintergrund -> offline
    p1.send_json({"type": "presence", "active": False})
    ev = mama.receive_json()
    assert ev["type"] == "presence" and ev["online"] is False and ev["last_seen_at"]
    p1.send_json({"type": "presence", "active": True})
    assert mama.receive_json()["online"] is True

    p1.__exit__(None, None, None)
    p2.__exit__(None, None, None)
    ev = mama.receive_json()
    assert ev["online"] is False
    _no_more_events(oma)

    for _ in range(50):  # „zuletzt online“ wird im Hintergrund gespeichert
        seen = _presence(client, mama_h)[str(papa.id)]["last_seen_at"]
        if seen:
            break
        time.sleep(0.05)
    assert seen and datetime.fromisoformat(seen) > datetime.now(UTC) - timedelta(minutes=1)
    assert client.get("/api/v1/presence", headers=papa_h).status_code == 200
    assert client.get("/api/v1/presence").status_code == 401
    mama.__exit__(None, None, None)
    oma.__exit__(None, None, None)


def test_online_status_ausblenden(client, make_user, login, sockets):
    papa = make_user("adult", "papa")
    make_user("adult", "mama")
    papa_h, papa_b = login("papa")
    mama_h, mama_b = login("mama")
    mama = _ws(client, mama_b, sockets)
    p = _ws(client, papa_b, sockets)
    assert mama.receive_json()["online"] is True

    r = client.patch("/api/v1/me", headers=papa_h, json={"settings": {"show_online": False}})
    assert r.status_code == 200 and r.json()["settings"]["show_online"] is False
    assert mama.receive_json() == {
        "type": "presence",
        "user_id": str(papa.id),
        "online": False,
        "last_seen_at": None,
    }
    assert _presence(client, mama_h)[str(papa.id)] == {
        "user_id": str(papa.id),
        "online": False,
        "last_seen_at": None,
    }
    p.__exit__(None, None, None)
    _no_more_events(mama)  # Abmelden wird nicht verraten
    assert _presence(client, mama_h)[str(papa.id)]["last_seen_at"] is None
    mama.__exit__(None, None, None)


def test_schreibt_nur_an_mitglieder_und_gedrosselt(client, make_user, login, sockets):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    make_user("adult", "opa")
    papa_h, papa_b = login("papa")
    _, mama_b = login("mama")
    _, opa_b = login("opa")
    conv = client.post(
        "/api/v1/conversations", headers=papa_h, json={"member_ids": [str(mama.id)]}
    ).json()

    m = _ws(client, mama_b, sockets)
    o = _ws(client, opa_b, sockets)
    p = _ws(client, papa_b, sockets)
    # Online-Meldungen abräumen: Mama sieht Opa und Papa kommen, Opa sieht Papa
    assert [m.receive_json()["type"] for _ in range(2)] == ["presence", "presence"]
    assert o.receive_json()["type"] == "presence"

    p.send_json({"type": "typing", "conversation_id": conv["id"]})
    assert m.receive_json() == {
        "type": "typing",
        "conversation_id": conv["id"],
        "user_id": str(papa.id),
    }
    p.send_json({"type": "typing", "conversation_id": conv["id"]})  # sofort wieder: gedrosselt
    _no_more_events(m)
    _no_more_events(o)  # Opa ist kein Mitglied

    # Opa kann nicht in fremde Unterhaltungen „tippen“
    o.send_json({"type": "typing", "conversation_id": conv["id"]})
    o.send_json({"type": "typing", "conversation_id": "kaputt"})
    _no_more_events(m)
    _no_more_events(o)
    o.send_json({"type": "quatsch"})
    assert o.receive_json()["type"] == "error"
    for ws in (m, o, p):
        ws.__exit__(None, None, None)


def test_nachrichten_verschwinden_nach_72_stunden(client, make_user, login, db):
    from app.core.config import get_settings
    from app.modules.messages.models import Message, MessageAttachment
    from app.modules.notifications.models import Notification
    from app.worker import expire_messages

    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    h, _ = login("papa")
    mama_h, _ = login("mama")
    conv = client.post(
        "/api/v1/conversations", headers=h, json={"member_ids": [str(mama.id)]}
    ).json()
    url = f"/api/v1/conversations/{conv['id']}/messages"
    alt = client.post(url, headers=h, data={"body": "alt"}).json()
    neu = client.post(url, headers=h, data={"body": "neu 👋"}).json()
    created = datetime.fromisoformat(neu["created_at"])
    assert datetime.fromisoformat(neu["expires_at"]) - created == timedelta(hours=72)

    # „alt“ auf 73 Stunden zurückdatieren, mit einem (alten) Bildanhang samt Datei
    db.expire_all()
    old = db.get(Message, alt["id"])
    old.created_at = datetime.now(UTC) - timedelta(hours=73)
    rel = f"messages/{conv['id']}/alt.webp"
    path = Path(get_settings().upload_dir) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"bild")
    old.attachments.append(
        MessageAttachment(
            kind="image",
            file_path=rel,
            original_name="alt.webp",
            mime_type="image/webp",
            size_bytes=4,
        )
    )
    for n in db.scalars(select(Notification).where(Notification.type == "message")):
        if n.body == "alt":
            n.created_at = old.created_at
    db.commit()
    att_id = str(old.attachments[0].id)

    # Schon vor dem Löschen nicht mehr sichtbar
    bodies = [m["body"] for m in client.get(url, headers=mama_h).json()]
    assert bodies == ["neu 👋"]
    conv_out = client.get(f"/api/v1/conversations/{conv['id']}", headers=mama_h).json()
    assert conv_out["unread"] == 1 and conv_out["last_message_preview"] == "neu 👋"
    assert client.get(f"/api/v1/attachments/{att_id}", headers=mama_h).status_code == 404

    # Worker löscht endgültig: Nachricht, Anhang samt Datei, Benachrichtigung mit Vorschau
    assert expire_messages(db, datetime.now(UTC)) == 2
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(Message)) == 1
    assert db.scalar(select(func.count()).select_from(MessageAttachment)) == 0
    assert not path.exists()
    bodies = {
        n.body for n in db.scalars(select(Notification).where(Notification.type == "message"))
    }
    assert bodies == {"neu 👋"}
    assert expire_messages(db, datetime.now(UTC)) == 0
