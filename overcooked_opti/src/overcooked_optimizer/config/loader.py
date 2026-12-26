"""YAML configuration loader and deterministic config hash calculator."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import yaml

from overcooked_optimizer.config.validator import (
    ConfigurationError,
    build_and_validate_kitchen_map,
    validate_configuration,
)
from overcooked_optimizer.models.config import (
    AppConfig,
    MechanicsConfig,
    ScenarioConfig,
    SimulationConfig,
)
from overcooked_optimizer.models.map import MapConfig
from overcooked_optimizer.models.order import OrderSpec
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.recipe import RecipeSpec

REQUIRED_CONFIG_FILES = (
    "scenario.yaml",
    "map.yaml",
    "recipes.yaml",
    "players.yaml",
    "mechanics.yaml",
    "orders.yaml",
    "simulation.yaml",
)


def _read_yaml(path: Path) -> dict[str, Any]:
    """Load a YAML file and ensure its top-level structure is a mapping."""
    if not path.is_file():
        raise ConfigurationError(f"Missing required configuration file: '{path}'.")
    with path.open("r", encoding="utf-8") as handle:
        data = yaml.safe_load(handle)
    if not isinstance(data, dict):
        raise ConfigurationError(f"Configuration file '{path}' must contain a YAML mapping.")
    return data


def _require_section(data: dict[str, Any], key: str, filename: str) -> Any:
    """Extract a required top-level key from a parsed YAML document."""
    if key not in data:
        raise ConfigurationError(f"Configuration file '{filename}' missing top-level key '{key}'.")
    return data[key]


def compute_config_hash(raw_payload: dict[str, Any]) -> str:
    """Compute a deterministic SHA-256 hex digest for the parsed configuration payload."""
    canonical = json.dumps(raw_payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def load_configuration(config_dir: str | Path) -> AppConfig:
    """Load, parse, validate, and hash all 7 YAML configuration files from config_dir."""
    base_dir = Path(config_dir)
    if not base_dir.is_dir():
        raise ConfigurationError(f"Configuration directory does not exist: '{base_dir}'.")

    raw_docs: dict[str, dict[str, Any]] = {
        filename: _read_yaml(base_dir / filename) for filename in REQUIRED_CONFIG_FILES
    }

    scenario_data = _require_section(raw_docs["scenario.yaml"], "scenario", "scenario.yaml")
    map_data = _require_section(raw_docs["map.yaml"], "map", "map.yaml")
    recipes_data = _require_section(raw_docs["recipes.yaml"], "recipes", "recipes.yaml")
    players_data = _require_section(raw_docs["players.yaml"], "players", "players.yaml")
    mechanics_data = _require_section(raw_docs["mechanics.yaml"], "mechanics", "mechanics.yaml")
    orders_data = _require_section(raw_docs["orders.yaml"], "orders", "orders.yaml")
    simulation_data = _require_section(raw_docs["simulation.yaml"], "simulation", "simulation.yaml")

    scenario = ScenarioConfig.model_validate(scenario_data)
    map_config = MapConfig.model_validate(map_data)
    kitchen_map = build_and_validate_kitchen_map(map_config)

    if not isinstance(recipes_data, dict):
        raise ConfigurationError(
            "'recipes.yaml' -> 'recipes' must be a mapping of recipe_id to spec."
        )
    recipes = {
        recipe_id: RecipeSpec.model_validate({"id": recipe_id, **recipe_spec})
        for recipe_id, recipe_spec in recipes_data.items()
    }

    players = [PlayerConfig.model_validate(item) for item in players_data]
    mechanics = MechanicsConfig.model_validate(mechanics_data)
    orders = [OrderSpec.model_validate(item) for item in orders_data]
    simulation = SimulationConfig.model_validate(simulation_data)

    config_hash = compute_config_hash(raw_docs)

    app_config = AppConfig(
        scenario=scenario,
        map_config=map_config,
        kitchen_map=kitchen_map,
        recipes=recipes,
        players=players,
        mechanics=mechanics,
        orders=orders,
        simulation=simulation,
        config_hash=config_hash,
    )
    validate_configuration(app_config)
    return app_config
