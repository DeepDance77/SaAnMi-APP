"""Alle Datenmodelle werden hier importiert, damit Alembic sie findet."""

from app.models.system import AppMeta
from app.modules.board.models import BoardComment, BoardPost
from app.modules.budget.models import (
    BudgetBook,
    BudgetCategory,
    BudgetEntry,
    BudgetEntryShare,
    BudgetLimitAlert,
    BudgetMember,
    BudgetRecurring,
)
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
from app.modules.meals.models import MealPlanEntry, Recipe, RecipeFavorite, RecipeIngredient
from app.modules.messages.models import (
    Conversation,
    ConversationMember,
    Message,
    MessageAttachment,
)
from app.modules.notifications.models import Device, Notification, NotificationDelivery
from app.modules.shopping.models import (
    ShoppingItem,
    ShoppingList,
    ShoppingReminder,
    ShoppingSuggestion,
    Store,
    StoreFavorite,
)
from app.modules.tasks.models import Task, TaskAssignee, TaskCompletion
from app.modules.trips.models import PackingItem, Trip, TripParticipant
from app.modules.users.models import AuthSession, Family, SecurityEvent, User, UserPermission
from app.modules.wishlists.models import WishItem, Wishlist, WishlistShare  # noqa: E402

__all__ = [
    "BudgetBook",
    "BudgetCategory",
    "BudgetEntry",
    "BudgetEntryShare",
    "BudgetLimitAlert",
    "BudgetMember",
    "BudgetRecurring",
    "Album",
    "AlbumMember",
    "AppMeta",
    "AuthSession",
    "BoardComment",
    "BoardPost",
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
    "MealPlanEntry",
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
    "Recipe",
    "RecipeFavorite",
    "RecipeIngredient",
    "SecurityEvent",
    "ShoppingItem",
    "ShoppingList",
    "ShoppingReminder",
    "ShoppingSuggestion",
    "Store",
    "StoreFavorite",
    "Task",
    "TaskAssignee",
    "TaskCompletion",
    "Trip",
    "TripParticipant",
    "User",
    "UserPermission",
    "WishItem",
    "Wishlist",
    "WishlistShare",
]
