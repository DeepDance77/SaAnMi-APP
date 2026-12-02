"""Alle Datenmodelle werden hier importiert, damit Alembic sie findet."""

from app.models.system import AppMeta
from app.modules.calendar.models import CalendarEvent, CalendarEventParticipant
from app.modules.documents.models import Document, DocumentPerson, DocumentShare
from app.modules.gallery.models import (
    Album,
    AlbumMember,
    Photo,
    PhotoComment,
    PhotoFavorite,
    PhotoPerson,
)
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
from app.modules.trips.models import PackingItem, Trip, TripParticipant
from app.modules.users.models import AuthSession, Family, SecurityEvent, User, UserPermission

__all__ = [
    "Album",
    "AlbumMember",
    "AppMeta",
    "AuthSession",
    "CalendarEvent",
    "CalendarEventParticipant",
    "Conversation",
    "ConversationMember",
    "Device",
    "Document",
    "DocumentPerson",
    "DocumentShare",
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
    "PackingItem",
    "Photo",
    "PhotoComment",
    "PhotoFavorite",
    "PhotoPerson",
    "PlaceRule",
    "SecurityEvent",
    "ShoppingItem",
    "ShoppingList",
    "Store",
    "StoreFavorite",
    "Task",
    "TaskAssignee",
    "TaskCompletion",
    "Trip",
    "TripParticipant",
    "User",
    "UserPermission",
]
