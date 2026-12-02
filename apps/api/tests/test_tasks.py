"""Aufgaben: Zuweisung, Fälligkeit, Priorität, Wiederholung, Erledigt-Status, Rechte."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.timeutil import BERLIN

pytestmark = pytest.mark.integration


def iso(dt: datetime) -> str:
    return dt.isoformat()


def test_zuweisung_benachrichtigt_zustaendige(client, make_user, login, db):
    from app.modules.notifications.models import Notification

    papa = make_user("adult", "papa")
    mia = make_user("child", "mia")
    h, _ = login("papa")
    due = datetime(2026, 12, 5, 18, 0, tzinfo=BERLIN)
    r = client.post(
        "/api/v1/tasks",
        headers=h,
        json={
            "title": "Zimmer aufräumen",
            "due_at": iso(due),
            "assignee_ids": [str(mia.id), str(papa.id)],
            "priority": "high",
        },
    )
    assert r.status_code == 201, r.text
    notes = list(db.scalars(select(Notification).where(Notification.type == "task_assigned")))
    assert [n.user_id for n in notes] == [mia.id]  # nicht an sich selbst
    assert notes[0].title == "Neue Aufgabe für dich: Zimmer aufräumen"
    assert notes[0].body == "Fällig: Sa., 05.12. um 18:00 Uhr"


def test_liste_sortierung_filter_und_ueberfaellig(client, make_user, login):
    make_user("adult", "papa")
    mia = make_user("child", "mia")
    h, _ = login("papa")
    now = datetime.now(UTC)
    client.post("/api/v1/tasks", headers=h, json={"title": "Ohne Datum", "priority": "high"})
    client.post(
        "/api/v1/tasks", headers=h, json={"title": "Später", "due_at": iso(now + timedelta(days=3))}
    )
    client.post(
        "/api/v1/tasks",
        headers=h,
        json={
            "title": "Überfällig",
            "due_at": iso(now - timedelta(hours=2)),
            "assignee_ids": [str(mia.id)],
        },
    )
    tasks = client.get("/api/v1/tasks", headers=h).json()
    assert [t["title"] for t in tasks] == ["Überfällig", "Später", "Ohne Datum"]
    assert tasks[0]["overdue"] is True and tasks[1]["overdue"] is False
    mia_h, _ = login("mia")
    mine = client.get("/api/v1/tasks", headers=mia_h, params={"mine": "true"}).json()
    assert [t["title"] for t in mine] == ["Überfällig"]


def test_erledigen_und_wieder_oeffnen(client, make_user, login):
    make_user("child", "mia")
    h, _ = login("mia")
    t = client.post("/api/v1/tasks", headers=h, json={"title": "Hausaufgaben"}).json()
    done = client.post(f"/api/v1/tasks/{t['id']}/complete", headers=h).json()
    assert done["status"] == "done" and done["completed_by"] is not None
    assert client.get("/api/v1/tasks", headers=h).json() == []
    assert [
        x["title"] for x in client.get("/api/v1/tasks", headers=h, params={"status": "done"}).json()
    ] == ["Hausaufgaben"]
    again = client.post(f"/api/v1/tasks/{t['id']}/reopen", headers=h).json()
    assert again["status"] == "open" and again["completed_at"] is None


def test_wiederkehrende_aufgabe_rueckt_weiter(client, make_user, login, db):
    from app.modules.tasks.models import TaskCompletion

    make_user("adult", "papa")
    h, _ = login("papa")
    due = datetime.now(UTC).astimezone(BERLIN).replace(
        hour=19, minute=0, second=0, microsecond=0
    ) + timedelta(days=1)
    t = client.post(
        "/api/v1/tasks",
        headers=h,
        json={"title": "Müll rausbringen", "due_at": iso(due), "recurrence": "FREQ=WEEKLY"},
    ).json()
    r = client.post(f"/api/v1/tasks/{t['id']}/complete", headers=h).json()
    assert r["status"] == "open"
    new_due = datetime.fromisoformat(r["due_at"]).astimezone(BERLIN)
    assert new_due == due + timedelta(days=7)
    assert new_due.hour == 19
    db.expire_all()
    assert len(list(db.scalars(select(TaskCompletion)))) == 1
    bad = client.post("/api/v1/tasks", headers=h, json={"title": "x", "recurrence": "FREQ=DAILY"})
    assert bad.status_code == 422


def test_rechte_aufgaben(client, make_user, login):
    make_user("guest", "oma")
    make_user("adult", "papa")
    guest, _ = login("oma")
    papa, _ = login("papa")
    assert client.get("/api/v1/tasks", headers=guest).status_code == 403
    t = client.post("/api/v1/tasks", headers=papa, json={"title": "Test"}).json()
    assert client.post(f"/api/v1/tasks/{t['id']}/complete", headers=guest).status_code == 403
    assert (
        client.patch(f"/api/v1/tasks/{t['id']}", headers=papa, json={"priority": "low"}).json()[
            "priority"
        ]
        == "low"
    )
    assert (
        client.patch(f"/api/v1/tasks/{t['id']}", headers=papa, json={"title": " "}).status_code
        == 422
    )
    assert client.delete(f"/api/v1/tasks/{t['id']}", headers=papa).status_code == 204
