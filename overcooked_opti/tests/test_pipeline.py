"""End-to-end integration tests for the pipeline, exports, visualizations, and Streamlit UI."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
import plotly.graph_objects as go
import pytest
from streamlit.testing.v1 import AppTest

from overcooked_optimizer.pipeline import PipelineResult, run_pipeline

PROJECT_ROOT = Path(__file__).resolve().parents[1]
APP_DIR = PROJECT_ROOT / "app"

EXPECTED_VISUALIZATION_KEYS = {
    "kitchen_map",
    "production_flow",
    "gantt",
    "gantt_simulated",
    "score_distribution",
    "completion_rate",
    "error_frequency",
    "strategy_comparison",
    "utilization",
    "workload_balance",
    "bottleneck_ranking",
}

EXPECTED_STRATEGIES = {"naive", "role_based", "optimized"}

STREAMLIT_PAGES = [
    APP_DIR / "streamlit_app.py",
    APP_DIR / "pages" / "01_kitchen_map.py",
    APP_DIR / "pages" / "02_production_flow.py",
    APP_DIR / "pages" / "03_schedule.py",
    APP_DIR / "pages" / "04_simulation.py",
    APP_DIR / "pages" / "05_analytics.py",
]


def test_end_to_end_pipeline_and_exports(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Run full pipeline with export=True and validate all 5 exported files and 11 figures."""
    monkeypatch.chdir(PROJECT_ROOT)

    result = run_pipeline(
        config_directory="config",
        output_directory=tmp_path,
        objective_mode="makespan",
        replications=10,
        seed=42,
        export=True,
    )
    assert isinstance(result, PipelineResult)
    assert result.optimized_schedule.solver_status in {"OPTIMAL", "FEASIBLE"}
    assert {s.strategy_name for s in result.all_schedules} == EXPECTED_STRATEGIES

    # 1. Verify all 5 exported files exist
    assert set(result.exported_files.keys()) == {
        "schedule_csv",
        "simulation_results_csv",
        "metrics_json",
        "optimized_map_json",
        "report_md",
    }
    for file_path in result.exported_files.values():
        assert file_path.exists(), f"Missing exported file: {file_path}"
        assert file_path.stat().st_size > 0, f"Empty exported file: {file_path}"

    # 2. Validate schedule.csv
    schedule_df = pd.read_csv(result.exported_files["schedule_csv"])
    assert not schedule_df.empty
    assert set(schedule_df["strategy_name"].unique()) == EXPECTED_STRATEGIES
    assert len(schedule_df) == sum(len(s.scheduled_tasks) for s in result.all_schedules)
    assert {"task_id", "order_id", "operation", "start_time", "end_time"}.issubset(
        schedule_df.columns
    )

    # 3. Validate simulation_results.csv (3 strategies * 10 replications = 30 rows)
    sim_df = pd.read_csv(result.exported_files["simulation_results_csv"])
    assert len(sim_df) == 30
    assert set(sim_df["strategy_name"].unique()) == EXPECTED_STRATEGIES
    assert (sim_df.groupby("strategy_name").size() == 10).all()
    assert {"makespan", "score", "orders_completed", "error_count"}.issubset(sim_df.columns)

    # 4. Validate metrics.json (note: risk report is serialized under 'risk_analysis')
    metrics_payload = json.loads(
        result.exported_files["metrics_json"].read_text(encoding="utf-8")
    )
    assert {
        "analytics",
        "bottlenecks",
        "risk_analysis",
        "critical_path_breakdown",
        "config_hash",
    }.issubset(metrics_payload.keys())
    assert metrics_payload["config_hash"] == result.config.config_hash
    assert metrics_payload["analytics"]["best_strategy"] == result.analytics.best_strategy
    assert (
        metrics_payload["bottlenecks"]["primary_bottleneck_station"]
        == result.bottlenecks.primary_bottleneck_station
    )
    assert len(metrics_payload["risk_analysis"]["profiles"]) == 3

    # 5. Validate optimized_map.json
    map_payload = json.loads(
        result.exported_files["optimized_map_json"].read_text(encoding="utf-8")
    )
    assert {"map_id", "map_name", "width", "height", "tiles", "objects", "player_routes"}.issubset(
        map_payload.keys()
    )
    assert map_payload["map_id"] == "pizza_kitchen_01"
    assert map_payload["width"] == 9
    assert map_payload["height"] == 7
    assert len(map_payload["tiles"]) == 7
    assert len(map_payload["objects"]) == len(result.kitchen_map.objects)
    assert set(map_payload["player_routes"].keys()).issubset(
        {p.id for p in result.config.players}
    )
    assert len(map_payload["player_routes"]) >= 1

    # 6. Validate report.md sections
    report_text = result.exported_files["report_md"].read_text(encoding="utf-8")
    assert report_text == result.report_markdown
    for required_heading in (
        "# Kitchen Optimization Report",
        "## Scenario",
        "## Recommended strategy",
        "## Performance",
        "## Player allocation",
        "## Bottlenecks",
        "## Risk analysis",
        "## Recommendations",
    ):
        assert required_heading in report_text

    # 7. Verify all 11 Plotly figures
    assert set(result.visualizations.keys()) == EXPECTED_VISUALIZATION_KEYS
    for fig_name, fig in result.visualizations.items():
        assert isinstance(fig, go.Figure), f"{fig_name} is not a Plotly Figure"
        assert len(fig.data) > 0, f"{fig_name} has no traces"


@pytest.mark.parametrize(
    "page_path",
    STREAMLIT_PAGES,
    ids=[p.name for p in STREAMLIT_PAGES],
)
def test_streamlit_pages_smoke_load_without_exceptions(
    page_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Every Streamlit page renders cleanly via AppTest with zero uncaught exceptions."""
    monkeypatch.chdir(PROJECT_ROOT)
    assert page_path.exists(), f"Missing Streamlit page: {page_path}"

    at = AppTest.from_file(str(page_path), default_timeout=60)
    at.run()

    assert not at.exception, f"{page_path.name} raised exceptions: {at.exception}"
    assert len(at.title) >= 1, f"{page_path.name} did not render a page title"
