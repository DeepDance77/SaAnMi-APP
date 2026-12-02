"""Rollen und Berechtigungen (Masterauftrag Abschnitt 7).

Wirksames Recht = Standardrecht der Rolle, überschrieben durch individuelle
Einträge (erlaubt/verboten) je Benutzer, Bereich und Aktion.
Administratoren haben immer alle Rechte – sie können nicht ausgesperrt werden.

Spiegel im Client: packages/shared-types (ROLES, FEATURE_AREAS, PERMISSION_ACTIONS).
"""

from collections.abc import Iterable
from enum import StrEnum


class Role(StrEnum):
    ADMIN = "admin"
    ADULT = "adult"
    CHILD = "child"
    GUEST = "guest"


AREAS: tuple[str, ...] = (
    "dashboard",
    "calendar",
    "shopping",
    "messages",
    "trips",
    "tasks",
    "documents",
    "gallery",
    "wishlists",
    "meals",
    "board",
    "budget",
    "locator",
    "users",
)

ACTIONS: tuple[str, ...] = ("read", "create", "update", "delete", "share", "manage")

_ALL = set(ACTIONS)
_EDIT = {"read", "create", "update", "delete", "share"}
_RCU = {"read", "create", "update"}

ROLE_DEFAULTS: dict[Role, dict[str, set[str]]] = {
    Role.ADMIN: {area: set(_ALL) for area in AREAS},
    # Erwachsene: alles außer Verwaltung; Benutzerliste nur lesen
    Role.ADULT: {**{area: set(_EDIT) for area in AREAS}, "users": {"read"}},
    # Kinder: Alltagsfunktionen, keine Dokumente und keine Finanzen
    Role.CHILD: {
        "dashboard": {"read"},
        "calendar": set(_RCU),
        "shopping": set(_RCU),
        "messages": {"read", "create"},
        "trips": {"read"},
        "tasks": set(_RCU),
        "documents": set(),
        "gallery": {"read", "create"},
        "wishlists": {"read", "create", "update", "delete"},
        "meals": {"read"},
        "board": {"read", "create"},
        "budget": set(),
        "locator": {"read"},
        "users": {"read"},
    },
    # Gäste: nur ausgewählte Bereiche lesen
    Role.GUEST: {
        **{area: set() for area in AREAS},
        "dashboard": {"read"},
        "calendar": {"read"},
        "shopping": {"read"},
        "board": {"read"},
    },
}

PermissionMap = dict[str, list[str]]


def effective_permissions(
    role: Role | str, overrides: Iterable[tuple[str, str, bool]] = ()
) -> dict[str, set[str]]:
    """Berechnet die wirksamen Rechte. overrides: (bereich, aktion, erlaubt)."""
    role = Role(role)
    result = {area: set(actions) for area, actions in ROLE_DEFAULTS[role].items()}
    if role is Role.ADMIN:
        return result
    for area, action, allowed in overrides:
        if area not in result or action not in ACTIONS:
            continue
        if allowed:
            result[area].add(action)
        else:
            result[area].discard(action)
    return result


def to_sorted_map(perms: dict[str, set[str]]) -> PermissionMap:
    order = {a: i for i, a in enumerate(ACTIONS)}
    return {area: sorted(perms.get(area, set()), key=order.__getitem__) for area in AREAS}
