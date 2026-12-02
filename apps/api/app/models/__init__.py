"""Alle Datenmodelle werden hier importiert, damit Alembic sie findet.

Phase 1 enthält nur die Systemtabelle `app_meta`. Die Fachmodelle
(users, roles, permissions, calendar_*, shopping_*, location_* …) folgen
in den jeweiligen Phasen – geplant in docs/DATABASE.md.
"""

from app.models.system import AppMeta

__all__ = ["AppMeta"]
