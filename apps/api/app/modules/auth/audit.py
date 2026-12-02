"""Protokollierung sicherheitsrelevanter Ereignisse."""

import uuid
from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.ratelimit import valid_ip
from app.modules.users.models import SecurityEvent


def log_event(
    db: Session,
    event_type: str,
    *,
    request: Request | None = None,
    user_id: uuid.UUID | None = None,
    actor_id: uuid.UUID | None = None,
    **details: Any,
) -> None:
    """Fügt ein Ereignis hinzu. Gespeichert wird mit dem nächsten Commit des Aufrufers.

    Niemals Passwörter oder Tokens in `details` übergeben.
    """
    ip = None
    ua = None
    if request is not None:
        ip = valid_ip(request)
        ua = (request.headers.get("user-agent") or "")[:300] or None
    db.add(
        SecurityEvent(
            event_type=event_type,
            user_id=user_id,
            actor_id=actor_id,
            ip_address=ip,
            user_agent=ua,
            details={k: v for k, v in details.items() if v is not None},
        )
    )
