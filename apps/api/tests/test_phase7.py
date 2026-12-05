"""Phase 7: Urlaubsplaner, Dokumentenverwaltung, Familiengalerie."""

import io
from datetime import UTC, datetime

import pytest
from PIL import Image

pytestmark = pytest.mark.integration

ENABLE = ("DOCUMENTS_ENABLED", "GALLERY_ENABLED")


@pytest.fixture(autouse=True)
def _bereich_eingeschaltet(monkeypatch):
    """Seit 0.14.0 in der App entfernt und serverseitig aus – ruhender Code wird weiter getestet."""
    from app.core.config import get_settings

    for name in ENABLE:
        monkeypatch.setenv(name, "true")
    get_settings.cache_clear()


PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"


def _jpeg(size=(1600, 1200), gps=True, taken="2026:07:14 18:30:00", offset="+02:00") -> bytes:
    img = Image.new("RGB", size, (200, 120, 40))
    exif = Image.Exif()
    if gps:
        exif.get_ifd(0x8825)[2] = (52.0, 31.0, 0.0)
    if taken:
        exif.get_ifd(0x8769)[36867] = taken
        if offset:
            exif.get_ifd(0x8769)[36881] = offset
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    return buf.getvalue()


def _titles(client, headers):
    return [n["title"] for n in client.get("/api/v1/notifications", headers=headers).json()]


# ====================================================================== Urlaub


def _trip(client, headers, participants=(), **kw):
    body = {
        "title": "Sommer an der Ostsee",
        "destination": "Rügen",
        "start_date": "2027-07-10",
        "end_date": "2027-07-20",
        "accommodation_name": "Ferienhaus Möwe",
        "outbound_at": "2027-07-10T08:00:00+02:00",
        "reminder_days": 3,
        "participant_ids": [str(p.id) for p in participants],
        **kw,
    }
    return client.post("/api/v1/trips", headers=headers, json=body)


def test_urlaub_mit_kalendertermin_und_erinnerung(client, make_user, login):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    mia = make_user("child", "mia")
    hp, _ = login("papa")
    hm, _ = login("mama")
    hk, _ = login("mia")
    r = _trip(client, hp, participants=[papa, mama, mia])
    assert r.status_code == 201, r.text
    t = r.json()
    assert t["can_edit"] is True and len(t["participant_ids"]) == 3
    # Verknüpfter Ganztagstermin: 10.07. 0 Uhr bis 21.07. 0 Uhr (Ende exklusiv), Erinnerung
    # 3 Tage vorher um 18 Uhr
    e = client.get(f"/api/v1/calendar/events/{t['calendar_event_id']}", headers=hm).json()
    assert e["title"] == "Urlaub: Sommer an der Ostsee" and e["all_day"] is True
    assert e["category"] == "vacation" and e["location"] == "Rügen"
    assert datetime.fromisoformat(e["start_at"]) == datetime(2027, 7, 9, 22, 0, tzinfo=UTC)
    assert datetime.fromisoformat(e["end_at"]) == datetime(2027, 7, 20, 22, 0, tzinfo=UTC)
    assert e["reminder_minutes"] == [3 * 1440 - 18 * 60]
    assert set(e["participant_ids"]) == {str(papa.id), str(mama.id), str(mia.id)}
    # Im Kalender nicht direkt änderbar (sonst überschreibt der Urlaubsplaner)
    r = client.patch(f"/api/v1/calendar/events/{e['id']}", headers=hp, json={"title": "x"})
    assert r.status_code == 409 and "Urlaubsplaner" in r.json()["detail"]
    assert client.delete(f"/api/v1/calendar/events/{e['id']}", headers=hp).status_code == 409
    # Teilnehmer werden benachrichtigt (nicht der Ersteller)
    assert _titles(client, hm) == ["Neuer Urlaub: Sommer an der Ostsee"]
    assert _titles(client, hk) == ["Neuer Urlaub: Sommer an der Ostsee"]
    assert _titles(client, hp) == []

    # Ändern: Termin zieht mit
    body = {**{k: t[k] for k in ("title", "destination", "start_date", "reminder_days")}}
    body.update(end_date="2027-07-22", participant_ids=[str(papa.id), str(mama.id)])
    r = client.put(f"/api/v1/trips/{t['id']}", headers=hm, json=body)
    assert r.status_code == 200, r.text
    e = client.get(f"/api/v1/calendar/events/{t['calendar_event_id']}", headers=hm).json()
    assert datetime.fromisoformat(e["end_at"]) == datetime(2027, 7, 22, 22, 0, tzinfo=UTC)
    assert len(e["participant_ids"]) == 2
    assert _titles(client, hp)[0] == "Urlaub geändert: Sommer an der Ostsee"
    # Kinder (nur lesen) dürfen nicht bearbeiten
    assert client.put(f"/api/v1/trips/{t['id']}", headers=hk, json=body).status_code == 403
    # Löschen entfernt auch den Termin
    assert client.delete(f"/api/v1/trips/{t['id']}", headers=hp).status_code == 204
    assert (
        client.get(f"/api/v1/calendar/events/{t['calendar_event_id']}", headers=hp).status_code
        == 404
    )


def test_urlaub_pruefungen(client, make_user, login):
    make_user("adult", "papa")
    make_user("guest", "gast")
    hp, _ = login("papa")
    hg, _ = login("gast")
    assert _trip(client, hp, start_date="2027-07-10", end_date="2027-07-01").status_code == 422
    assert _trip(client, hp, reminder_days=5).status_code == 422
    assert _trip(client, hp, title="   ").status_code == 422
    assert client.get("/api/v1/trips", headers=hg).status_code == 403  # Gäste: kein Zugriff


def test_packliste_gemeinsam(client, make_user, login):
    papa = make_user("adult", "papa")
    mia = make_user("child", "mia")
    make_user("child", "tom")
    hp, _ = login("papa")
    hk, _ = login("mia")
    ht, _ = login("tom")
    t = _trip(client, hp, participants=[papa, mia]).json()
    item = client.post(
        f"/api/v1/trips/{t['id']}/packing",
        headers=hk,  # Kind, aber Teilnehmerin: darf die Packliste bearbeiten
        json={"title": "Badeanzug", "assignee_id": str(mia.id)},
    )
    assert item.status_code == 201
    r = client.patch(
        f"/api/v1/trips/packing/{item.json()['id']}", headers=hk, json={"packed": True}
    )
    assert r.json()["packed"] is True and r.json()["packed_by"] == str(mia.id)
    # Nicht-Teilnehmer (Kind ohne Bearbeitungsrecht) darf nicht
    assert (
        client.post(f"/api/v1/trips/{t['id']}/packing", headers=ht, json={"title": "x"}).status_code
        == 403
    )
    detail = client.get(f"/api/v1/trips/{t['id']}", headers=ht).json()
    assert detail["packing_total"] == 1 and detail["packing_open"] == 0
    assert detail["packing"][0]["title"] == "Badeanzug"


# ====================================================================== Dokumente


def _upload_doc(client, headers, data=PDF, name="police.pdf", **fields):
    form = {"title": "Hausratversicherung", "category": "insurance", **fields}
    return client.post(
        "/api/v1/documents",
        headers=headers,
        data=form,
        files={"file": (name, data, "application/pdf")},
    )


def test_dokumente_standardmaessig_privat(client, make_user, login):
    papa = make_user("admin", "papa")
    make_user("adult", "mama")
    make_user("adult", "oma")
    hp, _ = login("papa")
    hm, _ = login("mama")
    ho, _ = login("oma")
    r = _upload_doc(client, hm)
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["visibility"] == "private" and d["mime_type"] == "application/pdf"
    # Niemand sonst sieht es – auch der Administrator nicht
    for h in (hp, ho):
        assert client.get("/api/v1/documents", headers=h).json() == []
        assert client.get(f"/api/v1/documents/{d['id']}", headers=h).status_code == 404
        assert client.get(f"/api/v1/documents/{d['id']}/file", headers=h).status_code == 404
    # Gezielt für Papa freigeben -> nur Papa sieht es und wird benachrichtigt
    r = client.patch(f"/api/v1/documents/{d['id']}", headers=hm, json={"share_ids": [str(papa.id)]})
    assert r.status_code == 200
    assert [x["id"] for x in client.get("/api/v1/documents", headers=hp).json()] == [d["id"]]
    assert client.get("/api/v1/documents", headers=ho).json() == []
    assert _titles(client, hp) == ["Neues Dokument: Hausratversicherung"]
    assert _titles(client, ho) == []
    # Freigegebene sehen die Freigabeliste nicht und dürfen nichts ändern
    seen = client.get(f"/api/v1/documents/{d['id']}", headers=hp).json()
    assert seen["share_ids"] == [] and seen["can_edit"] is False
    assert (
        client.patch(f"/api/v1/documents/{d['id']}", headers=hp, json={"title": "x"}).status_code
        == 403
    )
    assert client.delete(f"/api/v1/documents/{d['id']}", headers=hp).status_code == 403
    # Download: Inhalt unverändert, Zugriff protokolliert
    f = client.get(f"/api/v1/documents/{d['id']}/file?download=true", headers=hp)
    assert f.status_code == 200 and f.content == PDF
    assert "attachment" in f.headers["content-disposition"]
    # Für die ganze Familie freigeben -> Oma sieht es jetzt und wird benachrichtigt
    client.patch(f"/api/v1/documents/{d['id']}", headers=hm, json={"visibility": "family"})
    assert len(client.get("/api/v1/documents", headers=ho).json()) == 1
    assert _titles(client, ho) == ["Neues Dokument: Hausratversicherung"]


def test_dokument_zugriff_wird_protokolliert(client, make_user, login, db):
    from sqlalchemy import select

    from app.modules.users.models import SecurityEvent

    make_user("adult", "mama")
    papa = make_user("adult", "papa")
    hm, _ = login("mama")
    hp, _ = login("papa")
    d = _upload_doc(client, hm, share_ids=[str(papa.id)]).json()
    client.get(f"/api/v1/documents/{d['id']}/file", headers=hp)
    client.get(f"/api/v1/documents/{d['id']}/file", headers=hm)  # eigener Zugriff: kein Eintrag
    db.expire_all()
    rows = db.scalars(
        select(SecurityEvent).where(SecurityEvent.event_type == "document_accessed")
    ).all()
    assert len(rows) == 1 and rows[0].user_id == papa.id


def test_dokument_bild_ohne_gps_mit_vorschau_kategorien_und_personen(client, make_user, login):
    make_user("adult", "papa")
    mia = make_user("child", "mia")
    hp, _ = login("papa")
    hk, _ = login("mia")
    r = client.post(
        "/api/v1/documents",
        headers=hp,
        data={
            "title": "Reisepass Mia",
            "category": "identity",
            "visibility": "family",
            "person_ids": [str(mia.id)],
        },
        files={"file": ("pass.jpg", _jpeg(), "image/jpeg")},
    )
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["mime_type"] == "image/webp" and d["has_thumb"] is True
    assert d["person_ids"] == [str(mia.id)]
    img = Image.open(
        io.BytesIO(client.get(f"/api/v1/documents/{d['id']}/file", headers=hp).content)
    )
    assert not img.getexif()  # keine Metadaten, kein GPS
    thumb = Image.open(
        io.BytesIO(client.get(f"/api/v1/documents/{d['id']}/thumb", headers=hp).content)
    )
    assert max(thumb.size) <= 480
    # Filter
    assert len(client.get("/api/v1/documents?category=identity", headers=hp).json()) == 1
    assert client.get("/api/v1/documents?category=finance", headers=hp).json() == []
    assert len(client.get(f"/api/v1/documents?person_id={mia.id}", headers=hp).json()) == 1
    assert len(client.get("/api/v1/documents?q=reisepass", headers=hp).json()) == 1
    # Kinder haben standardmäßig keinen Zugriff auf Dokumente
    assert client.get("/api/v1/documents", headers=hk).status_code == 403
    # Ungültige Dateien
    bad = client.post(
        "/api/v1/documents",
        headers=hp,
        data={"title": "x"},
        files={"file": ("x.exe", b"MZ\x90\x00 nicht erlaubt", "application/octet-stream")},
    )
    assert bad.status_code == 415
    # Löschen entfernt auch die Datei
    assert client.delete(f"/api/v1/documents/{d['id']}", headers=hp).status_code == 204
    assert client.get(f"/api/v1/documents/{d['id']}/file", headers=hp).status_code == 404


def test_urlaub_zeigt_nur_sichtbare_dokumente_und_alben(client, make_user, login):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    hp, _ = login("papa")
    hm, _ = login("mama")
    t = _trip(client, hp, participants=[papa, mama]).json()
    _upload_doc(
        client,
        hp,
        title="Buchung Ferienhaus",
        category="travel",
        visibility="family",
        trip_id=t["id"],
    )
    _upload_doc(client, hp, title="Privat", trip_id=t["id"])  # privat
    album = client.post(
        "/api/v1/gallery/albums", headers=hp, json={"title": "Rügen 2027", "trip_id": t["id"]}
    ).json()
    client.post(
        f"/api/v1/gallery/albums/{album['id']}/photos",
        headers=hp,
        files=[("photos", ("a.jpg", _jpeg(), "image/jpeg"))],
    )
    seen = client.get(f"/api/v1/trips/{t['id']}", headers=hm).json()
    assert [d["title"] for d in seen["documents"]] == ["Buchung Ferienhaus"]
    assert seen["albums"] == [{"id": album["id"], "title": "Rügen 2027", "photo_count": 1}]
    mine = client.get(f"/api/v1/trips/{t['id']}", headers=hp).json()
    assert len(mine["documents"]) == 2


# ====================================================================== Galerie


def test_galerie_fotos_ohne_gps_mit_aufnahmedatum(client, make_user, login):
    make_user("adult", "papa")
    make_user("adult", "mama")
    mia = make_user("child", "mia")
    make_user("guest", "gast")
    hp, _ = login("papa")
    hm, _ = login("mama")
    hk, _ = login("mia")
    hg, _ = login("gast")
    album = client.post("/api/v1/gallery/albums", headers=hp, json={"title": "Geburtstag"}).json()
    r = client.post(
        f"/api/v1/gallery/albums/{album['id']}/photos",
        headers=hp,
        data={"caption": "Kuchen!"},
        files=[
            ("photos", ("a.jpg", _jpeg((5000, 3000)), "image/jpeg")),
            ("photos", ("b.jpg", _jpeg(taken=None), "image/jpeg")),
        ],
    )
    assert r.status_code == 201, r.text
    a, b = r.json()
    assert a["caption"] == "Kuchen!" and max(a["width"], a["height"]) == 4096
    assert datetime.fromisoformat(a["taken_at"]) == datetime(2026, 7, 14, 16, 30, tzinfo=UTC)
    assert b["taken_at"] is None
    full = Image.open(
        io.BytesIO(client.get(f"/api/v1/gallery/photos/{a['id']}/file", headers=hm).content)
    )
    assert full.format == "WEBP" and not full.getexif()  # kein GPS
    thumb = Image.open(
        io.BytesIO(client.get(f"/api/v1/gallery/photos/{a['id']}/thumb", headers=hm).content)
    )
    assert max(thumb.size) == 480
    dl = client.get(f"/api/v1/gallery/photos/{a['id']}/file?download=true", headers=hm)
    assert (
        dl.headers["content-disposition"].startswith("attachment")
        and "SaAnMi-20260714" in dl.headers["content-disposition"]
    )
    # Eine Meldung für den ganzen Upload, an alle mit Leserecht (nicht an den Hochladenden)
    assert _titles(client, hm) == ["2 neue Fotos in „Geburtstag“"]
    assert _titles(client, hk) == ["2 neue Fotos in „Geburtstag“"]
    assert _titles(client, hp) == []
    assert client.get("/api/v1/gallery/albums", headers=hg).status_code == 403

    # Personen zuordnen (Hochladender), Favoriten (persönlich), Kommentare
    r = client.patch(
        f"/api/v1/gallery/photos/{a['id']}", headers=hp, json={"person_ids": [str(mia.id)]}
    )
    assert r.json()["person_ids"] == [str(mia.id)]
    assert (
        client.patch(
            f"/api/v1/gallery/photos/{a['id']}", headers=hm, json={"caption": "x"}
        ).status_code
        == 403
    )
    client.put(f"/api/v1/gallery/photos/{a['id']}/favorite?favorite=true", headers=hm)
    assert [p["id"] for p in client.get("/api/v1/gallery/favorites", headers=hm).json()] == [
        a["id"]
    ]
    assert client.get("/api/v1/gallery/favorites", headers=hp).json() == []
    c = client.post(
        f"/api/v1/gallery/photos/{a['id']}/comments", headers=hk, json={"body": "Lecker!"}
    )
    assert c.status_code == 201  # Kinder dürfen kommentieren
    assert _titles(client, hp) == ["Mia hat dein Foto kommentiert"]
    detail = client.get(f"/api/v1/gallery/photos/{a['id']}", headers=hm).json()
    assert detail["comment_count"] == 1 and detail["comments"][0]["body"] == "Lecker!"
    assert (
        client.delete(f"/api/v1/gallery/comments/{c.json()['id']}", headers=hm).status_code == 403
    )
    assert (
        client.delete(f"/api/v1/gallery/comments/{c.json()['id']}", headers=hk).status_code == 204
    )

    # Löschen: nur eigene (mit Löschrecht) oder Verwaltung
    assert client.delete(f"/api/v1/gallery/photos/{a['id']}", headers=hm).status_code == 403
    assert client.delete(f"/api/v1/gallery/photos/{a['id']}", headers=hp).status_code == 204
    assert client.get(f"/api/v1/gallery/photos/{a['id']}/file", headers=hp).status_code == 404
    assert (
        client.get(f"/api/v1/gallery/albums/{album['id']}", headers=hp).json()["photo_count"] == 1
    )


def test_album_nur_fuer_ausgewaehlte(client, make_user, login):
    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    make_user("adult", "oma")
    hp, _ = login("papa")
    hm, _ = login("mama")
    ho, _ = login("oma")
    album = client.post(
        "/api/v1/gallery/albums",
        headers=hp,
        json={
            "title": "Überraschung für Oma",
            "visibility": "members",
            "member_ids": [str(mama.id)],
        },
    ).json()
    photos = client.post(
        f"/api/v1/gallery/albums/{album['id']}/photos",
        headers=hp,
        files=[("photos", ("a.jpg", _jpeg(), "image/jpeg"))],
    ).json()
    assert [a["title"] for a in client.get("/api/v1/gallery/albums", headers=hm).json()] == [
        "Überraschung für Oma"
    ]
    assert client.get("/api/v1/gallery/albums", headers=ho).json() == []
    assert (
        client.get(f"/api/v1/gallery/photos/{photos[0]['id']}/file", headers=ho).status_code == 404
    )
    assert _titles(client, ho) == []  # keine Meldung an Unberechtigte
    assert _titles(client, hm) == ["1 neues Foto in „Überraschung für Oma“"]


def test_ungueltige_fotos_alles_oder_nichts(client, make_user, login, db):
    from sqlalchemy import func, select

    from app.modules.gallery.models import Photo

    make_user("adult", "papa")
    hp, _ = login("papa")
    album = client.post("/api/v1/gallery/albums", headers=hp, json={"title": "Test"}).json()
    r = client.post(
        f"/api/v1/gallery/albums/{album['id']}/photos",
        headers=hp,
        files=[
            ("photos", ("a.jpg", _jpeg(), "image/jpeg")),
            ("photos", ("b.pdf", PDF, "application/pdf")),  # PDF ist kein Foto
        ],
    )
    assert r.status_code == 415
    db.expire_all()
    assert db.scalar(select(func.count(Photo.id))) == 0
