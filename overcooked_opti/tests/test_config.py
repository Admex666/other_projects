"""Tests for Phase 1 configuration loading, Pydantic models, and map validation."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest
import yaml

from overcooked_optimizer.config import ConfigurationError, load_configuration
from overcooked_optimizer.models import TileType

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = PROJECT_ROOT / "config"


def _copy_config_to_tmp(tmp_path: Path) -> Path:
    dest = tmp_path / "config"
    shutil.copytree(CONFIG_DIR, dest)
    return dest


def test_load_configuration_succeeds() -> None:
    """Default synthetic pizza_kitchen_01 YAML files load and validate cleanly."""
    app_config = load_configuration(CONFIG_DIR)

    assert app_config.scenario.id == "pizza_kitchen_01"
    assert app_config.scenario.time_horizon == 120.0
    assert app_config.kitchen_map.width == 9
    assert app_config.kitchen_map.height == 7
    assert len(app_config.kitchen_map.tiles) == 7
    assert all(len(row) == 9 for row in app_config.kitchen_map.tiles)
    assert app_config.kitchen_map.tile_at(1, 1) == TileType.INGREDIENT_STORAGE
    assert app_config.kitchen_map.tile_at(3, 1) == TileType.CHOPPING_BOARD
    assert app_config.kitchen_map.tile_at(5, 1) == TileType.OVEN
    assert app_config.kitchen_map.tile_at(1, 3) == TileType.PLATE_STORAGE
    assert app_config.kitchen_map.tile_at(3, 3) == TileType.ASSEMBLY_COUNTER
    assert app_config.kitchen_map.tile_at(7, 3) == TileType.DELIVERY
    assert app_config.kitchen_map.tile_at(1, 5) == TileType.SINK
    assert app_config.kitchen_map.is_walkable(2, 4)
    assert not app_config.kitchen_map.is_walkable(0, 0)

    assert "pizza" in app_config.recipes
    pizza = app_config.recipes["pizza"]
    assert len(pizza.operations) == 6
    assert ("assemble_pizza", "cook_pizza") in pizza.dependency_edges

    assert len(app_config.players) == 2
    assert len(app_config.orders) == 3
    assert app_config.simulation.replications == 500
    assert app_config.simulation.seed == 42
    assert len(app_config.config_hash) == 64


def test_config_hash_is_deterministic() -> None:
    """Loading the same configuration twice yields the exact same SHA-256 hash."""
    cfg_a = load_configuration(CONFIG_DIR)
    cfg_b = load_configuration(CONFIG_DIR)
    assert cfg_a.config_hash == cfg_b.config_hash


def test_rejects_invalid_map_row_width(tmp_path: Path) -> None:
    """Map rows not matching configured width are rejected cleanly."""
    cfg_dir = _copy_config_to_tmp(tmp_path)
    map_path = cfg_dir / "map.yaml"
    data = yaml.safe_load(map_path.read_text(encoding="utf-8"))
    data["map"]["tiles"][1] = "#S.C.O.#"  # width 8 instead of 9
    map_path.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="width mismatch"):
        load_configuration(cfg_dir)


def test_rejects_invalid_map_height(tmp_path: Path) -> None:
    """Map tile row count not matching configured height is rejected."""
    cfg_dir = _copy_config_to_tmp(tmp_path)
    map_path = cfg_dir / "map.yaml"
    data = yaml.safe_load(map_path.read_text(encoding="utf-8"))
    data["map"]["tiles"].pop()
    map_path.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="height mismatch"):
        load_configuration(cfg_dir)


def test_rejects_out_of_bounds_object_coordinates(tmp_path: Path) -> None:
    """Objects placed outside the grid bounds are rejected."""
    cfg_dir = _copy_config_to_tmp(tmp_path)
    map_path = cfg_dir / "map.yaml"
    data = yaml.safe_load(map_path.read_text(encoding="utf-8"))
    data["map"]["objects"][0]["position"] = [99, 1]
    map_path.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="out of bounds"):
        load_configuration(cfg_dir)


def test_rejects_object_tile_mismatch(tmp_path: Path) -> None:
    """Object type not matching the character at its coordinates is rejected."""
    cfg_dir = _copy_config_to_tmp(tmp_path)
    map_path = cfg_dir / "map.yaml"
    data = yaml.safe_load(map_path.read_text(encoding="utf-8"))
    # (2, 1) is '.' (floor), not ingredient_storage
    data["map"]["objects"][0]["position"] = [2, 1]
    map_path.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="maps to 'floor'"):
        load_configuration(cfg_dir)


def test_rejects_player_starting_on_wall(tmp_path: Path) -> None:
    """Players cannot start on non-walkable wall or station tiles."""
    cfg_dir = _copy_config_to_tmp(tmp_path)
    players_path = cfg_dir / "players.yaml"
    data = yaml.safe_load(players_path.read_text(encoding="utf-8"))
    data["players"][0]["start_position"] = [0, 0]
    players_path.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="non-walkable"):
        load_configuration(cfg_dir)


def test_rejects_unreachable_station(tmp_path: Path) -> None:
    """Walled-off stations with no reachable adjacent floor tile are rejected."""
    cfg_dir = _copy_config_to_tmp(tmp_path)
    map_path = cfg_dir / "map.yaml"
    data = yaml.safe_load(map_path.read_text(encoding="utf-8"))
    # Wall off sink at (1, 5) by blocking (1, 4) and (2, 5), leaving player_1 at (2, 4) open
    data["map"]["tiles"][4] = "##......#"
    data["map"]["tiles"][5] = "#W#.....#"
    map_path.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="no reachable adjacent floor tile"):
        load_configuration(cfg_dir)


def test_rejects_cyclic_recipe_dependencies(tmp_path: Path) -> None:
    """Recipes with cyclic operation dependencies are rejected."""
    cfg_dir = _copy_config_to_tmp(tmp_path)
    recipes_path = cfg_dir / "recipes.yaml"
    data = yaml.safe_load(recipes_path.read_text(encoding="utf-8"))
    data["recipes"]["pizza"]["operations"][0]["requires"].append("deliver_pizza")
    recipes_path.write_text(yaml.safe_dump(data), encoding="utf-8")

    with pytest.raises(ConfigurationError, match="cyclic dependency"):
        load_configuration(cfg_dir)
