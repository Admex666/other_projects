"""End-to-end 13-step orchestration pipeline for Overcooked Optimizer."""

from __future__ import annotations

from pathlib import Path

import networkx as nx
import plotly.graph_objects as go
from pydantic import BaseModel, ConfigDict

from overcooked_optimizer.analytics import (
    AnalyticsResult,
    BottleneckReport,
    CriticalPathBreakdown,
    RiskAnalysisReport,
    analyze_critical_path,
    analyze_risks,
    calculate_kpis,
    identify_bottlenecks,
)
from overcooked_optimizer.config import load_configuration
from overcooked_optimizer.map_engine import build_map, build_navigation_graph
from overcooked_optimizer.models import AppConfig, KitchenMap, OrderSpec, ScheduleResult, Task
from overcooked_optimizer.optimization import (
    StrategyComparisonResult,
    compare_strategies,
    optimize_schedule,
)
from overcooked_optimizer.production import (
    CriticalPathResult,
    build_dependency_graph,
    calculate_critical_path,
    generate_tasks,
)
from overcooked_optimizer.scheduling import generate_baseline_schedules
from overcooked_optimizer.simulation import MonteCarloResult, run_monte_carlo
from overcooked_optimizer.visualization import (
    export_results,
    generate_markdown_report,
    generate_visualizations,
)


class PipelineResult(BaseModel):
    """Complete typed output bundle produced by the end-to-end optimization pipeline."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    config: AppConfig
    kitchen_map: KitchenMap
    navigation_graph: nx.Graph
    orders: list[OrderSpec]
    tasks: list[Task]
    dependency_graph: nx.DiGraph
    critical_path: CriticalPathResult
    critical_path_breakdown: CriticalPathBreakdown
    baseline_schedules: list[ScheduleResult]
    optimized_schedule: ScheduleResult
    all_schedules: list[ScheduleResult]
    strategy_comparison: StrategyComparisonResult
    simulation_results: MonteCarloResult
    analytics: AnalyticsResult
    bottlenecks: BottleneckReport
    risk_report: RiskAnalysisReport
    visualizations: dict[str, go.Figure]
    exported_files: dict[str, Path]
    report_markdown: str


def run_pipeline(
    config_directory: str | Path = "config",
    output_directory: str | Path = "outputs",
    objective_mode: str = "makespan",
    replications: int | None = None,
    seed: int | None = None,
    error_rate_multiplier: float | None = None,
    enable_errors: bool | None = None,
    export: bool = True,
) -> PipelineResult:
    """Execute the full end-to-end Overcooked Optimizer pipeline from YAML to report."""
    # 1. Load and validate input configuration
    config = load_configuration(config_directory)
    sim_updates: dict[str, object] = {}
    if replications is not None:
        sim_updates["replications"] = int(replications)
    if seed is not None:
        sim_updates["seed"] = int(seed)
    if error_rate_multiplier is not None:
        sim_updates["error_rate_multiplier"] = float(error_rate_multiplier)
    if enable_errors is not None:
        sim_updates["enable_errors"] = bool(enable_errors)
    if sim_updates:
        updated_sim = config.simulation.model_copy(update=sim_updates)
        config = config.model_copy(update={"simulation": updated_sim})

    # 2. Build kitchen map
    kitchen_map = build_map(config.map_config)

    # 3. Generate spatial navigation graph
    navigation_graph = build_navigation_graph(
        kitchen_map,
        tile_size=config.mechanics.movement.tile_size,
    )

    # 4. Generate orders and production tasks
    orders = list(config.orders)
    tasks = generate_tasks(
        orders=orders,
        recipes=config.recipes,
        kitchen_map=kitchen_map,
        mechanics=config.mechanics,
    )
    tasks_by_id = {task.id: task for task in tasks}

    # 5. Build dependency graph
    dependency_graph = build_dependency_graph(
        tasks=tasks,
        kitchen_map=kitchen_map,
        recipes=config.recipes,
        orders=orders,
    )

    # 6. Analyze theoretical critical path
    critical_path = calculate_critical_path(dependency_graph)

    # 7. Generate baseline strategies (naive, role_based)
    baseline_schedules = generate_baseline_schedules(
        tasks=tasks,
        graph=dependency_graph,
        players=config.players,
        kitchen_map=kitchen_map,
        mechanics=config.mechanics,
        map_graph=navigation_graph,
        time_horizon=config.scenario.time_horizon,
    )

    # 8. Run CP-SAT optimizer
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

    # 9. Simulate all strategies via paired Monte Carlo replications
    simulation_results = run_monte_carlo(
        strategies=all_schedules,
        config=config,
        replications=config.simulation.replications,
        seed=config.simulation.seed,
        tasks_by_id=tasks_by_id,
        error_rate_multiplier=config.simulation.error_rate_multiplier,
        enable_errors=config.simulation.enable_errors,
    )

    # 10. Analyze KPIs and operational risk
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

    # 11. Identify station bottlenecks & critical-path delay breakdown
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

    # 12. Generate Plotly visualizations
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

    # 13. Generate Markdown report & export outputs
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
    exported_files: dict[str, Path] = {}
    if export:
        exported_files = export_results(
            output_dir=output_directory,
            config=config,
            schedules=all_schedules,
            simulation_results=simulation_results,
            analytics=analytics,
            bottlenecks=bottlenecks,
            risk_report=risk_report,
            critical_path_breakdown=critical_path_breakdown,
            comparison=strategy_comparison,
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
        exported_files=exported_files,
        report_markdown=report_markdown,
    )
