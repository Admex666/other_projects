"""Production, logistics, resource utilization, and risk KPI calculations."""

from __future__ import annotations

from collections import defaultdict

import numpy as np
from pydantic import BaseModel, Field

from overcooked_optimizer.map_engine.collision import check_schedule_collisions
from overcooked_optimizer.models.config import AppConfig
from overcooked_optimizer.models.task import ScheduledTask, ScheduleResult, Task
from overcooked_optimizer.production.dependency_graph import CriticalPathResult
from overcooked_optimizer.production.task_generator import generate_tasks
from overcooked_optimizer.simulation.events import ExecutedTaskRecord, SimulationRunResult
from overcooked_optimizer.simulation.failures import FailureType
from overcooked_optimizer.simulation.monte_carlo import (
    MonteCarloResult,
    StrategyMonteCarloSummary,
)


class ProductionKPIs(BaseModel):
    """Order throughput, completion timing, cycle time, and WIP metrics."""

    orders_completed: float = Field(default=0.0, ge=0.0)
    orders_missed: float = Field(default=0.0, ge=0.0)
    total_orders: int = Field(default=0, ge=0)
    average_order_completion_time: float = Field(default=0.0, ge=0.0)
    total_throughput: float = Field(default=0.0, ge=0.0)
    total_throughput_orders: float = Field(default=0.0, ge=0.0)
    throughput_per_minute: float = Field(default=0.0, ge=0.0)
    production_cycle_time: float = Field(default=0.0, ge=0.0)
    work_in_progress: float = Field(default=0.0, ge=0.0)


class LogisticsKPIs(BaseModel):
    """Movement distance, travel time, collisions, station wait, and item transfers."""

    total_player_travel_distance: float = Field(default=0.0, ge=0.0)
    total_travel_time: float = Field(default=0.0, ge=0.0)
    number_of_collisions: float = Field(default=0.0, ge=0.0)
    simulated_collisions: float = Field(default=0.0, ge=0.0)
    structural_collisions: int = Field(default=0, ge=0)
    station_waiting_time: float = Field(default=0.0, ge=0.0)
    item_transfer_count: float = Field(default=0.0, ge=0.0)


class ResourceUtilizationKPIs(BaseModel):
    """Per-player and per-station utilization (busy / available) and unblocked idle time."""

    available_time: float = Field(gt=0.0)
    player_busy_times: dict[str, float] = Field(default_factory=dict)
    station_busy_times: dict[str, float] = Field(default_factory=dict)
    player_utilization: dict[str, float] = Field(default_factory=dict)
    station_utilization: dict[str, float] = Field(default_factory=dict)
    player_idle_time: dict[str, float] = Field(default_factory=dict)
    total_idle_time: float = Field(default=0.0, ge=0.0)
    mean_player_utilization: float = Field(default=0.0, ge=0.0, le=1.0)
    mean_station_utilization: float = Field(default=0.0, ge=0.0, le=1.0)
    bottleneck_station_id: str | None = None
    bottleneck_utilization: float = Field(default=0.0, ge=0.0, le=1.0)


class RiskKPIs(BaseModel):
    """Operational error, recovery, rework, and target attainment KPIs."""

    error_count: float = Field(default=0.0, ge=0.0)
    recovery_time: float = Field(default=0.0, ge=0.0)
    rework_count: float = Field(default=0.0, ge=0.0)
    rework_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    completion_probability: float = Field(default=0.0, ge=0.0, le=1.0)
    target_score_probability: float = Field(default=0.0, ge=0.0, le=1.0)


class StrategyKPIReport(BaseModel):
    """Aggregated KPI report for a single scheduling strategy."""

    strategy_name: str
    replications: int = Field(ge=1)
    mean_score: float
    median_score: float
    std_score: float = Field(ge=0.0)
    p05_score: float
    p95_score: float
    mean_makespan: float = Field(ge=0.0)
    scheduled_makespan: float | None = Field(default=None, ge=0.0)
    production: ProductionKPIs
    logistics: LogisticsKPIs
    resource_utilization: ResourceUtilizationKPIs
    risk: RiskKPIs


class AnalyticsResult(BaseModel):
    """Complete KPI analytics summary across all evaluated strategies."""

    best_strategy: str = ""
    available_time: float = Field(gt=0.0)
    critical_path_duration: float | None = Field(default=None, ge=0.0)
    strategies: list[StrategyKPIReport] = Field(default_factory=list)

    def get_strategy(self, name: str) -> StrategyKPIReport | None:
        """Return the StrategyKPIReport matching strategy_name, or None if absent."""
        return next((item for item in self.strategies if item.strategy_name == name), None)


def _clamp_unit(value: float) -> float:
    """Clamp a ratio cleanly into [0.0, 1.0]."""
    return float(min(1.0, max(0.0, value)))


def _resolve_reference_tasks(config: AppConfig) -> dict[str, Task]:
    """Generate canonical Task objects from config when orders and recipes exist."""
    if not config.orders:
        return {}
    try:
        tasks = generate_tasks(
            orders=config.orders,
            recipes=config.recipes,
            kitchen_map=config.kitchen_map,
            mechanics=config.mechanics,
        )
        return {task.id: task for task in tasks}
    except ValueError:
        return {}


def _compute_run_wip(run: SimulationRunResult, horizon: float) -> float:
    """Compute time-weighted average Work-In-Progress orders over the run makespan.

    Over [0, makespan], integrating active order intervals [arrival_time, departure_time]
    yields exact time-weighted WIP, which matches Little's Law (throughput * flow_time).
    """
    denom = run.makespan if run.makespan > 0.0 else horizon
    if denom <= 0.0 or not run.order_records:
        return 0.0

    total_order_time = 0.0
    for rec in run.order_records:
        start_t = min(max(0.0, rec.arrival_time), denom)
        end_t = (
            min(rec.completion_time, denom)
            if rec.completion_time is not None
            else denom
        )
        if end_t > start_t:
            total_order_time += end_t - start_t
    return float(total_order_time / denom)


def _compute_production_kpis(
    summary: StrategyMonteCarloSummary,
    config: AppConfig,
) -> ProductionKPIs:
    """Compute production KPIs across all Monte Carlo runs for one strategy."""
    runs = summary.runs
    horizon = float(config.scenario.time_horizon)
    total_orders = len(config.orders)

    if not runs:
        return ProductionKPIs(total_orders=total_orders)

    orders_completed = float(np.mean([r.orders_completed for r in runs]))
    orders_missed = float(np.mean([r.orders_missed for r in runs]))

    completion_durations: list[float] = []
    run_throughputs_per_min: list[float] = []
    run_cycle_times: list[float] = []
    run_wips: list[float] = []

    for run in runs:
        for rec in run.order_records:
            if rec.completed_within_horizon and rec.completion_time is not None:
                completion_durations.append(max(0.0, rec.completion_time - rec.arrival_time))

        eff_span = run.makespan if run.makespan > 0.0 else horizon
        if eff_span > 0.0 and run.orders_completed > 0:
            run_throughputs_per_min.append((run.orders_completed / eff_span) * 60.0)
            run_cycle_times.append(eff_span / run.orders_completed)
        else:
            run_throughputs_per_min.append(0.0)
            run_cycle_times.append(0.0)

        run_wips.append(_compute_run_wip(run, horizon))

    avg_completion = float(np.mean(completion_durations)) if completion_durations else 0.0
    throughput_per_min = float(np.mean(run_throughputs_per_min))
    cycle_time = float(np.mean(run_cycle_times))
    wip = float(np.mean(run_wips))

    return ProductionKPIs(
        orders_completed=orders_completed,
        orders_missed=orders_missed,
        total_orders=total_orders,
        average_order_completion_time=avg_completion,
        total_throughput=throughput_per_min,
        total_throughput_orders=orders_completed,
        throughput_per_minute=throughput_per_min,
        production_cycle_time=cycle_time,
        work_in_progress=wip,
    )


def _compute_travel_distance_for_schedule(
    schedule: ScheduleResult | None,
    summary: StrategyMonteCarloSummary,
    config: AppConfig,
) -> float:
    """Derive total player travel distance in tiles from routes or travel_time * speed."""
    speed_by_player = {p.id: p.movement_speed for p in config.players}
    default_speed = config.kitchen_map.movement.speed_tiles_per_second
    tile_size = config.mechanics.movement.tile_size

    if schedule is not None and schedule.scheduled_tasks:
        total_distance = 0.0
        for st in schedule.scheduled_tasks:
            if len(st.route) >= 2:
                steps = sum(
                    abs(p2[0] - p1[0]) + abs(p2[1] - p1[1])
                    for p1, p2 in zip(st.route, st.route[1:], strict=False)
                )
                total_distance += float(steps) * tile_size
            elif st.travel_time > 0.0:
                speed = (
                    speed_by_player.get(st.assigned_player, default_speed)
                    if st.assigned_player is not None
                    else default_speed
                )
                total_distance += float(st.travel_time) * speed
        return float(total_distance)

    return float(summary.mean_travel_time * default_speed)


def _count_item_transfers(
    schedule: ScheduleResult | None,
    runs: list[SimulationRunResult],
    reference_tasks: dict[str, Task],
) -> float:
    """Count handovers and station transitions across order dependency chains."""
    if schedule is not None and schedule.scheduled_tasks:
        planned_by_id: dict[str, ScheduledTask] = {
            st.task_id: st for st in schedule.scheduled_tasks
        }
        has_prereqs = any(
            tid in reference_tasks and reference_tasks[tid].prerequisites
            for tid in planned_by_id
        )
        if has_prereqs:
            transfers = 0
            for tid, curr in planned_by_id.items():
                raw_task = reference_tasks.get(tid)
                if raw_task is None:
                    continue
                for prereq_id in raw_task.prerequisites:
                    prev = planned_by_id.get(prereq_id)
                    if prev is None:
                        continue
                    station_changed = prev.assigned_station != curr.assigned_station
                    player_changed = prev.assigned_player != curr.assigned_player
                    if station_changed or player_changed:
                        transfers += 1
            return float(transfers)

        # Fallback for synthetic schedules without reference Task DAG entries
        by_order: dict[str, list[ScheduledTask]] = defaultdict(list)
        for st in schedule.scheduled_tasks:
            by_order[st.order_id].append(st)
        transfers = 0
        for order_tasks in by_order.values():
            ordered = sorted(order_tasks, key=lambda item: (item.start_time, item.end_time))
            for prev, curr in zip(ordered, ordered[1:], strict=False):
                if (
                    prev.assigned_station != curr.assigned_station
                    or prev.assigned_player != curr.assigned_player
                ):
                    transfers += 1
        return float(transfers)

    if not runs:
        return 0.0

    per_run_transfers: list[float] = []
    for run in runs:
        by_order_exec: dict[str, list[ExecutedTaskRecord]] = defaultdict(list)
        for et in run.executed_tasks:
            by_order_exec[et.order_id].append(et)
        transfers = 0
        for order_execs in by_order_exec.values():
            ordered_execs = sorted(
                order_execs, key=lambda item: (item.actual_start_time, item.actual_end_time)
            )
            for prev_et, curr_et in zip(ordered_execs, ordered_execs[1:], strict=False):
                if (
                    prev_et.station_id != curr_et.station_id
                    or prev_et.player_id != curr_et.player_id
                ):
                    transfers += 1
        per_run_transfers.append(float(transfers))
    return float(np.mean(per_run_transfers))


def _compute_logistics_kpis(
    summary: StrategyMonteCarloSummary,
    schedule: ScheduleResult | None,
    config: AppConfig,
    reference_tasks: dict[str, Task],
) -> LogisticsKPIs:
    """Compute spatial travel, collision, station waiting, and handover KPIs."""
    runs = summary.runs
    travel_distance = _compute_travel_distance_for_schedule(schedule, summary, config)

    sim_collisions = (
        float(
            np.mean(
                [
                    float(r.errors_by_type.get(FailureType.MOVEMENT_COLLISION.value, 0))
                    for r in runs
                ]
            )
        )
        if runs
        else 0.0
    )
    structural_collisions = (
        len(check_schedule_collisions(schedule, config.kitchen_map))
        if schedule is not None
        else 0
    )
    item_transfers = _count_item_transfers(schedule, runs, reference_tasks)

    return LogisticsKPIs(
        total_player_travel_distance=travel_distance,
        total_travel_time=float(summary.mean_travel_time),
        number_of_collisions=sim_collisions + float(structural_collisions),
        simulated_collisions=sim_collisions,
        structural_collisions=structural_collisions,
        station_waiting_time=float(summary.mean_station_wait_time),
        item_transfer_count=item_transfers,
    )


def _compute_utilization_kpis(
    summary: StrategyMonteCarloSummary,
    config: AppConfig,
) -> ResourceUtilizationKPIs:
    """Compute utilization = busy_time / available_time and unblocked player idle time."""
    available_time = float(config.scenario.time_horizon)
    runs = summary.runs

    player_ids = [p.id for p in config.players]
    station_ids = [obj.id for obj in config.kitchen_map.objects]

    player_busy_means: dict[str, float] = {}
    player_util: dict[str, float] = {}
    player_idle_means: dict[str, float] = {}

    for pid in player_ids:
        busy_vals = [float(r.player_busy_times.get(pid, 0.0)) for r in runs]
        mean_busy = float(np.mean(busy_vals)) if busy_vals else 0.0
        player_busy_means[pid] = mean_busy
        player_util[pid] = _clamp_unit(mean_busy / available_time)

        # Unblocked idle time excludes station queue waiting so they never double-count.
        idle_vals: list[float] = []
        for run in runs:
            p_busy = float(run.player_busy_times.get(pid, 0.0))
            p_wait = sum(
                float(et.station_wait_time)
                for et in run.executed_tasks
                if et.player_id == pid
            )
            idle_vals.append(max(0.0, run.makespan - p_busy - p_wait))
        player_idle_means[pid] = float(np.mean(idle_vals)) if idle_vals else 0.0

    station_busy_means: dict[str, float] = {}
    station_util: dict[str, float] = {}
    for sid in station_ids:
        busy_vals = [float(r.station_busy_times.get(sid, 0.0)) for r in runs]
        mean_busy = float(np.mean(busy_vals)) if busy_vals else 0.0
        station_busy_means[sid] = mean_busy
        station_util[sid] = _clamp_unit(mean_busy / available_time)

    mean_p_util = float(np.mean(list(player_util.values()))) if player_util else 0.0
    mean_s_util = float(np.mean(list(station_util.values()))) if station_util else 0.0

    bottleneck_sid: str | None = None
    bottleneck_util = 0.0
    if station_util:
        bottleneck_sid = max(station_util.keys(), key=lambda sid: (station_util[sid], sid))
        bottleneck_util = station_util[bottleneck_sid]

    return ResourceUtilizationKPIs(
        available_time=available_time,
        player_busy_times=player_busy_means,
        station_busy_times=station_busy_means,
        player_utilization=player_util,
        station_utilization=station_util,
        player_idle_time=player_idle_means,
        total_idle_time=float(sum(player_idle_means.values())),
        mean_player_utilization=_clamp_unit(mean_p_util),
        mean_station_utilization=_clamp_unit(mean_s_util),
        bottleneck_station_id=bottleneck_sid,
        bottleneck_utilization=_clamp_unit(bottleneck_util),
    )


def _compute_risk_kpis(summary: StrategyMonteCarloSummary) -> RiskKPIs:
    """Compute operational risk KPIs from Monte Carlo simulation summary."""
    runs = summary.runs
    if not runs:
        return RiskKPIs(
            error_count=float(summary.mean_errors),
            recovery_time=float(summary.mean_recovery_time),
            completion_probability=float(summary.all_orders_completion_probability),
            target_score_probability=float(summary.target_score_probability),
        )

    rework_counts = [float(r.rework_count) for r in runs]
    rework_ratios = [
        _clamp_unit(float(r.rework_count) / len(r.executed_tasks))
        if r.executed_tasks
        else 0.0
        for r in runs
    ]

    return RiskKPIs(
        error_count=float(summary.mean_errors),
        recovery_time=float(summary.mean_recovery_time),
        rework_count=float(np.mean(rework_counts)),
        rework_ratio=float(np.mean(rework_ratios)),
        completion_probability=_clamp_unit(float(summary.all_orders_completion_probability)),
        target_score_probability=_clamp_unit(float(summary.target_score_probability)),
    )


def calculate_kpis(
    simulation_results: MonteCarloResult,
    schedules: list[ScheduleResult],
    config: AppConfig,
    critical_path: CriticalPathResult | None = None,
) -> AnalyticsResult:
    """Calculate Production, Logistics, Utilization, and Risk KPIs for all strategies."""
    schedule_by_strategy: dict[str, ScheduleResult] = {
        sched.strategy_name: sched for sched in schedules
    }
    reference_tasks = _resolve_reference_tasks(config)

    strategy_reports: list[StrategyKPIReport] = []
    for summary in simulation_results.summaries:
        sched = schedule_by_strategy.get(summary.strategy_name)
        production = _compute_production_kpis(summary=summary, config=config)
        logistics = _compute_logistics_kpis(
            summary=summary,
            schedule=sched,
            config=config,
            reference_tasks=reference_tasks,
        )
        utilization = _compute_utilization_kpis(summary=summary, config=config)
        risk = _compute_risk_kpis(summary=summary)

        strategy_reports.append(
            StrategyKPIReport(
                strategy_name=summary.strategy_name,
                replications=summary.replications,
                mean_score=float(summary.mean_score),
                median_score=float(summary.median_score),
                std_score=float(summary.std_score),
                p05_score=float(summary.p05_score),
                p95_score=float(summary.p95_score),
                mean_makespan=float(summary.mean_makespan),
                scheduled_makespan=float(sched.makespan) if sched is not None else None,
                production=production,
                logistics=logistics,
                resource_utilization=utilization,
                risk=risk,
            )
        )

    best_strategy = simulation_results.best_strategy
    if not best_strategy and strategy_reports:
        best_strategy = max(
            strategy_reports,
            key=lambda r: (
                r.mean_score,
                r.risk.completion_probability,
                -r.mean_makespan,
                r.strategy_name,
            ),
        ).strategy_name

    return AnalyticsResult(
        best_strategy=best_strategy,
        available_time=float(config.scenario.time_horizon),
        critical_path_duration=(
            float(critical_path.duration) if critical_path is not None else None
        ),
        strategies=strategy_reports,
    )
