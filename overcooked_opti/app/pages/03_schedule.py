"""Page 3: Gantt Schedule Timeline & Multi-Strategy Comparison."""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import streamlit as st

_APP_DIR = Path(__file__).resolve().parents[1]
if str(_APP_DIR) not in sys.path:
    sys.path.insert(0, str(_APP_DIR))

from _state import (  # noqa: E402
    format_strategy_name,
    get_schedule_by_name,
    get_strategy_options,
    render_sidebar,
)

from overcooked_optimizer.simulation.events import SimulationRunResult  # noqa: E402
from overcooked_optimizer.visualization.gantt import create_gantt_figure  # noqa: E402

st.set_page_config(
    page_title="Schedule — Overcooked Optimizer",
    page_icon="📅",
    layout="wide",
)

result = render_sidebar()

st.title("📅 Chef & Station Schedule (Gantt)")
st.markdown(
    "Compare how each scheduling strategy assigns chefs and shared kitchen stations over time, "
    "and inspect how random mistakes or queue waits alter a planned schedule."
)

strategy_opts = get_strategy_options(result)
c1, c2, c3 = st.columns([1.2, 1.3, 1.2])

with c1:
    selected_strategy = st.selectbox(
        "Scheduling Strategy",
        options=strategy_opts,
        index=0,
        format_func=format_strategy_name,
        key="sched_strategy_selector",
    )

with c2:
    timeline_mode = st.radio(
        "Timeline View",
        options=["Planned Schedule", "Sample Simulated Execution"],
        horizontal=True,
        key="sched_timeline_mode",
        help="Switch between the deterministic optimizer plan and an actual stochastic simulation.",
    )

active_schedule = get_schedule_by_name(result, selected_strategy)
sim_summary = next(
    (s for s in result.simulation_results.summaries if s.strategy_name == selected_strategy),
    None,
)

selected_sim_run: SimulationRunResult | None = None
if timeline_mode == "Sample Simulated Execution" and sim_summary is not None and sim_summary.runs:
    # Default to the first replication with errors if available so recovery bars are visible.
    default_rep_idx = next(
        (idx for idx, run in enumerate(sim_summary.runs) if run.error_count > 0),
        0,
    )
    with c3:
        rep_idx = int(
            st.number_input(
                "Simulation Replication Index",
                min_value=0,
                max_value=len(sim_summary.runs) - 1,
                value=default_rep_idx,
                step=1,
                key="sched_sim_rep_idx",
                help="Pick any Monte Carlo replication to inspect its exact simulated timeline.",
            )
        )
    selected_sim_run = sim_summary.runs[rep_idx]

gantt_fig = create_gantt_figure(
    schedule=active_schedule,
    kitchen_map=result.kitchen_map,
    sim_run=selected_sim_run,
)
st.plotly_chart(gantt_fig, width="stretch")

# Legend explanation for the 5 visual categories
st.caption(
    "**Gantt Categories:** "
    "🔵 **Movement** (walking between stations) · "
    "🟢 **Manual processing** (chopping, assembling, prepping, delivering) · "
    "🟠 **Automatic processing** (unattended oven baking while chefs are free) · "
    "⚪ **Waiting** (idle or waiting for a busy station) · "
    "🔴 **Recovery** (time spent fixing errors or reworking)"
)

# Schedule KPIs + Strategy Explanation
m1, m2, m3, m4 = st.columns(4)
m1.metric("Planned Makespan", f"{active_schedule.makespan:.2f}s")
m2.metric("Total Travel Time", f"{active_schedule.total_travel_time:.2f}s")
m3.metric("Total Idle Time", f"{active_schedule.total_idle_time:.2f}s")
m4.metric("Workload Imbalance", f"{active_schedule.workload_imbalance:.2f}s")

if selected_sim_run is not None:
    st.info(
        f"**Simulated Replication #{selected_sim_run.seed - result.simulation_results.base_seed} "
        f"(Seed {selected_sim_run.seed}):** "
        f"Makespan = **{selected_sim_run.makespan:.2f}s**, "
        f"Score = **{selected_sim_run.score:.1f}**, "
        f"Errors = **{selected_sim_run.error_count}**, "
        f"Recovery Time = **{selected_sim_run.total_recovery_time:.2f}s**, "
        f"Station Wait = **{selected_sim_run.total_station_wait_time:.2f}s**."
    )

st.subheader("Why Were Tasks Assigned This Way?")
st.success(
    active_schedule.explanation
    or f"Strategy '{selected_strategy}' scheduled {len(active_schedule.scheduled_tasks)} tasks."
)

# StrategyComparisonResult table
st.subheader("Strategy Comparison Table")
comp_rows = [
    {
        "Strategy": format_strategy_name(r.strategy_name),
        "Objective": r.objective_mode,
        "Solver Status": r.solver_status,
        "Tasks": r.tasks_scheduled,
        "Makespan (s)": round(r.makespan, 2),
        "Travel Time (s)": round(r.total_travel_time, 2),
        "Idle Time (s)": round(r.total_idle_time, 2),
        "Imbalance (s)": round(r.workload_imbalance, 2),
        "Delta vs Best (s)": round(r.makespan_delta_vs_best, 2),
        "Improvement vs Naive (%)": (
            f"{r.makespan_improvement_pct_vs_naive:+.1f}%"
            if r.makespan_improvement_pct_vs_naive is not None
            else "-"
        ),
    }
    for r in result.strategy_comparison.rows
]
st.dataframe(pd.DataFrame(comp_rows), width="stretch", hide_index=True)
if result.strategy_comparison.explanation:
    st.caption(result.strategy_comparison.explanation)

with st.expander("Detailed Task-by-Task Schedule", expanded=False):
    ordered_tasks = sorted(
        active_schedule.scheduled_tasks,
        key=lambda t: (t.start_time, t.end_time, t.task_id),
    )
    task_df = pd.DataFrame(
        [
            {
                "Task ID": t.task_id,
                "Order": t.order_id,
                "Operation": t.operation,
                "Chef": t.assigned_player or "-",
                "Station": t.assigned_station or "-",
                "Start (s)": round(t.start_time, 2),
                "End (s)": round(t.end_time, 2),
                "Travel (s)": round(t.travel_time, 2),
                "Interaction (s)": round(t.interaction_time, 2),
                "Processing (s)": round(t.processing_time, 2),
            }
            for t in ordered_tasks
        ]
    )
    st.dataframe(task_df, width="stretch", hide_index=True)
