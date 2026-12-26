"""High-level task generation convenience helpers for pipeline orchestration."""

from __future__ import annotations

from overcooked_optimizer.models.config import MechanicsConfig
from overcooked_optimizer.models.map import KitchenMap, TileType
from overcooked_optimizer.models.order import OrderSpec
from overcooked_optimizer.models.recipe import RecipeSpec
from overcooked_optimizer.models.task import Task
from overcooked_optimizer.production.recipe_engine import RecipeEngine


def enrich_tasks_with_map(tasks: list[Task], kitchen_map: KitchenMap) -> list[Task]:
    """Attach matching station IDs and map coordinates to tasks based on required_station."""
    enriched: list[Task] = []
    for task in tasks:
        if task.required_station is None:
            enriched.append(task)
            continue

        station_type = (
            task.required_station
            if isinstance(task.required_station, TileType)
            else TileType(task.required_station)
        )
        matching = kitchen_map.get_objects_by_type(station_type)
        if not matching:
            raise ValueError(
                f"Task '{task.id}' requires station '{station_type.value}', "
                f"which does not exist on map '{kitchen_map.id}'."
            )
        assigned_station = task.assigned_station or (
            matching[0].id if len(matching) == 1 else None
        )
        location = task.location or matching[0].position
        enriched.append(
            task.model_copy(
                update={
                    "assigned_station": assigned_station,
                    "location": location,
                }
            )
        )
    return enriched


def generate_tasks(
    orders: list[OrderSpec],
    recipes: dict[str, RecipeSpec],
    kitchen_map: KitchenMap | None = None,
    mechanics: MechanicsConfig | None = None,
) -> list[Task]:
    """Generate production tasks for all orders, optionally binding map station locations."""
    engine = RecipeEngine(recipes=recipes, mechanics=mechanics)
    return engine.generate_tasks_for_orders(orders=orders, kitchen_map=kitchen_map)
