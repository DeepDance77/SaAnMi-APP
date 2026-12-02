"""Health-Endpunkte für Docker-Healthchecks, Monitoring und den Client."""

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import __version__
from app.core.config import get_settings
from app.db.session import get_db

router = APIRouter(tags=["system"])


class HealthResponse(BaseModel):
    status: Literal["ok"]
    app: str
    version: str
    environment: str
    time: datetime


class ReadinessResponse(BaseModel):
    status: Literal["ok", "unavailable"]
    database: Literal["ok", "unavailable"]
    postgis: str | None = None
    # Letztes Lebenszeichen des Hintergrunddienstes (Erinnerungen/Push); None = noch nie gelaufen
    worker_last_seen: datetime | None = None


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness: Prozess läuft. Prüft bewusst NICHT die Datenbank."""
    settings = get_settings()
    return HealthResponse(
        status="ok",
        app=settings.app_name,
        version=__version__,
        environment=settings.saanmi_env,
        time=datetime.now(UTC),
    )


@router.get("/health/ready", response_model=ReadinessResponse)
def readiness(response: Response, db: Session = Depends(get_db)) -> ReadinessResponse:  # noqa: B008
    """Readiness: Datenbank erreichbar und PostGIS installiert."""
    try:
        postgis_version = db.execute(text("SELECT postgis_lib_version()")).scalar_one()
        beat = db.execute(
            text("SELECT value FROM app_meta WHERE key = 'worker_heartbeat'")
        ).scalar()
    except SQLAlchemyError:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return ReadinessResponse(status="unavailable", database="unavailable")
    return ReadinessResponse(
        status="ok",
        database="ok",
        postgis=str(postgis_version),
        worker_last_seen=datetime.fromisoformat(beat) if beat else None,
    )
