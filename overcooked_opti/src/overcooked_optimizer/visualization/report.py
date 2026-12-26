"""Report generation, visualization bundle builder, and CSV/JSON/Markdown exporters."""

from __future__ import annotations

import csv
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

import networkx as nx
import plotly.graph_objects as go

from overcooked_optimizer.analytics.bottlenecks import BottleneckReport
from overcooked_optimizer.analytics.critical_path import CriticalPathBreakdown
from overcooked_optimizer.analytics.kpis import AnalyticsResult
from overcooked_optimizer.analytics.risk_analysis import RiskAnalysisReport
from overcooked_optimizer.models.config import AppConfig
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.task import ScheduledTask, ScheduleResult
from overcooked_optimizer.optimization.strategy_comparison import StrategyComparisonResult
from overcooked_optimizer.production.dependency_graph import CriticalPathResult
from overcooked_optimizer.simulation.events import SimulationRunResult
from overcooked_optimizer.simulation.monte_carlo import MonteCarloResult
from overcooked_optimizer.visualization.charts import (
    create_bottleneck_ranking_figure,
    create_completion_rate_figure,
    create_error_frequency_figure,
    create_score_distribution_figure,
    create_strategy_comparison_figure,
    create_utilization_figure,
    create_workload_balance_figure,
)
from overcooked_optimizer.visualization.gantt import create_gantt_figure
from overcooked_optimizer.visualization.kitchen_map import create_kitchen_map_figure
from overcooked_optimizer.visualization.network_diagram import create_production_flow_figure


def generate_visualizations(
    kitchen_map: Any,
    players: list[PlayerConfig],
    recommended_schedule: ScheduleResult,
    dependency_graph: nx.DiGraph,
    critical_path: CriticalPathResult,
    simulation_results: MonteCarloResult,
    analytics: AnalyticsResult,
    bottlenecks: BottleneckReport,
    risk_report: RiskAnalysisReport,
    sim_run: SimulationRunResult | None = None,
) -> dict[str, go.Figure]:
    """Build the full dictionary of interactive Plotly figures for the pipeline and UI."""
    strategy_name = recommended_schedule.strategy_name
    if sim_run is None:
        summary = next(
            (s for s in simulation_results.summaries if s.strategy_name == strategy_name),
            simulation_results.summaries[0] if simulation_results.summaries else None,
        )
        if summary is not None and summary.runs:
            sim_run = summary.runs[0]

    return {
        "kitchen_map": create_kitchen_map_figure(
            kitchen_map=kitchen_map,
            players=players,
            schedule=recommended_schedule,
            bottlenecks=bottlenecks,
            show_routes=True,
            show_bottlenecks=True,
            show_congestion=True,
            show_task_locations=True,
        ),
        "production_flow": create_production_flow_figure(
            dependency_graph=dependency_graph,
            critical_path=critical_path,
            schedule=recommended_schedule,
        ),
        "gantt": create_gantt_figure(
            schedule=recommended_schedule,
            kitchen_map=kitchen_map,
            sim_run=None,
        ),
        "gantt_simulated": create_gantt_figure(
            schedule=recommended_schedule,
            kitchen_map=kitchen_map,
            sim_run=sim_run,
        ),
        "score_distribution": create_score_distribution_figure(simulation_results),
        "completion_rate": create_completion_rate_figure(simulation_results),
        "error_frequency": create_error_frequency_figure(risk_report),
        "strategy_comparison": create_strategy_comparison_figure(simulation_results, analytics),
        "utilization": create_utilization_figure(analytics, strategy_name=strategy_name),
        "workload_balance": create_workload_balance_figure(analytics),
        "bottleneck_ranking": create_bottleneck_ranking_figure(
            bottlenecks, strategy_name=strategy_name
        ),
    }


def _select_recommended_schedule(
    schedules: list[ScheduleResult],
    analytics: AnalyticsResult,
    comparison: StrategyComparisonResult,
) -> ScheduleResult:
    """Resolve the winning ScheduleResult consistently across analytics and comparison."""
    preferred_name = analytics.best_strategy or comparison.best_strategy
    for sched in schedules:
        if sched.strategy_name == preferred_name:
            return sched
    for sched in schedules:
        if sched.strategy_name == "optimized":
            return sched
    if not schedules:
        raise ValueError("At least one ScheduleResult is required for report export.")
    return schedules[0]


def generate_markdown_report(
    config: AppConfig,
    critical_path: CriticalPathBreakdown,
    comparison: StrategyComparisonResult,
    simulation_results: MonteCarloResult,
    analytics: AnalyticsResult,
    bottlenecks: BottleneckReport,
    risk_report: RiskAnalysisReport,
    recommended_schedule: ScheduleResult,
) -> str:
    """Generate a comprehensive Markdown optimization report from calculated metrics."""
    rec_name = recommended_schedule.strategy_name
    rec_kpi = analytics.get_strategy(rec_name) or (
        analytics.strategies[0] if analytics.strategies else None
    )
    rec_sim = next(
        (s for s in simulation_results.summaries if s.strategy_name == rec_name),
        simulation_results.summaries[0] if simulation_results.summaries else None,
    )
    rec_risk = risk_report.get_profile(rec_name) or (
        risk_report.profiles[0] if risk_report.profiles else None
    )

    lines: list[str] = [
        "# Kitchen Optimization Report",
        "",
        "## Scenario",
        f"- **Scenario:** {config.scenario.name} (`{config.scenario.id}`)",
        f"- **Map:** {config.kitchen_map.name} "
        f"({config.kitchen_map.width}x{config.kitchen_map.height})",
        f"- **Players:** {len(config.players)} ({config.scenario.player_count} configured)",
        f"- **Time horizon:** {config.scenario.time_horizon:.1f} seconds",
        f"- **Orders:** {len(config.orders)}",
        f"- **Config hash:** `{config.config_hash}`",
        (
            f"- **Simulation settings:** {simulation_results.replications} replications, "
            f"base seed `{simulation_results.base_seed}`, "
            f"errors_enabled=`{simulation_results.enable_errors}`, "
            f"error_rate_multiplier={simulation_results.error_rate_multiplier:.2f}"
        ),
        "",
        "## Recommended strategy",
        f"- **Recommended strategy:** `{rec_name}`",
        f"- **Objective mode:** `{recommended_schedule.objective_mode}`",
        f"- **Solver status:** `{recommended_schedule.solver_status}` "
        f"(solve time {recommended_schedule.solve_time_seconds:.3f}s)",
        f"- **Scheduled makespan:** {recommended_schedule.makespan:.2f}s",
        "",
        "| Strategy | Status | Scheduled Makespan (s) | Mean Sim Makespan (s) | "
        "Mean Score | Completion Prob | Target Score Prob |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ]

    kpi_by_name = {s.strategy_name: s for s in analytics.strategies}
    for row in comparison.rows:
        kpi = kpi_by_name.get(row.strategy_name)
        mean_ms = f"{kpi.mean_makespan:.2f}" if kpi is not None else "-"
        mean_sc = f"{kpi.mean_score:.1f}" if kpi is not None else "-"
        comp_p = f"{kpi.risk.completion_probability:.1%}" if kpi is not None else "-"
        targ_p = f"{kpi.risk.target_score_probability:.1%}" if kpi is not None else "-"
        lines.append(
            f"| {row.strategy_name} | {row.solver_status} | {row.makespan:.2f} | "
            f"{mean_ms} | {mean_sc} | {comp_p} | {targ_p} |"
        )
    if comparison.explanation:
        lines.extend(["", comparison.explanation])

    lines.extend(["", "## Performance"])
    if rec_kpi is not None:
        lines.extend(
            [
                f"- **Orders completed (mean):** {rec_kpi.production.orders_completed:.2f} / "
                f"{rec_kpi.production.total_orders}",
                f"- **Orders missed (mean):** {rec_kpi.production.orders_missed:.2f}",
                f"- **Expected score (mean):** {rec_kpi.mean_score:.2f} "
                f"(median: {rec_kpi.median_score:.2f}, std: {rec_kpi.std_score:.2f}, "
                f"P05: {rec_kpi.p05_score:.2f}, P95: {rec_kpi.p95_score:.2f})",
                f"- **Completion probability:** {rec_kpi.risk.completion_probability:.1%}",
                f"- **Target score ({config.simulation.target_score:.0f}) probability:** "
                f"{rec_kpi.risk.target_score_probability:.1%}",
                f"- **Throughput:** {rec_kpi.production.throughput_per_minute:.2f} orders/min "
                f"(avg cycle time: {rec_kpi.production.production_cycle_time:.2f}s, "
                f"avg WIP: {rec_kpi.production.work_in_progress:.2f})",
                f"- **Total player travel distance:** "
                f"{rec_kpi.logistics.total_player_travel_distance:.1f} tiles "
                f"(mean sim travel time: {rec_kpi.logistics.total_travel_time:.2f}s)",
            ]
        )
    elif rec_sim is not None:
        lines.extend(
            [
                f"- **Expected score (mean):** {rec_sim.mean_score:.2f}",
                f"- **Completion probability:** {rec_sim.all_orders_completion_probability:.1%}",
            ]
        )

    lines.extend(
        [
            f"- **Critical path breakdown:** theoretical DAG = "
            f"{critical_path.theoretical_cp_duration:.2f}s, "
            f"scheduled makespan = {critical_path.scheduled_makespan:.2f}s "
            f"(travel: {critical_path.travel_delay:.2f}s, "
            f"resource contention: {critical_path.resource_contention_delay:.2f}s)"
            + (
                f", simulated mean = {critical_path.simulated_mean_makespan:.2f}s "
                f"(stochastic delay: {critical_path.stochastic_delay:+.2f}s)"
                if critical_path.simulated_mean_makespan is not None
                else ""
            ),
            "",
            "## Player allocation",
        ]
    )

    tasks_by_player: dict[str, list[ScheduledTask]] = defaultdict(list)
    for st in sorted(recommended_schedule.scheduled_tasks, key=lambda t: (t.start_time, t.task_id)):
        if st.assigned_player:
            tasks_by_player[st.assigned_player].append(st)

    for player in config.players:
        p_tasks = tasks_by_player.get(player.id, [])
        p_travel = sum(t.travel_time for t in p_tasks)
        p_ops = ", ".join(f"{t.operation} ({t.order_id})" for t in p_tasks) or "none"
        if rec_kpi is not None:
            busy_t = rec_kpi.resource_utilization.player_busy_times.get(player.id, 0.0)
            idle_t = rec_kpi.resource_utilization.player_idle_time.get(player.id, 0.0)
            util_pct = rec_kpi.resource_utilization.player_utilization.get(player.id, 0.0)
            lines.append(
                f"- **{player.name} (`{player.id}`):** {len(p_tasks)} tasks, "
                f"utilization {util_pct:.1%} "
                f"(mean busy {busy_t:.2f}s, unblocked idle {idle_t:.2f}s), "
                f"planned travel {p_travel:.2f}s — tasks: {p_ops}"
            )
        else:
            lines.append(
                f"- **{player.name} (`{player.id}`):** {len(p_tasks)} tasks, "
                f"planned travel {p_travel:.2f}s — tasks: {p_ops}"
            )
    lines.append(
        f"- **Scheduled workload imbalance:** {recommended_schedule.workload_imbalance:.2f}s"
    )

    lines.extend(["", "## Bottlenecks"])
    ranked = bottlenecks.by_strategy.get(rec_name, bottlenecks.rankings)
    if ranked:
        for metric in ranked:
            lines.append(
                f"{metric.rank}. **{metric.station_id}** "
                f"(`{metric.station_type}`, cap={metric.capacity}): "
                f"composite={metric.composite_score:.3f}, utilization={metric.utilization:.1%}, "
                f"mean_wait={metric.mean_wait_time:.2f}s, "
                f"mean_max_queue={metric.mean_max_queue:.2f}, "
                f"makespan_impact={metric.makespan_impact:.1%}"
            )
    else:
        lines.append("1. No station bottleneck data recorded.")
    bn_expl = bottlenecks.explanations_by_strategy.get(rec_name, bottlenecks.explanation)
    if bn_expl:
        lines.extend(["", bn_expl])

    lines.extend(["", "## Risk analysis"])
    if rec_risk is not None:
        lines.extend(
            [
                f"- **Most common failure:** `{rec_risk.most_common_failure or 'none'}`",
                f"- **Mean errors per run:** {rec_risk.mean_errors:.2f} "
                f"(total across {rec_risk.replications} runs: {rec_risk.total_errors})",
                f"- **Mean recovery time:** {rec_risk.mean_recovery_time:.2f}s | "
                f"**Mean rework time:** {rec_risk.mean_rework_time:.2f}s | "
                f"**Rework ratio:** {rec_risk.rework_ratio:.1%}",
                f"- **Score tail spread (P95 - P05):** {rec_risk.tail_spread:.2f} "
                f"(min {rec_risk.min_score:.1f} to max {rec_risk.max_score:.1f})",
            ]
        )
        if rec_risk.failure_breakdown:
            lines.extend(
                [
                    "",
                    "| Failure Type | Total Occurrences | Mean / Run | "
                    "Share | Mean Impact (s) | Rework |",
                    "| --- | ---: | ---: | ---: | ---: | --- |",
                ]
            )
            for item in rec_risk.failure_breakdown:
                lines.append(
                    f"| {item.error_type} | {item.total_occurrences} | {item.mean_per_run:.3f} | "
                    f"{item.share_of_errors:.1%} | {item.mean_recovery_impact:.2f} | "
                    f"{'Yes' if item.requires_rework else 'No'} |"
                )
    else:
        lines.append("- No risk profile available.")

    lines.extend(["", "## Recommendations"])
    recommendations: list[str] = []
    if rec_risk is not None:
        recommendations.extend(rec_risk.recommendations)
    if ranked:
        top_bn = ranked[0]
        recommendations.append(
            f"Address contention at primary bottleneck '{top_bn.station_id}' "
            f"({top_bn.station_type}, {top_bn.utilization:.0%} utilization, "
            f"{top_bn.mean_wait_time:.2f}s mean wait) before adding capacity to "
            "lower-utilized stations."
        )
    if comparison.rows:
        naive_row = next((r for r in comparison.rows if r.strategy_name == "naive"), None)
        rec_row = next((r for r in comparison.rows if r.strategy_name == rec_name), None)
        if (
            naive_row is not None
            and rec_row is not None
            and rec_row.makespan_improvement_pct_vs_naive is not None
        ):
            recommendations.append(
                f"Deploy '{rec_name}' schedule over 'naive' baseline to achieve "
                f"{rec_row.makespan_improvement_pct_vs_naive:.1f}% scheduled makespan improvement "
                f"({naive_row.makespan:.2f}s -> {rec_row.makespan:.2f}s)."
            )
    if not recommendations:
        recommendations.append("Continue monitoring station utilization and stochastic tail risk.")

    for idx, rec in enumerate(recommendations, start=1):
        lines.append(f"{idx}. {rec}")

    return "\n".join(lines) + "\n"


def _write_schedule_csv(path: Path, schedules: list[ScheduleResult]) -> None:
    """Write all scheduled tasks across strategies to schedule.csv."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "strategy_name",
        "objective_mode",
        "solver_status",
        "task_id",
        "order_id",
        "operation",
        "assigned_player",
        "assigned_station",
        "start_time",
        "end_time",
        "travel_time",
        "interaction_time",
        "processing_time",
        "location_x",
        "location_y",
        "route",
    ]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for sched in schedules:
            ordered_tasks = sorted(
                sched.scheduled_tasks,
                key=lambda t: (t.start_time, t.end_time, t.task_id),
            )
            for st in ordered_tasks:
                loc_x = st.location[0] if st.location is not None else ""
                loc_y = st.location[1] if st.location is not None else ""
                route_str = "->".join(f"({p[0]},{p[1]})" for p in st.route)
                writer.writerow(
                    {
                        "strategy_name": sched.strategy_name,
                        "objective_mode": sched.objective_mode,
                        "solver_status": sched.solver_status,
                        "task_id": st.task_id,
                        "order_id": st.order_id,
                        "operation": st.operation,
                        "assigned_player": st.assigned_player or "",
                        "assigned_station": st.assigned_station or "",
                        "start_time": f"{st.start_time:.4f}",
                        "end_time": f"{st.end_time:.4f}",
                        "travel_time": f"{st.travel_time:.4f}",
                        "interaction_time": f"{st.interaction_time:.4f}",
                        "processing_time": f"{st.processing_time:.4f}",
                        "location_x": loc_x,
                        "location_y": loc_y,
                        "route": route_str,
                    }
                )


def _write_simulation_csv(path: Path, simulation_results: MonteCarloResult) -> None:
    """Write per-replication Monte Carlo outcomes to simulation_results.csv."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "strategy_name",
        "replication",
        "seed",
        "makespan",
        "score",
        "orders_completed",
        "orders_missed",
        "all_orders_completed",
        "target_score_achieved",
        "total_travel_time",
        "total_station_wait_time",
        "total_player_idle_time",
        "total_recovery_time",
        "error_count",
        "rework_count",
    ]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for summary in simulation_results.summaries:
            for rep_idx, run in enumerate(summary.runs):
                writer.writerow(
                    {
                        "strategy_name": run.strategy_name,
                        "replication": rep_idx,
                        "seed": run.seed,
                        "makespan": f"{run.makespan:.4f}",
                        "score": f"{run.score:.4f}",
                        "orders_completed": run.orders_completed,
                        "orders_missed": run.orders_missed,
                        "all_orders_completed": run.all_orders_completed,
                        "target_score_achieved": run.target_score_achieved,
                        "total_travel_time": f"{run.total_travel_time:.4f}",
                        "total_station_wait_time": f"{run.total_station_wait_time:.4f}",
                        "total_player_idle_time": f"{run.total_player_idle_time:.4f}",
                        "total_recovery_time": f"{run.total_recovery_time:.4f}",
                        "error_count": run.error_count,
                        "rework_count": run.rework_count,
                    }
                )


def _write_metrics_json(
    path: Path,
    config: AppConfig,
    simulation_results: MonteCarloResult,
    analytics: AnalyticsResult,
    bottlenecks: BottleneckReport,
    risk_report: RiskAnalysisReport,
    critical_path_breakdown: CriticalPathBreakdown,
    comparison: StrategyComparisonResult,
) -> None:
    """Write structured metrics.json excluding bulky raw per-replication event arrays."""
    path.parent.mkdir(parents=True, exist_ok=True)
    mc_summaries = [
        summary.model_dump(mode="json", exclude={"runs"})
        for summary in simulation_results.summaries
    ]
    payload = {
        "config_hash": config.config_hash,
        "scenario": config.scenario.model_dump(mode="json"),
        "simulation": {
            "replications": simulation_results.replications,
            "base_seed": simulation_results.base_seed,
            "enable_errors": simulation_results.enable_errors,
            "error_rate_multiplier": simulation_results.error_rate_multiplier,
            "best_strategy": simulation_results.best_strategy,
            "summaries": mc_summaries,
        },
        "strategy_comparison": comparison.model_dump(mode="json"),
        "critical_path_breakdown": critical_path_breakdown.model_dump(mode="json"),
        "analytics": analytics.model_dump(mode="json"),
        "bottlenecks": bottlenecks.model_dump(mode="json"),
        "risk_analysis": risk_report.model_dump(mode="json"),
    }
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _write_optimized_map_json(
    path: Path,
    config: AppConfig,
    recommended_schedule: ScheduleResult,
    bottlenecks: BottleneckReport,
) -> None:
    """Write spatial layout, optimized player routes, task locations, and bottlenecks."""
    path.parent.mkdir(parents=True, exist_ok=True)

    routes_by_player: dict[str, list[dict[str, Any]]] = defaultdict(list)
    planned_locations: list[dict[str, Any]] = []
    for st in sorted(recommended_schedule.scheduled_tasks, key=lambda t: (t.start_time, t.task_id)):
        if st.assigned_player:
            routes_by_player[st.assigned_player].append(
                {
                    "task_id": st.task_id,
                    "order_id": st.order_id,
                    "operation": st.operation,
                    "assigned_station": st.assigned_station,
                    "start_time": st.start_time,
                    "end_time": st.end_time,
                    "travel_time": st.travel_time,
                    "route": [list(pos) for pos in st.route],
                }
            )
        if st.location is not None:
            planned_locations.append(
                {
                    "task_id": st.task_id,
                    "order_id": st.order_id,
                    "operation": st.operation,
                    "assigned_player": st.assigned_player,
                    "assigned_station": st.assigned_station,
                    "position": list(st.location),
                    "start_time": st.start_time,
                    "end_time": st.end_time,
                }
            )

    ranked_bn = bottlenecks.by_strategy.get(
        recommended_schedule.strategy_name, bottlenecks.rankings
    )
    payload = {
        "config_hash": config.config_hash,
        "map_id": config.kitchen_map.id,
        "map_name": config.kitchen_map.name,
        "width": config.kitchen_map.width,
        "height": config.kitchen_map.height,
        "tiles": list(config.kitchen_map.tiles),
        "objects": [obj.model_dump(mode="json") for obj in config.kitchen_map.objects],
        "players": [p.model_dump(mode="json") for p in config.players],
        "recommended_strategy": recommended_schedule.strategy_name,
        "makespan": recommended_schedule.makespan,
        "player_routes": dict(routes_by_player),
        "planned_task_locations": planned_locations,
        "bottleneck_stations": [m.model_dump(mode="json") for m in ranked_bn],
    }
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def export_results(
    output_dir: str | Path,
    config: AppConfig,
    schedules: list[ScheduleResult],
    simulation_results: MonteCarloResult,
    analytics: AnalyticsResult,
    bottlenecks: BottleneckReport,
    risk_report: RiskAnalysisReport,
    critical_path_breakdown: CriticalPathBreakdown,
    comparison: StrategyComparisonResult,
) -> dict[str, Path]:
    """Export schedule CSV, simulation CSV, metrics JSON, map JSON, and Markdown report."""
    base_dir = Path(output_dir)
    schedules_dir = base_dir / "schedules"
    simulations_dir = base_dir / "simulations"
    reports_dir = base_dir / "reports"

    schedule_csv = schedules_dir / "schedule.csv"
    simulation_csv = simulations_dir / "simulation_results.csv"
    metrics_json = reports_dir / "metrics.json"
    optimized_map_json = reports_dir / "optimized_map.json"
    report_md = reports_dir / "report.md"

    recommended_schedule = _select_recommended_schedule(
        schedules=schedules,
        analytics=analytics,
        comparison=comparison,
    )

    _write_schedule_csv(schedule_csv, schedules)
    _write_simulation_csv(simulation_csv, simulation_results)
    _write_metrics_json(
        path=metrics_json,
        config=config,
        simulation_results=simulation_results,
        analytics=analytics,
        bottlenecks=bottlenecks,
        risk_report=risk_report,
        critical_path_breakdown=critical_path_breakdown,
        comparison=comparison,
    )
    _write_optimized_map_json(
        path=optimized_map_json,
        config=config,
        recommended_schedule=recommended_schedule,
        bottlenecks=bottlenecks,
    )

    report_text = generate_markdown_report(
        config=config,
        critical_path=critical_path_breakdown,
        comparison=comparison,
        simulation_results=simulation_results,
        analytics=analytics,
        bottlenecks=bottlenecks,
        risk_report=risk_report,
        recommended_schedule=recommended_schedule,
    )
    report_md.parent.mkdir(parents=True, exist_ok=True)
    report_md.write_text(report_text, encoding="utf-8")

    return {
        "schedule_csv": schedule_csv,
        "simulation_results_csv": simulation_csv,
        "metrics_json": metrics_json,
        "optimized_map_json": optimized_map_json,
        "report_md": report_md,
    }
