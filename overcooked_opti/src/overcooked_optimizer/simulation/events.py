"""Pydantic models for discrete-event simulation logs, order outcomes, and run results."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field


class SimEventType(StrEnum):
    """Canonical event types recorded during SimPy simulation runs."""

    ORDER_ARRIVAL = "order_arrival"
    ORDER_COMPLETED = "order_completed"
    ORDER_MISSED = "order_missed"
    TASK_SCHEDULED_WAIT = "task_scheduled_wait"
    TRAVEL_START = "travel_start"
    TRAVEL_END = "travel_end"
    STATION_QUEUE_ENTER = "station_queue_enter"
    STATION_ACQUIRED = "station_acquired"
    INTERACTION_START = "interaction_start"
    INTERACTION_END = "interaction_end"
    PROCESSING_START = "processing_start"
    PROCESSING_END = "processing_end"
    UNATTENDED_COOK_START = "unattended_cook_start"
    UNATTENDED_COOK_END = "unattended_cook_end"
    STATION_RELEASED = "station_released"
    ERROR_OCCURRED = "error_occurred"
    REWORK_EXECUTED = "rework_executed"
    TASK_COMPLETED = "task_completed"


class SimEvent(BaseModel):
    """Single timestamped discrete-event record emitted by SimPy processes."""

    timestamp: float = Field(ge=0.0)
    event_type: SimEventType
    order_id: str | None = None
    task_id: str | None = None
    player_id: str | None = None
    station_id: str | None = None
    duration: float = Field(default=0.0, ge=0.0)
    error_type: str | None = None
    details: str = ""


class ExecutedTaskRecord(BaseModel):
    """Actual simulated execution timings and failure details for a single task."""

    task_id: str
    order_id: str
    operation: str
    player_id: str | None = None
    station_id: str | None = None
    planned_start_time: float = Field(ge=0.0)
    planned_end_time: float = Field(ge=0.0)
    actual_start_time: float = Field(ge=0.0)
    travel_start_time: float = Field(ge=0.0)
    station_queue_enter_time: float = Field(ge=0.0)
    station_acquired_time: float = Field(ge=0.0)
    station_wait_time: float = Field(default=0.0, ge=0.0)
    actual_end_time: float = Field(ge=0.0)
    recovery_time: float = Field(default=0.0, ge=0.0)
    rework_time: float = Field(default=0.0, ge=0.0)
    errors: list[str] = Field(default_factory=list)
    completed_within_horizon: bool = True


class OrderExecutionRecord(BaseModel):
    """Execution outcome and score breakdown for a single kitchen order."""

    order_id: str
    recipe: str
    arrival_time: float = Field(ge=0.0)
    deadline: float = Field(gt=0.0)
    completion_time: float | None = Field(default=None, ge=0.0)
    completed: bool
    completed_within_horizon: bool
    on_time: bool
    missed: bool
    reward_earned: float = Field(default=0.0, ge=0.0)
    penalty_incurred: float = Field(default=0.0, ge=0.0)
    net_score: float
    burn_count: int = Field(default=0, ge=0)


class SimulationRunResult(BaseModel):
    """Complete metrics, timelines, and event logs for a single simulation replication."""

    strategy_name: str
    seed: int
    makespan: float = Field(ge=0.0)
    score: float
    orders_completed: int = Field(ge=0)
    orders_missed: int = Field(ge=0)
    all_orders_completed: bool
    target_score_achieved: bool
    total_travel_time: float = Field(ge=0.0)
    total_station_wait_time: float = Field(ge=0.0)
    total_player_idle_time: float = Field(ge=0.0)
    total_recovery_time: float = Field(ge=0.0)
    error_count: int = Field(ge=0)
    rework_count: int = Field(ge=0)
    errors_by_type: dict[str, int] = Field(default_factory=dict)
    station_busy_times: dict[str, float] = Field(default_factory=dict)
    player_busy_times: dict[str, float] = Field(default_factory=dict)
    station_wait_times: dict[str, float] = Field(default_factory=dict)
    station_max_queue: dict[str, int] = Field(default_factory=dict)
    max_station_occupancy: dict[str, int] = Field(default_factory=dict)
    executed_tasks: list[ExecutedTaskRecord] = Field(default_factory=list)
    events: list[SimEvent] = Field(default_factory=list)
    order_records: list[OrderExecutionRecord] = Field(default_factory=list)
