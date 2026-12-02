"""Familien-Pinnwand /api/v1/board.

Lesen: „board:read“. Beiträge und Kommentare schreiben: „board:create“ (auch Kinder).
Eigene Beiträge ändern/löschen: „update“/„delete“; Anheften und fremde Beiträge: „manage“.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core import files
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.board.models import BoardComment, BoardPost
from app.modules.notifications.service import notify
from app.modules.users.access import family_users_with

router = APIRouter(prefix="/board", tags=["board"])
Db = Depends(get_db)
Read = Depends(require("board", "read"))
Create = Depends(require("board", "create"))

Kind = Literal["info", "important", "announcement"]
KIND_PREFIX = {"info": "", "important": "Wichtig: ", "announcement": "Ankündigung: "}


class PostPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Kind | None = None
    title: str | None = Field(default=None, max_length=150)
    body: str | None = Field(default=None, min_length=1, max_length=10000)
    pinned: bool | None = None
    expires_at: AwareDatetime | None = None


class CommentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: str = Field(min_length=1, max_length=2000)


class CommentOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID | None
    body: str
    created_at: datetime
    can_delete: bool


class PostOut(BaseModel):
    id: uuid.UUID
    author_id: uuid.UUID | None
    kind: str
    title: str | None
    body: str
    pinned: bool
    expires_at: datetime | None
    expired: bool
    has_image: bool
    comment_count: int
    created_at: datetime
    updated_at: datetime | None
    can_edit: bool
    can_pin: bool


class PostDetail(PostOut):
    comments: list[CommentOut]


def _get(db: Session, current: CurrentUser, post_id: uuid.UUID) -> BoardPost:
    p = db.get(BoardPost, post_id)
    if p is None or p.family_id != current.user.family_id:
        raise HTTPException(404, detail="Beitrag nicht gefunden.")
    return p


def _can_edit(p: BoardPost, current: CurrentUser) -> bool:
    return current.can("board", "manage") or (
        p.author_id == current.id and current.can("board", "update")
    )


def _out(db: Session, p: BoardPost, current: CurrentUser, now: datetime) -> PostOut:
    return PostOut(
        id=p.id,
        author_id=p.author_id,
        kind=p.kind,
        title=p.title,
        body=p.body,
        pinned=p.pinned,
        expires_at=p.expires_at,
        expired=p.expires_at is not None and p.expires_at <= now,
        has_image=p.image_path is not None,
        comment_count=db.scalar(
            select(func.count(BoardComment.id)).where(BoardComment.post_id == p.id)
        )
        or 0,
        created_at=p.created_at,
        updated_at=p.updated_at,
        can_edit=_can_edit(p, current),
        can_pin=current.can("board", "manage"),
    )


def _publish(p: BoardPost) -> None:
    hub.publish(p.family_id, {"type": "board", "post_id": str(p.id)}, area="board")


@router.get("", response_model=list[PostOut])
def list_posts(
    include_expired: bool = False,
    limit: int = Query(default=100, ge=1, le=500),
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[PostOut]:
    now = datetime.now(UTC)
    q = select(BoardPost).where(BoardPost.family_id == current.user.family_id)
    if not include_expired:
        q = q.where(or_(BoardPost.expires_at.is_(None), BoardPost.expires_at > now))
    # Angeheftete zuerst, dann neueste
    rows = db.scalars(
        q.order_by(BoardPost.pinned.desc(), BoardPost.created_at.desc()).limit(limit)
    ).all()
    return [_out(db, p, current, now) for p in rows]


@router.post("", response_model=PostOut, status_code=201)
async def create_post(
    body: Annotated[str, Form(min_length=1, max_length=10000)],
    kind: Annotated[Kind, Form()] = "info",
    title: Annotated[str | None, Form(max_length=150)] = None,
    pinned: Annotated[bool, Form()] = False,
    expires_at: Annotated[datetime | None, Form()] = None,
    image: Annotated[UploadFile | None, File()] = None,
    current: CurrentUser = Create,
    db: Session = Db,
) -> PostOut:
    """Multipart, damit ein Bild direkt mitgeschickt werden kann."""
    if not body.strip():
        raise HTTPException(422, detail="Bitte einen Text eingeben.")
    if pinned and not current.can("board", "manage"):
        raise HTTPException(403, detail="Anheften darf nur die Verwaltung.")
    if expires_at is not None and expires_at.tzinfo is None:
        raise HTTPException(422, detail="Ablaufzeit braucht eine Zeitzone.")
    stored = None
    if image is not None and image.filename:
        try:
            stored = files.store_image("board", await image.read(), max_side=2048, thumb_side=480)
        except files.FileRejected as e:
            raise HTTPException(e.status_code, detail=e.message) from e
    p = BoardPost(
        family_id=current.user.family_id,
        author_id=current.id,
        kind=kind,
        title=(title or "").strip() or None,
        body=body.strip(),
        pinned=pinned,
        expires_at=expires_at,
        image_path=stored.file.relative_path if stored else None,
        thumb_path=stored.thumb_path if stored else None,
    )
    db.add(p)
    db.flush()
    readers = {u.id for u in family_users_with(db, p.family_id, "board")}
    headline = p.title or (p.body[:60] + ("…" if len(p.body) > 60 else ""))
    notify(
        db,
        family_id=p.family_id,
        recipients=readers,
        type="board_post",
        title=f"{KIND_PREFIX[kind]}{headline}",
        body=f"Pinnwand · von {current.user.first_name}",
        data={"kind": "board", "post_id": str(p.id)},
        dedupe_key=f"board:{p.id}",
        exclude=current.id,
    )
    db.commit()
    _publish(p)
    return _out(db, p, current, datetime.now(UTC))


@router.get("/{post_id}", response_model=PostDetail)
def get_post(post_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> PostDetail:
    p = _get(db, current, post_id)
    comments = db.scalars(
        select(BoardComment).where(BoardComment.post_id == p.id).order_by(BoardComment.created_at)
    ).all()
    return PostDetail(
        **_out(db, p, current, datetime.now(UTC)).model_dump(),
        comments=[
            CommentOut(
                id=c.id,
                user_id=c.user_id,
                body=c.body,
                created_at=c.created_at,
                can_delete=c.user_id == current.id or current.can("board", "manage"),
            )
            for c in comments
        ],
    )


@router.patch("/{post_id}", response_model=PostOut)
def update_post(
    post_id: uuid.UUID, body: PostPatch, current: CurrentUser = Read, db: Session = Db
) -> PostOut:
    p = _get(db, current, post_id)
    data = body.model_dump(exclude_unset=True)
    if "pinned" in data:
        if not current.can("board", "manage"):
            raise HTTPException(403, detail="Anheften darf nur die Verwaltung.")
        p.pinned = bool(data.pop("pinned"))
    if data and not _can_edit(p, current):
        raise HTTPException(403, detail="Diesen Beitrag darfst du nicht bearbeiten.")
    if data.get("kind"):
        p.kind = data["kind"]
    if "title" in data:
        p.title = (data["title"] or "").strip() or None
    if data.get("body") is not None:
        if not data["body"].strip():
            raise HTTPException(422, detail="Bitte einen Text eingeben.")
        p.body = data["body"].strip()
    if "expires_at" in data:
        p.expires_at = data["expires_at"]
    db.commit()
    _publish(p)
    return _out(db, p, current, datetime.now(UTC))


@router.delete("/{post_id}", status_code=204)
def delete_post(post_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    p = _get(db, current, post_id)
    allowed = current.can("board", "manage") or (
        p.author_id == current.id and current.can("board", "delete")
    )
    if not allowed:
        raise HTTPException(403, detail="Diesen Beitrag darfst du nicht löschen.")
    paths = (p.image_path, p.thumb_path)
    db.delete(p)
    db.commit()
    for path in paths:
        if path:
            files.delete(path)
    _publish(p)
    return Response(status_code=204)


@router.post("/{post_id}/comments", response_model=CommentOut, status_code=201)
def add_comment(
    post_id: uuid.UUID, body: CommentIn, current: CurrentUser = Create, db: Session = Db
) -> CommentOut:
    p = _get(db, current, post_id)
    text = body.body.strip()
    if not text:
        raise HTTPException(422, detail="Bitte einen Kommentar eingeben.")
    c = BoardComment(post_id=p.id, user_id=current.id, body=text)
    db.add(c)
    db.flush()
    if p.author_id and p.author_id != current.id:
        notify(
            db,
            family_id=p.family_id,
            recipients=[p.author_id],
            type="board_comment",
            title=f"{current.user.first_name} hat deinen Beitrag kommentiert",
            body=text[:140],
            data={"kind": "board", "post_id": str(p.id)},
            dedupe_key=f"board_comment:{c.id}",
        )
    db.commit()
    _publish(p)
    return CommentOut(
        id=c.id, user_id=c.user_id, body=c.body, created_at=c.created_at, can_delete=True
    )


@router.delete("/comments/{comment_id}", status_code=204)
def delete_comment(
    comment_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> Response:
    c = db.get(BoardComment, comment_id)
    if c is None:
        raise HTTPException(404, detail="Kommentar nicht gefunden.")
    p = _get(db, current, c.post_id)
    if not (c.user_id == current.id or current.can("board", "manage")):
        raise HTTPException(403, detail="Diesen Kommentar darfst du nicht löschen.")
    db.delete(c)
    db.commit()
    _publish(p)
    return Response(status_code=204)


def _send(path: str | None) -> FileResponse:
    if not path:
        raise HTTPException(404, detail="Kein Bild vorhanden.")
    try:
        full = files.resolve(path)
    except files.FileRejected as e:
        raise HTTPException(404, detail="Kein Bild vorhanden.") from e
    if not full.exists():
        raise HTTPException(404, detail="Kein Bild vorhanden.")
    return FileResponse(
        full,
        media_type="image/webp",
        headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/{post_id}/image")
def post_image(post_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> FileResponse:
    return _send(_get(db, current, post_id).image_path)


@router.get("/{post_id}/thumb")
def post_thumb(post_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> FileResponse:
    return _send(_get(db, current, post_id).thumb_path)
