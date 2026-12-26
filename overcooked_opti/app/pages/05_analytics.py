"""Page 5: Operational KPIs, Bottleneck Analysis, Critical Path, and Risk Report."""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import streamlit as st

_APP_DIR = Path(__file__).resolve().parents[1]
if str(_APP_DIR) not in sys.path:
    sys.path.insert(0, str(_APP_DIR))

from _state import (  # noqa: E402
    format_station_type,
    format_strategy_name,
    get_schedule_by_name,
    get_strategy_options,
    render_sidebar,
)

from overcooked_optimizer.analytics.critical_path import analyze_critical_path  # noqa: E402
from overcooked_optimizer.visualization.charts import (  # noqa: E402
    create_bottleneck_ranking_figure,
    create_utilization_figure,
    create_workload_balance_figure,
)

st.set_page_config(
    page_title="Analytics — Overcooked Optimizer",
    page_icon="📊",
    layout="wide",
)

result = render_sidebar()

st.title("📊 Kitchen Performance & Bottleneck Analytics")
st.markdown(
    "Understand **what limits kitchen throughput**, how chef effort is balanced, "
    "where critical-path delays arise, and what operational risks remain."
)

strategy_opts = get_strategy_options(result)
default_best = result.analytics.best_strategy
default_idx = strategy_opts.index(default_best) if default_best in strategy_opts else 0

selected_strategy = st.selectbox(
    "Inspect Strategy KPIs",
    options=strategy_opts,
    index=default_idx,
    format_func=format_strategy_name,
    key="analytics_strategy_selector",
)

kpi = result.analytics.get_strategy(selected_strategy) or (
    result.analytics.strategies[0] if result.analytics.strategies else None
)
risk_profile = result.risk_report.get_profile(selected_strategy)
selected_sched = get_schedule_by_name(result, selected_strategy)
selected_sim_summary = next(
    (s for s in result.simulation_results.summaries if s.strategy_name == selected_strategy),
    None,
)

# 1. KPI Cards across 4 Categories
if kpi is not None:
    st.subheader("Key Performance Indicators")
    tab_prod, tab_log, tab_util, tab_risk = st.tabs(
        ["Production", "Logistics", "Resource Utilization", "Risk"]
    )

    with tab_prod:
        p1, p2, p3, p4, p5 = st.columns(5)
        p1.metric(
            "Orders Completed (Mean)",
            f"{kpi.production.orders_completed:.2f} / {kpi.production.total_orders}",
            help="Average number of orders completed before the time limit.",
        )
        p2.metric(
            "Orders Missed (Mean)",
            f"{kpi.production.orders_missed:.2f}",
            help="Average orders not delivered before their deadline or horizon.",
        )
        p3.metric(
            "Throughput",
            f"{kpi.production.throughput_per_minute:.2f} / min",
            help="Completed orders per minute of kitchen operation.",
        )
        p4.metric(
            "Avg Cycle Time",
            f"{kpi.production.production_cycle_time:.2f}s",
            help="Average elapsed time per completed order.",
        )
        p5.metric(
            "Avg Work-in-Progress",
            f"{kpi.production.work_in_progress:.2f}",
            help="Time-weighted average number of active orders inside the kitchen.",
        )

    with tab_log:
        l1, l2, l3, l4, l5 = st.columns(5)
        l1.metric(
            "Travel Distance",
            f"{kpi.logistics.total_player_travel_distance:.1f} tiles",
            help="Total planned tile steps walked across all chefs.",
        )
        l2.metric(
            "Mean Travel Time",
            f"{kpi.logistics.total_travel_time:.2f}s",
            help="Average simulated walking time spent moving between stations.",
        )
        l3.metric(
            "Collisions (Mean)",
            f"{kpi.logistics.number_of_collisions:.2f}",
            help="Simulated movement collisions plus structural schedule overlaps.",
        )
        l4.metric(
            "Station Wait Time",
            f"{kpi.logistics.station_waiting_time:.2f}s",
            help="Total simulated time chefs spent waiting in station queues.",
        )
        l5.metric(
            "Item Transfers",
            f"{kpi.logistics.item_transfer_count:.1f}",
            help="Number of handoffs/transitions between stations across tasks.",
        )

    with tab_util:
        u1, u2, u3, u4 = st.columns(4)
        u1.metric(
            "Mean Chef Utilization",
            f"{kpi.resource_utilization.mean_player_utilization:.1%}",
            help="Fraction of available time chefs spend actively moving or working.",
        )
        u2.metric(
            "Mean Station Utilization",
            f"{kpi.resource_utilization.mean_station_utilization:.1%}",
            help="Average occupancy across kitchen stations.",
        )
        u3.metric(
            "Total Chef Idle Time",
            f"{kpi.resource_utilization.total_idle_time:.2f}s",
            help="Unblocked time chefs spend waiting with no task in progress.",
        )
        u4.metric(
            "Top Utilized Station",
            kpi.resource_utilization.bottleneck_station_id or "None",
            delta=f"{kpi.resource_utilization.bottleneck_utilization:.1%} busy",
            help="Station with the highest busy-time utilization.",
        )

    with tab_risk:
        r1, r2, r3, r4, r5 = st.columns(5)
        r1.metric(
            "Mean Errors / Run",
            f"{kpi.risk.error_count:.2f}",
            help="Average number of random kitchen mistakes per simulated run.",
        )
        r2.metric(
            "Mean Recovery Time",
            f"{kpi.risk.recovery_time:.2f}s",
            help="Average time lost recovering from mistakes per run.",
        )
        r3.metric(
            "Rework Ratio",
            f"{kpi.risk.rework_ratio:.1%}",
            help="Share of executed tasks requiring rework due to mistakes or burns.",
        )
        r4.metric(
            "Completion Probability",
            f"{kpi.risk.completion_probability:.1%}",
            help="Probability of completing all orders within the time horizon.",
        )
        r5.metric(
            "Target Score Probability",
            f"{kpi.risk.target_score_probability:.1%}",
            help=(
                f"Probability of reaching target score "
                f"({result.config.simulation.target_score:.0f})."
            ),
        )

# 2. Bottleneck Ranking & Plain-Language Explanation
st.subheader("Bottleneck Analysis")
bn_col1, bn_col2 = st.columns([1.4, 1])
with bn_col1:
    st.plotly_chart(
        create_bottleneck_ranking_figure(result.bottlenecks, strategy_name=selected_strategy),
        width="stretch",
    )
with bn_col2:
    bn_expl = result.bottlenecks.explanations_by_strategy.get(
        selected_strategy,
        result.bottlenecks.explanation,
    )
    st.info(f"**Why This Station Limits Throughput**\n\n{bn_expl}")

    bn_rows = result.bottlenecks.by_strategy.get(
        selected_strategy,
        result.bottlenecks.rankings,
    )
    if bn_rows:
        st.dataframe(
            pd.DataFrame(
                [
                    {
                        "Rank": m.rank,
                        "Station": m.station_id,
                        "Type": format_station_type(m.station_type),
                        "Util (%)": round(m.utilization * 100.0, 1),
                        "Mean Wait (s)": round(m.mean_wait_time, 2),
                        "Max Queue": round(m.mean_max_queue, 2),
                        "Score": round(m.composite_score, 3),
                    }
                    for m in bn_rows
                ]
            ),
            width="stretch",
            hide_index=True,
        )

# 3. Critical Path Breakdown
st.subheader("Critical Path Breakdown")
cp_bd = analyze_critical_path(
    dependency_critical_path=result.critical_path,
    schedule=selected_sched,
    sim_summary=selected_sim_summary,
)
cp1, cp2, cp3, cp4 = st.columns(4)
cp1.metric("Theoretical DAG Critical Path", f"{cp_bd.theoretical_cp_duration:.2f}s")
cp2.metric("Travel Delay Component", f"{cp_bd.travel_delay:.2f}s")
cp3.metric("Resource Contention Delay", f"{cp_bd.resource_contention_delay:.2f}s")
cp4.metric(
    "Stochastic Delay (Sim vs Plan)",
    f"{cp_bd.stochastic_delay:+.2f}s" if cp_bd.simulated_mean_makespan is not None else "N/A",
)
st.caption(cp_bd.explanation)

# 4. Resource Utilization & Player Workload Balance
st.subheader("Resource Utilization & Chef Workload Balance")
u_col, w_col = st.columns(2)
with u_col:
    st.plotly_chart(
        create_utilization_figure(result.analytics, strategy_name=selected_strategy),
        width="stretch",
    )
with w_col:
    st.plotly_chart(
        create_workload_balance_figure(result.analytics),
        width="stretch",
    )

# 5. Risk Analysis Summary & Recommendations
st.subheader("Operational Risk & Actionable Recommendations")
risk_col, rec_col = st.columns([1.2, 1])

with risk_col:
    if risk_profile is not None:
        st.markdown(
            f"- **Most Common Failure:** `{risk_profile.most_common_failure or 'none'}`  \n"
            f"- **Score Tail Spread (P95 − P05):** {risk_profile.tail_spread:.2f} "
            f"(min {risk_profile.min_score:.1f} to max {risk_profile.max_score:.1f})  \n"
            f"- **Mean Recovery Time:** {risk_profile.mean_recovery_time:.2f}s  |  "
            f"**Mean Rework Time:** {risk_profile.mean_rework_time:.2f}s"
        )
        if risk_profile.failure_breakdown:
            st.dataframe(
                pd.DataFrame(
                    [
                        {
                            "Failure Type": item.error_type,
                            "Occurrences": item.total_occurrences,
                            "Mean / Run": round(item.mean_per_run, 3),
                            "Share (%)": round(item.share_of_errors * 100.0, 1),
                            "Mean Impact (s)": round(item.mean_recovery_impact, 2),
                            "Rework": "Yes" if item.requires_rework else "No",
                        }
                        for item in risk_profile.failure_breakdown
                    ]
                ),
                width="stretch",
                hide_index=True,
            )
    else:
        st.info("No risk profile available for this strategy.")

with rec_col:
    st.markdown("**Recommendations**")
    recs = (
        risk_profile.recommendations
        if risk_profile is not None and risk_profile.recommendations
        else result.risk_report.recommendations
    )
    for idx, rec in enumerate(recs, start=1):
        st.markdown(f"{idx}. {rec}")
    if result.risk_report.summary_explanation:
        st.caption(result.risk_report.summary_explanation)
