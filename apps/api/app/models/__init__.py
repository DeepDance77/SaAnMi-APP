"""Alle Datenmodelle werden hier importiert, damit Alembic sie findet."""

from app.models.system import AppMeta
from app.modules.calendar.models import CalendarEvent, CalendarEventParticipant
from app.modules.locator.models import (
    FamilyPlace,
    GeofenceEvent,
    GeofenceState,
    LocationHistory,
    LocationNotification,
    LocationSettings,
    LocationShare,
    LocationUpdate,
    PlaceRule,
)
from app.modules.messages.models import (
    Conversation,
    ConversationMember,
    Message,
    MessageAttachment,
)
from app.modules.notifications.models import Device, Notification, NotificationDelivery
from app.modules.shopping.models import ShoppingItem, ShoppingList, Store, StoreFavorite
from app.modules.tasks.models import Task, TaskAssignee, TaskCompletion
from app.modules.users.models import AuthSession, Family, SecurityEvent, User, UserPermission

__all__ = [
    "AppMeta",
    "AuthSession",
    "CalendarEvent",
    "CalendarEventParticipant",
    "Conversation",
    "ConversationMember",
    "Device",
    "Family",
    "FamilyPlace",
    "GeofenceEvent",
    "GeofenceState",
    "LocationHistory",
    "LocationNotification",
    "LocationSettings",
    "LocationShare",
    "LocationUpdate",
    "Message",
    "MessageAttachment",
    "Notification",
    "NotificationDelivery",
    "PlaceRule",
    "SecurityEvent",
    "ShoppingItem",
    "ShoppingList",
    "Store",
    "StoreFavorite",
    "Task",
    "TaskAssignee",
    "TaskCompletion",
    "User",
    "UserPermission",
]
