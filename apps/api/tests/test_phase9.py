"""Phase 9: Haushaltsbudget – besonders geschützte Finanzdaten."""

import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.modules.budget import service as svc

pytestmark = pytest.mark.integration

ENABLE = ("BUDGET_ENABLED",)


@pytest.fixture(autouse=True)
def _bereich_eingeschaltet(monkeypatch):
    """Seit 0.14.0 in der App entfernt und serverseitig aus – ruhender Code wird weiter getestet."""
    from app.core.config import get_settings

    for name in ENABLE:
        monkeypatch.setenv(name, "true")
    get_settings.cache_clear()


B = "/api/v1/budget"


def _events(db, event_type):
    from app.modules.users.models import SecurityEvent

    return db.scalars(select(SecurityEvent).where(SecurityEvent.event_type == event_type)).all()


def _cat(client, h, book_id, name):
    return next(
        c
        for c in client.get(f"{B}/books/{book_id}/categories", headers=h).json()
        if c["name"] == name
    )


def _this_month() -> date:
    return svc.month_start(svc.berlin_today())


# ====================================================================== reine Logik


def test_aufteilung_auf_den_cent_genau():
    a, b, c = (uuid.UUID(int=i) for i in (1, 2, 3))
    parts = svc.split_cents(1000, [a, b, c])
    assert sorted(parts.values()) == [333, 333, 334] and sum(parts.values()) == 1000
    assert parts == svc.split_cents(1000, [c, b, a])  # Reihenfolge egal
    # Ausgabe 30 € von A, geteilt A+B: B schuldet A 15 €
    assert svc.entry_effects("expense", 3000, a, [a, b]) == {a: 1500, b: -1500}
    # Ausgleich B -> A über 15 €: hebt sich auf
    assert svc.entry_effects("settlement", 1500, b, [a]) == {b: 1500, a: -1500}
    assert svc.entry_effects("income", 3000, a, [a, b]) == {}
    # Ausgleichsvorschläge: möglichst wenige Überweisungen
    assert svc.settle_suggestions({a: 3000, b: -1000, c: -2000}) == [(c, a, 2000), (b, a, 1000)]


def test_monate_und_stichtage():
    assert svc.add_months(date(2027, 11, 1), 3) == date(2028, 2, 1)
    assert svc.add_months(date(2027, 1, 1), -1) == date(2026, 12, 1)
    assert svc.booking_day(date(2028, 2, 1), 31) == date(2028, 2, 29)  # Schaltjahr
    assert svc.booking_day(date(2027, 2, 1), 30) == date(2027, 2, 28)
    assert svc.parse_month("2027-03") == date(2027, 3, 1)
    with pytest.raises(ValueError):
        svc.parse_month("2027-3")


# ====================================================================== Zugriff


def test_finanzdaten_nur_fuer_mitglieder_auch_nicht_fuer_admins(client, make_user, login, db):
    make_user("admin", "papa")
    mama = make_user("adult", "mama")
    make_user("adult", "oma")
    hp, _ = login("papa")
    hm, _ = login("mama")
    ho, _ = login("oma")
    # Mama legt ein privates Buch an – Papa (Admin!) sieht es nicht
    r = client.post(f"{B}/books", headers=hm, json={"name": "Mein Konto"})
    assert r.status_code == 201
    privat = r.json()
    assert privat["my_role"] == "owner" and len(privat["members"]) == 1
    assert client.get(f"{B}/books", headers=hp).json() == []
    for path in (
        "",
        "/categories",
        "/entries",
        "/summary",
        "/trend",
        "/recurring",
        "/export.csv?year=2027",
    ):
        assert client.get(f"{B}/books/{privat['id']}{path}", headers=hp).status_code == 404, path
    assert len(_events(db, "budget_book_created")) == 1

    # Gemeinsames Buch: Papa verwaltet, Mama bucht, Oma darf nur sehen
    oma_id = client.get("/api/v1/me", headers=ho).json()["id"]
    book = client.post(
        f"{B}/books",
        headers=hp,
        json={"name": "Haushalt", "members": [{"user_id": str(mama.id), "role": "viewer"}]},
    ).json()
    r = client.patch(
        f"{B}/books/{book['id']}",
        headers=hp,
        json={
            "members": [
                {"user_id": str(mama.id), "role": "editor"},
                {"user_id": oma_id, "role": "viewer"},
            ]
        },
    )
    assert r.status_code == 200
    assert {m["role"] for m in r.json()["members"]} == {"owner", "editor", "viewer"}
    assert len(_events(db, "budget_members_changed")) == 1
    lebensmittel = _cat(client, hp, book["id"], "Lebensmittel")
    today = svc.berlin_today().isoformat()
    entry = {
        "kind": "expense",
        "amount_cents": 4299,
        "category_id": lebensmittel["id"],
        "booked_on": today,
    }
    assert client.post(f"{B}/books/{book['id']}/entries", headers=hm, json=entry).status_code == 201
    assert client.post(f"{B}/books/{book['id']}/entries", headers=ho, json=entry).status_code == 403
    assert client.get(f"{B}/books/{book['id']}/summary", headers=ho).json()["expense_cents"] == 4299
    # Nur Verwaltende ändern Mitglieder, Kategorien und Grenzen
    assert (
        client.patch(f"{B}/books/{book['id']}", headers=hm, json={"name": "x"}).status_code == 403
    )
    assert (
        client.patch(
            f"{B}/categories/{lebensmittel['id']}", headers=hm, json={"monthly_limit_cents": 1}
        ).status_code
        == 403
    )
    # Es muss immer jemand verwalten
    r = client.patch(
        f"{B}/books/{book['id']}",
        headers=hp,
        json={"members": [{"user_id": str(mama.id), "role": "editor"}]},
    )
    assert r.status_code == 200  # der Ändernde bleibt automatisch Verwalter
    assert oma_id not in [m["user_id"] for m in r.json()["members"]]
    # Oma wurde entfernt -> sofort kein Zugriff mehr
    assert client.get(f"{B}/books/{book['id']}/summary", headers=ho).status_code == 404


def test_kind_braucht_bereichsrecht_und_mitgliedschaft(client, make_user, login):
    make_user("admin", "papa")
    mia = make_user("child", "mia")
    hp, _ = login("papa")
    hk, _ = login("mia")
    book = client.post(
        f"{B}/books",
        headers=hp,
        json={"name": "Taschengeld", "members": [{"user_id": str(mia.id), "role": "editor"}]},
    ).json()
    mia_member = next(m for m in book["members"] if m["user_id"] == str(mia.id))
    assert mia_member["has_access"] is False  # die App kann warnen: Kind hat kein Budget-Recht
    assert client.get(f"{B}/books", headers=hk).status_code == 403
    # Individuelles Recht „nur lesen“ für Mia
    client.put(
        f"/api/v1/admin/users/{mia.id}/permissions",
        headers=hp,
        json={"overrides": [{"area": "budget", "action": "read", "allowed": True}]},
    )
    hk, _ = login("mia")
    assert [b["name"] for b in client.get(f"{B}/books", headers=hk).json()] == ["Taschengeld"]
    # Rolle im Buch wäre „editor“, aber ohne Bereichsrecht „create“ darf sie nicht buchen
    r = client.post(
        f"{B}/books/{book['id']}/entries",
        headers=hk,
        json={"kind": "expense", "amount_cents": 100, "booked_on": svc.berlin_today().isoformat()},
    )
    assert r.status_code == 403
    assert client.post(f"{B}/books", headers=hk, json={"name": "x"}).status_code == 403


# ====================================================================== Buchungen & Auswertungen


def test_buchungen_monatsuebersicht_und_trend(client, make_user, login):
    make_user("adult", "papa")
    hp, _ = login("papa")
    book = client.post(f"{B}/books", headers=hp, json={"name": "Haushalt"}).json()
    bid = book["id"]
    food = _cat(client, hp, bid, "Lebensmittel")
    salary = _cat(client, hp, bid, "Gehalt")
    post = lambda **kw: client.post(f"{B}/books/{bid}/entries", headers=hp, json=kw)  # noqa: E731
    assert (
        post(
            kind="income", amount_cents=320000, category_id=salary["id"], booked_on="2027-03-01"
        ).status_code
        == 201
    )
    assert (
        post(
            kind="expense",
            amount_cents=8550,
            category_id=food["id"],
            booked_on="2027-03-05",
            note="Wocheneinkauf",
        ).status_code
        == 201
    )
    assert post(kind="expense", amount_cents=1450, booked_on="2027-03-31").status_code == 201
    assert (
        post(
            kind="expense", amount_cents=999, category_id=food["id"], booked_on="2027-04-01"
        ).status_code
        == 201
    )
    # Falsche Kategorie-Art und Beträge werden abgelehnt
    assert (
        post(
            kind="expense", amount_cents=100, category_id=salary["id"], booked_on="2027-03-02"
        ).status_code
        == 422
    )
    assert post(kind="expense", amount_cents=0, booked_on="2027-03-02").status_code == 422
    assert post(kind="expense", amount_cents=-5, booked_on="2027-03-02").status_code == 422

    s = client.get(f"{B}/books/{bid}/summary?month=2027-03", headers=hp).json()
    assert (s["income_cents"], s["expense_cents"], s["balance_cents"]) == (320000, 10000, 310000)
    by_name = {c["name"]: c for c in s["categories"]}
    assert by_name["Lebensmittel"]["total_cents"] == 8550
    assert by_name["Ohne Kategorie"]["total_cents"] == 1450
    assert client.get(f"{B}/books/{bid}/summary?month=2027-3", headers=hp).status_code == 422

    entries = client.get(f"{B}/books/{bid}/entries?month=2027-03", headers=hp).json()
    assert [e["booked_on"] for e in entries] == ["2027-03-31", "2027-03-05", "2027-03-01"]
    assert (
        len(client.get(f"{B}/books/{bid}/entries?month=2027-03&q=wochen", headers=hp).json()) == 1
    )

    trend = client.get(f"{B}/books/{bid}/trend?months=3&end=2027-04", headers=hp).json()
    assert trend == [
        {"month": "2027-02", "income_cents": 0, "expense_cents": 0},
        {"month": "2027-03", "income_cents": 320000, "expense_cents": 10000},
        {"month": "2027-04", "income_cents": 0, "expense_cents": 999},
    ]
    # Kategorie löschen: Buchung bleibt, nur ohne Kategorie
    client.delete(f"{B}/categories/{food['id']}", headers=hp)
    s = client.get(f"{B}/books/{bid}/summary?month=2027-03", headers=hp).json()
    assert s["expense_cents"] == 10000
    assert {c["name"]: c["total_cents"] for c in s["categories"]}["Ohne Kategorie"] == 10000


def test_gemeinsame_kosten_und_ausgleich(client, make_user, login):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    oma = make_user("adult", "oma")
    hp, _ = login("papa")
    hm, _ = login("mama")
    book = client.post(
        f"{B}/books",
        headers=hp,
        json={"name": "WG-Kasse", "members": [{"user_id": str(mama.id), "role": "editor"}]},
    ).json()
    bid = book["id"]
    p, m = str(papa.id), str(mama.id)
    # Papa zahlt 60 € für beide, Mama 20 € für beide -> Mama schuldet Papa 20 €
    client.post(
        f"{B}/books/{bid}/entries",
        headers=hp,
        json={
            "kind": "expense",
            "amount_cents": 6000,
            "booked_on": "2027-03-01",
            "paid_by": p,
            "share_ids": [p, m],
        },
    )
    client.post(
        f"{B}/books/{bid}/entries",
        headers=hm,
        json={
            "kind": "expense",
            "amount_cents": 2000,
            "booked_on": "2027-03-02",
            "paid_by": m,
            "share_ids": [p, m],
        },
    )
    s = client.get(f"{B}/books/{bid}/summary?month=2027-03", headers=hp).json()
    assert {b["user_id"]: b["balance_cents"] for b in s["balances"]} == {p: 2000, m: -2000}
    assert s["suggestions"] == [{"from_user": m, "to_user": p, "amount_cents": 2000}]
    assert {x["user_id"]: x["paid_cents"] for x in s["paid_by"]} == {p: 6000, m: 2000}
    # Nur Mitglieder können bezahlen/teilen; Ausgleich braucht genau einen Empfänger
    bad = {
        "kind": "expense",
        "amount_cents": 100,
        "booked_on": "2027-03-03",
        "paid_by": p,
        "share_ids": [str(oma.id)],
    }
    assert client.post(f"{B}/books/{bid}/entries", headers=hp, json=bad).status_code == 422
    bad = {
        "kind": "settlement",
        "amount_cents": 2000,
        "booked_on": "2027-03-03",
        "paid_by": m,
        "share_ids": [m],
    }
    assert client.post(f"{B}/books/{bid}/entries", headers=hm, json=bad).status_code == 422
    # Mama gleicht aus: Ausgleich zählt nicht als Ausgabe
    r = client.post(
        f"{B}/books/{bid}/entries",
        headers=hm,
        json={
            "kind": "settlement",
            "amount_cents": 2000,
            "booked_on": "2027-03-04",
            "paid_by": m,
            "share_ids": [p],
        },
    )
    assert r.status_code == 201
    s = client.get(f"{B}/books/{bid}/summary?month=2027-03", headers=hp).json()
    assert s["balances"] == [] and s["suggestions"] == []
    assert s["expense_cents"] == 8000


def test_budgetgrenze_warnt_ohne_betraege_einmal_je_schwelle(client, make_user, login):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    hp, _ = login("papa")
    hm, _ = login("mama")
    book = client.post(
        f"{B}/books",
        headers=hp,
        json={"name": "Haushalt", "members": [{"user_id": str(mama.id), "role": "viewer"}]},
    ).json()
    bid = book["id"]
    food = _cat(client, hp, bid, "Lebensmittel")
    r = client.patch(
        f"{B}/categories/{food['id']}", headers=hp, json={"monthly_limit_cents": 50000}
    )
    assert r.json()["monthly_limit_cents"] == 50000
    assert (
        client.patch(
            f"{B}/categories/{_cat(client, hp, bid, 'Gehalt')['id']}",
            headers=hp,
            json={"monthly_limit_cents": 100},
        ).status_code
        == 422
    )
    today = svc.berlin_today()
    post = lambda cents, day=today: client.post(  # noqa: E731
        f"{B}/books/{bid}/entries",
        headers=hp,
        json={
            "kind": "expense",
            "amount_cents": cents,
            "category_id": food["id"],
            "booked_on": day.isoformat(),
        },
    )
    post(30000)
    titles = lambda h: [n["title"] for n in client.get("/api/v1/notifications", headers=h).json()]  # noqa: E731
    assert titles(hm) == []
    post(10000)  # 80 %
    assert titles(hm) == ["Budget „Lebensmittel“: 80 % erreicht"]
    post(100)  # weiterhin über 80 % -> keine zweite Meldung
    assert len(titles(hm)) == 1
    post(20000)  # über 100 %
    assert titles(hm)[0] == "Budget „Lebensmittel“: 100 % überschritten"
    notes = client.get("/api/v1/notifications", headers=hm).json()
    assert all(
        "€" not in (n["body"] or "") and "€" not in n["title"] for n in notes
    )  # keine Beträge
    assert len(titles(hp)) == 2  # auch die buchende Person wird gewarnt
    # Nachträge für Vormonate lösen keine Meldung aus
    old = svc.add_months(svc.month_start(today), -1)
    post(99999, old)
    assert len(titles(hm)) == 2
    s = client.get(f"{B}/books/{bid}/summary", headers=hm).json()
    assert next(c for c in s["categories"] if c["name"] == "Lebensmittel")["percent"] == 120
    assert papa


def test_dauerauftraege_buchen_faellige_monate(client, make_user, login, db):
    make_user("adult", "papa")
    hp, _ = login("papa")
    bid = client.post(f"{B}/books", headers=hp, json={"name": "Haushalt"}).json()["id"]
    wohnen = _cat(client, hp, bid, "Wohnen")
    this = _this_month()
    start = svc.add_months(this, -2)
    r = client.post(
        f"{B}/books/{bid}/recurring",
        headers=hp,
        json={
            "kind": "expense",
            "amount_cents": 95000,
            "category_id": wohnen["id"],
            "note": "Miete",
            "day_of_month": 1,
            "start_on": start.isoformat(),
        },
    )
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    # Drei Monate (vorletzter, letzter, dieser – der 1. ist schon vorbei) sofort gebucht
    assert r.json()["last_booked_month"] == this.isoformat()
    months = [svc.add_months(start, i).strftime("%Y-%m") for i in range(3)]
    for m in months:
        e = client.get(f"{B}/books/{bid}/entries?month={m}", headers=hp).json()
        assert [(x["amount_cents"], x["note"], x["recurring"]) for x in e] == [
            (95000, "Miete", True)
        ]
    # Worker bucht nichts doppelt
    assert svc.book_recurring(db, svc.berlin_today()) == 0
    # Nächster Monat: der Worker bucht genau einmal
    next_month = svc.add_months(this, 1)
    assert svc.book_recurring(db, next_month + timedelta(days=3)) == 1
    db.commit()
    assert (
        len(
            client.get(
                f"{B}/books/{bid}/entries?month={next_month.strftime('%Y-%m')}", headers=hp
            ).json()
        )
        == 1
    )
    # Stichtag 31 im Februar -> letzter Tag
    r = client.post(
        f"{B}/books/{bid}/recurring",
        headers=hp,
        json={
            "kind": "income",
            "amount_cents": 25000,
            "note": "Kindergeld",
            "day_of_month": 31,
            "start_on": "2028-02-01",
            "end_on": "2028-02-29",
        },
    ).json()
    rent_months = 0
    m = svc.add_months(next_month, 1)
    while m <= date(2028, 4, 1):
        rent_months += 1
        m = svc.add_months(m, 1)
    # Kindergeld nur Februar 2028 (Ende 29.02.) + alle noch offenen Mietmonate bis April 2028
    assert svc.book_recurring(db, date(2028, 4, 15)) == 1 + rent_months
    db.commit()
    feb = client.get(f"{B}/books/{bid}/entries?month=2028-02", headers=hp).json()
    assert ("2028-02-29", 25000) in [(x["booked_on"], x["amount_cents"]) for x in feb]
    # Löschen beendet den Auftrag, gebuchte Monate bleiben
    client.delete(f"{B}/recurring/{rid}", headers=hp)
    assert len(client.get(f"{B}/books/{bid}/entries?month={months[0]}", headers=hp).json()) == 1
    assert r["active"] is True


def test_csv_export_fuer_excel_und_protokolliert(client, make_user, login, db):
    papa = make_user("adult", "papa")
    hp, _ = login("papa")
    bid = client.post(f"{B}/books", headers=hp, json={"name": "Haus & Hof"}).json()["id"]
    food = _cat(client, hp, bid, "Lebensmittel")
    client.post(
        f"{B}/books/{bid}/entries",
        headers=hp,
        json={
            "kind": "expense",
            "amount_cents": 4299,
            "category_id": food["id"],
            "booked_on": "2027-03-05",
            "note": '=HYPERLINK("x")',
            "paid_by": str(papa.id),
        },
    )
    client.post(
        f"{B}/books/{bid}/entries",
        headers=hp,
        json={"kind": "income", "amount_cents": 100000, "booked_on": "2027-03-01"},
    )
    r = client.get(f"{B}/books/{bid}/export.csv?year=2027&month=3", headers=hp)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert 'filename="Haus___Hof_2027-03.csv"' in r.headers["content-disposition"]
    assert r.headers["cache-control"] == "no-store"
    text = r.content.decode("utf-8")
    assert text.startswith("﻿")
    lines = text.lstrip("﻿").strip().split("\r\n")
    assert lines[0] == "Datum;Art;Betrag (EUR);Kategorie;Notiz;Bezahlt von;Geteilt mit"
    assert lines[1] == "01.03.2027;Einnahme;1000,00;;;;"
    assert lines[2].startswith(
        "05.03.2027;Ausgabe;-42,99;Lebensmittel;\"'=HYPERLINK"
    )  # Formel entschärft (Apostroph vor dem =)
    assert lines[2].endswith(";Papa Test;")
    assert len(_events(db, "budget_exported")) == 1
