"""Dokumentenverwaltung /api/v1/documents.

Standard: PRIVAT. Sichtbar für Eigentümer, bei „family“ für alle mit Leserecht, bei „private“
nur zusätzlich für ausdrücklich Freigegebene. Auch Administratoren sehen fremde private Dokumente
nicht. Zugriffe auf fremde Dokumente werden protokolliert.
"""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Select, delete, exists, or_, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core import files
from app.db.session import get_db
from app.modules.auth.audit import log_event
from app.modules.auth.deps import CurrentUser, require
from app.modules.documents.models import (
    DOCUMENT_CATEGORIES,
    Document,
    DocumentPerson,
    DocumentShare,
)
from app.modules.notifications.service import notify
from app.modules.trips.models import Trip
from app.modules.users.access import family_users_with, user_can
from app.modules.users.models import User

router = APIRouter(prefix="/documents", tags=["documents"])
Db = Depends(get_db)
Read = Depends(require("documents", "read"))
Create = Depends(require("documents", "create"))

Category = Literal[
    "identity",
    "insurance",
    "contract",
    "health",
    "school",
    "finance",
    "home",
    "vehicle",
    "travel",
    "other",
]
assert set(Category.__args__) == set(DOCUMENT_CATEGORIES)  # type: ignore[attr-defined]


class DocumentOut(BaseModel):
    id: uuid.UUID
    title: str
    category: str
    note: str | None
    visibility: str
    owner_id: uuid.UUID
    person_ids: list[uuid.UUID]
    share_ids: list[uuid.UUID]  # nur für den Eigentümer gefüllt
    trip_id: uuid.UUID | None
    original_name: str
    mime_type: str
    size_bytes: int
    has_thumb: bool
    created_at: datetime
    updated_at: datetime | None
    can_edit: bool


class DocumentPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    category: Category | None = None
    note: str | None = Field(default=None, max_length=1000)
    visibility: Literal["private", "family"] | None = None
    person_ids: list[uuid.UUID] | None = Field(default=None, max_length=20)
    share_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)
    trip_id: uuid.UUID | None = None


# ------------------------------------------------------------------ Sichtbarkeit


def visible_documents_query(current: CurrentUser) -> Select[tuple[Document]]:
    """Alle Dokumente, die `current` sehen darf (Prüfung immer im Backend)."""
    shared = exists().where(
        DocumentShare.document_id == Document.id, DocumentShare.user_id == current.id
    )
    return select(Document).where(
        Document.family_id == current.user.family_id,
        or_(Document.owner_id == current.id, Document.visibility == "family", shared),
    )


def _get(db: Session, current: CurrentUser, doc_id: uuid.UUID) -> Document:
    d = db.scalar(visible_documents_query(current).where(Document.id == doc_id))
    if d is None:
        # bewusst gleiche Antwort wie „gibt es nicht“: nichts über fremde Dokumente verraten
        raise HTTPException(404, detail="Dokument nicht gefunden.")
    return d


def _can_edit(d: Document, current: CurrentUser) -> bool:
    if d.owner_id == current.id:
        return True
    # Familiendokumente darf auch die Verwaltung pflegen; private nie
    return d.visibility == "family" and current.can("documents", "manage")


def _out(db: Session, d: Document, current: CurrentUser) -> DocumentOut:
    persons = list(
        db.scalars(select(DocumentPerson.user_id).where(DocumentPerson.document_id == d.id))
    )
    shares = (
        list(db.scalars(select(DocumentShare.user_id).where(DocumentShare.document_id == d.id)))
        if d.owner_id == current.id
        else []
    )
    return DocumentOut(
        id=d.id,
        title=d.title,
        category=d.category,
        note=d.note,
        visibility=d.visibility,
        owner_id=d.owner_id,
        person_ids=persons,
        share_ids=shares,
        trip_id=d.trip_id,
        original_name=d.original_name,
        mime_type=d.mime_type,
        size_bytes=d.size_bytes,
        has_thumb=d.thumb_path is not None,
        created_at=d.created_at,
        updated_at=d.updated_at,
        can_edit=_can_edit(d, current),
    )


def _check_users(db: Session, current: CurrentUser, ids: list[uuid.UUID]) -> list[uuid.UUID]:
    ids = list(dict.fromkeys(ids))
    if not ids:
        return []
    found = set(
        db.scalars(
            select(User.id).where(User.id.in_(ids), User.family_id == current.user.family_id)
        )
    )
    if len(found) != len(ids):
        raise HTTPException(422, detail="Unbekanntes Familienmitglied.")
    return ids


def _check_trip(db: Session, current: CurrentUser, trip_id: uuid.UUID | None) -> None:
    if trip_id is None:
        return
    t = db.get(Trip, trip_id)
    if t is None or t.family_id != current.user.family_id:
        raise HTTPException(422, detail="Unbekannter Urlaub.")


def _set_people(
    db: Session, d: Document, person_ids: list[uuid.UUID] | None, share_ids: list[uuid.UUID] | None
) -> None:
    if person_ids is not None:
        db.execute(delete(DocumentPerson).where(DocumentPerson.document_id == d.id))
        for u in person_ids:
            db.add(DocumentPerson(document_id=d.id, user_id=u))
    if share_ids is not None:
        db.execute(delete(DocumentShare).where(DocumentShare.document_id == d.id))
        for u in share_ids:
            if u != d.owner_id:
                db.add(DocumentShare(document_id=d.id, user_id=u))


def _notify_new_readers(
    db: Session, d: Document, current: CurrentUser, before: set[uuid.UUID]
) -> None:
    """Meldung „Neues Dokument“ an alle, die es jetzt neu sehen dürfen (und Leserecht haben)."""
    if d.visibility == "family":
        now = {u.id for u in family_users_with(db, d.family_id, "documents")}
    else:
        share_ids = set(
            db.scalars(select(DocumentShare.user_id).where(DocumentShare.document_id == d.id))
        )
        now = {
            u.id
            for u in db.scalars(select(User).where(User.id.in_(share_ids))).all()
            if user_can(u, "documents")
        }
    targets = now - before - {current.id}
    if targets:
        notify(
            db,
            family_id=d.family_id,
            recipients=targets,
            type="document_shared",
            title=f"Neues Dokument: {d.title}",
            body=f"von {current.user.first_name}",
            data={"kind": "document", "document_id": str(d.id)},
            dedupe_key=f"document:{d.id}",
        )
        hub.publish(d.family_id, {"type": "document", "document_id": str(d.id)}, user_ids=targets)


def _readers(db: Session, d: Document) -> set[uuid.UUID]:
    if d.visibility == "family":
        return {u.id for u in family_users_with(db, d.family_id, "documents")}
    return set(db.scalars(select(DocumentShare.user_id).where(DocumentShare.document_id == d.id)))


# ------------------------------------------------------------------ Endpunkte


@router.get("", response_model=list[DocumentOut])
def list_documents(
    category: Category | None = None,
    person_id: uuid.UUID | None = None,
    trip_id: uuid.UUID | None = None,
    q: str | None = Query(default=None, max_length=100),
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[DocumentOut]:
    query = visible_documents_query(current)
    if category:
        query = query.where(Document.category == category)
    if trip_id:
        query = query.where(Document.trip_id == trip_id)
    if person_id:
        query = query.where(
            exists().where(
                DocumentPerson.document_id == Document.id, DocumentPerson.user_id == person_id
            )
        )
    if q and q.strip():
        pattern = f"%{q.strip().replace('%', '').replace('_', '')}%"
        query = query.where(or_(Document.title.ilike(pattern), Document.note.ilike(pattern)))
    rows = db.scalars(query.order_by(Document.created_at.desc()).limit(500)).all()
    return [_out(db, d, current) for d in rows]


@router.post("", response_model=DocumentOut, status_code=201)
async def upload_document(
    file: Annotated[UploadFile, File()],
    title: Annotated[str, Form(min_length=1, max_length=200)],
    category: Annotated[Category, Form()] = "other",
    visibility: Annotated[Literal["private", "family"], Form()] = "private",
    note: Annotated[str | None, Form(max_length=1000)] = None,
    person_ids: Annotated[list[uuid.UUID] | None, Form()] = None,
    share_ids: Annotated[list[uuid.UUID] | None, Form()] = None,
    trip_id: Annotated[uuid.UUID | None, Form()] = None,
    current: CurrentUser = Create,
    db: Session = Db,
) -> DocumentOut:
    if not title.strip():
        raise HTTPException(422, detail="Bitte einen Titel eingeben.")
    persons = _check_users(db, current, person_ids or [])
    shares = _check_users(db, current, share_ids or [])
    _check_trip(db, current, trip_id)
    data = await file.read()
    try:
        if data[:5] == b"%PDF-":
            stored = files.store_attachment("documents", data)
            thumb = None
        else:
            img = files.store_image("documents", data, max_side=4096, thumb_side=480)
            stored, thumb = img.file, img.thumb_path
    except files.FileRejected as e:
        raise HTTPException(e.status_code, detail=e.message) from e
    d = Document(
        family_id=current.user.family_id,
        owner_id=current.id,
        title=title.strip(),
        category=category,
        note=(note or "").strip() or None,
        visibility=visibility,
        trip_id=trip_id,
        file_path=stored.relative_path,
        thumb_path=thumb,
        original_name=(file.filename or "dokument")[:255],
        mime_type=stored.mime_type,
        size_bytes=stored.size_bytes,
    )
    db.add(d)
    db.flush()
    _set_people(db, d, persons, shares)
    db.flush()
    _notify_new_readers(db, d, current, before=set())
    log_event(
        db, "document_uploaded", user_id=current.id, document_id=str(d.id), visibility=visibility
    )
    db.commit()
    return _out(db, d, current)


@router.get("/{doc_id}", response_model=DocumentOut)
def get_document(doc_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> DocumentOut:
    return _out(db, _get(db, current, doc_id), current)


@router.patch("/{doc_id}", response_model=DocumentOut)
def update_document(
    doc_id: uuid.UUID, body: DocumentPatch, current: CurrentUser = Read, db: Session = Db
) -> DocumentOut:
    d = _get(db, current, doc_id)
    if not _can_edit(d, current):
        raise HTTPException(403, detail="Dieses Dokument darfst du nicht bearbeiten.")
    data = body.model_dump(exclude_unset=True)
    if ("visibility" in data or "share_ids" in data) and d.owner_id != current.id:
        raise HTTPException(403, detail="Freigaben ändert nur der Eigentümer.")
    before = _readers(db, d)
    if "title" in data and data["title"] is not None:
        if not data["title"].strip():
            raise HTTPException(422, detail="Bitte einen Titel eingeben.")
        d.title = data["title"].strip()
    if "category" in data and data["category"]:
        d.category = data["category"]
    if "note" in data:
        d.note = (data["note"] or "").strip() or None
    if "visibility" in data and data["visibility"]:
        d.visibility = data["visibility"]
    if "trip_id" in data:
        _check_trip(db, current, data["trip_id"])
        d.trip_id = data["trip_id"]
    persons = (
        _check_users(db, current, data["person_ids"])
        if data.get("person_ids") is not None
        else None
    )
    shares = (
        _check_users(db, current, data["share_ids"]) if data.get("share_ids") is not None else None
    )
    _set_people(db, d, persons, shares)
    d.updated_at = datetime.now(d.created_at.tzinfo)
    db.flush()
    _notify_new_readers(db, d, current, before=before)
    db.commit()
    return _out(db, d, current)


@router.delete("/{doc_id}", status_code=204)
def delete_document(doc_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    d = _get(db, current, doc_id)
    if not (_can_edit(d, current) and current.can("documents", "delete")):
        raise HTTPException(403, detail="Dieses Dokument darfst du nicht löschen.")
    paths = (d.file_path, d.thumb_path)
    db.delete(d)
    log_event(db, "document_deleted", user_id=current.id, document_id=str(doc_id))
    db.commit()
    for p in paths:
        files.delete(p)
    return Response(status_code=204)


def _send(path: str, mime: str, filename: str | None, download: bool) -> FileResponse:
    try:
        full = files.resolve(path)
    except files.FileRejected as e:
        raise HTTPException(404, detail="Datei nicht gefunden.") from e
    if not full.exists():
        raise HTTPException(404, detail="Datei nicht gefunden.")
    return FileResponse(
        full,
        media_type=mime,
        filename=filename if download else None,
        content_disposition_type="attachment" if download else "inline",
        headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/{doc_id}/file")
def document_file(
    doc_id: uuid.UUID, download: bool = False, current: CurrentUser = Read, db: Session = Db
) -> FileResponse:
    d = _get(db, current, doc_id)
    if d.owner_id != current.id:
        # Zugriffe auf fremde Dokumente nachvollziehbar protokollieren
        log_event(db, "document_accessed", user_id=current.id, document_id=str(d.id))
        db.commit()
    name = d.original_name
    if d.mime_type == "image/webp" and not name.lower().endswith(".webp"):
        name = name.rsplit(".", 1)[0] + ".webp"
    return _send(d.file_path, d.mime_type, name, download)


@router.get("/{doc_id}/thumb")
def document_thumb(
    doc_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> FileResponse:
    d = _get(db, current, doc_id)
    if not d.thumb_path:
        raise HTTPException(404, detail="Keine Vorschau vorhanden.")
    return _send(d.thumb_path, "image/webp", None, False)
