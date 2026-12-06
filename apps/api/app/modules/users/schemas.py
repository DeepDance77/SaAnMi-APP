"""Ein- und Ausgabeformate. Interne Felder (Passwort-Hash, Token-Hashes) erscheinen nie."""

import re
import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.users.permissions import ACTIONS, AREAS, PermissionMap, Role

USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,32}$")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
PASSWORD_MIN = 10
PASSWORD_MAX = 128

RoleName = Literal["admin", "adult", "child", "guest"]


def _check_username(v: str) -> str:
    v = v.strip()
    if not USERNAME_RE.fullmatch(v):
        raise ValueError(
            "Benutzername: 3–32 Zeichen, nur Buchstaben, Ziffern, Punkt, Binde- und Unterstrich"
        )
    return v


def _check_email(v: str) -> str:
    v = v.strip()
    if len(v) > 254 or not EMAIL_RE.fullmatch(v):
        raise ValueError("Ungültige E-Mail-Adresse")
    return v


def _check_name(v: str) -> str:
    v = v.strip()
    if not v:
        raise ValueError("Darf nicht leer sein")
    return v


def check_password(v: str) -> str:
    if len(v) < PASSWORD_MIN:
        raise ValueError(f"Das Passwort muss mindestens {PASSWORD_MIN} Zeichen lang sein")
    if len(v) > PASSWORD_MAX:
        raise ValueError(f"Das Passwort darf höchstens {PASSWORD_MAX} Zeichen lang sein")
    if not v.strip():
        raise ValueError("Das Passwort darf nicht nur aus Leerzeichen bestehen")
    return v


# --- Einstellungen ---------------------------------------------------------


DashboardWidget = Literal[
    "family",
    "calendar",
    "tasks",
    "shopping",
    "messages",
    "reminders",
    "notifications",
    "locator",
    "board",
    "meals",
    "budget",
    "trips",
    "wishlists",
]


class UserSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    theme: Literal["system", "light", "dark"] = "system"
    # Sichtbare Dashboard-Kacheln in gewünschter Reihenfolge; None = Standardauswahl
    dashboard_widgets: list[DashboardWidget] | None = Field(default=None, max_length=20)
    # Live-Chat: anderen zeigen, wann ich online bin / zuletzt online war (wie bei WhatsApp)
    show_online: bool = True

    @field_validator("dashboard_widgets")
    @classmethod
    def _unique(cls, v: list[str] | None) -> list[str] | None:
        if v is not None and len(set(v)) != len(v):
            raise ValueError("Jede Kachel darf nur einmal vorkommen")
        return v


class NotificationSettings(BaseModel):
    """Welche Benachrichtigungen ein Benutzer erhalten möchte (Abschnitt 11)."""

    model_config = ConfigDict(extra="forbid")
    messages: bool = True
    calendar: bool = True
    tasks: bool = True
    shopping: bool = True
    documents: bool = True
    gallery: bool = True
    trips: bool = True
    locator_arrivals: bool = True
    locator_departures: bool = True
    board: bool = True
    budget: bool = True


# --- Benutzer ----------------------------------------------------------------


class UserPublic(BaseModel):
    """Was jedes Familienmitglied mit Leserecht über andere sieht."""

    id: uuid.UUID
    username: str
    first_name: str
    last_name: str
    display_name: str
    role: RoleName
    is_active: bool
    has_avatar: bool
    avatar_version: int | None = None


class UserMe(UserPublic):
    email: str
    settings: UserSettings
    notification_settings: NotificationSettings
    permissions: PermissionMap
    last_login_at: datetime | None


class PermissionOverride(BaseModel):
    area: str
    action: str
    allowed: bool

    @field_validator("area")
    @classmethod
    def _area(cls, v: str) -> str:
        if v not in AREAS:
            raise ValueError("Unbekannter Bereich")
        return v

    @field_validator("action")
    @classmethod
    def _action(cls, v: str) -> str:
        if v not in ACTIONS:
            raise ValueError("Unbekannte Aktion")
        return v


class UserAdmin(UserPublic):
    email: str
    created_at: datetime
    last_login_at: datetime | None
    locked_until: datetime | None
    failed_login_count: int


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str
    email: str
    first_name: str = Field(max_length=100)
    last_name: str = Field(max_length=100)
    role: RoleName = Role.ADULT.value
    password: str

    _u = field_validator("username")(_check_username)
    _e = field_validator("email")(_check_email)
    _n = field_validator("first_name", "last_name")(_check_name)
    _p = field_validator("password")(check_password)


class UserUpdateAdmin(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str | None = None
    email: str | None = None
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    role: RoleName | None = None
    is_active: bool | None = None

    @field_validator("username")
    @classmethod
    def _u(cls, v: str | None) -> str | None:
        return None if v is None else _check_username(v)

    @field_validator("email")
    @classmethod
    def _e(cls, v: str | None) -> str | None:
        return None if v is None else _check_email(v)

    @field_validator("first_name", "last_name")
    @classmethod
    def _n(cls, v: str | None) -> str | None:
        return None if v is None else _check_name(v)


class MeUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    settings: UserSettings | None = None
    notification_settings: NotificationSettings | None = None

    @field_validator("first_name", "last_name")
    @classmethod
    def _n(cls, v: str | None) -> str | None:
        return None if v is None else _check_name(v)


class PasswordChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(max_length=PASSWORD_MAX)
    new_password: str

    _p = field_validator("new_password")(check_password)


class AdminPasswordSet(BaseModel):
    model_config = ConfigDict(extra="forbid")
    new_password: str

    _p = field_validator("new_password")(check_password)


class PermissionsView(BaseModel):
    role: RoleName
    defaults: PermissionMap
    overrides: list[PermissionOverride]
    effective: PermissionMap


class PermissionsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    overrides: list[PermissionOverride]


class SessionView(BaseModel):
    id: uuid.UUID
    client_type: Literal["web", "native"]
    device_name: str | None
    ip_address: str | None
    user_agent: str | None
    created_at: datetime
    last_used_at: datetime
    current: bool


class SecurityEventView(BaseModel):
    id: int
    occurred_at: datetime
    event_type: str
    user_id: uuid.UUID | None
    actor_id: uuid.UUID | None
    ip_address: str | None
    details: dict
