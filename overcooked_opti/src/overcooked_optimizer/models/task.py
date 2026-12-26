"""Pydantic models for production tasks, scheduled segments, and schedule outputs."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field, model_validator

from overcooked_optimizer.models.map import Position, TileType


class ActionType(StrEnum):
    """Canonical task and schedule action types."""

    MOVE = "move"
    PICKUP = "pickup"
    DROP = "drop"
    PREPARE = "prepare"
    CHOP = "chop"
    ASSEMBLE = "assemble"
    START_COOK = "start_cook"
    COOK = "cook"
    DELIVER = "deliver"
    WASH = "wash"
    WAIT = "wait"
    RECOVER = "recover"


TaskType = ActionType


class Task(BaseModel):
    """Production task instance generated for a specific order operation."""

    id: str
    operation: str
    action_type: ActionType | str
    order_id: str
    prerequisites: list[str] = Field(default_factory=list)
    duration: float = Field(ge=0)
    required_station: TileType | str | None = None
    required_player: bool = True
    assigned_player: str | None = None
    assigned_station: str | None = None
    location: Position | None = None
    input_materials: list[str] = Field(default_factory=list)
    output_materials: list[str] = Field(default_factory=list)
    earliest_start: float = Field(default=0.0, ge=0)
    start_time: float | None = Field(default=None, ge=0)
    end_time: float | None = Field(default=None, ge=0)


class ScheduledTask(BaseModel):
    """Concrete scheduled assignment for a task produced by a scheduler."""

    task_id: str
    order_id: str
    operation: str
    assigned_player: str | None = None
    assigned_station: str | None = None
    travel_time: float = Field(default=0.0, ge=0)
    interaction_time: float = Field(default=0.0, ge=0)
    processing_time: float = Field(ge=0)
    start_time: float = Field(ge=0)
    end_time: float = Field(ge=0)
    location: Position | None = None
    route: list[Position] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_interval(self) -> ScheduledTask:
        """Ensure end_time is not earlier than start_time."""
        if self.end_time < self.start_time:
            raise ValueError(
                f"ScheduledTask '{self.task_id}' end_time ({self.end_time}) "
                f"< start_time ({self.start_time})."
            )
        return self


class ScheduleSegment(BaseModel):
    """Timeline segment used for Gantt visualization and resource utilization."""

    resource_id: str
    resource_type: str
    category: str
    task_id: str | None = None
    order_id: str | None = None
    start_time: float = Field(ge=0)
    end_time: float = Field(ge=0)
    label: str = ""

    @model_validator(mode="after")
    def _validate_interval(self) -> ScheduleSegment:
        """Ensure segment end_time is not earlier than start_time."""
        if self.end_time < self.start_time:
            raise ValueError(
                f"ScheduleSegment for '{self.resource_id}' end_time ({self.end_time}) "
                f"< start_time ({self.start_time})."
            )
        return self


class ScheduleResult(BaseModel):
    """Complete output of a scheduling or optimization strategy."""

    strategy_name: str
    objective_mode: str = "makespan"
    makespan: float = Field(ge=0)
    total_travel_time: float = Field(default=0.0, ge=0)
    total_idle_time: float = Field(default=0.0, ge=0)
    workload_imbalance: float = Field(default=0.0, ge=0)
    scheduled_tasks: list[ScheduledTask] = Field(default_factory=list)
    segments: list[ScheduleSegment] = Field(default_factory=list)
    solver_status: str = "UNKNOWN"
    solve_time_seconds: float = Field(default=0.0, ge=0)
    explanation: str = ""
