"""Page 4: Monte Carlo Simulation & What-If Scenario Explorer."""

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
    render_sidebar,
    run_what_if_pipeline,
)

from overcooked_optimizer.visualization.charts import (  # noqa: E402
    create_completion_rate_figure,
    create_error_frequency_figure,
    create_score_distribution_figure,
    create_strategy_comparison_figure,
)

st.set_page_config(
    page_title="Simulation — Overcooked Optimizer",
    page_icon="🎲",
    layout="wide",
)

base_result = render_sidebar()

st.title("🎲 Monte Carlo Simulation & What-If Lab")
st.markdown(
    "Stress-test strategies across hundreds of randomized kitchen executions. "
    "Adjust chef count, walking speed, or mistake rates below to see how resilient each plan is."
)

base_sim = base_result.config.simulation
base_speed = float(base_result.config.mechanics.movement.base_speed)
base_players = len(base_result.config.players)
active_obj = str(
    st.session_state.get("active_pipeline_params", {}).get("objective_mode", "makespan")
)
active_cfg_dir = str(
    st.session_state.get("active_pipeline_params", {}).get("config_dir", "config")
)

with st.expander("What-If Simulation Controls", expanded=True):
    c1, c2, c3 = st.columns(3)
    sim_replications = int(
        c1.slider(
            "Number of Replications",
            min_value=50,
            max_value=1000,
            value=min(1000, max(50, int(base_sim.replications))),
            step=50,
            key="sim_page_replications",
            help="More replications give tighter confidence on rare tail events.",
        )
    )
    sim_seed = int(
        c2.number_input(
            "Random Seed",
            min_value=0,
            max_value=999_999,
            value=int(base_sim.seed),
            step=1,
            key="sim_page_seed",
        )
    )
    sim_enable_errors = c3.checkbox(
        "Enable Stochastic Errors",
        value=bool(base_sim.enable_errors),
        key="sim_page_enable_errors",
    )

    c4, c5, c6 = st.columns(3)
    sim_error_mult = float(
        c4.slider(
            "Error Rate Multiplier",
            min_value=0.0,
            max_value=3.0,
            value=float(base_sim.error_rate_multiplier),
            step=0.1,
            disabled=not sim_enable_errors,
            key="sim_page_error_mult",
        )
    )
    sim_speed = float(
        c5.slider(
            "Movement Speed (tiles/sec)",
            min_value=0.5,
            max_value=5.0,
            value=min(5.0, max(0.5, base_speed)),
            step=0.25,
            key="sim_page_speed",
            help="How fast chefs walk between stations in tiles per second.",
        )
    )
    sim_num_players = int(
        c6.slider(
            "Number of Chefs (Players)",
            min_value=1,
            max_value=4,
            value=min(4, max(1, base_players)),
            step=1,
            key="sim_page_num_players",
            help="Test solo (1 chef), standard (2 chefs), or extra staffing (3–4 chefs).",
        )
    )

    matches_base = (
        sim_replications == int(base_sim.replications)
        and sim_seed == int(base_sim.seed)
        and sim_enable_errors == bool(base_sim.enable_errors)
        and abs(sim_error_mult - float(base_sim.error_rate_multiplier)) < 1e-9
        and abs(sim_speed - base_speed) < 1e-9
        and sim_num_players == base_players
    )

    run_what_if_clicked = st.button(
        "Run What-If Simulation",
        type="primary",
        disabled=matches_base,
        key="sim_page_run_btn",
    )

if matches_base:
    sim_view_result = base_result
else:
    if run_what_if_clicked:
        sim_view_result = run_what_if_pipeline(
            config_directory=active_cfg_dir,
            config_hash=base_result.config.config_hash,
            objective_mode=active_obj,
            replications=sim_replications,
            seed=sim_seed,
            error_rate_multiplier=sim_error_mult,
            enable_errors=sim_enable_errors,
            movement_speed=sim_speed,
            num_players=sim_num_players,
        )
        st.session_state["what_if_result"] = sim_view_result
        st.session_state["what_if_sig"] = (
            active_cfg_dir,
            base_result.config.config_hash,
            active_obj,
            sim_replications,
            sim_seed,
            sim_error_mult,
            sim_enable_errors,
            sim_speed,
            sim_num_players,
        )
    elif (
        "what_if_result" in st.session_state
        and st.session_state.get("what_if_sig")
        == (
            active_cfg_dir,
            base_result.config.config_hash,
            active_obj,
            sim_replications,
            sim_seed,
            sim_error_mult,
            sim_enable_errors,
            sim_speed,
            sim_num_players,
        )
    ):
        sim_view_result = st.session_state["what_if_result"]
    else:
        st.info(
            "What-if parameters differ from the active baseline — click **Run What-If Simulation** "
            "above to recompute with the adjusted controls. Showing baseline results below."
        )
        sim_view_result = base_result

mc = sim_view_result.simulation_results

# Monte Carlo Summary Table
st.subheader("Monte Carlo Summary Metrics")
summary_rows = [
    {
        "Strategy": format_strategy_name(s.strategy_name),
        "Replications": s.replications,
        "Mean Score": round(s.mean_score, 2),
        "Median Score": round(s.median_score, 2),
        "Std Dev": round(s.std_score, 2),
        "P05 Score": round(s.p05_score, 2),
        "P95 Score": round(s.p95_score, 2),
        "Completion Prob (%)": round(s.all_orders_completion_probability * 100.0, 1),
        "Target Score Prob (%)": round(s.target_score_probability * 100.0, 1),
        "Mean Makespan (s)": round(s.mean_makespan, 2),
        "Mean Errors": round(s.mean_errors, 2),
        "Mean Recovery (s)": round(s.mean_recovery_time, 2),
    }
    for s in mc.summaries
]
st.dataframe(pd.DataFrame(summary_rows), width="stretch", hide_index=True)

# 4 Simulation Charts
ch1, ch2 = st.columns(2)
with ch1:
    st.plotly_chart(create_score_distribution_figure(mc), width="stretch")
with ch2:
    st.plotly_chart(create_completion_rate_figure(mc), width="stretch")

ch3, ch4 = st.columns(2)
with ch3:
    st.plotly_chart(
        create_error_frequency_figure(sim_view_result.risk_report),
        width="stretch",
    )
with ch4:
    st.plotly_chart(
        create_strategy_comparison_figure(mc, sim_view_result.analytics),
        width="stretch",
    )
