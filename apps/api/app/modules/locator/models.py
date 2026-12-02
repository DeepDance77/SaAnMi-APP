"""SaAnMi Family Locator: Freigaben, Standorte, Verlauf, Favoritenorte, Geofencing.

Koordinaten werden als latitude/longitude (WGS84) gespeichert. Daraus berechnet PostgreSQL
die PostGIS-Spalte `geog` (geography, generiert) für Abstandsberechnungen und räumliche Indizes.
"""

import uuid
from datetime import datetime, time

from geoalchemy2 import Geography
from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

_GEOG_EXPR = "(st_setsrid(st_makepoint(longitude, latitude), 4326))::geography"

SHARING_MODES = ("off", "on", "paused")
VISIBILITY_MODES = ("family", "selected")
SOURCES = ("gps", "network", "browser", "simulated")
MOTION = ("moving", "stationary", "unknown")
PLACE_CATEGORIES = (
    "home",
    "work",
    "school",
    "kindergarten",
    "sports",
    "gym",
    "friends",
    "family",
    "other",
)


def _geog_column() -> Mapped:
    return mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False),
        Computed(_GEOG_EXPR, persisted=True),
    )


def _user_fk(**kw) -> Mapped[uuid.UUID]:  # noqa: ANN003
    return mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, **kw
    )


class LocationSettings(TimestampMixin, Base):
    """Freigabe-Einstellungen je Benutzer. Ohne Zeile gilt: Freigabe aus."""

    __tablename__ = "location_settings"
    __table_args__ = (
        CheckConstraint("sharing IN ('off','on','paused')", name="sharing_valid"),
        CheckConstraint("visibility IN ('family','selected')", name="visibility_valid"),
        CheckConstraint("history_retention_days BETWEEN 1 AND 365", name="history_retention_valid"),
    )

    user_id: Mapped[uuid.UUID] = _user_fk(primary_key=True)
    sharing: Mapped[str] = mapped_column(String(10), nullable=False, server_default="off")
    # Pause endet automatisch (danach wieder "on"); leer = bis auf Weiteres
    paused_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Zeitlich begrenzte Freigabe: danach automatisch "off"
    sharing_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sharing_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    visibility: Mapped[str] = mapped_column(String(10), nullable=False, server_default="family")
    history_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    history_retention_days: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("7")
    )
    share_battery: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    # Kinderkonten: Zustimmung eines Elternteils (Administrator) vor der ersten Freigabe
    guardian_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    guardian_consent_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )


class LocationShare(Base):
    """Bei visibility = 'selected': Wer darf meinen Standort sehen (optional befristet)."""

    __tablename__ = "location_shares"

    owner_id: Mapped[uuid.UUID] = _user_fk(primary_key=True)
    viewer_id: Mapped[uuid.UUID] = _user_fk(primary_key=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class LocationUpdate(Base):
    """Nur der LETZTE bekannte Standort je Benutzer (keine unnötige Speicherung)."""

    __tablename__ = "location_updates"
    __table_args__ = (
        CheckConstraint("source IN ('gps','network','browser','simulated')", name="source_valid"),
        CheckConstraint("motion IN ('moving','stationary','unknown')", name="motion_valid"),
        Index("ix_location_updates_geog", "geog", postgresql_using="gist"),
    )

    user_id: Mapped[uuid.UUID] = _user_fk(primary_key=True)
    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("families.id", ondelete="CASCADE"), nullable=False
    )
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    geog = _geog_column()
    accuracy_m: Mapped[float] = mapped_column(Float, nullable=False)
    speed_mps: Mapped[float | None] = mapped_column(Float)
    heading: Mapped[float | None] = mapped_column(Float)
    motion: Mapped[str] = mapped_column(String(12), nullable=False, server_default="unknown")
    battery_level: Mapped[float | None] = mapped_column(Float)
    battery_charging: Mapped[bool | None] = mapped_column(Boolean)
    source: Mapped[str] = mapped_column(String(10), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class LocationHistory(UUIDPrimaryKeyMixin, Base):
    """Optionaler Verlauf: nur bei aktivierter Einstellung, ausgedünnt, mit Löschfrist."""

    __tablename__ = "location_history"
    __table_args__ = (Index("ix_location_history_user_time", "user_id", "recorded_at"),)

    user_id: Mapped[uuid.UUID] = _user_fk()
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    geog = _geog_column()
    accuracy_m: Mapped[float] = mapped_column(Float, nullable=False)
    source: Mapped[str] = mapped_column(String(10), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class FamilyPlace(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Favoritenort (z. B. „Zuhause“, „Arbeitsstelle Andreas“) mit Radius."""

    __tablename__ = "family_places"
    __table_args__ = (
        CheckConstraint("radius_m BETWEEN 50 AND 5000", name="radius_valid"),
        CheckConstraint(
            "category IN ('home','work','school','kindergarten','sports','gym',"
            "'friends','family','other')",
            name="category_valid",
        ),
        Index("ix_family_places_geog", "geog", postgresql_using="gist"),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("families.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    category: Mapped[str] = mapped_column(String(16), nullable=False, server_default="other")
    address: Mapped[str | None] = mapped_column(String(300))
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    geog = _geog_column()
    radius_m: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("150"))
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )


class PlaceRule(TimestampMixin, Base):
    """Überwachung eines Benutzers an einem Ort, mit eigenen Meldeeinstellungen.

    Der überwachte Benutzer legt selbst fest, ob Ankunft und/oder Abfahrt gemeldet werden,
    wer die Meldungen erhält und zu welchen Zeiten keine Meldungen verschickt werden.
    """

    __tablename__ = "family_place_members"

    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("family_places.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = _user_fk(primary_key=True)
    notify_arrival: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    notify_departure: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    arrival_recipient_ids: Mapped[list[uuid.UUID]] = mapped_column(
        ARRAY(UUID(as_uuid=True)), nullable=False, server_default=text("'{}'")
    )
    departure_recipient_ids: Mapped[list[uuid.UUID]] = mapped_column(
        ARRAY(UUID(as_uuid=True)), nullable=False, server_default=text("'{}'")
    )
    # Ruhezeit in deutscher Zeit, z. B. 22:00–06:00 (über Mitternacht erlaubt)
    quiet_start: Mapped[time | None] = mapped_column(Time)
    quiet_end: Mapped[time | None] = mapped_column(Time)
    # iPhone-Kurzbefehl (kostenlos, ohne App Store): geheimer Link, gespeichert nur als SHA-256
    shortcut_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    shortcut_created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    shortcut_last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class GeofenceState(Base):
    """Zustandsmaschine je (Benutzer, Ort) mit zeitlicher Stabilisierung."""

    __tablename__ = "geofence_states"
    __table_args__ = (
        CheckConstraint("state IN ('inside','outside','unknown')", name="state_valid"),
        CheckConstraint(
            "candidate IS NULL OR candidate IN ('inside','outside')", name="candidate_valid"
        ),
    )

    user_id: Mapped[uuid.UUID] = _user_fk(primary_key=True)
    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("family_places.id", ondelete="CASCADE"), primary_key=True
    )
    state: Mapped[str] = mapped_column(String(8), nullable=False, server_default="unknown")
    state_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Noch nicht bestätigter Wechsel: Richtung, erster Nachweis, Anzahl der Nachweise
    candidate: Mapped[str | None] = mapped_column(String(8))
    candidate_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    candidate_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    candidate_best_accuracy: Mapped[float | None] = mapped_column(Float)
    candidate_gap_s: Mapped[int | None] = mapped_column(Integer)
    last_evidence_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class GeofenceEvent(UUIDPrimaryKeyMixin, Base):
    """Erkannte Ankunft oder Abfahrt mit Begründung (nachvollziehbar)."""

    __tablename__ = "geofence_events"
    __table_args__ = (
        CheckConstraint("kind IN ('arrival','departure')", name="kind_valid"),
        Index("ix_geofence_events_user_time", "user_id", "occurred_at"),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("families.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = _user_fk()
    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("family_places.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    # Zeitpunkt des ersten Nachweises (nicht der Erkennung)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    detected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'"))
    # Warum (keine) Meldung verschickt wurde, z. B. "quiet_hours", "disabled"
    notification_status: Mapped[str | None] = mapped_column(Text)


class LocationNotification(Base):
    """Versandte Ortsmeldung je Empfänger; Zustellstatus über notification_deliveries."""

    __tablename__ = "location_notifications"
    __table_args__ = (UniqueConstraint("event_id", "recipient_id", name="uq_location_notif"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    event_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("geofence_events.id", ondelete="CASCADE"), nullable=False
    )
    recipient_id: Mapped[uuid.UUID] = _user_fk()
    notification_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("notifications.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
