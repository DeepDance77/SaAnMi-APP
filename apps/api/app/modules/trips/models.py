"""Urlaubsplaner: Urlaube, Teilnehmer, Packlisten.

Jeder Urlaub hat einen verknüpften Ganztagstermin im Familienkalender (Kategorie „vacation“).
Darüber laufen auch die Erinnerungen (Worker aus Phase 4). Dokumente und Fotos verweisen über
`trip_id` auf den Urlaub.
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
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

REMINDER_DAYS = (0, 1, 3, 7, 14)  # 0 = keine Erinnerung


class Trip(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "trips"
    __table_args__ = (
        CheckConstraint("end_date >= start_date", name="dates_valid"),
        CheckConstraint("reminder_days IN (0,1,3,7,14)", name="reminder_valid"),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("families.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    destination: Mapped[str | None] = mapped_column(String(200))
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    accommodation_name: Mapped[str | None] = mapped_column(String(200))
    accommodation_address: Mapped[str | None] = mapped_column(String(300))
    accommodation_notes: Mapped[str | None] = mapped_column(Text)
    outbound_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outbound_notes: Mapped[str | None] = mapped_column(Text)
    return_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    return_notes: Mapped[str | None] = mapped_column(Text)
    reminder_days: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    calendar_event_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("calendar_events.id", ondelete="SET NULL"), unique=True
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )

    participants: Mapped[list["TripParticipant"]] = relationship(
        cascade="all, delete-orphan", lazy="selectin"
    )


class TripParticipant(Base):
    __tablename__ = "trip_participants"

    trip_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trips.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )


class PackingItem(UUIDPrimaryKeyMixin, Base):
    """Packliste: gemeinsam oder je Person (assignee)."""

    __tablename__ = "packing_items"

    trip_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    assignee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    packed: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    packed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
