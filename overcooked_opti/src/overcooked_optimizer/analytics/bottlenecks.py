"""Multi-factor station bottleneck identification and plain-language explanation."""

from __future__ import annotations

import numpy as np
from pydantic import BaseModel, Field

from overcooked_optimizer.analytics.kpis import AnalyticsResult, StrategyKPIReport
from overcooked_optimizer.models.config import AppConfig
from overcooked_optimizer.models.task import ScheduleResult
from overcooked_optimizer.simulation.monte_carlo import (
    MonteCarloResult,
    StrategyMonteCarloSummary,
)

# Weights combining all four bottleneck criteria (sum = 1.0)
_WEIGHT_UTILIZATION = 0.35
_WEIGHT_QUEUE = 0.20
_WEIGHT_WAIT = 0.25
_WEIGHT_MAKESPAN_IMPACT = 0.20


class StationBottleneckMetric(BaseModel):
    """Multi-factor bottleneck assessment for a single kitchen station."""

    rank: int = Field(ge=1)
    station_id: str
    station_type: str
    capacity: int = Field(ge=1)
    utilization: float = Field(default=0.0, ge=0.0, le=1.0)
    mean_busy_time: float = Field(default=0.0, ge=0.0)
    mean_max_queue: float = Field(default=0.0, ge=0.0)
    mean_wait_time: float = Field(default=0.0, ge=0.0)
    makespan_impact: float = Field(default=0.0, ge=0.0, le=1.0)
    composite_score: float = Field(default=0.0, ge=0.0, le=1.0)
    explanation: str = ""


class BottleneckReport(BaseModel):
    """Ranked station bottleneck analysis across strategies with narrative explanations."""

    primary_strategy: str = ""
    primary_bottleneck_station: str | None = None
    rankings: list[StationBottleneckMetric] = Field(default_factory=list)
    by_strategy: dict[str, list[StationBottleneckMetric]] = Field(default_factory=dict)
    explanations_by_strategy: dict[str, str] = Field(default_factory=dict)
    explanation: str = ""


def _build_strategy_summary_explanation(
    strategy_name: str,
    ranked: list[StationBottleneckMetric],
) -> str:
    """Create a plain-language explanation comparing the primary bottleneck to other stations."""
    if not ranked:
        return f"No stations available to rank bottlenecks for strategy '{strategy_name}'."

    top = ranked[0]
    if len(ranked) == 1:
        return (
            f"For strategy '{strategy_name}', '{top.station_id}' ({top.station_type}) "
            f"is the primary bottleneck with {top.utilization:.0%} utilization, "
            f"{top.mean_wait_time:.2f}s mean wait, {top.mean_max_queue:.2f} mean max queue, "
            f"and {top.makespan_impact:.0%} makespan impact."
        )

    runner_up = ranked[1]
    comparison = (
        f"'{top.station_id}' ({top.station_type}) is the primary bottleneck under "
        f"'{strategy_name}' (composite score {top.composite_score:.2f}: "
        f"{top.utilization:.0%} utilization, {top.mean_wait_time:.2f}s mean wait, "
        f"{top.mean_max_queue:.2f} mean max queue, {top.makespan_impact:.0%} makespan impact), "
        f"ahead of '{runner_up.station_id}' ({runner_up.station_type}) at "
        f"{runner_up.utilization:.0%} utilization and {runner_up.mean_wait_time:.2f}s wait "
        f"(score {runner_up.composite_score:.2f})."
    )
    guidance = (
        f" Assigning additional work to secondary stations will not raise overall throughput "
        f"unless '{top.station_id}' contention or processing load is addressed."
    )
    return comparison + guidance


def _rank_stations_for_strategy(
    kpi_report: StrategyKPIReport,
    sim_summary: StrategyMonteCarloSummary,
    config: AppConfig,
    schedule: ScheduleResult | None,
) -> tuple[list[StationBottleneckMetric], str]:
    """Compute composite 4-factor bottleneck rankings for one strategy."""
    runs = sim_summary.runs
    mean_makespan = max(
        float(sim_summary.mean_makespan),
        float(schedule.makespan) if schedule is not None else 0.0,
    )

    raw_rows: list[dict[str, float | int | str]] = []
    for obj in config.kitchen_map.objects:
        sid = obj.id
        util = float(kpi_report.resource_utilization.station_utilization.get(sid, 0.0))
        mean_busy = float(kpi_report.resource_utilization.station_busy_times.get(sid, 0.0))

        mean_q = (
            float(np.mean([float(r.station_max_queue.get(sid, 0)) for r in runs]))
            if runs
            else 0.0
        )
        mean_wait = (
            float(np.mean([float(r.station_wait_times.get(sid, 0.0)) for r in runs]))
            if runs
            else 0.0
        )

        # Makespan impact reflects both station occupancy share and queueing delay share
        if mean_makespan > 0.0:
            makespan_impact = min(1.0, max(0.0, (mean_busy + mean_wait) / mean_makespan))
        else:
            makespan_impact = 0.0

        raw_rows.append(
            {
                "station_id": sid,
                "station_type": obj.type.value,
                "capacity": obj.capacity,
                "utilization": util,
                "mean_busy_time": mean_busy,
                "mean_max_queue": mean_q,
                "mean_wait_time": mean_wait,
                "makespan_impact": makespan_impact,
            }
        )

    if not raw_rows:
        return [], _build_strategy_summary_explanation(kpi_report.strategy_name, [])

    max_q = max(float(r["mean_max_queue"]) for r in raw_rows)
    max_w = max(float(r["mean_wait_time"]) for r in raw_rows)
    queue_denom = max(1.0, max_q)
    wait_denom = max(1.0, max_w, 0.1 * mean_makespan)

    scored_rows: list[dict[str, float | int | str]] = []
    for row in raw_rows:
        util = float(row["utilization"])
        mean_q = float(row["mean_max_queue"])
        mean_wait = float(row["mean_wait_time"])
        makespan_impact = float(row["makespan_impact"])

        norm_q = min(1.0, max(0.0, mean_q / queue_denom))
        norm_w = min(1.0, max(0.0, mean_wait / wait_denom))

        composite = (
            _WEIGHT_UTILIZATION * util
            + _WEIGHT_QUEUE * norm_q
            + _WEIGHT_WAIT * norm_w
            + _WEIGHT_MAKESPAN_IMPACT * makespan_impact
        )
        scored_rows.append({**row, "composite_score": min(1.0, max(0.0, composite))})

    scored_rows.sort(
        key=lambda r: (
            -float(r["composite_score"]),
            -float(r["mean_wait_time"]),
            -float(r["makespan_impact"]),
            -float(r["utilization"]),
            str(r["station_id"]),
        )
    )

    metrics: list[StationBottleneckMetric] = []
    for idx, row in enumerate(scored_rows, start=1):
        sid = str(row["station_id"])
        stype = str(row["station_type"])
        util = float(row["utilization"])
        mean_q = float(row["mean_max_queue"])
        mean_wait = float(row["mean_wait_time"])
        impact = float(row["makespan_impact"])
        score = float(row["composite_score"])
        station_expl = (
            f"Rank #{idx}: '{sid}' ({stype}) — utilization {util:.0%}, "
            f"mean max queue {mean_q:.2f}, mean wait {mean_wait:.2f}s, "
            f"makespan impact {impact:.0%}, composite score {score:.3f}."
        )
        metrics.append(
            StationBottleneckMetric(
                rank=idx,
                station_id=sid,
                station_type=stype,
                capacity=int(row["capacity"]),
                utilization=util,
                mean_busy_time=float(row["mean_busy_time"]),
                mean_max_queue=mean_q,
                mean_wait_time=mean_wait,
                makespan_impact=impact,
                composite_score=score,
                explanation=station_expl,
            )
        )

    summary_expl = _build_strategy_summary_explanation(kpi_report.strategy_name, metrics)
    return metrics, summary_expl


def identify_bottlenecks(
    metrics: AnalyticsResult | StrategyKPIReport,
    simulation_results: MonteCarloResult | StrategyMonteCarloSummary,
    config: AppConfig,
    schedules: list[ScheduleResult] | None = None,
    strategy_name: str | None = None,
) -> BottleneckReport:
    """Rank kitchen stations using utilization, queue length, waiting time, and makespan impact."""
    schedule_map: dict[str, ScheduleResult] = {
        s.strategy_name: s for s in (schedules or [])
    }

    if isinstance(metrics, StrategyKPIReport):
        kpi_reports = [metrics]
        default_primary = metrics.strategy_name
    else:
        kpi_reports = list(metrics.strategies)
        default_primary = metrics.best_strategy

    if isinstance(simulation_results, StrategyMonteCarloSummary):
        sim_map: dict[str, StrategyMonteCarloSummary] = {
            simulation_results.strategy_name: simulation_results
        }
    else:
        sim_map = {s.strategy_name: s for s in simulation_results.summaries}

    by_strategy: dict[str, list[StationBottleneckMetric]] = {}
    explanations_by_strategy: dict[str, str] = {}

    for kpi_rep in kpi_reports:
        sname = kpi_rep.strategy_name
        if strategy_name is not None and isinstance(metrics, StrategyKPIReport):
            if sname != strategy_name:
                continue
        sim_sum = sim_map.get(sname)
        if sim_sum is None:
            continue
        ranked, expl = _rank_stations_for_strategy(
            kpi_report=kpi_rep,
            sim_summary=sim_sum,
            config=config,
            schedule=schedule_map.get(sname),
        )
        by_strategy[sname] = ranked
        explanations_by_strategy[sname] = expl

    if not by_strategy:
        return BottleneckReport(
            primary_strategy=strategy_name or default_primary,
            primary_bottleneck_station=None,
            rankings=[],
            by_strategy={},
            explanations_by_strategy={},
            explanation="No matching strategy metrics and simulation summaries found.",
        )

    primary = (
        strategy_name
        if strategy_name is not None and strategy_name in by_strategy
        else (default_primary if default_primary in by_strategy else next(iter(by_strategy)))
    )
    primary_rankings = by_strategy[primary]
    primary_station = primary_rankings[0].station_id if primary_rankings else None
    primary_explanation = explanations_by_strategy.get(primary, "")

    return BottleneckReport(
        primary_strategy=primary,
        primary_bottleneck_station=primary_station,
        rankings=primary_rankings,
        by_strategy=by_strategy,
        explanations_by_strategy=explanations_by_strategy,
        explanation=primary_explanation,
    )
