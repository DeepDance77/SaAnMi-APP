"""Familienlogo für die Startseite: /api/v1/family/logo.

Ein Familienfoto (z. B. aus dem Urlaub) erscheint als ovales Logo, rundherum die Namen.
- Hochladen, Ändern, Entfernen: nur mit Verwaltungsrecht (`users` / `manage`)
- Ansehen: alle angemeldeten Familienmitglieder
- Das Bild wird geprüft, verkleinert und neu als WebP gespeichert -> alle Metadaten (EXIF, GPS)
  sind entfernt. Es liegt außerhalb des Web-Verzeichnisses und wird nur nach Anmeldung
  ausgeliefert. Es gehört NICHT ins Repository.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import case, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core import files
from app.db.session import get_db
from app.modules.auth.audit import log_event
from app.modules.auth.deps import CurrentUser, get_current_user, require
from app.modules.users.models import Family, User

router = APIRouter(prefix="/family", tags=["family"])
Db = Depends(get_db)
Auth = Depends(get_current_user)
Manager = Depends(require("users", "manage"))

LOGO_MAX_SIDE = 1200


class FamilyLogo(BaseModel):
    has_logo: bool
    caption: str  # eigener Text oder die Vornamen der Familie
    custom_caption: str | None
    updated_at: datetime | None


class LogoPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    caption: str | None = Field(default=None, max_length=120)


def _family(db: Session, current: CurrentUser) -> Family:
    family = db.get(Family, current.user.family_id)
    if family is None:  # pragma: no cover – Benutzer ohne Familie gibt es nicht
        raise HTTPException(404, detail="Familie nicht gefunden.")
    return family


def default_caption(db: Session, family: Family) -> str:
    """Vornamen aller aktiven Familienmitglieder ohne Gäste: Admins, Erwachsene, Kinder."""
    order = case({"admin": 0, "adult": 1, "child": 2}, value=User.role, else_=3)
    names = db.scalars(
        select(User.first_name)
        .where(User.family_id == family.id, User.is_active.is_(True), User.role != "guest")
        .order_by(order, User.created_at)
    ).all()
    return " · ".join(n.strip() for n in names if n and n.strip())


def _out(db: Session, family: Family) -> FamilyLogo:
    return FamilyLogo(
        has_logo=bool(family.logo_path),
        caption=family.logo_caption or default_caption(db, family),
        custom_caption=family.logo_caption,
        updated_at=family.logo_updated_at,
    )


def _changed(family: Family) -> None:
    hub.publish(family.id, {"type": "family_logo"})


@router.get("/logo-info", response_model=FamilyLogo)
def logo_info(current: CurrentUser = Auth, db: Session = Db) -> FamilyLogo:
    return _out(db, _family(db, current))


@router.get("/logo")
def logo_image(current: CurrentUser = Auth, db: Session = Db) -> FileResponse:
    family = _family(db, current)
    if not family.logo_path:
        raise HTTPException(404, detail="Es ist kein Familienlogo hinterlegt.")
    try:
        path = files.resolve(family.logo_path)
    except files.FileRejected as e:
        raise HTTPException(404, detail="Datei nicht gefunden.") from e
    if not path.is_file():
        raise HTTPException(404, detail="Datei nicht gefunden.")
    return FileResponse(
        path,
        media_type="image/webp",
        headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"},
    )


@router.put("/logo", response_model=FamilyLogo)
async def upload_logo(
    request: Request,
    file: UploadFile = File(...),  # noqa: B008
    current: CurrentUser = Manager,
    db: Session = Db,
) -> FamilyLogo:
    data = await file.read()
    try:
        img = files.store_image("family", data, max_side=LOGO_MAX_SIDE, thumb_side=64)
    except files.FileRejected as e:
        raise HTTPException(e.status_code, detail=e.message) from e
    files.delete(img.thumb_path)  # Vorschau wird nicht gebraucht
    family = _family(db, current)
    old = family.logo_path
    family.logo_path = img.file.relative_path
    family.logo_updated_at = datetime.now(UTC)
    log_event(db, "family_logo_changed", request=request, user_id=current.id)
    db.commit()
    files.delete(old)
    _changed(family)
    return _out(db, family)


@router.patch("/logo", response_model=FamilyLogo)
def update_logo(payload: LogoPatch, current: CurrentUser = Manager, db: Session = Db) -> FamilyLogo:
    family = _family(db, current)
    family.logo_caption = (payload.caption or "").strip() or None
    db.commit()
    _changed(family)
    return _out(db, family)


@router.delete("/logo", response_model=FamilyLogo)
def delete_logo(request: Request, current: CurrentUser = Manager, db: Session = Db) -> FamilyLogo:
    family = _family(db, current)
    old = family.logo_path
    family.logo_path = None
    family.logo_updated_at = None
    log_event(db, "family_logo_removed", request=request, user_id=current.id)
    db.commit()
    files.delete(old)
    _changed(family)
    return _out(db, family)
