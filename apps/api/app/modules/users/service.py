"""Fachlogik der Benutzerverwaltung (ohne HTTP, dadurch direkt testbar)."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.modules.users.models import AuthSession, Family, User, UserPermission
from app.modules.users.permissions import (
    ROLE_DEFAULTS,
    Role,
    effective_permissions,
    to_sorted_map,
)
from app.modules.users.schemas import (
    NotificationSettings,
    PermissionOverride,
    PermissionsView,
    UserAdmin,
    UserMe,
    UserPublic,
    UserSettings,
)


class ServiceError(Exception):
    """Fachlicher Fehler mit deutscher Meldung und HTTP-Status."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


# --- Ausgabe -------------------------------------------------------------------


def _avatar_version(user: User) -> int | None:
    return int(user.avatar_updated_at.timestamp()) if user.avatar_updated_at else None


def to_public(user: User) -> UserPublic:
    return UserPublic(
        id=user.id,
        username=user.username,
        first_name=user.first_name,
        last_name=user.last_name,
        display_name=user.display_name,
        role=user.role,
        is_active=user.is_active,
        has_avatar=user.avatar_path is not None,
        avatar_version=_avatar_version(user),
    )


def overrides_of(user: User) -> list[tuple[str, str, bool]]:
    return [(p.area, p.action, p.allowed) for p in user.permission_overrides]


def to_me(user: User) -> UserMe:
    return UserMe(
        **to_public(user).model_dump(),
        email=user.email,
        settings=UserSettings.model_validate(user.settings or {}),
        notification_settings=NotificationSettings.model_validate(user.notification_settings or {}),
        permissions=to_sorted_map(effective_permissions(user.role, overrides_of(user))),
        last_login_at=user.last_login_at,
    )


def to_admin(user: User) -> UserAdmin:
    return UserAdmin(
        **to_public(user).model_dump(),
        email=user.email,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
        locked_until=user.locked_until,
        failed_login_count=user.failed_login_count,
    )


def permissions_view(user: User) -> PermissionsView:
    role = Role(user.role)
    return PermissionsView(
        role=role.value,
        defaults=to_sorted_map(ROLE_DEFAULTS[role]),
        overrides=[
            PermissionOverride(area=a, action=b, allowed=c) for a, b, c in overrides_of(user)
        ],
        effective=to_sorted_map(effective_permissions(role, overrides_of(user))),
    )


# --- Abfragen ----------------------------------------------------------------


def get_family_user(db: Session, family_id: uuid.UUID, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None or user.family_id != family_id:
        raise ServiceError("Benutzer nicht gefunden.", 404)
    return user


def list_family_users(db: Session, family_id: uuid.UUID, *, active_only: bool) -> list[User]:
    stmt = select(User).where(User.family_id == family_id)
    if active_only:
        stmt = stmt.where(User.is_active.is_(True))
    return list(db.scalars(stmt.order_by(User.first_name, User.last_name)))


def find_by_login(db: Session, login: str) -> User | None:
    login = login.strip()
    return db.scalar(select(User).where((User.username == login) | (User.email == login)))


def count_active_admins(db: Session, family_id: uuid.UUID) -> int:
    return db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.family_id == family_id, User.role == Role.ADMIN, User.is_active.is_(True))
    )


def _ensure_unique(db: Session, *, username: str | None, email: str | None, exclude=None) -> None:
    if username is not None:
        other = db.scalar(select(User).where(User.username == username))
        if other is not None and other.id != exclude:
            raise ServiceError("Dieser Benutzername ist bereits vergeben.", 409)
    if email is not None:
        other = db.scalar(select(User).where(User.email == email))
        if other is not None and other.id != exclude:
            raise ServiceError("Diese E-Mail-Adresse wird bereits verwendet.", 409)


def _password_not_identity(password: str, username: str, email: str) -> None:
    low = password.lower()
    if low == username.lower() or low == email.lower():
        raise ServiceError("Das Passwort darf nicht dem Benutzernamen oder der E-Mail entsprechen.")


# --- Änderungen --------------------------------------------------------------


def create_family(db: Session, name: str) -> Family:
    family = Family(name=name.strip() or "Familie")
    db.add(family)
    db.flush()
    return family


def create_user(
    db: Session,
    *,
    family_id: uuid.UUID,
    username: str,
    email: str,
    first_name: str,
    last_name: str,
    role: str,
    password: str,
) -> User:
    _ensure_unique(db, username=username, email=email)
    _password_not_identity(password, username, email)
    user = User(
        family_id=family_id,
        username=username,
        email=email,
        first_name=first_name,
        last_name=last_name,
        role=Role(role).value,
        password_hash=hash_password(password),
        settings={},
        notification_settings={},
    )
    db.add(user)
    db.flush()
    return user


def revoke_sessions(
    db: Session, user_id: uuid.UUID, reason: str, *, except_session: uuid.UUID | None = None
) -> int:
    now = datetime.now(UTC)
    stmt = select(AuthSession).where(
        AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None)
    )
    count = 0
    for s in db.scalars(stmt):
        if s.id == except_session:
            continue
        s.revoked_at = now
        s.revoked_reason = reason
        count += 1
    return count


def set_password(db: Session, user: User, new_password: str) -> None:
    _password_not_identity(new_password, user.username, user.email)
    user.password_hash = hash_password(new_password)
    user.password_changed_at = datetime.now(UTC)
    user.failed_login_count = 0
    user.locked_until = None


def guard_last_admin(db: Session, user: User, *, losing_admin: bool) -> None:
    """Verhindert, dass die Familie ohne aktiven Administrator dasteht."""
    if losing_admin and user.role == Role.ADMIN and user.is_active:
        if count_active_admins(db, user.family_id) <= 1:
            raise ServiceError(
                "Der letzte aktive Administrator kann nicht entfernt, deaktiviert "
                "oder herabgestuft werden.",
                409,
            )


def update_user_admin(db: Session, user: User, changes: dict) -> dict:
    """Wendet Änderungen an und liefert, was sich geändert hat (für das Protokoll)."""
    losing_admin = (changes.get("role") not in (None, Role.ADMIN)) or (
        changes.get("is_active") is False
    )
    guard_last_admin(db, user, losing_admin=losing_admin)
    _ensure_unique(
        db, username=changes.get("username"), email=changes.get("email"), exclude=user.id
    )
    changed = {}
    for field, value in changes.items():
        if value is not None and getattr(user, field) != value:
            changed[field] = value
            setattr(user, field, value)
    if changed.get("is_active") is False:
        revoke_sessions(db, user.id, "deactivated")
    return changed


def replace_overrides(db: Session, user: User, overrides: list[PermissionOverride]) -> None:
    seen = set()
    user.permission_overrides.clear()
    db.flush()
    defaults = ROLE_DEFAULTS[Role(user.role)]
    for o in overrides:
        key = (o.area, o.action)
        if key in seen:
            continue
        seen.add(key)
        # Nur echte Abweichungen speichern
        if (o.action in defaults.get(o.area, set())) == o.allowed:
            continue
        user.permission_overrides.append(
            UserPermission(user_id=user.id, area=o.area, action=o.action, allowed=o.allowed)
        )
