"""Dokumentenverwaltung: standardmäßig PRIVAT (Masterauftrag: „Private Dokumente dürfen nicht
automatisch für alle Familienmitglieder sichtbar sein“).

Sichtbar ist ein Dokument für
- die hochladende Person (Eigentümer),
- bei visibility = 'family' alle mit Leserecht „documents“,
- bei visibility = 'private' zusätzlich nur ausdrücklich freigegebene Personen (document_shares).
Auch Administratoren sehen fremde private Dokumente nicht.
"""

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

DOCUMENT_CATEGORIES = (
    "identity",
    "insurance",
    "contract",
    "health",
    "school",
    "finance",
    "home",
    "vehicle",
    "travel",
    "other",
)


class Document(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "documents"
    __table_args__ = (
        CheckConstraint("visibility IN ('private','family')", name="visibility_valid"),
        CheckConstraint(
            "category IN ('identity','insurance','contract','health','school','finance',"
            "'home','vehicle','travel','other')",
            name="category_valid",
        ),
        Index("ix_documents_family_created", "family_id", "created_at"),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("families.id", ondelete="CASCADE"), nullable=False
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False, server_default="other")
    note: Mapped[str | None] = mapped_column(String(1000))
    visibility: Mapped[str] = mapped_column(String(10), nullable=False, server_default="private")
    trip_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trips.id", ondelete="SET NULL"), index=True
    )
    file_path: Mapped[str] = mapped_column(String(300), nullable=False)
    thumb_path: Mapped[str | None] = mapped_column(String(300))
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)


class DocumentPerson(Base):
    """Zu wem gehört das Dokument? (z. B. Mias Reisepass) – reine Zuordnung, kein Zugriffsrecht."""

    __tablename__ = "document_persons"

    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )


class DocumentShare(Base):
    """Ausdrückliche Freigabe eines privaten Dokuments für eine Person (nur lesen)."""

    __tablename__ = "document_shares"

    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
