"""Shared Streamlit session state, caching, and engine-invocation helpers.

This module contains ZERO optimization, pathfinding, simulation, or KPI logic.
It solely coordinates UI state and delegates all computation to ``overcooked_optimizer``
pipeline and engine modules.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import streamlit as st

_APP_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _APP_DIR.parent
_SRC_DIR = _REPO_ROOT / "src"
for _path_str in (str(_REPO_ROOT), str(_SRC_DIR)):
    if _path_str not in sys.path:
        sys.path.insert(0, _path_str)

from overcooked_optimizer.analytics import (  # noqa: E402
    analyze_critical_path,
    analyze_risks,
    calculate_kpis,
    identify_bottlenecks,
)
from overcooked_optimizer.config import ConfigurationError, load_configuration  # noqa: E402
from overcooked_optimizer.map_engine import build_map, build_navigation_graph  # noqa: E402
from overcooked_optimizer.models import AppConfig, PlayerConfig, Position, ScheduleResult  # noqa: E402
from overcooked_optimizer.optimization import compare_strategies, optimize_schedule  # noqa: E402
from overcooked_optimizer.pipeline import PipelineResult, run_pipeline  # noqa: E402
from overcooked_optimizer.production import (  # noqa: E402
    build_dependency_graph,
    calculate_critical_path,
    generate_tasks,
)
from overcooked_optimizer.scheduling import generate_baseline_schedules  # noqa: E402
from overcooked_optimizer.simulation import run_monte_carlo  # noqa: E402
from overcooked_optimizer.visualization import (  # noqa: E402
    generate_markdown_report,
    generate_visualizations,
)

OBJECTIVE_MODES: tuple[str, ...] = (
    "makespan",
    "travel_time",
    "idle_time",
    "balanced_workload",
    "robustness",
)

OBJECTIVE_LABELS: dict[str, str] = {
    "makespan": "Fastest Completion (makespan)",
    "travel_time": "Minimal Walking (travel_time)",
    "idle_time": "Minimal Idle Waiting (idle_time)",
    "balanced_workload": "Balanced Chef Workload (balanced_workload)",
    "robustness": "Balanced & Error-Resilient (robustness)",
}

STRATEGY_LABELS: dict[str, str] = {
    "optimized": "Optimized (CP-SAT Solver)",
    "naive": "Naive (Nearest Task)",
    "role_based": "Role-Based (Fixed Roles)",
}

STATION_TYPE_LABELS: dict[str, str] = {
    "ingredient_storage": "Ingredient Storage",
    "chopping_board": "Chopping Board",
    "assembly_counter": "Assembly Counter",
    "oven": "Oven",
    "plate_storage": "Plate Storage",
    "sink": "Sink",
    "delivery": "Delivery Window",
    "floor": "Walkable Floor",
    "wall": "Wall",
}


def format_strategy_name(strategy_name: str) -> str:
    """Return a user-friendly label for a scheduling strategy."""
    return STRATEGY_LABELS.get(strategy_name, strategy_name.replace("_", " ").title())


def format_station_type(station_type: str) -> str:
    """Return a user-friendly label for a kitchen station type."""
    return STATION_TYPE_LABELS.get(station_type, station_type.replace("_", " ").title())


def get_default_params(config_dir: str = "config") -> dict[str, Any]:
    """Read initial UI defaults from YAML config without hardcoding runtime values."""
    try:
        cfg = load_configuration(config_dir)
        return {
            "config_dir": config_dir,
            "objective_mode": "makespan",
            "replications": int(cfg.simulation.replications),
            "seed": int(cfg.simulation.seed),
            "error_rate_multiplier": float(cfg.simulation.error_rate_multiplier),
            "enable_errors": bool(cfg.simulation.enable_errors),
        }
    except Exception:
        return {
            "config_dir": config_dir,
            "objective_mode": "makespan",
            "replications": 500,
            "seed": 42,
            "error_rate_multiplier": 1.0,
            "enable_errors": True,
        }


@st.cache_resource(show_spinner="Optimizing kitchen schedule and running Monte Carlo simulation...")
def cached_run_pipeline(
    config_directory: str,
    config_hash: str,
    objective_mode: str,
    replications: int,
    seed: int,
    error_rate_multiplier: float,
    enable_errors: bool,
) -> PipelineResult:
    """Execute and cache the full pipeline keyed on inputs and configuration hash."""
    _ = config_hash  # Included in cache key so YAML edits invalidate stale results.
    return run_pipeline(
        config_directory=config_directory,
        objective_mode=objective_mode,
        replications=replications,
        seed=seed,
        error_rate_multiplier=error_rate_multiplier,
        enable_errors=enable_errors,
        export=False,
    )


def _clone_players_for_what_if(
    base_config: AppConfig,
    movement_speed: float,
    num_players: int,
) -> list[PlayerConfig]:
    """Construct an in-memory player list for what-if simulation controls."""
    base_players = base_config.players
    template = base_players[0]
    updated: list[PlayerConfig] = []

    for player in base_players[:num_players]:
        updated.append(player.model_copy(update={"movement_speed": float(movement_speed)}))

    if len(updated) < num_players:
        occupied: set[Position] = {p.start_position for p in updated}
        walkable_spots: list[Position] = [
            (x, y)
            for y in range(base_config.kitchen_map.height)
            for x in range(base_config.kitchen_map.width)
            if base_config.kitchen_map.is_walkable(x, y) and (x, y) not in occupied
        ]
        while len(updated) < num_players:
            idx = len(updated) + 1
            pos = walkable_spots.pop(0) if walkable_spots else template.start_position
            updated.append(
                PlayerConfig(
                    id=f"player_{idx}",
                    name=f"Chef {chr(64 + idx)}",
                    start_position=pos,
                    movement_speed=float(movement_speed),
                    interaction_time=template.interaction_time,
                    skill_multiplier=template.skill_multiplier,
                )
            )
    return updated


@st.cache_resource(show_spinner="Running what-if simulation scenario...")
def run_what_if_pipeline(
    config_directory: str,
    config_hash: str,
    objective_mode: str,
    replications: int,
    seed: int,
    error_rate_multiplier: float,
    enable_errors: bool,
    movement_speed: float,
    num_players: int,
) -> PipelineResult:
    """Re-run optimization and Monte Carlo simulation with in-memory player/speed overrides."""
    _ = config_hash
    base_config = load_configuration(config_directory)

    updated_players = _clone_players_for_what_if(
        base_config=base_config,
        movement_speed=movement_speed,
        num_players=num_players,
    )
    updated_sim = base_config.simulation.model_copy(
        update={
            "replications": int(replications),
            "seed": int(seed),
            "error_rate_multiplier": float(error_rate_multiplier),
            "enable_errors": bool(enable_errors),
        }
    )
    updated_movement = base_config.mechanics.movement.model_copy(
        update={"base_speed": float(movement_speed)}
    )
    updated_mechanics = base_config.mechanics.model_copy(
        update={"movement": updated_movement}
    )
    updated_map_movement = base_config.map_config.movement.model_copy(
        update={"speed_tiles_per_second": float(movement_speed)}
    )
    updated_map_config = base_config.map_config.model_copy(
        update={"movement": updated_map_movement}
    )
    updated_scenario = base_config.scenario.model_copy(
        update={"player_count": len(updated_players)}
    )

    kitchen_map = build_map(updated_map_config)
    config = base_config.model_copy(
        update={
            "scenario": updated_scenario,
            "map_config": updated_map_config,
            "kitchen_map": kitchen_map,
            "players": updated_players,
            "mechanics": updated_mechanics,
            "simulation": updated_sim,
        }
    )

    navigation_graph = build_navigation_graph(
        kitchen_map,
        tile_size=config.mechanics.movement.tile_size,
    )
    orders = list(config.orders)
    tasks = generate_tasks(
        orders=orders,
        recipes=config.recipes,
        kitchen_map=kitchen_map,
        mechanics=config.mechanics,
    )
    tasks_by_id = {task.id: task for task in tasks}
    dependency_graph = build_dependency_graph(
        tasks=tasks,
        kitchen_map=kitchen_map,
        recipes=config.recipes,
        orders=orders,
    )
    critical_path = calculate_critical_path(dependency_graph)

    baseline_schedules = generate_baseline_schedules(
        tasks=tasks,
        graph=dependency_graph,
        players=config.players,
        kitchen_map=kitchen_map,
        mechanics=config.mechanics,
        map_graph=navigation_graph,
        time_horizon=config.scenario.time_horizon,
    )
    optimized_schedule = optimize_schedule(
        tasks=tasks,
        graph=dependency_graph,
        players=config.players,
        kitchen_map=kitchen_map,
        mechanics=config.mechanics,
        objective_mode=objective_mode,
        time_horizon=config.scenario.time_horizon,
        map_graph=navigation_graph,
    )

    all_schedules = [*baseline_schedules, optimized_schedule]
    strategy_comparison = compare_strategies(all_schedules)
    simulation_results = run_monte_carlo(
        strategies=all_schedules,
        config=config,
        replications=config.simulation.replications,
        seed=config.simulation.seed,
        tasks_by_id=tasks_by_id,
        error_rate_multiplier=config.simulation.error_rate_multiplier,
        enable_errors=config.simulation.enable_errors,
    )
    analytics = calculate_kpis(
        simulation_results=simulation_results,
        schedules=all_schedules,
        config=config,
        critical_path=critical_path,
    )
    risk_report = analyze_risks(
        simulation_results=simulation_results,
        config=config,
    )
    bottlenecks = identify_bottlenecks(
        metrics=analytics,
        simulation_results=simulation_results,
        config=config,
        schedules=all_schedules,
    )
    recommended_schedule = next(
        (s for s in all_schedules if s.strategy_name == analytics.best_strategy),
        optimized_schedule,
    )
    recommended_sim_summary = next(
        (
            s
            for s in simulation_results.summaries
            if s.strategy_name == recommended_schedule.strategy_name
        ),
        None,
    )
    critical_path_breakdown = analyze_critical_path(
        dependency_critical_path=critical_path,
        schedule=recommended_schedule,
        sim_summary=recommended_sim_summary,
    )
    visualizations = generate_visualizations(
        kitchen_map=kitchen_map,
        players=config.players,
        recommended_schedule=recommended_schedule,
        dependency_graph=dependency_graph,
        critical_path=critical_path,
        simulation_results=simulation_results,
        analytics=analytics,
        bottlenecks=bottlenecks,
        risk_report=risk_report,
    )
    report_markdown = generate_markdown_report(
        config=config,
        critical_path=critical_path_breakdown,
        comparison=strategy_comparison,
        simulation_results=simulation_results,
        analytics=analytics,
        bottlenecks=bottlenecks,
        risk_report=risk_report,
        recommended_schedule=recommended_schedule,
    )

    return PipelineResult(
        config=config,
        kitchen_map=kitchen_map,
        navigation_graph=navigation_graph,
        orders=orders,
        tasks=tasks,
        dependency_graph=dependency_graph,
        critical_path=critical_path,
        critical_path_breakdown=critical_path_breakdown,
        baseline_schedules=baseline_schedules,
        optimized_schedule=optimized_schedule,
        all_schedules=all_schedules,
        strategy_comparison=strategy_comparison,
        simulation_results=simulation_results,
        analytics=analytics,
        bottlenecks=bottlenecks,
        risk_report=risk_report,
        visualizations=visualizations,
        exported_files={},
        report_markdown=report_markdown,
    )


def _execute_pipeline_from_params(params: dict[str, Any]) -> PipelineResult:
    """Validate configuration directory and execute the cached optimization pipeline."""
    cfg = load_configuration(params["config_dir"])
    return cached_run_pipeline(
        config_directory=str(params["config_dir"]),
        config_hash=cfg.config_hash,
        objective_mode=str(params["objective_mode"]),
        replications=int(params["replications"]),
        seed=int(params["seed"]),
        error_rate_multiplier=float(params["error_rate_multiplier"]),
        enable_errors=bool(params["enable_errors"]),
    )


def render_sidebar() -> PipelineResult:
    """Render shared pipeline controls in the sidebar and return the active PipelineResult."""
    if "active_pipeline_params" not in st.session_state:
        st.session_state["active_pipeline_params"] = get_default_params()

    active: dict[str, Any] = dict(st.session_state["active_pipeline_params"])

    with st.sidebar:
        st.header("Optimization Controls")
        st.caption(
            "Adjust scenario inputs, solver priority, and Monte Carlo simulation settings."
        )

        config_dir = st.text_input(
            "Config Directory",
            value=str(active["config_dir"]),
            key="sb_config_dir",
            help="Folder containing the 7 YAML kitchen configuration files.",
        )

        mode_index = (
            OBJECTIVE_MODES.index(active["objective_mode"])
            if active["objective_mode"] in OBJECTIVE_MODES
            else 0
        )
        objective_mode = st.selectbox(
            "Optimization Objective",
            options=list(OBJECTIVE_MODES),
            index=mode_index,
            format_func=lambda m: OBJECTIVE_LABELS.get(m, m),
            key="sb_objective_mode",
            help="Determines what the CP-SAT scheduler prioritizes when assigning tasks.",
        )

        replications = int(
            st.number_input(
                "Monte Carlo Replications",
                min_value=10,
                max_value=2000,
                value=int(active["replications"]),
                step=50,
                key="sb_replications",
                help="Number of randomized kitchen runs simulated per strategy.",
            )
        )

        seed = int(
            st.number_input(
                "Random Seed",
                min_value=0,
                max_value=999_999,
                value=int(active["seed"]),
                step=1,
                key="sb_seed",
                help="Fixed seed ensures identical reproducible simulation results.",
            )
        )

        enable_errors = st.checkbox(
            "Enable Random Kitchen Mistakes",
            value=bool(active["enable_errors"]),
            key="sb_enable_errors",
            help="Simulate random errors (wrong drops, collisions, overcooking).",
        )

        error_rate_multiplier = float(
            st.slider(
                "Error Rate Multiplier",
                min_value=0.0,
                max_value=3.0,
                value=float(active["error_rate_multiplier"]),
                step=0.1,
                disabled=not enable_errors,
                key="sb_error_rate_multiplier",
                help="Scales all configured failure probabilities (1.0 = baseline YAML rates).",
            )
        )

        draft_params = {
            "config_dir": config_dir.strip() or "config",
            "objective_mode": objective_mode,
            "replications": replications,
            "seed": seed,
            "error_rate_multiplier": error_rate_multiplier,
            "enable_errors": enable_errors,
        }

        run_clicked = st.button(
            "Run / Recompute Pipeline",
            type="primary",
            width="stretch",
            key="sb_run_pipeline_btn",
        )

        if draft_params != active and not run_clicked:
            st.info("Settings updated — click **Run / Recompute Pipeline** to apply.")

    if run_clicked:
        st.session_state["active_pipeline_params"] = draft_params
        try:
            result = _execute_pipeline_from_params(draft_params)
            st.session_state["pipeline_result"] = result
        except (ConfigurationError, FileNotFoundError, ValueError) as exc:
            st.error(f"Could not run pipeline with config '{draft_params['config_dir']}': {exc}")
            if "pipeline_result" not in st.session_state:
                st.stop()
    elif "pipeline_result" not in st.session_state:
        try:
            result = _execute_pipeline_from_params(active)
            st.session_state["pipeline_result"] = result
        except (ConfigurationError, FileNotFoundError, ValueError) as exc:
            st.error(f"Failed to load default configuration '{active['config_dir']}': {exc}")
            st.stop()

    active_result: PipelineResult = st.session_state["pipeline_result"]

    with st.sidebar:
        st.divider()
        st.caption(
            f"**Scenario:** `{active_result.config.scenario.id}`  \n"
            f"**Best Strategy:** `{active_result.analytics.best_strategy}`  \n"
            f"**Config Hash:** `{active_result.config.config_hash[:12]}...`"
        )

    return active_result


def get_strategy_options(result: PipelineResult) -> list[str]:
    """Return available strategy names ordered with optimized first."""
    preferred = ["optimized", "naive", "role_based"]
    available = [s.strategy_name for s in result.all_schedules]
    ordered = [name for name in preferred if name in available]
    for name in available:
        if name not in ordered:
            ordered.append(name)
    return ordered


def get_schedule_by_name(result: PipelineResult, strategy_name: str) -> ScheduleResult:
    """Return the ScheduleResult matching strategy_name, falling back to optimized."""
    for sched in result.all_schedules:
        if sched.strategy_name == strategy_name:
            return sched
    return result.optimized_schedule
