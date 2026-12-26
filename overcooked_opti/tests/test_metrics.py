"""Tests for Phase 5 Analytics Engine: KPIs, bottlenecks, critical path, and risk analysis."""

from __future__ import annotations

from pathlib import Path

import pytest

from overcooked_optimizer.analytics import (
    AnalyticsResult,
    BottleneckReport,
    CriticalPathBreakdown,
    RiskAnalysisReport,
    analyze_critical_path,
    analyze_risks,
    calculate_kpis,
    identify_bottlenecks,
)
from overcooked_optimizer.config import load_configuration
from overcooked_optimizer.map_engine import build_navigation_graph
from overcooked_optimizer.models import ScheduledTask, ScheduleResult, ScheduleSegment
from overcooked_optimizer.optimization import ObjectiveMode, optimize_schedule
from overcooked_optimizer.production import (
    CriticalPathResult,
    build_dependency_graph,
    calculate_critical_path,
    generate_tasks,
)
from overcooked_optimizer.scheduling import generate_baseline_schedules
from overcooked_optimizer.simulation import (
    ExecutedTaskRecord,
    FailureType,
    MonteCarloResult,
    OrderExecutionRecord,
    SimEvent,
    SimEventType,
    SimulationRunResult,
    StrategyMonteCarloSummary,
    run_monte_carlo,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = PROJECT_ROOT / "config"


def _make_synthetic_config(horizon: float = 100.0, target_score: float = 200.0):
    """Load base config and override scenario time_horizon and target_score."""
    cfg = load_configuration(CONFIG_DIR)
    scenario = cfg.scenario.model_copy(update={"time_horizon": horizon})
    sim_cfg = cfg.simulation.model_copy(
        update={"time_horizon": horizon, "target_score": target_score}
    )
    return cfg.model_copy(update={"scenario": scenario, "simulation": sim_cfg})


def test_utilization_and_station_wait_vs_player_idle_separation() -> None:
    """Verify utilization = busy/available and strict separation of station wait vs idle."""
    cfg = _make_synthetic_config(horizon=100.0)
    # Player 1 works 0..20 (busy=20, wait=0) and is unblocked idle 20..30 (idle=10).
    # Player 2 arrives at chopping_1 at t=0, waits 20s in queue (wait=20),
    # then chops 20..30 (busy=10, idle=0).
    exec_1 = ExecutedTaskRecord(
        task_id="t1",
        order_id="order_001",
        operation="chop_tomato",
        player_id="player_1",
        station_id="chopping_1",
        planned_start_time=0.0,
        planned_end_time=20.0,
        actual_start_time=0.0,
        travel_start_time=0.0,
        station_queue_enter_time=0.0,
        station_acquired_time=0.0,
        station_wait_time=0.0,
        actual_end_time=20.0,
    )
    exec_2 = ExecutedTaskRecord(
        task_id="t2",
        order_id="order_001",
        operation="chop_cheese",
        player_id="player_2",
        station_id="chopping_1",
        planned_start_time=0.0,
        planned_end_time=10.0,
        actual_start_time=0.0,
        travel_start_time=0.0,
        station_queue_enter_time=0.0,
        station_acquired_time=20.0,
        station_wait_time=20.0,
        actual_end_time=30.0,
    )
    run = SimulationRunResult(
        strategy_name="synthetic_wait",
        seed=1,
        makespan=30.0,
        score=120.0,
        orders_completed=1,
        orders_missed=0,
        all_orders_completed=True,
        target_score_achieved=False,
        total_travel_time=0.0,
        total_station_wait_time=20.0,
        total_player_idle_time=30.0,
        total_recovery_time=0.0,
        error_count=1,
        rework_count=0,
        errors_by_type={FailureType.STATION_WAITING.value: 1},
        station_busy_times={"chopping_1": 30.0, "oven_1": 150.0},  # oven_1 clamped to 1.0
        player_busy_times={"player_1": 20.0, "player_2": 10.0},
        station_wait_times={"chopping_1": 20.0},
        station_max_queue={"chopping_1": 1},
        max_station_occupancy={"chopping_1": 1},
        executed_tasks=[exec_1, exec_2],
        order_records=[
            OrderExecutionRecord(
                order_id="order_001",
                recipe="pizza",
                arrival_time=0.0,
                deadline=60.0,
                completion_time=30.0,
                completed=True,
                completed_within_horizon=True,
                on_time=True,
                missed=False,
                reward_earned=120.0,
                penalty_incurred=0.0,
                net_score=120.0,
            )
        ],
    )
    summary = StrategyMonteCarloSummary(
        strategy_name="synthetic_wait",
        replications=1,
        base_seed=1,
        mean_score=120.0,
        median_score=120.0,
        std_score=0.0,
        p05_score=120.0,
        p95_score=120.0,
        mean_makespan=30.0,
        all_orders_completion_probability=1.0,
        target_score_probability=0.0,
        mean_errors=1.0,
        mean_recovery_time=0.0,
        mean_idle_time=30.0,
        mean_travel_time=0.0,
        mean_station_wait_time=20.0,
        runs=[run],
    )
    mc = MonteCarloResult(
        replications=1,
        base_seed=1,
        enable_errors=True,
        error_rate_multiplier=1.0,
        best_strategy="synthetic_wait",
        summaries=[summary],
    )

    analytics = calculate_kpis(mc, schedules=[], config=cfg)
    assert isinstance(analytics, AnalyticsResult)
    rep = analytics.get_strategy("synthetic_wait")
    assert rep is not None

    util = rep.resource_utilization
    assert util.available_time == pytest.approx(100.0)
    assert util.player_utilization["player_1"] == pytest.approx(20.0 / 100.0)
    assert util.player_utilization["player_2"] == pytest.approx(10.0 / 100.0)
    assert util.station_utilization["chopping_1"] == pytest.approx(30.0 / 100.0)
    assert util.station_utilization["oven_1"] == pytest.approx(1.0)  # clamped at [0, 1]
    assert util.station_utilization["delivery_1"] == pytest.approx(0.0)

    # Strict separation: player_2 waited 20s in station queue -> 0.0s unblocked idle!
    assert rep.logistics.station_waiting_time == pytest.approx(20.0)
    assert util.player_idle_time["player_1"] == pytest.approx(10.0)
    assert util.player_idle_time["player_2"] == pytest.approx(0.0)
    assert util.total_idle_time == pytest.approx(10.0)


def test_production_and_logistics_kpis_exact_synthetic_values() -> None:
    """Verify Production KPIs (incl. WIP/Little's Law) and Logistics KPIs on known values."""
    cfg = _make_synthetic_config(horizon=120.0)
    # Schedule has 2 orders:
    # order_001 arrives t=0, finishes t=30 (cycle=30).
    # order_002 arrives t=15, finishes t=45 (cycle=30), makespan=45.
    # Structural vertex collision: both players at (3, 2) at t=0.
    sched = ScheduleResult(
        strategy_name="synthetic_prod",
        makespan=45.0,
        total_travel_time=4.0,
        scheduled_tasks=[
            ScheduledTask(
                task_id="o1_prep",
                order_id="order_001",
                operation="prepare_dough",
                assigned_player="player_1",
                assigned_station="storage_1",
                travel_time=2.0,
                interaction_time=0.5,
                processing_time=3.0,
                start_time=0.0,
                end_time=5.5,
                route=[(2, 4), (2, 3), (2, 2), (3, 2), (3, 1)],  # 4 orthogonal steps = 4 tiles
            ),
            ScheduledTask(
                task_id="o1_deliver",
                order_id="order_001",
                operation="deliver_pizza",
                assigned_player="player_2",  # player handover + station transition
                assigned_station="delivery_1",
                travel_time=2.0,
                interaction_time=0.5,
                processing_time=1.0,
                start_time=26.5,
                end_time=30.0,
                route=[(3, 2), (4, 2), (5, 2), (6, 2), (6, 3)],  # 4 steps = 4 tiles
            ),
            ScheduledTask(
                task_id="o2_prep",
                order_id="order_002",
                operation="prepare_dough",
                assigned_player="player_2",
                assigned_station="storage_1",
                travel_time=0.0,
                interaction_time=0.5,
                processing_time=3.0,
                start_time=0.0,
                end_time=3.5,
                route=[(2, 4)],  # overlaps player_1 at (2, 4) at t=0 -> structural collision!
            ),
        ],
        segments=[
            ScheduleSegment(
                resource_id="storage_1",
                resource_type="station",
                category="prepare",
                task_id="o1_prep",
                order_id="order_001",
                start_time=2.0,
                end_time=5.5,
            )
        ],
        solver_status="FEASIBLE",
    )

    run = SimulationRunResult(
        strategy_name="synthetic_prod",
        seed=42,
        makespan=45.0,
        score=240.0,
        orders_completed=2,
        orders_missed=1,
        all_orders_completed=False,
        target_score_achieved=True,
        total_travel_time=4.0,
        total_station_wait_time=0.0,
        total_player_idle_time=81.0,
        total_recovery_time=1.0,
        error_count=2,
        rework_count=0,
        errors_by_type={
            FailureType.MOVEMENT_COLLISION.value: 2,
            FailureType.MISSED_DEADLINE.value: 1,
        },
        station_busy_times={"storage_1": 7.0, "delivery_1": 1.5},
        player_busy_times={"player_1": 5.5, "player_2": 7.0},
        order_records=[
            OrderExecutionRecord(
                order_id="order_001",
                recipe="pizza",
                arrival_time=0.0,
                deadline=60.0,
                completion_time=30.0,
                completed=True,
                completed_within_horizon=True,
                on_time=True,
                missed=False,
                reward_earned=120.0,
                penalty_incurred=0.0,
                net_score=120.0,
            ),
            OrderExecutionRecord(
                order_id="order_002",
                recipe="pizza",
                arrival_time=15.0,
                deadline=85.0,
                completion_time=45.0,
                completed=True,
                completed_within_horizon=True,
                on_time=True,
                missed=False,
                reward_earned=120.0,
                penalty_incurred=0.0,
                net_score=120.0,
            ),
            OrderExecutionRecord(
                order_id="order_003",
                recipe="pizza",
                arrival_time=30.0,
                deadline=115.0,
                completion_time=None,
                completed=False,
                completed_within_horizon=False,
                on_time=False,
                missed=True,
                reward_earned=0.0,
                penalty_incurred=50.0,
                net_score=-50.0,
            ),
        ],
    )
    summary = StrategyMonteCarloSummary(
        strategy_name="synthetic_prod",
        replications=1,
        base_seed=42,
        mean_score=240.0,
        median_score=240.0,
        std_score=0.0,
        p05_score=240.0,
        p95_score=240.0,
        mean_makespan=45.0,
        all_orders_completion_probability=0.0,
        target_score_probability=1.0,
        mean_errors=2.0,
        mean_recovery_time=1.0,
        mean_idle_time=81.0,
        mean_travel_time=4.0,
        mean_station_wait_time=0.0,
        runs=[run],
    )
    mc = MonteCarloResult(
        replications=1,
        base_seed=42,
        enable_errors=True,
        error_rate_multiplier=1.0,
        best_strategy="synthetic_prod",
        summaries=[summary],
    )

    analytics = calculate_kpis(mc, schedules=[sched], config=cfg)
    rep = analytics.get_strategy("synthetic_prod")
    assert rep is not None

    prod = rep.production
    assert prod.orders_completed == pytest.approx(2.0)
    assert prod.orders_missed == pytest.approx(1.0)
    assert prod.average_order_completion_time == pytest.approx(30.0)
    assert prod.total_throughput_orders == pytest.approx(2.0)
    assert prod.total_throughput == pytest.approx((2.0 / 45.0) * 60.0)
    assert prod.production_cycle_time == pytest.approx(45.0 / 2.0)
    # Time-weighted WIP over [0, 45]: o1=[0,30](30s), o2=[15,45](30s), o3=[30,45](15s) -> 75/45
    assert prod.work_in_progress == pytest.approx(75.0 / 45.0)

    log = rep.logistics
    assert log.total_player_travel_distance == pytest.approx(8.0)  # 4 + 4 tiles
    assert log.total_travel_time == pytest.approx(4.0)
    assert log.simulated_collisions == pytest.approx(2.0)
    assert log.structural_collisions >= 1
    assert log.number_of_collisions == pytest.approx(2.0 + log.structural_collisions)
    assert log.station_waiting_time == pytest.approx(0.0)
    assert log.item_transfer_count == pytest.approx(1.0)


def test_multifactor_bottleneck_ranking_not_utilization_alone() -> None:
    """High-queue/high-wait station must outrank slightly higher-utilization zero-wait station."""
    cfg = _make_synthetic_config(horizon=100.0)
    # oven_1 has higher utilization (60%) with zero queue and zero wait.
    # chopping_1 has lower utilization (50%) but heavy queue (max_queue=3) and 25s wait time!
    run = SimulationRunResult(
        strategy_name="contention_test",
        seed=1,
        makespan=75.0,
        score=200.0,
        orders_completed=2,
        orders_missed=0,
        all_orders_completed=True,
        target_score_achieved=True,
        total_travel_time=0.0,
        total_station_wait_time=25.0,
        total_player_idle_time=0.0,
        total_recovery_time=0.0,
        error_count=1,
        rework_count=0,
        errors_by_type={FailureType.STATION_WAITING.value: 1},
        station_busy_times={"oven_1": 60.0, "chopping_1": 50.0, "assembly_1": 10.0},
        player_busy_times={"player_1": 75.0, "player_2": 50.0},
        station_wait_times={"oven_1": 0.0, "chopping_1": 25.0, "assembly_1": 0.0},
        station_max_queue={"oven_1": 0, "chopping_1": 3, "assembly_1": 0},
        max_station_occupancy={"oven_1": 1, "chopping_1": 1, "assembly_1": 1},
    )
    summary = StrategyMonteCarloSummary(
        strategy_name="contention_test",
        replications=1,
        base_seed=1,
        mean_score=200.0,
        median_score=200.0,
        std_score=0.0,
        p05_score=200.0,
        p95_score=200.0,
        mean_makespan=75.0,
        all_orders_completion_probability=1.0,
        target_score_probability=1.0,
        mean_errors=1.0,
        mean_recovery_time=0.0,
        mean_idle_time=0.0,
        mean_travel_time=0.0,
        mean_station_wait_time=25.0,
        runs=[run],
    )
    mc = MonteCarloResult(
        replications=1,
        base_seed=1,
        enable_errors=True,
        error_rate_multiplier=1.0,
        best_strategy="contention_test",
        summaries=[summary],
    )
    analytics = calculate_kpis(mc, schedules=[], config=cfg)

    # Test both full AnalyticsResult and single-strategy StrategyKPIReport paths
    report_full = identify_bottlenecks(analytics, mc, cfg)
    assert isinstance(report_full, BottleneckReport)
    assert report_full.primary_bottleneck_station == "chopping_1"
    assert report_full.rankings[0].station_id == "chopping_1"
    assert report_full.rankings[0].utilization == pytest.approx(0.50)
    assert report_full.rankings[1].station_id == "oven_1"
    assert report_full.rankings[1].utilization == pytest.approx(0.60)
    assert report_full.rankings[0].composite_score > report_full.rankings[1].composite_score
    assert "chopping_1" in report_full.explanation
    assert "throughput" in report_full.explanation.lower()

    kpi_rep = analytics.get_strategy("contention_test")
    assert kpi_rep is not None
    report_single = identify_bottlenecks(kpi_rep, summary, cfg)
    assert report_single.primary_bottleneck_station == "chopping_1"


def test_critical_path_vs_resource_and_stochastic_delay_breakdown() -> None:
    """Verify decomposition of theoretical CP, travel, resource contention, and stochastic delay."""
    cp = CriticalPathResult(
        path_task_ids=["t1", "t2"],
        duration=20.0,
        by_order={"order_001": (["t1", "t2"], 20.0)},
    )
    sched = ScheduleResult(
        strategy_name="cp_test",
        makespan=27.0,
        total_travel_time=4.0,
        scheduled_tasks=[
            ScheduledTask(
                task_id="t1",
                order_id="order_001",
                operation="chop_tomato",
                assigned_player="player_1",
                assigned_station="chopping_1",
                travel_time=2.0,
                interaction_time=0.0,
                processing_time=10.0,
                start_time=0.0,
                end_time=12.0,
            ),
            ScheduledTask(
                task_id="t2",
                order_id="order_001",
                operation="cook_pizza",
                assigned_player="player_1",
                assigned_station="oven_1",
                travel_time=2.0,
                interaction_time=0.0,
                processing_time=10.0,
                start_time=15.0,  # 3s resource/precedence contention gap after t1 ends at 12
                end_time=27.0,
            ),
        ],
        solver_status="OPTIMAL",
    )
    sim_summary = StrategyMonteCarloSummary(
        strategy_name="cp_test",
        replications=10,
        base_seed=42,
        mean_score=100.0,
        median_score=100.0,
        std_score=5.0,
        p05_score=90.0,
        p95_score=110.0,
        mean_makespan=31.5,
        all_orders_completion_probability=1.0,
        target_score_probability=0.8,
        mean_errors=1.0,
        mean_recovery_time=4.5,
        mean_idle_time=0.0,
        mean_travel_time=4.0,
        mean_station_wait_time=0.0,
    )

    breakdown = analyze_critical_path(cp, sched, sim_summary=sim_summary)
    assert isinstance(breakdown, CriticalPathBreakdown)
    assert breakdown.theoretical_cp_duration == pytest.approx(20.0)
    assert breakdown.scheduled_makespan == pytest.approx(27.0)
    assert breakdown.resource_and_travel_delay == pytest.approx(7.0)
    assert breakdown.travel_delay == pytest.approx(4.0)
    assert breakdown.resource_contention_delay == pytest.approx(3.0)
    assert breakdown.simulated_mean_makespan == pytest.approx(31.5)
    assert breakdown.stochastic_delay == pytest.approx(4.5)
    assert breakdown.total_delay_vs_theoretical == pytest.approx(11.5)
    assert "20.00s" in breakdown.explanation
    assert "27.00s" in breakdown.explanation


def test_risk_analysis_on_known_simulation_runs() -> None:
    """Verify failure frequency, most common failure, rework ratio, and tail risk metrics."""
    cfg = _make_synthetic_config(horizon=120.0, target_score=250.0)

    def _run(seed: int, score: float, drop_cnt: int, ing_cnt: int) -> SimulationRunResult:
        events: list[SimEvent] = []
        for _ in range(drop_cnt):
            events.append(
                SimEvent(
                    timestamp=10.0,
                    event_type=SimEventType.ERROR_OCCURRED,
                    error_type=FailureType.WRONG_DROP.value,
                    duration=2.0,
                )
            )
        for _ in range(ing_cnt):
            events.append(
                SimEvent(
                    timestamp=20.0,
                    event_type=SimEventType.ERROR_OCCURRED,
                    error_type=FailureType.WRONG_INGREDIENT.value,
                    duration=5.0,
                )
            )
            events.append(
                SimEvent(
                    timestamp=25.0,
                    event_type=SimEventType.REWORK_EXECUTED,
                    error_type=FailureType.REWORK.value,
                    duration=5.5,
                )
            )
        errors_by_type: dict[str, int] = {}
        if drop_cnt:
            errors_by_type[FailureType.WRONG_DROP.value] = drop_cnt
        if ing_cnt:
            errors_by_type[FailureType.WRONG_INGREDIENT.value] = ing_cnt
            errors_by_type[FailureType.REWORK.value] = ing_cnt

        executed = [
            ExecutedTaskRecord(
                task_id=f"t{i}",
                order_id="order_001",
                operation="chop_tomato",
                planned_start_time=0.0,
                planned_end_time=5.0,
                actual_start_time=0.0,
                travel_start_time=0.0,
                station_queue_enter_time=0.0,
                station_acquired_time=0.0,
                actual_end_time=5.0,
                rework_time=5.5 if (i == 0 and ing_cnt > 0) else 0.0,
            )
            for i in range(4)
        ]

        return SimulationRunResult(
            strategy_name="risk_strat",
            seed=seed,
            makespan=50.0,
            score=score,
            orders_completed=3 if score >= 250.0 else 2,
            orders_missed=0 if score >= 250.0 else 1,
            all_orders_completed=(score >= 250.0),
            target_score_achieved=(score >= 250.0),
            total_travel_time=4.0,
            total_station_wait_time=0.0,
            total_player_idle_time=10.0,
            total_recovery_time=drop_cnt * 2.0 + ing_cnt * 5.0,
            error_count=drop_cnt + ing_cnt,
            rework_count=ing_cnt,
            errors_by_type=errors_by_type,
            executed_tasks=executed,
            events=events,
        )

    runs = [
        _run(1, score=360.0, drop_cnt=2, ing_cnt=0),
        _run(2, score=240.0, drop_cnt=1, ing_cnt=1),
    ]
    summary = StrategyMonteCarloSummary(
        strategy_name="risk_strat",
        replications=2,
        base_seed=1,
        mean_score=300.0,
        median_score=300.0,
        std_score=60.0,
        p05_score=246.0,
        p95_score=354.0,
        mean_makespan=50.0,
        all_orders_completion_probability=0.5,
        target_score_probability=0.5,
        mean_errors=2.0,
        mean_recovery_time=5.5,
        mean_idle_time=10.0,
        mean_travel_time=4.0,
        mean_station_wait_time=0.0,
        runs=runs,
    )
    mc = MonteCarloResult(
        replications=2,
        base_seed=1,
        enable_errors=True,
        error_rate_multiplier=1.0,
        best_strategy="risk_strat",
        summaries=[summary],
    )

    risk_report = analyze_risks(mc, cfg)
    assert isinstance(risk_report, RiskAnalysisReport)
    assert risk_report.overall_most_common_failure == FailureType.WRONG_DROP.value

    profile = risk_report.get_profile("risk_strat")
    assert profile is not None
    assert profile.most_common_failure == FailureType.WRONG_DROP.value
    assert profile.total_recovery_time == pytest.approx(11.0)
    assert profile.mean_recovery_time == pytest.approx(5.5)
    assert profile.mean_rework_time == pytest.approx(2.75)
    assert profile.rework_ratio == pytest.approx(0.125)  # (0/4 + 1/4) / 2
    assert profile.p05_score == pytest.approx(246.0)
    assert profile.p95_score == pytest.approx(354.0)
    assert profile.std_score == pytest.approx(60.0)
    assert profile.target_score_probability == pytest.approx(0.5)
    assert len(profile.recommendations) >= 2


def test_end_to_end_analytics_across_three_strategies() -> None:
    """Run full Phase 1-5 analytics pipeline on pizza_kitchen_01 across 3 strategies."""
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
    cp = calculate_critical_path(dep_graph)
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
    schedules = [*baselines, optimized]

    mc = run_monte_carlo(
        strategies=schedules,
        config=cfg,
        replications=50,
        seed=42,
        tasks_by_id=tasks_by_id,
    )

    analytics = calculate_kpis(mc, schedules=schedules, config=cfg, critical_path=cp)
    assert len(analytics.strategies) == 3
    assert analytics.critical_path_duration == pytest.approx(cp.duration)

    bottlenecks = identify_bottlenecks(analytics, mc, cfg, schedules=schedules)
    assert set(bottlenecks.by_strategy.keys()) == {"naive", "role_based", "optimized"}
    assert bottlenecks.primary_bottleneck_station is not None
    assert len(bottlenecks.rankings) == len(cfg.kitchen_map.objects)

    sim_by_name = {s.strategy_name: s for s in mc.summaries}
    for sched in schedules:
        cp_bd = analyze_critical_path(cp, sched, sim_summary=sim_by_name[sched.strategy_name])
        assert cp_bd.scheduled_makespan >= cp_bd.theoretical_cp_duration
        assert cp_bd.resource_and_travel_delay == pytest.approx(
            cp_bd.travel_delay + cp_bd.resource_contention_delay
        )

    risks = analyze_risks(mc, cfg)
    assert len(risks.profiles) == 3
    for profile in risks.profiles:
        assert 0.0 <= profile.completion_probability <= 1.0
        assert 0.0 <= profile.target_score_probability <= 1.0
        assert profile.recommendations
