"""0.17.0 Einkauf: Gesamtliste, Vorschläge (löschbar), Erinnerungen per Worker."""

from datetime import UTC, datetime, timedelta

import pytest

from tests.test_notifications import TOKEN_A, FakeExpo, _register

pytestmark = pytest.mark.integration


def _stores(client, h):
    return {s["name"]: s["id"] for s in client.get("/api/v1/shopping/stores", headers=h).json()}


def test_gesamtliste_ueber_alle_listen_nach_geschaeft_sortiert(client, make_user, login):
    make_user("adult", "papa")
    h, _ = login("papa")
    st = _stores(client, h)
    # Ohne Liste: erster Eintrag legt die Standardliste „Einkaufsliste“ an
    milch = client.post(
        "/api/v1/shopping/items", headers=h, json={"name": "Milch", "store_id": st["Lidl"]}
    )
    assert milch.status_code == 201
    lists = client.get("/api/v1/shopping/lists", headers=h).json()
    assert [x["name"] for x in lists] == ["Einkaufsliste"]
    assert milch.json()["list_id"] == lists[0]["id"]
    client.post("/api/v1/shopping/items", headers=h, json={"name": "Brot", "store_id": st["Aldi"]})
    client.post("/api/v1/shopping/items", headers=h, json={"name": "Kerzen"})
    # Artikel aus einer zweiten (alten) Liste erscheinen in der Gesamtliste mit
    dm = client.post(
        "/api/v1/shopping/lists", headers=h, json={"name": "Drogerie", "store_id": st["dm"]}
    ).json()
    client.post(f"/api/v1/shopping/lists/{dm['id']}/items", headers=h, json={"name": "Shampoo"})
    items = client.get("/api/v1/shopping/items", headers=h).json()
    assert [i["name"] for i in items] == ["Brot", "Milch", "Shampoo", "Kerzen"]
    # Neue Einträge landen weiter in der Standardliste, nicht in der Geschäftsliste
    zwei = client.post("/api/v1/shopping/items", headers=h, json={"name": "Eier"}).json()
    assert zwei["list_id"] == lists[0]["id"]
    # Abhaken und alle Erledigten listenübergreifend entfernen
    sid = next(i["id"] for i in items if i["name"] == "Shampoo")
    client.patch(f"/api/v1/shopping/items/{sid}", headers=h, json={"checked": True})
    assert client.post("/api/v1/shopping/clear-checked", headers=h).status_code == 204
    names = [i["name"] for i in client.get("/api/v1/shopping/items", headers=h).json()]
    assert "Shampoo" not in names and len(names) == 4


def test_vorschlaege_wieder_hinzufuegen_und_loeschen(client, make_user, login):
    make_user("adult", "papa")
    make_user("child", "mia")
    h, _ = login("papa")
    st = _stores(client, h)
    it = client.post(
        "/api/v1/shopping/items",
        headers=h,
        json={"name": "Milch", "quantity": "2 l", "store_id": st["Aldi"]},
    ).json()
    client.post("/api/v1/shopping/items", headers=h, json={"name": "Butter"})
    # Offene Artikel sind keine Vorschläge
    assert client.get("/api/v1/shopping/suggestions", headers=h).json() == []
    client.patch(f"/api/v1/shopping/items/{it['id']}", headers=h, json={"checked": True})
    client.post("/api/v1/shopping/clear-checked", headers=h)
    sug = client.get("/api/v1/shopping/suggestions", headers=h).json()
    assert [(s["name"], s["quantity"], s["store_id"]) for s in sug] == [
        ("Milch", "2 l", st["Aldi"])
    ]
    # Wieder auf die Liste – mit Menge und Geschäft von damals
    again = client.post(f"/api/v1/shopping/suggestions/{sug[0]['id']}/add", headers=h)
    assert again.status_code == 201
    assert (again.json()["name"], again.json()["store_id"]) == ("Milch", st["Aldi"])
    assert client.get("/api/v1/shopping/suggestions", headers=h).json() == []
    # Gleicher Name in anderer Schreibweise = derselbe Vorschlag, Zähler steigt
    client.patch(f"/api/v1/shopping/items/{again.json()['id']}", headers=h, json={"checked": True})
    client.post("/api/v1/shopping/items", headers=h, json={"name": "MILCH"})
    client.post("/api/v1/shopping/clear-checked", headers=h)
    items = client.get("/api/v1/shopping/items", headers=h).json()
    for i in items:
        client.patch(f"/api/v1/shopping/items/{i['id']}", headers=h, json={"checked": True})
    client.post("/api/v1/shopping/clear-checked", headers=h)
    sug = client.get("/api/v1/shopping/suggestions", headers=h).json()
    assert [(s["name"], s["use_count"]) for s in sug] == [("MILCH", 3), ("Butter", 1)]
    # Löschen: Kind darf nicht (kein shopping:delete), Eltern schon
    mia, _ = login("mia")
    url = f"/api/v1/shopping/suggestions/{sug[0]['id']}"
    assert client.delete(url, headers=mia).status_code == 403
    assert client.delete(url, headers=h).status_code == 204
    assert [s["name"] for s in client.get("/api/v1/shopping/suggestions", headers=h).json()] == [
        "Butter"
    ]
    assert client.delete(url, headers=h).status_code == 404


def test_vorschlaege_sind_familiengetrennt(client, make_user, login, db):
    from app.modules.users import service

    make_user("adult", "papa")
    other = service.create_family(db, "Andere")
    db.commit()
    make_user("adult", "fremd", family_id=other.id)
    h, _ = login("papa")
    fremd, _ = login("fremd")
    it = client.post("/api/v1/shopping/items", headers=h, json={"name": "Geheim"}).json()
    client.delete(f"/api/v1/shopping/items/{it['id']}", headers=h)
    sid = client.get("/api/v1/shopping/suggestions", headers=h).json()[0]["id"]
    assert client.get("/api/v1/shopping/suggestions", headers=fremd).json() == []
    assert client.get("/api/v1/shopping/items", headers=fremd).json() == []
    assert client.post(f"/api/v1/shopping/suggestions/{sid}/add", headers=fremd).status_code == 404
    assert client.delete(f"/api/v1/shopping/suggestions/{sid}", headers=fremd).status_code == 404


def test_erinnerung_anlegen_pruefen_loeschen(client, make_user, login):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    make_user("guest", "oma")
    h, _ = login("papa")
    soon = (datetime.now(UTC) + timedelta(hours=2)).isoformat()
    r = client.post("/api/v1/shopping/reminders", headers=h, json={"remind_at": soon})
    assert r.status_code == 201 and r.json()["recipient_ids"] == [str(papa.id)]  # Standard: ich
    both = client.post(
        "/api/v1/shopping/reminders",
        headers=h,
        json={"remind_at": soon, "recipient_ids": [str(papa.id), str(mama.id)]},
    )
    assert both.status_code == 201
    past = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    assert (
        client.post("/api/v1/shopping/reminders", headers=h, json={"remind_at": past}).status_code
        == 422
    )
    naive = (datetime.now() + timedelta(hours=1)).replace(microsecond=0).isoformat()
    assert (
        client.post("/api/v1/shopping/reminders", headers=h, json={"remind_at": naive}).status_code
        == 422
    )
    fake_id = "00000000-0000-0000-0000-000000000001"
    assert (
        client.post(
            "/api/v1/shopping/reminders",
            headers=h,
            json={"remind_at": soon, "recipient_ids": [fake_id]},
        ).status_code
        == 422
    )
    oma, _ = login("oma")  # Gast: nur lesen
    assert len(client.get("/api/v1/shopping/reminders", headers=oma).json()) == 2
    assert (
        client.post("/api/v1/shopping/reminders", headers=oma, json={"remind_at": soon}).status_code
        == 403
    )
    rid = r.json()["id"]
    assert client.delete(f"/api/v1/shopping/reminders/{rid}", headers=oma).status_code == 403
    assert client.delete(f"/api/v1/shopping/reminders/{rid}", headers=h).status_code == 204
    assert [x["id"] for x in client.get("/api/v1/shopping/reminders", headers=h).json()] == [
        both.json()["id"]
    ]


def test_worker_verschickt_einkaufserinnerung_einmal(client, make_user, login):
    from app import worker

    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    h, _ = login("papa")
    mama_h, _ = login("mama")
    _register(client, mama_h, TOKEN_A, "android")
    for n in ["Milch", "Brot", "Eier", "Käse", "Äpfel", "Reis", "Nudeln"]:
        client.post("/api/v1/shopping/items", headers=h, json={"name": n})
    at = datetime.now(UTC) + timedelta(minutes=30)
    client.post(
        "/api/v1/shopping/reminders",
        headers=h,
        json={"remind_at": at.isoformat(), "recipient_ids": [str(mama.id)]},
    )
    fake = FakeExpo()
    with fake.client() as http:
        assert worker.run_once(http, now=at - timedelta(minutes=1))["shopping"] == 0
        r = worker.run_once(http, now=at + timedelta(seconds=5))
        assert r["shopping"] == 1 and r["sent"] == 1
        assert worker.run_once(http, now=at + timedelta(minutes=1))["shopping"] == 0  # nur einmal
    msg = fake.sent[-1]
    assert msg["title"] == "Einkaufen: 7 Artikel offen"
    assert msg["body"] == "Milch, Brot, Eier, Käse, Äpfel und 2 weitere"
    assert msg["data"]["kind"] == "shopping"
    assert client.get("/api/v1/shopping/reminders", headers=h).json() == []  # erledigt


def test_worker_einkaufserinnerung_ohne_offene_artikel_still(client, make_user, login):
    from app import worker

    make_user("adult", "papa")
    h, _ = login("papa")
    at = datetime.now(UTC) + timedelta(minutes=5)
    client.post("/api/v1/shopping/reminders", headers=h, json={"remind_at": at.isoformat()})
    fake = FakeExpo()
    with fake.client() as http:
        assert worker.run_once(http, now=at + timedelta(seconds=5))["shopping"] == 0
    assert client.get("/api/v1/shopping/reminders", headers=h).json() == []
    assert client.get("/api/v1/notifications", headers=h).json() == []


def test_standardgeschaefte_bei_gleichzeitigem_erstaufruf_nur_einmal(family):
    """Einkaufsseite lädt Artikel und Geschäfte parallel – Standardgeschäfte nicht doppelt."""
    import threading

    from sqlalchemy import func, select

    from app.db.session import _session_factory
    from app.modules.shopping.models import Store
    from app.modules.shopping.router import _ensure_stores

    start = threading.Barrier(4)
    errors: list[BaseException] = []

    def run():
        s = _session_factory()()
        try:
            start.wait()
            _ensure_stores(s, family.id)
        except BaseException as e:  # noqa: BLE001
            errors.append(e)
        finally:
            s.close()

    threads = [threading.Thread(target=run) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not errors
    s = _session_factory()()
    n = s.scalar(select(func.count()).select_from(Store).where(Store.family_id == family.id))
    s.close()
    assert n == 7
