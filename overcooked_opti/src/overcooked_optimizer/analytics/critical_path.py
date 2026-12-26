"""Critical path vs. resource-induced, travel, and stochastic delay breakdown."""

from __future__ import annotations

from pydantic import BaseModel, Field

from overcooked_optimizer.models.task import ScheduledTask, ScheduleResult
from overcooked_optimizer.production.dependency_graph import CriticalPathResult
from overcooked_optimizer.simulation.monte_carlo import StrategyMonteCarloSummary


class CriticalPathBreakdown(BaseModel):
    """Decomposition separating DAG critical path from schedule and simulation delays."""

    strategy_name: str
    critical_path_task_ids: list[str] = Field(default_factory=list)
    scheduled_critical_chain_task_ids: list[str] = Field(default_factory=list)
    by_order: dict[str, tuple[list[str], float]] = Field(default_factory=dict)
    theoretical_cp_duration: float = Field(default=0.0, ge=0.0)
    scheduled_makespan: float = Field(default=0.0, ge=0.0)
    simulated_mean_makespan: float | None = Field(default=None, ge=0.0)
    resource_and_travel_delay: float = Field(default=0.0, ge=0.0)
    travel_delay: float = Field(default=0.0, ge=0.0)
    resource_contention_delay: float = Field(default=0.0, ge=0.0)
    stochastic_delay: float = 0.0
    total_delay_vs_theoretical: float = 0.0
    critical_path_travel_time: float = Field(default=0.0, ge=0.0)
    total_schedule_travel_time: float = Field(default=0.0, ge=0.0)
    explanation: str = ""


def _trace_scheduled_critical_chain(schedule: ScheduleResult) -> list[ScheduledTask]:
    """Trace a tight predecessor chain backward from the task defining scheduled makespan."""
    if not schedule.scheduled_tasks:
        return []

    tasks = sorted(
        schedule.scheduled_tasks,
        key=lambda st: (st.end_time, st.start_time, st.task_id),
    )
    curr = max(tasks, key=lambda st: (st.end_time, st.task_id))
    chain: list[ScheduledTask] = [curr]
    visited: set[str] = {curr.task_id}

    while curr.start_time > 1e-6:
        candidates = [
            cand
            for cand in tasks
            if cand.task_id not in visited
            and cand.end_time <= curr.start_time + 1e-6
            and (
                cand.order_id == curr.order_id
                or (
                    cand.assigned_player is not None
                    and cand.assigned_player == curr.assigned_player
                )
                or (
                    cand.assigned_station is not None
                    and cand.assigned_station == curr.assigned_station
                )
            )
        ]
        if not candidates:
            break
        prev = max(candidates, key=lambda st: (st.end_time, st.start_time, st.task_id))
        chain.append(prev)
        visited.add(prev.task_id)
        curr = prev

    chain.reverse()
    return chain


def analyze_critical_path(
    dependency_critical_path: CriticalPathResult,
    schedule: ScheduleResult,
    sim_summary: StrategyMonteCarloSummary | None = None,
) -> CriticalPathBreakdown:
    """Differentiate theoretical DAG critical path from schedule and simulation delays."""
    theoretical_cp = float(dependency_critical_path.duration)
    scheduled_makespan = float(schedule.makespan)

    planned_by_id: dict[str, ScheduledTask] = {
        st.task_id: st for st in schedule.scheduled_tasks
    }
    cp_travel = sum(
        planned_by_id[tid].travel_time
        for tid in dependency_critical_path.path_task_ids
        if tid in planned_by_id
    )

    chain = _trace_scheduled_critical_chain(schedule)
    chain_ids = [st.task_id for st in chain]
    chain_travel = sum(st.travel_time for st in chain)

    resource_and_travel_delay = max(0.0, scheduled_makespan - theoretical_cp)
    effective_travel = chain_travel if chain_travel > 0.0 else cp_travel
    travel_delay = min(resource_and_travel_delay, max(0.0, effective_travel))
    resource_contention_delay = max(0.0, resource_and_travel_delay - travel_delay)

    sim_mean_makespan = (
        float(sim_summary.mean_makespan) if sim_summary is not None else None
    )
    stochastic_delay = (
        sim_mean_makespan - scheduled_makespan if sim_mean_makespan is not None else 0.0
    )
    effective_final = sim_mean_makespan if sim_mean_makespan is not None else scheduled_makespan
    total_delay_vs_theoretical = effective_final - theoretical_cp

    sim_note = (
        f" Under Monte Carlo simulation, mean makespan reaches {sim_mean_makespan:.2f}s "
        f"(stochastic delay {stochastic_delay:+.2f}s due to errors, rework, and queueing)."
        if sim_mean_makespan is not None
        else ""
    )
    explanation = (
        f"Theoretical recipe DAG critical path is {theoretical_cp:.2f}s "
        f"(ignoring movement and station capacity). Under '{schedule.strategy_name}', "
        f"scheduled makespan expands to {scheduled_makespan:.2f}s "
        f"(+{resource_and_travel_delay:.2f}s deterministic overhead: "
        f"{travel_delay:.2f}s travel + {resource_contention_delay:.2f}s resource/precedence "
        f"contention)." + sim_note
    )

    return CriticalPathBreakdown(
        strategy_name=schedule.strategy_name,
        critical_path_task_ids=list(dependency_critical_path.path_task_ids),
        scheduled_critical_chain_task_ids=chain_ids,
        by_order=dict(dependency_critical_path.by_order),
        theoretical_cp_duration=theoretical_cp,
        scheduled_makespan=scheduled_makespan,
        simulated_mean_makespan=sim_mean_makespan,
        resource_and_travel_delay=resource_and_travel_delay,
        travel_delay=travel_delay,
        resource_contention_delay=resource_contention_delay,
        stochastic_delay=stochastic_delay,
        total_delay_vs_theoretical=total_delay_vs_theoretical,
        critical_path_travel_time=float(cp_travel),
        total_schedule_travel_time=float(schedule.total_travel_time),
        explanation=explanation,
    )
