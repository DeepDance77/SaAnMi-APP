"""Zuverlässige Erkennung von Ankunft und Abfahrt (reine Logik, ohne Datenbank).

Grundsätze (Masterauftrag 10.6):
- Ungenaue Messungen zählen nicht. Lieber keine Meldung als eine falsche.
- „Drinnen“ nur, wenn die Messung im Radius liegt UND genau genug ist.
- „Draußen“ nur, wenn der Punkt selbst bei einem Messfehler Richtung Ortsmitte noch klar
  außerhalb liegt (Radius + Pufferzone). Dazwischen: keine Aussage.
- Zeitliche Stabilisierung: Ein Wechsel braucht mindestens zwei übereinstimmende Messungen,
  die mindestens 30 Sekunden auseinanderliegen, oder drei übereinstimmende Messungen.
  Ausnahme: Das Betriebssystem meldet selbst ein Ein-/Austrittsereignis (eigene
  Stabilisierung von iOS/Android) und die Messung ist genau.
- Beim ersten Nachweis (Zustand unbekannt) wird nur der Zustand gesetzt: Es wird keine
  Ankunft behauptet, wenn unklar ist, woher jemand kam.
- Doppelte Meldungen sind ausgeschlossen: Ein Ereignis entsteht nur beim Zustandswechsel.
"""

import math
from dataclasses import dataclass, replace
from datetime import datetime, timedelta

MAX_ACCURACY_M = 150.0  # gröbere Messungen werden für Geofencing ignoriert
MIN_INSIDE_ACCURACY_M = 75.0  # bei kleinen Orten reicht diese Genauigkeit für „drinnen“
MIN_SPAN = timedelta(seconds=30)
OS_TRIGGER_ACCURACY_M = 50.0
JUMP_SPEED_MPS = 70.0  # ~250 km/h: schneller ist am Boden unplausibel (GPS-Sprung)
JUMP_WINDOW = timedelta(minutes=10)
GAP_NOTE = timedelta(minutes=30)

EARTH_RADIUS_M = 6_371_008.8


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def hysteresis_m(radius_m: float) -> float:
    return max(25.0, 0.2 * radius_m)


def classify(distance_m: float, accuracy_m: float, radius_m: float) -> str | None:
    """'inside', 'outside' oder None (keine verlässliche Aussage)."""
    if accuracy_m > MAX_ACCURACY_M:
        return None
    if distance_m <= radius_m and accuracy_m <= max(radius_m, MIN_INSIDE_ACCURACY_M):
        return "inside"
    if distance_m - accuracy_m >= radius_m + hysteresis_m(radius_m):
        return "outside"
    return None


def is_jump(
    prev_lat: float,
    prev_lon: float,
    prev_acc: float,
    prev_time: datetime,
    lat: float,
    lon: float,
    acc: float,
    time: datetime,
) -> bool:
    """Unplausibler Sprung: in kurzer Zeit eine Strecke, die am Boden nicht möglich ist."""
    dt = (time - prev_time).total_seconds()
    if dt <= 0 or dt > JUMP_WINDOW.total_seconds():
        return False
    dist = haversine_m(prev_lat, prev_lon, lat, lon) - prev_acc - acc
    return dist > 500 and dist / dt > JUMP_SPEED_MPS


@dataclass(frozen=True)
class State:
    state: str = "unknown"  # inside | outside | unknown
    state_since: datetime | None = None
    candidate: str | None = None
    candidate_since: datetime | None = None
    candidate_count: int = 0
    candidate_best_accuracy: float | None = None
    # Lücke (Sekunden) zwischen dem letzten Nachweis des alten Zustands und dem Wechselbeginn
    candidate_gap_s: int | None = None
    last_evidence_at: datetime | None = None


@dataclass(frozen=True)
class Fix:
    distance_m: float
    accuracy_m: float
    recorded_at: datetime
    # Ein- oder Austrittsereignis des Betriebssystems für genau diesen Ort
    os_trigger: str | None = None  # "enter" | "exit" | None


@dataclass(frozen=True)
class Outcome:
    state: State
    event: str | None = None  # "arrival" | "departure"
    occurred_at: datetime | None = None
    reason: str = ""
    details: dict | None = None


def step(current: State, fix: Fix, radius_m: float) -> Outcome:
    """Verarbeitet eine Messung (in zeitlicher Reihenfolge) und liefert den neuen Zustand."""
    if current.last_evidence_at and fix.recorded_at <= current.last_evidence_at:
        return Outcome(current, reason="older_than_last_evidence")

    evidence = classify(fix.distance_m, fix.accuracy_m, radius_m)
    if evidence is None:
        reason = "inaccurate" if fix.accuracy_m > MAX_ACCURACY_M else "ambiguous"
        return Outcome(current, reason=reason)

    base = replace(current, last_evidence_at=fix.recorded_at)

    if current.state == "unknown":
        return Outcome(
            replace(
                base,
                state=evidence,
                state_since=fix.recorded_at,
                candidate=None,
                candidate_since=None,
                candidate_count=0,
                candidate_best_accuracy=None,
                candidate_gap_s=None,
            ),
            reason="initial_state",
        )

    if evidence == current.state:
        # Bestätigt den bisherigen Zustand; ein angefangener Wechsel verfällt (GPS-Ausreißer)
        return Outcome(
            replace(
                base,
                candidate=None,
                candidate_since=None,
                candidate_count=0,
                candidate_best_accuracy=None,
                candidate_gap_s=None,
            ),
            reason="confirmed_state",
        )

    if current.candidate == evidence and current.candidate_since is not None:
        cand = replace(
            base,
            candidate_count=current.candidate_count + 1,
            candidate_best_accuracy=min(
                current.candidate_best_accuracy or fix.accuracy_m, fix.accuracy_m
            ),
        )
    else:
        cand = replace(
            base,
            candidate=evidence,
            candidate_since=fix.recorded_at,
            candidate_count=1,
            candidate_best_accuracy=fix.accuracy_m,
            candidate_gap_s=int((fix.recorded_at - current.last_evidence_at).total_seconds())
            if current.last_evidence_at is not None
            else None,
        )

    expected_trigger = "enter" if evidence == "inside" else "exit"
    os_confirmed = fix.os_trigger == expected_trigger and fix.accuracy_m <= min(
        OS_TRIGGER_ACCURACY_M, max(radius_m / 2, 25.0)
    )
    span = fix.recorded_at - cand.candidate_since  # type: ignore[operator]
    confirmed = (
        (cand.candidate_count >= 2 and span >= MIN_SPAN)
        or cand.candidate_count >= 3
        or os_confirmed
    )
    if not confirmed:
        return Outcome(cand, reason="waiting_for_confirmation")

    occurred = cand.candidate_since
    details = {
        "distance_m": round(fix.distance_m),
        "accuracy_m": round(fix.accuracy_m),
        "best_accuracy_m": round(cand.candidate_best_accuracy or fix.accuracy_m),
        "radius_m": round(radius_m),
        "measurements": cand.candidate_count,
        "confirmation": "os_geofence" if os_confirmed and cand.candidate_count < 2 else "stable",
    }
    if cand.candidate_gap_s is not None and cand.candidate_gap_s >= GAP_NOTE.total_seconds():
        details["after_gap_minutes"] = cand.candidate_gap_s // 60
    new_state = replace(
        cand,
        state=evidence,
        state_since=occurred,
        candidate=None,
        candidate_since=None,
        candidate_count=0,
        candidate_best_accuracy=None,
        candidate_gap_s=None,
    )
    return Outcome(
        new_state,
        event="arrival" if evidence == "inside" else "departure",
        occurred_at=occurred,
        reason="transition",
        details=details,
    )
