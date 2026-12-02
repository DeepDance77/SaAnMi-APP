"""Einkaufsmanager /api/v1/shopping.

Alle Familienmitglieder mit shopping:read sehen alle Listen (gemeinsames Einkaufen).
Jede Änderung wird per WebSocket an die anderen gemeldet (Echtzeit-Bearbeitung).
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.shopping.models import (
    DEFAULT_STORES,
    ShoppingItem,
    ShoppingList,
    Store,
    StoreFavorite,
)

router = APIRouter(prefix="/shopping", tags=["shopping"])
Db = Depends(get_db)
Read = Depends(require("shopping", "read"))
Create = Depends(require("shopping", "create"))
Update = Depends(require("shopping", "update"))
Delete = Depends(require("shopping", "delete"))


def _strip(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip()
    return v or None


def _name(v: str) -> str:
    if not v.strip():
        raise ValueError("Bitte einen Namen eingeben")
    return v.strip()


class StoreIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)

    _n = field_validator("name")(_name)


class StoreOrder(BaseModel):
    model_config = ConfigDict(extra="forbid")
    store_ids: list[uuid.UUID] = Field(max_length=100)


class StoreOut(BaseModel):
    id: uuid.UUID
    name: str
    sort_order: int
    favorite: bool


class ListIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)
    store_id: uuid.UUID | None = None

    _n = field_validator("name")(_name)


class ItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    quantity: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=300)
    category: str | None = Field(default=None, max_length=40)
    store_id: uuid.UUID | None = None

    _n = field_validator("name")(_name)
    _s = field_validator("quantity", "note", "category")(_strip)


class ItemPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=120)
    quantity: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=300)
    category: str | None = Field(default=None, max_length=40)
    store_id: uuid.UUID | None = None
    checked: bool | None = None


class ItemOut(BaseModel):
    id: uuid.UUID
    name: str
    quantity: str | None
    note: str | None
    category: str | None
    store_id: uuid.UUID | None
    checked: bool
    checked_at: datetime | None
    checked_by: uuid.UUID | None
    created_by: uuid.UUID | None


class ListSummary(BaseModel):
    id: uuid.UUID
    name: str
    store_id: uuid.UUID | None
    open_items: int
    checked_items: int
    updated_at: datetime


class ListOut(ListSummary):
    items: list[ItemOut]


# ------------------------------------------------------------------ Hilfen


def _ensure_stores(db: Session, family_id: uuid.UUID) -> None:
    if db.scalar(select(func.count()).select_from(Store).where(Store.family_id == family_id)):
        return
    for i, name in enumerate(DEFAULT_STORES):
        db.add(Store(family_id=family_id, name=name, sort_order=i))
    db.commit()


def _store(db: Session, current: CurrentUser, store_id: uuid.UUID | None) -> Store | None:
    if store_id is None:
        return None
    s = db.get(Store, store_id)
    if s is None or s.family_id != current.user.family_id:
        raise HTTPException(422, detail="Unbekanntes Geschäft.")
    return s


def _list(db: Session, current: CurrentUser, list_id: uuid.UUID) -> ShoppingList:
    sl = db.get(ShoppingList, list_id)
    if sl is None or sl.family_id != current.user.family_id:
        raise HTTPException(404, detail="Einkaufsliste nicht gefunden.")
    return sl


def _item(db: Session, current: CurrentUser, item_id: uuid.UUID) -> ShoppingItem:
    it = db.get(ShoppingItem, item_id)
    if it is None:
        raise HTTPException(404, detail="Artikel nicht gefunden.")
    _list(db, current, it.list_id)
    return it


def _item_out(i: ShoppingItem) -> ItemOut:
    return ItemOut(
        id=i.id,
        name=i.name,
        quantity=i.quantity,
        note=i.note,
        category=i.category,
        store_id=i.store_id,
        checked=i.checked,
        checked_at=i.checked_at,
        checked_by=i.checked_by,
        created_by=i.created_by,
    )


def _summary(sl: ShoppingList) -> ListSummary:
    return ListSummary(
        id=sl.id,
        name=sl.name,
        store_id=sl.store_id,
        open_items=sum(1 for i in sl.items if not i.checked),
        checked_items=sum(1 for i in sl.items if i.checked),
        updated_at=sl.updated_at,
    )


def _list_out(db: Session, sl: ShoppingList) -> ListOut:
    order = {
        s.id: s.sort_order for s in db.scalars(select(Store).where(Store.family_id == sl.family_id))
    }

    # Sortierung: nach Geschäft (Reihenfolge der Geschäfte), dann Kategorie, dann Eingabe
    def key(i: ShoppingItem):
        return (order.get(i.store_id, 10_000), (i.category or "~").lower(), i.position)

    items = sorted(sl.items, key=key)
    return ListOut(**_summary(sl).model_dump(), items=[_item_out(i) for i in items])


def _touch(db: Session, sl: ShoppingList, current: CurrentUser, action: str) -> None:
    sl.updated_at = datetime.now(UTC)
    db.commit()
    hub.publish(
        sl.family_id,
        {"type": "shopping", "list_id": str(sl.id), "action": action, "by": str(current.id)},
        area="shopping",
    )


# ------------------------------------------------------------------ Geschäfte


@router.get("/stores", response_model=list[StoreOut])
def list_stores(current: CurrentUser = Read, db: Session = Db) -> list[StoreOut]:
    _ensure_stores(db, current.user.family_id)
    favs = set(
        db.scalars(select(StoreFavorite.store_id).where(StoreFavorite.user_id == current.id))
    )
    stores = db.scalars(
        select(Store)
        .where(Store.family_id == current.user.family_id)
        .order_by(Store.sort_order, Store.name)
    )
    return [
        StoreOut(id=s.id, name=s.name, sort_order=s.sort_order, favorite=s.id in favs)
        for s in stores
    ]


@router.post("/stores", response_model=StoreOut, status_code=201)
def create_store(payload: StoreIn, current: CurrentUser = Create, db: Session = Db) -> StoreOut:
    _ensure_stores(db, current.user.family_id)
    exists = db.scalar(
        select(Store).where(
            Store.family_id == current.user.family_id,
            func.lower(Store.name) == payload.name.lower(),
        )
    )
    if exists:
        raise HTTPException(409, detail="Dieses Geschäft gibt es bereits.")
    max_order = (
        db.scalar(
            select(func.max(Store.sort_order)).where(Store.family_id == current.user.family_id)
        )
        or 0
    )
    s = Store(family_id=current.user.family_id, name=payload.name, sort_order=max_order + 1)
    db.add(s)
    db.commit()
    return StoreOut(id=s.id, name=s.name, sort_order=s.sort_order, favorite=False)


@router.patch("/stores/{store_id}", response_model=StoreOut)
def rename_store(
    store_id: uuid.UUID, payload: StoreIn, current: CurrentUser = Update, db: Session = Db
) -> StoreOut:
    s = _store(db, current, store_id)
    s.name = payload.name
    db.commit()
    fav = db.get(StoreFavorite, (current.id, s.id)) is not None
    return StoreOut(id=s.id, name=s.name, sort_order=s.sort_order, favorite=fav)


@router.put("/stores/order", response_model=list[StoreOut])
def reorder_stores(
    payload: StoreOrder, current: CurrentUser = Update, db: Session = Db
) -> list[StoreOut]:
    stores = {
        s.id: s for s in db.scalars(select(Store).where(Store.family_id == current.user.family_id))
    }
    if set(payload.store_ids) != set(stores):
        raise HTTPException(
            422, detail="Die Reihenfolge muss alle Geschäfte genau einmal enthalten."
        )
    for i, sid in enumerate(payload.store_ids):
        stores[sid].sort_order = i
    db.commit()
    return list_stores(current, db)


@router.delete("/stores/{store_id}", status_code=204)
def delete_store(store_id: uuid.UUID, current: CurrentUser = Delete, db: Session = Db) -> Response:
    s = _store(db, current, store_id)
    db.delete(s)  # Artikel/Listen behalten ihren Inhalt, nur ohne Geschäft
    db.commit()
    return Response(status_code=204)


@router.put("/stores/{store_id}/favorite", response_model=StoreOut)
def set_favorite(
    store_id: uuid.UUID, favorite: bool = True, current: CurrentUser = Read, db: Session = Db
) -> StoreOut:
    s = _store(db, current, store_id)
    fav = db.get(StoreFavorite, (current.id, s.id))
    if favorite and fav is None:
        db.add(StoreFavorite(user_id=current.id, store_id=s.id))
    elif not favorite and fav is not None:
        db.delete(fav)
    db.commit()
    return StoreOut(id=s.id, name=s.name, sort_order=s.sort_order, favorite=favorite)


# ------------------------------------------------------------------ Listen


@router.get("/lists", response_model=list[ListSummary])
def list_lists(current: CurrentUser = Read, db: Session = Db) -> list[ListSummary]:
    lists = db.scalars(
        select(ShoppingList)
        .where(ShoppingList.family_id == current.user.family_id)
        .order_by(ShoppingList.updated_at.desc())
    )
    return [_summary(sl) for sl in lists]


@router.post("/lists", response_model=ListOut, status_code=201)
def create_list(payload: ListIn, current: CurrentUser = Create, db: Session = Db) -> ListOut:
    _store(db, current, payload.store_id)
    sl = ShoppingList(
        family_id=current.user.family_id,
        name=payload.name,
        store_id=payload.store_id,
        created_by=current.id,
    )
    db.add(sl)
    db.flush()
    db.refresh(sl)
    _touch(db, sl, current, "list_created")
    return _list_out(db, sl)


@router.get("/lists/{list_id}", response_model=ListOut)
def get_list(list_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> ListOut:
    return _list_out(db, _list(db, current, list_id))


@router.patch("/lists/{list_id}", response_model=ListOut)
def update_list(
    list_id: uuid.UUID, payload: ListIn, current: CurrentUser = Update, db: Session = Db
) -> ListOut:
    sl = _list(db, current, list_id)
    _store(db, current, payload.store_id)
    sl.name = payload.name
    sl.store_id = payload.store_id
    _touch(db, sl, current, "list_updated")
    return _list_out(db, sl)


@router.delete("/lists/{list_id}", status_code=204)
def delete_list(list_id: uuid.UUID, current: CurrentUser = Delete, db: Session = Db) -> Response:
    sl = _list(db, current, list_id)
    family_id = sl.family_id
    db.delete(sl)
    db.commit()
    hub.publish(
        family_id,
        {"type": "shopping", "list_id": str(list_id), "action": "list_deleted"},
        area="shopping",
    )
    return Response(status_code=204)


@router.post("/lists/{list_id}/clear-checked", response_model=ListOut)
def clear_checked(list_id: uuid.UUID, current: CurrentUser = Delete, db: Session = Db) -> ListOut:
    """Erledigte Artikel endgültig entfernen."""
    sl = _list(db, current, list_id)
    for i in [i for i in sl.items if i.checked]:
        sl.items.remove(i)
    _touch(db, sl, current, "cleared")
    return _list_out(db, sl)


# ------------------------------------------------------------------ Artikel


@router.post("/lists/{list_id}/items", response_model=ItemOut, status_code=201)
def add_item(
    list_id: uuid.UUID, payload: ItemIn, current: CurrentUser = Create, db: Session = Db
) -> ItemOut:
    sl = _list(db, current, list_id)
    _store(db, current, payload.store_id)
    pos = max((i.position for i in sl.items), default=0) + 1
    it = ShoppingItem(list_id=sl.id, created_by=current.id, position=pos, **payload.model_dump())
    if it.store_id is None:
        it.store_id = sl.store_id  # Liste für ein Geschäft: Artikel erben das Geschäft
    sl.items.append(it)
    db.flush()
    _touch(db, sl, current, "item_added")
    return _item_out(it)


@router.patch("/items/{item_id}", response_model=ItemOut)
def update_item(
    item_id: uuid.UUID, payload: ItemPatch, current: CurrentUser = Update, db: Session = Db
) -> ItemOut:
    it = _item(db, current, item_id)
    changes = payload.model_dump(exclude_unset=True)
    if "store_id" in changes:
        _store(db, current, changes["store_id"])
    if "name" in changes and (changes["name"] is None or not changes["name"].strip()):
        raise HTTPException(422, detail="Bitte einen Namen eingeben.")
    for k in ("quantity", "note", "category"):
        if k in changes:
            changes[k] = _strip(changes[k])
    if "checked" in changes:
        checked = bool(changes.pop("checked"))
        if checked != it.checked:
            it.checked = checked
            it.checked_at = datetime.now(UTC) if checked else None
            it.checked_by = current.id if checked else None
    for k, v in changes.items():
        setattr(it, k, v.strip() if k == "name" else v)
    sl = db.get(ShoppingList, it.list_id)
    _touch(db, sl, current, "item_updated")
    return _item_out(it)


@router.delete("/items/{item_id}", status_code=204)
def delete_item(item_id: uuid.UUID, current: CurrentUser = Delete, db: Session = Db) -> Response:
    it = _item(db, current, item_id)
    sl = db.get(ShoppingList, it.list_id)
    sl.items.remove(it)
    _touch(db, sl, current, "item_deleted")
    return Response(status_code=204)
