"""Familiennachrichten: Chats, Datenschutz, Anhänge, Lesebestätigung, Benachrichtigung."""

import io

import pytest
from PIL import Image
from sqlalchemy import select

from tests.conftest import next_event

pytestmark = pytest.mark.integration


def _jpeg_with_gps() -> bytes:
    img = Image.new("RGB", (3000, 2000), (10, 120, 200))
    exif = Image.Exif()
    exif.get_ifd(0x8825)[2] = (52.0, 31.0, 0.0)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    return buf.getvalue()


def test_einzelchat_wird_wiederverwendet_gruppenchat_mit_titel(client, make_user, login):
    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    mia = make_user("child", "mia")
    h, _ = login("papa")
    a = client.post("/api/v1/conversations", headers=h, json={"member_ids": [str(mama.id)]}).json()
    b = client.post("/api/v1/conversations", headers=h, json={"member_ids": [str(mama.id)]}).json()
    assert a["id"] == b["id"] and a["is_group"] is False
    g = client.post(
        "/api/v1/conversations",
        headers=h,
        json={"member_ids": [str(mama.id), str(mia.id)], "title": "Familie"},
    ).json()
    assert g["is_group"] is True and len(g["members"]) == 3
    assert (
        client.post("/api/v1/conversations", headers=h, json={"member_ids": []}).status_code == 422
    )


def test_nachrichten_ungelesen_lesebestaetigung_und_push(client, make_user, login, db):
    from app.modules.notifications.models import Notification

    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    h, _ = login("papa")
    mama_h, _ = login("mama")
    conv = client.post(
        "/api/v1/conversations", headers=h, json={"member_ids": [str(mama.id)]}
    ).json()
    url = f"/api/v1/conversations/{conv['id']}/messages"
    m1 = client.post(url, headers=h, data={"body": "Bringst du Milch mit?"})
    assert m1.status_code == 201, m1.text
    assert m1.json()["read_by"] == []
    assert client.post(url, headers=h, data={"body": "   "}).status_code == 422
    assert client.get("/api/v1/conversations/unread-count", headers=mama_h).json() == {"unread": 1}
    convs = client.get("/api/v1/conversations", headers=mama_h).json()
    assert convs[0]["unread"] == 1 and convs[0]["last_message_preview"] == "Bringst du Milch mit?"
    db.expire_all()
    note = db.scalar(select(Notification).where(Notification.user_id == mama.id))
    assert note.type == "message" and note.title == "Papa" and note.body == "Bringst du Milch mit?"
    assert db.scalar(select(Notification).where(Notification.user_id == papa.id)) is None
    # Mama liest -> Lesebestätigung für Papa
    client.post(f"/api/v1/conversations/{conv['id']}/read", headers=mama_h)
    msgs = client.get(url, headers=h).json()
    assert msgs[0]["read_by"] == [str(mama.id)]
    assert client.get("/api/v1/conversations/unread-count", headers=mama_h).json() == {"unread": 0}
    client.post(url, headers=mama_h, data={"body": "Ja!"})
    msgs = client.get(url, headers=h).json()
    assert [m["body"] for m in msgs] == ["Bringst du Milch mit?", "Ja!"]


def test_fremde_unterhaltungen_bleiben_privat_auch_fuer_admins(client, make_user, login):
    make_user("admin", "admin")
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    make_user("guest", "oma")
    h, _ = login("papa")
    conv = client.post(
        "/api/v1/conversations", headers=h, json={"member_ids": [str(mama.id)]}
    ).json()
    r = client.post(
        f"/api/v1/conversations/{conv['id']}/messages", headers=h, data={"body": "Geheim 🤫"}
    )
    assert r.status_code == 201
    admin, _ = login("admin")
    assert client.get("/api/v1/conversations", headers=admin).json() == []
    assert (
        client.get(f"/api/v1/conversations/{conv['id']}/messages", headers=admin).status_code == 404
    )
    oma, _ = login("oma")
    assert (
        client.get("/api/v1/conversations", headers=oma).status_code == 403
    )  # Gast: keine Nachrichten
    assert papa.id  # Sanity


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), (200, 0, 0)).save(buf, format="PNG")
    return buf.getvalue()


def test_nur_text_mit_emojis_keine_anhaenge(client, make_user, login):
    """Seit 0.13.0: keine Bilder/Dateien im Chat – der Server soll wenig Daten halten."""
    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    h, _ = login("papa")
    conv = client.post(
        "/api/v1/conversations", headers=h, json={"member_ids": [str(mama.id)]}
    ).json()
    url = f"/api/v1/conversations/{conv['id']}/messages"
    for files in (
        {"attachments": ("a.png", _png(), "image/png")},
        {"attachments": ("plan.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")},
    ):
        r = client.post(url, headers=h, data={"body": "mit Bild"}, files=files)
        assert r.status_code == 422 and "nur Textnachrichten" in r.json()["detail"]
    r = client.post(url, headers=h, data={"body": "Guten Morgen ☀️😘👨‍👩‍👧"})
    assert r.status_code == 201
    assert r.json()["body"] == "Guten Morgen ☀️😘👨‍👩‍👧" and r.json()["attachments"] == []
    assert client.post(url, headers=h, data={"body": "   "}).status_code == 422
    assert client.post(url, headers=h, data={"body": "x" * 4001}).status_code == 422
    assert not list((files_root() / "messages").glob("**/*"))  # nichts gespeichert


def files_root():
    from pathlib import Path

    from app.core.config import get_settings

    return Path(get_settings().upload_dir)


def test_echtzeit_nur_fuer_mitglieder(client, make_user, login):
    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    make_user("adult", "opa")
    h, _ = login("papa")
    _, mama_body = login("mama")
    _, opa_body = login("opa")
    conv = client.post(
        "/api/v1/conversations", headers=h, json={"member_ids": [str(mama.id)]}
    ).json()
    with (
        client.websocket_connect("/api/v1/ws") as ws_mama,
        client.websocket_connect("/api/v1/ws") as ws_opa,
    ):
        ws_mama.send_json({"type": "auth", "token": mama_body["access_token"]})
        ws_opa.send_json({"type": "auth", "token": opa_body["access_token"]})
        ws_mama.receive_json()
        ws_opa.receive_json()
        client.post(
            f"/api/v1/conversations/{conv['id']}/messages", headers=h, data={"body": "Hallo"}
        )
        ev = next_event(ws_mama)
        assert ev["type"] == "message" and ev["conversation_id"] == conv["id"]
        # Opa (kein Mitglied) bekommt nichts: Ping liefert direkt Pong
        ws_opa.send_text("ping")
        assert next_event(ws_opa) == {"type": "pong"}
