"""Tests for Phase 3 scheduling and optimization engines."""

from __future__ import annotations

from pathlib import Path

import pytest

from overcooked_optimizer.config import load_configuration
from overcooked_optimizer.map_engine import (
    build_navigation_graph,
    detect_station_capacity_violations,
)
from overcooked_optimizer.models import ActionType, ScheduleResult
from overcooked_optimizer.optimization import (
    ObjectiveMode,
    ObjectiveWeights,
    compare_strategies,
    optimize_schedule,
)
from overcooked_optimizer.production import build_dependency_graph, generate_tasks
from overcooked_optimizer.scheduling import (
    TIME_SCALE,
    from_ms,
    generate_baseline_schedules,
    generate_naive_schedule,
    generate_role_based_schedule,
    to_ms,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = PROJECT_ROOT / "config"


def _assert_valid_schedule(
    schedule: ScheduleResult,
    tasks_by_id: dict,
    kitchen_map,
    time_horizon: float,
) -> None:
    """Assert DAG precedence, earliest_start, station capacity, player capacity, and cooking."""
    assert schedule.solver_status in ("OPTIMAL", "FEASIBLE")
    assert schedule.makespan <= time_horizon + 1e-6
    assert len(schedule.scheduled_tasks) == len(tasks_by_id)
    assert schedule.explanation

    scheduled_by_id = {st.task_id: st for st in schedule.scheduled_tasks}

    # 1. All prerequisites and arrival_time (earliest_start) respected
    for task_id, task in tasks_by_id.items():
        st = scheduled_by_id[task_id]
        assert st.start_time >= task.earliest_start - 1e-6
        assert st.route, f"Task '{task_id}' missing grid route."
        for prereq_id in task.prerequisites:
            prereq_st = scheduled_by_id[prereq_id]
            assert st.start_time >= prereq_st.end_time - 1e-6, (
                f"Precedence violated: {task_id} start {st.start_time:.3f}s "
                f"< {prereq_id} end {prereq_st.end_time:.3f}s"
            )

    # 2. Station capacity never exceeded
    station_violations = detect_station_capacity_violations(
        schedule.segments,
        kitchen_map,
        scheduled_tasks=schedule.scheduled_tasks,
    )
    assert station_violations == [], f"Station capacity violations: {station_violations}"

    # 3. Player capacity never exceeded (no overlapping active player segments)
    active_player_segs_by_player: dict[str, list] = {}
    for seg in schedule.segments:
        if seg.resource_type == "player" and seg.category != ActionType.WAIT.value:
            active_player_segs_by_player.setdefault(seg.resource_id, []).append(seg)

    for player_id, segs in active_player_segs_by_player.items():
        ordered = sorted(segs, key=lambda s: (s.start_time, s.end_time))
        for prev_seg, next_seg in zip(ordered, ordered[1:], strict=False):
            assert next_seg.start_time >= prev_seg.end_time - 1e-6, (
                f"Player '{player_id}' overlap: {prev_seg.label} "
                f"[{prev_seg.start_time}, {prev_seg.end_time}] vs "
                f"{next_seg.label} [{next_seg.start_time}, {next_seg.end_time}]"
            )

    # 4. Unattended cooking: player busy only for interaction_time, oven busy for interaction + 12s
    cook_tasks = [st for st in schedule.scheduled_tasks if st.operation == "cook_pizza"]
    assert len(cook_tasks) == 3
    for ct in cook_tasks:
        assert ct.interaction_time == pytest.approx(0.5)
        assert ct.processing_time == pytest.approx(12.0)

        player_cook_segs = [
            seg
            for seg in schedule.segments
            if seg.resource_type == "player" and seg.task_id == ct.task_id
        ]
        # Only move (optional) + start_cook, NEVER the 12s cook duration
        non_move_player_segs = [
            seg for seg in player_cook_segs if seg.category != ActionType.MOVE.value
        ]
        assert len(non_move_player_segs) == 1
        assert non_move_player_segs[0].category == ActionType.START_COOK.value
        assert (
            non_move_player_segs[0].end_time - non_move_player_segs[0].start_time
        ) == pytest.approx(ct.interaction_time)

        oven_segs = [
            seg
            for seg in schedule.segments
            if seg.resource_type == "station" and seg.task_id == ct.task_id
        ]
        oven_total = sum(seg.end_time - seg.start_time for seg in oven_segs)
        assert oven_total == pytest.approx(ct.interaction_time + 12.0)


def test_integer_time_scaling_helpers() -> None:
    """to_ms and from_ms convert seconds <-> milliseconds consistently."""
    assert TIME_SCALE == 1000
    assert to_ms(1.5) == 1500
    assert to_ms(12.0) == 12000
    assert from_ms(1500) == pytest.approx(1.5)
    assert from_ms(to_ms(0.5)) == pytest.approx(0.5)


def test_all_three_strategies_pizza_kitchen_01() -> None:
    """Compare naive, role_based, and optimized schedules on pizza_kitchen_01."""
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
    assert len(baselines) == 2
    naive, role_based = baselines
    assert naive.strategy_name == "naive"
    assert role_based.strategy_name == "role_based"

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
    assert optimized.strategy_name == "optimized"

    for sched in [naive, role_based, optimized]:
        _assert_valid_schedule(
            sched,
            tasks_by_id=tasks_by_id,
            kitchen_map=cfg.kitchen_map,
            time_horizon=cfg.scenario.time_horizon,
        )

    assert optimized.makespan <= naive.makespan + 1e-6
    assert optimized.makespan <= role_based.makespan + 1e-6

    comparison = compare_strategies([naive, role_based, optimized])
    assert comparison.best_strategy == "optimized"
    assert comparison.best_makespan == pytest.approx(optimized.makespan)
    assert len(comparison.rows) == 3
    assert "optimized" in comparison.explanation


@pytest.mark.parametrize(
    "mode",
    [
        ObjectiveMode.MAKESPAN,
        ObjectiveMode.TRAVEL_TIME,
        ObjectiveMode.IDLE_TIME,
        ObjectiveMode.BALANCED_WORKLOAD,
        ObjectiveMode.ROBUSTNESS,
    ],
)
def test_all_five_objective_modes_solve_cleanly(mode: ObjectiveMode) -> None:
    """Every ObjectiveMode produces a valid OPTIMAL or FEASIBLE schedule within 120s."""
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

    result = optimize_schedule(
        tasks=tasks,
        graph=dep_graph,
        players=cfg.players,
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
        objective_mode=mode,
        time_horizon=cfg.scenario.time_horizon,
        time_limit_seconds=4.0,
        weights=ObjectiveWeights() if mode == ObjectiveMode.ROBUSTNESS else None,
        map_graph=nav_graph,
    )
    assert result.objective_mode == mode.value
    _assert_valid_schedule(
        result,
        tasks_by_id=tasks_by_id,
        kitchen_map=cfg.kitchen_map,
        time_horizon=cfg.scenario.time_horizon,
    )


def test_role_based_single_and_three_player_fallbacks() -> None:
    """Role-based scheduler handles 1 player and 3 players gracefully."""
    cfg = load_configuration(CONFIG_DIR)
    nav_graph = build_navigation_graph(cfg.kitchen_map, tile_size=cfg.mechanics.movement.tile_size)
    tasks = generate_tasks(
        orders=cfg.orders[:1],
        recipes=cfg.recipes,
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
    )
    dep_graph = build_dependency_graph(tasks, kitchen_map=cfg.kitchen_map)
    tasks_by_id = {t.id: t for t in tasks}

    # 1 player fallback
    solo = generate_role_based_schedule(
        tasks=tasks,
        graph=dep_graph,
        players=cfg.players[:1],
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
        map_graph=nav_graph,
        time_horizon=120.0,
    )
    assert solo.solver_status == "FEASIBLE"
    assert len(solo.scheduled_tasks) == 6
    assert all(st.assigned_player == cfg.players[0].id for st in solo.scheduled_tasks)

    # 3 players round-robin
    third_player = cfg.players[0].model_copy(update={"id": "player_3", "name": "Chef C"})
    three_players = [*cfg.players, third_player]
    trio = generate_role_based_schedule(
        tasks=tasks,
        graph=dep_graph,
        players=three_players,
        kitchen_map=cfg.kitchen_map,
        mechanics=cfg.mechanics,
        map_graph=nav_graph,
        time_horizon=120.0,
    )
    assert trio.solver_status == "FEASIBLE"
    assert len(trio.scheduled_tasks) == len(tasks_by_id)


def test_empty_tasks_and_invalid_objective_mode() -> None:
    """Schedulers handle empty task lists and reject unknown objective modes."""
    cfg = load_configuration(CONFIG_DIR)
    naive_empty = generate_naive_schedule(
        tasks=[],
        graph=None,
        players=cfg.players,
        kitchen_map=cfg.kitchen_map,
    )
    assert naive_empty.makespan == 0.0
    assert naive_empty.scheduled_tasks == []

    opt_empty = optimize_schedule(
        tasks=[],
        graph=None,
        players=cfg.players,
        kitchen_map=cfg.kitchen_map,
    )
    assert opt_empty.makespan == 0.0
    assert opt_empty.solver_status == "OPTIMAL"

    with pytest.raises(ValueError, match="Unknown objective_mode"):
        optimize_schedule(
            tasks=[],
            graph=None,
            players=cfg.players,
            kitchen_map=cfg.kitchen_map,
            objective_mode="nonexistent_mode",
        )
