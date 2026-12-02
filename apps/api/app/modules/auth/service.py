"""Anmeldung, Token-Erneuerung (mit Rotation) und Abmeldung."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ratelimit import valid_ip
from app.core.security import hash_password, needs_rehash, verify_password
from app.modules.auth.audit import log_event
from app.modules.auth.tokens import create_access_token, hash_token, new_refresh_token
from app.modules.users.models import AuthSession, User
from app.modules.users.service import ServiceError, find_by_login, revoke_sessions

# Wird geprüft, wenn der Benutzer nicht existiert – gleiche Rechenzeit wie ein echter
# Versuch, damit sich über die Antwortzeit nicht erkennen lässt, ob ein Konto existiert.
_DUMMY_HASH = hash_password("dummy-password-for-timing")

INVALID_LOGIN = "Benutzername/E-Mail oder Passwort ist falsch."


@dataclass
class IssuedTokens:
    access_token: str
    expires_in: int
    refresh_token: str
    session: AuthSession
    user: User


def _client_info(request: Request) -> tuple[str | None, str | None]:
    ip = valid_ip(request)
    ua = (request.headers.get("user-agent") or "")[:300] or None
    return ip, ua


def _issue(db: Session, user: User, session: AuthSession) -> IssuedTokens:
    access, ttl = create_access_token(user.id, session.id)
    return IssuedTokens(access, ttl, "", session, user)


def login(
    db: Session,
    request: Request,
    *,
    login: str,
    password: str,
    client_type: str,
    device_name: str | None,
) -> IssuedTokens:
    settings = get_settings()
    now = datetime.now(UTC)
    user = find_by_login(db, login)

    if user is None:
        verify_password(password, _DUMMY_HASH)
        log_event(db, "login_failed", request=request, reason="unknown_user")
        db.commit()
        raise ServiceError(INVALID_LOGIN, 401)

    if user.locked_until and user.locked_until > now:
        log_event(db, "login_blocked_locked", request=request, user_id=user.id)
        db.commit()
        raise ServiceError(
            "Zu viele Fehlversuche – das Konto ist vorübergehend gesperrt. "
            "Bitte später erneut versuchen.",
            423,
        )

    if not verify_password(password, user.password_hash):
        user.failed_login_count += 1
        reason = "wrong_password"
        if user.failed_login_count >= settings.login_max_failures:
            user.locked_until = now + timedelta(minutes=settings.login_lockout_minutes)
            user.failed_login_count = 0
            reason = "locked"
            log_event(db, "account_locked", request=request, user_id=user.id)
        log_event(db, "login_failed", request=request, user_id=user.id, reason=reason)
        db.commit()
        raise ServiceError(INVALID_LOGIN, 401)

    if not user.is_active:
        log_event(db, "login_failed", request=request, user_id=user.id, reason="inactive")
        db.commit()
        raise ServiceError(INVALID_LOGIN, 401)

    # Erfolg
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now

    refresh = new_refresh_token()
    ip, ua = _client_info(request)
    session = AuthSession(
        user_id=user.id,
        refresh_token_hash=hash_token(refresh),
        client_type=client_type,
        device_name=(device_name or "").strip()[:100] or None,
        ip_address=ip,
        user_agent=ua,
        expires_at=now + timedelta(days=settings.refresh_token_days),
    )
    db.add(session)
    db.flush()
    log_event(db, "login_success", request=request, user_id=user.id, session_id=str(session.id))
    db.commit()
    issued = _issue(db, user, session)
    issued.refresh_token = refresh
    return issued


# Browser: Mehrere Tabs teilen sich dasselbe Refresh-Cookie. Erneuern zwei Tabs fast
# gleichzeitig, kommt das gerade ersetzte Token ein zweites Mal an. Innerhalb dieses
# kurzen Fensters gilt das nicht als Diebstahl: Es gibt nur ein neues Zugriffstoken,
# KEIN neues Refresh-Token (das Cookie aus der ersten Antwort bleibt gültig).
CONCURRENT_REFRESH_GRACE = timedelta(seconds=30)


def refresh(db: Session, request: Request, token: str, *, web: bool = False) -> IssuedTokens:
    """Rotiert das Refresh-Token. Bei `refresh_token == ""` wurde nicht rotiert (paralleler Tab)."""
    settings = get_settings()
    now = datetime.now(UTC)
    token_hash = hash_token(token)
    session = db.scalar(select(AuthSession).where(AuthSession.refresh_token_hash == token_hash))

    if session is None:
        # Wurde ein bereits ersetztes Token erneut benutzt? -> möglicher Diebstahl
        stolen = db.scalar(select(AuthSession).where(AuthSession.previous_token_hash == token_hash))
        if (
            web
            and stolen is not None
            and stolen.revoked_at is None
            and stolen.expires_at > now
            and stolen.last_used_at is not None
            and now - stolen.last_used_at <= CONCURRENT_REFRESH_GRACE
        ):
            user = db.get(User, stolen.user_id)
            if user is not None and user.is_active:
                issued = _issue(db, user, stolen)
                issued.refresh_token = ""
                return issued
        if stolen is not None:
            n = revoke_sessions(db, stolen.user_id, "token_reuse")
            log_event(
                db,
                "token_reuse_detected",
                request=request,
                user_id=stolen.user_id,
                revoked_sessions=n,
            )
            db.commit()
        raise ServiceError("Sitzung ungültig. Bitte neu anmelden.", 401)

    user = db.get(User, session.user_id)
    if (
        session.revoked_at is not None
        or session.expires_at <= now
        or user is None
        or not user.is_active
    ):
        raise ServiceError("Sitzung ungültig. Bitte neu anmelden.", 401)

    new_token = new_refresh_token()
    session.previous_token_hash = token_hash
    session.refresh_token_hash = hash_token(new_token)
    session.last_used_at = now
    session.expires_at = now + timedelta(days=settings.refresh_token_days)
    ip, _ = _client_info(request)
    session.ip_address = ip
    db.commit()
    issued = _issue(db, user, session)
    issued.refresh_token = new_token
    return issued


def logout(db: Session, request: Request, session: AuthSession) -> None:
    if session.revoked_at is None:
        session.revoked_at = datetime.now(UTC)
        session.revoked_reason = "logout"
    log_event(db, "logout", request=request, user_id=session.user_id, session_id=str(session.id))
    db.commit()
