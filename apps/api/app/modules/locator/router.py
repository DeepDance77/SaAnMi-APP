"""SaAnMi Family Locator /api/v1/location.

Datenschutz (Masterauftrag 10.8): Freigabe nur bewusst durch die Person selbst, jederzeit
pausier- und beendbar; Sichtbarkeit pro Person einstellbar; Verlauf abschaltbar und löschbar;
Kinderkonten brauchen die Zustimmung eines Elternteils. Alle Prüfungen im Backend.
"""

import hashlib
import secrets
import threading
import time as _time
import uuid
from datetime import UTC, datetime, time
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core.config import get_settings
from app.core.ratelimit import client_ip, enforce, shortcut_limiter
from app.db.session import get_db
from app.modules.auth.audit import log_event
from app.modules.auth.deps import CurrentUser, require
from app.modules.locator import service
from app.modules.locator.models import (
    PLACE_CATEGORIES,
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
from app.modules.users.models import User
from app.modules.users.permissions import Role

router = APIRouter(prefix="/location", tags=["locator"])
Db = Depends(get_db)
Read = Depends(require("locator", "read"))
Create = Depends(require("locator", "create"))
Update = Depends(require("locator", "update"))
Manage = Depends(require("users", "manage"))

Sharing = Literal["on", "paused", "off"]
Source = Literal["gps", "network", "browser", "simulated"]


# ------------------------------------------------------------------ Schemas


class ViewerIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: uuid.UUID
    expires_at: datetime | None = None


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sharing: Sharing | None = None
    paused_until: datetime | None = None
    sharing_until: datetime | None = None
    visibility: Literal["family", "selected"] | None = None
    viewers: list[ViewerIn] | None = Field(default=None, max_length=50)
    history_enabled: bool | None = None
    history_retention_days: int | None = Field(default=None, ge=1, le=365)
    share_battery: bool | None = None


class ViewerOut(BaseModel):
    user_id: uuid.UUID
    expires_at: datetime | None


class SettingsOut(BaseModel):
    user_id: uuid.UUID
    sharing: Sharing  # wirksamer Zustand
    paused_until: datetime | None
    sharing_until: datetime | None
    sharing_since: datetime | None
    visibility: str
    viewers: list[ViewerOut]
    history_enabled: bool
    history_retention_days: int
    share_battery: bool
    consent_required: bool
    guardian_consent_at: datetime | None


class PointIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_m: float = Field(gt=0, le=100_000)
    recorded_at: datetime
    source: Source = "gps"
    # Vom Betriebssystem als simuliert erkannt (z. B. Android „mocked“): wird nie als echt gezeigt
    mocked: bool = False
    speed_mps: float | None = Field(default=None, ge=-1, le=150)
    heading: float | None = Field(default=None, ge=-1, le=360)
    battery_level: float | None = Field(default=None, ge=0, le=1)
    battery_charging: bool | None = None
    os_trigger: Literal["enter", "exit"] | None = None
    os_trigger_place_id: uuid.UUID | None = None

    @field_validator("recorded_at")
    @classmethod
    def _tz(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            raise ValueError("Zeitpunkt braucht eine Zeitzone")
        return v.astimezone(UTC)


class UpdatesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    points: list[PointIn] = Field(min_length=1, max_length=100)


class EventOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    place_id: uuid.UUID
    place_name: str
    kind: str
    occurred_at: datetime
    detected_at: datetime
    simulated: bool
    text: str
    details: dict
    notification_status: str | None


class UpdatesOut(BaseModel):
    accepted: int
    rejected: list[dict]
    events: list[EventOut]


class LocationOut(BaseModel):
    latitude: float
    longitude: float
    accuracy_m: float
    motion: str
    source: str
    simulated: bool
    recorded_at: datetime
    received_at: datetime
    age_seconds: int
    stale: bool
    battery_level: float | None
    battery_charging: bool | None


class MemberOut(BaseModel):
    user_id: uuid.UUID
    # on | paused | off: eigener Zustand bzw. für Eltern von Kindern;
    # sonst "not_shared", wenn kein Standort sichtbar ist
    status: str
    location: LocationOut | None
    at_place: str | None


class PlaceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    category: str = "other"
    address: str | None = Field(default=None, max_length=300)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radius_m: int = Field(default=150, ge=50, le=5000)
    active: bool = True

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Bitte einen Namen eingeben")
        return v.strip()

    @field_validator("category")
    @classmethod
    def _cat(cls, v: str) -> str:
        if v not in PLACE_CATEGORIES:
            raise ValueError("Unbekannte Kategorie")
        return v


class PlacePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=80)
    category: str | None = None
    address: str | None = Field(default=None, max_length=300)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    radius_m: int | None = Field(default=None, ge=50, le=5000)
    active: bool | None = None

    @field_validator("category")
    @classmethod
    def _cat(cls, v: str | None) -> str | None:
        if v is not None and v not in PLACE_CATEGORIES:
            raise ValueError("Unbekannte Kategorie")
        return v


class RuleIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    notify_arrival: bool = True
    notify_departure: bool = True
    arrival_recipient_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    departure_recipient_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    quiet_start: time | None = None
    quiet_end: time | None = None

    @model_validator(mode="after")
    def _quiet(self) -> "RuleIn":
        if (self.quiet_start is None) != (self.quiet_end is None):
            raise ValueError("Ruhezeit braucht Beginn und Ende")
        return self


class RuleOut(BaseModel):
    user_id: uuid.UUID
    notify_arrival: bool
    notify_departure: bool
    arrival_recipient_ids: list[uuid.UUID]
    departure_recipient_ids: list[uuid.UUID]
    quiet_start: time | None
    quiet_end: time | None
    state: str  # inside | outside | unknown
    has_shortcut: bool  # iPhone-Kurzbefehl eingerichtet


class PlaceOut(BaseModel):
    id: uuid.UUID
    name: str
    category: str
    address: str | None
    latitude: float
    longitude: float
    radius_m: int
    active: bool
    created_by: uuid.UUID | None
    can_edit: bool
    rules: list[RuleOut]


class GeofenceOut(BaseModel):
    place_id: uuid.UUID
    latitude: float
    longitude: float
    radius_m: int


class HistoryPoint(BaseModel):
    latitude: float
    longitude: float
    accuracy_m: float
    source: str
    recorded_at: datetime


class GeocodeOut(BaseModel):
    label: str
    latitude: float
    longitude: float


# ------------------------------------------------------------------ Hilfen


def _now() -> datetime:
    return datetime.now(UTC)


def _settings_out(db: Session, user: User, s: LocationSettings | None) -> SettingsOut:
    now = _now()
    viewers = (
        db.scalars(select(LocationShare).where(LocationShare.owner_id == user.id)).all()
        if s is not None
        else []
    )
    return SettingsOut(
        user_id=user.id,
        sharing=service.effective_sharing(s, now),  # type: ignore[arg-type]
        paused_until=s.paused_until if s and s.sharing == "paused" else None,
        sharing_until=s.sharing_until if s else None,
        sharing_since=s.sharing_since if s else None,
        visibility=s.visibility if s else "family",
        viewers=[
            ViewerOut(user_id=v.viewer_id, expires_at=v.expires_at)
            for v in viewers
            if v.expires_at is None or v.expires_at > now
        ],
        history_enabled=s.history_enabled if s else False,
        history_retention_days=s.history_retention_days if s else 7,
        share_battery=s.share_battery if s else False,
        consent_required=service.consent_required(user, s),
        guardian_consent_at=s.guardian_consent_at if s else None,
    )


def _family_user(db: Session, current: CurrentUser, user_id: uuid.UUID) -> User:
    u = db.get(User, user_id)
    if u is None or u.family_id != current.user.family_id or not u.is_active:
        raise HTTPException(404, detail="Familienmitglied nicht gefunden.")
    return u


def _publish_location(db: Session, owner: User, before: set[uuid.UUID] | None = None) -> None:
    """Meldet eine Änderung an alle, die den Standort jetzt sehen dürfen – und an alle, die ihn
    vorher sehen durften (damit er dort sofort verschwindet). Das Ereignis enthält keinen Ort."""
    targets = set(service.viewers_of(db, owner, _now())) | (before or set())
    hub.publish(owner.family_id, {"type": "location", "user_id": str(owner.id)}, user_ids=targets)


def _ensure_settings(db: Session, user: User) -> LocationSettings:
    s = db.get(LocationSettings, user.id)
    if s is None:
        s = LocationSettings(
            user_id=user.id,
            sharing="off",
            visibility="family",
            history_enabled=False,
            history_retention_days=7,
            share_battery=False,
        )
        db.add(s)
        db.flush()
    return s


def _event_out(db: Session, ev: GeofenceEvent) -> EventOut:
    place = db.get(FamilyPlace, ev.place_id)
    user = db.get(User, ev.user_id)
    return EventOut(
        id=ev.id,
        user_id=ev.user_id,
        place_id=ev.place_id,
        place_name=place.name if place else "",
        kind=ev.kind,
        occurred_at=ev.occurred_at,
        detected_at=ev.detected_at,
        simulated=ev.simulated,
        text=service.event_text(user.first_name if user else "?", place, ev.kind, ev.simulated)
        if place
        else "",
        details=ev.details or {},
        notification_status=ev.notification_status,
    )


def _can_edit_rule(current: CurrentUser, target: User) -> bool:
    """Eigene Regeln immer; Eltern (Administratoren) auch für Kinderkonten."""
    return target.id == current.id or (current.is_admin and target.role == Role.CHILD)


def _can_edit_place(current: CurrentUser, place: FamilyPlace) -> bool:
    return (place.created_by == current.id and current.can("locator", "update")) or current.can(
        "locator", "manage"
    )


def _place_out(db: Session, current: CurrentUser, place: FamilyPlace) -> PlaceOut:
    rules = db.scalars(select(PlaceRule).where(PlaceRule.place_id == place.id)).all()
    states = {
        st.user_id: st.state
        for st in db.scalars(select(GeofenceState).where(GeofenceState.place_id == place.id))
    }
    return PlaceOut(
        id=place.id,
        name=place.name,
        category=place.category,
        address=place.address,
        latitude=place.latitude,
        longitude=place.longitude,
        radius_m=place.radius_m,
        active=place.active,
        created_by=place.created_by,
        can_edit=_can_edit_place(current, place),
        rules=[
            RuleOut(
                user_id=r.user_id,
                notify_arrival=r.notify_arrival,
                notify_departure=r.notify_departure,
                arrival_recipient_ids=r.arrival_recipient_ids,
                departure_recipient_ids=r.departure_recipient_ids,
                quiet_start=r.quiet_start,
                quiet_end=r.quiet_end,
                state=states.get(r.user_id, "unknown"),
                has_shortcut=r.shortcut_token_hash is not None,
            )
            for r in rules
        ],
    )


def _get_place(db: Session, current: CurrentUser, place_id: uuid.UUID) -> FamilyPlace:
    p = db.get(FamilyPlace, place_id)
    if p is None or p.family_id != current.user.family_id:
        raise HTTPException(404, detail="Ort nicht gefunden.")
    return p


# ------------------------------------------------------------------ Freigabe


@router.get("/settings", response_model=SettingsOut)
def get_my_settings(current: CurrentUser = Read, db: Session = Db) -> SettingsOut:
    return _settings_out(db, current.user, service.get_settings_row(db, current.id))


@router.put("/settings", response_model=SettingsOut)
def update_my_settings(
    body: SettingsIn, current: CurrentUser = Read, db: Session = Db
) -> SettingsOut:
    """Nur die Person selbst kann ihre Freigabe einschalten (keine heimliche Ortung)."""
    user = current.user
    now = _now()
    viewers_before = set(service.viewers_of(db, user, now))
    s = _ensure_settings(db, user)
    before = service.effective_sharing(s, now)
    data = body.model_dump(exclude_unset=True)

    if "sharing" in data:
        target = data["sharing"]
        if target in ("on", "paused") and service.consent_required(user, s):
            raise HTTPException(
                409,
                detail="Für Kinderkonten muss ein Elternteil der Standortfreigabe zustimmen.",
            )
        if target == "on":
            if before == "off":
                s.sharing_since = now
            s.sharing, s.paused_until = "on", None
            s.sharing_until = data.get("sharing_until")
        elif target == "paused":
            if before == "off":
                raise HTTPException(409, detail="Die Freigabe ist nicht aktiv.")
            until = data.get("paused_until")
            if until is not None and until <= now:
                raise HTTPException(422, detail="Das Ende der Pause muss in der Zukunft liegen.")
            s.sharing, s.paused_until = "paused", until
        else:
            s.sharing, s.paused_until, s.sharing_until, s.sharing_since = "off", None, None, None
            service.clear_live_location(db, user.id)
    elif "sharing_until" in data:
        s.sharing_until = data["sharing_until"]
    if s.sharing_until is not None and s.sharing_until <= now:
        raise HTTPException(422, detail="Das Ende der Freigabe muss in der Zukunft liegen.")

    if "visibility" in data:
        s.visibility = data["visibility"]
    if "viewers" in data:
        ids = {v["user_id"] for v in data["viewers"]}
        ids.discard(user.id)
        valid = set(
            db.scalars(
                select(User.id).where(User.id.in_(ids), User.family_id == user.family_id)
            ).all()
        )
        if valid != ids:
            raise HTTPException(422, detail="Unbekanntes Familienmitglied in der Freigabeliste.")
        db.query(LocationShare).filter(LocationShare.owner_id == user.id).delete()
        for v in data["viewers"]:
            if v["user_id"] in valid:
                db.add(
                    LocationShare(
                        owner_id=user.id, viewer_id=v["user_id"], expires_at=v.get("expires_at")
                    )
                )
    for key in ("history_enabled", "history_retention_days", "share_battery"):
        if key in data:
            setattr(s, key, data[key])
    if data.get("share_battery") is False:
        upd = db.get(LocationUpdate, user.id)
        if upd is not None:
            upd.battery_level = upd.battery_charging = None

    after = service.effective_sharing(s, now)
    if after != before:
        log_event(db, "location_sharing_changed", user_id=user.id, to=after)
    db.commit()
    _publish_location(db, user, viewers_before)
    return _settings_out(db, user, s)


@router.get("/settings/{user_id}", response_model=SettingsOut)
def get_member_settings(
    user_id: uuid.UUID, current: CurrentUser = Manage, db: Session = Db
) -> SettingsOut:
    """Für Eltern/Verwaltung: Freigabestatus und Zustimmung eines Kontos (ohne Standort)."""
    target = _family_user(db, current, user_id)
    return _settings_out(db, target, service.get_settings_row(db, target.id))


class ConsentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent: bool


@router.put("/consent/{user_id}", response_model=SettingsOut)
def set_consent(
    user_id: uuid.UUID, body: ConsentIn, current: CurrentUser = Manage, db: Session = Db
) -> SettingsOut:
    """Zustimmung eines Elternteils für ein Kinderkonto. Schaltet die Freigabe NICHT ein –
    das macht das Kind selbst auf seinem Gerät (sichtbar, keine heimliche Ortung)."""
    target = _family_user(db, current, user_id)
    if target.role != Role.CHILD:
        raise HTTPException(422, detail="Eine Zustimmung ist nur für Kinderkonten nötig.")
    viewers_before = set(service.viewers_of(db, target, _now()))
    s = _ensure_settings(db, target)
    if body.consent:
        s.guardian_consent_at, s.guardian_consent_by = _now(), current.id
    else:
        s.guardian_consent_at = s.guardian_consent_by = None
        s.sharing, s.paused_until, s.sharing_until, s.sharing_since = "off", None, None, None
        service.clear_live_location(db, target.id)
    log_event(
        db,
        "location_consent_changed",
        user_id=target.id,
        actor_id=current.id,
        consent=body.consent,
    )
    db.commit()
    _publish_location(db, target, viewers_before)
    return _settings_out(db, target, s)


# ------------------------------------------------------------------ Standorte


@router.post("/updates", response_model=UpdatesOut)
def post_updates(body: UpdatesIn, current: CurrentUser = Read, db: Session = Db) -> UpdatesOut:
    user = current.user
    now = _now()
    s = service.get_settings_row(db, user.id)
    status = service.effective_sharing(s, now)
    if status != "on":
        # Das Gerät soll dann keine Standorte mehr senden
        raise HTTPException(
            409,
            detail="Standortfreigabe ist nicht aktiv."
            if status == "off"
            else "Standortfreigabe ist pausiert.",
        )
    points = [
        service.Point(
            latitude=p.latitude,
            longitude=p.longitude,
            accuracy_m=p.accuracy_m,
            recorded_at=p.recorded_at,
            # Ein simulierter Standort wird nie als echter GPS-Standort gespeichert
            source="simulated" if p.mocked else p.source,
            speed_mps=p.speed_mps if p.speed_mps is not None and p.speed_mps >= 0 else None,
            heading=p.heading if p.heading is not None and p.heading >= 0 else None,
            battery_level=p.battery_level,
            battery_charging=p.battery_charging,
            os_trigger=p.os_trigger,
            os_trigger_place_id=p.os_trigger_place_id,
        )
        for p in body.points
    ]
    res = service.ingest(db, user, points, now)
    db.commit()
    if res.location_changed:
        _publish_location(db, user)
    if res.notified_user_ids:
        hub.publish(user.family_id, {"type": "notification"}, user_ids=res.notified_user_ids)
    return UpdatesOut(
        accepted=res.accepted,
        rejected=res.rejected,
        events=[_event_out(db, e) for e in res.events],
    )


@router.get("/family", response_model=list[MemberOut])
def family_locations(current: CurrentUser = Read, db: Session = Db) -> list[MemberOut]:
    now = _now()
    viewer = current.user
    members = db.scalars(
        select(User)
        .where(User.family_id == viewer.family_id, User.is_active.is_(True))
        .order_by(User.first_name)
    ).all()
    out: list[MemberOut] = []
    for m in members:
        s = service.get_settings_row(db, m.id)
        status = service.effective_sharing(s, now)
        visible = service.can_view(db, viewer, m, s, now)
        own_or_guardian = m.id == viewer.id or (current.is_admin and m.role == Role.CHILD)
        shown_status = status if own_or_guardian or (visible and status == "on") else "not_shared"
        loc = None
        at_place = None
        upd = db.get(LocationUpdate, m.id) if visible and status == "on" else None
        if upd is not None:
            loc = LocationOut(
                latitude=upd.latitude,
                longitude=upd.longitude,
                accuracy_m=upd.accuracy_m,
                motion=upd.motion,
                source=upd.source,
                simulated=upd.source == "simulated",
                recorded_at=upd.recorded_at,
                received_at=upd.received_at,
                age_seconds=max(0, int((now - upd.recorded_at).total_seconds())),
                stale=service.is_stale(upd, now),
                battery_level=upd.battery_level,
                battery_charging=upd.battery_charging,
            )
            at_place = db.scalar(
                select(FamilyPlace.name)
                .join(GeofenceState, GeofenceState.place_id == FamilyPlace.id)
                .where(
                    GeofenceState.user_id == m.id,
                    GeofenceState.state == "inside",
                    FamilyPlace.active.is_(True),
                )
                .order_by(FamilyPlace.radius_m)
                .limit(1)
            )
        out.append(MemberOut(user_id=m.id, status=shown_status, location=loc, at_place=at_place))
    return out


@router.get("/history", response_model=list[HistoryPoint])
def my_history(
    since: datetime | None = None,
    limit: int = Query(default=500, ge=1, le=5000),
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[HistoryPoint]:
    """Nur der eigene Verlauf (kein Bewegungsprofil anderer Familienmitglieder)."""
    q = select(LocationHistory).where(LocationHistory.user_id == current.id)
    if since is not None:
        q = q.where(LocationHistory.recorded_at >= since)
    rows = db.scalars(q.order_by(LocationHistory.recorded_at.desc()).limit(limit)).all()
    return [
        HistoryPoint(
            latitude=r.latitude,
            longitude=r.longitude,
            accuracy_m=r.accuracy_m,
            source=r.source,
            recorded_at=r.recorded_at,
        )
        for r in rows
    ]


@router.delete("/history", status_code=204)
def delete_my_history(current: CurrentUser = Read, db: Session = Db) -> Response:
    db.query(LocationHistory).filter(LocationHistory.user_id == current.id).delete()
    log_event(db, "location_history_deleted", user_id=current.id)
    db.commit()
    return Response(status_code=204)


@router.delete("/data")
def delete_my_location_data(current: CurrentUser = Read, db: Session = Db) -> dict:
    """Alle eigenen Standortdaten löschen (letzter Standort, Verlauf, Ereignisse, Meldungen)."""
    counts = service.delete_all_location_data(db, current.id)
    log_event(db, "location_data_deleted", user_id=current.id, **counts)
    db.commit()
    _publish_location(db, current.user)
    return {"deleted": counts}


@router.get("/events", response_model=list[EventOut])
def list_events(
    limit: int = Query(default=50, ge=1, le=200), current: CurrentUser = Read, db: Session = Db
) -> list[EventOut]:
    """Eigene Ankünfte/Abfahrten und solche, über die man benachrichtigt wurde."""
    received = select(LocationNotification.event_id).where(
        LocationNotification.recipient_id == current.id
    )
    rows = db.scalars(
        select(GeofenceEvent)
        .where(
            GeofenceEvent.family_id == current.user.family_id,
            or_(GeofenceEvent.user_id == current.id, GeofenceEvent.id.in_(received)),
        )
        .order_by(GeofenceEvent.occurred_at.desc())
        .limit(limit)
    ).all()
    return [_event_out(db, e) for e in rows]


# ------------------------------------------------------------------ Favoritenorte


@router.get("/places", response_model=list[PlaceOut])
def list_places(current: CurrentUser = Read, db: Session = Db) -> list[PlaceOut]:
    rows = db.scalars(
        select(FamilyPlace)
        .where(FamilyPlace.family_id == current.user.family_id)
        .order_by(FamilyPlace.name)
    ).all()
    return [_place_out(db, current, p) for p in rows]


@router.post("/places", response_model=PlaceOut, status_code=201)
def create_place(body: PlaceIn, current: CurrentUser = Create, db: Session = Db) -> PlaceOut:
    place = FamilyPlace(
        family_id=current.user.family_id,
        created_by=current.id,
        **body.model_dump(),
    )
    db.add(place)
    db.commit()
    db.refresh(place)
    return _place_out(db, current, place)


@router.get("/places/{place_id}", response_model=PlaceOut)
def get_place(place_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> PlaceOut:
    return _place_out(db, current, _get_place(db, current, place_id))


@router.patch("/places/{place_id}", response_model=PlaceOut)
def update_place(
    place_id: uuid.UUID, body: PlacePatch, current: CurrentUser = Update, db: Session = Db
) -> PlaceOut:
    place = _get_place(db, current, place_id)
    if not _can_edit_place(current, place):
        raise HTTPException(403, detail="Diesen Ort darfst du nicht bearbeiten.")
    data = body.model_dump(exclude_unset=True)
    if "name" in data and (data["name"] is None or not data["name"].strip()):
        raise HTTPException(422, detail="Bitte einen Namen eingeben")
    moved = any(k in data for k in ("latitude", "longitude", "radius_m")) or (
        data.get("active") is False
    )
    for k, v in data.items():
        setattr(place, k, v.strip() if k == "name" else v)
    if moved:
        # Neue Lage oder Größe: Zustand neu ermitteln, keine Meldung aus altem Zustand
        db.query(GeofenceState).filter(GeofenceState.place_id == place.id).delete()
    db.commit()
    db.refresh(place)
    return _place_out(db, current, place)


@router.delete("/places/{place_id}", status_code=204)
def delete_place(place_id: uuid.UUID, current: CurrentUser = Update, db: Session = Db) -> Response:
    place = _get_place(db, current, place_id)
    if not _can_edit_place(current, place):
        raise HTTPException(403, detail="Diesen Ort darfst du nicht löschen.")
    db.delete(place)
    db.commit()
    return Response(status_code=204)


@router.put("/places/{place_id}/rules/{user_id}", response_model=PlaceOut)
def set_rule(
    place_id: uuid.UUID,
    user_id: uuid.UUID,
    body: RuleIn,
    current: CurrentUser = Read,
    db: Session = Db,
) -> PlaceOut:
    """Wer an diesem Ort überwacht wird und wer Meldungen erhält – legt die Person selbst fest
    (bei Kinderkonten auch die Eltern)."""
    place = _get_place(db, current, place_id)
    target = _family_user(db, current, user_id)
    if not _can_edit_rule(current, target):
        raise HTTPException(403, detail="Diese Einstellungen legt die Person selbst fest.")
    ids = set(body.arrival_recipient_ids) | set(body.departure_recipient_ids)
    found = set(
        db.scalars(
            select(User.id).where(User.id.in_(ids), User.family_id == current.user.family_id)
        ).all()
    )
    if found != ids:
        raise HTTPException(422, detail="Unbekanntes Familienmitglied als Empfänger.")
    rule = db.get(PlaceRule, (place.id, target.id))
    if rule is None:
        rule = PlaceRule(place_id=place.id, user_id=target.id)
        db.add(rule)
    rule.notify_arrival = body.notify_arrival
    rule.notify_departure = body.notify_departure
    rule.arrival_recipient_ids = sorted(set(body.arrival_recipient_ids) - {target.id})
    rule.departure_recipient_ids = sorted(set(body.departure_recipient_ids) - {target.id})
    rule.quiet_start, rule.quiet_end = body.quiet_start, body.quiet_end
    db.commit()
    return _place_out(db, current, place)


@router.delete("/places/{place_id}/rules/{user_id}", response_model=PlaceOut)
def delete_rule(
    place_id: uuid.UUID, user_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> PlaceOut:
    place = _get_place(db, current, place_id)
    target = _family_user(db, current, user_id)
    if not _can_edit_rule(current, target):
        raise HTTPException(403, detail="Diese Einstellungen legt die Person selbst fest.")
    db.query(PlaceRule).filter(
        PlaceRule.place_id == place.id, PlaceRule.user_id == target.id
    ).delete()
    db.query(GeofenceState).filter(
        GeofenceState.place_id == place.id, GeofenceState.user_id == target.id
    ).delete()
    db.commit()
    return _place_out(db, current, place)


class ShortcutOut(BaseModel):
    """Die Links werden nur jetzt einmal angezeigt (gespeichert ist nur ein Hash)."""

    arrive_path: str
    leave_path: str


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@router.post("/places/{place_id}/rules/{user_id}/shortcut", response_model=ShortcutOut)
def create_shortcut(
    place_id: uuid.UUID, user_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> ShortcutOut:
    """Erzeugt (oder erneuert) die geheimen Links für die iPhone-Kurzbefehl-Automation.
    Ein erneuerter Link macht den alten sofort ungültig."""
    place = _get_place(db, current, place_id)
    target = _family_user(db, current, user_id)
    if not _can_edit_rule(current, target):
        raise HTTPException(403, detail="Diese Einstellungen legt die Person selbst fest.")
    rule = db.get(PlaceRule, (place.id, target.id))
    if rule is None:
        raise HTTPException(409, detail="Bitte zuerst die Meldungen für diesen Ort einschalten.")
    token = secrets.token_urlsafe(32)
    rule.shortcut_token_hash = _hash_token(token)
    rule.shortcut_created_at = _now()
    rule.shortcut_last_used_at = None
    db.commit()
    base = "/api/v1/location/shortcut"
    return ShortcutOut(arrive_path=f"{base}/{token}/arrive", leave_path=f"{base}/{token}/leave")


@router.delete("/places/{place_id}/rules/{user_id}/shortcut", status_code=204)
def delete_shortcut(
    place_id: uuid.UUID, user_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> Response:
    place = _get_place(db, current, place_id)
    target = _family_user(db, current, user_id)
    if not _can_edit_rule(current, target):
        raise HTTPException(403, detail="Diese Einstellungen legt die Person selbst fest.")
    rule = db.get(PlaceRule, (place.id, target.id))
    if rule is not None:
        rule.shortcut_token_hash = rule.shortcut_created_at = rule.shortcut_last_used_at = None
        db.commit()
    return Response(status_code=204)


class ShortcutResult(BaseModel):
    result: Literal["arrival", "departure", "unchanged"]
    text: str


@router.post("/shortcut/{token}/{action}", response_model=ShortcutResult)
def shortcut_trigger(
    token: str, action: Literal["arrive", "leave"], request: Request, db: Session = Db
) -> ShortcutResult:
    """Öffentlicher Endpunkt für die iPhone-Automation (ohne Anmeldung; der geheime Link ist
    der Schlüssel). Meldet nur, wenn die Standortfreigabe der Person aktiv ist."""
    enforce(shortcut_limiter, client_ip(request))
    if len(token) > 100:
        raise HTTPException(404, detail="Unbekannter Link.")
    rule = db.scalar(select(PlaceRule).where(PlaceRule.shortcut_token_hash == _hash_token(token)))
    user = db.get(User, rule.user_id) if rule else None
    place = db.get(FamilyPlace, rule.place_id) if rule else None
    if rule is None or user is None or place is None or not user.is_active:
        raise HTTPException(404, detail="Unbekannter Link.")
    now = _now()
    if not place.active:
        raise HTTPException(409, detail="Dieser Ort ist deaktiviert – keine Meldung verschickt.")
    if service.effective_sharing(service.get_settings_row(db, user.id), now) != "on":
        raise HTTPException(
            409, detail="Standortfreigabe ist nicht aktiv – keine Meldung verschickt."
        )
    kind = "arrival" if action == "arrive" else "departure"
    ev, notified = service.shortcut_event(db, user, place, rule, kind, now)
    db.commit()
    if ev is None:
        return ShortcutResult(result="unchanged", text="Schon bekannt – keine neue Meldung.")
    _publish_location(db, user)
    if notified:
        hub.publish(user.family_id, {"type": "notification"}, user_ids=notified)
    return ShortcutResult(
        result=kind,  # type: ignore[arg-type]
        text=service.event_text(user.first_name, place, kind, simulated=False),
    )


@router.get("/geofences", response_model=list[GeofenceOut])
def my_geofences(current: CurrentUser = Read, db: Session = Db) -> list[GeofenceOut]:
    """Orte, an denen ich überwacht werde – für die Geofence-Überwachung des Betriebssystems."""
    rows = db.scalars(
        select(FamilyPlace)
        .join(PlaceRule, PlaceRule.place_id == FamilyPlace.id)
        .where(PlaceRule.user_id == current.id, FamilyPlace.active.is_(True))
    ).all()
    return [
        GeofenceOut(place_id=p.id, latitude=p.latitude, longitude=p.longitude, radius_m=p.radius_m)
        for p in rows
    ]


# ------------------------------------------------------------------ Adresssuche

_geo_lock = threading.Lock()
_geo_last = 0.0
_geo_cache: dict[str, tuple[float, list[GeocodeOut]]] = {}
GEO_CACHE_SECONDS = 24 * 3600


def _geocode_http(url: str, q: str, user_agent: str) -> list[dict]:
    with httpx.Client(timeout=8.0, headers={"User-Agent": user_agent}) as http:
        r = http.get(
            url,
            params={"q": q, "format": "jsonv2", "limit": 5, "accept-language": "de"},
        )
        r.raise_for_status()
        return r.json()


@router.get("/geocode", response_model=list[GeocodeOut])
def geocode(
    q: str = Query(min_length=3, max_length=200), current: CurrentUser = Create
) -> list[GeocodeOut]:
    """Adresssuche über Nominatim – nur auf ausdrücklichen Klick (keine Autovervollständigung),
    zwischengespeichert, höchstens eine Anfrage pro Sekunde für die ganze Installation."""
    global _geo_last
    settings = get_settings()
    if not settings.geocoder_url:
        raise HTTPException(503, detail="Die Adresssuche ist abgeschaltet.")
    key = " ".join(q.lower().split())
    hit = _geo_cache.get(key)
    if hit and _time.monotonic() - hit[0] < GEO_CACHE_SECONDS:
        return hit[1]
    with _geo_lock:
        wait = 1.0 - (_time.monotonic() - _geo_last)
        if wait > 0:
            _time.sleep(wait)
        try:
            raw = _geocode_http(settings.geocoder_url, q, settings.geocoder_user_agent)
        except (httpx.HTTPError, ValueError) as ex:
            raise HTTPException(502, detail="Die Adresssuche ist gerade nicht erreichbar.") from ex
        finally:
            _geo_last = _time.monotonic()
    result = [
        GeocodeOut(
            label=r.get("display_name", ""), latitude=float(r["lat"]), longitude=float(r["lon"])
        )
        for r in raw
        if "lat" in r and "lon" in r
    ][:5]
    if len(_geo_cache) > 500:
        _geo_cache.clear()
    _geo_cache[key] = (_time.monotonic(), result)
    return result
