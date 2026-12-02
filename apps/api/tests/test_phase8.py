"""Phase 8: Wunschlisten, Rezepte und Essensplan, Familien-Pinnwand."""

import io
from datetime import UTC, datetime, timedelta

import pytest
from PIL import Image

pytestmark = pytest.mark.integration
W = "/api/v1/wishlists"
M = "/api/v1/meals"
B = "/api/v1/board"


def _jpeg() -> bytes:
    img = Image.new("RGB", (800, 600), (10, 200, 90))
    exif = Image.Exif()
    exif.get_ifd(0x8825)[2] = (52.0, 31.0, 0.0)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    return buf.getvalue()


def _titles(client, headers):
    return [n["title"] for n in client.get("/api/v1/notifications", headers=headers).json()]


# ====================================================================== Wunschlisten


def test_wunschliste_ueberraschung_bleibt_geheim(client, make_user, login):
    make_user("child", "mia")
    papa = make_user("adult", "papa")
    make_user("adult", "mama")
    hk, _ = login("mia")
    hp, _ = login("papa")
    hm, _ = login("mama")
    w = client.post(W, headers=hk, json={"title": "Geburtstag"}).json()
    item = client.post(
        f"{W}/{w['id']}/items",
        headers=hk,
        json={
            "title": "Fahrrad",
            "url": "https://example.de/rad",
            "price_cents": 29999,
            "priority": 1,
        },
    ).json()
    assert item["reserved"] is None  # die Beschenkte erfährt nicht einmal, OB reserviert ist
    # Papa reserviert
    r = client.put(f"{W}/items/{item['id']}/reservation", headers=hp)
    assert r.status_code == 200 and r.json()["reserved_by_me"] is True
    # Mama sieht: reserviert von Papa – kann nicht doppelt reservieren
    seen = client.get(f"{W}/{w['id']}", headers=hm).json()["items"][0]
    assert seen["reserved"] is True and seen["reserved_by"] == str(papa.id)
    assert client.put(f"{W}/items/{item['id']}/reservation", headers=hm).status_code == 409
    # Mia sieht nichts davon
    own = client.get(f"{W}/{w['id']}", headers=hk).json()["items"][0]
    assert own["reserved"] is None and own["reserved_by"] is None and own["reserved_by_me"] is False
    assert own["price_cents"] == 29999 and own["priority"] == 1
    # Eigene Wünsche kann man nicht reservieren; nur Mia trägt in ihre Liste ein
    assert client.put(f"{W}/items/{item['id']}/reservation", headers=hk).status_code == 409
    assert client.post(f"{W}/{w['id']}/items", headers=hp, json={"title": "x"}).status_code == 403
    assert (
        client.patch(f"{W}/items/{item['id']}", headers=hp, json={"title": "x"}).status_code == 403
    )
    # Nur wer reserviert hat, hebt auf
    assert client.delete(f"{W}/items/{item['id']}/reservation", headers=hm).status_code == 403
    assert (
        client.delete(f"{W}/items/{item['id']}/reservation", headers=hp).json()["reserved"] is False
    )
    # Erledigt-Status setzt die Eigentümerin
    r = client.patch(f"{W}/items/{item['id']}", headers=hk, json={"status": "done"})
    assert r.json()["status"] == "done"
    assert client.get(W, headers=hp).json()[0]["open_count"] == 0
    # Ungültiger Link wird abgelehnt
    bad = client.post(
        f"{W}/{w['id']}/items", headers=hk, json={"title": "x", "url": "javascript:alert(1)"}
    )
    assert bad.status_code == 422


def test_wunschliste_freigaben_und_gemeinsame_liste(client, make_user, login):
    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    make_user("adult", "oma")
    hp, _ = login("papa")
    hm, _ = login("mama")
    ho, _ = login("oma")
    privat = client.post(W, headers=hp, json={"title": "Geheim", "visibility": "private"}).json()
    auswahl = client.post(
        W,
        headers=hp,
        json={"title": "Für Mama", "visibility": "selected", "share_ids": [str(mama.id)]},
    ).json()
    gemeinsam = client.post(W, headers=hp, json={"title": "Neues Sofa", "kind": "shared"}).json()
    assert {w["title"] for w in client.get(W, headers=hm).json()} == {"Für Mama", "Neues Sofa"}
    assert {w["title"] for w in client.get(W, headers=ho).json()} == {"Neues Sofa"}
    assert client.get(f"{W}/{privat['id']}", headers=hm).status_code == 404
    assert client.get(f"{W}/{auswahl['id']}", headers=ho).status_code == 404
    # Gemeinsame Liste: alle mit Recht dürfen eintragen und sehen Reservierungen
    item = client.post(f"{W}/{gemeinsam['id']}/items", headers=hm, json={"title": "Ecksofa grau"})
    assert item.status_code == 201
    client.put(f"{W}/items/{item.json()['id']}/reservation", headers=ho)
    seen = client.get(f"{W}/{gemeinsam['id']}", headers=hp).json()["items"][0]
    assert seen["reserved"] is True  # bei gemeinsamen Listen sichtbar, auch für den Ersteller
    # Freigaben ändert nur der Eigentümer
    assert (
        client.patch(
            f"{W}/{gemeinsam['id']}", headers=hm, json={"visibility": "private"}
        ).status_code
        == 403
    )


def test_wunsch_bild_ohne_gps(client, make_user, login):
    make_user("adult", "papa")
    hp, _ = login("papa")
    w = client.post(W, headers=hp, json={"title": "Weihnachten"}).json()
    item = client.post(f"{W}/{w['id']}/items", headers=hp, json={"title": "Buch"}).json()
    r = client.put(
        f"{W}/items/{item['id']}/image",
        headers=hp,
        files={"image": ("b.jpg", _jpeg(), "image/jpeg")},
    )
    assert r.status_code == 200 and r.json()["has_image"] is True
    img = Image.open(io.BytesIO(client.get(f"{W}/items/{item['id']}/image", headers=hp).content))
    assert img.format == "WEBP" and not img.getexif()
    thumb = Image.open(io.BytesIO(client.get(f"{W}/items/{item['id']}/thumb", headers=hp).content))
    assert max(thumb.size) <= 320


# ====================================================================== Rezepte & Essensplan


RECIPE = {
    "title": "Spaghetti Bolognese",
    "servings": 4,
    "prep_minutes": 45,
    "instructions": "Hackfleisch anbraten, Tomaten dazu, köcheln lassen.",
    "ingredients": [
        {"name": "Spaghetti", "amount": 500, "unit": "g"},
        {"name": "Hackfleisch", "amount": 400, "unit": "g"},
        {"name": "Tomaten", "amount": 1, "unit": "Dose"},
        {"name": "Salz"},
    ],
}


def test_rezept_portionen_und_einkaufsliste(client, make_user, login):
    make_user("adult", "papa")
    make_user("child", "mia")
    hp, _ = login("papa")
    hk, _ = login("mia")
    r = client.post(f"{M}/recipes", headers=hp, json=RECIPE)
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    assert [i["name"] for i in r.json()["ingredients"]] == [
        "Spaghetti",
        "Hackfleisch",
        "Tomaten",
        "Salz",
    ]
    # Kinder: lesen ja, ändern nein
    assert client.get(f"{M}/recipes/{rid}", headers=hk).status_code == 200
    assert client.post(f"{M}/recipes", headers=hk, json=RECIPE).status_code == 403
    # Suche auch nach Zutat; Favoriten persönlich
    assert len(client.get(f"{M}/recipes?q=hackfleisch", headers=hp).json()) == 1
    client.put(f"{M}/recipes/{rid}/favorite?favorite=true", headers=hk)
    assert len(client.get(f"{M}/recipes?favorites=true", headers=hk).json()) == 1
    assert client.get(f"{M}/recipes?favorites=true", headers=hp).json() == []

    sl = client.post("/api/v1/shopping/lists", headers=hp, json={"name": "Wocheneinkauf"}).json()
    # 6 statt 4 Portionen -> Mengen × 1,5
    res = client.post(
        f"{M}/to-shopping", headers=hp, json={"list_id": sl["id"], "recipe_id": rid, "servings": 6}
    )
    assert res.status_code == 200, res.text
    assert res.json()["items"] == [
        "750 g Spaghetti",
        "600 g Hackfleisch",
        "1,5 Dose Tomaten",
        "Salz",
    ]
    items = client.get(f"/api/v1/shopping/lists/{sl['id']}", headers=hp).json()["items"]
    spag = next(i for i in items if i["name"] == "Spaghetti")
    assert spag["quantity"] == "750 g" and spag["note"] == "für Spaghetti Bolognese"
    # Kinder dürfen Einkaufslisten ergänzen (shopping:create), aber Rezepte nur lesen
    assert (
        client.post(
            f"{M}/to-shopping", headers=hk, json={"list_id": sl["id"], "recipe_id": rid}
        ).status_code
        == 200
    )


def test_essensplan_woche_und_zusammengefasste_zutaten(client, make_user, login):
    make_user("adult", "papa")
    hp, _ = login("papa")
    bolo = client.post(f"{M}/recipes", headers=hp, json=RECIPE).json()
    salat = client.post(
        f"{M}/recipes",
        headers=hp,
        json={
            "title": "Nudelsalat",
            "servings": 2,
            "ingredients": [{"name": "spaghetti", "amount": 250, "unit": "G"}],
        },
    ).json()
    monday = "2027-03-01"
    for body in (
        {"day": monday, "slot": "dinner", "recipe_id": bolo["id"], "servings": 4},
        {"day": "2027-03-02", "slot": "lunch", "recipe_id": salat["id"], "servings": 4},
        {"day": "2027-03-02", "slot": "breakfast", "title": "Müsli"},
        {"day": "2027-03-09", "slot": "dinner", "title": "nächste Woche"},
    ):
        assert client.post(f"{M}/plan", headers=hp, json=body).status_code == 201
    assert (
        client.post(f"{M}/plan", headers=hp, json={"day": monday, "slot": "dinner"}).status_code
        == 422
    )
    plan = client.get(f"{M}/plan?start={monday}&days=7", headers=hp).json()
    assert [(e["day"], e["slot"], e["title"]) for e in plan] == [
        ("2027-03-01", "dinner", "Spaghetti Bolognese"),
        ("2027-03-02", "breakfast", "Müsli"),
        ("2027-03-02", "lunch", "Nudelsalat"),
    ]
    sl = client.post("/api/v1/shopping/lists", headers=hp, json={"name": "Woche"}).json()
    res = client.post(
        f"{M}/to-shopping",
        headers=hp,
        json={"list_id": sl["id"], "start": monday, "end": "2027-03-07"},
    ).json()
    # 500 g (Bolognese, 4 P.) + 500 g (Nudelsalat: 250 g für 2 P. → 4 P.) = 1000 g
    # (Einheit „g“/„G“ gilt als gleich)
    assert res["items"][0] == "1000 g Spaghetti"
    items = client.get(f"/api/v1/shopping/lists/{sl['id']}", headers=hp).json()["items"]
    spag = next(i for i in items if i["name"] == "Spaghetti")
    assert spag["note"] == "für Spaghetti Bolognese, Nudelsalat"
    # Rezept löschen: Plan-Eintrag bleibt mit Namen
    client.delete(f"{M}/recipes/{salat['id']}", headers=hp)
    plan = client.get(f"{M}/plan?start={monday}&days=7", headers=hp).json()
    assert ("2027-03-02", "lunch", "Nudelsalat") in [
        (e["day"], e["slot"], e["title"]) for e in plan
    ]
    # Eintrag verschieben
    entry = plan[0]
    r = client.patch(
        f"{M}/plan/{entry['id']}", headers=hp, json={"day": "2027-03-03", "note": "früher kochen"}
    )
    assert r.json()["day"] == "2027-03-03" and r.json()["note"] == "früher kochen"


# ====================================================================== Pinnwand


def test_pinnwand_beitraege_kommentare_rechte(client, make_user, login):
    papa = make_user("admin", "papa")
    make_user("adult", "mama")
    make_user("child", "mia")
    make_user("guest", "gast")
    hp, _ = login("papa")
    hm, _ = login("mama")
    hk, _ = login("mia")
    hg, _ = login("gast")
    r = client.post(
        B,
        headers=hm,
        data={
            "kind": "important",
            "title": "Wasser abgestellt",
            "body": "Morgen 8–12 Uhr kein Wasser.",
        },
        files={"image": ("z.jpg", _jpeg(), "image/jpeg")},
    )
    assert r.status_code == 201, r.text
    post = r.json()
    assert post["has_image"] is True and post["kind"] == "important"
    # Meldung an alle mit Leserecht (nicht an die Autorin, nicht an Gäste ohne Recht)
    assert _titles(client, hp) == ["Wichtig: Wasser abgestellt"]
    assert _titles(client, hk) == ["Wichtig: Wasser abgestellt"]
    assert _titles(client, hm) == []
    # Gäste lesen die Pinnwand (Standardrecht), schreiben aber nicht
    assert client.get(B, headers=hg).status_code == 200
    assert client.post(B, headers=hg, data={"body": "Hallo"}).status_code == 403
    img = Image.open(io.BytesIO(client.get(f"{B}/{post['id']}/image", headers=hk).content))
    assert not img.getexif()
    # Kind kommentiert, Autorin wird benachrichtigt
    c = client.post(f"{B}/{post['id']}/comments", headers=hk, json={"body": "Okay!"})
    assert c.status_code == 201
    assert _titles(client, hm) == ["Mia hat deinen Beitrag kommentiert"]
    assert client.get(f"{B}/{post['id']}", headers=hp).json()["comments"][0]["body"] == "Okay!"
    # Rechte: Anheften nur Verwaltung; fremde Beiträge nur Verwaltung/Autor
    assert client.patch(f"{B}/{post['id']}", headers=hm, json={"pinned": True}).status_code == 403
    assert client.patch(f"{B}/{post['id']}", headers=hk, json={"body": "x"}).status_code == 403
    assert (
        client.patch(f"{B}/{post['id']}", headers=hp, json={"pinned": True}).json()["pinned"]
        is True
    )
    # Angeheftete zuerst
    client.post(B, headers=hk, data={"body": "Ich habe eine 1 in Mathe!"})
    assert [p["pinned"] for p in client.get(B, headers=hp).json()] == [True, False]
    # Löschen: Kinder ohne Löschrecht nicht, Autorin ja
    assert client.delete(f"{B}/{post['id']}", headers=hk).status_code == 403
    assert client.delete(f"{B}/{post['id']}", headers=hm).status_code == 204
    assert client.get(f"{B}/{post['id']}", headers=hp).status_code == 404
    assert papa  # noqa: B018


def test_pinnwand_ablauf_von_ankuendigungen(client, make_user, login):
    make_user("adult", "papa")
    hp, _ = login("papa")
    soon = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    past = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    client.post(
        B, headers=hp, data={"kind": "announcement", "body": "Schornsteinfeger", "expires_at": soon}
    )
    client.post(B, headers=hp, data={"kind": "announcement", "body": "Vorbei", "expires_at": past})
    visible = client.get(B, headers=hp).json()
    assert [p["body"] for p in visible] == ["Schornsteinfeger"]
    everything = client.get(f"{B}?include_expired=true", headers=hp).json()
    assert {p["body"]: p["expired"] for p in everything} == {
        "Schornsteinfeger": False,
        "Vorbei": True,
    }
    assert (
        client.post(
            B, headers=hp, data={"body": "x", "expires_at": "2027-01-01T10:00:00"}
        ).status_code
        == 422
    )
