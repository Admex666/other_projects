"""Pydantic models for recipes, operations, and dependency edges."""

from __future__ import annotations

from pydantic import BaseModel, Field, model_validator

from overcooked_optimizer.models.map import TileType


class OperationSpec(BaseModel):
    """Single production operation inside a recipe."""

    id: str
    type: str
    duration: float = Field(ge=0)
    requires: list[str] = Field(default_factory=list)
    station: TileType | None = None
    unattended: bool = False


class RecipeSpec(BaseModel):
    """Recipe definition with ingredients, operations, and directed dependency edges."""

    id: str = ""
    name: str
    ingredients: list[str]
    operations: list[OperationSpec]
    dependency_edges: list[tuple[str, str]] = Field(default_factory=list)

    @model_validator(mode="after")
    def _populate_dependency_edges(self) -> RecipeSpec:
        """Populate directed (prerequisite_op, dependent_op) edges when omitted."""
        if not self.dependency_edges:
            op_ids = {op.id for op in self.operations}
            edges: list[tuple[str, str]] = []
            for op in self.operations:
                for req in op.requires:
                    if req in op_ids:
                        edges.append((req, op.id))
            self.dependency_edges = edges
        return self
