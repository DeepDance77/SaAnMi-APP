"""Rezepte und Essensplan /api/v1/meals.

Lesen: Recht „meals:read“ (Kinder: nur lesen). Rezepte und Plan ändern: create/update/delete.
Zutaten auf die Einkaufsliste: zusätzlich „shopping:create“.
"""

import uuid
from collections import OrderedDict
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core import files
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.meals.models import MealPlanEntry, Recipe, RecipeFavorite, RecipeIngredient
from app.modules.shopping.models import ShoppingItem, ShoppingList

router = APIRouter(prefix="/meals", tags=["meals"])
Db = Depends(get_db)
Read = Depends(require("meals", "read"))
Create = Depends(require("meals", "create"))
Update = Depends(require("meals", "update"))
Delete = Depends(require("meals", "delete"))

Slot = Literal["breakfast", "lunch", "dinner", "snack"]
SLOT_ORDER = {"breakfast": 0, "lunch": 1, "dinner": 2, "snack": 3}


class IngredientIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    amount: float | None = Field(default=None, gt=0, le=100_000)
    unit: str | None = Field(default=None, max_length=20)
    note: str | None = Field(default=None, max_length=200)


class RecipeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=150)
    description: str | None = Field(default=None, max_length=1000)
    instructions: str | None = Field(default=None, max_length=20000)
    servings: int = Field(default=4, ge=1, le=100)
    prep_minutes: int | None = Field(default=None, ge=0, le=10000)
    source_url: str | None = Field(default=None, max_length=1000)
    ingredients: list[IngredientIn] = Field(default_factory=list, max_length=100)

    @field_validator("source_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        v = v.strip()
        if not v.startswith(("https://", "http://")) or any(c.isspace() for c in v):
            raise ValueError("Bitte einen Link mit http:// oder https:// eingeben")
        return v


class IngredientOut(BaseModel):
    id: uuid.UUID
    name: str
    amount: float | None
    unit: str | None
    note: str | None


class RecipeOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None
    servings: int
    prep_minutes: int | None
    has_image: bool
    favorite: bool
    ingredient_count: int
    created_by: uuid.UUID | None


class RecipeDetail(RecipeOut):
    instructions: str | None
    source_url: str | None
    ingredients: list[IngredientOut]


class PlanIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    day: date
    slot: Slot
    recipe_id: uuid.UUID | None = None
    title: str | None = Field(default=None, max_length=150)
    servings: int = Field(default=4, ge=1, le=100)
    note: str | None = Field(default=None, max_length=300)

    @model_validator(mode="after")
    def _what(self) -> "PlanIn":
        if self.recipe_id is None and not (self.title or "").strip():
            raise ValueError("Bitte ein Rezept wählen oder ein Gericht eintragen")
        return self


class PlanPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    day: date | None = None
    slot: Slot | None = None
    servings: int | None = Field(default=None, ge=1, le=100)
    note: str | None = Field(default=None, max_length=300)


class PlanOut(BaseModel):
    id: uuid.UUID
    day: date
    slot: str
    recipe_id: uuid.UUID | None
    title: str  # Rezepttitel oder freier Text
    servings: int
    note: str | None


class ToShoppingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    list_id: uuid.UUID
    # entweder ein Rezept (mit Portionen) …
    recipe_id: uuid.UUID | None = None
    servings: int | None = Field(default=None, ge=1, le=100)
    # … oder alle Rezepte im Essensplan eines Zeitraums
    start: date | None = None
    end: date | None = None

    @model_validator(mode="after")
    def _what(self) -> "ToShoppingIn":
        if (self.recipe_id is None) == (self.start is None or self.end is None):
            raise ValueError("Entweder ein Rezept oder einen Zeitraum (start, end) angeben")
        if self.start and self.end and (self.end < self.start or (self.end - self.start).days > 31):
            raise ValueError("Zeitraum: Ende nach Beginn, höchstens 31 Tage")
        return self


class ToShoppingOut(BaseModel):
    added: int
    items: list[str]


# ------------------------------------------------------------------ Hilfen


def format_amount(x: float) -> str:
    """Deutsche Schreibweise: 1,5 · 250 · 0,33"""
    r = round(x, 2)
    s = f"{r:.2f}".rstrip("0").rstrip(".")
    return s.replace(".", ",")


def scaled_ingredients(
    entries: list[tuple[Recipe, int]],
) -> list[tuple[str, str | None, str]]:
    """Zutaten mehrerer Rezepte (mit Ziel-Portionen) zusammenfassen.
    Gleiche Zutat (Groß-/Kleinschreibung egal) und gleiche Einheit werden addiert.
    Liefert (Name, Menge als Text oder None, Herkunft)."""
    agg: OrderedDict[tuple[str, str], dict] = OrderedDict()
    for recipe, servings in entries:
        factor = servings / max(recipe.servings, 1)
        for ing in recipe.ingredients:
            key = (ing.name.strip().lower(), (ing.unit or "").strip().lower())
            slot = agg.setdefault(
                key,
                {
                    "name": ing.name.strip(),
                    "unit": (ing.unit or "").strip(),
                    "amount": None,
                    "from": [],
                },
            )
            if ing.amount is not None:
                slot["amount"] = (slot["amount"] or 0) + ing.amount * factor
            if recipe.title not in slot["from"]:
                slot["from"].append(recipe.title)
    out = []
    for v in agg.values():
        qty = None
        if v["amount"] is not None:
            qty = f"{format_amount(v['amount'])} {v['unit']}".strip()
        out.append((v["name"], qty, ", ".join(v["from"])))
    return out


def _recipe(db: Session, current: CurrentUser, recipe_id: uuid.UUID) -> Recipe:
    r = db.get(Recipe, recipe_id)
    if r is None or r.family_id != current.user.family_id:
        raise HTTPException(404, detail="Rezept nicht gefunden.")
    return r


def _recipe_out(db: Session, r: Recipe, current: CurrentUser) -> RecipeOut:
    return RecipeOut(
        id=r.id,
        title=r.title,
        description=r.description,
        servings=r.servings,
        prep_minutes=r.prep_minutes,
        has_image=r.image_path is not None,
        favorite=db.get(RecipeFavorite, (r.id, current.id)) is not None,
        ingredient_count=len(r.ingredients),
        created_by=r.created_by,
    )


def _recipe_detail(db: Session, r: Recipe, current: CurrentUser) -> RecipeDetail:
    return RecipeDetail(
        **_recipe_out(db, r, current).model_dump(),
        instructions=r.instructions,
        source_url=r.source_url,
        ingredients=[
            IngredientOut(id=i.id, name=i.name, amount=i.amount, unit=i.unit, note=i.note)
            for i in r.ingredients
        ],
    )


def _set_ingredients(r: Recipe, items: list[IngredientIn]) -> None:
    r.ingredients = [
        RecipeIngredient(
            name=i.name.strip(),
            amount=i.amount,
            unit=(i.unit or "").strip() or None,
            note=(i.note or "").strip() or None,
            position=n,
        )
        for n, i in enumerate(items)
        if i.name.strip()
    ]


def _plan_out(db: Session, e: MealPlanEntry) -> PlanOut:
    title = e.title
    if e.recipe_id:
        r = db.get(Recipe, e.recipe_id)
        title = r.title if r else (e.title or "Gelöschtes Rezept")
    return PlanOut(
        id=e.id,
        day=e.day,
        slot=e.slot,
        recipe_id=e.recipe_id,
        title=title or "",
        servings=e.servings,
        note=e.note,
    )


def _publish(current: CurrentUser) -> None:
    hub.publish(current.user.family_id, {"type": "meals"}, area="meals")


# ------------------------------------------------------------------ Rezepte


@router.get("/recipes", response_model=list[RecipeOut])
def list_recipes(
    q: str | None = Query(default=None, max_length=100),
    favorites: bool = False,
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[RecipeOut]:
    query = select(Recipe).where(Recipe.family_id == current.user.family_id)
    if q and q.strip():
        pattern = f"%{q.strip().replace('%', '').replace('_', '')}%"
        has_ing = exists().where(
            RecipeIngredient.recipe_id == Recipe.id, RecipeIngredient.name.ilike(pattern)
        )
        query = query.where(Recipe.title.ilike(pattern) | has_ing)
    if favorites:
        query = query.where(
            exists().where(
                RecipeFavorite.recipe_id == Recipe.id, RecipeFavorite.user_id == current.id
            )
        )
    rows = db.scalars(query.order_by(func.lower(Recipe.title))).all()
    return [_recipe_out(db, r, current) for r in rows]


@router.post("/recipes", response_model=RecipeDetail, status_code=201)
def create_recipe(body: RecipeIn, current: CurrentUser = Create, db: Session = Db) -> RecipeDetail:
    if not body.title.strip():
        raise HTTPException(422, detail="Bitte einen Titel eingeben.")
    r = Recipe(
        family_id=current.user.family_id,
        title=body.title.strip(),
        description=(body.description or "").strip() or None,
        instructions=(body.instructions or "").strip() or None,
        servings=body.servings,
        prep_minutes=body.prep_minutes,
        source_url=body.source_url,
        created_by=current.id,
    )
    _set_ingredients(r, body.ingredients)
    db.add(r)
    db.commit()
    _publish(current)
    return _recipe_detail(db, r, current)


@router.get("/recipes/{recipe_id}", response_model=RecipeDetail)
def get_recipe(recipe_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> RecipeDetail:
    return _recipe_detail(db, _recipe(db, current, recipe_id), current)


@router.put("/recipes/{recipe_id}", response_model=RecipeDetail)
def update_recipe(
    recipe_id: uuid.UUID, body: RecipeIn, current: CurrentUser = Update, db: Session = Db
) -> RecipeDetail:
    r = _recipe(db, current, recipe_id)
    if not body.title.strip():
        raise HTTPException(422, detail="Bitte einen Titel eingeben.")
    r.title = body.title.strip()
    r.description = (body.description or "").strip() or None
    r.instructions = (body.instructions or "").strip() or None
    r.servings = body.servings
    r.prep_minutes = body.prep_minutes
    r.source_url = body.source_url
    _set_ingredients(r, body.ingredients)
    db.commit()
    _publish(current)
    return _recipe_detail(db, r, current)


@router.delete("/recipes/{recipe_id}", status_code=204)
def delete_recipe(
    recipe_id: uuid.UUID, current: CurrentUser = Delete, db: Session = Db
) -> Response:
    r = _recipe(db, current, recipe_id)
    # Einträge im Essensplan behalten den Namen als Text
    for e in db.scalars(select(MealPlanEntry).where(MealPlanEntry.recipe_id == r.id)):
        e.title = e.title or r.title
    paths = (r.image_path, r.thumb_path)
    db.delete(r)
    db.commit()
    for p in paths:
        if p:
            files.delete(p)
    _publish(current)
    return Response(status_code=204)


@router.put("/recipes/{recipe_id}/favorite", response_model=RecipeOut)
def set_favorite(
    recipe_id: uuid.UUID, favorite: bool = True, current: CurrentUser = Read, db: Session = Db
) -> RecipeOut:
    r = _recipe(db, current, recipe_id)
    fav = db.get(RecipeFavorite, (r.id, current.id))
    if favorite and fav is None:
        db.add(RecipeFavorite(recipe_id=r.id, user_id=current.id))
    elif not favorite and fav is not None:
        db.delete(fav)
    db.commit()
    return _recipe_out(db, r, current)


@router.put("/recipes/{recipe_id}/image", response_model=RecipeDetail)
async def upload_recipe_image(
    recipe_id: uuid.UUID,
    image: Annotated[UploadFile, File()],
    current: CurrentUser = Update,
    db: Session = Db,
) -> RecipeDetail:
    r = _recipe(db, current, recipe_id)
    try:
        img = files.store_image("recipes", await image.read(), max_side=1600, thumb_side=400)
    except files.FileRejected as e:
        raise HTTPException(e.status_code, detail=e.message) from e
    old = (r.image_path, r.thumb_path)
    r.image_path, r.thumb_path = img.file.relative_path, img.thumb_path
    db.commit()
    for p in old:
        if p:
            files.delete(p)
    return _recipe_detail(db, r, current)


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


@router.get("/recipes/{recipe_id}/image")
def recipe_image(
    recipe_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> FileResponse:
    return _send(_recipe(db, current, recipe_id).image_path)


@router.get("/recipes/{recipe_id}/thumb")
def recipe_thumb(
    recipe_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> FileResponse:
    return _send(_recipe(db, current, recipe_id).thumb_path)


# ------------------------------------------------------------------ Essensplan


@router.get("/plan", response_model=list[PlanOut])
def get_plan(
    start: date,
    days: int = Query(default=7, ge=1, le=31),
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[PlanOut]:
    rows = db.scalars(
        select(MealPlanEntry).where(
            MealPlanEntry.family_id == current.user.family_id,
            MealPlanEntry.day >= start,
            MealPlanEntry.day < start + timedelta(days=days),
        )
    ).all()
    rows = sorted(rows, key=lambda e: (e.day, SLOT_ORDER[e.slot], e.created_at))
    return [_plan_out(db, e) for e in rows]


@router.post("/plan", response_model=PlanOut, status_code=201)
def add_plan(body: PlanIn, current: CurrentUser = Create, db: Session = Db) -> PlanOut:
    if body.recipe_id:
        _recipe(db, current, body.recipe_id)
    e = MealPlanEntry(
        family_id=current.user.family_id,
        day=body.day,
        slot=body.slot,
        recipe_id=body.recipe_id,
        title=None if body.recipe_id else (body.title or "").strip(),
        servings=body.servings,
        note=(body.note or "").strip() or None,
        created_by=current.id,
    )
    db.add(e)
    db.commit()
    _publish(current)
    return _plan_out(db, e)


def _entry(db: Session, current: CurrentUser, entry_id: uuid.UUID) -> MealPlanEntry:
    e = db.get(MealPlanEntry, entry_id)
    if e is None or e.family_id != current.user.family_id:
        raise HTTPException(404, detail="Eintrag nicht gefunden.")
    return e


@router.patch("/plan/{entry_id}", response_model=PlanOut)
def update_plan(
    entry_id: uuid.UUID, body: PlanPatch, current: CurrentUser = Update, db: Session = Db
) -> PlanOut:
    e = _entry(db, current, entry_id)
    data = body.model_dump(exclude_unset=True)
    for k in ("day", "slot", "servings"):
        if data.get(k) is not None:
            setattr(e, k, data[k])
    if "note" in data:
        e.note = (data["note"] or "").strip() or None
    db.commit()
    _publish(current)
    return _plan_out(db, e)


@router.delete("/plan/{entry_id}", status_code=204)
def delete_plan(entry_id: uuid.UUID, current: CurrentUser = Delete, db: Session = Db) -> Response:
    db.delete(_entry(db, current, entry_id))
    db.commit()
    _publish(current)
    return Response(status_code=204)


# ------------------------------------------------------------------ Einkaufsliste


@router.post("/to-shopping", response_model=ToShoppingOut)
def to_shopping(body: ToShoppingIn, current: CurrentUser = Read, db: Session = Db) -> ToShoppingOut:
    """Zutaten auf eine Einkaufsliste übernehmen (umgerechnet auf die Portionen)."""
    if not current.can("shopping", "create"):
        raise HTTPException(403, detail="Dir fehlt das Recht, Einkaufslisten zu ergänzen.")
    sl = db.get(ShoppingList, body.list_id)
    if sl is None or sl.family_id != current.user.family_id:
        raise HTTPException(404, detail="Einkaufsliste nicht gefunden.")
    if body.recipe_id:
        r = _recipe(db, current, body.recipe_id)
        entries = [(r, body.servings or r.servings)]
        origin = r.title
    else:
        plan = db.scalars(
            select(MealPlanEntry).where(
                MealPlanEntry.family_id == current.user.family_id,
                MealPlanEntry.day >= body.start,
                MealPlanEntry.day <= body.end,
                MealPlanEntry.recipe_id.is_not(None),
            )
        ).all()
        entries = [(r, e.servings) for e in plan if (r := db.get(Recipe, e.recipe_id)) is not None]
        origin = "Essensplan"
    lines = scaled_ingredients(entries)
    if not lines:
        raise HTTPException(422, detail="Keine Zutaten gefunden.")
    pos = (
        db.scalar(
            select(func.coalesce(func.max(ShoppingItem.position), 0)).where(
                ShoppingItem.list_id == sl.id
            )
        )
        or 0
    )
    for n, (name, qty, source) in enumerate(lines, start=1):
        db.add(
            ShoppingItem(
                list_id=sl.id,
                name=name[:120],
                quantity=qty[:40] if qty else None,
                note=f"für {source}"[:300] if origin == "Essensplan" else f"für {origin}"[:300],
                store_id=sl.store_id,
                position=pos + n,
                created_by=current.id,
            )
        )
    sl.updated_at = datetime.now(UTC)
    db.commit()
    hub.publish(
        sl.family_id,
        {"type": "shopping", "list_id": str(sl.id), "action": "items_added", "by": str(current.id)},
        area="shopping",
    )
    return ToShoppingOut(
        added=len(lines), items=[f"{q} {n}".strip() if q else n for n, q, _ in lines]
    )
