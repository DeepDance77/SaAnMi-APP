"""Rezepte und Essensplan.

Zutaten mit Menge und Einheit lassen sich für eine gewünschte Portionenzahl umrechnen und
auf eine Einkaufsliste übernehmen (gleiche Zutat + Einheit wird zusammengefasst).
"""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

MEAL_SLOTS = ("breakfast", "lunch", "dinner", "snack")


class Recipe(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "recipes"
    __table_args__ = (
        CheckConstraint("servings BETWEEN 1 AND 100", name="servings_valid"),
        CheckConstraint(
            "prep_minutes IS NULL OR prep_minutes BETWEEN 0 AND 10000", name="prep_valid"
        ),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("families.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    instructions: Mapped[str | None] = mapped_column(Text)
    servings: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("4"))
    prep_minutes: Mapped[int | None] = mapped_column(Integer)
    source_url: Mapped[str | None] = mapped_column(String(1000))
    image_path: Mapped[str | None] = mapped_column(String(300))
    thumb_path: Mapped[str | None] = mapped_column(String(300))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )

    ingredients: Mapped[list["RecipeIngredient"]] = relationship(
        cascade="all, delete-orphan",
        order_by="RecipeIngredient.position",
        lazy="selectin",
    )


class RecipeIngredient(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "recipe_ingredients"

    recipe_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    amount: Mapped[float | None] = mapped_column(Numeric(10, 3, asdecimal=False))
    unit: Mapped[str | None] = mapped_column(String(20))
    note: Mapped[str | None] = mapped_column(String(200))
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))


class RecipeFavorite(Base):
    __tablename__ = "recipe_favorites"

    recipe_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recipes.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )


class MealPlanEntry(UUIDPrimaryKeyMixin, Base):
    """Eine Mahlzeit im Wochenplan: mit Rezept oder frei als Text."""

    __tablename__ = "meal_plan_entries"
    __table_args__ = (
        CheckConstraint("slot IN ('breakfast','lunch','dinner','snack')", name="slot_valid"),
        CheckConstraint("servings BETWEEN 1 AND 100", name="servings_valid"),
        CheckConstraint("recipe_id IS NOT NULL OR title IS NOT NULL", name="recipe_or_title"),
        Index("ix_meal_plan_family_day", "family_id", "day"),
    )

    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("families.id", ondelete="CASCADE"), nullable=False
    )
    day: Mapped[date] = mapped_column(Date, nullable=False)
    slot: Mapped[str] = mapped_column(String(10), nullable=False)
    recipe_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recipes.id", ondelete="SET NULL")
    )
    title: Mapped[str | None] = mapped_column(String(150))
    servings: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("4"))
    note: Mapped[str | None] = mapped_column(String(300))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
