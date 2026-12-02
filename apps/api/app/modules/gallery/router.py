"""Familiengalerie /api/v1/gallery.

Alben sind für die ganze Familie (mit Leserecht „gallery“) oder nur für ausgewählte Mitglieder
sichtbar; der Ersteller sieht seine Alben immer. Fotos werden ohne Metadaten (kein GPS)
gespeichert. Löschen: eigene Fotos (mit Recht „delete“) oder Verwaltung.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Select, delete, exists, func, or_, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core import files
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.gallery.models import (
    Album,
    AlbumMember,
    Photo,
    PhotoComment,
    PhotoFavorite,
    PhotoPerson,
)
from app.modules.notifications.service import notify
from app.modules.trips.models import Trip
from app.modules.users.access import family_users_with
from app.modules.users.models import User

router = APIRouter(prefix="/gallery", tags=["gallery"])
Db = Depends(get_db)
Read = Depends(require("gallery", "read"))
Create = Depends(require("gallery", "create"))
MAX_FILES = 20


class AlbumIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    visibility: Literal["family", "members"] = "family"
    member_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    trip_id: uuid.UUID | None = None


class AlbumPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    visibility: Literal["family", "members"] | None = None
    member_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)
    trip_id: uuid.UUID | None = None
    cover_photo_id: uuid.UUID | None = None


class AlbumOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None
    visibility: str
    member_ids: list[uuid.UUID]
    trip_id: uuid.UUID | None
    created_by: uuid.UUID | None
    photo_count: int
    cover_photo_id: uuid.UUID | None
    can_edit: bool
    created_at: datetime


class CommentOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID | None
    body: str
    created_at: datetime


class PhotoOut(BaseModel):
    id: uuid.UUID
    album_id: uuid.UUID
    uploaded_by: uuid.UUID | None
    width: int
    height: int
    size_bytes: int
    caption: str | None
    taken_at: datetime | None
    created_at: datetime
    person_ids: list[uuid.UUID]
    favorite: bool
    comment_count: int
    can_edit: bool


class PhotoDetail(PhotoOut):
    comments: list[CommentOut]


class PhotoPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    caption: str | None = Field(default=None, max_length=500)
    person_ids: list[uuid.UUID] | None = Field(default=None, max_length=30)


class CommentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: str = Field(min_length=1, max_length=2000)


# ------------------------------------------------------------------ Sichtbarkeit


def visible_albums_query(current: CurrentUser) -> Select[tuple[Album]]:
    member = exists().where(AlbumMember.album_id == Album.id, AlbumMember.user_id == current.id)
    return select(Album).where(
        Album.family_id == current.user.family_id,
        or_(Album.visibility == "family", Album.created_by == current.id, member),
    )


def _album(db: Session, current: CurrentUser, album_id: uuid.UUID) -> Album:
    a = db.scalar(visible_albums_query(current).where(Album.id == album_id))
    if a is None:
        raise HTTPException(404, detail="Album nicht gefunden.")
    return a


def _photo(db: Session, current: CurrentUser, photo_id: uuid.UUID) -> tuple[Photo, Album]:
    p = db.get(Photo, photo_id)
    if p is None or p.family_id != current.user.family_id:
        raise HTTPException(404, detail="Foto nicht gefunden.")
    return p, _album(db, current, p.album_id)


def _can_edit_album(a: Album, current: CurrentUser) -> bool:
    return current.can("gallery", "manage") or (
        a.created_by == current.id and current.can("gallery", "update")
    )


def _can_edit_photo(p: Photo, current: CurrentUser) -> bool:
    return current.can("gallery", "manage") or (
        p.uploaded_by == current.id and current.can("gallery", "update")
    )


def _album_viewers(db: Session, a: Album) -> set[uuid.UUID]:
    readers = {u.id for u in family_users_with(db, a.family_id, "gallery")}
    if a.visibility == "family":
        return readers
    members = set(db.scalars(select(AlbumMember.user_id).where(AlbumMember.album_id == a.id)))
    return readers & (members | ({a.created_by} if a.created_by else set()))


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


def _album_out(db: Session, a: Album, current: CurrentUser) -> AlbumOut:
    count = db.scalar(select(func.count(Photo.id)).where(Photo.album_id == a.id)) or 0
    cover = a.cover_photo_id
    if cover is None or db.get(Photo, cover) is None:
        cover = db.scalar(
            select(Photo.id)
            .where(Photo.album_id == a.id)
            .order_by(Photo.created_at.desc())
            .limit(1)
        )
    return AlbumOut(
        id=a.id,
        title=a.title,
        description=a.description,
        visibility=a.visibility,
        member_ids=list(
            db.scalars(select(AlbumMember.user_id).where(AlbumMember.album_id == a.id))
        ),
        trip_id=a.trip_id,
        created_by=a.created_by,
        photo_count=count,
        cover_photo_id=cover,
        can_edit=_can_edit_album(a, current),
        created_at=a.created_at,
    )


def _photo_out(db: Session, p: Photo, current: CurrentUser) -> PhotoOut:
    return PhotoOut(
        id=p.id,
        album_id=p.album_id,
        uploaded_by=p.uploaded_by,
        width=p.width,
        height=p.height,
        size_bytes=p.size_bytes,
        caption=p.caption,
        taken_at=p.taken_at,
        created_at=p.created_at,
        person_ids=list(
            db.scalars(select(PhotoPerson.user_id).where(PhotoPerson.photo_id == p.id))
        ),
        favorite=db.get(PhotoFavorite, (p.id, current.id)) is not None,
        comment_count=db.scalar(
            select(func.count(PhotoComment.id)).where(PhotoComment.photo_id == p.id)
        )
        or 0,
        can_edit=_can_edit_photo(p, current),
    )


def _publish(a: Album, viewers: set[uuid.UUID]) -> None:
    hub.publish(a.family_id, {"type": "gallery", "album_id": str(a.id)}, user_ids=viewers)


# ------------------------------------------------------------------ Alben


@router.get("/albums", response_model=list[AlbumOut])
def list_albums(current: CurrentUser = Read, db: Session = Db) -> list[AlbumOut]:
    rows = db.scalars(visible_albums_query(current).order_by(Album.created_at.desc())).all()
    return [_album_out(db, a, current) for a in rows]


@router.post("/albums", response_model=AlbumOut, status_code=201)
def create_album(body: AlbumIn, current: CurrentUser = Create, db: Session = Db) -> AlbumOut:
    if not body.title.strip():
        raise HTTPException(422, detail="Bitte einen Titel eingeben.")
    members = _check_users(db, current, body.member_ids)
    _check_trip(db, current, body.trip_id)
    a = Album(
        family_id=current.user.family_id,
        title=body.title.strip(),
        description=(body.description or "").strip() or None,
        visibility=body.visibility,
        trip_id=body.trip_id,
        created_by=current.id,
    )
    db.add(a)
    db.flush()
    for u in members:
        db.add(AlbumMember(album_id=a.id, user_id=u))
    db.commit()
    _publish(a, _album_viewers(db, a))
    return _album_out(db, a, current)


@router.get("/albums/{album_id}", response_model=AlbumOut)
def get_album(album_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> AlbumOut:
    return _album_out(db, _album(db, current, album_id), current)


@router.patch("/albums/{album_id}", response_model=AlbumOut)
def update_album(
    album_id: uuid.UUID, body: AlbumPatch, current: CurrentUser = Read, db: Session = Db
) -> AlbumOut:
    a = _album(db, current, album_id)
    if not _can_edit_album(a, current):
        raise HTTPException(403, detail="Dieses Album darfst du nicht bearbeiten.")
    before = _album_viewers(db, a)
    data = body.model_dump(exclude_unset=True)
    if data.get("title") is not None:
        if not data["title"].strip():
            raise HTTPException(422, detail="Bitte einen Titel eingeben.")
        a.title = data["title"].strip()
    if "description" in data:
        a.description = (data["description"] or "").strip() or None
    if data.get("visibility"):
        a.visibility = data["visibility"]
    if "trip_id" in data:
        _check_trip(db, current, data["trip_id"])
        a.trip_id = data["trip_id"]
    if "cover_photo_id" in data:
        cid = data["cover_photo_id"]
        if cid is not None:
            p = db.get(Photo, cid)
            if p is None or p.album_id != a.id:
                raise HTTPException(422, detail="Das Titelbild muss aus diesem Album sein.")
        a.cover_photo_id = cid
    if data.get("member_ids") is not None:
        members = _check_users(db, current, data["member_ids"])
        db.execute(delete(AlbumMember).where(AlbumMember.album_id == a.id))
        for u in members:
            db.add(AlbumMember(album_id=a.id, user_id=u))
    db.commit()
    _publish(a, before | _album_viewers(db, a))
    return _album_out(db, a, current)


@router.delete("/albums/{album_id}", status_code=204)
def delete_album(album_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    a = _album(db, current, album_id)
    if not (_can_edit_album(a, current) and current.can("gallery", "delete")):
        raise HTTPException(403, detail="Dieses Album darfst du nicht löschen.")
    viewers = _album_viewers(db, a)
    paths = [
        path
        for row in db.execute(
            select(Photo.file_path, Photo.thumb_path).where(Photo.album_id == a.id)
        )
        for path in row
    ]
    db.delete(a)
    db.commit()
    for path in paths:
        files.delete(path)
    _publish(a, viewers)
    return Response(status_code=204)


# ------------------------------------------------------------------ Fotos


@router.get("/albums/{album_id}/photos", response_model=list[PhotoOut])
def list_photos(
    album_id: uuid.UUID,
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[PhotoOut]:
    a = _album(db, current, album_id)
    rows = db.scalars(
        select(Photo)
        .where(Photo.album_id == a.id)
        .order_by(func.coalesce(Photo.taken_at, Photo.created_at).desc(), Photo.id)
        .offset(offset)
        .limit(limit)
    ).all()
    return [_photo_out(db, p, current) for p in rows]


@router.post("/albums/{album_id}/photos", response_model=list[PhotoOut], status_code=201)
async def upload_photos(
    album_id: uuid.UUID,
    photos: Annotated[list[UploadFile], File()],
    caption: Annotated[str | None, Form(max_length=500)] = None,
    current: CurrentUser = Create,
    db: Session = Db,
) -> list[PhotoOut]:
    a = _album(db, current, album_id)
    if not photos:
        raise HTTPException(422, detail="Bitte mindestens ein Foto auswählen.")
    if len(photos) > MAX_FILES:
        raise HTTPException(422, detail=f"Höchstens {MAX_FILES} Fotos auf einmal.")
    stored: list[files.StoredImage] = []
    try:
        for up in photos:
            stored.append(files.store_image("gallery", await up.read()))
    except files.FileRejected as e:
        for s in stored:  # bereits gespeicherte wieder entfernen (alles oder nichts)
            files.delete(s.file.relative_path)
            files.delete(s.thumb_path)
        raise HTTPException(e.status_code, detail=e.message) from e
    created: list[Photo] = []
    for s in stored:
        p = Photo(
            family_id=a.family_id,
            album_id=a.id,
            uploaded_by=current.id,
            file_path=s.file.relative_path,
            thumb_path=s.thumb_path,
            width=s.file.width or 0,
            height=s.file.height or 0,
            size_bytes=s.file.size_bytes,
            caption=(caption or "").strip() or None,
            taken_at=s.taken_at,
        )
        db.add(p)
        created.append(p)
    db.flush()
    viewers = _album_viewers(db, a)
    n = len(created)
    notify(
        db,
        family_id=a.family_id,
        recipients=viewers,
        type="photos_added",
        title=f"{n} neue{'s' if n == 1 else ''} Foto{'' if n == 1 else 's'} in „{a.title}“",
        body=f"von {current.user.first_name}",
        data={"kind": "gallery", "album_id": str(a.id)},
        dedupe_key=f"photos:{a.id}:{created[0].id}",
        exclude=current.id,
    )
    db.commit()
    _publish(a, viewers)
    return [_photo_out(db, p, current) for p in created]


@router.get("/favorites", response_model=list[PhotoOut])
def my_favorites(current: CurrentUser = Read, db: Session = Db) -> list[PhotoOut]:
    visible = visible_albums_query(current).with_only_columns(Album.id).scalar_subquery()
    rows = db.scalars(
        select(Photo)
        .join(PhotoFavorite, PhotoFavorite.photo_id == Photo.id)
        .where(PhotoFavorite.user_id == current.id, Photo.album_id.in_(visible))
        .order_by(Photo.created_at.desc())
    ).all()
    return [_photo_out(db, p, current) for p in rows]


@router.get("/photos/{photo_id}", response_model=PhotoDetail)
def get_photo(photo_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> PhotoDetail:
    p, _ = _photo(db, current, photo_id)
    comments = db.scalars(
        select(PhotoComment).where(PhotoComment.photo_id == p.id).order_by(PhotoComment.created_at)
    ).all()
    return PhotoDetail(
        **_photo_out(db, p, current).model_dump(),
        comments=[
            CommentOut(id=c.id, user_id=c.user_id, body=c.body, created_at=c.created_at)
            for c in comments
        ],
    )


@router.patch("/photos/{photo_id}", response_model=PhotoOut)
def update_photo(
    photo_id: uuid.UUID, body: PhotoPatch, current: CurrentUser = Read, db: Session = Db
) -> PhotoOut:
    p, _ = _photo(db, current, photo_id)
    if not _can_edit_photo(p, current):
        raise HTTPException(403, detail="Dieses Foto darfst du nicht bearbeiten.")
    data = body.model_dump(exclude_unset=True)
    if "caption" in data:
        p.caption = (data["caption"] or "").strip() or None
    if data.get("person_ids") is not None:
        ids = _check_users(db, current, data["person_ids"])
        db.execute(delete(PhotoPerson).where(PhotoPerson.photo_id == p.id))
        for u in ids:
            db.add(PhotoPerson(photo_id=p.id, user_id=u))
    db.commit()
    return _photo_out(db, p, current)


@router.delete("/photos/{photo_id}", status_code=204)
def delete_photo(photo_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    p, a = _photo(db, current, photo_id)
    allowed = current.can("gallery", "manage") or (
        p.uploaded_by == current.id and current.can("gallery", "delete")
    )
    if not allowed:
        raise HTTPException(403, detail="Dieses Foto darfst du nicht löschen.")
    paths = (p.file_path, p.thumb_path)
    if a.cover_photo_id == p.id:
        a.cover_photo_id = None
    db.delete(p)
    db.commit()
    for path in paths:
        files.delete(path)
    _publish(a, _album_viewers(db, a))
    return Response(status_code=204)


@router.put("/photos/{photo_id}/favorite", response_model=PhotoOut)
def set_favorite(
    photo_id: uuid.UUID, favorite: bool = True, current: CurrentUser = Read, db: Session = Db
) -> PhotoOut:
    p, _ = _photo(db, current, photo_id)
    fav = db.get(PhotoFavorite, (p.id, current.id))
    if favorite and fav is None:
        db.add(PhotoFavorite(photo_id=p.id, user_id=current.id))
    elif not favorite and fav is not None:
        db.delete(fav)
    db.commit()
    return _photo_out(db, p, current)


@router.post("/photos/{photo_id}/comments", response_model=CommentOut, status_code=201)
def add_comment(
    photo_id: uuid.UUID, body: CommentIn, current: CurrentUser = Create, db: Session = Db
) -> CommentOut:
    p, a = _photo(db, current, photo_id)
    text = body.body.strip()
    if not text:
        raise HTTPException(422, detail="Bitte einen Kommentar eingeben.")
    c = PhotoComment(photo_id=p.id, user_id=current.id, body=text)
    db.add(c)
    db.flush()
    # Meldung an die Person, die das Foto hochgeladen hat (falls sie es noch sehen darf)
    if p.uploaded_by and p.uploaded_by != current.id and p.uploaded_by in _album_viewers(db, a):
        notify(
            db,
            family_id=a.family_id,
            recipients=[p.uploaded_by],
            type="photo_comment",
            title=f"{current.user.first_name} hat dein Foto kommentiert",
            body=text[:140],
            data={"kind": "gallery", "album_id": str(a.id), "photo_id": str(p.id)},
            dedupe_key=f"photo_comment:{c.id}",
        )
    db.commit()
    return CommentOut(id=c.id, user_id=c.user_id, body=c.body, created_at=c.created_at)


@router.delete("/comments/{comment_id}", status_code=204)
def delete_comment(
    comment_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> Response:
    c = db.get(PhotoComment, comment_id)
    if c is None:
        raise HTTPException(404, detail="Kommentar nicht gefunden.")
    _photo(db, current, c.photo_id)  # Sichtbarkeit prüfen
    if not (c.user_id == current.id or current.can("gallery", "manage")):
        raise HTTPException(403, detail="Diesen Kommentar darfst du nicht löschen.")
    db.delete(c)
    db.commit()
    return Response(status_code=204)


def _send(path: str, filename: str | None) -> FileResponse:
    try:
        full = files.resolve(path)
    except files.FileRejected as e:
        raise HTTPException(404, detail="Datei nicht gefunden.") from e
    if not full.exists():
        raise HTTPException(404, detail="Datei nicht gefunden.")
    return FileResponse(
        full,
        media_type="image/webp",
        filename=filename,
        content_disposition_type="attachment" if filename else "inline",
        headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/photos/{photo_id}/file")
def photo_file(
    photo_id: uuid.UUID, download: bool = False, current: CurrentUser = Read, db: Session = Db
) -> FileResponse:
    p, _ = _photo(db, current, photo_id)
    stamp = (p.taken_at or p.created_at).astimezone(UTC).strftime("%Y%m%d-%H%M%S")
    return _send(p.file_path, f"SaAnMi-{stamp}.webp" if download else None)


@router.get("/photos/{photo_id}/thumb")
def photo_thumb(photo_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> FileResponse:
    p, _ = _photo(db, current, photo_id)
    return _send(p.thumb_path, None)
