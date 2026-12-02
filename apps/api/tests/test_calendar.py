"""Familienkalender: Termine, Sichtbarkeit, Wiederholungen, Rechte, Benachrichtigungen."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.timeutil import BERLIN

pytestmark = pytest.mark.integration


def b(*args) -> str:
    return datetime(*args, tzinfo=BERLIN).isoformat()


def _notes(db, user_id, type_=None):
    from app.modules.notifications.models import Notification

    db.expire_all()
    stmt = select(Notification).where(Notification.user_id == user_id)
    if type_:
        stmt = stmt.where(Notification.type == type_)
    return list(db.scalars(stmt))


def _event(**over):
    data = {
        "title": "Elternabend",
        "start_at": b(2026, 12, 9, 19, 0),
        "end_at": b(2026, 12, 9, 20, 30),
        "location": "Grundschule",
    }
    data.update(over)
    return data


def test_gemeinsamer_termin_benachrichtigt_die_familie(client, make_user, login, db):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    mia = make_user("child", "mia")
    h, _ = login("papa")
    r = client.post("/api/v1/calendar/events", headers=h, json=_event())
    assert r.status_code == 201, r.text
    assert r.json()["participant_ids"] == []
    assert len(_notes(db, mama.id, "event_created")) == 1
    assert len(_notes(db, mia.id, "event_created")) == 1
    assert _notes(db, papa.id) == []  # Ersteller bekommt keine Meldung
    note = _notes(db, mama.id)[0]
    assert note.title == "Neuer Termin: Elternabend"
    assert note.body == "Mi., 09.12. um 19:00 Uhr · Grundschule"


def test_wiederholung_ausnahme_und_filter_meine(client, make_user, login):
    papa = make_user("adult", "papa")
    make_user("child", "mia")
    h, _ = login("papa")
    r = client.post(
        "/api/v1/calendar/events",
        headers=h,
        json=_event(
            title="Schwimmkurs",
            start_at=b(2026, 10, 14, 16, 0),
            end_at=b(2026, 10, 14, 17, 0),
            recurrence="FREQ=WEEKLY;COUNT=6",
            participant_ids=[str(papa.id)],
        ),
    )
    ev = r.json()
    params = {"start": b(2026, 10, 1), "end": b(2026, 12, 1)}
    occ = client.get("/api/v1/calendar/occurrences", headers=h, params=params).json()
    assert len(occ) == 6
    assert {datetime.fromisoformat(o["start_at"]).astimezone(BERLIN).hour for o in occ} == {16}
    # Ein Vorkommen (nach der Zeitumstellung) auslassen
    skip = client.post(
        f"/api/v1/calendar/events/{ev['id']}/skip",
        headers=h,
        json={"occurrence_start": occ[3]["start_at"]},
    )
    assert skip.status_code == 200
    occ2 = client.get("/api/v1/calendar/occurrences", headers=h, params=params).json()
    assert len(occ2) == 5 and occ[3]["start_at"] not in {o["start_at"] for o in occ2}
    mia_h, _ = login("mia")
    assert len(client.get("/api/v1/calendar/occurrences", headers=mia_h, params=params).json()) == 5
    mine = client.get(
        "/api/v1/calendar/occurrences", headers=mia_h, params={**params, "mine": "true"}
    ).json()
    assert mine == []


def test_private_termine_nur_fuer_beteiligte(client, make_user, login, db):
    make_user("admin", "admin")
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    h, _ = login("papa")
    r = client.post(
        "/api/v1/calendar/events",
        headers=h,
        json=_event(title="Arzttermin", is_private=True, participant_ids=[str(mama.id)]),
    )
    ev_id = r.json()["id"]
    params = {"start": b(2026, 12, 1), "end": b(2026, 12, 31)}
    admin_h, _ = login("admin")
    assert client.get("/api/v1/calendar/occurrences", headers=admin_h, params=params).json() == []
    assert client.get(f"/api/v1/calendar/events/{ev_id}", headers=admin_h).status_code == 404
    mama_h, _ = login("mama")
    assert (
        len(client.get("/api/v1/calendar/occurrences", headers=mama_h, params=params).json()) == 1
    )
    assert len(_notes(db, mama.id, "event_created")) == 1
    assert _notes(db, papa.id) == []


def test_rechte_und_eingabepruefung(client, make_user, login):
    make_user("guest", "oma")
    make_user("child", "mia")
    guest, _ = login("oma")
    child, _ = login("mia")
    assert client.post("/api/v1/calendar/events", headers=guest, json=_event()).status_code == 403
    assert client.post("/api/v1/calendar/events", headers=child, json=_event()).status_code == 201
    bad = [
        _event(end_at=b(2026, 12, 9, 18, 0)),
        _event(recurrence="FREQ=HOURLY"),
        _event(participant_ids=["00000000-0000-0000-0000-000000000001"]),
        _event(start_at="2026-12-09T19:00:00"),  # ohne Zeitzone
        _event(reminder_minutes=[-5]),
        _event(title="   "),
    ]
    for payload in bad:
        assert (
            client.post("/api/v1/calendar/events", headers=child, json=payload).status_code == 422
        ), payload
    too_long = {"start": b(2026, 1, 1), "end": b(2028, 1, 1)}
    assert (
        client.get("/api/v1/calendar/occurrences", headers=child, params=too_long).status_code
        == 422
    )
    # Gast darf lesen
    assert (
        client.get(
            "/api/v1/calendar/occurrences",
            headers=guest,
            params={"start": b(2026, 12, 1), "end": b(2026, 12, 31)},
        ).status_code
        == 200
    )


def test_aenderung_benachrichtigt_neue_und_bisherige_teilnehmer(client, make_user, login, db):
    make_user("adult", "papa")
    mama = make_user("adult", "mama")
    mia = make_user("child", "mia")
    h, _ = login("papa")
    ev = client.post(
        "/api/v1/calendar/events", headers=h, json=_event(participant_ids=[str(mama.id)])
    ).json()
    r = client.patch(
        f"/api/v1/calendar/events/{ev['id']}",
        headers=h,
        json={
            "start_at": b(2026, 12, 10, 19, 0),
            "end_at": b(2026, 12, 10, 20, 0),
            "participant_ids": [str(mama.id), str(mia.id)],
        },
    )
    assert r.status_code == 200, r.text
    assert len(_notes(db, mama.id, "event_updated")) == 1
    assert len(_notes(db, mia.id, "event_created")) == 1
    bad = client.patch(
        f"/api/v1/calendar/events/{ev['id']}", headers=h, json={"end_at": b(2026, 12, 1, 0, 0)}
    )
    assert bad.status_code == 422
    assert "Ende" in bad.json()["detail"]
    assert client.delete(f"/api/v1/calendar/events/{ev['id']}", headers=h).status_code == 204
    assert client.get(f"/api/v1/calendar/events/{ev['id']}", headers=h).status_code == 404


def test_ganztaegige_ereignisse_geburtstag_und_urlaub(client, make_user, login):
    make_user("adult", "papa")
    h, _ = login("papa")
    bday = client.post(
        "/api/v1/calendar/events",
        headers=h,
        json=_event(
            title="Geburtstag Mia",
            category="birthday",
            all_day=True,
            start_at=b(2018, 3, 9, 0, 0),
            end_at=b(2018, 3, 10, 0, 0),
            recurrence="FREQ=YEARLY",
            location=None,
        ),
    )
    assert bday.status_code == 201
    vac = client.post(
        "/api/v1/calendar/events",
        headers=h,
        json=_event(
            title="Ostsee",
            category="vacation",
            all_day=True,
            start_at=b(2027, 3, 1, 0, 0),
            end_at=b(2027, 3, 8, 0, 0),
        ),
    )
    assert vac.status_code == 201
    occ = client.get(
        "/api/v1/calendar/occurrences",
        headers=h,
        params={"start": b(2027, 3, 5), "end": b(2027, 3, 12)},
    ).json()
    titles = {o["title"]: o for o in occ}
    assert set(titles) == {"Geburtstag Mia", "Ostsee"}
    assert titles["Geburtstag Mia"]["all_day"] is True
    assert (
        datetime.fromisoformat(titles["Geburtstag Mia"]["start_at"])
        .astimezone(BERLIN)
        .date()
        .isoformat()
        == "2027-03-09"
    )
    assert datetime.now(UTC) - timedelta(days=1) < datetime.now(UTC)  # Sanity
