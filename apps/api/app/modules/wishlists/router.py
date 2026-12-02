"""Wunschlisten /api/v1/wishlists.

Sichtbarkeit: Eigentümer immer; 'family' alle mit Leserecht; 'selected' nur Freigegebene;
'private' nur der Eigentümer. Persönliche Listen pflegt nur der Eigentümer, gemeinsame alle,
die sie sehen und Bearbeitungsrecht haben.

Überraschungsschutz: Wer bei einer persönlichen Liste etwas reserviert („wird verschenkt“),
bleibt für den Eigentümer unsichtbar – auch, OB etwas reserviert ist.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import Select, delete, exists, func, or_, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core import files
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.users.access import family_users_with
from app.modules.users.models import User
from app.modules.wishlists.models import WishItem, Wishlist, WishlistShare

router = APIRouter(prefix="/wishlists", tags=["wishlists"])
Db = Depends(get_db)
Read = Depends(require("wishlists", "read"))
Create = Depends(require("wishlists", "create"))


def _url(v: str | None) -> str | None:
    if v is None or not v.strip():
        return None
    v = v.strip()
    if not (v.startswith("https://") or v.startswith("http://")) or any(c.isspace() for c in v):
        raise ValueError("Bitte einen Link mit http:// oder https:// eingeben")
    return v


class ListIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    kind: Literal["personal", "shared"] = "personal"
    visibility: Literal["family", "selected", "private"] = "family"
    share_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)


class ListPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    visibility: Literal["family", "selected", "private"] | None = None
    share_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)


class ItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    url: str | None = Field(default=None, max_length=1000)
    price_cents: int | None = Field(default=None, ge=0, le=100_000_000)
    priority: int = Field(default=2, ge=1, le=3)

    @field_validator("url")
    @classmethod
    def _check_url(cls, v: str | None) -> str | None:
        return _url(v)


class ItemPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    url: str | None = Field(default=None, max_length=1000)
    price_cents: int | None = Field(default=None, ge=0, le=100_000_000)
    priority: int | None = Field(default=None, ge=1, le=3)
    status: Literal["open", "done"] | None = None

    @field_validator("url")
    @classmethod
    def _check_url(cls, v: str | None) -> str | None:
        return _url(v)


class ItemOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None
    url: str | None
    price_cents: int | None
    priority: int
    status: str
    has_image: bool
    # None, wenn der Betrachter es nicht wissen darf (beschenkte Person)
    reserved: bool | None
    reserved_by: uuid.UUID | None
    reserved_by_me: bool
    created_by: uuid.UUID | None
    can_edit: bool


class ListOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None
    kind: str
    visibility: str
    owner_id: uuid.UUID
    share_ids: list[uuid.UUID]  # nur für den Eigentümer
    item_count: int
    open_count: int
    can_edit: bool
    can_add: bool
    created_at: datetime


class ListDetail(ListOut):
    items: list[ItemOut]


# ------------------------------------------------------------------ Sichtbarkeit


def visible_lists_query(current: CurrentUser) -> Select[tuple[Wishlist]]:
    shared = exists().where(
        WishlistShare.wishlist_id == Wishlist.id, WishlistShare.user_id == current.id
    )
    return select(Wishlist).where(
        Wishlist.family_id == current.user.family_id,
        or_(
            Wishlist.owner_id == current.id,
            Wishlist.visibility == "family",
            (Wishlist.visibility == "selected") & shared,
        ),
    )


def _get_list(db: Session, current: CurrentUser, list_id: uuid.UUID) -> Wishlist:
    w = db.scalar(visible_lists_query(current).where(Wishlist.id == list_id))
    if w is None:
        raise HTTPException(404, detail="Wunschliste nicht gefunden.")
    return w


def _can_edit_list(w: Wishlist, current: CurrentUser) -> bool:
    return w.owner_id == current.id or current.can("wishlists", "manage")


def _can_add(w: Wishlist, current: CurrentUser) -> bool:
    if w.kind == "personal":
        return w.owner_id == current.id
    return current.can("wishlists", "create")


def _can_edit_item(w: Wishlist, current: CurrentUser) -> bool:
    if w.kind == "personal":
        return w.owner_id == current.id
    return current.can("wishlists", "update")


def _hide_reservation(w: Wishlist, current: CurrentUser) -> bool:
    return w.kind == "personal" and w.owner_id == current.id


def _item_out(w: Wishlist, i: WishItem, current: CurrentUser) -> ItemOut:
    hide = _hide_reservation(w, current)
    return ItemOut(
        id=i.id,
        title=i.title,
        description=i.description,
        url=i.url,
        price_cents=i.price_cents,
        priority=i.priority,
        status=i.status,
        has_image=i.image_path is not None,
        reserved=None if hide else i.reserved_by is not None,
        reserved_by=None if hide else i.reserved_by,
        reserved_by_me=(not hide) and i.reserved_by == current.id,
        created_by=i.created_by,
        can_edit=_can_edit_item(w, current),
    )


def _list_out(db: Session, w: Wishlist, current: CurrentUser) -> ListOut:
    total, open_ = db.execute(
        select(
            func.count(WishItem.id), func.count(WishItem.id).filter(WishItem.status == "open")
        ).where(WishItem.wishlist_id == w.id)
    ).one()
    return ListOut(
        id=w.id,
        title=w.title,
        description=w.description,
        kind=w.kind,
        visibility=w.visibility,
        owner_id=w.owner_id,
        share_ids=list(
            db.scalars(select(WishlistShare.user_id).where(WishlistShare.wishlist_id == w.id))
        )
        if w.owner_id == current.id
        else [],
        item_count=total,
        open_count=open_,
        can_edit=_can_edit_list(w, current),
        can_add=_can_add(w, current),
        created_at=w.created_at,
    )


def _detail(db: Session, w: Wishlist, current: CurrentUser) -> ListDetail:
    items = db.scalars(
        select(WishItem)
        .where(WishItem.wishlist_id == w.id)
        .order_by(WishItem.status, WishItem.priority, WishItem.position, WishItem.created_at)
    ).all()
    return ListDetail(
        **_list_out(db, w, current).model_dump(), items=[_item_out(w, i, current) for i in items]
    )


def _viewers(db: Session, w: Wishlist) -> set[uuid.UUID]:
    readers = {u.id for u in family_users_with(db, w.family_id, "wishlists")}
    if w.visibility == "family":
        return readers | {w.owner_id}
    if w.visibility == "private":
        return {w.owner_id}
    shares = set(db.scalars(select(WishlistShare.user_id).where(WishlistShare.wishlist_id == w.id)))
    return (readers & shares) | {w.owner_id}


def _publish(db: Session, w: Wishlist, extra: set[uuid.UUID] | None = None) -> None:
    hub.publish(
        w.family_id,
        {"type": "wishlist", "wishlist_id": str(w.id)},
        user_ids=_viewers(db, w) | (extra or set()),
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


def _item(db: Session, current: CurrentUser, item_id: uuid.UUID) -> tuple[WishItem, Wishlist]:
    i = db.get(WishItem, item_id)
    if i is None:
        raise HTTPException(404, detail="Wunsch nicht gefunden.")
    return i, _get_list(db, current, i.wishlist_id)


# ------------------------------------------------------------------ Listen


@router.get("", response_model=list[ListOut])
def list_wishlists(current: CurrentUser = Read, db: Session = Db) -> list[ListOut]:
    rows = db.scalars(visible_lists_query(current).order_by(Wishlist.created_at.desc())).all()
    # eigene zuerst
    rows = sorted(rows, key=lambda w: w.owner_id != current.id)
    return [_list_out(db, w, current) for w in rows]


@router.post("", response_model=ListDetail, status_code=201)
def create_wishlist(body: ListIn, current: CurrentUser = Create, db: Session = Db) -> ListDetail:
    if not body.title.strip():
        raise HTTPException(422, detail="Bitte einen Titel eingeben.")
    shares = _check_users(db, current, body.share_ids)
    w = Wishlist(
        family_id=current.user.family_id,
        owner_id=current.id,
        title=body.title.strip(),
        description=(body.description or "").strip() or None,
        kind=body.kind,
        visibility=body.visibility,
    )
    db.add(w)
    db.flush()
    for u in shares:
        if u != current.id:
            db.add(WishlistShare(wishlist_id=w.id, user_id=u))
    db.commit()
    _publish(db, w)
    return _detail(db, w, current)


@router.get("/{list_id}", response_model=ListDetail)
def get_wishlist(list_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> ListDetail:
    return _detail(db, _get_list(db, current, list_id), current)


@router.patch("/{list_id}", response_model=ListDetail)
def update_wishlist(
    list_id: uuid.UUID, body: ListPatch, current: CurrentUser = Read, db: Session = Db
) -> ListDetail:
    w = _get_list(db, current, list_id)
    if not _can_edit_list(w, current):
        raise HTTPException(403, detail="Diese Wunschliste darfst du nicht bearbeiten.")
    data = body.model_dump(exclude_unset=True)
    if ("visibility" in data or "share_ids" in data) and w.owner_id != current.id:
        raise HTTPException(403, detail="Freigaben ändert nur der Eigentümer.")
    before = _viewers(db, w)
    if data.get("title") is not None:
        if not data["title"].strip():
            raise HTTPException(422, detail="Bitte einen Titel eingeben.")
        w.title = data["title"].strip()
    if "description" in data:
        w.description = (data["description"] or "").strip() or None
    if data.get("visibility"):
        w.visibility = data["visibility"]
    if data.get("share_ids") is not None:
        ids = _check_users(db, current, data["share_ids"])
        db.execute(delete(WishlistShare).where(WishlistShare.wishlist_id == w.id))
        for u in ids:
            if u != w.owner_id:
                db.add(WishlistShare(wishlist_id=w.id, user_id=u))
    db.commit()
    _publish(db, w, before)
    return _detail(db, w, current)


@router.delete("/{list_id}", status_code=204)
def delete_wishlist(list_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    w = _get_list(db, current, list_id)
    if not (_can_edit_list(w, current) and current.can("wishlists", "delete")):
        raise HTTPException(403, detail="Diese Wunschliste darfst du nicht löschen.")
    viewers = _viewers(db, w)
    paths = [
        p
        for row in db.execute(
            select(WishItem.image_path, WishItem.thumb_path).where(WishItem.wishlist_id == w.id)
        )
        for p in row
        if p
    ]
    db.delete(w)
    db.commit()
    for p in paths:
        files.delete(p)
    hub.publish(w.family_id, {"type": "wishlist", "wishlist_id": str(w.id)}, user_ids=viewers)
    return Response(status_code=204)


# ------------------------------------------------------------------ Wünsche


@router.post("/{list_id}/items", response_model=ItemOut, status_code=201)
def add_item(
    list_id: uuid.UUID, body: ItemIn, current: CurrentUser = Read, db: Session = Db
) -> ItemOut:
    w = _get_list(db, current, list_id)
    if not _can_add(w, current):
        raise HTTPException(
            403, detail="Wünsche trägt bei persönlichen Listen nur die Person selbst ein."
        )
    if not body.title.strip():
        raise HTTPException(422, detail="Bitte einen Titel eingeben.")
    pos = db.scalar(
        select(func.coalesce(func.max(WishItem.position), 0)).where(WishItem.wishlist_id == w.id)
    )
    i = WishItem(
        wishlist_id=w.id,
        title=body.title.strip(),
        description=(body.description or "").strip() or None,
        url=body.url,
        price_cents=body.price_cents,
        priority=body.priority,
        position=(pos or 0) + 1,
        created_by=current.id,
    )
    db.add(i)
    db.commit()
    _publish(db, w)
    return _item_out(w, i, current)


@router.patch("/items/{item_id}", response_model=ItemOut)
def update_item(
    item_id: uuid.UUID, body: ItemPatch, current: CurrentUser = Read, db: Session = Db
) -> ItemOut:
    i, w = _item(db, current, item_id)
    if not _can_edit_item(w, current):
        raise HTTPException(403, detail="Diesen Wunsch darfst du nicht bearbeiten.")
    data = body.model_dump(exclude_unset=True)
    if data.get("title") is not None:
        if not data["title"].strip():
            raise HTTPException(422, detail="Bitte einen Titel eingeben.")
        i.title = data["title"].strip()
    if "description" in data:
        i.description = (data["description"] or "").strip() or None
    if "url" in data:
        i.url = data["url"]
    if "price_cents" in data:
        i.price_cents = data["price_cents"]
    if data.get("priority") is not None:
        i.priority = data["priority"]
    if data.get("status"):
        i.status = data["status"]
        i.done_at = datetime.now(UTC) if data["status"] == "done" else None
    db.commit()
    _publish(db, w)
    return _item_out(w, i, current)


@router.delete("/items/{item_id}", status_code=204)
def delete_item(item_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> Response:
    i, w = _item(db, current, item_id)
    if not (_can_edit_item(w, current) and current.can("wishlists", "delete")):
        raise HTTPException(403, detail="Diesen Wunsch darfst du nicht löschen.")
    paths = (i.image_path, i.thumb_path)
    db.delete(i)
    db.commit()
    for p in paths:
        if p:
            files.delete(p)
    _publish(db, w)
    return Response(status_code=204)


@router.put("/items/{item_id}/reservation", response_model=ItemOut)
def reserve(item_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> ItemOut:
    """„Wird verschenkt“ bzw. „ich kümmere mich“. Nicht für eigene persönliche Wünsche."""
    i, w = _item(db, current, item_id)
    if _hide_reservation(w, current):
        raise HTTPException(409, detail="Eigene Wünsche kannst du nicht reservieren.")
    if i.reserved_by is not None and i.reserved_by != current.id:
        raise HTTPException(409, detail="Das hat schon jemand anderes reserviert.")
    i.reserved_by, i.reserved_at = current.id, datetime.now(UTC)
    db.commit()
    _publish(db, w)
    return _item_out(w, i, current)


@router.delete("/items/{item_id}/reservation", response_model=ItemOut)
def unreserve(item_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> ItemOut:
    i, w = _item(db, current, item_id)
    if i.reserved_by != current.id and not (
        current.can("wishlists", "manage") and not _hide_reservation(w, current)
    ):
        raise HTTPException(403, detail="Nur wer reserviert hat, kann die Reservierung aufheben.")
    i.reserved_by, i.reserved_at = None, None
    db.commit()
    _publish(db, w)
    return _item_out(w, i, current)


@router.put("/items/{item_id}/image", response_model=ItemOut)
async def upload_image(
    item_id: uuid.UUID,
    image: Annotated[UploadFile, File()],
    current: CurrentUser = Read,
    db: Session = Db,
) -> ItemOut:
    i, w = _item(db, current, item_id)
    if not _can_edit_item(w, current):
        raise HTTPException(403, detail="Diesen Wunsch darfst du nicht bearbeiten.")
    try:
        img = files.store_image("wishlists", await image.read(), max_side=1600, thumb_side=320)
    except files.FileRejected as e:
        raise HTTPException(e.status_code, detail=e.message) from e
    old = (i.image_path, i.thumb_path)
    i.image_path, i.thumb_path = img.file.relative_path, img.thumb_path
    db.commit()
    for p in old:
        if p:
            files.delete(p)
    _publish(db, w)
    return _item_out(w, i, current)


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


@router.get("/items/{item_id}/image")
def item_image(item_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> FileResponse:
    i, _ = _item(db, current, item_id)
    return _send(i.image_path)


@router.get("/items/{item_id}/thumb")
def item_thumb(item_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> FileResponse:
    i, _ = _item(db, current, item_id)
    return _send(i.thumb_path)
