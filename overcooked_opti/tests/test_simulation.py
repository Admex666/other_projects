"""Tests for Phase 4 SimPy discrete-event simulation and Monte Carlo engine."""

from __future__ import annotations

from pathlib import Path

import pytest

from overcooked_optimizer.config import load_configuration
from overcooked_optimizer.map_engine import build_navigation_graph
from overcooked_optimizer.models import ScheduledTask, ScheduleResult
from overcooked_optimizer.optimization import ObjectiveMode, optimize_schedule
from overcooked_optimizer.production import build_dependency_graph, generate_tasks
from overcooked_optimizer.scheduling import generate_baseline_schedules
from overcooked_optimizer.simulation import (
    FailureModel,
    FailureType,
    MonteCarloResult,
    SimulationRunResult,
    run_monte_carlo,
    run_simulation,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = PROJECT_ROOT / "config"


def _build_all_three_strategies():
    """Helper to load config and produce [naive, role_based, optimized] schedules."""
    cfg = load_configuration(CONFIG_DIR)
    nav_graph = build_navigation_graph(cfg.kitchen_map, tile_size=cfg.mechanics.movement.tile_size)
    tasks = generate_tasks(
        orders=cfg.orders,
        recipes=cfg.recipes,
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
    )
    dep_graph = build_dependency_graph(
        tasks,
        kitchen_map=cfg.kitchen_map,
        recipes=cfg.recipes,
        orders=cfg.orders,
    )
    tasks_by_id = {t.id: t for t in tasks}
    baselines = generate_baseline_schedules(
        tasks=tasks,
        graph=dep_graph,
        players=cfg.players,
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
        map_graph=nav_graph,
        time_horizon=cfg.scenario.time_horizon,
    )
    optimized = optimize_schedule(
        tasks=tasks,
        graph=dep_graph,
        players=cfg.players,
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
        objective_mode=ObjectiveMode.MAKESPAN,
        time_horizon=cfg.scenario.time_horizon,
        time_limit_seconds=5.0,
        map_graph=nav_graph,
    )
    return cfg, tasks_by_id, [*baselines, optimized]


def test_zero_error_parity_across_all_three_strategies() -> None:
    """Zero-error SimPy matches ScheduleResult makespan and every task end_time within tolerance."""
    cfg, tasks_by_id, strategies = _build_all_three_strategies()
    tol = cfg.simulation.timing_tolerance_seconds

    for disable_kwargs in (
        {"enable_errors": False},
        {"enable_errors": True, "error_rate_multiplier": 0.0},
    ):
        for sched in strategies:
            sim_res = run_simulation(
                schedule=sched,
                config=cfg,
                seed=42,
                tasks_by_id=tasks_by_id,
                **disable_kwargs,
            )
            assert sim_res.error_count == 0
            assert sim_res.rework_count == 0
            assert sim_res.total_recovery_time == pytest.approx(0.0)
            assert sim_res.total_station_wait_time == pytest.approx(0.0)
            assert sim_res.errors_by_type == {}
            assert sim_res.orders_completed == len(cfg.orders)
            assert sim_res.orders_missed == 0
            assert sim_res.all_orders_completed is True
            assert sim_res.target_score_achieved is True
            assert sim_res.score == pytest.approx(360.0)

            assert abs(sim_res.makespan - sched.makespan) <= tol
            assert abs(sim_res.total_travel_time - sched.total_travel_time) <= tol
            assert abs(sim_res.total_player_idle_time - sched.total_idle_time) <= tol

            planned_by_id = {st.task_id: st for st in sched.scheduled_tasks}
            exec_by_id = {et.task_id: et for et in sim_res.executed_tasks}
            assert set(exec_by_id.keys()) == set(planned_by_id.keys())

            for tid, planned in planned_by_id.items():
                executed = exec_by_id[tid]
                assert abs(executed.actual_start_time - planned.start_time) <= tol
                assert abs(executed.actual_end_time - planned.end_time) <= tol

            # Station capacity never exceeded
            for obj in cfg.kitchen_map.objects:
                assert sim_res.max_station_occupancy[obj.id] <= obj.capacity


def test_simulation_determinism_same_seed() -> None:
    """Identical seeds yield bit-for-bit identical SimulationRunResult and MonteCarloResult."""
    cfg, tasks_by_id, strategies = _build_all_three_strategies()
    optimized = strategies[-1]

    run_a = run_simulation(
        schedule=optimized,
        config=cfg,
        seed=1234,
        tasks_by_id=tasks_by_id,
        enable_errors=True,
        error_rate_multiplier=5.0,
    )
    run_b = run_simulation(
        schedule=optimized,
        config=cfg,
        seed=1234,
        tasks_by_id=tasks_by_id,
        enable_errors=True,
        error_rate_multiplier=5.0,
    )
    assert isinstance(run_a, SimulationRunResult)
    assert run_a.model_dump() == run_b.model_dump()

    mc_a = run_monte_carlo(
        strategies=strategies,
        config=cfg,
        replications=25,
        seed=99,
        tasks_by_id=tasks_by_id,
        error_rate_multiplier=3.0,
    )
    mc_b = run_monte_carlo(
        strategies=strategies,
        config=cfg,
        replications=25,
        seed=99,
        tasks_by_id=tasks_by_id,
        error_rate_multiplier=3.0,
    )
    assert isinstance(mc_a, MonteCarloResult)
    assert mc_a.model_dump() == mc_b.model_dump()


def test_error_injection_increases_recovery_and_reduces_score() -> None:
    """With errors enabled and amplified, errors/rework occur and degrade score & makespan."""
    cfg, tasks_by_id, strategies = _build_all_three_strategies()
    optimized = strategies[-1]

    baseline = run_simulation(
        schedule=optimized,
        config=cfg,
        seed=42,
        tasks_by_id=tasks_by_id,
        enable_errors=False,
    )
    mc_noisy = run_monte_carlo(
        strategies=[optimized],
        config=cfg,
        replications=120,
        seed=42,
        tasks_by_id=tasks_by_id,
        enable_errors=True,
        error_rate_multiplier=10.0,
    )
    summary = mc_noisy.summaries[0]
    assert summary.mean_errors > 0.0
    assert summary.mean_recovery_time > 0.0
    assert summary.mean_makespan > baseline.makespan
    assert summary.mean_score < baseline.score
    assert any(run.rework_count > 0 for run in summary.runs)

    # All observed error runs must still respect station capacities
    for run in summary.runs:
        for obj in cfg.kitchen_map.objects:
            assert run.max_station_occupancy[obj.id] <= obj.capacity


def test_failure_model_supports_all_section_10_1_error_types() -> None:
    """FailureModel defines all 8 Section 10.1 failure types and triggers structural failures."""
    cfg = load_configuration(CONFIG_DIR)
    fm = FailureModel(mechanics=cfg.mechanics, sim_config=cfg.simulation, seed=42)
    for ftype in FailureType:
        assert ftype in fm.definitions

    # Deterministic station_waiting + missed_deadline + overcooking + rework in SimPy
    # Two players simultaneously request chopping_1 (cap=1) at t=0, plus 25s cook (>20s burn)
    synthetic_tasks = [
        ScheduledTask(
            task_id="t_chop_1",
            order_id="order_001",
            operation="chop_tomato",
            assigned_player="player_1",
            assigned_station="chopping_1",
            travel_time=0.0,
            interaction_time=0.0,
            processing_time=10.0,
            start_time=0.0,
            end_time=10.0,
        ),
        ScheduledTask(
            task_id="t_chop_2",
            order_id="order_002",
            operation="chop_cheese",
            assigned_player="player_2",
            assigned_station="chopping_1",
            travel_time=0.0,
            interaction_time=0.0,
            processing_time=10.0,
            start_time=0.0,
            end_time=10.0,
        ),
        ScheduledTask(
            task_id="t_cook_burn",
            order_id="order_001",
            operation="cook_pizza",
            assigned_player="player_1",
            assigned_station="oven_1",
            travel_time=0.0,
            interaction_time=0.5,
            processing_time=25.0,  # exceeds burn_threshold=20.0s
            start_time=10.0,
            end_time=35.5,
        ),
        ScheduledTask(
            task_id="t_late_deliver",
            order_id="order_003",
            operation="deliver_pizza",
            assigned_player="player_2",
            assigned_station="delivery_1",
            travel_time=0.0,
            interaction_time=0.0,
            processing_time=110.0,
            start_time=20.0,
            end_time=130.0,  # exceeds horizon=120.0s
        ),
    ]
    sched = ScheduleResult(
        strategy_name="synthetic_stress",
        makespan=130.0,
        scheduled_tasks=synthetic_tasks,
        solver_status="FEASIBLE",
    )

    # Run with stochastic errors enabled (multiplier=0.0001) or disabled for structural checks
    res = run_simulation(
        schedule=sched,
        config=cfg,
        seed=7,
        tasks_by_id={},
        enable_errors=True,
        error_rate_multiplier=1e-9,
    )
    # Station capacity of chopping_1 is 1 -> second player waited 10.0s in queue!
    assert res.max_station_occupancy["chopping_1"] == 1
    assert res.station_max_queue["chopping_1"] >= 1
    assert res.total_station_wait_time == pytest.approx(10.0)
    assert res.errors_by_type.get(FailureType.STATION_WAITING.value, 0) >= 1

    # Cook duration 25s > 20s burn_threshold -> overcooking + rework + burn_penalty
    assert res.errors_by_type.get(FailureType.OVERCOOKING.value, 0) >= 1
    assert res.errors_by_type.get(FailureType.REWORK.value, 0) >= 1
    assert res.rework_count >= 1
    assert res.order_records[0].burn_count == 1

    # Order 3 ends at 130.0s > 120.0s -> missed order penalty and missed_deadline logged
    assert res.orders_missed >= 1
    assert res.errors_by_type.get(FailureType.MISSED_DEADLINE.value, 0) >= 1


def test_monte_carlo_500_replications_summary_metrics() -> None:
    """Default 500-replication Monte Carlo produces valid summary statistics across 3 strategies."""
    cfg, tasks_by_id, strategies = _build_all_three_strategies()
    mc = run_monte_carlo(
        strategies=strategies,
        config=cfg,
        tasks_by_id=tasks_by_id,
    )

    assert mc.replications == 500
    assert mc.base_seed == cfg.simulation.seed
    assert len(mc.summaries) == 3
    assert mc.best_strategy in {"naive", "role_based", "optimized"}

    for summary in mc.summaries:
        assert summary.replications == 500
        assert len(summary.runs) == 500
        assert summary.runs[0].seed == mc.base_seed
        assert summary.runs[-1].seed == mc.base_seed + 499
        assert summary.std_score >= 0.0
        assert summary.p05_score <= summary.median_score <= summary.p95_score
        assert 0.0 <= summary.all_orders_completion_probability <= 1.0
        assert 0.0 <= summary.target_score_probability <= 1.0
        assert summary.mean_makespan > 0.0
        assert summary.mean_errors >= 0.0
        assert summary.mean_recovery_time >= 0.0
        assert summary.mean_idle_time >= 0.0
        assert summary.mean_travel_time >= 0.0
        assert summary.mean_station_wait_time >= 0.0


def test_simulation_edge_cases() -> None:
    """Empty schedules and invalid Monte Carlo parameters are handled cleanly."""
    cfg = load_configuration(CONFIG_DIR)
    empty_sched = ScheduleResult(
        strategy_name="empty",
        makespan=0.0,
        scheduled_tasks=[],
        solver_status="OPTIMAL",
    )
    res = run_simulation(schedule=empty_sched, config=cfg, enable_errors=False)
    assert res.makespan == 0.0
    assert res.orders_completed == 0
    assert res.orders_missed == len(cfg.orders)

    with pytest.raises(ValueError, match="replications"):
        run_monte_carlo(strategies=[empty_sched], config=cfg, replications=0)

    with pytest.raises(ValueError, match="error_rate_multiplier"):
        run_monte_carlo(strategies=[empty_sched], config=cfg, error_rate_multiplier=-1.0)
