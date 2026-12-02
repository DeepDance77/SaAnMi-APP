"""Erkennung von Ankunft und Abfahrt: keine falschen und keine doppelten Meldungen."""

from datetime import UTC, datetime, timedelta

from app.modules.locator.geofence import (
    Fix,
    State,
    classify,
    haversine_m,
    is_jump,
    step,
)

T0 = datetime(2026, 12, 2, 7, 0, tzinfo=UTC)
R = 150.0  # Radius des Ortes


def run(fixes, state=None, radius=R):
    """Spielt Messungen (Sekunden, Abstand, Genauigkeit[, OS-Ereignis]) nacheinander ab."""
    state = state or State(state="outside", state_since=T0 - timedelta(hours=1))
    events = []
    for f in fixes:
        sec, dist, acc, *trigger = f
        out = step(state, Fix(dist, acc, T0 + timedelta(seconds=sec), *trigger), radius)
        state = out.state
        if out.event:
            events.append((out.event, out.occurred_at, out.details))
    return state, events


def test_abstand_berechnung():
    # Brandenburger Tor -> Reichstag: rund 400 m
    d = haversine_m(52.516275, 13.377704, 52.518620, 13.376187)
    assert 270 < d < 300


def test_klassifikation_mit_genauigkeit_und_pufferzone():
    assert classify(50, 20, R) == "inside"
    assert classify(140, 30, R) == "inside"
    assert classify(50, 200, R) is None  # zu ungenau, keine Aussage
    assert classify(160, 10, R) is None  # knapp draußen: Pufferzone
    assert classify(250, 20, R) == "outside"  # 250-20 >= 150+30
    assert classify(250, 90, R) is None  # könnte bei Messfehler noch drin sein
    # kleiner Ort: Genauigkeit bis 75 m reicht für „drinnen“
    assert classify(30, 70, 50) == "inside"


def test_erster_nachweis_setzt_nur_den_zustand_ohne_meldung():
    state, events = run([(0, 20, 10), (60, 20, 10)], state=State())
    assert state.state == "inside"
    assert events == []


def test_ankunft_braucht_zwei_messungen_im_abstand_von_30_sekunden():
    state, events = run([(0, 60, 15)])
    assert events == [] and state.state == "outside" and state.candidate == "inside"
    state, events = run([(0, 60, 15), (10, 50, 15)])
    assert events == []  # zu kurz hintereinander
    state, events = run([(0, 60, 15), (45, 50, 15)])
    assert len(events) == 1
    kind, occurred, details = events[0]
    assert kind == "arrival"
    assert occurred == T0  # Zeitpunkt des ersten Nachweises, nicht der Erkennung
    assert details["measurements"] == 2 and details["confirmation"] == "stable"
    assert state.state == "inside"


def test_drei_schnelle_messungen_genuegen():
    _, events = run([(0, 60, 15), (5, 55, 15), (10, 50, 15)])
    assert [e[0] for e in events] == ["arrival"]


def test_gps_ausreisser_loest_keine_meldung_aus():
    # Jemand ist zu Hause (drinnen); eine einzelne Messung springt nach draußen
    inside = State(state="inside", state_since=T0 - timedelta(hours=2))
    state, events = run([(0, 400, 20), (40, 30, 10), (80, 30, 10)], state=inside)
    assert events == []
    assert state.state == "inside" and state.candidate is None


def test_ungenaue_und_grenzwertige_messungen_zaehlen_nicht():
    # 10 Messungen mit 300 m Ungenauigkeit mitten im Ort: keine Ankunft
    _, events = run([(i * 60, 10, 300) for i in range(10)])
    assert events == []
    # Messungen in der Pufferzone: weder Ankunft noch Abfahrt
    inside = State(state="inside", state_since=T0)
    _, events = run([(i * 60, 170, 15) for i in range(10)], state=inside)
    assert events == []


def test_abfahrt_und_keine_doppelte_meldung():
    inside = State(state="inside", state_since=T0 - timedelta(hours=8))
    state, events = run(
        [(0, 300, 20), (60, 600, 20), (120, 900, 20), (180, 1500, 20)], state=inside
    )
    assert [e[0] for e in events] == ["departure"]  # weitere Messungen draußen: keine Meldung
    assert state.state == "outside"


def test_betriebssystem_ereignis_mit_guter_genauigkeit_bestaetigt_sofort():
    _, events = run([(0, 40, 20, "enter")])
    assert [e[0] for e in events] == ["arrival"]
    assert events[0][2]["confirmation"] == "os_geofence"
    # ... aber nicht bei schlechter Genauigkeit
    _, events = run([(0, 40, 120, "enter")])
    assert events == []
    # ... und nicht, wenn die Messung dem Ereignis widerspricht
    _, events = run([(0, 600, 20, "enter")])
    assert events == []


def test_wiedererkennung_nach_verbindungsunterbrechung():
    inside = State(
        state="inside",
        state_since=T0 - timedelta(hours=5),
        last_evidence_at=T0 - timedelta(hours=3),
    )
    # nachgereichte Messungen nach drei Stunden ohne Verbindung
    _, events = run([(0, 2000, 30), (120, 2500, 30)], state=inside)
    assert len(events) == 1
    kind, occurred, details = events[0]
    assert kind == "departure" and occurred == T0
    assert details["after_gap_minutes"] == 180


def test_aeltere_messungen_werden_ignoriert():
    s = State(state="outside", state_since=T0, last_evidence_at=T0 + timedelta(minutes=10))
    out = step(s, Fix(10, 10, T0 + timedelta(minutes=5)), R)
    assert out.event is None and out.reason == "older_than_last_evidence"


def test_gps_sprung_erkennung():
    # 5 km in 20 Sekunden: unplausibel
    assert is_jump(52.5, 13.4, 10, T0, 52.545, 13.4, 10, T0 + timedelta(seconds=20))
    # 5 km in 10 Minuten (30 km/h): plausibel
    assert not is_jump(52.5, 13.4, 10, T0, 52.545, 13.4, 10, T0 + timedelta(minutes=10))
    # nach langer Pause (z. B. Flug) keine Sprungprüfung
    assert not is_jump(52.5, 13.4, 10, T0, 48.1, 11.6, 10, T0 + timedelta(hours=2))
