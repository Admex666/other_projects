"""Overview dashboard page for the Overcooked Kitchen Optimizer."""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import streamlit as st

_APP_DIR = Path(__file__).resolve().parent
if str(_APP_DIR) not in sys.path:
    sys.path.insert(0, str(_APP_DIR))

from _state import format_station_type, format_strategy_name, render_sidebar  # noqa: E402

st.set_page_config(
    page_title="Overcooked Kitchen Optimizer",
    page_icon="🍕",
    layout="wide",
)

st.title("🍕 Overcooked Kitchen Optimizer")
st.markdown(
    """
Welcome to the **Overcooked Kitchen Optimizer** — a visual planning and stress-testing tool
for busy kitchens. Instead of guessing who should chop, assemble, or bake next, this tool:

1. **Maps the kitchen layout** and calculates exact walking paths between stations.
2. **Plans the cooking workflow** using a mathematical scheduler (OR-Tools CP-SAT) that avoids
   station traffic jams and balances chef effort.
3. **Stress-tests the plan** across hundreds of simulated runs with realistic mistakes
   (wrong drops, collisions, burnt dishes) to measure reliability, bottlenecks, and risk.
"""
)

result = render_sidebar()

best_name = result.analytics.best_strategy or result.strategy_comparison.best_strategy
best_kpi = result.analytics.get_strategy(best_name)
best_sched = next(
    (s for s in result.all_schedules if s.strategy_name == best_name),
    result.optimized_schedule,
)
primary_bn_id = result.bottlenecks.primary_bottleneck_station
primary_bn_metric = next(
    (m for m in result.bottlenecks.rankings if m.station_id == primary_bn_id),
    result.bottlenecks.rankings[0] if result.bottlenecks.rankings else None,
)

# Scenario Card
st.subheader("Active Scenario")
scenario_col1, scenario_col2 = st.columns([2, 1])
with scenario_col1:
    st.info(
        f"**{result.config.scenario.name}** (`{result.config.scenario.id}`)  \n"
        f"{result.config.scenario.description or 'Configured kitchen scenario.'}  \n"
        f"• **Kitchen Grid:** {result.kitchen_map.width} × {result.kitchen_map.height} tiles "
        f"({len(result.kitchen_map.objects)} stations)  \n"
        f"• **Chefs:** {len(result.config.players)}  |  "
        f"**Orders:** {len(result.orders)}  |  "
        f"**Time Limit:** {result.config.scenario.time_horizon:.0f}s"
    )
with scenario_col2:
    st.markdown("**Reproducibility Fingerprint**")
    st.caption("Configuration Hash (SHA-256):")
    st.code(result.config.config_hash, language=None)
    st.caption(
        f"Simulation: {result.simulation_results.replications} runs | "
        f"Seed: {result.simulation_results.base_seed} | "
        f"Errors: {'On' if result.simulation_results.enable_errors else 'Off'} "
        f"({result.simulation_results.error_rate_multiplier:.1f}x)"
    )

# Executive KPI Summary
st.subheader("Executive Summary")
m1, m2, m3, m4 = st.columns(4)

with m1:
    st.metric(
        label="Recommended Strategy",
        value=format_strategy_name(best_name).split(" (")[0],
        delta=f"Makespan {best_sched.makespan:.1f}s ({best_sched.solver_status})",
        help=(
            "Best-performing scheduling strategy based on simulated expected score "
            "and completion."
        ),
    )

with m2:
    if best_kpi is not None:
        st.metric(
            label="Expected Score",
            value=f"{best_kpi.mean_score:.1f}",
            delta=f"P05–P95: {best_kpi.p05_score:.0f} to {best_kpi.p95_score:.0f}",
            help="Average score across all simulated replications, with 5th–95th percentile range.",
        )
    else:
        st.metric(label="Expected Score", value="N/A")

with m3:
    if best_kpi is not None:
        st.metric(
            label="Order Completion Probability",
            value=f"{best_kpi.risk.completion_probability:.1%}",
            delta=f"Target ({result.config.simulation.target_score:.0f}) prob: "
            f"{best_kpi.risk.target_score_probability:.1%}",
            help="Share of simulated runs where every order is delivered before the time limit.",
        )
    else:
        st.metric(label="Order Completion Probability", value="N/A")

with m4:
    if primary_bn_metric is not None:
        st.metric(
            label="Primary Bottleneck",
            value=primary_bn_metric.station_id,
            delta=f"{format_station_type(primary_bn_metric.station_type)} "
            f"({primary_bn_metric.utilization:.0%} busy)",
            help="Station constraining overall kitchen flow based on utilization, wait, and queue.",
        )
    else:
        st.metric(label="Primary Bottleneck", value="None")

# Strategy Comparison Overview Table
st.subheader("Strategy Comparison at a Glance")
kpi_by_name = {s.strategy_name: s for s in result.analytics.strategies}
comparison_rows: list[dict[str, str | float | int]] = []
for row in result.strategy_comparison.rows:
    kpi = kpi_by_name.get(row.strategy_name)
    comparison_rows.append(
        {
            "Strategy": format_strategy_name(row.strategy_name),
            "Solver Status": row.solver_status,
            "Planned Makespan (s)": round(row.makespan, 2),
            "Planned Travel (s)": round(row.total_travel_time, 2),
            "Workload Imbalance (s)": round(row.workload_imbalance, 2),
            "Sim Mean Score": round(kpi.mean_score, 1) if kpi is not None else 0.0,
            "Completion Rate (%)": (
                round(kpi.risk.completion_probability * 100.0, 1) if kpi is not None else 0.0
            ),
            "Mean Sim Makespan (s)": round(kpi.mean_makespan, 2) if kpi is not None else 0.0,
        }
    )

st.dataframe(pd.DataFrame(comparison_rows), width="stretch", hide_index=True)
if result.strategy_comparison.explanation:
    st.caption(result.strategy_comparison.explanation)

# Report Export
st.subheader("Optimization Report (`report.md`)")
dl_col, preview_col = st.columns([1, 3])
with dl_col:
    st.download_button(
        label="Download report.md",
        data=result.report_markdown,
        file_name="report.md",
        mime="text/markdown",
        type="primary",
        width="stretch",
        help="Download the full Markdown optimization, bottleneck, and risk report.",
    )
with preview_col:
    with st.expander("Preview generated report.md", expanded=False):
        st.markdown(result.report_markdown)

# Plain-Language Page Guide
st.subheader("Explore the Dashboard")
c1, c2, c3, c4, c5 = st.columns(5)
c1.markdown("**1. Kitchen Map**\n\nInspect the 9×7 layout, chef walking paths, and hotspots.")
c2.markdown(
    "**2. Production Flow**\n\nSee how ingredients combine into pizzas and where delays start."
)
c3.markdown("**3. Schedule**\n\nCompare chef & station timelines across all three strategies.")
c4.markdown("**4. Simulation**\n\nTest what-if changes to chef count, speed, and mistake rates.")
c5.markdown("**5. Analytics**\n\nReview KPIs, bottleneck rankings, and actionable risk advice.")
