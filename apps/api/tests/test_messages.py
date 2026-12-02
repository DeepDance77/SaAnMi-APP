"""Familiennachrichten: Chats, Datenschutz, Anhänge, Lesebestätigung, Benachrichtigung."""

import io

import pytest
from PIL import Image
from sqlalchemy import select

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
    msg = client.post(
        f"/api/v1/conversations/{conv['id']}/messages",
        headers=h,
        files={"attachments": ("a.png", _png(), "image/png")},
    ).json()
    admin, _ = login("admin")
    assert client.get("/api/v1/conversations", headers=admin).json() == []
    assert (
        client.get(f"/api/v1/conversations/{conv['id']}/messages", headers=admin).status_code == 404
    )
    assert (
        client.get(f"/api/v1/attachments/{msg['attachments'][0]['id']}", headers=admin).status_code
        == 404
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


def test_anhaenge_bilder_ohne_metadaten_pdf_und_abgelehnte_dateien(client, make_user, login):
    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    h, _ = login("papa")
    mama_h, _ = login("mama")
    conv = client.post(
        "/api/v1/conversations", headers=h, json={"member_ids": [str(mama.id)]}
    ).json()
    url = f"/api/v1/conversations/{conv['id']}/messages"
    pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
    r = client.post(
        url,
        headers=h,
        data={"body": "Fotos vom Ausflug"},
        files=[
            ("attachments", ("ausflug.jpg", _jpeg_with_gps(), "image/jpeg")),
            ("attachments", ("plan.pdf", pdf, "application/pdf")),
        ],
    )
    assert r.status_code == 201, r.text
    atts = r.json()["attachments"]
    img = next(a for a in atts if a["kind"] == "image")
    doc = next(a for a in atts if a["kind"] == "file")
    assert img["original_name"] == "ausflug.webp" and max(img["width"], img["height"]) == 2048
    got = client.get(f"/api/v1/attachments/{img['id']}", headers=mama_h)
    assert got.status_code == 200 and got.headers["content-type"] == "image/webp"
    stored = Image.open(io.BytesIO(got.content))
    assert not stored.getexif()  # GPS entfernt
    pdf_resp = client.get(f"/api/v1/attachments/{doc['id']}", headers=mama_h)
    assert pdf_resp.content == pdf and pdf_resp.headers["content-type"] == "application/pdf"
    evil = client.post(
        url,
        headers=h,
        files={"attachments": ("x.pdf", b"<html><script>alert(1)</script>", "application/pdf")},
    )
    assert evil.status_code == 415
    exe = client.post(
        url,
        headers=h,
        files={"attachments": ("setup.exe", b"MZ\x90\x00" * 100, "application/octet-stream")},
    )
    assert exe.status_code == 415
    many = [("attachments", (f"{i}.png", _png(), "image/png")) for i in range(6)]
    assert client.post(url, headers=h, files=many).status_code == 422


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
        ev = ws_mama.receive_json()
        assert ev["type"] == "message" and ev["conversation_id"] == conv["id"]
        # Opa (kein Mitglied) bekommt nichts: Ping liefert direkt Pong
        ws_opa.send_text("ping")
        assert ws_opa.receive_json() == {"type": "pong"}
