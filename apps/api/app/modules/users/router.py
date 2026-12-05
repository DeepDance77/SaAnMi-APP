"""Endpunkte für eigenes Profil (/me), Familienmitglieder (/users) und Verwaltung (/admin)."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core.ratelimit import client_ip, enforce, sensitive_limiter
from app.core.security import verify_password
from app.db.session import get_db
from app.modules.auth.audit import log_event
from app.modules.auth.deps import CurrentUser, get_current_user, require
from app.modules.users import avatar as avatars
from app.modules.users import service
from app.modules.users.models import AuthSession, SecurityEvent, User
from app.modules.users.permissions import Role
from app.modules.users.schemas import (
    AdminPasswordSet,
    MeUpdate,
    PasswordChange,
    PermissionsUpdate,
    PermissionsView,
    SecurityEventView,
    SessionView,
    UserAdmin,
    UserCreate,
    UserMe,
    UserPublic,
    UserUpdateAdmin,
)
from app.modules.users.service import ServiceError

router = APIRouter(tags=["users"])

Db = Depends(get_db)
Me = Depends(get_current_user)
Manager = Depends(require("users", "manage"))
Reader = Depends(require("users", "read"))


def _fail(e: ServiceError) -> HTTPException:
    return HTTPException(e.status_code, detail=e.message)


# ------------------------------------------------------------------ eigenes Profil


@router.get("/me", response_model=UserMe)
def get_me(current: CurrentUser = Me) -> UserMe:
    return service.to_me(current.user)


@router.patch("/me", response_model=UserMe)
def update_me(payload: MeUpdate, current: CurrentUser = Me, db: Session = Db) -> UserMe:
    user = current.user
    if payload.first_name is not None:
        user.first_name = payload.first_name
    if payload.last_name is not None:
        user.last_name = payload.last_name
    if payload.settings is not None:
        was_shown = (user.settings or {}).get("show_online", True) is not False
        user.settings = payload.settings.model_dump()
        if payload.settings.show_online != was_shown:
            hub.set_show_online(user.family_id, user.id, payload.settings.show_online)
    if payload.notification_settings is not None:
        user.notification_settings = payload.notification_settings.model_dump()
    db.commit()
    return service.to_me(user)


@router.put("/me/password", status_code=204)
def change_password(
    payload: PasswordChange, request: Request, current: CurrentUser = Me, db: Session = Db
) -> Response:
    enforce(sensitive_limiter, f"pw:{current.id}:{client_ip(request)}")
    if not verify_password(payload.current_password, current.user.password_hash):
        log_event(db, "password_change_failed", request=request, user_id=current.id)
        db.commit()
        raise HTTPException(400, detail="Das aktuelle Passwort ist falsch.")
    try:
        service.set_password(db, current.user, payload.new_password)
    except ServiceError as e:
        raise _fail(e) from e
    # Alle anderen Geräte abmelden – dieses bleibt angemeldet
    n = service.revoke_sessions(
        db, current.id, "password_changed", except_session=current.session.id
    )
    log_event(db, "password_changed", request=request, user_id=current.id, revoked_sessions=n)
    db.commit()
    return Response(status_code=204)


@router.get("/me/sessions", response_model=list[SessionView])
def my_sessions(current: CurrentUser = Me, db: Session = Db) -> list[SessionView]:
    now = datetime.now(UTC)
    rows = db.scalars(
        select(AuthSession)
        .where(
            AuthSession.user_id == current.id,
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > now,
        )
        .order_by(AuthSession.last_used_at.desc())
    )
    return [
        SessionView(
            id=s.id,
            client_type=s.client_type,
            device_name=s.device_name,
            ip_address=str(s.ip_address) if s.ip_address else None,
            user_agent=s.user_agent,
            created_at=s.created_at,
            last_used_at=s.last_used_at,
            current=s.id == current.session.id,
        )
        for s in rows
    ]


@router.delete("/me/sessions/{session_id}", status_code=204)
def revoke_my_session(
    session_id: uuid.UUID, request: Request, current: CurrentUser = Me, db: Session = Db
) -> Response:
    s = db.get(AuthSession, session_id)
    if s is None or s.user_id != current.id:
        raise HTTPException(404, detail="Sitzung nicht gefunden.")
    if s.revoked_at is None:
        s.revoked_at = datetime.now(UTC)
        s.revoked_reason = "revoked_by_user"
    log_event(db, "session_revoked", request=request, user_id=current.id, session_id=str(s.id))
    db.commit()
    return Response(status_code=204)


async def _save_avatar(user: User, file: UploadFile, db: Session) -> None:
    data = await file.read()
    try:
        webp = avatars.process_avatar(data)
    except ServiceError as e:
        raise _fail(e) from e
    old = user.avatar_path
    user.avatar_path = avatars.store_avatar(user.id, webp)
    user.avatar_updated_at = datetime.now(UTC)
    db.commit()
    avatars.delete_avatar_file(old)


@router.put("/me/avatar", response_model=UserMe)
async def upload_my_avatar(
    request: Request,
    file: UploadFile = File(...),  # noqa: B008
    current: CurrentUser = Me,
    db: Session = Db,
) -> UserMe:
    await _save_avatar(current.user, file, db)
    log_event(db, "avatar_changed", request=request, user_id=current.id)
    db.commit()
    return service.to_me(current.user)


@router.delete("/me/avatar", response_model=UserMe)
def delete_my_avatar(current: CurrentUser = Me, db: Session = Db) -> UserMe:
    old = current.user.avatar_path
    current.user.avatar_path = None
    current.user.avatar_updated_at = None
    db.commit()
    avatars.delete_avatar_file(old)
    return service.to_me(current.user)


# ------------------------------------------------------------------ Familienmitglieder


@router.get("/users", response_model=list[UserPublic])
def list_users(current: CurrentUser = Reader, db: Session = Db) -> list[UserPublic]:
    users = service.list_family_users(db, current.user.family_id, active_only=True)
    return [service.to_public(u) for u in users]


@router.get("/users/{user_id}", response_model=UserPublic)
def get_user(user_id: uuid.UUID, current: CurrentUser = Reader, db: Session = Db) -> UserPublic:
    try:
        return service.to_public(service.get_family_user(db, current.user.family_id, user_id))
    except ServiceError as e:
        raise _fail(e) from e


@router.get("/users/{user_id}/avatar")
def get_avatar(user_id: uuid.UUID, current: CurrentUser = Me, db: Session = Db) -> FileResponse:
    # Eigenes Bild immer, fremde Bilder mit Leserecht auf Familienmitglieder
    if user_id != current.id and not current.can("users", "read"):
        raise HTTPException(403, detail="Dafür fehlt dir die Berechtigung.")
    try:
        user = service.get_family_user(db, current.user.family_id, user_id)
        if not user.avatar_path:
            raise ServiceError("Kein Profilbild vorhanden.", 404)
        path = avatars.avatar_file(user.avatar_path)
    except ServiceError as e:
        raise _fail(e) from e
    if not path.is_file():
        raise HTTPException(404, detail="Kein Profilbild vorhanden.")
    return FileResponse(
        path, media_type="image/webp", headers={"Cache-Control": "private, max-age=86400"}
    )


# ------------------------------------------------------------------ Verwaltung


def _guard_admin_target(current: CurrentUser, target: User, new_role: str | None = None) -> None:
    """Nur Administratoren dürfen Administratoren bearbeiten oder jemanden dazu machen."""
    if not current.is_admin and (target.role == Role.ADMIN or new_role == Role.ADMIN):
        raise HTTPException(403, detail="Nur Administratoren dürfen Administratoren verwalten.")


@router.get("/admin/users", response_model=list[UserAdmin])
def admin_list_users(current: CurrentUser = Manager, db: Session = Db) -> list[UserAdmin]:
    users = service.list_family_users(db, current.user.family_id, active_only=False)
    return [service.to_admin(u) for u in users]


@router.post("/admin/users", response_model=UserAdmin, status_code=201)
def admin_create_user(
    payload: UserCreate, request: Request, current: CurrentUser = Manager, db: Session = Db
) -> UserAdmin:
    if payload.role == Role.ADMIN and not current.is_admin:
        raise HTTPException(403, detail="Nur Administratoren dürfen Administratoren anlegen.")
    try:
        user = service.create_user(db, family_id=current.user.family_id, **payload.model_dump())
    except ServiceError as e:
        db.rollback()
        raise _fail(e) from e
    log_event(
        db, "user_created", request=request, user_id=user.id, actor_id=current.id, role=user.role
    )
    db.commit()
    return service.to_admin(user)


@router.get("/admin/users/{user_id}", response_model=UserAdmin)
def admin_get_user(
    user_id: uuid.UUID, current: CurrentUser = Manager, db: Session = Db
) -> UserAdmin:
    try:
        return service.to_admin(service.get_family_user(db, current.user.family_id, user_id))
    except ServiceError as e:
        raise _fail(e) from e


@router.patch("/admin/users/{user_id}", response_model=UserAdmin)
def admin_update_user(
    user_id: uuid.UUID,
    payload: UserUpdateAdmin,
    request: Request,
    current: CurrentUser = Manager,
    db: Session = Db,
) -> UserAdmin:
    try:
        user = service.get_family_user(db, current.user.family_id, user_id)
        _guard_admin_target(current, user, payload.role)
        if user.id == current.id and (
            payload.is_active is False or payload.role not in (None, user.role)
        ):
            raise ServiceError(
                "Du kannst dich nicht selbst deaktivieren oder deine eigene Rolle ändern.", 409
            )
        changed = service.update_user_admin(db, user, payload.model_dump(exclude_unset=True))
    except ServiceError as e:
        db.rollback()
        raise _fail(e) from e
    if changed:
        event = "user_deactivated" if changed.get("is_active") is False else "user_updated"
        log_event(
            db, event, request=request, user_id=user.id, actor_id=current.id, fields=sorted(changed)
        )
    db.commit()
    return service.to_admin(user)


@router.delete("/admin/users/{user_id}", status_code=204)
def admin_delete_user(
    user_id: uuid.UUID, request: Request, current: CurrentUser = Manager, db: Session = Db
) -> Response:
    try:
        user = service.get_family_user(db, current.user.family_id, user_id)
        _guard_admin_target(current, user)
        if user.id == current.id:
            raise ServiceError("Du kannst dein eigenes Konto nicht löschen.", 409)
        service.guard_last_admin(db, user, losing_admin=True)
    except ServiceError as e:
        raise _fail(e) from e
    avatar = user.avatar_path
    log_event(
        db,
        "user_deleted",
        request=request,
        actor_id=current.id,
        deleted_user_id=str(user.id),
        username=user.username,
    )
    db.delete(user)
    db.commit()
    avatars.delete_avatar_file(avatar)
    return Response(status_code=204)


@router.put("/admin/users/{user_id}/password", status_code=204)
def admin_set_password(
    user_id: uuid.UUID,
    payload: AdminPasswordSet,
    request: Request,
    current: CurrentUser = Manager,
    db: Session = Db,
) -> Response:
    try:
        user = service.get_family_user(db, current.user.family_id, user_id)
        _guard_admin_target(current, user)
        service.set_password(db, user, payload.new_password)
    except ServiceError as e:
        raise _fail(e) from e
    n = service.revoke_sessions(db, user.id, "admin_password_reset")
    log_event(
        db,
        "admin_password_reset",
        request=request,
        user_id=user.id,
        actor_id=current.id,
        revoked_sessions=n,
    )
    db.commit()
    return Response(status_code=204)


@router.post("/admin/users/{user_id}/unlock", response_model=UserAdmin)
def admin_unlock(
    user_id: uuid.UUID, request: Request, current: CurrentUser = Manager, db: Session = Db
) -> UserAdmin:
    try:
        user = service.get_family_user(db, current.user.family_id, user_id)
    except ServiceError as e:
        raise _fail(e) from e
    user.locked_until = None
    user.failed_login_count = 0
    log_event(db, "account_unlocked", request=request, user_id=user.id, actor_id=current.id)
    db.commit()
    return service.to_admin(user)


@router.put("/admin/users/{user_id}/avatar", response_model=UserAdmin)
async def admin_upload_avatar(
    user_id: uuid.UUID,
    request: Request,
    file: UploadFile = File(...),  # noqa: B008
    current: CurrentUser = Manager,
    db: Session = Db,
) -> UserAdmin:
    try:
        user = service.get_family_user(db, current.user.family_id, user_id)
    except ServiceError as e:
        raise _fail(e) from e
    _guard_admin_target(current, user)
    await _save_avatar(user, file, db)
    log_event(db, "avatar_changed", request=request, user_id=user.id, actor_id=current.id)
    db.commit()
    return service.to_admin(user)


@router.get("/admin/users/{user_id}/permissions", response_model=PermissionsView)
def admin_get_permissions(
    user_id: uuid.UUID, current: CurrentUser = Manager, db: Session = Db
) -> PermissionsView:
    try:
        return service.permissions_view(
            service.get_family_user(db, current.user.family_id, user_id)
        )
    except ServiceError as e:
        raise _fail(e) from e


@router.put("/admin/users/{user_id}/permissions", response_model=PermissionsView)
def admin_set_permissions(
    user_id: uuid.UUID,
    payload: PermissionsUpdate,
    request: Request,
    current: CurrentUser = Manager,
    db: Session = Db,
) -> PermissionsView:
    try:
        user = service.get_family_user(db, current.user.family_id, user_id)
    except ServiceError as e:
        raise _fail(e) from e
    _guard_admin_target(current, user)
    if not current.is_admin and any(
        o.area == "users" and o.action == "manage" and o.allowed for o in payload.overrides
    ):
        raise HTTPException(403, detail="Nur Administratoren dürfen Verwaltungsrechte vergeben.")
    service.replace_overrides(db, user, payload.overrides)
    log_event(
        db,
        "permissions_changed",
        request=request,
        user_id=user.id,
        actor_id=current.id,
        overrides=[o.model_dump() for o in payload.overrides][:100],
    )
    db.commit()
    db.refresh(user)
    return service.permissions_view(user)


@router.get("/admin/security-events", response_model=list[SecurityEventView])
def admin_security_events(
    limit: int = Query(100, ge=1, le=500),
    current: CurrentUser = Manager,
    db: Session = Db,
) -> list[SecurityEventView]:
    family_user_ids = select(User.id).where(User.family_id == current.user.family_id)
    rows = db.scalars(
        select(SecurityEvent)
        .where(
            SecurityEvent.user_id.in_(family_user_ids)
            | SecurityEvent.actor_id.in_(family_user_ids)
            | (SecurityEvent.user_id.is_(None) & SecurityEvent.actor_id.is_(None))
        )
        .order_by(SecurityEvent.id.desc())
        .limit(limit)
    )
    return [
        SecurityEventView(
            id=e.id,
            occurred_at=e.occurred_at,
            event_type=e.event_type,
            user_id=e.user_id,
            actor_id=e.actor_id,
            ip_address=str(e.ip_address) if e.ip_address else None,
            details=e.details,
        )
        for e in rows
    ]
