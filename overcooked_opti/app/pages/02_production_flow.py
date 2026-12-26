"""Page 2: Production Flow DAG, Critical Path, and Contention Analysis."""

from __future__ import annotations

import sys
from pathlib import Path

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

from overcooked_optimizer.visualization.network_diagram import (  # noqa: E402
    create_production_flow_figure,
    get_production_mermaid,
)

st.set_page_config(
    page_title="Production Flow — Overcooked Optimizer",
    page_icon="🔄",
    layout="wide",
)

result = render_sidebar()

st.title("🔄 Production Flow & Dependency Graph")
st.markdown(
    "Explore how ingredients become finished pizzas, which steps can run in parallel, "
    "which chain forms the **critical path**, and where single-station sharing causes delays."
)

strategy_opts = get_strategy_options(result)
c_strat, c_mode = st.columns([1, 2])
with c_strat:
    selected_strategy = st.selectbox(
        "Schedule Context",
        options=strategy_opts,
        index=0,
        format_func=format_strategy_name,
        key="flow_strategy_selector",
        help="Determines scheduled task timings and station contention sequence edges.",
    )

active_schedule = get_schedule_by_name(result, selected_strategy)
max_makespan = max(1.0, float(active_schedule.makespan))

with c_mode:
    selection_mode = st.radio(
        "Task Progress Highlight Mode",
        options=["Time Scrubber (along schedule)", "Manual Task Selection"],
        horizontal=True,
        key="flow_progress_mode",
    )

all_task_ids = sorted(str(n) for n in result.dependency_graph.nodes)
completed_ids: set[str] = set()

if selection_mode == "Time Scrubber (along schedule)":
    scrub_time = float(
        st.slider(
            "Elapsed Time Scrubber (seconds)",
            min_value=0.0,
            max_value=round(max_makespan, 2),
            value=0.0,
            step=0.5,
            key="flow_time_scrubber",
            help="Slide forward to watch tasks move from Pending (dark/red) to Completed (green).",
        )
    )
    completed_ids = {
        st_task.task_id
        for st_task in active_schedule.scheduled_tasks
        if st_task.end_time <= scrub_time + 1e-6
    }
else:
    selected_done = st.multiselect(
        "Mark Tasks as Completed",
        options=all_task_ids,
        default=[],
        key="flow_manual_completed",
    )
    completed_ids = set(selected_done)

st.caption(
    f"**Progress:** {len(completed_ids)} / {len(all_task_ids)} tasks completed  |  "
    f"**Remaining:** {len(all_task_ids) - len(completed_ids)} tasks pending"
)

flow_fig = create_production_flow_figure(
    dependency_graph=result.dependency_graph,
    critical_path=result.critical_path,
    schedule=active_schedule,
    completed_task_ids=completed_ids,
)
st.plotly_chart(flow_fig, width="stretch")

# Summary Cards: Critical Path vs Contention Delays
st.subheader("Critical Path vs. Contention Delays")
cp_bd = result.critical_path_breakdown
k1, k2, k3, k4 = st.columns(4)
k1.metric(
    "Theoretical Critical Path",
    f"{result.critical_path.duration:.2f}s",
    help="Longest recipe dependency chain ignoring chef movement and shared station queues.",
)
k2.metric(
    f"Scheduled Makespan ({selected_strategy})",
    f"{active_schedule.makespan:.2f}s",
    delta=f"+{max(0.0, active_schedule.makespan - result.critical_path.duration):.2f}s overhead",
    help="Actual planned finish time including walking and station capacity limits.",
)
k3.metric(
    "Travel + Contention (Recommended)",
    f"{cp_bd.resource_and_travel_delay:.2f}s",
    delta=f"Travel: {cp_bd.travel_delay:.2f}s | Contention: {cp_bd.resource_contention_delay:.2f}s",
    help="Gap between theoretical critical path and planned makespan.",
)
k4.metric(
    "Simulated Mean Makespan",
    f"{cp_bd.simulated_mean_makespan:.2f}s" if cp_bd.simulated_mean_makespan is not None else "N/A",
    delta=f"{cp_bd.stochastic_delay:+.2f}s stochastic delay"
    if cp_bd.simulated_mean_makespan is not None
    else None,
    help="Average finish time under random mistakes and queue waits.",
)

# Plain-language explanation
st.subheader("How to Read This Production Process")
exp1, exp2 = st.columns(2)
with exp1:
    st.info(
        "**Recipe Workflow & Parallelism**\n\n"
        "Each pizza requires three parallel preparation branches — **preparing dough**, "
        "**chopping tomato**, and **chopping cheese** — before **assembly**, "
        "**baking in the oven**, "
        "and **delivery**. Because tomato and cheese both need the single chopping board "
        "(highlighted with orange diamonds and dotted lines), they cannot run simultaneously "
        "even though they have no recipe dependency on each other."
    )
with exp2:
    st.success(
        f"**Critical Path & Resource Delays**\n\n"
        f"{result.critical_path.explanation}\n\n"
        f"{cp_bd.explanation}"
    )

# Mermaid source viewer
with st.expander("View Mermaid Flowchart Source", expanded=False):
    recipe_ids = sorted(result.config.recipes.keys())
    mermaid_scope = st.radio(
        "Mermaid Diagram Scope",
        options=["Single Recipe", "Full Multi-Order DAG"],
        horizontal=True,
        key="flow_mermaid_scope",
    )
    if mermaid_scope == "Single Recipe" and recipe_ids:
        chosen_recipe = st.selectbox("Recipe", options=recipe_ids, key="flow_mermaid_recipe")
        mermaid_src = get_production_mermaid(
            recipes=result.config.recipes,
            recipe_id=chosen_recipe,
            mechanics=result.config.mechanics,
        )
    else:
        mermaid_src = get_production_mermaid(dependency_graph=result.dependency_graph)
    st.code(mermaid_src, language="mermaid")
