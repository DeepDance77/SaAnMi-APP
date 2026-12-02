"""Rechteprüfung für andere Benutzer (z. B. Empfänger von Benachrichtigungen)."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.users.models import User
from app.modules.users.permissions import effective_permissions


def user_can(user: User, area: str, action: str = "read") -> bool:
    if not user.is_active:
        return False
    overrides = [(p.area, p.action, p.allowed) for p in user.permission_overrides]
    return action in effective_permissions(user.role, overrides).get(area, set())


def family_users_with(
    db: Session, family_id: uuid.UUID, area: str, action: str = "read"
) -> list[User]:
    users = db.scalars(
        select(User).where(User.family_id == family_id, User.is_active.is_(True))
    ).all()
    return [u for u in users if user_can(u, area, action)]
