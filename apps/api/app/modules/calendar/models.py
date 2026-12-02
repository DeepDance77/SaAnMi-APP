"""Familienkalender: Termine, Teilnehmer, Wiederholungen, Ausnahmen, Erinnerungen."""

import uuid
from datetime import datetime

from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

EVENT_CATEGORIES = ("appointment", "birthday", "school_holiday", "vacation", "other")


class CalendarEvent(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "calendar_events"
    __table_args__ = (
        CheckConstraint("end_at >= start_at", name="end_after_start"),
        CheckConstraint(
            "category IN ('appointment','birthday','school_holiday','vacation','other')",
            name="category_valid",
        ),
        Index("ix_calendar_events_family_start", "family_id", "start_at"),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("families.id", ondelete="CASCADE"), nullable=False
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str | None] = mapped_column(String(300))
    # Zeitpunkte in UTC; Wiederholungen werden in Europe/Berlin berechnet
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    all_day: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    category: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'appointment'")
    )
    # Privat: nur für Ersteller und Teilnehmer sichtbar
    is_private: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    # RFC-5545-Regel ohne DTSTART, z. B. "FREQ=WEEKLY;BYDAY=WE" (None = einmalig)
    recurrence: Mapped[str | None] = mapped_column(String(300))
    # Einzelne ausgelassene Wiederholungen (Startzeitpunkte in UTC)
    exdates: Mapped[list[datetime]] = mapped_column(
        ARRAY(DateTime(timezone=True)), nullable=False, server_default=text("'{}'")
    )
    # Erinnerungen: Minuten vor Beginn, z. B. {60, 1440}
    reminder_minutes: Mapped[list[int]] = mapped_column(
        ARRAY(Integer), nullable=False, server_default=text("'{}'")
    )

    participants: Mapped[list["CalendarEventParticipant"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, lazy="selectin"
    )

    @property
    def participant_ids(self) -> list[uuid.UUID]:
        return [p.user_id for p in self.participants]


class CalendarEventParticipant(Base):
    __tablename__ = "calendar_event_participants"

    event_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("calendar_events.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
