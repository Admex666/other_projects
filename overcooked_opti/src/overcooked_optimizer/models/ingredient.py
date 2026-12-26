"""Pydantic models for kitchen ingredients and processing states."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field

from overcooked_optimizer.models.map import Position


class IngredientState(StrEnum):
    """Lifecycle states of an ingredient or intermediate dish."""

    RAW = "raw"
    PREPARED = "prepared"
    CHOPPED = "chopped"
    ASSEMBLED = "assembled"
    COOKING = "cooking"
    COOKED = "cooked"
    BURNED = "burned"
    DELIVERED = "delivered"


class IngredientItem(BaseModel):
    """Tracked ingredient or intermediate food item instance."""

    id: str
    type: str
    position: Position | None = None
    processing_state: IngredientState = IngredientState.RAW
    quantity: int = Field(default=1, ge=0)
    order_id: str | None = None
