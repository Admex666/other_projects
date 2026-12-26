"""Configurable stochastic and structural failure model for kitchen simulation."""

from __future__ import annotations

from enum import StrEnum

import numpy as np
from pydantic import BaseModel, Field

from overcooked_optimizer.models.config import ErrorSpec, MechanicsConfig, SimulationConfig
from overcooked_optimizer.models.task import ActionType


class FailureType(StrEnum):
    """All operational and stochastic failure types modeled in Section 10.1."""

    WRONG_INGREDIENT = "wrong_ingredient"
    WRONG_DROP = "wrong_drop"
    MOVEMENT_COLLISION = "movement_collision"
    FAILED_INTERACTION = "failed_interaction"
    STATION_WAITING = "station_waiting"
    MISSED_DEADLINE = "missed_deadline"
    OVERCOOKING = "overcooking"
    REWORK = "rework"


class ErrorDefinition(BaseModel):
    """Canonical parameter specification for a single simulation failure mode."""

    error_type: FailureType
    probability: float = Field(default=0.0, ge=0.0, le=1.0)
    recovery_time: float = Field(default=0.0, ge=0.0)
    requires_rework: bool = False
    ingredient_loss: bool = False
    affects_order: bool = True
    consequence: str = ""


class SampledFailure(BaseModel):
    """Realized failure event sampled or triggered during a task execution."""

    error_type: FailureType
    recovery_time: float = Field(default=0.0, ge=0.0)
    requires_rework: bool = False
    ingredient_loss: bool = False
    rework_time: float = Field(default=0.0, ge=0.0)
    consequence: str = ""


_INGREDIENT_ACTIONS: frozenset[str] = frozenset(
    {
        ActionType.PREPARE.value,
        ActionType.CHOP.value,
        ActionType.ASSEMBLE.value,
        ActionType.PICKUP.value,
    }
)

_DROP_ACTIONS: frozenset[str] = frozenset(
    {
        ActionType.DROP.value,
        ActionType.ASSEMBLE.value,
        ActionType.START_COOK.value,
        ActionType.COOK.value,
        ActionType.DELIVER.value,
    }
)

_DEFAULT_CONSEQUENCES: dict[FailureType, str] = {
    FailureType.WRONG_INGREDIENT: "Wrong ingredient selected; discard item and rework task.",
    FailureType.WRONG_DROP: "Item dropped on wrong tile; retrieve and reposition item.",
    FailureType.MOVEMENT_COLLISION: "Player path collision; brief navigation recovery delay.",
    FailureType.FAILED_INTERACTION: "Station interaction missed; retry station activation.",
    FailureType.STATION_WAITING: "Station occupied at capacity; player waits in resource queue.",
    FailureType.MISSED_DEADLINE: "Order finished past deadline or outside simulation horizon.",
    FailureType.OVERCOOKING: "Dish overcooked/burned in oven; clean oven and rework dish.",
    FailureType.REWORK: "Task processing repeated due to prior failure.",
}


def _build_error_definitions(mechanics: MechanicsConfig) -> dict[FailureType, ErrorDefinition]:
    """Assemble ErrorDefinition catalog from MechanicsConfig with legacy fallbacks."""
    legacy_probs: dict[FailureType, float] = {
        FailureType.WRONG_DROP: mechanics.error_model.wrong_drop_probability,
        FailureType.MOVEMENT_COLLISION: mechanics.error_model.movement_collision_probability,
        FailureType.WRONG_INGREDIENT: mechanics.error_model.wrong_ingredient_probability,
        FailureType.FAILED_INTERACTION: mechanics.error_model.failed_interaction_probability,
    }
    default_recovery: dict[FailureType, float] = {
        FailureType.WRONG_INGREDIENT: 5.0,
        FailureType.WRONG_DROP: 2.0,
        FailureType.MOVEMENT_COLLISION: 1.0,
        FailureType.FAILED_INTERACTION: 1.5,
        FailureType.OVERCOOKING: 15.0,
    }

    definitions: dict[FailureType, ErrorDefinition] = {}
    for ftype in FailureType:
        spec: ErrorSpec | None = mechanics.errors.get(ftype.value)
        if spec is not None:
            definitions[ftype] = ErrorDefinition(
                error_type=ftype,
                probability=spec.probability,
                recovery_time=spec.recovery_time,
                requires_rework=spec.requires_rework,
                ingredient_loss=spec.ingredient_loss,
                affects_order=True,
                consequence=_DEFAULT_CONSEQUENCES[ftype],
            )
        elif ftype in legacy_probs:
            is_rework = ftype == FailureType.WRONG_INGREDIENT
            definitions[ftype] = ErrorDefinition(
                error_type=ftype,
                probability=legacy_probs[ftype],
                recovery_time=default_recovery[ftype],
                requires_rework=is_rework,
                ingredient_loss=is_rework,
                affects_order=True,
                consequence=_DEFAULT_CONSEQUENCES[ftype],
            )
        elif ftype == FailureType.OVERCOOKING:
            definitions[ftype] = ErrorDefinition(
                error_type=ftype,
                probability=0.0,
                recovery_time=mechanics.cooking.burning_duration,
                requires_rework=True,
                ingredient_loss=True,
                affects_order=True,
                consequence=_DEFAULT_CONSEQUENCES[ftype],
            )
        else:
            definitions[ftype] = ErrorDefinition(
                error_type=ftype,
                probability=0.0,
                recovery_time=0.0,
                requires_rework=(ftype == FailureType.REWORK),
                ingredient_loss=False,
                affects_order=True,
                consequence=_DEFAULT_CONSEQUENCES[ftype],
            )

    return definitions


class FailureModel:
    """Deterministic RNG-backed failure sampler built from mechanics & simulation config."""

    def __init__(
        self,
        mechanics: MechanicsConfig,
        sim_config: SimulationConfig,
        seed: int | None = None,
        enable_errors: bool | None = None,
        error_rate_multiplier: float | None = None,
    ) -> None:
        self.mechanics = mechanics
        self.seed = int(seed if seed is not None else sim_config.seed)
        self.multiplier = float(
            error_rate_multiplier
            if error_rate_multiplier is not None
            else sim_config.error_rate_multiplier
        )
        if self.multiplier < 0.0:
            raise ValueError(f"error_rate_multiplier must be >= 0, got {self.multiplier}.")

        requested_enable = (
            bool(enable_errors) if enable_errors is not None else bool(sim_config.enable_errors)
        )
        self.enabled: bool = bool(
            mechanics.error_model.enabled and requested_enable and self.multiplier > 0.0
        )
        self.rng = np.random.Generator(np.random.PCG64(self.seed))
        self.definitions: dict[FailureType, ErrorDefinition] = _build_error_definitions(mechanics)

    def effective_probability(self, error_type: FailureType) -> float:
        """Return scaled failure probability in [0.0, 1.0], or 0.0 when disabled."""
        if not self.enabled:
            return 0.0
        defn = self.definitions[error_type]
        return float(min(1.0, max(0.0, defn.probability * self.multiplier)))

    def _sample_single(
        self,
        error_type: FailureType,
        rework_base_duration: float = 0.0,
    ) -> SampledFailure | None:
        """Sample a single stochastic error event using the seeded PCG64 generator."""
        prob = self.effective_probability(error_type)
        if prob <= 0.0:
            return None
        if float(self.rng.random()) >= prob:
            return None
        return self._realize_failure(error_type, rework_base_duration=rework_base_duration)

    def _realize_failure(
        self,
        error_type: FailureType,
        rework_base_duration: float = 0.0,
    ) -> SampledFailure:
        """Construct a realized SampledFailure including rework duration if required."""
        defn = self.definitions[error_type]
        rework_time = 0.0
        if defn.requires_rework:
            extra_ingredient_time = (
                self.mechanics.interaction.pickup_time if defn.ingredient_loss else 0.0
            )
            rework_time = max(0.0, rework_base_duration + extra_ingredient_time)
        return SampledFailure(
            error_type=error_type,
            recovery_time=defn.recovery_time,
            requires_rework=defn.requires_rework,
            ingredient_loss=defn.ingredient_loss,
            rework_time=rework_time,
            consequence=defn.consequence,
        )

    def sample_travel_failures(self, travel_time: float) -> list[SampledFailure]:
        """Sample movement collisions during travel when travel_time > 0."""
        if not self.enabled or travel_time <= 0.0:
            return []
        sampled = self._sample_single(FailureType.MOVEMENT_COLLISION)
        return [sampled] if sampled is not None else []

    def sample_interaction_failures(
        self,
        action_type: str,
        has_station: bool,
        processing_time: float,
        is_unattended: bool = False,
    ) -> list[SampledFailure]:
        """Sample interaction, ingredient, and drop errors for a station/manual task."""
        if not self.enabled:
            return []

        failures: list[SampledFailure] = []
        if has_station:
            failed_int = self._sample_single(FailureType.FAILED_INTERACTION)
            if failed_int is not None:
                failures.append(failed_int)

        if not is_unattended and action_type in _INGREDIENT_ACTIONS:
            wrong_ing = self._sample_single(
                FailureType.WRONG_INGREDIENT,
                rework_base_duration=processing_time,
            )
            if wrong_ing is not None:
                failures.append(wrong_ing)

        if action_type in _DROP_ACTIONS:
            wrong_drop = self._sample_single(FailureType.WRONG_DROP)
            if wrong_drop is not None:
                failures.append(wrong_drop)

        return failures

    def sample_cooking_failures(
        self,
        cook_duration: float,
        station_wait_time: float = 0.0,
    ) -> list[SampledFailure]:
        """Check deterministic burn threshold and sample probabilistic overcooking."""
        burn_threshold = self.mechanics.cooking.burn_threshold
        if cook_duration + station_wait_time > burn_threshold:
            return [
                self._realize_failure(
                    FailureType.OVERCOOKING,
                    rework_base_duration=cook_duration,
                )
            ]

        if not self.enabled:
            return []

        sampled = self._sample_single(
            FailureType.OVERCOOKING,
            rework_base_duration=cook_duration,
        )
        return [sampled] if sampled is not None else []
