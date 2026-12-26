"""Tests for Phase 2 pathfinding, station routing, and pairwise travel times."""

from __future__ import annotations

import math
from pathlib import Path

import pytest

from overcooked_optimizer.config import load_configuration
from overcooked_optimizer.map_engine import (
    build_navigation_graph,
    compute_pairwise_travel_times,
    shortest_path,
    shortest_path_to_station,
)
from overcooked_optimizer.models import MapConfig, PlayerConfig, TileType

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = PROJECT_ROOT / "config"


def test_shortest_path_and_player_speed() -> None:
    """shortest_path computes exact Manhattan steps, distance, and player-adjusted travel_time."""
    cfg = load_configuration(CONFIG_DIR)
    graph = build_navigation_graph(cfg.kitchen_map)

    # (2, 4) -> (6, 4) is 4 horizontal floor tiles
    res = shortest_path(graph, (2, 4), (6, 4))
    assert res.reachable is True
    assert res.steps == 4
    assert res.distance == pytest.approx(4.0)
    assert res.travel_time == pytest.approx(2.0)  # speed 2.0 tiles/s
    assert res.path[0] == (2, 4)
    assert res.path[-1] == (6, 4)

    # Faster player halves travel time
    fast_player = PlayerConfig(
        id="fast",
        name="Fast Chef",
        start_position=(2, 4),
        movement_speed=4.0,
    )
    res_fast = shortest_path(graph, (2, 4), (6, 4), player=fast_player)
    assert res_fast.reachable is True
    assert res_fast.steps == 4
    assert res_fast.travel_time == pytest.approx(1.0)


def test_shortest_path_avoids_station_obstacles() -> None:
    """Paths route around non-walkable stations and walls."""
    cfg = load_configuration(CONFIG_DIR)
    graph = build_navigation_graph(cfg.kitchen_map)

    # (2, 3) to (4, 3) cannot cross (3, 3) because assembly_1 is there -> must detour via y=2 or y=4
    res = shortest_path(graph, (2, 3), (4, 3))
    assert res.reachable is True
    assert (3, 3) not in res.path
    assert res.steps == 4
    assert res.distance == pytest.approx(4.0)


def test_unreachable_target_reported() -> None:
    """Disconnected floor regions and wall tiles yield reachable=False."""
    map_cfg = MapConfig(
        id="split_map",
        name="Split Kitchen",
        width=5,
        height=3,
        tiles=[
            "#####",
            "#.#.#",
            "#####",
        ],
        legend={"#": TileType.WALL, ".": TileType.FLOOR},
        objects=[],
    )
    from overcooked_optimizer.map_engine import build_map

    kitchen = build_map(map_cfg)
    graph = build_navigation_graph(kitchen)

    res_split = shortest_path(graph, (1, 1), (3, 1))
    assert res_split.reachable is False
    assert res_split.path == []

    res_wall = shortest_path(graph, (1, 1), (0, 0))
    assert res_wall.reachable is False


def test_shortest_path_to_station_selects_fastest_interaction_tile() -> None:
    """Station routing picks the closest reachable adjacent floor tile."""
    cfg = load_configuration(CONFIG_DIR)
    kitchen = cfg.kitchen_map
    graph = build_navigation_graph(kitchen)

    oven = kitchen.stations_by_id["oven_1"]  # at (5, 1); tiles: (4,1), (6,1), (5,2)
    # From (6, 4): (6, 1) is 3 steps, (5, 2) is 3 steps, (4, 1) is 5 steps
    res = shortest_path_to_station(kitchen, graph, start=(6, 4), station=oven)
    assert res.reachable is True
    assert res.steps == 3
    assert res.travel_time == pytest.approx(1.5)
    assert res.target_interaction_tile in {(6, 1), (5, 2)}
    assert res.path[-1] == res.target_interaction_tile


def test_compute_pairwise_travel_times() -> None:
    """Pairwise travel time matrix handles both player positions and station coordinates."""
    cfg = load_configuration(CONFIG_DIR)
    kitchen = cfg.kitchen_map
    graph = build_navigation_graph(kitchen)

    locations = {
        "player_1": (2, 4),
        "storage_1": kitchen.stations_by_id["storage_1"].position,
        "oven_1": kitchen.stations_by_id["oven_1"].position,
        "delivery_1": kitchen.stations_by_id["delivery_1"].position,
    }
    matrix = compute_pairwise_travel_times(kitchen, graph, locations)

    assert matrix[("player_1", "player_1")] == pytest.approx(0.0)
    assert matrix[("storage_1", "storage_1")] == pytest.approx(0.0)
    # storage_1 interaction tiles: (2,1) and (1,2).
    # From (2,4) to (2,1) is 3 steps (1.5s), to (1,2) is 3 steps (1.5s).
    assert matrix[("player_1", "storage_1")] == pytest.approx(1.5)
    # storage_1 (2,1) to oven_1 (4,1) detours around chopping_1 (3,1): 4 steps -> 2.0s
    assert matrix[("storage_1", "oven_1")] == pytest.approx(2.0)
    assert math.isfinite(matrix[("oven_1", "delivery_1")])
