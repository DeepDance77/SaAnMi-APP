"""Benachrichtigungssystem, Geräte, Push-Worker (gegen eine simulierte Expo-Schnittstelle)."""

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select

pytestmark = pytest.mark.integration

TOKEN_A = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]"
TOKEN_B = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]"


class FakeExpo:
    """Simuliert den Expo Push Service. Kein echter Versand – nur für Tests."""

    def __init__(self):
        self.sent: list[dict] = []
        self.ticket_errors: dict[str, str] = {}  # token -> Fehlercode
        self.receipt_errors: dict[str, str] = {}  # ticket -> Fehlercode
        self.fail_http = False
        self._n = 0

    def handler(self, request: httpx.Request) -> httpx.Response:
        if self.fail_http:
            return httpx.Response(503)
        body = json.loads(request.content)
        if request.url.path.endswith("/send"):
            data = []
            for msg in body:
                self.sent.append(msg)
                if msg["to"] in self.ticket_errors:
                    data.append(
                        {
                            "status": "error",
                            "message": "x",
                            "details": {"error": self.ticket_errors[msg["to"]]},
                        }
                    )
                else:
                    self._n += 1
                    data.append({"status": "ok", "id": f"ticket-{self._n}"})
            return httpx.Response(200, json={"data": data})
        receipts = {}
        for tid in body["ids"]:
            if tid in self.receipt_errors:
                receipts[tid] = {"status": "error", "details": {"error": self.receipt_errors[tid]}}
            else:
                receipts[tid] = {"status": "ok"}
        return httpx.Response(200, json={"data": receipts})

    def client(self) -> httpx.Client:
        return httpx.Client(transport=httpx.MockTransport(self.handler))


def _register(client, headers, token=TOKEN_A, platform="android"):
    r = client.post(
        "/api/v1/devices",
        headers=headers,
        json={"platform": platform, "push_token": token, "device_name": "Pixel"},
    )
    assert r.status_code == 201, r.text
    return r.json()


def _deliveries(db):
    from app.modules.notifications.models import NotificationDelivery

    db.expire_all()
    return list(db.scalars(select(NotificationDelivery)))


def test_verlauf_einstellungen_und_deduplizierung(client, make_user, login, db, family):
    from app.modules.notifications.service import notify

    mama = make_user("adult", "mama")
    h, _ = login("mama")
    _register(client, h)
    # Kalender-Push abgeschaltet -> Verlauf ja, Push nein
    client.patch("/api/v1/me", headers=h, json={"notification_settings": {"calendar": False}})
    db.expire_all()
    kwargs = dict(family_id=family.id, recipients=[mama.id], title="T", dedupe_key="k1")
    assert notify(db, type="event_reminder", **kwargs) == 1
    assert notify(db, type="event_reminder", **kwargs) == 0  # gleiche Meldung nur einmal
    assert notify(db, type="task_due", **{**kwargs, "dedupe_key": "k2"}) == 1
    db.commit()
    notes = client.get("/api/v1/notifications", headers=h).json()
    by_type = {n["type"]: n for n in notes}
    assert by_type["event_reminder"]["push"]["status"] == "disabled"
    assert by_type["task_due"]["push"]["status"] == "pending"
    assert client.get("/api/v1/notifications/unread-count", headers=h).json() == {"unread": 2}
    client.post(f"/api/v1/notifications/{by_type['task_due']['id']}/read", headers=h)
    assert client.get("/api/v1/notifications/unread-count", headers=h).json() == {"unread": 1}
    client.post("/api/v1/notifications/read-all", headers=h)
    assert client.get("/api/v1/notifications/unread-count", headers=h).json() == {"unread": 0}
    assert len(_deliveries(db)) == 1


def test_fremde_benachrichtigungen_sind_unsichtbar(client, make_user, login, db, family):
    from app.modules.notifications.service import notify

    mama = make_user("adult", "mama")
    make_user("adult", "papa")
    notify(
        db,
        family_id=family.id,
        recipients=[mama.id],
        type="task_due",
        title="Geheim",
        dedupe_key="x",
    )
    db.commit()
    mama_h, _ = login("mama")
    papa_h, _ = login("papa")
    nid = client.get("/api/v1/notifications", headers=mama_h).json()[0]["id"]
    assert client.get("/api/v1/notifications", headers=papa_h).json() == []
    assert client.post(f"/api/v1/notifications/{nid}/read", headers=papa_h).status_code == 404


def test_geraete_registrierung(client, make_user, login):
    make_user("adult", "mama")
    make_user("adult", "papa")
    mama, _ = login("mama")
    papa, _ = login("papa")
    bad = client.post(
        "/api/v1/devices",
        headers=mama,
        json={"platform": "ios", "push_token": "irgendwas-ungueltiges"},
    )
    assert bad.status_code == 422
    _register(client, mama)
    assert len(client.get("/api/v1/devices", headers=mama).json()) == 1
    _register(client, papa)  # gleiches Gerät, anderer Benutzer -> wird übernommen
    assert client.get("/api/v1/devices", headers=mama).json() == []
    client.post("/api/v1/devices/unregister", headers=papa, json={"push_token": TOKEN_A})
    assert client.get("/api/v1/devices", headers=papa).json()[0]["active"] is False


def test_worker_erinnert_sendet_und_quittiert(client, make_user, login, db):
    from app import worker

    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    papa_h, _ = login("papa")
    mama_h, _ = login("mama")
    _register(client, mama_h, TOKEN_A, "android")
    start = datetime(2026, 12, 9, 18, 0, tzinfo=UTC)
    client.post(
        "/api/v1/calendar/events",
        headers=papa_h,
        json={
            "title": "Zahnarzt",
            "start_at": start.isoformat(),
            "end_at": (start + timedelta(hours=1)).isoformat(),
            "participant_ids": [str(mama.id)],
            "reminder_minutes": [60],
        },
    )
    fake = FakeExpo()
    with fake.client() as http:
        # Vor der Erinnerungszeit: nichts (außer Push für "Neuer Termin")
        r0 = worker.run_once(http, now=start - timedelta(minutes=90))
        assert r0["reminders"] == 0 and r0["sent"] == 1
        # Erinnerungszeitpunkt erreicht (31 Min. später: Quittung für "Neuer Termin" fällig)
        r1 = worker.run_once(http, now=start - timedelta(minutes=59))
        assert r1 == {
            "reminders": 1,
            "shopping": 0,
            "sent": 1,
            "confirmed": 1,
            "locator": 0,
            "budget": 0,
            "chat_expired": 0,
        }
        # Nochmal: keine doppelte Erinnerung
        assert worker.run_once(http, now=start - timedelta(minutes=58))["reminders"] == 0
        reminder_msg = fake.sent[-1]
        assert reminder_msg["to"] == TOKEN_A and reminder_msg["title"] == "Erinnerung: Zahnarzt"
        assert reminder_msg["body"] == "Mi., 09.12. um 19:00 Uhr (in 1 Stunde)"
        # Erinnerung ist erst "an Push-Dienst übergeben", nicht "zugestellt"
        status = {
            n["type"]: n["push"]["status"]
            for n in client.get("/api/v1/notifications", headers=mama_h).json()
        }
        assert status == {
            "event_reminder": "sent_to_provider",
            "event_created": "delivered_to_provider",
        }
        # Vor Ablauf von 15 Minuten keine Quittungsabfrage
        assert worker.run_once(http, now=start - timedelta(minutes=50))["confirmed"] == 0
        # Danach Quittung abholen
        assert worker.run_once(http, now=start - timedelta(minutes=40))["confirmed"] == 1
    notes = client.get("/api/v1/notifications", headers=mama_h).json()
    assert {n["push"]["status"] for n in notes} == {"delivered_to_provider"}
    assert {d.status for d in _deliveries(db)} == {"delivered_to_provider"}
    assert papa.id not in {d.device_id for d in _deliveries(db)}


def test_worker_fehlerbehandlung(client, make_user, login, db, family):
    from app import worker
    from app.modules.notifications.models import Device
    from app.modules.notifications.service import notify

    mama = make_user("adult", "mama")
    h, _ = login("mama")
    _register(client, h, TOKEN_A)
    _register(client, h, TOKEN_B, "ios")
    notify(
        db, family_id=family.id, recipients=[mama.id], type="task_due", title="A", dedupe_key="a"
    )
    db.commit()
    fake = FakeExpo()
    now = datetime.now(UTC)
    with fake.client() as http:
        # Push-Dienst nicht erreichbar -> erneuter Versuch später, kein Fehlstatus
        fake.fail_http = True
        assert worker.run_once(http, now=now)["sent"] == 0
        ds = _deliveries(db)
        assert {d.status for d in ds} == {"queued"} and all(d.attempts == 1 for d in ds)
        assert all(d.next_attempt_at > now for d in ds)
        # Dienst wieder da; ein Gerät ist nicht mehr registriert
        fake.fail_http = False
        fake.ticket_errors[TOKEN_B] = "DeviceNotRegistered"
        later = now + timedelta(minutes=3)
        assert worker.run_once(http, now=later)["sent"] == 1
    statuses = {d.status for d in _deliveries(db)}
    assert statuses == {"sent_to_provider", "failed"}
    db.expire_all()
    dev_b = db.scalar(select(Device).where(Device.push_token == TOKEN_B))
    assert dev_b.disabled_at is not None and dev_b.disabled_reason == "DeviceNotRegistered"
    # Neue Meldungen gehen nur noch an aktive Geräte
    notify(
        db, family_id=family.id, recipients=[mama.id], type="task_due", title="B", dedupe_key="b"
    )
    db.commit()
    assert len(_deliveries(db)) == 3


def test_aufgabe_faellig_und_erinnerung(client, make_user, login, db):
    from app import worker
    from app.modules.notifications.models import Notification

    make_user("adult", "papa")
    mia = make_user("child", "mia")
    h, _ = login("papa")
    due = datetime(2026, 12, 12, 17, 0, tzinfo=UTC)
    client.post(
        "/api/v1/tasks",
        headers=h,
        json={
            "title": "Geschirr",
            "due_at": due.isoformat(),
            "assignee_ids": [str(mia.id)],
            "reminder_minutes": [30],
        },
    )
    fake = FakeExpo()
    with fake.client() as http:
        worker.run_once(http, now=due - timedelta(minutes=29))
        worker.run_once(http, now=due + timedelta(minutes=1))
        worker.run_once(http, now=due + timedelta(minutes=2))
    db.expire_all()
    types = sorted(
        n.type for n in db.scalars(select(Notification).where(Notification.user_id == mia.id))
    )
    assert types == ["task_assigned", "task_due", "task_reminder"]


def test_readiness_zeigt_worker_lebenszeichen(client, db_ready):
    from app import worker

    with FakeExpo().client() as http:
        worker.run_once(http)
    body = client.get("/api/v1/health/ready").json()
    assert body["worker_last_seen"] is not None


def test_worker_gesundheitspruefung(db_ready):
    from app import worker

    with FakeExpo().client() as http:
        worker.run_once(http, now=datetime.now(UTC) - timedelta(minutes=10))
    assert worker.healthcheck() == 1  # Lebenszeichen zu alt
    with FakeExpo().client() as http:
        worker.run_once(http)
    assert worker.healthcheck() == 0
    assert worker.main(["--healthcheck"]) == 0
