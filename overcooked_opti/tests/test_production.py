"""Tests for Phase 2 production engine: RecipeEngine, DAG validation, and critical path."""

from __future__ import annotations

from pathlib import Path

import networkx as nx
import pytest

from overcooked_optimizer.config import load_configuration
from overcooked_optimizer.models import Task, TileType
from overcooked_optimizer.production import (
    RecipeEngine,
    build_dependency_graph,
    calculate_critical_path,
    dependency_graph_to_mermaid,
    generate_tasks,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = PROJECT_ROOT / "config"


def test_recipe_engine_single_order_pizza_tasks() -> None:
    """RecipeEngine expands a pizza order into 6 tasks with correct unattended cook flag."""
    cfg = load_configuration(CONFIG_DIR)
    engine = RecipeEngine(recipes=cfg.recipes, mechanics=cfg.mechanics)

    tasks = engine.generate_tasks(
        recipe="pizza",
        order_id="order_001",
        arrival_time=0.0,
        kitchen_map=cfg.kitchen_map,
    )
    assert len(tasks) == 6
    by_op = {t.operation: t for t in tasks}

    assert by_op["prepare_dough"].required_player is True
    assert by_op["prepare_dough"].assigned_station == "storage_1"
    assert by_op["prepare_dough"].input_materials == ["dough"]

    assert by_op["chop_tomato"].required_station == TileType.CHOPPING_BOARD
    assert by_op["chop_cheese"].required_station == TileType.CHOPPING_BOARD

    assert set(by_op["assemble_pizza"].prerequisites) == {
        "order_001__prepare_dough",
        "order_001__chop_tomato",
        "order_001__chop_cheese",
    }

    # Unattended oven cooking does not occupy a player for the 12s processing duration
    assert by_op["cook_pizza"].required_player is False
    assert by_op["cook_pizza"].assigned_station == "oven_1"
    assert by_op["cook_pizza"].location == (5, 1)

    assert by_op["deliver_pizza"].required_player is True
    assert by_op["deliver_pizza"].assigned_station == "delivery_1"


def test_generate_tasks_for_three_orders() -> None:
    """Convenience generate_tasks creates 18 tasks across the 3 configured pizza orders."""
    cfg = load_configuration(CONFIG_DIR)
    tasks = generate_tasks(
        orders=cfg.orders,
        recipes=cfg.recipes,
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
    )
    assert len(tasks) == 18
    order_1_tasks = [t for t in tasks if t.order_id == "order_001"]
    order_2_tasks = [t for t in tasks if t.order_id == "order_002"]
    order_3_tasks = [t for t in tasks if t.order_id == "order_003"]
    assert len(order_1_tasks) == 6
    assert len(order_2_tasks) == 6
    assert len(order_3_tasks) == 6
    assert all(t.earliest_start == pytest.approx(15.0) for t in order_2_tasks)
    assert all(t.earliest_start == pytest.approx(30.0) for t in order_3_tasks)


def test_dependency_graph_and_critical_path_pizza() -> None:
    """Critical path of pizza DAG is max(3, 5, 5) + 2 + 12 + 1 = 20.0 seconds."""
    cfg = load_configuration(CONFIG_DIR)
    tasks = generate_tasks(
        orders=cfg.orders,
        recipes=cfg.recipes,
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
    )
    dag = build_dependency_graph(
        tasks,
        kitchen_map=cfg.kitchen_map,
        recipes=cfg.recipes,
        orders=cfg.orders,
    )
    assert nx.is_directed_acyclic_graph(dag)
    assert dag.number_of_nodes() == 18

    cp = calculate_critical_path(dag)
    assert cp.duration == pytest.approx(20.0)
    assert len(cp.path_task_ids) == 4
    assert cp.path_task_ids[0].endswith(("chop_tomato", "chop_cheese"))
    assert cp.path_task_ids[1].endswith("assemble_pizza")
    assert cp.path_task_ids[2].endswith("cook_pizza")
    assert cp.path_task_ids[3].endswith("deliver_pizza")
    assert set(cp.by_order.keys()) == {"order_001", "order_002", "order_003"}
    for order_id, (order_path, order_dur) in cp.by_order.items():
        assert order_dur == pytest.approx(20.0), order_id
        assert len(order_path) == 4
    assert "20.00s" in cp.explanation


def test_dependency_graph_rejects_cycles() -> None:
    """Cyclic task prerequisites raise ValueError."""
    tasks = [
        Task(
            id="t1",
            operation="op1",
            action_type="chop",
            order_id="o1",
            prerequisites=["t2"],
            duration=3.0,
        ),
        Task(
            id="t2",
            operation="op2",
            action_type="assemble",
            order_id="o1",
            prerequisites=["t1"],
            duration=2.0,
        ),
    ]
    with pytest.raises(ValueError, match="cycle"):
        build_dependency_graph(tasks)


def test_dependency_graph_rejects_missing_prerequisite() -> None:
    """Missing prerequisite task ID raises ValueError."""
    tasks = [
        Task(
            id="t1",
            operation="op1",
            action_type="assemble",
            order_id="o1",
            prerequisites=["nonexistent"],
            duration=2.0,
        ),
    ]
    with pytest.raises(ValueError, match="missing prerequisite"):
        build_dependency_graph(tasks)


def test_dependency_graph_rejects_missing_station_and_ingredient() -> None:
    """Tasks requiring absent stations or unavailable ingredients raise ValueError."""
    cfg = load_configuration(CONFIG_DIR)
    # Remove sink_1 from map to test missing station check
    map_without_sink = cfg.kitchen_map.model_copy(
        update={
            "objects": [obj for obj in cfg.kitchen_map.objects if obj.type != TileType.SINK],
            "stations_by_id": {
                k: v for k, v in cfg.kitchen_map.stations_by_id.items() if v.type != TileType.SINK
            },
        }
    )
    bad_station_task = [
        Task(
            id="t_wash",
            operation="wash",
            action_type="wash",
            order_id="o1",
            duration=6.0,
            required_station=TileType.SINK,
        )
    ]
    with pytest.raises(ValueError, match="does not exist on map"):
        build_dependency_graph(bad_station_task, kitchen_map=map_without_sink)

    bad_ingredient_task = [
        Task(
            id="t_bad_ing",
            operation="chop",
            action_type="chop",
            order_id="o1",
            duration=5.0,
            required_station=TileType.CHOPPING_BOARD,
            input_materials=["pineapple"],
        )
    ]
    with pytest.raises(ValueError, match="not available in kitchen storage"):
        build_dependency_graph(bad_ingredient_task, kitchen_map=cfg.kitchen_map)


def test_mermaid_generation() -> None:
    """RecipeEngine and dependency_graph_to_mermaid emit valid Mermaid flowchart TD text."""
    cfg = load_configuration(CONFIG_DIR)
    engine = RecipeEngine(recipes=cfg.recipes, mechanics=cfg.mechanics)

    recipe_mermaid = engine.to_mermaid("pizza")
    assert recipe_mermaid.startswith("flowchart TD")
    assert "ing_tomato" in recipe_mermaid
    assert "op_assemble_pizza --> op_cook_pizza" in recipe_mermaid

    tasks = engine.generate_tasks("pizza", "order_001")
    dag = build_dependency_graph(tasks)
    dag_mermaid = dependency_graph_to_mermaid(dag)
    assert dag_mermaid.startswith("flowchart TD")
    assert "order_001__assemble_pizza --> order_001__cook_pizza" in dag_mermaid
