"""Rechtemodell und automatische Prüfung, dass jeder Endpunkt geschützt ist."""

from fastapi.routing import iter_route_contexts

from app.modules.auth.deps import get_current_user
from app.modules.users.permissions import ACTIONS, AREAS, ROLE_DEFAULTS, Role, effective_permissions

# Ausdrücklich öffentliche Endpunkte – jede Erweiterung dieser Liste ist eine
# bewusste Sicherheitsentscheidung und muss in docs/SECURITY.md begründet werden.
PUBLIC = {
    "/api/v1/health",
    "/api/v1/health/ready",
    "/api/v1/auth/login",
    "/api/v1/auth/refresh",
    "/api/v1/ws",  # prüft die Anmeldung selbst in der ersten Nachricht (test_auth)
    # iPhone-Kurzbefehl: geheimer Link als Schlüssel, nur Hash gespeichert, ratenbegrenzt,
    # meldet nur bei aktiver Freigabe (test_locator, SECURITY.md)
    "/api/v1/location/shortcut/{token}/{action}",
    # Android-App: kurzlebiger, HMAC-signierter Link (15 min), ratenbegrenzt (test_appupdate)
    "/api/v1/app/android/download/{token}",
    "/api/v1/openapi.json",  # nur außerhalb der Produktion vorhanden
    "/api/v1/docs",
    "/docs/oauth2-redirect",
}


def _calls(dependant) -> set:
    found = {dependant.call}
    for dep in dependant.dependencies:
        found |= _calls(dep)
    return found


def test_jeder_endpunkt_verlangt_anmeldung():
    from app.main import create_app

    app = create_app()
    unprotected = []
    checked = 0
    for ctx in iter_route_contexts(app.routes):
        if ctx.path in PUBLIC:
            continue
        dependant = getattr(ctx.route, "dependant", None)
        assert dependant is not None, f"Unbekannter Routentyp: {ctx.path}"
        checked += 1
        if get_current_user not in _calls(dependant):
            unprotected.append(f"{sorted(ctx.methods or [])} {ctx.path}")
    assert checked >= 20
    assert unprotected == [], f"Ungeschützte Endpunkte: {unprotected}"


def test_admin_hat_immer_alle_rechte_auch_bei_verboten():
    perms = effective_permissions(Role.ADMIN, [("budget", "read", False)])
    assert all(perms[a] == set(ACTIONS) for a in AREAS)


def test_rollenstandards_entsprechen_dem_konzept():
    child = ROLE_DEFAULTS[Role.CHILD]
    assert child["budget"] == set() and child["documents"] == set()
    assert "manage" not in set().union(*ROLE_DEFAULTS[Role.ADULT].values())
    guest = ROLE_DEFAULTS[Role.GUEST]
    assert {a for a, acts in guest.items() if acts} == {
        "dashboard",
        "calendar",
        "shopping",
        "board",
    }
    assert all(acts <= {"read"} for acts in guest.values())
    assert set(ROLE_DEFAULTS) == set(Role)
    for role in Role:
        assert set(ROLE_DEFAULTS[role]) == set(AREAS)


def test_unbekannte_bereiche_in_overrides_werden_ignoriert():
    perms = effective_permissions(
        Role.CHILD, [("gibtsnicht", "read", True), ("budget", "fliegen", True)]
    )
    assert perms == {a: set(v) for a, v in ROLE_DEFAULTS[Role.CHILD].items()}
