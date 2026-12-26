"""Pydantic models for kitchen stations and runtime station state."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field

from overcooked_optimizer.models.map import Position, TileType


class StationStatus(StrEnum):
    """Operational status of a kitchen station."""

    IDLE = "idle"
    BUSY = "busy"
    UNATTENDED_PROCESSING = "unattended_processing"
    BLOCKED = "blocked"


class StationConfig(BaseModel):
    """Station specification derived from map objects and mechanics."""

    id: str
    type: TileType
    position: Position
    capacity: int = Field(default=1, ge=1)
    processing_time: float = Field(default=0.0, ge=0)
    unattended: bool = False
    initial_inventory: int | None = Field(default=None, ge=0)


class StationState(BaseModel):
    """Mutable runtime state for a station during scheduling or simulation."""

    id: str
    type: TileType
    position: Position
    capacity: int = Field(default=1, ge=1)
    processing_time: float = Field(default=0.0, ge=0)
    current_state: StationStatus = StationStatus.IDLE
    active_tasks: list[str] = Field(default_factory=list)
    occupancy: int = Field(default=0, ge=0)
