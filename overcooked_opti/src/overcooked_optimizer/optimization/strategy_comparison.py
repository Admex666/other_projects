"""Side-by-side comparison of naive, role-based, and optimized scheduling strategies."""

from __future__ import annotations

from pydantic import BaseModel, Field

from overcooked_optimizer.models.task import ScheduleResult


class StrategyComparisonRow(BaseModel):
    """Summary metrics row for a single scheduling strategy."""

    strategy_name: str
    objective_mode: str
    makespan: float = Field(ge=0)
    total_travel_time: float = Field(ge=0)
    total_idle_time: float = Field(ge=0)
    workload_imbalance: float = Field(ge=0)
    solver_status: str
    tasks_scheduled: int = Field(ge=0)
    makespan_delta_vs_best: float = Field(default=0.0, ge=0)
    makespan_improvement_pct_vs_naive: float | None = None


class StrategyComparisonResult(BaseModel):
    """Structured multi-strategy comparison table and plain-language summary."""

    rows: list[StrategyComparisonRow] = Field(default_factory=list)
    best_strategy: str = ""
    best_makespan: float = Field(default=0.0, ge=0)
    explanation: str = ""


def compare_strategies(schedules: list[ScheduleResult]) -> StrategyComparisonResult:
    """Compare scheduling strategies on makespan, travel time, idle time, and balance."""
    if not schedules:
        return StrategyComparisonResult(
            rows=[],
            best_strategy="",
            best_makespan=0.0,
            explanation="No schedules were provided for comparison.",
        )

    feasible = [
        s for s in schedules if s.solver_status in ("OPTIMAL", "FEASIBLE") and s.scheduled_tasks
    ]
    pool = feasible if feasible else schedules
    best = min(
        pool,
        key=lambda s: (s.makespan, s.total_travel_time, s.total_idle_time, s.strategy_name),
    )

    naive_ref = next((s for s in schedules if s.strategy_name == "naive"), None)
    naive_makespan = (
        naive_ref.makespan if naive_ref is not None and naive_ref.makespan > 0 else None
    )

    rows: list[StrategyComparisonRow] = []
    for sched in schedules:
        delta_best = max(0.0, sched.makespan - best.makespan)
        improvement_pct: float | None = None
        if naive_makespan is not None:
            improvement_pct = ((naive_makespan - sched.makespan) / naive_makespan) * 100.0

        rows.append(
            StrategyComparisonRow(
                strategy_name=sched.strategy_name,
                objective_mode=sched.objective_mode,
                makespan=sched.makespan,
                total_travel_time=sched.total_travel_time,
                total_idle_time=sched.total_idle_time,
                workload_imbalance=sched.workload_imbalance,
                solver_status=sched.solver_status,
                tasks_scheduled=len(sched.scheduled_tasks),
                makespan_delta_vs_best=delta_best,
                makespan_improvement_pct_vs_naive=improvement_pct,
            )
        )

    summary_lines = [
        f"Best strategy by makespan is '{best.strategy_name}' at {best.makespan:.2f}s "
        f"(travel: {best.total_travel_time:.2f}s, idle: {best.total_idle_time:.2f}s, "
        f"imbalance: {best.workload_imbalance:.2f}s)."
    ]
    for row in rows:
        if row.strategy_name == best.strategy_name:
            continue
        diff = row.makespan - best.makespan
        summary_lines.append(
            f"'{row.strategy_name}' finishes in {row.makespan:.2f}s "
            f"(+{diff:.2f}s vs '{best.strategy_name}', travel: {row.total_travel_time:.2f}s, "
            f"idle: {row.total_idle_time:.2f}s, imbalance: {row.workload_imbalance:.2f}s)."
        )

    role_row = next((r for r in rows if r.strategy_name == "role_based"), None)
    if role_row is not None and role_row.workload_imbalance > best.workload_imbalance + 1.0:
        summary_lines.append(
            f"Fixed role specialization creates {role_row.workload_imbalance:.2f}s of workload "
            f"imbalance compared to {best.workload_imbalance:.2f}s under '{best.strategy_name}'."
        )

    return StrategyComparisonResult(
        rows=rows,
        best_strategy=best.strategy_name,
        best_makespan=best.makespan,
        explanation=" ".join(summary_lines),
    )
