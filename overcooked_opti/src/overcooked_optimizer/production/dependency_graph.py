"""Task dependency DAG builder, validator, critical-path solver, and Mermaid exporter."""

from __future__ import annotations

import re
from collections import defaultdict

import networkx as nx
from pydantic import BaseModel, Field

from overcooked_optimizer.models.map import KitchenMap, TileType
from overcooked_optimizer.models.order import OrderSpec
from overcooked_optimizer.models.recipe import RecipeSpec
from overcooked_optimizer.models.task import Task


class CriticalPathResult(BaseModel):
    """Critical path summary ignoring resource conflicts and player movement."""

    path_task_ids: list[str] = Field(default_factory=list)
    duration: float = Field(default=0.0, ge=0)
    by_order: dict[str, tuple[list[str], float]] = Field(default_factory=dict)
    explanation: str = ""


def _validate_station_requirements(
    tasks: list[Task],
    kitchen_map: KitchenMap,
) -> None:
    """Verify every task's required or assigned station exists on kitchen_map."""
    available_types = {obj.type for obj in kitchen_map.objects}
    for task in tasks:
        if task.required_station is not None:
            try:
                station_type = (
                    task.required_station
                    if isinstance(task.required_station, TileType)
                    else TileType(task.required_station)
                )
            except ValueError as exc:
                raise ValueError(
                    f"Task '{task.id}' requires unknown station type '{task.required_station}'."
                ) from exc
            if station_type not in available_types:
                raise ValueError(
                    f"Task '{task.id}' requires station '{station_type.value}', "
                    f"which does not exist on map '{kitchen_map.id}'."
                )

        if (
            task.assigned_station is not None
            and task.assigned_station not in kitchen_map.stations_by_id
        ):
            raise ValueError(
                f"Task '{task.id}' references unknown assigned_station '{task.assigned_station}'."
            )


def _validate_ingredient_availability(
    tasks: list[Task],
    task_map: dict[str, Task],
    kitchen_map: KitchenMap | None,
    recipes: dict[str, RecipeSpec] | None,
    orders: list[OrderSpec] | None,
) -> None:
    """Verify required raw ingredients exist in storage and declared recipes."""
    storage_ingredients: set[str] = set()
    if kitchen_map is not None:
        for obj in kitchen_map.get_objects_by_type(TileType.INGREDIENT_STORAGE):
            storage_ingredients.update(obj.available_ingredients)

    recipe_by_order: dict[str, RecipeSpec] = {}
    if recipes is not None and orders is not None:
        for order in orders:
            if order.recipe not in recipes:
                raise ValueError(
                    f"Order '{order.id}' references unknown recipe '{order.recipe}'."
                )
            recipe_by_order[order.id] = recipes[order.recipe]

    if recipes is not None:
        for recipe_id, recipe_spec in recipes.items():
            op_ids = {op.id for op in recipe_spec.operations}
            declared_ingredients = set(recipe_spec.ingredients)
            for op in recipe_spec.operations:
                for req in op.requires:
                    if req not in op_ids and req not in declared_ingredients:
                        raise ValueError(
                            f"Recipe '{recipe_id}' operation '{op.id}' requires missing "
                            f"ingredient '{req}'."
                        )
            if storage_ingredients:
                missing = declared_ingredients - storage_ingredients
                if missing:
                    raise ValueError(
                        f"Recipe '{recipe_id}' requires ingredients not available in "
                        f"kitchen storage: {sorted(missing)}."
                    )

    for task in tasks:
        produced_by_prereqs: set[str] = set()
        for prereq_id in task.prerequisites:
            produced_by_prereqs.update(task_map[prereq_id].output_materials)

        raw_inputs = [
            mat
            for mat in task.input_materials
            if mat not in produced_by_prereqs and not mat.endswith("_output")
        ]
        if not raw_inputs:
            continue

        order_recipe = recipe_by_order.get(task.order_id)
        if order_recipe is not None:
            declared = set(order_recipe.ingredients)
            unknown = [mat for mat in raw_inputs if mat not in declared]
            if unknown:
                raise ValueError(
                    f"Task '{task.id}' requires ingredient(s) {unknown} not declared in "
                    f"recipe '{order_recipe.id or order_recipe.name}'."
                )

        if storage_ingredients:
            missing_from_storage = [mat for mat in raw_inputs if mat not in storage_ingredients]
            if missing_from_storage:
                raise ValueError(
                    f"Task '{task.id}' requires ingredient(s) {missing_from_storage} "
                    "not available in kitchen storage."
                )


def build_dependency_graph(
    tasks: list[Task],
    kitchen_map: KitchenMap | None = None,
    recipes: dict[str, RecipeSpec] | None = None,
    orders: list[OrderSpec] | None = None,
) -> nx.DiGraph:
    """Build and validate a directed acyclic dependency graph (DAG) from Task instances."""
    task_map: dict[str, Task] = {}
    for task in tasks:
        if task.id in task_map:
            raise ValueError(f"Duplicate task id '{task.id}' in task list.")
        task_map[task.id] = task

    for task in tasks:
        for prereq_id in task.prerequisites:
            if prereq_id == task.id:
                raise ValueError(f"Task '{task.id}' cannot depend on itself.")
            if prereq_id not in task_map:
                raise ValueError(
                    f"Task '{task.id}' references missing prerequisite '{prereq_id}'."
                )

    if kitchen_map is not None:
        _validate_station_requirements(tasks, kitchen_map)

    _validate_ingredient_availability(
        tasks=tasks,
        task_map=task_map,
        kitchen_map=kitchen_map,
        recipes=recipes,
        orders=orders,
    )

    graph = nx.DiGraph()
    for task in tasks:
        station_str = (
            task.required_station.value
            if isinstance(task.required_station, TileType)
            else task.required_station
        )
        graph.add_node(
            task.id,
            task=task,
            duration=float(task.duration),
            order_id=task.order_id,
            operation=task.operation,
            action_type=str(task.action_type),
            required_station=station_str,
            required_player=task.required_player,
            earliest_start=float(task.earliest_start),
        )

    for task in tasks:
        for prereq_id in task.prerequisites:
            graph.add_edge(prereq_id, task.id)

    if not nx.is_directed_acyclic_graph(graph):
        cycle = nx.find_cycle(graph)
        raise ValueError(f"Task dependency graph contains a cycle: {cycle}.")

    return graph


def _longest_path_in_dag(
    graph: nx.DiGraph,
    node_subset: set[str] | None = None,
) -> tuple[list[str], float]:
    """Compute the longest-duration path in a DAG (or induced node subset)."""
    sub = graph if node_subset is None else graph.subgraph(node_subset)
    if sub.number_of_nodes() == 0:
        return [], 0.0

    best_duration: dict[str, float] = {}
    predecessor: dict[str, str | None] = {}

    for node in nx.topological_sort(sub):
        node_dur = float(sub.nodes[node].get("duration", 0.0))
        preds = list(sub.predecessors(node))
        if not preds:
            best_duration[node] = node_dur
            predecessor[node] = None
        else:
            best_pred = max(preds, key=lambda p: best_duration[p])
            best_duration[node] = best_duration[best_pred] + node_dur
            predecessor[node] = best_pred

    end_node = max(best_duration.keys(), key=lambda n: best_duration[n])
    total_dur = best_duration[end_node]

    path: list[str] = []
    curr: str | None = end_node
    while curr is not None:
        path.append(curr)
        curr = predecessor[curr]
    path.reverse()
    return path, total_dur


def calculate_critical_path(graph: nx.DiGraph) -> CriticalPathResult:
    """Calculate the longest-duration dependency path ignoring resource conflicts and movement."""
    if not nx.is_directed_acyclic_graph(graph):
        raise ValueError("Cannot compute critical path on a cyclic graph.")

    if graph.number_of_nodes() == 0:
        return CriticalPathResult(
            path_task_ids=[],
            duration=0.0,
            by_order={},
            explanation="Dependency graph is empty; critical path duration is 0.0s.",
        )

    nodes_by_order: dict[str, set[str]] = defaultdict(set)
    for node_id, attrs in graph.nodes(data=True):
        order_id = str(attrs.get("order_id", "default"))
        nodes_by_order[order_id].add(node_id)

    by_order: dict[str, tuple[list[str], float]] = {}
    for order_id in sorted(nodes_by_order.keys()):
        by_order[order_id] = _longest_path_in_dag(graph, nodes_by_order[order_id])

    path_task_ids, duration = _longest_path_in_dag(graph)
    op_chain = " -> ".join(
        f"{graph.nodes[tid].get('operation', tid)} ({graph.nodes[tid].get('duration', 0.0):g}s)"
        for tid in path_task_ids
    )
    explanation = (
        f"Critical path ignoring resource contention and travel is {duration:.2f}s "
        f"across {len(path_task_ids)} tasks: {op_chain}."
    )

    return CriticalPathResult(
        path_task_ids=path_task_ids,
        duration=duration,
        by_order=by_order,
        explanation=explanation,
    )


def dependency_graph_to_mermaid(graph: nx.DiGraph) -> str:
    """Render a task dependency DiGraph as a valid Mermaid flowchart TD diagram."""
    lines: list[str] = ["flowchart TD"]
    id_map: dict[str, str] = {}

    for node_id in graph.nodes:
        safe_id = re.sub(r"[^A-Za-z0-9_]", "_", str(node_id))
        id_map[str(node_id)] = safe_id
        attrs = graph.nodes[node_id]
        op = attrs.get("operation", str(node_id))
        order_id = attrs.get("order_id", "")
        duration = float(attrs.get("duration", 0.0))
        label = f"{order_id}: {op} ({duration:g}s)" if order_id else f"{op} ({duration:g}s)"
        lines.append(f'    {safe_id}["{label}"]')

    for src, dst in graph.edges:
        lines.append(f"    {id_map[str(src)]} --> {id_map[str(dst)]}")

    return "\n".join(lines)
