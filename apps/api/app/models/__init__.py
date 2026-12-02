"""Alle Datenmodelle werden hier importiert, damit Alembic sie findet."""

from app.models.system import AppMeta
from app.modules.calendar.models import CalendarEvent, CalendarEventParticipant
from app.modules.notifications.models import Device, Notification, NotificationDelivery
from app.modules.tasks.models import Task, TaskAssignee, TaskCompletion
from app.modules.users.models import AuthSession, Family, SecurityEvent, User, UserPermission

__all__ = [
    "AppMeta",
    "AuthSession",
    "CalendarEvent",
    "CalendarEventParticipant",
    "Device",
    "Family",
    "Notification",
    "NotificationDelivery",
    "SecurityEvent",
    "Task",
    "TaskAssignee",
    "TaskCompletion",
    "User",
    "UserPermission",
]
