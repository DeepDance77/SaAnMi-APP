"""Einkaufsmanager: Geschäfte, Favoriten, Listen, Artikel, Sortierung, Rechte, Echtzeit."""

import pytest

pytestmark = pytest.mark.integration


def test_standardgeschaefte_eigene_geschaefte_und_favoriten(client, make_user, login):
    make_user("adult", "papa")
    make_user("adult", "mama")
    h, _ = login("papa")
    stores = client.get("/api/v1/shopping/stores", headers=h).json()
    assert [s["name"] for s in stores] == [
        "Aldi",
        "Lidl",
        "REWE",
        "EDEKA",
        "dm",
        "Baumarkt",
        "Sonstige",
    ]
    r = client.post("/api/v1/shopping/stores", headers=h, json={"name": "Wochenmarkt"})
    assert r.status_code == 201
    assert (
        client.post("/api/v1/shopping/stores", headers=h, json={"name": "wochenmarkt"}).status_code
        == 409
    )
    rewe = next(s for s in stores if s["name"] == "REWE")
    assert (
        client.put(f"/api/v1/shopping/stores/{rewe['id']}/favorite", headers=h).json()["favorite"]
        is True
    )
    mama, _ = login("mama")
    favs = {
        s["name"]: s["favorite"] for s in client.get("/api/v1/shopping/stores", headers=mama).json()
    }
    assert favs["REWE"] is False  # Favoriten sind persönlich
    renamed = client.patch(
        f"/api/v1/shopping/stores/{rewe['id']}", headers=h, json={"name": "REWE City"}
    )
    assert renamed.json()["name"] == "REWE City"
    all_ids = [s["id"] for s in client.get("/api/v1/shopping/stores", headers=h).json()]
    reordered = client.put(
        "/api/v1/shopping/stores/order", headers=h, json={"store_ids": list(reversed(all_ids))}
    )
    assert reordered.json()[0]["name"] == "Wochenmarkt"
    assert (
        client.put(
            "/api/v1/shopping/stores/order", headers=h, json={"store_ids": all_ids[:2]}
        ).status_code
        == 422
    )


def test_liste_artikel_sortiert_nach_geschaeft_und_abhaken(client, make_user, login):
    make_user("adult", "papa")
    mia = make_user("child", "mia")
    h, _ = login("papa")
    stores = {s["name"]: s["id"] for s in client.get("/api/v1/shopping/stores", headers=h).json()}
    sl = client.post("/api/v1/shopping/lists", headers=h, json={"name": "Wocheneinkauf"}).json()
    add = lambda **kw: client.post(f"/api/v1/shopping/lists/{sl['id']}/items", headers=h, json=kw)  # noqa: E731
    add(name="Zahnpasta", store_id=stores["dm"])
    milk = add(name="Milch", quantity="2 l", category="Kühlregal", store_id=stores["Aldi"]).json()
    add(name="Brot", category="Backwaren", store_id=stores["Aldi"])
    add(name="Batterien")
    assert add(name="   ").status_code == 422
    lst = client.get(f"/api/v1/shopping/lists/{sl['id']}", headers=h).json()
    assert [i["name"] for i in lst["items"]] == ["Brot", "Milch", "Zahnpasta", "Batterien"]
    assert lst["open_items"] == 4 and milk["quantity"] == "2 l"
    # Kind darf abhaken (shopping:update), aber nicht löschen
    mia_h, _ = login("mia")
    r = client.patch(f"/api/v1/shopping/items/{milk['id']}", headers=mia_h, json={"checked": True})
    assert r.status_code == 200 and r.json()["checked_by"] == str(mia.id) and r.json()["checked_at"]
    assert client.delete(f"/api/v1/shopping/items/{milk['id']}", headers=mia_h).status_code == 403
    summary = client.get("/api/v1/shopping/lists", headers=h).json()[0]
    assert (summary["open_items"], summary["checked_items"]) == (3, 1)
    cleared = client.post(f"/api/v1/shopping/lists/{sl['id']}/clear-checked", headers=h).json()
    assert [i["name"] for i in cleared["items"]] == ["Brot", "Zahnpasta", "Batterien"]


def test_liste_fuer_ein_geschaeft_vererbt_das_geschaeft(client, make_user, login):
    make_user("adult", "papa")
    h, _ = login("papa")
    dm = next(
        s for s in client.get("/api/v1/shopping/stores", headers=h).json() if s["name"] == "dm"
    )
    sl = client.post(
        "/api/v1/shopping/lists", headers=h, json={"name": "Drogerie", "store_id": dm["id"]}
    ).json()
    it = client.post(
        f"/api/v1/shopping/lists/{sl['id']}/items", headers=h, json={"name": "Shampoo"}
    ).json()
    assert it["store_id"] == dm["id"]


def test_rechte_und_familientrennung(client, make_user, login, db):
    from app.modules.users import service

    make_user("guest", "oma")
    make_user("adult", "papa")
    other = service.create_family(db, "Andere")
    db.commit()
    make_user("adult", "fremd", family_id=other.id)
    papa, _ = login("papa")
    oma, _ = login("oma")
    fremd, _ = login("fremd")
    sl = client.post("/api/v1/shopping/lists", headers=papa, json={"name": "Liste"}).json()
    assert (
        client.get(f"/api/v1/shopping/lists/{sl['id']}", headers=oma).status_code == 200
    )  # Gast liest
    assert (
        client.post(
            f"/api/v1/shopping/lists/{sl['id']}/items", headers=oma, json={"name": "X"}
        ).status_code
        == 403
    )
    assert client.get(f"/api/v1/shopping/lists/{sl['id']}", headers=fremd).status_code == 404
    assert client.get("/api/v1/shopping/lists", headers=fremd).json() == []
    fremd_store = client.get("/api/v1/shopping/stores", headers=fremd).json()[0]["id"]
    bad = client.post(
        f"/api/v1/shopping/lists/{sl['id']}/items",
        headers=papa,
        json={"name": "X", "store_id": fremd_store},
    )
    assert bad.status_code == 422


def test_echtzeit_meldet_aenderungen_an_die_familie(client, make_user, login):
    make_user("adult", "papa")
    make_user("adult", "mama")
    make_user("guest", "gast")
    papa, _ = login("papa")
    _, mama_body = login("mama")
    sl = client.post("/api/v1/shopping/lists", headers=papa, json={"name": "Live"}).json()
    with client.websocket_connect("/api/v1/ws") as ws:
        ws.send_json({"type": "auth", "token": mama_body["access_token"]})
        assert ws.receive_json()["type"] == "welcome"
        client.post(f"/api/v1/shopping/lists/{sl['id']}/items", headers=papa, json={"name": "Eier"})
        event = ws.receive_json()
        assert event == {
            "type": "shopping",
            "list_id": sl["id"],
            "action": "item_added",
            "by": event["by"],
        }
        assert "Eier" not in str(event)  # keine Inhalte im Ereignis
