"""Pydantic models for kitchen map layout, tiles, objects, and movement settings."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field

Position = tuple[int, int]


class TileType(StrEnum):
    """Canonical tile and station types in the kitchen grid."""

    WALL = "wall"
    FLOOR = "floor"
    INGREDIENT_STORAGE = "ingredient_storage"
    CHOPPING_BOARD = "chopping_board"
    OVEN = "oven"
    ASSEMBLY_COUNTER = "assembly_counter"
    PLATE_STORAGE = "plate_storage"
    DELIVERY = "delivery"
    SINK = "sink"


class MovementSettings(BaseModel):
    """Movement rules configured for the kitchen map."""

    speed_tiles_per_second: float = Field(default=2.0, gt=0)
    diagonal_movement: bool = False
    allow_item_throwing: bool = True


class MapObject(BaseModel):
    """A stationary object or station placed on a kitchen grid tile."""

    id: str
    type: TileType
    position: Position
    capacity: int = Field(default=1, ge=1)
    initial_inventory: int | None = Field(default=None, ge=0)
    available_ingredients: list[str] = Field(default_factory=list)


class MapConfig(BaseModel):
    """Raw map configuration loaded from map.yaml."""

    id: str
    name: str
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    movement: MovementSettings = Field(default_factory=MovementSettings)
    tiles: list[str]
    legend: dict[str, TileType]
    objects: list[MapObject]


class KitchenMap(BaseModel):
    """Validated 2D kitchen grid with indexed stations and walkability helpers."""

    id: str
    name: str
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    movement: MovementSettings
    tiles: list[str]
    legend: dict[str, TileType]
    grid: list[list[TileType]]
    objects: list[MapObject]
    stations_by_id: dict[str, MapObject] = Field(default_factory=dict)

    def in_bounds(self, x: int, y: int) -> bool:
        """Return True if (x, y) lies within the grid dimensions."""
        return 0 <= x < self.width and 0 <= y < self.height

    def tile_at(self, x: int, y: int) -> TileType:
        """Return the TileType at zero-indexed (x, y)."""
        if not self.in_bounds(x, y):
            raise IndexError(
                f"Coordinates ({x}, {y}) out of bounds for {self.width}x{self.height} map."
            )
        return self.grid[y][x]

    def is_walkable(self, x: int, y: int) -> bool:
        """Return True if a player can stand on and walk through (x, y)."""
        return self.in_bounds(x, y) and self.grid[y][x] == TileType.FLOOR

    def get_objects_by_type(self, tile_type: TileType) -> list[MapObject]:
        """Return all map objects matching the given TileType."""
        return [obj for obj in self.objects if obj.type == tile_type]
