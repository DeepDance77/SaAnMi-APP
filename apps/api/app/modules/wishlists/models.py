"""Wunschlisten: persönlich oder gemeinsam, mit Freigabe für Familienmitglieder.

Besonderheit „Geschenk reserviert“: Bei einer PERSÖNLICHEN Liste sieht die beschenkte Person
(Eigentümer) nie, wer etwas reserviert hat – damit die Überraschung erhalten bleibt.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Wishlist(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "wishlists"
    __table_args__ = (
        CheckConstraint("kind IN ('personal','shared')", name="kind_valid"),
        CheckConstraint("visibility IN ('family','selected','private')", name="visibility_valid"),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("families.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    # personal: Wünsche einer Person (andere können reservieren); shared: gemeinsame Liste
    kind: Mapped[str] = mapped_column(String(10), nullable=False, server_default="personal")
    visibility: Mapped[str] = mapped_column(String(10), nullable=False, server_default="family")


class WishlistShare(Base):
    """Bei visibility = 'selected': Wer die Liste sehen darf."""

    __tablename__ = "wishlist_shares"

    wishlist_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("wishlists.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )


class WishItem(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "wish_items"
    __table_args__ = (
        CheckConstraint("priority BETWEEN 1 AND 3", name="priority_valid"),
        CheckConstraint("price_cents IS NULL OR price_cents >= 0", name="price_valid"),
        CheckConstraint("status IN ('open','done')", name="status_valid"),
    )

    wishlist_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("wishlists.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(1000))
    price_cents: Mapped[int | None] = mapped_column(Integer)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("2"))
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="open")
    image_path: Mapped[str | None] = mapped_column(String(300))
    thumb_path: Mapped[str | None] = mapped_column(String(300))
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    # „Wird verschenkt“ – bei persönlichen Listen für den Eigentümer unsichtbar
    reserved_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    reserved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
