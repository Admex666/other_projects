"""Tests for Phase 2 map engine: grid graph, interaction positions, and collision detection."""

from __future__ import annotations

from pathlib import Path

import pytest

from overcooked_optimizer.config import load_configuration
from overcooked_optimizer.map_engine import (
    CollisionType,
    build_map,
    build_navigation_graph,
    check_schedule_collisions,
    detect_edge_swaps,
    detect_station_capacity_violations,
    detect_vertex_collisions,
    find_nearest_interaction_position,
    get_interaction_positions,
)
from overcooked_optimizer.models import ScheduledTask, ScheduleResult, ScheduleSegment, TileType

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = PROJECT_ROOT / "config"


def test_build_map_and_navigation_graph_walkability() -> None:
    """Only floor tiles are graph nodes; walls and station tiles are excluded."""
    cfg = load_configuration(CONFIG_DIR)
    kitchen_map = build_map(cfg.map_config)
    graph = build_navigation_graph(kitchen_map)

    floor_count = sum(
        1
        for y in range(kitchen_map.height)
        for x in range(kitchen_map.width)
        if kitchen_map.tile_at(x, y) == TileType.FLOOR
    )
    assert graph.number_of_nodes() == floor_count

    # Walls and stations must not be traversable nodes
    assert (0, 0) not in graph
    assert (1, 1) not in graph  # storage_1
    assert (3, 1) not in graph  # chopping_1
    assert (5, 1) not in graph  # oven_1
    assert (3, 3) not in graph  # assembly_1

    # Walkable floor tile and edge attributes
    assert (2, 2) in graph
    assert (3, 2) in graph
    edge_data = graph[(2, 2)][(3, 2)]
    assert edge_data["distance"] == pytest.approx(1.0)
    assert edge_data["travel_time"] == pytest.approx(0.5)
    assert edge_data["weight"] == pytest.approx(0.5)


def test_interaction_positions_around_stations() -> None:
    """Stations expose only walkable orthogonally adjacent interaction tiles."""
    cfg = load_configuration(CONFIG_DIR)
    kitchen = cfg.kitchen_map

    # storage_1 at (1, 1) has walls at (0, 1) and (1, 0), floor at (2, 1) and (1, 2)
    storage = kitchen.stations_by_id["storage_1"]
    assert set(get_interaction_positions(kitchen, storage)) == {(2, 1), (1, 2)}

    # assembly_1 at (3, 3) is surrounded by 4 floor tiles
    assembly = kitchen.stations_by_id["assembly_1"]
    assert set(get_interaction_positions(kitchen, assembly)) == {
        (3, 2),
        (2, 3),
        (4, 3),
        (3, 4),
    }

    # Nearest interaction position from player_1 (2, 4) to assembly_1 (3, 3)
    graph = build_navigation_graph(kitchen)
    nearest = find_nearest_interaction_position(kitchen, (2, 4), assembly, map_graph=graph)
    assert nearest in {(2, 3), (3, 4)}

    # Interaction range 2 returns Manhattan-distance <= 2 walkable tiles
    range_2 = get_interaction_positions(kitchen, storage, interaction_range=2)
    assert (2, 2) in range_2
    assert (1, 1) not in range_2


def test_detect_vertex_collisions_and_edge_swaps() -> None:
    """Vertex collisions and adjacent-tile edge swaps are detected accurately."""
    trajectories = {
        "player_1": [(0.0, (2, 2)), (0.5, (3, 2)), (1.0, (4, 2))],
        "player_2": [(0.0, (4, 2)), (0.5, (3, 2)), (1.0, (2, 2))],
    }
    vertex_events = detect_vertex_collisions(trajectories)
    assert len(vertex_events) == 1
    assert vertex_events[0].collision_type == CollisionType.VERTEX
    assert vertex_events[0].location == (3, 2)
    assert vertex_events[0].time == pytest.approx(0.5)

    # Edge swap on adjacent tiles (2, 2) <-> (3, 2)
    swap_trajectories = {
        "player_1": [(0.0, (2, 2)), (0.5, (3, 2))],
        "player_2": [(0.0, (3, 2)), (0.5, (2, 2))],
    }
    swap_events = detect_edge_swaps(swap_trajectories)
    assert len(swap_events) == 1
    assert swap_events[0].collision_type == CollisionType.EDGE_SWAP
    assert swap_events[0].entities == ["player_1", "player_2"]


def test_detect_station_capacity_violations_and_handoff() -> None:
    """Overlapping station segments violate capacity=1; sequential handoffs do not."""
    cfg = load_configuration(CONFIG_DIR)
    kitchen = cfg.kitchen_map

    overlapping_segments = [
        ScheduleSegment(
            resource_id="chopping_1",
            resource_type="station",
            category="manual",
            task_id="order_001__chop_tomato",
            order_id="order_001",
            start_time=2.0,
            end_time=7.0,
            label="chop_tomato",
        ),
        ScheduleSegment(
            resource_id="chopping_1",
            resource_type="station",
            category="manual",
            task_id="order_001__chop_cheese",
            order_id="order_001",
            start_time=5.0,
            end_time=10.0,
            label="chop_cheese",
        ),
    ]
    violations = detect_station_capacity_violations(overlapping_segments, kitchen)
    assert len(violations) == 1
    assert violations[0].collision_type == CollisionType.STATION_CAPACITY
    assert violations[0].location == (3, 1)
    assert violations[0].time == pytest.approx(5.0)

    # Back-to-back handoff at t=7.0 is valid
    sequential_segments = [
        overlapping_segments[0],
        overlapping_segments[1].model_copy(update={"start_time": 7.0, "end_time": 12.0}),
    ]
    assert detect_station_capacity_violations(sequential_segments, kitchen) == []


def test_check_schedule_collisions_combined() -> None:
    """check_schedule_collisions aggregates movement and station conflicts from ScheduleResult."""
    cfg = load_configuration(CONFIG_DIR)
    kitchen = cfg.kitchen_map

    schedule = ScheduleResult(
        strategy_name="test_conflict",
        makespan=10.0,
        scheduled_tasks=[
            ScheduledTask(
                task_id="t1",
                order_id="o1",
                operation="chop_tomato",
                assigned_player="player_1",
                assigned_station="chopping_1",
                travel_time=1.0,
                interaction_time=0.5,
                processing_time=5.0,
                start_time=0.0,
                end_time=6.0,
                location=(3, 1),
                route=[(2, 2), (3, 2), (4, 2)],
            ),
            ScheduledTask(
                task_id="t2",
                order_id="o2",
                operation="chop_cheese",
                assigned_player="player_2",
                assigned_station="chopping_1",
                travel_time=1.0,
                interaction_time=0.5,
                processing_time=5.0,
                start_time=0.0,
                end_time=6.0,
                location=(3, 1),
                route=[(2, 2), (4, 2), (3, 2)],
            ),
        ],
    )
    events = check_schedule_collisions(schedule, kitchen)
    types = {ev.collision_type for ev in events}
    assert CollisionType.VERTEX in types
    assert CollisionType.EDGE_SWAP in types
    assert CollisionType.STATION_CAPACITY in types
