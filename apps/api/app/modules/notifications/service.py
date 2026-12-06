"""Benachrichtigungen erzeugen (für alle Module).

- Jede Meldung landet im Verlauf des Empfängers (In-App).
- Push wird nur angefordert, wenn der Empfänger die Kategorie in seinen
  Benachrichtigungseinstellungen aktiviert hat.
- `dedupe_key` verhindert doppelte Meldungen für denselben Anlass.
"""

import uuid
from collections.abc import Iterable
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.modules.notifications.models import Device, Notification, NotificationDelivery
from app.modules.users.models import User

# Meldungstyp -> Kategorie in den Benachrichtigungseinstellungen
TYPE_CATEGORY: dict[str, str] = {
    "event_created": "calendar",
    "event_updated": "calendar",
    "event_reminder": "calendar",
    "task_assigned": "tasks",
    "task_due": "tasks",
    "task_reminder": "tasks",
    "message": "messages",
    "shopping_reminder": "shopping",
    "locator_arrival": "locator_arrivals",
    "locator_departure": "locator_departures",
    "trip_created": "trips",
    "trip_updated": "trips",
    "document_shared": "documents",
    "photos_added": "gallery",
    "photo_comment": "gallery",
    "board_post": "board",
    "board_comment": "board",
    "budget_limit": "budget",
}


def notify(
    db: Session,
    *,
    family_id: uuid.UUID,
    recipients: Iterable[uuid.UUID],
    type: str,
    title: str,
    body: str | None = None,
    data: dict[str, Any] | None = None,
    dedupe_key: str,
    exclude: uuid.UUID | None = None,
) -> int:
    """Legt Meldungen an (ohne Commit). Liefert die Anzahl NEU angelegter Meldungen."""
    category = TYPE_CATEGORY.get(type)
    if category is None:
        raise ValueError(f"Unbekannter Meldungstyp: {type}")
    ids = {r for r in recipients if r != exclude}
    if not ids:
        return 0
    users = db.scalars(
        select(User).where(User.id.in_(ids), User.family_id == family_id, User.is_active.is_(True))
    ).all()
    created = 0
    for user in users:
        push_requested = bool((user.notification_settings or {}).get(category, True))
        stmt = (
            insert(Notification)
            .values(
                family_id=family_id,
                user_id=user.id,
                type=type,
                category=category,
                title=title[:200],
                body=body,
                data=data or {},
                dedupe_key=dedupe_key[:200],
                push_requested=push_requested,
            )
            .on_conflict_do_nothing(constraint="uq_notifications_user_dedupe")
            .returning(Notification.id)
        )
        new_id = db.execute(stmt).scalar_one_or_none()
        if new_id is None:
            continue  # bereits gemeldet
        created += 1
        if push_requested:
            for device in db.scalars(
                select(Device).where(Device.user_id == user.id, Device.disabled_at.is_(None))
            ):
                db.add(NotificationDelivery(notification_id=new_id, device_id=device.id))
    db.flush()
    return created
