"""Urlaubsplaner /api/v1/trips.

Lesen: alle mit Leserecht „trips“. Bearbeiten: Ersteller und Teilnehmer mit Recht „update“,
außerdem Verwaltung („manage“). Packliste: zusätzlich alle Teilnehmer (gemeinsame Planung).
"""

import uuid
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core.timeutil import BERLIN
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.calendar.models import CalendarEvent, CalendarEventParticipant
from app.modules.documents.models import Document
from app.modules.gallery.models import Album, Photo
from app.modules.notifications.service import notify
from app.modules.trips.models import REMINDER_DAYS, PackingItem, Trip, TripParticipant
from app.modules.users.access import family_users_with
from app.modules.users.models import User

router = APIRouter(prefix="/trips", tags=["trips"])
Db = Depends(get_db)
Read = Depends(require("trips", "read"))
Create = Depends(require("trips", "create"))

TEXT_FIELDS = (
    "destination",
    "notes",
    "accommodation_name",
    "accommodation_address",
    "accommodation_notes",
    "outbound_notes",
    "return_notes",
)


class TripIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=120)
    destination: str | None = Field(default=None, max_length=200)
    start_date: date
    end_date: date
    notes: str | None = Field(default=None, max_length=10000)
    accommodation_name: str | None = Field(default=None, max_length=200)
    accommodation_address: str | None = Field(default=None, max_length=300)
    accommodation_notes: str | None = Field(default=None, max_length=5000)
    outbound_at: AwareDatetime | None = None
    outbound_notes: str | None = Field(default=None, max_length=5000)
    return_at: AwareDatetime | None = None
    return_notes: str | None = Field(default=None, max_length=5000)
    reminder_days: int = 1
    participant_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Bitte einen Namen für den Urlaub eingeben")
        return v.strip()

    @field_validator("reminder_days")
    @classmethod
    def _rem(cls, v: int) -> int:
        if v not in REMINDER_DAYS:
            raise ValueError("Erinnerung: keine, 1, 3, 7 oder 14 Tage vorher")
        return v

    @model_validator(mode="after")
    def _dates(self) -> "TripIn":
        if self.end_date < self.start_date:
            raise ValueError("Die Rückkehr darf nicht vor dem Beginn liegen")
        if (self.end_date - self.start_date).days > 366:
            raise ValueError("Ein Urlaub darf höchstens ein Jahr dauern")
        return self


class PackingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    assignee_id: uuid.UUID | None = None


class PackingPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    assignee_id: uuid.UUID | None = None
    packed: bool | None = None


class PackingOut(BaseModel):
    id: uuid.UUID
    title: str
    assignee_id: uuid.UUID | None
    packed: bool
    packed_by: uuid.UUID | None


class LinkedDocument(BaseModel):
    id: uuid.UUID
    title: str
    category: str
    mime_type: str


class LinkedAlbum(BaseModel):
    id: uuid.UUID
    title: str
    photo_count: int


class TripOut(BaseModel):
    id: uuid.UUID
    title: str
    destination: str | None
    start_date: date
    end_date: date
    notes: str | None
    accommodation_name: str | None
    accommodation_address: str | None
    accommodation_notes: str | None
    outbound_at: datetime | None
    outbound_notes: str | None
    return_at: datetime | None
    return_notes: str | None
    reminder_days: int
    participant_ids: list[uuid.UUID]
    created_by: uuid.UUID | None
    calendar_event_id: uuid.UUID | None
    can_edit: bool
    packing_total: int
    packing_open: int


class TripDetail(TripOut):
    packing: list[PackingOut]
    documents: list[LinkedDocument]
    albums: list[LinkedAlbum]


# ------------------------------------------------------------------ Hilfen


def _is_participant(t: Trip, user_id: uuid.UUID) -> bool:
    return any(p.user_id == user_id for p in t.participants)


def _can_edit(t: Trip, current: CurrentUser) -> bool:
    if current.can("trips", "manage"):
        return True
    return current.can("trips", "update") and (
        t.created_by == current.id or _is_participant(t, current.id)
    )


def _can_pack(t: Trip, current: CurrentUser) -> bool:
    return _can_edit(t, current) or _is_participant(t, current.id)


def _get(db: Session, current: CurrentUser, trip_id: uuid.UUID) -> Trip:
    t = db.get(Trip, trip_id)
    if t is None or t.family_id != current.user.family_id:
        raise HTTPException(404, detail="Urlaub nicht gefunden.")
    return t


def _check_users(db: Session, current: CurrentUser, ids: list[uuid.UUID]) -> list[uuid.UUID]:
    ids = list(dict.fromkeys(ids))
    if not ids:
        return []
    found = set(
        db.scalars(
            select(User.id).where(User.id.in_(ids), User.family_id == current.user.family_id)
        )
    )
    if len(found) != len(ids):
        raise HTTPException(422, detail="Unbekanntes Familienmitglied.")
    return ids


def _out(db: Session, t: Trip, current: CurrentUser) -> TripOut:
    total, open_ = db.execute(
        select(
            func.count(PackingItem.id),
            func.count(PackingItem.id).filter(PackingItem.packed.is_(False)),
        ).where(PackingItem.trip_id == t.id)
    ).one()
    return TripOut(
        id=t.id,
        title=t.title,
        destination=t.destination,
        start_date=t.start_date,
        end_date=t.end_date,
        notes=t.notes,
        accommodation_name=t.accommodation_name,
        accommodation_address=t.accommodation_address,
        accommodation_notes=t.accommodation_notes,
        outbound_at=t.outbound_at,
        outbound_notes=t.outbound_notes,
        return_at=t.return_at,
        return_notes=t.return_notes,
        reminder_days=t.reminder_days,
        participant_ids=[p.user_id for p in t.participants],
        created_by=t.created_by,
        calendar_event_id=t.calendar_event_id,
        can_edit=_can_edit(t, current),
        packing_total=total,
        packing_open=open_,
    )


def _detail(db: Session, t: Trip, current: CurrentUser) -> TripDetail:
    from app.modules.documents.router import visible_documents_query
    from app.modules.gallery.router import visible_albums_query

    items = db.scalars(
        select(PackingItem)
        .where(PackingItem.trip_id == t.id)
        .order_by(PackingItem.packed, PackingItem.position, PackingItem.created_at)
    ).all()
    docs = (
        db.scalars(
            visible_documents_query(current)
            .where(Document.trip_id == t.id)
            .order_by(Document.title)
        ).all()
        if current.can("documents", "read")
        else []
    )
    albums = (
        db.execute(
            visible_albums_query(current)
            .where(Album.trip_id == t.id)
            .with_only_columns(Album.id, Album.title)
            .order_by(Album.title)
        ).all()
        if current.can("gallery", "read")
        else []
    )
    counts = dict(
        db.execute(
            select(Photo.album_id, func.count(Photo.id))
            .where(Photo.album_id.in_([a.id for a in albums]))
            .group_by(Photo.album_id)
        ).all()
    )
    return TripDetail(
        **_out(db, t, current).model_dump(),
        packing=[
            PackingOut(
                id=i.id,
                title=i.title,
                assignee_id=i.assignee_id,
                packed=i.packed,
                packed_by=i.packed_by,
            )
            for i in items
        ],
        documents=[
            LinkedDocument(id=d.id, title=d.title, category=d.category, mime_type=d.mime_type)
            for d in docs
        ],
        albums=[
            LinkedAlbum(id=a.id, title=a.title, photo_count=counts.get(a.id, 0)) for a in albums
        ],
    )


def _berlin_midnight(d: date) -> datetime:
    return datetime.combine(d, time(0, 0), tzinfo=BERLIN)


def sync_calendar_event(db: Session, t: Trip) -> None:
    """Ganztagstermin im Familienkalender anlegen/aktualisieren; darüber laufen die
    Erinnerungen (z. B. 1 Tag vorher um 18 Uhr)."""
    e = db.get(CalendarEvent, t.calendar_event_id) if t.calendar_event_id else None
    if e is None:
        e = CalendarEvent(family_id=t.family_id, created_by=t.created_by)
        db.add(e)
    e.title = f"Urlaub: {t.title}"
    e.description = "Automatisch aus dem Urlaubsplaner – bitte dort ändern."
    e.location = t.destination
    e.start_at = _berlin_midnight(t.start_date)
    e.end_at = _berlin_midnight(t.end_date + timedelta(days=1))  # Ende exklusiv
    e.all_day = True
    e.category = "vacation"
    e.is_private = False
    e.recurrence = None
    # 18 Uhr am Abend „n Tage vorher“
    e.reminder_minutes = [t.reminder_days * 1440 - 18 * 60] if t.reminder_days else []
    e.participants = [CalendarEventParticipant(user_id=p.user_id) for p in t.participants]
    db.flush()
    t.calendar_event_id = e.id


def _notify(db: Session, t: Trip, current: CurrentUser, *, new: bool) -> None:
    readers = {u.id for u in family_users_with(db, t.family_id, "trips")}
    targets = {p.user_id for p in t.participants} & readers
    if not targets:
        return
    when = f"{t.start_date:%d.%m.%Y} – {t.end_date:%d.%m.%Y}"
    notify(
        db,
        family_id=t.family_id,
        recipients=targets,
        type="trip_created" if new else "trip_updated",
        title=("Neuer Urlaub: " if new else "Urlaub geändert: ") + t.title,
        body=when + (f" · {t.destination}" if t.destination else ""),
        data={"kind": "trip", "trip_id": str(t.id)},
        # höchstens eine Änderungsmeldung pro Minute und Urlaub
        dedupe_key=f"trip:{t.id}:{'new' if new else 'upd'}:{datetime.now(BERLIN):%Y%m%d%H%M}",
        exclude=current.id,
    )


def _publish(t: Trip) -> None:
    hub.publish(t.family_id, {"type": "trip", "trip_id": str(t.id)}, area="trips")


# ------------------------------------------------------------------ Endpunkte


@router.get("", response_model=list[TripOut])
def list_trips(current: CurrentUser = Read, db: Session = Db) -> list[TripOut]:
    rows = db.scalars(
        select(Trip)
        .where(Trip.family_id == current.user.family_id)
        .order_by(Trip.start_date.desc())
    ).all()
    return [_out(db, t, current) for t in rows]


@router.post("", response_model=TripDetail, status_code=201)
def create_trip(body: TripIn, current: CurrentUser = Create, db: Session = Db) -> TripDetail:
    ids = _check_users(db, current, body.participant_ids)
    data = body.model_dump(exclude={"participant_ids"})
    for k in TEXT_FIELDS:
        data[k] = (data[k] or "").strip() or None
    t = Trip(family_id=current.user.family_id, created_by=current.id, **data)
    t.participants = [TripParticipant(user_id=u) for u in ids]
    db.add(t)
    db.flush()
    sync_calendar_event(db, t)
    _notify(db, t, current, new=True)
    db.commit()
    _publish(t)
    return _detail(db, t, current)


@router.get("/{trip_id}", response_model=TripDetail)
def get_trip(trip_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> TripDetail:
    return _detail(db, _get(db, current, trip_id), current)


@router.put("/{trip_id}", response_model=TripDetail)
def update_trip(
    trip_id: uuid.UUID, body: TripIn, current: CurrentUser = Read, db: Session = Db
) -> TripDetail:
    t = _get(db, current, trip_id)
    if not _can_edit(t, current):
        raise HTTPException(403, detail="Diesen Urlaub darfst du nicht bearbeiten.")
    ids = _check_users(db, current, body.participant_ids)
    data = body.model_dump(exclude={"participant_ids"})
    for k in TEXT_FIELDS:
        data[k] = (data[k] or "").strip() or None
    for k, v in data.items():
        setattr(t, k, v)
    t.participants = [TripParticipant(user_id=u) for u in ids]
    db.flush()
    sync_calendar_event(db, t)
    _notify(db, t, current, new=False)
    db.commit()
    _publish(t)
    return _detail(db, t, current)


@router.delete("/{trip_id}", status_code=204)
def delete_trip(trip_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    t = _get(db, current, trip_id)
    allowed = current.can("trips", "manage") or (
        current.can("trips", "delete") and t.created_by == current.id
    )
    if not allowed:
        raise HTTPException(403, detail="Diesen Urlaub darfst du nicht löschen.")
    if t.calendar_event_id:
        e = db.get(CalendarEvent, t.calendar_event_id)
        if e is not None:
            db.delete(e)
    db.delete(t)
    db.commit()
    _publish(t)
    return Response(status_code=204)


@router.post("/{trip_id}/packing", response_model=PackingOut, status_code=201)
def add_packing(
    trip_id: uuid.UUID, body: PackingIn, current: CurrentUser = Read, db: Session = Db
) -> PackingOut:
    t = _get(db, current, trip_id)
    if not _can_pack(t, current):
        raise HTTPException(403, detail="Nur Teilnehmer bearbeiten die Packliste.")
    if body.assignee_id:
        _check_users(db, current, [body.assignee_id])
    pos = db.scalar(
        select(func.coalesce(func.max(PackingItem.position), 0)).where(PackingItem.trip_id == t.id)
    )
    item = PackingItem(
        trip_id=t.id,
        title=body.title.strip(),
        assignee_id=body.assignee_id,
        position=(pos or 0) + 1,
        created_by=current.id,
    )
    db.add(item)
    db.commit()
    _publish(t)
    return PackingOut(
        id=item.id, title=item.title, assignee_id=item.assignee_id, packed=False, packed_by=None
    )


def _item(db: Session, current: CurrentUser, item_id: uuid.UUID) -> tuple[PackingItem, Trip]:
    item = db.get(PackingItem, item_id)
    t = db.get(Trip, item.trip_id) if item else None
    if item is None or t is None or t.family_id != current.user.family_id:
        raise HTTPException(404, detail="Eintrag nicht gefunden.")
    if not _can_pack(t, current):
        raise HTTPException(403, detail="Nur Teilnehmer bearbeiten die Packliste.")
    return item, t


@router.patch("/packing/{item_id}", response_model=PackingOut)
def update_packing(
    item_id: uuid.UUID, body: PackingPatch, current: CurrentUser = Read, db: Session = Db
) -> PackingOut:
    item, t = _item(db, current, item_id)
    data = body.model_dump(exclude_unset=True)
    if "title" in data and data["title"]:
        item.title = data["title"].strip()
    if "assignee_id" in data:
        if data["assignee_id"]:
            _check_users(db, current, [data["assignee_id"]])
        item.assignee_id = data["assignee_id"]
    if "packed" in data and data["packed"] is not None:
        item.packed = data["packed"]
        item.packed_by = current.id if data["packed"] else None
    db.commit()
    _publish(t)
    return PackingOut(
        id=item.id,
        title=item.title,
        assignee_id=item.assignee_id,
        packed=item.packed,
        packed_by=item.packed_by,
    )


@router.delete("/packing/{item_id}", status_code=204)
def delete_packing(item_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    item, t = _item(db, current, item_id)
    db.delete(item)
    db.commit()
    _publish(t)
    return Response(status_code=204)


def trip_of_event(db: Session, event_id: uuid.UUID) -> Trip | None:
    """Für den Kalender: Gehört der Termin zu einem Urlaub? (dann nur dort bearbeiten)"""
    return db.scalar(select(Trip).where(Trip.calendar_event_id == event_id))
