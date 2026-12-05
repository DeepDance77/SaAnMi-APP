"""Einstiegspunkt des Backends.

Alle Routen liegen unter /api/v1. Caddy leitet /api/* an diesen Dienst weiter.
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api import health, realtime
from app.core.config import get_settings
from app.core.middleware import SecurityHeadersMiddleware
from app.modules.appupdate import router as appupdate_router
from app.modules.auth import router as auth_router
from app.modules.board import router as board_router
from app.modules.budget import router as budget_router
from app.modules.calendar import router as calendar_router
from app.modules.documents import router as documents_router
from app.modules.family import router as family_router
from app.modules.gallery import router as gallery_router
from app.modules.locator import router as locator_router
from app.modules.meals import router as meals_router
from app.modules.messages import router as messages_router
from app.modules.notifications import router as notifications_router
from app.modules.shopping import router as shopping_router
from app.modules.tasks import router as tasks_router
from app.modules.trips import router as trips_router
from app.modules.users import router as users_router
from app.modules.wishlists import router as wishlists_router

API_PREFIX = "/api/v1"


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=__version__,
        # Interaktive API-Doku nur außerhalb der Produktion
        docs_url=None if settings.is_production else f"{API_PREFIX}/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else f"{API_PREFIX}/openapi.json",
    )

    app.add_middleware(SecurityHeadersMiddleware)
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "X-SaAnMi-Client"],
        )

    app.include_router(health.router, prefix=API_PREFIX)
    app.include_router(realtime.router, prefix=API_PREFIX)
    app.include_router(auth_router.router, prefix=API_PREFIX)
    app.include_router(users_router.router, prefix=API_PREFIX)
    app.include_router(calendar_router.router, prefix=API_PREFIX)
    app.include_router(tasks_router.router, prefix=API_PREFIX)
    app.include_router(notifications_router.router, prefix=API_PREFIX)
    app.include_router(shopping_router.router, prefix=API_PREFIX)
    app.include_router(messages_router.router, prefix=API_PREFIX)
    if settings.locator_enabled:  # Familienkarte – seit 0.12.0 standardmäßig aus
        app.include_router(locator_router.router, prefix=API_PREFIX)
    app.include_router(trips_router.router, prefix=API_PREFIX)
    if settings.documents_enabled:  # seit 0.14.0 standardmäßig aus
        app.include_router(documents_router.router, prefix=API_PREFIX)
    if settings.gallery_enabled:  # seit 0.14.0 standardmäßig aus
        app.include_router(gallery_router.router, prefix=API_PREFIX)
    app.include_router(wishlists_router.router, prefix=API_PREFIX)
    app.include_router(meals_router.router, prefix=API_PREFIX)
    app.include_router(board_router.router, prefix=API_PREFIX)
    if settings.budget_enabled:  # seit 0.14.0 standardmäßig aus
        app.include_router(budget_router.router, prefix=API_PREFIX)
    app.include_router(appupdate_router.router, prefix=API_PREFIX)
    app.include_router(family_router.router, prefix=API_PREFIX)
    return app


app = create_app()
