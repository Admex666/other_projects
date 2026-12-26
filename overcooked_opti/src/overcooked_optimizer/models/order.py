"""Pydantic models for kitchen orders and lifecycle statuses."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field, model_validator


class OrderStatus(StrEnum):
    """Execution status of an order."""

    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    MISSED = "missed"
    FAILED = "failed"


class OrderSpec(BaseModel):
    """Order specification loaded from orders.yaml."""

    id: str
    recipe: str
    arrival_time: float = Field(default=0.0, ge=0)
    deadline: float = Field(gt=0)
    reward: float = Field(default=100.0, ge=0)
    priority: int = Field(default=1, ge=1)
    status: OrderStatus = OrderStatus.PENDING

    @model_validator(mode="after")
    def _validate_timing(self) -> OrderSpec:
        """Ensure order deadline is strictly after arrival time."""
        if self.deadline <= self.arrival_time:
            raise ValueError(
                f"Order '{self.id}' deadline ({self.deadline}) must exceed "
                f"arrival_time ({self.arrival_time})."
            )
        return self
