"""Monte Carlo simulation runner and statistical aggregation across strategies."""

from __future__ import annotations

import numpy as np
from pydantic import BaseModel, Field

from overcooked_optimizer.models.config import AppConfig
from overcooked_optimizer.models.task import ScheduleResult, Task
from overcooked_optimizer.simulation.environment import _resolve_tasks_lookup, run_simulation
from overcooked_optimizer.simulation.events import SimulationRunResult


class StrategyMonteCarloSummary(BaseModel):
    """Aggregated Monte Carlo performance metrics for a single scheduling strategy."""

    strategy_name: str
    replications: int = Field(ge=1)
    base_seed: int
    mean_score: float
    median_score: float
    std_score: float = Field(ge=0.0)
    p05_score: float
    p95_score: float
    mean_makespan: float = Field(ge=0.0)
    all_orders_completion_probability: float = Field(ge=0.0, le=1.0)
    target_score_probability: float = Field(ge=0.0, le=1.0)
    mean_errors: float = Field(ge=0.0)
    mean_recovery_time: float = Field(ge=0.0)
    mean_idle_time: float = Field(ge=0.0)
    mean_travel_time: float = Field(ge=0.0)
    mean_station_wait_time: float = Field(ge=0.0)
    runs: list[SimulationRunResult] = Field(default_factory=list)


class MonteCarloResult(BaseModel):
    """Complete multi-strategy Monte Carlo comparison result."""

    replications: int = Field(ge=1)
    base_seed: int
    enable_errors: bool
    error_rate_multiplier: float = Field(ge=0.0)
    best_strategy: str = ""
    summaries: list[StrategyMonteCarloSummary] = Field(default_factory=list)


def _summarize_strategy_runs(
    strategy_name: str,
    base_seed: int,
    runs: list[SimulationRunResult],
) -> StrategyMonteCarloSummary:
    """Compute distribution statistics for a list of SimulationRunResults."""
    scores = np.array([r.score for r in runs], dtype=np.float64)
    makespans = np.array([r.makespan for r in runs], dtype=np.float64)
    all_completed = np.array(
        [1.0 if r.all_orders_completed else 0.0 for r in runs], dtype=np.float64
    )
    target_achieved = np.array(
        [1.0 if r.target_score_achieved else 0.0 for r in runs], dtype=np.float64
    )
    errors = np.array([r.error_count for r in runs], dtype=np.float64)
    recovery_times = np.array([r.total_recovery_time for r in runs], dtype=np.float64)
    idle_times = np.array([r.total_player_idle_time for r in runs], dtype=np.float64)
    travel_times = np.array([r.total_travel_time for r in runs], dtype=np.float64)
    station_waits = np.array([r.total_station_wait_time for r in runs], dtype=np.float64)

    return StrategyMonteCarloSummary(
        strategy_name=strategy_name,
        replications=len(runs),
        base_seed=base_seed,
        mean_score=float(np.mean(scores)),
        median_score=float(np.median(scores)),
        std_score=float(np.std(scores, ddof=0)),
        p05_score=float(np.percentile(scores, 5)),
        p95_score=float(np.percentile(scores, 95)),
        mean_makespan=float(np.mean(makespans)),
        all_orders_completion_probability=float(np.mean(all_completed)),
        target_score_probability=float(np.mean(target_achieved)),
        mean_errors=float(np.mean(errors)),
        mean_recovery_time=float(np.mean(recovery_times)),
        mean_idle_time=float(np.mean(idle_times)),
        mean_travel_time=float(np.mean(travel_times)),
        mean_station_wait_time=float(np.mean(station_waits)),
        runs=runs,
    )


def run_monte_carlo(
    strategies: list[ScheduleResult],
    config: AppConfig,
    replications: int | None = None,
    seed: int | None = None,
    tasks_by_id: dict[str, Task] | None = None,
    error_rate_multiplier: float | None = None,
    enable_errors: bool | None = None,
) -> MonteCarloResult:
    """Run paired Monte Carlo SimPy replications across all provided scheduling strategies."""
    n_reps = int(replications if replications is not None else config.simulation.replications)
    if n_reps < 1:
        raise ValueError(f"replications must be >= 1, got {n_reps}.")

    base_seed = int(seed if seed is not None else config.simulation.seed)
    eff_enable = bool(
        enable_errors if enable_errors is not None else config.simulation.enable_errors
    )
    eff_multiplier = float(
        error_rate_multiplier
        if error_rate_multiplier is not None
        else config.simulation.error_rate_multiplier
    )
    if eff_multiplier < 0.0:
        raise ValueError(f"error_rate_multiplier must be >= 0, got {eff_multiplier}.")

    resolved_tasks = _resolve_tasks_lookup(config, tasks_by_id)
    summaries: list[StrategyMonteCarloSummary] = []

    for schedule in strategies:
        runs: list[SimulationRunResult] = [
            run_simulation(
                schedule=schedule,
                config=config,
                seed=base_seed + rep_idx,
                tasks_by_id=resolved_tasks,
                error_rate_multiplier=eff_multiplier,
                enable_errors=eff_enable,
            )
            for rep_idx in range(n_reps)
        ]
        summaries.append(
            _summarize_strategy_runs(
                strategy_name=schedule.strategy_name,
                base_seed=base_seed,
                runs=runs,
            )
        )

    best_strategy = ""
    if summaries:
        best = max(
            summaries,
            key=lambda s: (
                s.mean_score,
                s.all_orders_completion_probability,
                -s.mean_makespan,
                s.strategy_name,
            ),
        )
        best_strategy = best.strategy_name

    return MonteCarloResult(
        replications=n_reps,
        base_seed=base_seed,
        enable_errors=eff_enable,
        error_rate_multiplier=eff_multiplier,
        best_strategy=best_strategy,
        summaries=summaries,
    )
