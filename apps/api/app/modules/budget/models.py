"""Haushaltsbudget (Phase 9) – Finanzdaten mit eigenem, strengem Zugriffsmodell.

Zwei Ebenen müssen BEIDE erlauben:
1. Bereichsrecht „budget“ (Rolle bzw. individuelle Freigabe, z. B. Kind nur „lesen“)
2. Mitgliedschaft im jeweiligen Haushaltsbuch mit Rolle viewer / editor / owner

Wer kein Mitglied ist, sieht das Buch nicht – auch nicht als Administrator. Beträge werden
als ganze Cent gespeichert (keine Rundungsfehler).
"""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

BOOK_ROLES = ("viewer", "editor", "owner")
ENTRY_KINDS = ("income", "expense", "settlement")


class BudgetBook(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Ein Haushaltsbuch, z. B. „Gemeinsamer Haushalt“ oder „Mein Taschengeld“."""

    __tablename__ = "budget_books"

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("families.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )


class BudgetMember(Base):
    __tablename__ = "budget_members"
    __table_args__ = (CheckConstraint("role IN ('viewer','editor','owner')", name="role_valid"),)

    book_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("budget_books.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    role: Mapped[str] = mapped_column(String(10), nullable=False, server_default="viewer")


class BudgetCategory(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "budget_categories"
    __table_args__ = (
        CheckConstraint("kind IN ('income','expense')", name="kind_valid"),
        CheckConstraint(
            "monthly_limit_cents IS NULL OR monthly_limit_cents > 0", name="limit_positive"
        ),
        UniqueConstraint("book_id", "kind", "name", name="name_unique"),
    )

    book_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("budget_books.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    color: Mapped[str] = mapped_column(String(7), nullable=False, server_default="#6B7280")
    # Budgetgrenze je Monat (nur Ausgaben); leer = keine Grenze
    monthly_limit_cents: Mapped[int | None] = mapped_column(Integer)
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    archived: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))


class BudgetEntry(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Buchung. „settlement“ = Ausgleich zwischen Personen (zählt nicht als Ausgabe/Einnahme)."""

    __tablename__ = "budget_entries"
    __table_args__ = (
        CheckConstraint("kind IN ('income','expense','settlement')", name="kind_valid"),
        CheckConstraint("amount_cents > 0", name="amount_positive"),
    )

    book_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("budget_books.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    amount_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("budget_categories.id", ondelete="SET NULL"), index=True
    )
    booked_on: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    note: Mapped[str | None] = mapped_column(String(300))
    # Wer hat bezahlt (für gemeinsame Kosten); leer = nicht zugeordnet
    paid_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    recurring_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("budget_recurring.id", ondelete="SET NULL")
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )


class BudgetEntryShare(Base):
    """Gemeinsame Kosten: Unter wem wird die Buchung gleichmäßig aufgeteilt.

    Bei „settlement“ steht hier genau eine Person: die, die das Geld erhält.
    """

    __tablename__ = "budget_entry_shares"

    entry_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("budget_entries.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )


class BudgetRecurring(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Dauerauftrag: wird jeden Monat am Stichtag automatisch gebucht (Worker)."""

    __tablename__ = "budget_recurring"
    __table_args__ = (
        CheckConstraint("kind IN ('income','expense')", name="kind_valid"),
        CheckConstraint("amount_cents > 0", name="amount_positive"),
        CheckConstraint("day_of_month BETWEEN 1 AND 31", name="day_valid"),
    )

    book_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("budget_books.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    amount_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("budget_categories.id", ondelete="SET NULL")
    )
    note: Mapped[str] = mapped_column(String(300), nullable=False)
    paid_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    # 31 = Monatsende (im Februar der 28./29.)
    day_of_month: Mapped[int] = mapped_column(Integer, nullable=False)
    start_on: Mapped[date] = mapped_column(Date, nullable=False)
    end_on: Mapped[date | None] = mapped_column(Date)
    # Letzter Monat (1. des Monats), für den schon gebucht wurde
    last_booked_month: Mapped[date | None] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )


class BudgetLimitAlert(Base):
    """Bereits gesendete Warnung „80 %/100 % der Budgetgrenze“ – je Kategorie, Monat, Schwelle."""

    __tablename__ = "budget_limit_alerts"

    category_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("budget_categories.id", ondelete="CASCADE"), primary_key=True
    )
    month: Mapped[date] = mapped_column(Date, primary_key=True)
    threshold: Mapped[int] = mapped_column(Integer, primary_key=True)
    sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
