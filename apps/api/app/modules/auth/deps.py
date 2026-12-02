"""Zentrale Abhängigkeiten für Anmeldung und Rechteprüfung.

Jeder geschützte Endpunkt hängt (direkt oder über `require`) von
`get_current_user` ab. Ein Test prüft das automatisch für alle Routen.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.tokens import decode_access_token
from app.modules.users.models import AuthSession, User
from app.modules.users.permissions import ACTIONS, AREAS, Role, effective_permissions

_UNAUTHORIZED = HTTPException(
    status.HTTP_401_UNAUTHORIZED,
    detail="Nicht angemeldet oder Sitzung abgelaufen.",
    headers={"WWW-Authenticate": "Bearer"},
)


@dataclass
class CurrentUser:
    user: User
    session: AuthSession
    permissions: dict[str, set[str]]

    @property
    def id(self):  # noqa: ANN201
        return self.user.id

    @property
    def is_admin(self) -> bool:
        return self.user.role == Role.ADMIN

    def can(self, area: str, action: str) -> bool:
        return action in self.permissions.get(area, set())


def _bearer_token(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    return token.strip()


def authenticate_token(db: Session, token: str | None) -> CurrentUser | None:
    """Prüft Token, Sitzung und Benutzerstatus. Auch für WebSockets genutzt."""
    if not token:
        return None
    claims = decode_access_token(token)
    if claims is None:
        return None
    session = db.get(AuthSession, claims.session_id)
    now = datetime.now(UTC)
    if (
        session is None
        or session.user_id != claims.user_id
        or session.revoked_at is not None
        or session.expires_at <= now
    ):
        return None
    user = db.get(User, claims.user_id)
    if user is None or not user.is_active:
        return None
    overrides = [(p.area, p.action, p.allowed) for p in user.permission_overrides]
    return CurrentUser(user, session, effective_permissions(user.role, overrides))


def get_current_user(request: Request, db: Session = Depends(get_db)) -> CurrentUser:  # noqa: B008
    current = authenticate_token(db, _bearer_token(request))
    if current is None:
        raise _UNAUTHORIZED
    return current


def require(area: str, action: str) -> Callable[..., CurrentUser]:
    """Dependency-Fabrik: verlangt das Recht `action` im Bereich `area`."""
    if area not in AREAS or action not in ACTIONS:
        raise ValueError(f"Unbekanntes Recht: {area}/{action}")

    def dependency(current: CurrentUser = Depends(get_current_user)) -> CurrentUser:  # noqa: B008
        if not current.can(area, action):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, detail="Dafür fehlt dir die Berechtigung."
            )
        return current

    dependency.__name__ = f"require_{area}_{action}"
    return dependency
