"""Operational risk, failure frequency, rework, and tail-score analysis."""

from __future__ import annotations

from collections import defaultdict

import numpy as np
from pydantic import BaseModel, Field

from overcooked_optimizer.models.config import AppConfig
from overcooked_optimizer.simulation.events import SimEventType
from overcooked_optimizer.simulation.failures import FailureType
from overcooked_optimizer.simulation.monte_carlo import (
    MonteCarloResult,
    StrategyMonteCarloSummary,
)


class FailureBreakdownItem(BaseModel):
    """Frequency and recovery impact statistics for one failure type."""

    error_type: str
    total_occurrences: int = Field(default=0, ge=0)
    mean_per_run: float = Field(default=0.0, ge=0.0)
    share_of_errors: float = Field(default=0.0, ge=0.0, le=1.0)
    total_recovery_impact: float = Field(default=0.0, ge=0.0)
    mean_recovery_impact: float = Field(default=0.0, ge=0.0)
    requires_rework: bool = False


class StrategyRiskProfile(BaseModel):
    """Complete risk profile and score tail-risk metrics for one strategy."""

    strategy_name: str
    replications: int = Field(ge=1)
    total_errors: int = Field(default=0, ge=0)
    mean_errors: float = Field(default=0.0, ge=0.0)
    most_common_failure: str | None = None
    failure_breakdown: list[FailureBreakdownItem] = Field(default_factory=list)
    total_recovery_time: float = Field(default=0.0, ge=0.0)
    mean_recovery_time: float = Field(default=0.0, ge=0.0)
    mean_rework_time: float = Field(default=0.0, ge=0.0)
    total_recovery_and_rework_time: float = Field(default=0.0, ge=0.0)
    rework_count: float = Field(default=0.0, ge=0.0)
    rework_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    mean_score: float
    median_score: float
    std_score: float = Field(ge=0.0)
    p05_score: float
    p95_score: float
    min_score: float
    max_score: float
    tail_spread: float = Field(default=0.0, ge=0.0)
    completion_probability: float = Field(ge=0.0, le=1.0)
    target_score_probability: float = Field(ge=0.0, le=1.0)
    recommendations: list[str] = Field(default_factory=list)


class RiskAnalysisReport(BaseModel):
    """Cross-strategy risk comparison and actionable mitigation recommendations."""

    best_strategy: str = ""
    target_score: float
    replications: int = Field(ge=1)
    profiles: list[StrategyRiskProfile] = Field(default_factory=list)
    overall_most_common_failure: str | None = None
    recommendations: list[str] = Field(default_factory=list)
    summary_explanation: str = ""

    def get_profile(self, strategy_name: str) -> StrategyRiskProfile | None:
        """Return the StrategyRiskProfile for strategy_name, or None if missing."""
        return next((p for p in self.profiles if p.strategy_name == strategy_name), None)


_MITIGATION_BY_FAILURE: dict[str, str] = {
    FailureType.WRONG_DROP.value: (
        "Reduce wrong-drop errors by shortening drop-off routes and adding counter staging buffers."
    ),
    FailureType.FAILED_INTERACTION.value: (
        "Mitigate failed station interactions by minimizing rapid back-to-back handoffs on tight "
        "timelines."
    ),
    FailureType.MOVEMENT_COLLISION.value: (
        "Reduce movement collisions by separating player zones or staggering cross-aisle trips."
    ),
    FailureType.WRONG_INGREDIENT.value: (
        "Prevent wrong-ingredient rework by batching ingredient pickups per order at storage."
    ),
    FailureType.OVERCOOKING.value: (
        "Prevent oven burn penalties by keeping oven queue wait + cook duration well below the "
        "burn threshold."
    ),
    FailureType.STATION_WAITING.value: (
        "Eliminate station queue waiting by staggering shared-station access (chopping/oven) "
        "across players."
    ),
    FailureType.MISSED_DEADLINE.value: (
        "Protect against missed deadlines by prioritizing earliest-deadline orders and trimming "
        "makespan slack."
    ),
    FailureType.REWORK.value: (
        "Limit cascading rework delays by lowering upstream ingredient and overcooking error "
        "exposure."
    ),
}


def _build_strategy_recommendations(
    profile_data: dict[str, float | str | None],
    breakdown: list[FailureBreakdownItem],
    target_score: float,
) -> list[str]:
    """Generate data-driven mitigation recommendations from observed simulation failures."""
    recs: list[str] = []
    most_common = profile_data["most_common_failure"]
    mean_errors = float(profile_data["mean_errors"] or 0.0)
    p05_score = float(profile_data["p05_score"] or 0.0)
    target_prob = float(profile_data["target_score_probability"] or 0.0)
    comp_prob = float(profile_data["completion_probability"] or 0.0)

    if breakdown and isinstance(most_common, str):
        top_item = breakdown[0]
        base_msg = _MITIGATION_BY_FAILURE.get(
            most_common,
            f"Address '{most_common}' failures to reduce recovery overhead.",
        )
        recs.append(
            f"Top failure driver is '{most_common}' ({top_item.mean_per_run:.2f}/run, "
            f"{top_item.share_of_errors:.0%} of events, "
            f"{top_item.mean_recovery_impact:.2f}s/run impact). {base_msg}"
        )
    elif mean_errors == 0.0:
        recs.append(
            "Zero failures occurred in this run set; enable stochastic errors to stress-test "
            "schedule robustness."
        )

    if p05_score < target_score or target_prob < 0.95:
        recs.append(
            f"Tail risk check: 5th-percentile score is {p05_score:.1f} vs target "
            f"{target_score:.1f} (target attainment {target_prob:.0%}); add makespan buffer or "
            "reduce error-prone transitions."
        )

    if comp_prob < 1.0:
        recs.append(
            f"Order completion probability is {comp_prob:.0%}; shorten critical-chain delays "
            "to keep all orders inside the time horizon."
        )

    if not recs:
        recs.append(
            f"Risk profile is robust (100% completion, {target_prob:.0%} target-score attainment, "
            f"p05={p05_score:.1f})."
        )
    return recs


def _analyze_strategy_risk(
    summary: StrategyMonteCarloSummary,
    config: AppConfig,
) -> StrategyRiskProfile:
    """Compute failure breakdown, rework ratio, and tail-risk metrics for one strategy."""
    runs = summary.runs
    n_reps = len(runs) if runs else summary.replications
    occ_by_type: dict[str, int] = defaultdict(int)
    impact_by_type: dict[str, float] = defaultdict(float)

    rework_times: list[float] = []
    rework_counts: list[float] = []
    rework_ratios: list[float] = []

    for run in runs:
        for err_type, count in run.errors_by_type.items():
            occ_by_type[err_type] += int(count)

        # Track explicit recovery and rework durations from SimEvents
        for ev in run.events:
            if ev.error_type is None:
                continue
            if ev.event_type in (SimEventType.ERROR_OCCURRED, SimEventType.REWORK_EXECUTED):
                impact_by_type[ev.error_type] += float(ev.duration)

        if run.total_station_wait_time > 0.0:
            impact_by_type[FailureType.STATION_WAITING.value] += float(
                run.total_station_wait_time
            )

        run_rework_t = sum(float(et.rework_time) for et in run.executed_tasks)
        rework_times.append(run_rework_t)
        rework_counts.append(float(run.rework_count))
        if run.executed_tasks:
            rework_ratios.append(min(1.0, float(run.rework_count) / len(run.executed_tasks)))
        else:
            rework_ratios.append(0.0)

    total_events = sum(occ_by_type.values())
    rework_types = {FailureType.WRONG_INGREDIENT.value, FailureType.OVERCOOKING.value}
    for ftype_str, spec in config.mechanics.errors.items():
        if spec.requires_rework:
            rework_types.add(ftype_str)

    breakdown: list[FailureBreakdownItem] = []
    for err_type, count in occ_by_type.items():
        if count <= 0:
            continue
        tot_impact = float(impact_by_type.get(err_type, 0.0))
        breakdown.append(
            FailureBreakdownItem(
                error_type=err_type,
                total_occurrences=count,
                mean_per_run=float(count / n_reps) if n_reps > 0 else 0.0,
                share_of_errors=float(count / total_events) if total_events > 0 else 0.0,
                total_recovery_impact=tot_impact,
                mean_recovery_impact=float(tot_impact / n_reps) if n_reps > 0 else 0.0,
                requires_rework=(err_type in rework_types or err_type == FailureType.REWORK.value),
            )
        )

    breakdown.sort(
        key=lambda item: (
            -item.total_occurrences,
            -item.total_recovery_impact,
            item.error_type,
        )
    )
    most_common = breakdown[0].error_type if breakdown else None

    scores = [float(r.score) for r in runs] if runs else [float(summary.mean_score)]
    min_score = float(min(scores))
    max_score = float(max(scores))
    mean_rework_t = float(np.mean(rework_times)) if rework_times else 0.0
    total_recovery_t = float(sum(r.total_recovery_time for r in runs))
    total_recovery_and_rework = total_recovery_t + float(sum(rework_times))
    tail_spread = max(0.0, float(summary.p95_score - summary.p05_score))

    recs = _build_strategy_recommendations(
        profile_data={
            "most_common_failure": most_common,
            "mean_errors": float(summary.mean_errors),
            "p05_score": float(summary.p05_score),
            "target_score_probability": float(summary.target_score_probability),
            "completion_probability": float(summary.all_orders_completion_probability),
        },
        breakdown=breakdown,
        target_score=float(config.simulation.target_score),
    )

    return StrategyRiskProfile(
        strategy_name=summary.strategy_name,
        replications=summary.replications,
        total_errors=total_events,
        mean_errors=float(summary.mean_errors),
        most_common_failure=most_common,
        failure_breakdown=breakdown,
        total_recovery_time=total_recovery_t,
        mean_recovery_time=float(summary.mean_recovery_time),
        mean_rework_time=mean_rework_t,
        total_recovery_and_rework_time=total_recovery_and_rework,
        rework_count=float(np.mean(rework_counts)) if rework_counts else 0.0,
        rework_ratio=float(np.mean(rework_ratios)) if rework_ratios else 0.0,
        mean_score=float(summary.mean_score),
        median_score=float(summary.median_score),
        std_score=float(summary.std_score),
        p05_score=float(summary.p05_score),
        p95_score=float(summary.p95_score),
        min_score=min_score,
        max_score=max_score,
        tail_spread=tail_spread,
        completion_probability=float(summary.all_orders_completion_probability),
        target_score_probability=float(summary.target_score_probability),
        recommendations=recs,
    )


def analyze_risks(
    simulation_results: MonteCarloResult,
    config: AppConfig,
) -> RiskAnalysisReport:
    """Analyze failure modes, recovery impact, rework ratio, and tail risk across strategies."""
    profiles = [
        _analyze_strategy_risk(summary=summary, config=config)
        for summary in simulation_results.summaries
    ]

    best_name = simulation_results.best_strategy
    if not best_name and profiles:
        best_name = max(
            profiles,
            key=lambda p: (
                p.mean_score,
                p.completion_probability,
                p.p05_score,
                p.strategy_name,
            ),
        ).strategy_name

    best_profile = next((p for p in profiles if p.strategy_name == best_name), None)
    if best_profile is None and profiles:
        best_profile = profiles[0]

    overall_most_common = (
        best_profile.most_common_failure if best_profile is not None else None
    )
    top_recs = list(best_profile.recommendations) if best_profile is not None else []

    if best_profile is not None:
        summary_expl = (
            f"Under recommended strategy '{best_profile.strategy_name}', mean score is "
            f"{best_profile.mean_score:.1f} (std {best_profile.std_score:.1f}, "
            f"p05={best_profile.p05_score:.1f}, p95={best_profile.p95_score:.1f}), "
            f"completion probability is {best_profile.completion_probability:.0%}, and "
            f"target-score ({config.simulation.target_score:.0f}) attainment is "
            f"{best_profile.target_score_probability:.0%}. "
            f"Most common failure: {overall_most_common or 'none'}."
        )
    else:
        summary_expl = "No simulation summaries available for risk analysis."

    return RiskAnalysisReport(
        best_strategy=best_name,
        target_score=float(config.simulation.target_score),
        replications=simulation_results.replications,
        profiles=profiles,
        overall_most_common_failure=overall_most_common,
        recommendations=top_recs,
        summary_explanation=summary_expl,
    )
