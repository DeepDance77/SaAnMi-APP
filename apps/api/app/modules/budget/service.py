"""Fachlogik Haushaltsbudget: Monate, Aufteilung gemeinsamer Kosten, Salden,
Daueraufträge und Warnungen bei Budgetgrenzen."""

import calendar
import uuid
from collections import defaultdict
from collections.abc import Iterable
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.modules.budget.models import (
    BudgetBook,
    BudgetCategory,
    BudgetEntry,
    BudgetEntryShare,
    BudgetLimitAlert,
    BudgetMember,
    BudgetRecurring,
)

BERLIN = ZoneInfo("Europe/Berlin")
ALERT_THRESHOLDS = (80, 100)

DEFAULT_CATEGORIES: list[tuple[str, str, str]] = [
    ("expense", "Lebensmittel", "#16A34A"),
    ("expense", "Wohnen", "#2563EB"),
    ("expense", "Nebenkosten", "#0891B2"),
    ("expense", "Mobilität", "#9333EA"),
    ("expense", "Kinder", "#F59E0B"),
    ("expense", "Gesundheit", "#DC2626"),
    ("expense", "Freizeit", "#DB2777"),
    ("expense", "Versicherungen", "#4B5563"),
    ("expense", "Sonstiges", "#6B7280"),
    ("income", "Gehalt", "#15803D"),
    ("income", "Kindergeld", "#0D9488"),
    ("income", "Sonstige Einnahmen", "#65A30D"),
]


# ------------------------------------------------------------------ Monate


def berlin_today(now: datetime | None = None) -> date:
    return (now or datetime.now(UTC)).astimezone(BERLIN).date()


def month_start(d: date) -> date:
    return d.replace(day=1)


def add_months(d: date, n: int) -> date:
    """Erster Tag des Monats n Monate nach d."""
    total = d.year * 12 + (d.month - 1) + n
    return date(total // 12, total % 12 + 1, 1)


def last_day(d: date) -> date:
    return d.replace(day=calendar.monthrange(d.year, d.month)[1])


def parse_month(text: str) -> date:
    """„2027-03“ -> date(2027, 3, 1); ValueError bei ungültiger Angabe."""
    year, month = text.split("-")
    if len(year) != 4 or len(month) != 2:
        raise ValueError(text)
    return date(int(year), int(month), 1)


def booking_day(month: date, day_of_month: int) -> date:
    """Stichtag im Monat; 31 bzw. zu große Tage -> letzter Tag des Monats."""
    return month.replace(day=min(day_of_month, calendar.monthrange(month.year, month.month)[1]))


# ------------------------------------------------------------------ Gemeinsame Kosten


def split_cents(amount: int, user_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, int]:
    """Teilt einen Betrag gleichmäßig auf; Rest-Cent gehen reihum an die ersten Personen
    (sortiert nach ID, damit das Ergebnis immer gleich ist). Summe bleibt exakt."""
    ids = sorted(set(user_ids), key=str)
    if not ids:
        return {}
    base, rest = divmod(amount, len(ids))
    return {u: base + (1 if i < rest else 0) for i, u in enumerate(ids)}


def entry_effects(
    kind: str, amount: int, paid_by: uuid.UUID | None, shares: list[uuid.UUID]
) -> dict[uuid.UUID, int]:
    """Wirkung einer Buchung auf die Salden (positiv = andere schulden dieser Person Geld).

    Ausgabe: Zahler +Betrag, jede beteiligte Person −Anteil.
    Ausgleich: Zahler +Betrag, Empfänger −Betrag (dieselbe Regel mit genau einem Anteil).
    Einnahmen und Buchungen ohne Zahler oder Aufteilung wirken nicht auf Salden.
    """
    if kind not in ("expense", "settlement") or paid_by is None or not shares:
        return {}
    effects: dict[uuid.UUID, int] = defaultdict(int)
    effects[paid_by] += amount
    for user_id, part in split_cents(amount, shares).items():
        effects[user_id] -= part
    return {u: v for u, v in effects.items() if v != 0}


def balances(db: Session, book_id: uuid.UUID) -> dict[uuid.UUID, int]:
    rows = db.execute(
        select(BudgetEntry.id, BudgetEntry.kind, BudgetEntry.amount_cents, BudgetEntry.paid_by)
        .where(BudgetEntry.book_id == book_id)
        .where(BudgetEntry.kind.in_(("expense", "settlement")))
        .where(BudgetEntry.paid_by.is_not(None))
    ).all()
    if not rows:
        return {}
    shares: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    for entry_id, user_id in db.execute(
        select(BudgetEntryShare.entry_id, BudgetEntryShare.user_id).where(
            BudgetEntryShare.entry_id.in_([r.id for r in rows])
        )
    ):
        shares[entry_id].append(user_id)
    total: dict[uuid.UUID, int] = defaultdict(int)
    for r in rows:
        for u, v in entry_effects(r.kind, r.amount_cents, r.paid_by, shares[r.id]).items():
            total[u] += v
    return {u: v for u, v in total.items() if v != 0}


def settle_suggestions(bal: dict[uuid.UUID, int]) -> list[tuple[uuid.UUID, uuid.UUID, int]]:
    """Möglichst wenige Überweisungen (Schuldner -> Gläubiger), größte Beträge zuerst."""
    debtors = sorted(((-v, u) for u, v in bal.items() if v < 0), key=lambda x: (-x[0], str(x[1])))
    creditors = sorted(((v, u) for u, v in bal.items() if v > 0), key=lambda x: (-x[0], str(x[1])))
    result = []
    i = j = 0
    debt = [list(x) for x in debtors]
    cred = [list(x) for x in creditors]
    while i < len(debt) and j < len(cred):
        amount = min(debt[i][0], cred[j][0])
        result.append((debt[i][1], cred[j][1], amount))
        debt[i][0] -= amount
        cred[j][0] -= amount
        if debt[i][0] == 0:
            i += 1
        if cred[j][0] == 0:
            j += 1
    return result


# ------------------------------------------------------------------ Bücher


def seed_categories(db: Session, book: BudgetBook) -> None:
    for pos, (kind, name, color) in enumerate(DEFAULT_CATEGORIES):
        db.add(BudgetCategory(book_id=book.id, kind=kind, name=name, color=color, position=pos))


def member_ids(db: Session, book_id: uuid.UUID) -> list[uuid.UUID]:
    return list(db.scalars(select(BudgetMember.user_id).where(BudgetMember.book_id == book_id)))


def category_spent(db: Session, category_id: uuid.UUID, month: date) -> int:
    return (
        db.scalar(
            select(func.coalesce(func.sum(BudgetEntry.amount_cents), 0)).where(
                BudgetEntry.category_id == category_id,
                BudgetEntry.kind == "expense",
                BudgetEntry.booked_on >= month,
                BudgetEntry.booked_on <= last_day(month),
            )
        )
        or 0
    )


MONTH_NAMES = [
    "Januar", "Februar", "März", "April", "Mai", "Juni",
    "Juli", "August", "September", "Oktober", "November", "Dezember",
]  # fmt: skip


def check_limit(db: Session, book: BudgetBook, category_id: uuid.UUID | None, day: date) -> int:
    """Warnt (ohne Beträge!) bei 80 % und 100 % der Monatsgrenze – je Schwelle einmal pro Monat.
    Nur für den laufenden Monat, damit Nachträge für alte Monate keine Meldungen auslösen."""
    from app.modules.notifications.service import notify
    from app.modules.users.access import user_can
    from app.modules.users.models import User

    if category_id is None:
        return 0
    month = month_start(day)
    if month != month_start(berlin_today()):
        return 0
    cat = db.get(BudgetCategory, category_id)
    if cat is None or cat.kind != "expense" or not cat.monthly_limit_cents:
        return 0
    spent = category_spent(db, cat.id, month)
    sent = 0
    for threshold in ALERT_THRESHOLDS:
        if spent * 100 < cat.monthly_limit_cents * threshold:
            continue
        inserted = db.execute(
            insert(BudgetLimitAlert)
            .values(category_id=cat.id, month=month, threshold=threshold)
            .on_conflict_do_nothing()
            .returning(BudgetLimitAlert.threshold)
        ).first()
        if inserted is None:
            continue
        readers = [
            u.id
            for u in db.scalars(select(User).where(User.id.in_(member_ids(db, book.id))))
            if user_can(u, "budget", "read")
        ]
        verb = (
            "überschritten" if threshold == 100 and spent > cat.monthly_limit_cents else "erreicht"
        )
        notify(
            db,
            family_id=book.family_id,
            recipients=readers,
            type="budget_limit",
            title=f"Budget „{cat.name}“: {threshold} % {verb}",
            body=f"{book.name} · {MONTH_NAMES[month.month - 1]} {month.year}",
            data={"kind": "budget", "book_id": str(book.id), "month": month.strftime("%Y-%m")},
            dedupe_key=f"budget_limit:{cat.id}:{month.isoformat()}:{threshold}",
        )
        sent += 1
    return sent


# ------------------------------------------------------------------ Daueraufträge


def book_recurring(db: Session, today: date, recurring_id: uuid.UUID | None = None) -> int:
    """Bucht alle fälligen Monate (auch nachgeholte, z. B. nach einem Ausfall). Ohne Commit."""
    q = select(BudgetRecurring).where(BudgetRecurring.active.is_(True))
    if recurring_id is not None:
        q = q.where(BudgetRecurring.id == recurring_id)
    created = 0
    for r in db.scalars(q.with_for_update(skip_locked=True)).all():
        month = (
            add_months(r.last_booked_month, 1) if r.last_booked_month else month_start(r.start_on)
        )
        while month <= month_start(today):
            day = booking_day(month, r.day_of_month)
            if day < r.start_on:
                month = add_months(month, 1)
                continue
            if (r.end_on and day > r.end_on) or day > today:
                break
            db.add(
                BudgetEntry(
                    book_id=r.book_id,
                    kind=r.kind,
                    amount_cents=r.amount_cents,
                    category_id=r.category_id,
                    booked_on=day,
                    note=r.note,
                    paid_by=r.paid_by,
                    recurring_id=r.id,
                    created_by=r.created_by,
                )
            )
            r.last_booked_month = month
            created += 1
            month = add_months(month, 1)
    if created:
        db.flush()
    return created
