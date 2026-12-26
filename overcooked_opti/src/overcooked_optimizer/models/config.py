"""Top-level configuration bundle models for scenario, mechanics, simulation, and AppConfig."""

from __future__ import annotations

from pydantic import BaseModel, Field

from overcooked_optimizer.models.map import KitchenMap, MapConfig, TileType
from overcooked_optimizer.models.order import OrderSpec
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.recipe import RecipeSpec


class ScoringConfig(BaseModel):
    """Scoring rules for completed, on-time, missed, or burned orders."""

    base_order_reward: float = Field(default=100.0, ge=0)
    on_time_bonus: float = Field(default=20.0, ge=0)
    missed_order_penalty: float = Field(default=50.0, ge=0)
    burn_penalty: float = Field(default=15.0, ge=0)


class ScenarioConfig(BaseModel):
    """Scenario metadata and global horizon settings."""

    id: str
    name: str
    description: str = ""
    time_horizon: float = Field(gt=0)
    player_count: int = Field(ge=1)
    plates_available: int = Field(default=2, ge=1)
    scoring: ScoringConfig = Field(default_factory=ScoringConfig)


class MovementMechanics(BaseModel):
    """Low-level movement mechanics parameters."""

    base_speed: float = Field(default=2.0, gt=0)
    tile_size: float = Field(default=1.0, gt=0)
    turn_penalty: float = Field(default=0.0, ge=0)
    interaction_range: int = Field(default=1, ge=1)


class InteractionMechanics(BaseModel):
    """Base durations for pickup, drop, and delivery interactions."""

    pickup_time: float = Field(default=0.5, ge=0)
    drop_time: float = Field(default=0.5, ge=0)
    delivery_time: float = Field(default=1.0, ge=0)


class ActionMechanic(BaseModel):
    """Execution rules for a specific kitchen action."""

    duration: float = Field(ge=0)
    interruptible: bool = True
    requires_player: bool = True
    requires_player_to_start: bool = False
    requires_station: TileType | None = None
    unattended: bool = False


class CookingMechanics(BaseModel):
    """Oven cooking and burn threshold rules."""

    burn_threshold: float = Field(default=20.0, gt=0)
    burning_duration: float = Field(default=5.0, ge=0)
    unattended_processing: bool = True


class ErrorModelConfig(BaseModel):
    """Global toggles and legacy probability parameters for error injection."""

    enabled: bool = True
    wrong_drop_probability: float = Field(default=0.03, ge=0, le=1)
    movement_collision_probability: float = Field(default=0.02, ge=0, le=1)
    wrong_ingredient_probability: float = Field(default=0.01, ge=0, le=1)
    failed_interaction_probability: float = Field(default=0.02, ge=0, le=1)


class ErrorSpec(BaseModel):
    """Detailed specification for an individual failure mode."""

    probability: float = Field(ge=0, le=1)
    recovery_time: float = Field(ge=0)
    requires_rework: bool = False
    ingredient_loss: bool = False


class MechanicsConfig(BaseModel):
    """Complete game mechanics and error specification loaded from mechanics.yaml."""

    movement: MovementMechanics = Field(default_factory=MovementMechanics)
    interaction: InteractionMechanics = Field(default_factory=InteractionMechanics)
    actions: dict[str, ActionMechanic] = Field(default_factory=dict)
    cooking: CookingMechanics = Field(default_factory=CookingMechanics)
    error_model: ErrorModelConfig = Field(default_factory=ErrorModelConfig)
    errors: dict[str, ErrorSpec] = Field(default_factory=dict)


class SimulationConfig(BaseModel):
    """Monte Carlo and discrete-event simulation parameters."""

    replications: int = Field(default=500, ge=1)
    seed: int = 42
    time_horizon: float = Field(default=120.0, gt=0)
    target_score: float = Field(default=250.0)
    error_rate_multiplier: float = Field(default=1.0, ge=0)
    enable_errors: bool = True
    timing_tolerance_seconds: float = Field(default=0.01, ge=0)


class AppConfig(BaseModel):
    """Validated configuration bundle for the entire optimizer pipeline."""

    scenario: ScenarioConfig
    map_config: MapConfig
    kitchen_map: KitchenMap
    recipes: dict[str, RecipeSpec]
    players: list[PlayerConfig]
    mechanics: MechanicsConfig
    orders: list[OrderSpec]
    simulation: SimulationConfig
    config_hash: str = ""
