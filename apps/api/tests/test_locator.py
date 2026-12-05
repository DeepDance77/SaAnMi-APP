"""Family Locator: Freigabe, Sichtbarkeit, Kinderschutz, Orte, Meldungen, Löschung, Rechte.

Seit 0.12.0 ist die Familienkarte in der App entfernt und serverseitig abgeschaltet
(LOCATOR_ENABLED=false). Diese Tests schalten sie ein und prüfen den ruhenden Server-Teil weiter.
"""

from datetime import UTC, datetime, timedelta

import pytest

from tests.conftest import next_event

pytestmark = pytest.mark.integration

HOME = (52.5200, 13.4050)
WORK = (52.5300, 13.3800)  # rund 2 km entfernt
URL = "/api/v1/location"


@pytest.fixture(autouse=True)
def _familienkarte_eingeschaltet(monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setenv("LOCATOR_ENABLED", "true")
    get_settings.cache_clear()


def north(pos, meters):
    return (pos[0] + meters / 111_320, pos[1])


def pt(pos, at, acc=15, **kw):
    return {
        "latitude": pos[0],
        "longitude": pos[1],
        "accuracy_m": acc,
        "recorded_at": at.isoformat(),
        **kw,
    }


@pytest.fixture
def enable(client, db):
    """Freigabe einschalten und den Freigabebeginn eine Stunde zurückdatieren
    (damit Testmessungen aus der letzten Stunde angenommen werden)."""
    from app.modules.locator.models import LocationSettings

    def _enable(headers, user, **extra):
        r = client.put(f"{URL}/settings", headers=headers, json={"sharing": "on", **extra})
        assert r.status_code == 200, r.text
        db.expire_all()
        s = db.get(LocationSettings, user.id)
        s.sharing_since = datetime.now(UTC) - timedelta(hours=1)
        db.commit()
        return r.json()

    return _enable


def send(client, headers, *points):
    r = client.post(f"{URL}/updates", headers=headers, json={"points": list(points)})
    assert r.status_code == 200, r.text
    return r.json()


def members(client, headers):
    return {m["user_id"]: m for m in client.get(f"{URL}/family", headers=headers).json()}


def test_freigabe_bewusst_einschalten_pausieren_beenden(client, make_user, login, enable):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    hp, _ = login("papa")
    hm, _ = login("mama")
    now = datetime.now(UTC)

    s = client.get(f"{URL}/settings", headers=hp).json()
    assert s["sharing"] == "off"  # Standard: aus
    # Ohne Freigabe nimmt der Server keine Standorte an
    r = client.post(f"{URL}/updates", headers=hp, json={"points": [pt(HOME, now)]})
    assert r.status_code == 409

    enable(hp, papa)
    res = send(client, hp, pt(HOME, now, speed_mps=0.0))
    assert res["accepted"] == 1
    view = members(client, hm)[str(papa.id)]
    assert view["status"] == "on"
    loc = view["location"]
    assert loc["latitude"] == pytest.approx(HOME[0]) and loc["accuracy_m"] == 15
    assert loc["source"] == "gps" and loc["simulated"] is False and loc["stale"] is False
    assert loc["motion"] == "stationary"
    assert members(client, hp)[str(mama.id)]["status"] == "not_shared"

    # Pausieren: andere sehen nichts mehr, das Gerät soll nicht mehr senden
    until = (now + timedelta(hours=1)).isoformat()
    r = client.put(f"{URL}/settings", headers=hp, json={"sharing": "paused", "paused_until": until})
    assert r.json()["sharing"] == "paused"
    assert members(client, hm)[str(papa.id)] == {
        "user_id": str(papa.id),
        "status": "not_shared",
        "location": None,
        "at_place": None,
    }
    assert members(client, hp)[str(papa.id)]["status"] == "paused"  # man sieht den eigenen Zustand
    assert (
        client.post(f"{URL}/updates", headers=hp, json={"points": [pt(HOME, now)]}).status_code
        == 409
    )

    # Weiter teilen, dann beenden: letzter Standort wird gelöscht
    client.put(f"{URL}/settings", headers=hp, json={"sharing": "on"})
    assert members(client, hm)[str(papa.id)]["location"] is not None
    client.put(f"{URL}/settings", headers=hp, json={"sharing": "off"})
    client.put(f"{URL}/settings", headers=hp, json={"sharing": "on"})
    assert members(client, hm)[str(papa.id)]["location"] is None


def test_veraltete_und_simulierte_standorte_sind_gekennzeichnet(client, make_user, login, enable):
    papa = make_user("adult", "papa")
    make_user("adult", "mama")
    hp, _ = login("papa")
    hm, _ = login("mama")
    enable(hp, papa)
    now = datetime.now(UTC)
    send(client, hp, pt(HOME, now - timedelta(minutes=45)))
    loc = members(client, hm)[str(papa.id)]["location"]
    assert loc["stale"] is True and loc["age_seconds"] >= 45 * 60
    # Android meldet „mocked“: wird als Simulation gespeichert, nie als echtes GPS
    send(client, hp, pt(HOME, now, source="gps", mocked=True))
    loc = members(client, hm)[str(papa.id)]["location"]
    assert loc["source"] == "simulated" and loc["simulated"] is True and loc["stale"] is False


def test_ausgewaehlte_betrachter_und_befristung(client, make_user, login, enable, db):
    papa = make_user("adult", "papa")
    mama = make_user("adult", "mama")
    make_user("adult", "oma")
    hp, _ = login("papa")
    hm, _ = login("mama")
    ho, _ = login("oma")
    enable(
        hp,
        papa,
        visibility="selected",
        viewers=[{"user_id": str(mama.id)}],
    )
    send(client, hp, pt(HOME, datetime.now(UTC)))
    assert members(client, hm)[str(papa.id)]["location"] is not None
    assert members(client, ho)[str(papa.id)]["location"] is None

    # Zeitlich begrenzte Freigabe für einen Betrachter
    soon = datetime.now(UTC) + timedelta(seconds=1)
    client.put(
        f"{URL}/settings",
        headers=hp,
        json={"viewers": [{"user_id": str(mama.id), "expires_at": soon.isoformat()}]},
    )
    from app.modules.locator.models import LocationShare

    db.expire_all()
    share = db.get(LocationShare, (papa.id, mama.id))
    share.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db.commit()
    assert members(client, hm)[str(papa.id)]["location"] is None


def test_befristete_freigabe_endet_automatisch(client, make_user, login, enable, db):
    from app.modules.locator import service
    from app.modules.locator.models import LocationSettings, LocationUpdate

    papa = make_user("adult", "papa")
    make_user("adult", "mama")
    hp, _ = login("papa")
    hm, _ = login("mama")
    until = datetime.now(UTC) + timedelta(hours=2)
    s = enable(hp, papa, sharing_until=until.isoformat())
    assert s["sharing_until"] is not None
    send(client, hp, pt(HOME, datetime.now(UTC)))
    # Zeit vorstellen: Worker zieht den Ablauf nach und löscht den letzten Standort
    later = until + timedelta(minutes=1)
    db.expire_all()
    assert service.normalize_settings(db, later) == 1
    db.commit()
    assert db.get(LocationSettings, papa.id).sharing == "off"
    assert db.get(LocationUpdate, papa.id) is None
    assert members(client, hm)[str(papa.id)]["status"] == "not_shared"


def test_kinderkonto_braucht_zustimmung_und_eltern_sehen_status(client, make_user, login):
    make_user("admin", "andreas")
    mia = make_user("child", "mia")
    make_user("adult", "tante")
    ha, _ = login("andreas")
    hk, _ = login("mia")
    ht, _ = login("tante")

    s = client.get(f"{URL}/settings", headers=hk).json()
    assert s["consent_required"] is True
    r = client.put(f"{URL}/settings", headers=hk, json={"sharing": "on"})
    assert r.status_code == 409 and "Elternteil" in r.json()["detail"]
    # Nur Verwaltung (Eltern) darf zustimmen
    assert (
        client.put(f"{URL}/consent/{mia.id}", headers=ht, json={"consent": True}).status_code == 403
    )
    r = client.put(f"{URL}/consent/{mia.id}", headers=ha, json={"consent": True})
    assert r.status_code == 200 and r.json()["consent_required"] is False
    # Zustimmung schaltet NICHT ein – das Kind entscheidet auf seinem Gerät
    assert r.json()["sharing"] == "off"
    assert members(client, ha)[str(mia.id)]["status"] == "off"  # Eltern sehen den Zustand

    # Kind teilt nur mit Mama (ausgewählt) – Eltern (Admins) sehen trotzdem
    client.put(
        f"{URL}/settings",
        headers=hk,
        json={"sharing": "on", "visibility": "selected", "viewers": []},
    )
    send(client, hk, pt(HOME, datetime.now(UTC)))
    assert members(client, ha)[str(mia.id)]["location"] is not None
    assert members(client, ht)[str(mia.id)]["location"] is None
    # Zustimmung widerrufen: Freigabe endet sofort
    client.put(f"{URL}/consent/{mia.id}", headers=ha, json={"consent": False})
    assert members(client, ha)[str(mia.id)]["status"] == "off"
    assert (
        client.post(
            f"{URL}/updates", headers=hk, json={"points": [pt(HOME, datetime.now(UTC))]}
        ).status_code
        == 409
    )


def _setup_work(client, hp, papa, recipients_arrival, recipients_departure, **rule):
    place = client.post(
        f"{URL}/places",
        headers=hp,
        json={
            "name": "Arbeitsstelle Andreas",
            "category": "work",
            "latitude": WORK[0],
            "longitude": WORK[1],
            "radius_m": 150,
        },
    )
    assert place.status_code == 201, place.text
    pid = place.json()["id"]
    r = client.put(
        f"{URL}/places/{pid}/rules/{papa.id}",
        headers=hp,
        json={
            "arrival_recipient_ids": [str(u.id) for u in recipients_arrival],
            "departure_recipient_ids": [str(u.id) for u in recipients_departure],
            **rule,
        },
    )
    assert r.status_code == 200, r.text
    return pid


def _titles(client, headers):
    return [n["title"] for n in client.get("/api/v1/notifications", headers=headers).json()]


def test_ankunft_und_abfahrt_mit_individuellen_empfaengern(client, make_user, login, enable):
    papa = make_user("adult", "andreas")
    sabrina = make_user("adult", "sabrina")
    mia = make_user("child", "mia")
    hp, _ = login("andreas")
    hs, _ = login("sabrina")
    hm, _ = login("mia")
    pid = _setup_work(client, hp, papa, [sabrina, mia], [sabrina])
    enable(hp, papa)
    t = datetime.now(UTC) - timedelta(minutes=30)

    # Unterwegs, dann zwei genaue Messungen im Ort -> genau eine Ankunft
    send(client, hp, pt(north(WORK, 1500), t))
    res = send(
        client,
        hp,
        pt(north(WORK, 40), t + timedelta(minutes=10)),
        pt(north(WORK, 30), t + timedelta(minutes=11)),
    )
    assert [e["kind"] for e in res["events"]] == ["arrival"]
    assert res["events"][0]["text"] == "Andreas ist an der Arbeitsstelle angekommen."
    assert res["events"][0]["notification_status"] == "sent:2"
    # Erneut gesendete / weitere Messungen im Ort: keine doppelte Meldung
    res = send(client, hp, pt(north(WORK, 20), t + timedelta(minutes=12)))
    assert res["events"] == []
    assert _titles(client, hs) == ["Andreas ist an der Arbeitsstelle angekommen."]
    assert _titles(client, hm) == ["Andreas ist an der Arbeitsstelle angekommen."]
    assert members(client, hs)[str(papa.id)]["at_place"] == "Arbeitsstelle Andreas"

    # Abfahrt: nur Sabrina bekommt sie
    res = send(
        client,
        hp,
        pt(north(WORK, 600), t + timedelta(minutes=20)),
        pt(north(WORK, 900), t + timedelta(minutes=21)),
    )
    assert [e["kind"] for e in res["events"]] == ["departure"]
    assert _titles(client, hs)[0] == "Andreas hat die Arbeitsstelle verlassen."
    assert len(_titles(client, hm)) == 1
    events = client.get(f"{URL}/events", headers=hs).json()
    assert [e["kind"] for e in events] == ["departure", "arrival"]
    # Mia hat nur die Ankunft erhalten und sieht nur diese
    assert [e["kind"] for e in client.get(f"{URL}/events", headers=hm).json()] == ["arrival"]
    place = client.get(f"{URL}/places/{pid}", headers=hp).json()
    assert place["rules"][0]["state"] == "outside"


def test_ungenaue_messungen_erzeugen_keine_ankunft(client, make_user, login, enable):
    papa = make_user("adult", "andreas")
    sabrina = make_user("adult", "sabrina")
    hp, _ = login("andreas")
    hs, _ = login("sabrina")
    _setup_work(client, hp, papa, [sabrina], [sabrina])
    enable(hp, papa)
    t = datetime.now(UTC) - timedelta(minutes=30)
    send(client, hp, pt(north(WORK, 1500), t))
    res = send(
        client,
        hp,
        *[pt(WORK, t + timedelta(minutes=i), acc=400) for i in range(1, 6)],
    )
    assert res["events"] == []
    assert _titles(client, hs) == []


def test_gps_sprung_wird_verworfen(client, make_user, login, enable):
    papa = make_user("adult", "andreas")
    hp, _ = login("andreas")
    enable(hp, papa)
    t = datetime.now(UTC) - timedelta(minutes=10)
    send(client, hp, pt(HOME, t))
    res = send(client, hp, pt(north(HOME, 20_000), t + timedelta(seconds=30)))
    assert res["accepted"] == 0 and res["rejected"][0]["reason"] == "gps_sprung"
    loc = members(client, hp)[str(papa.id)]["location"]
    assert loc["latitude"] == pytest.approx(HOME[0])


def test_ruhezeit_nur_ankunft_und_simulation(client, make_user, login, enable):
    papa = make_user("adult", "andreas")
    sabrina = make_user("adult", "sabrina")
    hp, _ = login("andreas")
    hs, _ = login("sabrina")
    # Ruhezeit rund um die aktuelle Uhrzeit (deutsche Zeit) -> Ereignis, aber keine Meldung
    from app.core.timeutil import BERLIN

    local = datetime.now(UTC).astimezone(BERLIN)
    start = (local - timedelta(hours=2)).strftime("%H:%M")
    end = (local + timedelta(hours=2)).strftime("%H:%M")
    _setup_work(
        client,
        hp,
        papa,
        [sabrina],
        [sabrina],
        notify_departure=False,
        quiet_start=start,
        quiet_end=end,
    )
    enable(hp, papa)
    t = datetime.now(UTC) - timedelta(minutes=30)
    send(client, hp, pt(north(WORK, 1500), t))
    res = send(
        client,
        hp,
        pt(WORK, t + timedelta(minutes=5)),
        pt(WORK, t + timedelta(minutes=6)),
    )
    assert res["events"][0]["notification_status"] == "quiet_hours"
    assert _titles(client, hs) == []


def test_simulierte_ankunft_ist_als_simulation_erkennbar(client, make_user, login, enable):
    papa = make_user("adult", "andreas")
    sabrina = make_user("adult", "sabrina")
    hp, _ = login("andreas")
    hs, _ = login("sabrina")
    _setup_work(client, hp, papa, [sabrina], [sabrina])
    enable(hp, papa)
    t = datetime.now(UTC) - timedelta(minutes=30)
    sim = {"source": "simulated"}
    send(client, hp, pt(north(WORK, 1500), t, **sim))
    res = send(
        client,
        hp,
        pt(WORK, t + timedelta(minutes=5), **sim),
        pt(WORK, t + timedelta(minutes=6), **sim),
    )
    assert res["events"][0]["simulated"] is True
    assert _titles(client, hs) == ["[Simulation] Andreas ist an der Arbeitsstelle angekommen."]


def test_regeln_legt_die_person_selbst_fest_und_orte_rechte(client, make_user, login):
    papa = make_user("admin", "andreas")
    make_user("adult", "sabrina")
    mia = make_user("child", "mia")
    make_user("guest", "gast")
    hp, _ = login("andreas")
    hs, _ = login("sabrina")
    hm, _ = login("mia")
    hg, _ = login("gast")
    place = client.post(
        f"{URL}/places",
        headers=hs,
        json={"name": "Zuhause", "category": "home", "latitude": HOME[0], "longitude": HOME[1]},
    ).json()
    assert place["radius_m"] == 150 and place["can_edit"] is True
    rule = {"arrival_recipient_ids": [str(papa.id)]}
    # Sabrina darf keine Regeln für Andreas setzen
    assert (
        client.put(f"{URL}/places/{place['id']}/rules/{papa.id}", headers=hs, json=rule).status_code
        == 403
    )
    # Eltern (Admin) dürfen Regeln für das Kind setzen
    assert (
        client.put(f"{URL}/places/{place['id']}/rules/{mia.id}", headers=hp, json=rule).status_code
        == 200
    )
    # Kinder dürfen Orte nur lesen
    assert (
        client.post(
            f"{URL}/places", headers=hm, json={"name": "X", "latitude": 1, "longitude": 1}
        ).status_code
        == 403
    )
    # Gäste haben keinen Zugriff auf den Family Locator
    assert client.get(f"{URL}/family", headers=hg).status_code == 403
    assert client.get(f"{URL}/places", headers=hg).status_code == 403
    # Ungültiger Radius und unbekannte Kategorie werden abgelehnt
    bad = {"name": "X", "latitude": 1, "longitude": 1}
    assert client.post(f"{URL}/places", headers=hs, json={**bad, "radius_m": 10}).status_code == 422
    assert (
        client.post(f"{URL}/places", headers=hs, json={**bad, "category": "bar"}).status_code == 422
    )
    # Bearbeiten: Ersteller oder Verwaltung; Deaktivieren und Löschen
    r = client.patch(
        f"{URL}/places/{place['id']}", headers=hs, json={"radius_m": 300, "active": False}
    )
    assert r.json()["radius_m"] == 300 and r.json()["active"] is False
    assert client.delete(f"{URL}/places/{place['id']}", headers=hp).status_code == 204
    assert client.get(f"{URL}/places/{place['id']}", headers=hs).status_code == 404


def test_familien_sind_getrennt(client, make_user, login, db, enable):
    from app.modules.users import service as users

    other = users.create_family(db, "Andere Familie")
    db.commit()
    papa = make_user("adult", "papa")
    make_user("adult", "fremd", family_id=other.id)
    hp, _ = login("papa")
    hf, _ = login("fremd")
    enable(hp, papa)
    send(client, hp, pt(HOME, datetime.now(UTC)))
    assert str(papa.id) not in members(client, hf)
    place = client.post(
        f"{URL}/places", headers=hp, json={"name": "Zuhause", "latitude": 1, "longitude": 1}
    ).json()
    assert client.get(f"{URL}/places/{place['id']}", headers=hf).status_code == 404
    r = client.put(
        f"{URL}/settings", headers=hp, json={"viewers": [{"user_id": str(users_id(db, "fremd"))}]}
    )
    assert r.status_code == 422


def users_id(db, username):
    from sqlalchemy import select

    from app.modules.users.models import User

    return db.scalar(select(User.id).where(User.username == username))


def test_verlauf_ausgeduennt_loeschbar_und_mit_frist(client, make_user, login, enable, db):
    from app.modules.locator import service

    papa = make_user("adult", "papa")
    hp, _ = login("papa")
    enable(hp, papa, history_enabled=True, history_retention_days=1)
    t = datetime.now(UTC) - timedelta(minutes=50)
    # 6 Messungen am selben Ort innerhalb von 50 Sekunden -> nur ein Verlaufspunkt
    send(client, hp, *[pt(HOME, t + timedelta(seconds=10 * i)) for i in range(6)])
    assert len(client.get(f"{URL}/history", headers=hp).json()) == 1
    send(client, hp, pt(north(HOME, 200), t + timedelta(minutes=5)))
    assert len(client.get(f"{URL}/history", headers=hp).json()) == 2
    # Frist abgelaufen -> Worker löscht
    db.expire_all()
    assert service.purge_history(db, datetime.now(UTC) + timedelta(days=2)) == 2
    db.commit()
    assert client.get(f"{URL}/history", headers=hp).json() == []
    send(client, hp, pt(north(HOME, 400), t + timedelta(minutes=10)))
    assert client.delete(f"{URL}/history", headers=hp).status_code == 204
    assert client.get(f"{URL}/history", headers=hp).json() == []


def test_alle_standortdaten_loeschen(client, make_user, login, enable):
    papa = make_user("adult", "andreas")
    sabrina = make_user("adult", "sabrina")
    hp, _ = login("andreas")
    hs, _ = login("sabrina")
    _setup_work(client, hp, papa, [sabrina], [sabrina])
    enable(hp, papa, history_enabled=True)
    t = datetime.now(UTC) - timedelta(minutes=30)
    send(client, hp, pt(north(WORK, 1500), t))
    send(client, hp, pt(WORK, t + timedelta(minutes=5)), pt(WORK, t + timedelta(minutes=6)))
    assert len(_titles(client, hs)) == 1
    r = client.delete(f"{URL}/data", headers=hp)
    assert r.status_code == 200
    assert r.json()["deleted"]["events"] == 1 and r.json()["deleted"]["notifications"] == 1
    assert client.get(f"{URL}/history", headers=hp).json() == []
    assert client.get(f"{URL}/events", headers=hs).json() == []
    assert _titles(client, hs) == []
    assert members(client, hs)[str(papa.id)]["location"] is None


def test_push_fuer_ortsmeldung_wird_vorgemerkt(client, make_user, login, enable, db):
    from app.modules.notifications.models import NotificationDelivery

    papa = make_user("adult", "andreas")
    sabrina = make_user("adult", "sabrina")
    hp, _ = login("andreas")
    hs, _ = login("sabrina")
    client.post(
        "/api/v1/devices",
        headers=hs,
        json={
            "platform": "android",
            "push_token": "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]",
            "device_name": "Pixel",
        },
    )
    _setup_work(client, hp, papa, [sabrina], [sabrina])
    enable(hp, papa)
    t = datetime.now(UTC) - timedelta(minutes=30)
    send(client, hp, pt(north(WORK, 1500), t))
    send(client, hp, pt(WORK, t + timedelta(minutes=5)), pt(WORK, t + timedelta(minutes=6)))
    db.expire_all()
    deliveries = db.query(NotificationDelivery).all()
    assert len(deliveries) == 1 and deliveries[0].status == "queued"


def test_echtzeit_nur_an_berechtigte(client, make_user, login, enable):
    papa = make_user("adult", "papa")
    make_user("adult", "mama")
    make_user("adult", "oma")
    hp, _ = login("papa")
    _, mama = login("mama")
    _, oma = login("oma")
    enable(
        hp, papa, visibility="selected", viewers=[{"user_id": str(users_id_by(client, hp, "Mama"))}]
    )
    with (
        client.websocket_connect("/api/v1/ws") as ws_mama,
        client.websocket_connect("/api/v1/ws") as ws_oma,
    ):
        ws_mama.send_json({"type": "auth", "token": mama["access_token"]})
        ws_oma.send_json({"type": "auth", "token": oma["access_token"]})
        assert ws_mama.receive_json()["type"] == "welcome"
        assert ws_oma.receive_json()["type"] == "welcome"
        send(client, hp, pt(HOME, datetime.now(UTC)))
        event = next_event(ws_mama)
        assert event == {"type": "location", "user_id": str(papa.id)}  # ohne Koordinaten
        ws_oma.send_text("ping")
        assert next_event(ws_oma) == {"type": "pong"}  # Oma bekam kein Standortereignis


def users_id_by(client, headers, first_name):
    users = client.get("/api/v1/users", headers=headers).json()
    return next(u["id"] for u in users if u["first_name"] == first_name)


def test_adresssuche_zwischengespeichert_und_fehlertolerant(client, make_user, login, monkeypatch):
    from app.modules.locator import router

    make_user("adult", "papa")
    hp, _ = login("papa")
    calls = []

    def fake(url, q, ua):
        calls.append((q, ua))
        return [{"display_name": "Alexanderplatz, Berlin", "lat": "52.5219", "lon": "13.4132"}]

    monkeypatch.setattr(router, "_geocode_http", fake)
    monkeypatch.setattr(router, "_geo_last", 0.0)
    router._geo_cache.clear()
    r = client.get(f"{URL}/geocode", headers=hp, params={"q": "Alexanderplatz Berlin"})
    assert r.status_code == 200
    assert r.json() == [
        {"label": "Alexanderplatz, Berlin", "latitude": 52.5219, "longitude": 13.4132}
    ]
    client.get(f"{URL}/geocode", headers=hp, params={"q": "  alexanderplatz   berlin "})
    assert len(calls) == 1  # aus dem Zwischenspeicher
    assert "SaAnMi" in calls[0][1]  # eigene Kennung laut Nutzungsrichtlinie

    def broken(url, q, ua):
        import httpx

        raise httpx.ConnectError("offline")

    monkeypatch.setattr(router, "_geocode_http", broken)
    r = client.get(f"{URL}/geocode", headers=hp, params={"q": "Marienplatz"})
    assert r.status_code == 502 and "nicht erreichbar" in r.json()["detail"]


def test_messungen_von_vor_der_freigabe_werden_nicht_uebernommen(client, make_user, login):
    make_user("adult", "papa")
    hp, _ = login("papa")
    client.put(f"{URL}/settings", headers=hp, json={"sharing": "on"})
    now = datetime.now(UTC)
    res = send(
        client,
        hp,
        pt(HOME, now - timedelta(minutes=30)),  # vor dem Einschalten gemessen
        pt(HOME, now - timedelta(seconds=40)),  # zwischengespeicherte Messung: noch aktuell
    )
    assert res["rejected"] == [{"index": 0, "reason": "vor_freigabe"}], res
    assert res["accepted"] == 1


def test_pausieren_meldet_auch_bisherigen_betrachtern(client, make_user, login, enable):
    papa = make_user("adult", "papa")
    make_user("adult", "mama")
    hp, _ = login("papa")
    _, mama = login("mama")
    enable(hp, papa)
    send(client, hp, pt(HOME, datetime.now(UTC)))
    with client.websocket_connect("/api/v1/ws") as ws:
        ws.send_json({"type": "auth", "token": mama["access_token"]})
        assert ws.receive_json()["type"] == "welcome"
        client.put(f"{URL}/settings", headers=hp, json={"sharing": "paused"})
        # Mama darf den Standort jetzt nicht mehr sehen, erfährt aber sofort davon
        assert ws.receive_json() == {"type": "location", "user_id": str(papa.id)}


def test_iphone_kurzbefehl_ankunft_abfahrt(client, make_user, login, enable, db):
    papa = make_user("adult", "andreas")
    sabrina = make_user("adult", "sabrina")
    make_user("adult", "oma")
    hp, _ = login("andreas")
    hs, _ = login("sabrina")
    ho, _ = login("oma")
    pid = _setup_work(client, hp, papa, [sabrina], [sabrina])
    # Nur die Person selbst (bzw. Eltern für Kinder) erzeugt den Link
    assert (
        client.post(f"{URL}/places/{pid}/rules/{papa.id}/shortcut", headers=ho).status_code == 403
    )
    r = client.post(f"{URL}/places/{pid}/rules/{papa.id}/shortcut", headers=hp)
    assert r.status_code == 200
    arrive, leave = r.json()["arrive_path"], r.json()["leave_path"]
    token = arrive.split("/")[-2]
    # In der Datenbank steht nur der Hash
    from app.modules.locator.models import PlaceRule

    db.expire_all()
    rule = db.get(PlaceRule, (__import__("uuid").UUID(pid), papa.id))
    assert rule.shortcut_token_hash and token not in rule.shortcut_token_hash
    assert client.get(f"{URL}/places/{pid}", headers=hp).json()["rules"][0]["has_shortcut"] is True

    # Ohne aktive Freigabe: ehrlich keine Meldung
    r = client.post(arrive)
    assert r.status_code == 409 and "keine Meldung" in r.json()["detail"]
    enable(hp, papa)
    r = client.post(arrive)  # ohne Anmeldung: der geheime Link genügt
    assert r.status_code == 200
    assert r.json() == {"result": "arrival", "text": "Andreas ist an der Arbeitsstelle angekommen."}
    assert client.post(arrive).json()["result"] == "unchanged"  # keine doppelte Meldung
    assert client.post(leave).json()["result"] == "departure"
    assert _titles(client, hs) == [
        "Andreas hat die Arbeitsstelle verlassen.",
        "Andreas ist an der Arbeitsstelle angekommen.",
    ]
    ev = client.get(f"{URL}/events", headers=hp).json()[0]
    assert ev["details"]["confirmation"] == "ios_shortcut"
    # Karte unverändert: der Kurzbefehl liefert keine Koordinaten
    assert members(client, hs)[str(papa.id)]["location"] is None

    # Link erneuern: alter Link sofort ungültig; Link widerrufen
    new = client.post(f"{URL}/places/{pid}/rules/{papa.id}/shortcut", headers=hp).json()
    assert client.post(arrive).status_code == 404
    assert client.post(new["arrive_path"]).status_code == 200
    client.delete(f"{URL}/places/{pid}/rules/{papa.id}/shortcut", headers=hp)
    assert client.post(new["leave_path"]).status_code == 404
    assert client.post(f"{URL}/shortcut/{'x' * 300}/arrive").status_code == 404


def test_iphone_kurzbefehl_ratenbegrenzung(client, make_user, login):
    make_user("adult", "papa")
    codes = [client.post(f"{URL}/shortcut/ungueltig{i}/arrive").status_code for i in range(32)]
    assert codes[0] == 404 and codes[-1] == 429
