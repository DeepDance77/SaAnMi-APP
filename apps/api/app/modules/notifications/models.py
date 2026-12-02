"""Gemeinsames Benachrichtigungssystem: Verlauf, Geräte (Push-Tokens), Zustellversuche."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, UUIDPrimaryKeyMixin


class Notification(UUIDPrimaryKeyMixin, Base):
    """Eine Benachrichtigung für genau einen Empfänger (Verlauf in der App)."""

    __tablename__ = "notifications"
    __table_args__ = (
        # Doppelte Meldungen verhindern: gleicher Anlass + gleicher Empfänger = einmal
        UniqueConstraint("user_id", "dedupe_key", name="uq_notifications_user_dedupe"),
        Index("ix_notifications_user_created", "user_id", "created_at"),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("families.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    type: Mapped[str] = mapped_column(String(40), nullable=False)
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    dedupe_key: Mapped[str] = mapped_column(String(200), nullable=False)
    # Push für diese Meldung gewünscht? (laut Benachrichtigungseinstellungen des Empfängers)
    push_requested: Mapped[bool] = mapped_column(nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    deliveries: Mapped[list["NotificationDelivery"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, lazy="selectin"
    )


class Device(UUIDPrimaryKeyMixin, Base):
    """Registriertes Gerät mit Push-Token (Expo Push Service -> APNs/FCM)."""

    __tablename__ = "devices"
    __table_args__ = (
        CheckConstraint("platform IN ('ios','android','web')", name="platform_valid"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    platform: Mapped[str] = mapped_column(String(10), nullable=False)
    # Expo-Token (iOS/Android) bzw. Endpunkt-URL des Browser-Push-Dienstes (Web)
    push_token: Mapped[str] = mapped_column(String(1000), unique=True, nullable=False)
    # Nur Web-Push: öffentliche Schlüssel des Browsers (p256dh, auth) zur Verschlüsselung
    web_push_keys: Mapped[dict[str, str] | None] = mapped_column(JSONB)
    device_name: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    # Gesetzt, wenn der Push-Dienst das Token als ungültig meldet oder der Benutzer sich abmeldet
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    disabled_reason: Mapped[str | None] = mapped_column(String(100))


DELIVERY_STATUSES = ("queued", "sent_to_provider", "delivered_to_provider", "failed")


class NotificationDelivery(UUIDPrimaryKeyMixin, Base):
    """Ein Zustellversuch pro Gerät. Ehrliche Statuswerte:

    queued                 – wartet auf Versand
    sent_to_provider       – vom Expo Push Service angenommen (Ticket), Zustellung noch offen
    delivered_to_provider  – Quittung: an Apple/Google übergeben (Anzeige auf dem Gerät
                             kann technisch nicht bestätigt werden)
    failed                 – endgültig fehlgeschlagen (Fehler steht in `error`)
    """

    __tablename__ = "notification_deliveries"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued','sent_to_provider','delivered_to_provider','failed')",
            name="status_valid",
        ),
        UniqueConstraint("notification_id", "device_id", name="uq_delivery_notification_device"),
        Index("ix_notification_deliveries_status", "status", "next_attempt_at"),
    )

    notification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False
    )
    device_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("devices.id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(30), nullable=False, server_default=text("'queued'"))
    provider_ticket_id: Mapped[str | None] = mapped_column(String(100))
    error: Mapped[str | None] = mapped_column(String(300))
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    next_attempt_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
