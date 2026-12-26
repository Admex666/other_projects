"""Recipe engine for expanding RecipeSpec definitions into executable Task graphs."""

from __future__ import annotations

import re

from overcooked_optimizer.models.config import MechanicsConfig
from overcooked_optimizer.models.map import KitchenMap, Position, TileType
from overcooked_optimizer.models.order import OrderSpec
from overcooked_optimizer.models.recipe import OperationSpec, RecipeSpec
from overcooked_optimizer.models.task import ActionType, Task


def _sanitize_mermaid_id(raw_id: str) -> str:
    """Sanitize an arbitrary identifier into a valid Mermaid node ID."""
    return re.sub(r"[^A-Za-z0-9_]", "_", raw_id)


def _resolve_action_type(op_type: str) -> ActionType | str:
    """Convert an operation type string to ActionType when known."""
    try:
        return ActionType(op_type)
    except ValueError:
        return op_type


class RecipeEngine:
    """Expands declarative RecipeSpec definitions into order-specific Task instances.

    Note on unattended tasks (Section 8.2):
    Operations marked ``unattended=True`` (such as ``cook``) produce a ``Task`` with
    ``required_player=False``. Downstream schedulers and discrete-event simulations may
    split such tasks into a brief ``start_cook`` player interaction followed by unattended
    station processing for ``duration``.
    """

    def __init__(
        self,
        recipes: dict[str, RecipeSpec],
        mechanics: MechanicsConfig | None = None,
    ) -> None:
        self.recipes = recipes
        self.mechanics = mechanics

    def _resolve_required_station(self, op: OperationSpec) -> TileType | None:
        """Determine the required station type from operation or mechanics metadata."""
        if op.station is not None:
            return op.station
        if self.mechanics is not None and op.type in self.mechanics.actions:
            return self.mechanics.actions[op.type].requires_station
        return None

    def _resolve_required_player(self, op: OperationSpec) -> bool:
        """Determine whether the task occupies a player for its full duration."""
        if op.unattended:
            return False
        if self.mechanics is not None and op.type in self.mechanics.actions:
            action_mech = self.mechanics.actions[op.type]
            return action_mech.requires_player and not action_mech.unattended
        return True

    def _resolve_station_binding(
        self,
        required_station: TileType | None,
        kitchen_map: KitchenMap | None,
    ) -> tuple[str | None, Position | None]:
        """Bind station ID and coordinates when a kitchen map is provided."""
        if kitchen_map is None or required_station is None:
            return None, None

        matching = kitchen_map.get_objects_by_type(required_station)
        if not matching:
            raise ValueError(
                f"Kitchen map '{kitchen_map.id}' has no station of type "
                f"'{required_station.value}'."
            )
        assigned_station = matching[0].id if len(matching) == 1 else None
        return assigned_station, matching[0].position

    def generate_tasks(
        self,
        recipe: str,
        order_id: str,
        arrival_time: float = 0.0,
        kitchen_map: KitchenMap | None = None,
    ) -> list[Task]:
        """Generate ordered Task instances for a single order and recipe."""
        if recipe not in self.recipes:
            raise ValueError(f"Unknown recipe '{recipe}'.")

        recipe_spec = self.recipes[recipe]
        op_ids = {op.id for op in recipe_spec.operations}
        ingredient_set = set(recipe_spec.ingredients)

        tasks: list[Task] = []
        for op in recipe_spec.operations:
            prerequisites: list[str] = []
            input_materials: list[str] = []

            for req in op.requires:
                if req == op.id:
                    raise ValueError(
                        f"Recipe '{recipe}' operation '{op.id}' cannot require itself."
                    )
                if req in op_ids:
                    prerequisites.append(f"{order_id}__{req}")
                    input_materials.append(f"{req}_output")
                elif req in ingredient_set:
                    input_materials.append(req)
                else:
                    raise ValueError(
                        f"Recipe '{recipe}' operation '{op.id}' references unknown "
                        f"prerequisite or ingredient '{req}'."
                    )

            required_station = self._resolve_required_station(op)
            required_player = self._resolve_required_player(op)
            assigned_station, location = self._resolve_station_binding(
                required_station, kitchen_map
            )
            action_type = _resolve_action_type(op.type)
            output_materials = (
                [f"{recipe}_delivered"]
                if action_type == ActionType.DELIVER
                else [f"{op.id}_output"]
            )

            tasks.append(
                Task(
                    id=f"{order_id}__{op.id}",
                    operation=op.id,
                    action_type=action_type,
                    order_id=order_id,
                    prerequisites=prerequisites,
                    duration=float(op.duration),
                    required_station=required_station,
                    required_player=required_player,
                    assigned_station=assigned_station,
                    location=location,
                    input_materials=input_materials,
                    output_materials=output_materials,
                    earliest_start=float(arrival_time),
                )
            )

        return tasks

    def generate_tasks_for_orders(
        self,
        orders: list[OrderSpec],
        kitchen_map: KitchenMap | None = None,
    ) -> list[Task]:
        """Generate Task instances for a sequence of orders."""
        all_tasks: list[Task] = []
        for order in orders:
            all_tasks.extend(
                self.generate_tasks(
                    recipe=order.recipe,
                    order_id=order.id,
                    arrival_time=order.arrival_time,
                    kitchen_map=kitchen_map,
                )
            )
        return all_tasks

    def to_mermaid(self, recipe_id: str) -> str:
        """Render a recipe's ingredients and operations as a Mermaid flowchart TD diagram."""
        if recipe_id not in self.recipes:
            raise ValueError(f"Unknown recipe '{recipe_id}'.")

        recipe_spec = self.recipes[recipe_id]
        op_ids = {op.id for op in recipe_spec.operations}
        ingredient_set = set(recipe_spec.ingredients)

        lines: list[str] = ["flowchart TD"]
        declared_ingredients: set[str] = set()

        for op in recipe_spec.operations:
            op_node = f"op_{_sanitize_mermaid_id(op.id)}"
            lines.append(f'    {op_node}["{op.id} ({op.type}, {op.duration:g}s)"]')

        for op in recipe_spec.operations:
            op_node = f"op_{_sanitize_mermaid_id(op.id)}"
            for req in op.requires:
                if req in op_ids:
                    req_node = f"op_{_sanitize_mermaid_id(req)}"
                    lines.append(f"    {req_node} --> {op_node}")
                elif req in ingredient_set:
                    ing_node = f"ing_{_sanitize_mermaid_id(req)}"
                    if req not in declared_ingredients:
                        lines.append(f'    {ing_node}(["{req}"])')
                        declared_ingredients.add(req)
                    lines.append(f"    {ing_node} --> {op_node}")

        return "\n".join(lines)
