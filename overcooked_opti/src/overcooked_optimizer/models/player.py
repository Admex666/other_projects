"""Pydantic models for player configurations and runtime player state."""

from __future__ import annotations

from pydantic import BaseModel, Field

from overcooked_optimizer.models.map import Position


class PlayerConfig(BaseModel):
    """Static player parameters loaded from players.yaml."""

    id: str
    name: str
    start_position: Position
    movement_speed: float = Field(default=2.0, gt=0)
    interaction_time: float = Field(default=0.5, ge=0)
    skill_multiplier: float = Field(default=1.0, gt=0)


class PlayerState(BaseModel):
    """Mutable runtime state for a player during scheduling or simulation."""

    id: str
    name: str
    position: Position
    movement_speed: float = Field(gt=0)
    interaction_time: float = Field(ge=0)
    skill_multiplier: float = Field(gt=0)
    current_task: str | None = None
    carried_item: str | None = None
    busy_until: float = Field(default=0.0, ge=0)
