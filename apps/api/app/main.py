"""Einstiegspunkt des Backends.

Alle Routen liegen unter /api/v1. Caddy leitet /api/* an diesen Dienst weiter.
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api import health, realtime
from app.core.config import get_settings
from app.core.middleware import SecurityHeadersMiddleware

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
            allow_headers=["Authorization", "Content-Type"],
        )

    app.include_router(health.router, prefix=API_PREFIX)
    app.include_router(realtime.router, prefix=API_PREFIX)
    return app


app = create_app()
