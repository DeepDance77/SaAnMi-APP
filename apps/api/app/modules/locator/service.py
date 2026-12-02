"""Fachlogik des Family Locators: Freigabe, Sichtbarkeit, Standortverarbeitung, Meldungen."""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.timeutil import BERLIN
from app.modules.locator import geofence
from app.modules.locator.models import (
    FamilyPlace,
    GeofenceEvent,
    GeofenceState,
    LocationHistory,
    LocationNotification,
    LocationSettings,
    LocationShare,
    LocationUpdate,
    PlaceRule,
)
from app.modules.notifications.models import Notification
from app.modules.notifications.service import notify
from app.modules.users.models import User
from app.modules.users.permissions import Role, effective_permissions

STALE_AFTER = timedelta(minutes=30)
HISTORY_MIN_INTERVAL = timedelta(seconds=60)
HISTORY_MIN_DISTANCE_M = 50.0
MAX_FUTURE = timedelta(minutes=2)
MAX_AGE = timedelta(days=7)
# Eine kurz vor dem Einschalten gemessene (zwischengespeicherte) Position gilt noch als aktuell
PRE_SHARING_TOLERANCE = timedelta(minutes=2)


# ---------------------------------------------------------------- Freigabe


def get_settings_row(db: Session, user_id: uuid.UUID) -> LocationSettings | None:
    return db.get(LocationSettings, user_id)


def effective_sharing(s: LocationSettings | None, now: datetime) -> str:
    """'on', 'paused' oder 'off' – berücksichtigt abgelaufene Pausen und Befristungen."""
    if s is None or s.sharing == "off":
        return "off"
    if s.sharing_until is not None and now >= s.sharing_until:
        return "off"
    if s.sharing == "paused":
        if s.paused_until is not None and now >= s.paused_until:
            return "on"
        return "paused"
    return "on"


def consent_required(user: User, s: LocationSettings | None) -> bool:
    return user.role == Role.CHILD and (s is None or s.guardian_consent_at is None)


def user_permissions(user: User) -> dict[str, set[str]]:
    overrides = [(p.area, p.action, p.allowed) for p in user.permission_overrides]
    return effective_permissions(user.role, overrides)


def can_read_locator(user: User) -> bool:
    return user.is_active and "read" in user_permissions(user).get("locator", set())


def can_view(
    db: Session, viewer: User, owner: User, s: LocationSettings | None, now: datetime
) -> bool:
    """Darf `viewer` den Standort von `owner` sehen? (Prüfung immer im Backend)"""
    if viewer.id == owner.id:
        return True
    if viewer.family_id != owner.family_id or effective_sharing(s, now) != "on":
        return False
    # Kinderkonten: Eltern (Administratoren) sehen eine aktive Freigabe immer
    if owner.role == Role.CHILD and viewer.role == Role.ADMIN:
        return True
    if s is None or s.visibility == "family":
        return True
    share = db.get(LocationShare, (owner.id, viewer.id))
    return share is not None and (share.expires_at is None or share.expires_at > now)


def viewers_of(db: Session, owner: User, now: datetime) -> list[uuid.UUID]:
    """Alle Benutzer, die den Standort von `owner` gerade sehen dürfen (für Echtzeit)."""
    s = get_settings_row(db, owner.id)
    family = db.scalars(
        select(User).where(User.family_id == owner.family_id, User.is_active.is_(True))
    ).all()
    return [
        u.id
        for u in family
        if (u.id == owner.id or can_read_locator(u)) and can_view(db, u, owner, s, now)
    ]


def clear_live_location(db: Session, user_id: uuid.UUID) -> None:
    """Letzten Standort und Geofence-Zustände entfernen (Freigabe beendet)."""
    db.execute(delete(LocationUpdate).where(LocationUpdate.user_id == user_id))
    db.execute(delete(GeofenceState).where(GeofenceState.user_id == user_id))


def delete_all_location_data(db: Session, user_id: uuid.UUID) -> dict[str, int]:
    """Alle Standortdaten einer Person löschen, inklusive daraus entstandener Meldungen."""
    notif_ids = db.scalars(
        select(LocationNotification.notification_id)
        .join(GeofenceEvent, GeofenceEvent.id == LocationNotification.event_id)
        .where(GeofenceEvent.user_id == user_id, LocationNotification.notification_id.is_not(None))
    ).all()
    counts = {
        "history": db.execute(
            delete(LocationHistory).where(LocationHistory.user_id == user_id)
        ).rowcount,
        "events": db.execute(
            delete(GeofenceEvent).where(GeofenceEvent.user_id == user_id)
        ).rowcount,
        "notifications": db.execute(
            delete(Notification).where(Notification.id.in_(notif_ids))
        ).rowcount
        if notif_ids
        else 0,
    }
    clear_live_location(db, user_id)
    return counts


def normalize_settings(db: Session, now: datetime) -> int:
    """Abgelaufene Pausen und Befristungen in der Datenbank nachziehen (Worker)."""
    changed = 0
    for s in db.scalars(select(LocationSettings).where(LocationSettings.sharing != "off")):
        eff = effective_sharing(s, now)
        if eff == s.sharing:
            continue
        if eff == "off":
            s.sharing = "off"
            s.sharing_until = None
            s.paused_until = None
            s.sharing_since = None
            clear_live_location(db, s.user_id)
        else:  # Pause abgelaufen
            s.sharing = "on"
            s.paused_until = None
        changed += 1
    db.execute(
        delete(LocationShare).where(
            LocationShare.expires_at.is_not(None), LocationShare.expires_at <= now
        )
    )
    return changed


def purge_history(db: Session, now: datetime) -> int:
    """Verlauf nach der persönlichen Aufbewahrungsfrist löschen (Worker)."""
    total = 0
    rows = db.execute(
        select(LocationSettings.user_id, LocationSettings.history_retention_days)
    ).all()
    retention = {uid: days for uid, days in rows}
    users = db.scalars(select(LocationHistory.user_id).distinct()).all()
    for uid in users:
        days = retention.get(uid, 7)
        total += db.execute(
            delete(LocationHistory).where(
                LocationHistory.user_id == uid,
                LocationHistory.recorded_at < now - timedelta(days=days),
            )
        ).rowcount
    return total


# ---------------------------------------------------------------- Standortpunkte


@dataclass
class Point:
    latitude: float
    longitude: float
    accuracy_m: float
    recorded_at: datetime
    source: str
    speed_mps: float | None = None
    heading: float | None = None
    battery_level: float | None = None
    battery_charging: bool | None = None
    os_trigger: str | None = None
    os_trigger_place_id: uuid.UUID | None = None


@dataclass
class IngestResult:
    accepted: int = 0
    rejected: list[dict] = field(default_factory=list)
    events: list[GeofenceEvent] = field(default_factory=list)
    notified_user_ids: set[uuid.UUID] = field(default_factory=set)
    location_changed: bool = False


def _motion(prev: LocationUpdate | None, p: Point) -> str:
    """Bewegungsstatus, nur soweit verlässlich: sonst 'unknown'."""
    if p.speed_mps is not None and p.speed_mps >= 0 and p.accuracy_m <= 50:
        if p.speed_mps >= 1.0:
            return "moving"
        if p.speed_mps < 0.3:
            return "stationary"
    if prev is not None:
        dt = (p.recorded_at - prev.recorded_at).total_seconds()
        if dt >= 60:
            dist = geofence.haversine_m(prev.latitude, prev.longitude, p.latitude, p.longitude)
            noise = prev.accuracy_m + p.accuracy_m
            if dist > noise and dist / dt >= 1.0:
                return "moving"
            if dist <= max(noise, 30.0):
                return "stationary"
    return "unknown"


def _in_quiet_hours(rule: PlaceRule, at: datetime) -> bool:
    if rule.quiet_start is None or rule.quiet_end is None:
        return False
    local: time = at.astimezone(BERLIN).time().replace(tzinfo=None)
    start, end = rule.quiet_start, rule.quiet_end
    if start <= end:
        return start <= local < end
    return local >= start or local < end  # über Mitternacht


_PHRASES = {
    "home": ("ist zu Hause angekommen", "hat das Zuhause verlassen"),
    "work": ("ist an der Arbeitsstelle angekommen", "hat die Arbeitsstelle verlassen"),
    "school": ("ist in der Schule angekommen", "hat die Schule verlassen"),
    "kindergarten": ("ist im Kindergarten angekommen", "hat den Kindergarten verlassen"),
    "sports": ("ist im Sportverein angekommen", "hat den Sportverein verlassen"),
    "gym": ("ist im Fitnessstudio angekommen", "hat das Fitnessstudio verlassen"),
}


def event_text(first_name: str, place: FamilyPlace, kind: str, simulated: bool) -> str:
    arrive, leave = _PHRASES.get(
        place.category, (f"ist bei „{place.name}“ angekommen", f"hat „{place.name}“ verlassen")
    )
    text = f"{first_name} {arrive if kind == 'arrival' else leave}."
    return f"[Simulation] {text}" if simulated else text


def _notify_event(
    db: Session, user: User, place: FamilyPlace, rule: PlaceRule, ev: GeofenceEvent
) -> set[uuid.UUID]:
    wanted = rule.notify_arrival if ev.kind == "arrival" else rule.notify_departure
    if not wanted:
        ev.notification_status = "disabled"
        return set()
    if _in_quiet_hours(rule, ev.occurred_at):
        ev.notification_status = "quiet_hours"
        return set()
    ids = set(rule.arrival_recipient_ids if ev.kind == "arrival" else rule.departure_recipient_ids)
    ids.discard(user.id)
    recipients = [
        u
        for u in db.scalars(
            select(User).where(User.id.in_(ids), User.family_id == user.family_id)
        ).all()
        if can_read_locator(u)
    ]
    if not recipients:
        ev.notification_status = "no_recipients"
        return set()
    title = event_text(user.first_name, place, ev.kind, ev.simulated)
    local = ev.occurred_at.astimezone(BERLIN).strftime("%H:%M")
    dedupe = f"geofence:{ev.id}"
    notify(
        db,
        family_id=user.family_id,
        recipients=[u.id for u in recipients],
        type="locator_arrival" if ev.kind == "arrival" else "locator_departure",
        title=title,
        body=f"{place.name} · {local} Uhr",
        data={"kind": "locator", "event_id": str(ev.id), "user_id": str(user.id)},
        dedupe_key=dedupe,
    )
    for u in recipients:
        nid = db.scalar(
            select(Notification.id).where(
                Notification.user_id == u.id, Notification.dedupe_key == dedupe
            )
        )
        db.add(LocationNotification(event_id=ev.id, recipient_id=u.id, notification_id=nid))
    ev.notification_status = f"sent:{len(recipients)}"
    return {u.id for u in recipients}


def _process_geofences(db: Session, user: User, p: Point, res: IngestResult) -> None:
    rows = db.execute(
        select(
            FamilyPlace,
            PlaceRule,
            func.ST_Distance(
                FamilyPlace.geog,
                func.ST_SetSRID(func.ST_MakePoint(p.longitude, p.latitude), 4326).cast(
                    FamilyPlace.geog.type
                ),
            ),
        )
        .join(PlaceRule, PlaceRule.place_id == FamilyPlace.id)
        .where(
            PlaceRule.user_id == user.id,
            FamilyPlace.active.is_(True),
            FamilyPlace.family_id == user.family_id,
        )
    ).all()
    for place, rule, distance in rows:
        row = db.get(GeofenceState, (user.id, place.id))
        if row is None:
            row = GeofenceState(user_id=user.id, place_id=place.id, state="unknown")
            db.add(row)
        current = geofence.State(
            state=row.state or "unknown",
            state_since=row.state_since,
            candidate=row.candidate,
            candidate_since=row.candidate_since,
            candidate_count=row.candidate_count or 0,
            candidate_best_accuracy=row.candidate_best_accuracy,
            candidate_gap_s=row.candidate_gap_s,
            last_evidence_at=row.last_evidence_at,
        )
        trigger = p.os_trigger if p.os_trigger_place_id == place.id else None
        out = geofence.step(
            current,
            geofence.Fix(float(distance), p.accuracy_m, p.recorded_at, trigger),
            float(place.radius_m),
        )
        st = out.state
        row.state, row.state_since = st.state, st.state_since
        row.candidate, row.candidate_since = st.candidate, st.candidate_since
        row.candidate_count, row.candidate_best_accuracy = (
            st.candidate_count,
            st.candidate_best_accuracy,
        )
        row.candidate_gap_s = st.candidate_gap_s
        row.last_evidence_at = st.last_evidence_at
        if out.event is None:
            continue
        ev = GeofenceEvent(
            id=uuid.uuid4(),
            family_id=user.family_id,
            user_id=user.id,
            place_id=place.id,
            kind=out.event,
            occurred_at=out.occurred_at,
            simulated=p.source == "simulated",
            details={**(out.details or {}), "source": p.source},
        )
        db.add(ev)
        db.flush()
        res.events.append(ev)
        res.notified_user_ids |= _notify_event(db, user, place, rule, ev)


def shortcut_event(
    db: Session, user: User, place: FamilyPlace, rule: PlaceRule, kind: str, now: datetime
) -> tuple[GeofenceEvent | None, set[uuid.UUID]]:
    """Ankunft/Abfahrt, gemeldet von einer iPhone-Kurzbefehl-Automation („Ankommen“/„Verlassen“).

    iOS erkennt das Betreten/Verlassen selbst (eigene Stabilisierung). Es kommen keine
    Koordinaten mit – deshalb ändert sich die Karte nicht. Doppelte Meldungen verhindert die
    Zustandsmaschine: Ist der Zustand schon erreicht, passiert nichts.
    """
    target = "inside" if kind == "arrival" else "outside"
    row = db.get(GeofenceState, (user.id, place.id))
    if row is None:
        row = GeofenceState(user_id=user.id, place_id=place.id, state="unknown", candidate_count=0)
        db.add(row)
    if row.state == target:
        return None, set()
    row.state, row.state_since = target, now
    row.candidate, row.candidate_since, row.candidate_count = None, None, 0
    row.candidate_best_accuracy, row.candidate_gap_s = None, None
    row.last_evidence_at = now
    ev = GeofenceEvent(
        id=uuid.uuid4(),
        family_id=user.family_id,
        user_id=user.id,
        place_id=place.id,
        kind=kind,
        occurred_at=now,
        simulated=False,
        details={"confirmation": "ios_shortcut", "source": "ios_shortcut"},
    )
    db.add(ev)
    db.flush()
    rule.shortcut_last_used_at = now
    return ev, _notify_event(db, user, place, rule, ev)


def ingest(db: Session, user: User, points: list[Point], now: datetime) -> IngestResult:
    """Verarbeitet Standortpunkte (auch nachgereichte nach einer Verbindungsunterbrechung).

    Voraussetzung (vom Aufrufer geprüft): Freigabe ist aktiv.
    """
    res = IngestResult()
    settings = get_settings_row(db, user.id)
    order = sorted(range(len(points)), key=lambda i: points[i].recorded_at)
    last = db.get(LocationUpdate, user.id)
    for i in order:
        p = points[i]
        if p.recorded_at > now + MAX_FUTURE:
            res.rejected.append({"index": i, "reason": "in_der_zukunft"})
            continue
        if p.recorded_at < now - MAX_AGE:
            res.rejected.append({"index": i, "reason": "zu_alt"})
            continue
        if (
            settings is not None
            and settings.sharing_since
            and p.recorded_at < settings.sharing_since - PRE_SHARING_TOLERANCE
        ):
            # Messungen von vor der Freigabe werden nicht übernommen
            res.rejected.append({"index": i, "reason": "vor_freigabe"})
            continue
        if last is not None and geofence.is_jump(
            last.latitude,
            last.longitude,
            last.accuracy_m,
            last.recorded_at,
            p.latitude,
            p.longitude,
            p.accuracy_m,
            p.recorded_at,
        ):
            res.rejected.append({"index": i, "reason": "gps_sprung"})
            continue
        res.accepted += 1

        if last is None or p.recorded_at > last.recorded_at:
            motion = _motion(last, p)
            battery = settings is not None and settings.share_battery
            if last is None:
                last = LocationUpdate(user_id=user.id, family_id=user.family_id)
                db.add(last)
            last.latitude, last.longitude = p.latitude, p.longitude
            last.accuracy_m = p.accuracy_m
            last.speed_mps, last.heading = p.speed_mps, p.heading
            last.motion = motion
            last.battery_level = p.battery_level if battery else None
            last.battery_charging = p.battery_charging if battery else None
            last.source = p.source
            last.recorded_at = p.recorded_at
            last.received_at = now
            db.flush()
            res.location_changed = True

        if settings is not None and settings.history_enabled:
            prev = db.scalars(
                select(LocationHistory)
                .where(LocationHistory.user_id == user.id)
                .order_by(LocationHistory.recorded_at.desc())
                .limit(1)
            ).first()
            if (
                prev is None
                or p.recorded_at - prev.recorded_at >= HISTORY_MIN_INTERVAL
                or geofence.haversine_m(prev.latitude, prev.longitude, p.latitude, p.longitude)
                >= HISTORY_MIN_DISTANCE_M
            ):
                db.add(
                    LocationHistory(
                        user_id=user.id,
                        latitude=p.latitude,
                        longitude=p.longitude,
                        accuracy_m=p.accuracy_m,
                        source=p.source,
                        recorded_at=p.recorded_at,
                    )
                )
                db.flush()

        _process_geofences(db, user, p, res)
    return res


def is_stale(update: LocationUpdate, now: datetime) -> bool:
    return now - update.recorded_at > STALE_AFTER


def utcnow() -> datetime:
    return datetime.now(UTC)
