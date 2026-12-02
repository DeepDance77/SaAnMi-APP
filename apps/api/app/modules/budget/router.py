"""Haushaltsbudget /api/v1/budget.

Zugriff nur, wenn BEIDES passt: Bereichsrecht „budget“ (Aktion) UND Mitgliedschaft im Buch
(viewer < editor < owner). Nicht-Mitglieder bekommen 404 – auch Administratoren.
Beträge immer in Cent. Meldungen enthalten nie Beträge (Sperrbildschirm).
"""

import csv
import io
import uuid
from collections.abc import Iterable
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.db.session import get_db
from app.modules.auth.audit import log_event
from app.modules.auth.deps import CurrentUser, require
from app.modules.budget import service as svc
from app.modules.budget.models import (
    BudgetBook,
    BudgetCategory,
    BudgetEntry,
    BudgetEntryShare,
    BudgetMember,
    BudgetRecurring,
)
from app.modules.users.access import user_can
from app.modules.users.models import User

router = APIRouter(prefix="/budget", tags=["budget"])
Db = Depends(get_db)
Read = Depends(require("budget", "read"))
Create = Depends(require("budget", "create"))

Role = Literal["viewer", "editor", "owner"]
RANK = {"viewer": 0, "editor": 1, "owner": 2}
HEX = r"^#[0-9A-Fa-f]{6}$"


# ====================================================================== Schemas


class MemberIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: uuid.UUID
    role: Role


class BookIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    members: list[MemberIn] = Field(default_factory=list, max_length=50)
    default_categories: bool = True


class BookPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=80)
    members: list[MemberIn] | None = Field(default=None, max_length=50)


class MemberOut(BaseModel):
    user_id: uuid.UUID
    role: str
    # Hat die Person überhaupt das Bereichsrecht? Sonst sieht sie das Buch trotzdem nicht.
    has_access: bool


class BookOut(BaseModel):
    id: uuid.UUID
    name: str
    my_role: str
    members: list[MemberOut]
    created_at: datetime


class CategoryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["income", "expense"]
    name: str = Field(min_length=1, max_length=60)
    color: str = Field(default="#6B7280", pattern=HEX)
    monthly_limit_cents: int | None = Field(default=None, gt=0, le=1_000_000_000)


class CategoryPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=60)
    color: str | None = Field(default=None, pattern=HEX)
    monthly_limit_cents: int | None = Field(default=None, gt=0, le=1_000_000_000)
    archived: bool | None = None
    position: int | None = Field(default=None, ge=0, le=1000)


class CategoryOut(BaseModel):
    id: uuid.UUID
    kind: str
    name: str
    color: str
    monthly_limit_cents: int | None
    archived: bool
    position: int


class EntryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["income", "expense", "settlement"]
    amount_cents: int = Field(gt=0, le=1_000_000_000)
    category_id: uuid.UUID | None = None
    booked_on: date
    note: str | None = Field(default=None, max_length=300)
    paid_by: uuid.UUID | None = None
    share_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)


class EntryPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    amount_cents: int | None = Field(default=None, gt=0, le=1_000_000_000)
    category_id: uuid.UUID | None = None
    booked_on: date | None = None
    note: str | None = Field(default=None, max_length=300)
    paid_by: uuid.UUID | None = None
    share_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)


class EntryOut(BaseModel):
    id: uuid.UUID
    kind: str
    amount_cents: int
    category_id: uuid.UUID | None
    booked_on: date
    note: str | None
    paid_by: uuid.UUID | None
    share_ids: list[uuid.UUID]
    recurring: bool
    created_by: uuid.UUID | None


class RecurringIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["income", "expense"]
    amount_cents: int = Field(gt=0, le=1_000_000_000)
    category_id: uuid.UUID | None = None
    note: str = Field(min_length=1, max_length=300)
    paid_by: uuid.UUID | None = None
    day_of_month: int = Field(ge=1, le=31)
    start_on: date
    end_on: date | None = None


class RecurringPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    amount_cents: int | None = Field(default=None, gt=0, le=1_000_000_000)
    category_id: uuid.UUID | None = None
    note: str | None = Field(default=None, min_length=1, max_length=300)
    day_of_month: int | None = Field(default=None, ge=1, le=31)
    end_on: date | None = None
    active: bool | None = None


class RecurringOut(BaseModel):
    id: uuid.UUID
    kind: str
    amount_cents: int
    category_id: uuid.UUID | None
    note: str
    paid_by: uuid.UUID | None
    day_of_month: int
    start_on: date
    end_on: date | None
    active: bool
    last_booked_month: date | None


class CategorySummary(BaseModel):
    id: uuid.UUID | None
    name: str
    kind: str
    color: str
    total_cents: int
    monthly_limit_cents: int | None
    percent: int | None


class PersonTotal(BaseModel):
    user_id: uuid.UUID
    paid_cents: int


class Balance(BaseModel):
    user_id: uuid.UUID
    balance_cents: int


class Settlement(BaseModel):
    from_user: uuid.UUID
    to_user: uuid.UUID
    amount_cents: int


class Summary(BaseModel):
    month: str
    income_cents: int
    expense_cents: int
    balance_cents: int
    categories: list[CategorySummary]
    paid_by: list[PersonTotal]
    balances: list[Balance]
    suggestions: list[Settlement]


class TrendPoint(BaseModel):
    month: str
    income_cents: int
    expense_cents: int


# ====================================================================== Zugriff


def _book(
    db: Session,
    current: CurrentUser,
    book_id: uuid.UUID,
    min_role: str = "viewer",
    action: str = "read",
) -> tuple[BudgetBook, str]:
    book = db.get(BudgetBook, book_id)
    member = (
        db.get(BudgetMember, (book_id, current.id))
        if book and book.family_id == current.user.family_id
        else None
    )
    if book is None or member is None:
        raise HTTPException(404, detail="Haushaltsbuch nicht gefunden.")
    if not current.can("budget", action) or RANK[member.role] < RANK[min_role]:
        raise HTTPException(403, detail="Dafür fehlt dir in diesem Haushaltsbuch die Berechtigung.")
    return book, member.role


def _members(db: Session, book_id: uuid.UUID) -> list[MemberOut]:
    rows = db.execute(
        select(BudgetMember, User)
        .join(User, User.id == BudgetMember.user_id)
        .where(BudgetMember.book_id == book_id)
        .order_by(User.first_name)
    ).all()
    return [
        MemberOut(user_id=m.user_id, role=m.role, has_access=user_can(u, "budget", "read"))
        for m, u in rows
    ]


def _book_out(db: Session, book: BudgetBook, role: str) -> BookOut:
    return BookOut(
        id=book.id,
        name=book.name,
        my_role=role,
        members=_members(db, book.id),
        created_at=book.created_at,
    )


def _publish(db: Session, book: BudgetBook, extra: Iterable[uuid.UUID] = ()) -> None:
    ids = set(svc.member_ids(db, book.id)) | set(extra)
    hub.publish(book.family_id, {"type": "budget", "book_id": str(book.id)}, user_ids=ids)


def _set_members(
    db: Session, current: CurrentUser, book: BudgetBook, members: list[MemberIn]
) -> None:
    wanted = {m.user_id: m.role for m in members}
    wanted.setdefault(current.id, "owner")
    if "owner" not in wanted.values():
        raise HTTPException(
            422, detail="Ein Haushaltsbuch braucht mindestens eine Person mit Rolle „Verwalten“."
        )
    found = set(
        db.scalars(
            select(User.id).where(
                User.id.in_(wanted),
                User.family_id == current.user.family_id,
                User.is_active.is_(True),
            )
        )
    )
    if found != set(wanted):
        raise HTTPException(422, detail="Unbekanntes oder inaktives Familienmitglied.")
    existing = {
        m.user_id: m
        for m in db.scalars(select(BudgetMember).where(BudgetMember.book_id == book.id))
    }
    for user_id, m in existing.items():
        if user_id not in wanted:
            db.delete(m)
    for user_id, role in wanted.items():
        if user_id in existing:
            existing[user_id].role = role
        else:
            db.add(BudgetMember(book_id=book.id, user_id=user_id, role=role))


def _category(db: Session, book: BudgetBook, category_id: uuid.UUID | None, kind: str) -> None:
    if category_id is None:
        return
    cat = db.get(BudgetCategory, category_id)
    if cat is None or cat.book_id != book.id:
        raise HTTPException(422, detail="Kategorie gehört nicht zu diesem Haushaltsbuch.")
    if cat.kind != kind:
        raise HTTPException(422, detail="Die Kategorie passt nicht zur Art der Buchung.")


def _check_people(db: Session, book: BudgetBook, ids: list[uuid.UUID]) -> None:
    members = set(svc.member_ids(db, book.id))
    if not set(ids) <= members:
        raise HTTPException(
            422,
            detail="Bezahlt oder geteilt werden kann nur mit Mitgliedern dieses Haushaltsbuchs.",
        )


def _validate_entry(
    db: Session,
    book: BudgetBook,
    kind: str,
    category_id: uuid.UUID | None,
    paid_by: uuid.UUID | None,
    shares: list[uuid.UUID],
) -> None:
    if kind == "settlement":
        if category_id is not None:
            raise HTTPException(422, detail="Ein Ausgleich hat keine Kategorie.")
        if paid_by is None or len(set(shares)) != 1 or shares[0] == paid_by:
            raise HTTPException(422, detail="Beim Ausgleich bitte angeben, wer an wen zahlt.")
    else:
        _category(db, book, category_id, kind)
        if kind == "income" and shares:
            raise HTTPException(422, detail="Einnahmen werden nicht aufgeteilt.")
        if shares and paid_by is None:
            raise HTTPException(
                422, detail="Bei gemeinsamen Kosten bitte angeben, wer bezahlt hat."
            )
    _check_people(db, book, [p for p in [paid_by, *shares] if p])


def _entry_out(db: Session, e: BudgetEntry) -> EntryOut:
    shares = sorted(
        db.scalars(select(BudgetEntryShare.user_id).where(BudgetEntryShare.entry_id == e.id)),
        key=str,
    )
    return EntryOut(
        id=e.id,
        kind=e.kind,
        amount_cents=e.amount_cents,
        category_id=e.category_id,
        booked_on=e.booked_on,
        note=e.note,
        paid_by=e.paid_by,
        share_ids=shares,
        recurring=e.recurring_id is not None,
        created_by=e.created_by,
    )


def _month(text: str | None) -> date:
    if not text:
        return svc.month_start(svc.berlin_today())
    try:
        return svc.parse_month(text)
    except ValueError as e:
        raise HTTPException(422, detail="Monat bitte als JJJJ-MM angeben.") from e


# ====================================================================== Bücher


@router.get("/books", response_model=list[BookOut])
def list_books(current: CurrentUser = Read, db: Session = Db) -> list[BookOut]:
    rows = db.execute(
        select(BudgetBook, BudgetMember.role)
        .join(BudgetMember, BudgetMember.book_id == BudgetBook.id)
        .where(BudgetMember.user_id == current.id, BudgetBook.family_id == current.user.family_id)
        .order_by(BudgetBook.created_at)
    ).all()
    return [_book_out(db, b, role) for b, role in rows]


@router.post("/books", response_model=BookOut, status_code=201)
def create_book(body: BookIn, current: CurrentUser = Create, db: Session = Db) -> BookOut:
    book = BudgetBook(
        family_id=current.user.family_id, name=body.name.strip(), created_by=current.id
    )
    db.add(book)
    db.flush()
    members = [m for m in body.members if m.user_id != current.id]
    _set_members(db, current, book, [MemberIn(user_id=current.id, role="owner"), *members])
    if body.default_categories:
        svc.seed_categories(db, book)
    log_event(db, "budget_book_created", user_id=current.id, book_id=str(book.id))
    db.commit()
    _publish(db, book)
    return _book_out(db, book, "owner")


@router.get("/books/{book_id}", response_model=BookOut)
def get_book(book_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> BookOut:
    book, role = _book(db, current, book_id)
    return _book_out(db, book, role)


@router.patch("/books/{book_id}", response_model=BookOut)
def update_book(
    book_id: uuid.UUID, body: BookPatch, current: CurrentUser = Read, db: Session = Db
) -> BookOut:
    book, role = _book(db, current, book_id, "owner", "update")
    before = set(svc.member_ids(db, book.id))
    if body.name is not None:
        book.name = body.name.strip()
    if body.members is not None:
        _set_members(db, current, book, body.members)
        db.flush()
        log_event(
            db,
            "budget_members_changed",
            user_id=current.id,
            book_id=str(book.id),
            members={str(m.user_id): m.role for m in body.members},
        )
    db.commit()
    _publish(db, book, before)
    own = db.get(BudgetMember, (book.id, current.id))
    return _book_out(db, book, own.role if own else role)


@router.delete("/books/{book_id}", status_code=204)
def delete_book(book_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    book, _ = _book(db, current, book_id, "owner", "delete")
    before = svc.member_ids(db, book.id)
    log_event(db, "budget_book_deleted", user_id=current.id, book_id=str(book.id), name=book.name)
    db.delete(book)
    db.commit()
    hub.publish(book.family_id, {"type": "budget", "book_id": str(book_id)}, user_ids=before)
    return Response(status_code=204)


# ====================================================================== Kategorien


def _cat_out(c: BudgetCategory) -> CategoryOut:
    return CategoryOut(
        id=c.id,
        kind=c.kind,
        name=c.name,
        color=c.color,
        monthly_limit_cents=c.monthly_limit_cents,
        archived=c.archived,
        position=c.position,
    )


@router.get("/books/{book_id}/categories", response_model=list[CategoryOut])
def list_categories(
    book_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> list[CategoryOut]:
    book, _ = _book(db, current, book_id)
    cats = db.scalars(
        select(BudgetCategory)
        .where(BudgetCategory.book_id == book.id)
        .order_by(BudgetCategory.kind.desc(), BudgetCategory.position, BudgetCategory.name)
    ).all()
    return [_cat_out(c) for c in cats]


def _unique_name(
    db: Session, book_id: uuid.UUID, kind: str, name: str, skip: uuid.UUID | None = None
) -> None:
    q = select(BudgetCategory.id).where(
        BudgetCategory.book_id == book_id,
        BudgetCategory.kind == kind,
        func.lower(BudgetCategory.name) == name.lower(),
    )
    if skip:
        q = q.where(BudgetCategory.id != skip)
    if db.scalar(q):
        raise HTTPException(409, detail="Diese Kategorie gibt es schon.")


@router.post("/books/{book_id}/categories", response_model=CategoryOut, status_code=201)
def create_category(
    book_id: uuid.UUID, body: CategoryIn, current: CurrentUser = Read, db: Session = Db
) -> CategoryOut:
    book, _ = _book(db, current, book_id, "owner", "update")
    if body.kind == "income" and body.monthly_limit_cents:
        raise HTTPException(422, detail="Budgetgrenzen gibt es nur für Ausgaben.")
    name = body.name.strip()
    _unique_name(db, book.id, body.kind, name)
    pos = db.scalar(
        select(func.coalesce(func.max(BudgetCategory.position), -1) + 1).where(
            BudgetCategory.book_id == book.id
        )
    )
    c = BudgetCategory(
        book_id=book.id,
        kind=body.kind,
        name=name,
        color=body.color,
        monthly_limit_cents=body.monthly_limit_cents,
        position=pos or 0,
    )
    db.add(c)
    db.commit()
    _publish(db, book)
    return _cat_out(c)


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def update_category(
    category_id: uuid.UUID, body: CategoryPatch, current: CurrentUser = Read, db: Session = Db
) -> CategoryOut:
    c = db.get(BudgetCategory, category_id)
    if c is None:
        raise HTTPException(404, detail="Kategorie nicht gefunden.")
    book, _ = _book(db, current, c.book_id, "owner", "update")
    data = body.model_dump(exclude_unset=True)
    if "monthly_limit_cents" in data and data["monthly_limit_cents"] and c.kind == "income":
        raise HTTPException(422, detail="Budgetgrenzen gibt es nur für Ausgaben.")
    if data.get("name"):
        _unique_name(db, book.id, c.kind, data["name"].strip(), skip=c.id)
        c.name = data["name"].strip()
    for k in ("color", "archived", "position"):
        if data.get(k) is not None:
            setattr(c, k, data[k])
    if "monthly_limit_cents" in data:
        c.monthly_limit_cents = data["monthly_limit_cents"]
    db.commit()
    _publish(db, book)
    return _cat_out(c)


@router.delete("/categories/{category_id}", status_code=204)
def delete_category(
    category_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> Response:
    c = db.get(BudgetCategory, category_id)
    if c is None:
        raise HTTPException(404, detail="Kategorie nicht gefunden.")
    book, _ = _book(db, current, c.book_id, "owner", "delete")
    db.delete(c)  # Buchungen bleiben, nur ohne Kategorie
    db.commit()
    _publish(db, book)
    return Response(status_code=204)


# ====================================================================== Buchungen


@router.get("/books/{book_id}/entries", response_model=list[EntryOut])
def list_entries(
    book_id: uuid.UUID,
    month: str | None = None,
    category_id: uuid.UUID | None = None,
    kind: Literal["income", "expense", "settlement"] | None = None,
    q: str | None = Query(default=None, max_length=100),
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[EntryOut]:
    book, _ = _book(db, current, book_id)
    start = _month(month)
    query = select(BudgetEntry).where(
        BudgetEntry.book_id == book.id,
        BudgetEntry.booked_on >= start,
        BudgetEntry.booked_on <= svc.last_day(start),
    )
    if category_id:
        query = query.where(BudgetEntry.category_id == category_id)
    if kind:
        query = query.where(BudgetEntry.kind == kind)
    if q and q.strip():
        query = query.where(BudgetEntry.note.ilike(f"%{q.strip()}%"))
    rows = db.scalars(
        query.order_by(BudgetEntry.booked_on.desc(), BudgetEntry.created_at.desc())
    ).all()
    return [_entry_out(db, e) for e in rows]


@router.post("/books/{book_id}/entries", response_model=EntryOut, status_code=201)
def create_entry(
    book_id: uuid.UUID, body: EntryIn, current: CurrentUser = Read, db: Session = Db
) -> EntryOut:
    book, _ = _book(db, current, book_id, "editor", "create")
    shares = list(dict.fromkeys(body.share_ids))
    _validate_entry(db, book, body.kind, body.category_id, body.paid_by, shares)
    e = BudgetEntry(
        book_id=book.id,
        kind=body.kind,
        amount_cents=body.amount_cents,
        category_id=body.category_id,
        booked_on=body.booked_on,
        note=(body.note or "").strip() or None,
        paid_by=body.paid_by,
        created_by=current.id,
    )
    db.add(e)
    db.flush()
    for u in shares:
        db.add(BudgetEntryShare(entry_id=e.id, user_id=u))
    db.flush()
    if e.kind == "expense":
        svc.check_limit(db, book, e.category_id, e.booked_on)
    db.commit()
    _publish(db, book)
    return _entry_out(db, e)


def _entry(
    db: Session, current: CurrentUser, entry_id: uuid.UUID, action: str
) -> tuple[BudgetEntry, BudgetBook]:
    e = db.get(BudgetEntry, entry_id)
    if e is None:
        raise HTTPException(404, detail="Buchung nicht gefunden.")
    book, _ = _book(db, current, e.book_id, "editor", action)
    return e, book


@router.patch("/entries/{entry_id}", response_model=EntryOut)
def update_entry(
    entry_id: uuid.UUID, body: EntryPatch, current: CurrentUser = Read, db: Session = Db
) -> EntryOut:
    e, book = _entry(db, current, entry_id, "update")
    data = body.model_dump(exclude_unset=True)
    shares = (
        list(dict.fromkeys(data["share_ids"]))
        if data.get("share_ids") is not None
        else list(
            db.scalars(select(BudgetEntryShare.user_id).where(BudgetEntryShare.entry_id == e.id))
        )
    )
    category_id = data["category_id"] if "category_id" in data else e.category_id
    paid_by = data["paid_by"] if "paid_by" in data else e.paid_by
    _validate_entry(db, book, e.kind, category_id, paid_by, shares)
    if data.get("amount_cents") is not None:
        e.amount_cents = data["amount_cents"]
    if data.get("booked_on") is not None:
        e.booked_on = data["booked_on"]
    if "note" in data:
        e.note = (data["note"] or "").strip() or None
    e.category_id = category_id
    e.paid_by = paid_by
    if data.get("share_ids") is not None:
        for s in db.scalars(select(BudgetEntryShare).where(BudgetEntryShare.entry_id == e.id)):
            db.delete(s)
        db.flush()
        for u in shares:
            db.add(BudgetEntryShare(entry_id=e.id, user_id=u))
    db.flush()
    if e.kind == "expense":
        svc.check_limit(db, book, e.category_id, e.booked_on)
    db.commit()
    _publish(db, book)
    return _entry_out(db, e)


@router.delete("/entries/{entry_id}", status_code=204)
def delete_entry(entry_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    e, book = _entry(db, current, entry_id, "delete")
    db.delete(e)
    db.commit()
    _publish(db, book)
    return Response(status_code=204)


# ====================================================================== Daueraufträge


def _rec_out(r: BudgetRecurring) -> RecurringOut:
    return RecurringOut(
        id=r.id,
        kind=r.kind,
        amount_cents=r.amount_cents,
        category_id=r.category_id,
        note=r.note,
        paid_by=r.paid_by,
        day_of_month=r.day_of_month,
        start_on=r.start_on,
        end_on=r.end_on,
        active=r.active,
        last_booked_month=r.last_booked_month,
    )


@router.get("/books/{book_id}/recurring", response_model=list[RecurringOut])
def list_recurring(
    book_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> list[RecurringOut]:
    book, _ = _book(db, current, book_id)
    rows = db.scalars(
        select(BudgetRecurring)
        .where(BudgetRecurring.book_id == book.id)
        .order_by(BudgetRecurring.day_of_month)
    ).all()
    return [_rec_out(r) for r in rows]


@router.post("/books/{book_id}/recurring", response_model=RecurringOut, status_code=201)
def create_recurring(
    book_id: uuid.UUID, body: RecurringIn, current: CurrentUser = Read, db: Session = Db
) -> RecurringOut:
    book, _ = _book(db, current, book_id, "editor", "create")
    _category(db, book, body.category_id, body.kind)
    if body.paid_by:
        _check_people(db, book, [body.paid_by])
    if body.end_on and body.end_on < body.start_on:
        raise HTTPException(422, detail="Das Ende darf nicht vor dem Beginn liegen.")
    r = BudgetRecurring(
        book_id=book.id,
        kind=body.kind,
        amount_cents=body.amount_cents,
        category_id=body.category_id,
        note=body.note.strip(),
        paid_by=body.paid_by,
        day_of_month=body.day_of_month,
        start_on=body.start_on,
        end_on=body.end_on,
        created_by=current.id,
    )
    db.add(r)
    db.flush()
    # Bereits fällige Monate sofort buchen (nicht erst beim nächsten Worker-Lauf)
    svc.book_recurring(db, svc.berlin_today(), r.id)
    db.commit()
    _publish(db, book)
    return _rec_out(r)


@router.patch("/recurring/{recurring_id}", response_model=RecurringOut)
def update_recurring(
    recurring_id: uuid.UUID, body: RecurringPatch, current: CurrentUser = Read, db: Session = Db
) -> RecurringOut:
    r = db.get(BudgetRecurring, recurring_id)
    if r is None:
        raise HTTPException(404, detail="Dauerauftrag nicht gefunden.")
    book, _ = _book(db, current, r.book_id, "editor", "update")
    data = body.model_dump(exclude_unset=True)
    if "category_id" in data:
        _category(db, book, data["category_id"], r.kind)
        r.category_id = data["category_id"]
    for k in ("amount_cents", "day_of_month", "active"):
        if data.get(k) is not None:
            setattr(r, k, data[k])
    if data.get("note"):
        r.note = data["note"].strip()
    if "end_on" in data:
        if data["end_on"] and data["end_on"] < r.start_on:
            raise HTTPException(422, detail="Das Ende darf nicht vor dem Beginn liegen.")
        r.end_on = data["end_on"]
    db.flush()
    svc.book_recurring(db, svc.berlin_today(), r.id)
    db.commit()
    _publish(db, book)
    return _rec_out(r)


@router.delete("/recurring/{recurring_id}", status_code=204)
def delete_recurring(
    recurring_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> Response:
    r = db.get(BudgetRecurring, recurring_id)
    if r is None:
        raise HTTPException(404, detail="Dauerauftrag nicht gefunden.")
    book, _ = _book(db, current, r.book_id, "editor", "delete")
    db.delete(r)  # bereits gebuchte Monate bleiben erhalten
    db.commit()
    _publish(db, book)
    return Response(status_code=204)


# ====================================================================== Auswertungen


@router.get("/books/{book_id}/summary", response_model=Summary)
def summary(
    book_id: uuid.UUID, month: str | None = None, current: CurrentUser = Read, db: Session = Db
) -> Summary:
    book, _ = _book(db, current, book_id)
    start = _month(month)
    end = svc.last_day(start)
    in_month = (
        BudgetEntry.book_id == book.id,
        BudgetEntry.booked_on >= start,
        BudgetEntry.booked_on <= end,
    )
    totals = dict(
        db.execute(
            select(BudgetEntry.kind, func.sum(BudgetEntry.amount_cents))
            .where(*in_month)
            .group_by(BudgetEntry.kind)
        ).all()
    )
    income, expense = int(totals.get("income") or 0), int(totals.get("expense") or 0)

    per_cat = {
        (cid, kind): int(total)
        for cid, kind, total in db.execute(
            select(BudgetEntry.category_id, BudgetEntry.kind, func.sum(BudgetEntry.amount_cents))
            .where(*in_month, BudgetEntry.kind.in_(("income", "expense")))
            .group_by(BudgetEntry.category_id, BudgetEntry.kind)
        ).all()
    }
    cats = db.scalars(
        select(BudgetCategory)
        .where(BudgetCategory.book_id == book.id)
        .order_by(BudgetCategory.kind.desc(), BudgetCategory.position)
    ).all()
    categories: list[CategorySummary] = []
    for c in cats:
        total = per_cat.get((c.id, c.kind), 0)
        if c.archived and not total:
            continue
        limit = c.monthly_limit_cents if c.kind == "expense" else None
        categories.append(
            CategorySummary(
                id=c.id,
                name=c.name,
                kind=c.kind,
                color=c.color,
                total_cents=total,
                monthly_limit_cents=limit,
                percent=round(total * 100 / limit) if limit else None,
            )
        )
    for kind in ("expense", "income"):
        if per_cat.get((None, kind)):
            categories.append(
                CategorySummary(
                    id=None,
                    name="Ohne Kategorie",
                    kind=kind,
                    color="#9CA3AF",
                    total_cents=per_cat[(None, kind)],
                    monthly_limit_cents=None,
                    percent=None,
                )
            )
    paid = db.execute(
        select(BudgetEntry.paid_by, func.sum(BudgetEntry.amount_cents))
        .where(*in_month, BudgetEntry.kind == "expense", BudgetEntry.paid_by.is_not(None))
        .group_by(BudgetEntry.paid_by)
    ).all()
    bal = svc.balances(db, book.id)
    return Summary(
        month=start.strftime("%Y-%m"),
        income_cents=income,
        expense_cents=expense,
        balance_cents=income - expense,
        categories=categories,
        paid_by=[
            PersonTotal(user_id=u, paid_cents=int(t)) for u, t in sorted(paid, key=lambda x: -x[1])
        ],
        balances=[
            Balance(user_id=u, balance_cents=v) for u, v in sorted(bal.items(), key=lambda x: -x[1])
        ],
        suggestions=[
            Settlement(from_user=a, to_user=b, amount_cents=c)
            for a, b, c in svc.settle_suggestions(bal)
        ],
    )


@router.get("/books/{book_id}/trend", response_model=list[TrendPoint])
def trend(
    book_id: uuid.UUID,
    months: int = Query(default=6, ge=1, le=24),
    end: str | None = None,
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[TrendPoint]:
    book, _ = _book(db, current, book_id)
    last = _month(end)
    first = svc.add_months(last, -(months - 1))
    month_col = func.date_trunc("month", BudgetEntry.booked_on)
    rows = db.execute(
        select(month_col, BudgetEntry.kind, func.sum(BudgetEntry.amount_cents))
        .where(
            BudgetEntry.book_id == book.id,
            BudgetEntry.kind.in_(("income", "expense")),
            BudgetEntry.booked_on >= first,
            BudgetEntry.booked_on <= svc.last_day(last),
        )
        .group_by(month_col, BudgetEntry.kind)
    ).all()
    data = {(m.date() if isinstance(m, datetime) else m, k): int(t) for m, k, t in rows}
    points = []
    for i in range(months):
        m = svc.add_months(first, i)
        points.append(
            TrendPoint(
                month=m.strftime("%Y-%m"),
                income_cents=data.get((m, "income"), 0),
                expense_cents=data.get((m, "expense"), 0),
            )
        )
    return points


KIND_LABEL = {"income": "Einnahme", "expense": "Ausgabe", "settlement": "Ausgleich"}


def _euro(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    euros, rest = divmod(abs(cents), 100)
    return f"{sign}{euros},{rest:02d}"


def _safe_cell(text: str) -> str:
    """Schutz vor Formel-Einschleusung in Excel/LibreOffice (=, +, -, @ am Anfang)."""
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


@router.get("/books/{book_id}/export.csv")
def export_csv(
    book_id: uuid.UUID,
    year: int = Query(ge=2000, le=2100),
    month: int | None = Query(default=None, ge=1, le=12),
    current: CurrentUser = Read,
    db: Session = Db,
) -> Response:
    book, _ = _book(db, current, book_id)
    start = date(year, month or 1, 1)
    end = svc.last_day(start) if month else date(year, 12, 31)
    entries = db.scalars(
        select(BudgetEntry)
        .where(
            BudgetEntry.book_id == book.id,
            BudgetEntry.booked_on >= start,
            BudgetEntry.booked_on <= end,
        )
        .order_by(BudgetEntry.booked_on, BudgetEntry.created_at)
    ).all()
    cats = {
        c.id: c.name
        for c in db.scalars(select(BudgetCategory).where(BudgetCategory.book_id == book.id))
    }
    names = {
        u.id: f"{u.first_name} {u.last_name}".strip()
        for u in db.scalars(select(User).where(User.family_id == book.family_id))
    }
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    w.writerow(["Datum", "Art", "Betrag (EUR)", "Kategorie", "Notiz", "Bezahlt von", "Geteilt mit"])
    for e in entries:
        shares = db.scalars(
            select(BudgetEntryShare.user_id).where(BudgetEntryShare.entry_id == e.id)
        ).all()
        signed = -e.amount_cents if e.kind == "expense" else e.amount_cents
        w.writerow(
            [
                e.booked_on.strftime("%d.%m.%Y"),
                KIND_LABEL[e.kind],
                _euro(signed),
                _safe_cell(cats.get(e.category_id, "") if e.category_id else ""),
                _safe_cell(e.note or ""),
                _safe_cell(names.get(e.paid_by, "") if e.paid_by else ""),
                _safe_cell(", ".join(sorted(names.get(s, "?") for s in shares))),
            ]
        )
    log_event(
        db, "budget_exported", user_id=current.id, book_id=str(book.id), year=year, month=month
    )
    db.commit()
    period = f"{year}-{month:02d}" if month else str(year)
    safe = "".join(ch if ch.isalnum() else "_" for ch in book.name)[:40] or "Haushaltsbuch"
    return Response(
        content="﻿" + buf.getvalue(),  # BOM, damit Excel Umlaute richtig zeigt
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{safe}_{period}.csv"',
            "Cache-Control": "no-store",
        },
    )
