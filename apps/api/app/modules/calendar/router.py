"""Familienkalender /api/v1/calendar.

Sichtbarkeit: Termine sind für alle mit calendar:read sichtbar – außer private
Termine, die nur Ersteller und Teilnehmer sehen (auch Administratoren nicht).
"""

import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.timeutil import (
    RecurrenceError,
    berlin_label,
    clamp_window,
    occurrences,
    validate_rrule,
)
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.calendar.models import CalendarEvent, CalendarEventParticipant
from app.modules.notifications.service import notify
from app.modules.users.models import User

router = APIRouter(prefix="/calendar", tags=["calendar"])
Db = Depends(get_db)

Category = Literal["appointment", "birthday", "school_holiday", "vacation", "other"]
MAX_REMINDER_MIN = 60 * 24 * 28  # 4 Wochen


class EventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    location: str | None = Field(default=None, max_length=300)
    start_at: AwareDatetime
    end_at: AwareDatetime
    all_day: bool = False
    category: Category = "appointment"
    is_private: bool = False
    recurrence: str | None = None
    participant_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    reminder_minutes: list[int] = Field(default_factory=list, max_length=5)

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Bitte einen Titel eingeben")
        return v

    @field_validator("recurrence")
    @classmethod
    def _rrule(cls, v: str | None) -> str | None:
        try:
            return validate_rrule(v)
        except RecurrenceError as e:
            raise ValueError(str(e)) from e

    @field_validator("reminder_minutes")
    @classmethod
    def _reminders(cls, v: list[int]) -> list[int]:
        if any(m < 0 or m > MAX_REMINDER_MIN for m in v):
            raise ValueError("Erinnerungen: 0 bis 4 Wochen vorher")
        return sorted(set(v))

    @model_validator(mode="after")
    def _order(self) -> "EventIn":
        if self.end_at < self.start_at:
            raise ValueError("Das Ende darf nicht vor dem Beginn liegen")
        return self


class EventPatch(BaseModel):
    """Teiländerung: nur übergebene Felder werden geändert (gleiche Prüfungen wie EventIn)."""

    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    location: str | None = Field(default=None, max_length=300)
    start_at: AwareDatetime | None = None
    end_at: AwareDatetime | None = None
    all_day: bool | None = None
    category: Category | None = None
    is_private: bool | None = None
    recurrence: str | None = None
    participant_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)
    reminder_minutes: list[int] | None = Field(default=None, max_length=5)


class EventOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None
    location: str | None
    start_at: datetime
    end_at: datetime
    all_day: bool
    category: Category
    is_private: bool
    recurrence: str | None
    exdates: list[datetime]
    participant_ids: list[uuid.UUID]
    reminder_minutes: list[int]
    created_by: uuid.UUID | None


class OccurrenceOut(BaseModel):
    event_id: uuid.UUID
    title: str
    location: str | None
    start_at: datetime
    end_at: datetime
    all_day: bool
    category: Category
    is_private: bool
    recurring: bool
    participant_ids: list[uuid.UUID]


class SkipIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    occurrence_start: AwareDatetime


def _out(e: CalendarEvent) -> EventOut:
    return EventOut(
        id=e.id,
        title=e.title,
        description=e.description,
        location=e.location,
        start_at=e.start_at,
        end_at=e.end_at,
        all_day=e.all_day,
        category=e.category,
        is_private=e.is_private,
        recurrence=e.recurrence,
        exdates=list(e.exdates or []),
        participant_ids=e.participant_ids,
        reminder_minutes=list(e.reminder_minutes or []),
        created_by=e.created_by,
    )


def _visible(e: CalendarEvent, user_id: uuid.UUID) -> bool:
    return not e.is_private or e.created_by == user_id or user_id in e.participant_ids


def _visible_filter(user_id: uuid.UUID):
    return or_(
        CalendarEvent.is_private.is_(False),
        CalendarEvent.created_by == user_id,
        CalendarEvent.id.in_(
            select(CalendarEventParticipant.event_id).where(
                CalendarEventParticipant.user_id == user_id
            )
        ),
    )


def _get(db: Session, current: CurrentUser, event_id: uuid.UUID) -> CalendarEvent:
    e = db.get(CalendarEvent, event_id)
    if e is None or e.family_id != current.user.family_id or not _visible(e, current.id):
        raise HTTPException(404, detail="Termin nicht gefunden.")
    return e


def _not_trip_event(db: Session, e: CalendarEvent) -> None:
    """Urlaubstermine werden im Urlaubsplaner gepflegt (sonst würde die nächste Änderung dort
    die Kalenderänderung überschreiben)."""
    from app.modules.trips.router import trip_of_event

    if trip_of_event(db, e.id) is not None:
        raise HTTPException(
            409, detail="Dieser Termin gehört zu einem Urlaub – bitte im Urlaubsplaner ändern."
        )


def _check_participants(db: Session, current: CurrentUser, ids: list[uuid.UUID]) -> list[uuid.UUID]:
    ids = list(dict.fromkeys(ids))
    if not ids:
        return []
    found = set(
        db.scalars(
            select(User.id).where(User.id.in_(ids), User.family_id == current.user.family_id)
        )
    )
    if len(found) != len(ids):
        raise HTTPException(422, detail="Unbekanntes Familienmitglied als Teilnehmer.")
    return ids


def _notify_change(
    db: Session, e: CalendarEvent, current: CurrentUser, *, new: bool, recipients: list[uuid.UUID]
) -> None:
    when = berlin_label(e.start_at, e.all_day)
    stamp = e.updated_at.isoformat() if e.updated_at else ""
    notify(
        db,
        family_id=e.family_id,
        recipients=recipients,
        type="event_created" if new else "event_updated",
        title=("Neuer Termin: " if new else "Termin geändert: ") + e.title,
        body=f"{when}" + (f" · {e.location}" if e.location else ""),
        data={"kind": "event", "event_id": str(e.id)},
        dedupe_key=f"event:{'new' if new else 'upd'}:{e.id}:{stamp}",
        exclude=current.id,
    )


def _family_recipients(db: Session, current: CurrentUser) -> list[uuid.UUID]:
    """Empfänger gemeinsamer Termine: alle aktiven Familienmitglieder (Leserecht prüft die App)."""
    return list(
        db.scalars(
            select(User.id).where(
                User.family_id == current.user.family_id, User.is_active.is_(True)
            )
        )
    )


@router.get("/occurrences", response_model=list[OccurrenceOut])
def list_occurrences(
    start: AwareDatetime = Query(..., description="Beginn des Zeitraums (ISO 8601)"),
    end: AwareDatetime = Query(..., description="Ende des Zeitraums (ISO 8601)"),
    mine: bool = Query(False, description="Nur Termine, an denen ich teilnehme"),
    current: CurrentUser = Depends(require("calendar", "read")),  # noqa: B008
    db: Session = Db,
) -> list[OccurrenceOut]:
    try:
        start, end = clamp_window(start.astimezone(UTC), end.astimezone(UTC))
    except ValueError as e:
        raise HTTPException(422, detail=str(e)) from e
    stmt = select(CalendarEvent).where(
        CalendarEvent.family_id == current.user.family_id,
        _visible_filter(current.id),
        or_(CalendarEvent.recurrence.is_not(None), CalendarEvent.end_at >= start),
        CalendarEvent.start_at < end,
    )
    result: list[OccurrenceOut] = []
    for e in db.scalars(stmt):
        if mine and current.id not in e.participant_ids:
            continue
        for occ_start, occ_end in occurrences(
            e.start_at, e.end_at, e.recurrence, e.exdates or [], start, end
        ):
            result.append(
                OccurrenceOut(
                    event_id=e.id,
                    title=e.title,
                    location=e.location,
                    start_at=occ_start,
                    end_at=occ_end,
                    all_day=e.all_day,
                    category=e.category,
                    is_private=e.is_private,
                    recurring=e.recurrence is not None,
                    participant_ids=e.participant_ids,
                )
            )
    result.sort(key=lambda o: (o.start_at, o.title))
    return result


@router.post("/events", response_model=EventOut, status_code=201)
def create_event(
    payload: EventIn,
    current: CurrentUser = Depends(require("calendar", "create")),  # noqa: B008
    db: Session = Db,
) -> EventOut:
    participants = _check_participants(db, current, payload.participant_ids)
    data = payload.model_dump(exclude={"participant_ids"})
    e = CalendarEvent(family_id=current.user.family_id, created_by=current.id, **data)
    e.participants = [CalendarEventParticipant(user_id=u) for u in participants]
    db.add(e)
    db.flush()
    db.refresh(e)
    recipients = participants if (participants or e.is_private) else _family_recipients(db, current)
    _notify_change(db, e, current, new=True, recipients=recipients)
    db.commit()
    return _out(e)


@router.get("/events/{event_id}", response_model=EventOut)
def get_event(
    event_id: uuid.UUID,
    current: CurrentUser = Depends(require("calendar", "read")),  # noqa: B008
    db: Session = Db,
) -> EventOut:
    return _out(_get(db, current, event_id))


@router.patch("/events/{event_id}", response_model=EventOut)
def update_event(
    event_id: uuid.UUID,
    payload: EventPatch,
    current: CurrentUser = Depends(require("calendar", "update")),  # noqa: B008
    db: Session = Db,
) -> EventOut:
    e = _get(db, current, event_id)
    _not_trip_event(db, e)
    changes = payload.model_dump(exclude_unset=True)
    # Ergebnis vollständig prüfen (gleiche Regeln wie beim Anlegen)
    merged = {**_out(e).model_dump(exclude={"id", "exdates", "created_by"}), **changes}
    try:
        checked = EventIn.model_validate(merged)
    except ValidationError as ex:
        msg = ex.errors()[0]["msg"].removeprefix("Value error, ")
        raise HTTPException(422, detail=msg) from ex
    before = set(e.participant_ids)
    participants = _check_participants(db, current, checked.participant_ids)
    for field in (
        "title",
        "description",
        "location",
        "start_at",
        "end_at",
        "all_day",
        "category",
        "is_private",
        "recurrence",
        "reminder_minutes",
    ):
        setattr(e, field, getattr(checked, field))
    if "recurrence" in changes or "start_at" in changes:
        e.exdates = []  # Ausnahmen passen nicht mehr zur neuen Regel
    if "participant_ids" in changes:
        e.participants = [CalendarEventParticipant(user_id=u) for u in participants]
    e.updated_at = datetime.now(UTC)
    db.flush()
    recipients = participants if (participants or e.is_private) else _family_recipients(db, current)
    newly_added = [u for u in participants if u not in before]
    _notify_change(
        db, e, current, new=False, recipients=[u for u in recipients if u not in newly_added]
    )
    if newly_added:
        _notify_change(db, e, current, new=True, recipients=newly_added)
    db.commit()
    db.refresh(e)
    return _out(e)


@router.post("/events/{event_id}/skip", response_model=EventOut)
def skip_occurrence(
    event_id: uuid.UUID,
    payload: SkipIn,
    current: CurrentUser = Depends(require("calendar", "update")),  # noqa: B008
    db: Session = Db,
) -> EventOut:
    """Einzelnes Vorkommen eines wiederkehrenden Termins entfernen."""
    e = _get(db, current, event_id)
    if not e.recurrence:
        raise HTTPException(409, detail="Nur bei wiederkehrenden Terminen möglich.")
    occ = payload.occurrence_start.astimezone(UTC).replace(microsecond=0)
    e.exdates = sorted({*(e.exdates or []), occ})
    db.commit()
    db.refresh(e)
    return _out(e)


@router.delete("/events/{event_id}", status_code=204)
def delete_event(
    event_id: uuid.UUID,
    current: CurrentUser = Depends(require("calendar", "delete")),  # noqa: B008
    db: Session = Db,
) -> Response:
    e = _get(db, current, event_id)
    _not_trip_event(db, e)
    db.delete(e)
    db.commit()
    return Response(status_code=204)
