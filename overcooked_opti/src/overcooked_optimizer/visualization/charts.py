"""Plotly analytics and simulation charts for Overcooked Optimizer."""

from __future__ import annotations

import plotly.graph_objects as go
from plotly.subplots import make_subplots

from overcooked_optimizer.analytics.bottlenecks import BottleneckReport
from overcooked_optimizer.analytics.kpis import AnalyticsResult
from overcooked_optimizer.analytics.risk_analysis import RiskAnalysisReport
from overcooked_optimizer.simulation.monte_carlo import MonteCarloResult

_STRATEGY_COLORS: dict[str, str] = {
    "naive": "#64748B",
    "role_based": "#F59E0B",
    "optimized": "#2563EB",
}
_FALLBACK_COLORS: list[str] = ["#2563EB", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6"]


def _strategy_color(strategy_name: str, idx: int) -> str:
    """Return consistent color for known or custom strategy names."""
    return _STRATEGY_COLORS.get(strategy_name, _FALLBACK_COLORS[idx % len(_FALLBACK_COLORS)])


def _empty_figure(title: str, message: str) -> go.Figure:
    """Return a clean empty Plotly figure with an explanatory annotation."""
    fig = go.Figure()
    fig.add_annotation(
        text=message,
        xref="paper",
        yref="paper",
        x=0.5,
        y=0.5,
        showarrow=False,
        font={"size": 14, "color": "#475569"},
    )
    fig.update_layout(
        title=title,
        xaxis={"visible": False},
        yaxis={"visible": False},
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=380,
    )
    return fig


def create_score_distribution_figure(mc_result: MonteCarloResult) -> go.Figure:
    """Plot Monte Carlo score distributions across strategies with mean markers."""
    if not mc_result.summaries:
        return _empty_figure("Score Distribution", "No Monte Carlo simulation data available.")

    fig = go.Figure()
    for idx, summary in enumerate(mc_result.summaries):
        scores = [float(r.score) for r in summary.runs]
        if not scores:
            scores = [float(summary.mean_score)]
        color = _strategy_color(summary.strategy_name, idx)
        fig.add_trace(
            go.Histogram(
                x=scores,
                name=f"{summary.strategy_name} (mean={summary.mean_score:.1f})",
                opacity=0.62,
                marker={"color": color},
                hovertemplate=(
                    f"<b>{summary.strategy_name}</b><br>"
                    "Score bin: %{x}<br>Count: %{y}<extra></extra>"
                ),
            )
        )
        fig.add_vline(
            x=summary.mean_score,
            line_dash="dash",
            line_width=2,
            line_color=color,
            annotation_text=f"{summary.strategy_name}: {summary.mean_score:.1f}",
            annotation_position="top",
        )

    fig.update_layout(
        title=(
            f"Score Distribution ({mc_result.replications} Replications, "
            f"Seed {mc_result.base_seed})"
        ),
        barmode="overlay",
        xaxis={"title": "Simulation Score", "showgrid": True, "gridcolor": "#E2E8F0"},
        yaxis={"title": "Replication Count", "showgrid": True, "gridcolor": "#E2E8F0"},
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=420,
        legend={"orientation": "h", "yanchor": "bottom", "y": 1.02, "xanchor": "left", "x": 0.0},
    )
    return fig


def create_completion_rate_figure(mc_result: MonteCarloResult) -> go.Figure:
    """Plot all-orders completion probability and target-score probability per strategy."""
    if not mc_result.summaries:
        return _empty_figure(
            "Completion & Target Rate",
            "No Monte Carlo simulation data available.",
        )

    strategies = [s.strategy_name for s in mc_result.summaries]
    completion_pcts = [s.all_orders_completion_probability * 100.0 for s in mc_result.summaries]
    target_pcts = [s.target_score_probability * 100.0 for s in mc_result.summaries]

    fig = go.Figure(
        data=[
            go.Bar(
                name="All Orders Completed (%)",
                x=strategies,
                y=completion_pcts,
                marker={"color": "#10B981"},
                text=[f"{val:.1f}%" for val in completion_pcts],
                textposition="auto",
                hovertemplate="<b>%{x}</b><br>Completion Rate: %{y:.1f}%<extra></extra>",
            ),
            go.Bar(
                name="Target Score Achieved (%)",
                x=strategies,
                y=target_pcts,
                marker={"color": "#2563EB"},
                text=[f"{val:.1f}%" for val in target_pcts],
                textposition="auto",
                hovertemplate="<b>%{x}</b><br>Target Attainment: %{y:.1f}%<extra></extra>",
            ),
        ]
    )
    fig.update_layout(
        title="Order Completion & Target Score Attainment Rates",
        barmode="group",
        xaxis={"title": "Strategy"},
        yaxis={
            "title": "Probability (%)",
            "range": [0, 108],
            "showgrid": True,
            "gridcolor": "#E2E8F0",
        },
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=400,
        legend={"orientation": "h", "yanchor": "bottom", "y": 1.02, "xanchor": "left", "x": 0.0},
    )
    return fig


def create_error_frequency_figure(risk_report: RiskAnalysisReport) -> go.Figure:
    """Plot failure mode frequency (mean occurrences per run) across strategies."""
    if not risk_report.profiles:
        return _empty_figure("Error Frequency", "No risk analysis data available.")

    all_error_types: list[str] = []
    seen_types: set[str] = set()
    for profile in risk_report.profiles:
        for item in profile.failure_breakdown:
            if item.error_type not in seen_types:
                seen_types.add(item.error_type)
                all_error_types.append(item.error_type)

    if not all_error_types:
        return _empty_figure(
            "Error Frequency by Failure Type",
            "Zero operational errors recorded across all simulation replications.",
        )

    fig = go.Figure()
    for idx, profile in enumerate(risk_report.profiles):
        by_type = {item.error_type: item for item in profile.failure_breakdown}
        ys = [by_type[et].mean_per_run if et in by_type else 0.0 for et in all_error_types]
        custom = [
            [
                by_type[et].total_occurrences if et in by_type else 0,
                by_type[et].mean_recovery_impact if et in by_type else 0.0,
                (by_type[et].share_of_errors * 100.0) if et in by_type else 0.0,
            ]
            for et in all_error_types
        ]
        fig.add_trace(
            go.Bar(
                name=profile.strategy_name,
                x=all_error_types,
                y=ys,
                marker={"color": _strategy_color(profile.strategy_name, idx)},
                customdata=custom,
                hovertemplate=(
                    f"<b>{profile.strategy_name}</b> — %{{x}}<br>"
                    "Mean per run: %{y:.3f}<br>"
                    "Total occurrences: %{customdata[0]}<br>"
                    "Mean impact: %{customdata[1]:.2f}s/run<br>"
                    "Share of errors: %{customdata[2]:.1f}%<extra></extra>"
                ),
            )
        )

    fig.update_layout(
        title="Error Frequency by Failure Type (Mean Occurrences per Run)",
        barmode="group",
        xaxis={"title": "Failure Type"},
        yaxis={"title": "Mean Occurrences / Run", "showgrid": True, "gridcolor": "#E2E8F0"},
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=420,
        legend={"orientation": "h", "yanchor": "bottom", "y": 1.02, "xanchor": "left", "x": 0.0},
    )
    return fig


def create_strategy_comparison_figure(
    mc_result: MonteCarloResult,
    analytics: AnalyticsResult,
) -> go.Figure:
    """Compare strategies side-by-side on score, makespan, completion rate, and errors."""
    if not mc_result.summaries and not analytics.strategies:
        return _empty_figure("Strategy Comparison", "No strategy results available.")

    if analytics.strategies:
        names = [s.strategy_name for s in analytics.strategies]
        mean_scores = [s.mean_score for s in analytics.strategies]
        mean_makespans = [s.mean_makespan for s in analytics.strategies]
        comp_rates = [s.risk.completion_probability * 100.0 for s in analytics.strategies]
        mean_errors = [s.risk.error_count for s in analytics.strategies]
    else:
        names = [s.strategy_name for s in mc_result.summaries]
        mean_scores = [s.mean_score for s in mc_result.summaries]
        mean_makespans = [s.mean_makespan for s in mc_result.summaries]
        comp_rates = [s.all_orders_completion_probability * 100.0 for s in mc_result.summaries]
        mean_errors = [s.mean_errors for s in mc_result.summaries]

    colors = [_strategy_color(name, idx) for idx, name in enumerate(names)]

    fig = make_subplots(
        rows=2,
        cols=2,
        subplot_titles=(
            "Expected Score (higher is better)",
            "Mean Makespan in Seconds (lower is better)",
            "Order Completion Rate (%)",
            "Mean Errors per Run (lower is better)",
        ),
        vertical_spacing=0.18,
        horizontal_spacing=0.12,
    )

    fig.add_trace(
        go.Bar(
            x=names,
            y=mean_scores,
            marker={"color": colors},
            text=[f"{v:.1f}" for v in mean_scores],
            textposition="auto",
            showlegend=False,
        ),
        row=1,
        col=1,
    )
    fig.add_trace(
        go.Bar(
            x=names,
            y=mean_makespans,
            marker={"color": colors},
            text=[f"{v:.2f}s" for v in mean_makespans],
            textposition="auto",
            showlegend=False,
        ),
        row=1,
        col=2,
    )
    fig.add_trace(
        go.Bar(
            x=names,
            y=comp_rates,
            marker={"color": colors},
            text=[f"{v:.1f}%" for v in comp_rates],
            textposition="auto",
            showlegend=False,
        ),
        row=2,
        col=1,
    )
    fig.add_trace(
        go.Bar(
            x=names,
            y=mean_errors,
            marker={"color": colors},
            text=[f"{v:.2f}" for v in mean_errors],
            textposition="auto",
            showlegend=False,
        ),
        row=2,
        col=2,
    )

    fig.update_yaxes(range=[0, 108], row=2, col=1)
    best_lbl = mc_result.best_strategy or analytics.best_strategy or (names[0] if names else "")
    fig.update_layout(
        title=f"Multi-Strategy Performance Comparison (Best: {best_lbl})",
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=560,
        margin={"l": 50, "r": 30, "t": 75, "b": 45},
    )
    return fig


def create_utilization_figure(
    analytics: AnalyticsResult,
    strategy_name: str | None = None,
) -> go.Figure:
    """Plot player and station utilization percentages for a strategy."""
    if not analytics.strategies:
        return _empty_figure("Resource Utilization", "No analytics data available.")

    target_name = strategy_name or analytics.best_strategy or analytics.strategies[0].strategy_name
    report = analytics.get_strategy(target_name) or analytics.strategies[0]
    ru = report.resource_utilization

    station_items = sorted(ru.station_utilization.items(), key=lambda kv: (-kv[1], kv[0]))
    player_items = sorted(ru.player_utilization.items(), key=lambda kv: kv[0])

    labels = [sid for sid, _ in station_items] + [pid for pid, _ in player_items]
    utils = [val * 100.0 for _, val in station_items] + [val * 100.0 for _, val in player_items]
    busys = [ru.station_busy_times.get(sid, 0.0) for sid, _ in station_items] + [
        ru.player_busy_times.get(pid, 0.0) for pid, _ in player_items
    ]
    colors = [
        ("#EF4444" if sid == ru.bottleneck_station_id else "#0EA5E9")
        for sid, _ in station_items
    ] + ["#10B981" for _ in player_items]

    fig = go.Figure(
        data=[
            go.Bar(
                x=labels,
                y=utils,
                marker={"color": colors},
                text=[f"{val:.1f}%" for val in utils],
                textposition="auto",
                customdata=busys,
                hovertemplate=(
                    "<b>%{x}</b><br>"
                    "Utilization: %{y:.1f}%<br>"
                    "Mean Busy Time: %{customdata:.2f}s / "
                    f"{ru.available_time:.1f}s<extra></extra>"
                ),
            )
        ]
    )
    fig.update_layout(
        title=(
            f"Resource Utilization — {report.strategy_name} "
            f"(Bottleneck: {ru.bottleneck_station_id or 'none'})"
        ),
        xaxis={"title": "Station / Player"},
        yaxis={
            "title": "Utilization (%)",
            "range": [0, 108],
            "showgrid": True,
            "gridcolor": "#E2E8F0",
        },
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=420,
    )
    return fig


def create_workload_balance_figure(analytics: AnalyticsResult) -> go.Figure:
    """Plot per-player busy time vs unblocked idle time across strategies."""
    if not analytics.strategies:
        return _empty_figure("Player Workload Balance", "No analytics data available.")

    player_ids = sorted(
        {
            pid
            for report in analytics.strategies
            for pid in report.resource_utilization.player_busy_times
        }
    )
    if not player_ids:
        return _empty_figure("Player Workload Balance", "No player utilization metrics recorded.")

    fig = go.Figure()
    strategies = [s.strategy_name for s in analytics.strategies]

    for idx, pid in enumerate(player_ids):
        busy_vals = [
            s.resource_utilization.player_busy_times.get(pid, 0.0) for s in analytics.strategies
        ]
        idle_vals = [
            s.resource_utilization.player_idle_time.get(pid, 0.0) for s in analytics.strategies
        ]
        color = _FALLBACK_COLORS[idx % len(_FALLBACK_COLORS)]
        fig.add_trace(
            go.Bar(
                name=f"{pid} Busy (s)",
                x=strategies,
                y=busy_vals,
                marker={"color": color},
                text=[f"{v:.1f}s" for v in busy_vals],
                textposition="auto",
                hovertemplate=f"<b>{pid}</b> (%{{x}})<br>Mean Busy: %{{y:.2f}}s<extra></extra>",
            )
        )
        fig.add_trace(
            go.Bar(
                name=f"{pid} Idle (s)",
                x=strategies,
                y=idle_vals,
                marker={"color": color, "opacity": 0.35, "pattern": {"shape": "/"}},
                text=[f"{v:.1f}s" for v in idle_vals],
                textposition="auto",
                hovertemplate=(
                    f"<b>{pid}</b> (%{{x}})<br>"
                    "Mean Unblocked Idle: %{y:.2f}s<extra></extra>"
                ),
            )
        )

    fig.update_layout(
        title="Player Workload Balance Across Strategies (Busy vs. Unblocked Idle Time)",
        barmode="group",
        xaxis={"title": "Strategy"},
        yaxis={"title": "Time (seconds)", "showgrid": True, "gridcolor": "#E2E8F0"},
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=430,
        legend={"orientation": "h", "yanchor": "bottom", "y": 1.02, "xanchor": "left", "x": 0.0},
    )
    return fig


def create_bottleneck_ranking_figure(
    bottleneck_report: BottleneckReport,
    strategy_name: str | None = None,
) -> go.Figure:
    """Plot horizontal bar ranking of kitchen station bottlenecks by composite score."""
    target_strategy = strategy_name or bottleneck_report.primary_strategy
    rankings = bottleneck_report.by_strategy.get(target_strategy, bottleneck_report.rankings)
    if not rankings:
        return _empty_figure("Station Bottleneck Ranking", "No bottleneck rankings available.")

    ordered = list(reversed(rankings))
    labels = [f"#{m.rank} {m.station_id} ({m.station_type})" for m in ordered]
    scores = [m.composite_score for m in ordered]
    colors = [
        "#DC2626" if m.rank == 1 else ("#F59E0B" if m.rank == 2 else "#64748B")
        for m in ordered
    ]
    custom = [
        [m.utilization * 100.0, m.mean_wait_time, m.mean_max_queue, m.makespan_impact * 100.0]
        for m in ordered
    ]

    fig = go.Figure(
        data=[
            go.Bar(
                x=scores,
                y=labels,
                orientation="h",
                marker={"color": colors},
                text=[f"{s:.3f}" for s in scores],
                textposition="auto",
                customdata=custom,
                hovertemplate=(
                    "<b>%{y}</b><br>"
                    "Composite Score: %{x:.3f}<br>"
                    "Utilization: %{customdata[0]:.1f}%<br>"
                    "Mean Wait: %{customdata[1]:.2f}s<br>"
                    "Mean Max Queue: %{customdata[2]:.2f}<br>"
                    "Makespan Impact: %{customdata[3]:.1f}%<extra></extra>"
                ),
            )
        ]
    )
    fig.update_layout(
        title=f"Station Bottleneck Ranking — {target_strategy}",
        xaxis={
            "title": "Composite Bottleneck Score (0–1)",
            "range": [0.0, min(1.05, max(scores + [0.1]) * 1.18)],
            "showgrid": True,
            "gridcolor": "#E2E8F0",
        },
        yaxis={"title": "Station"},
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=max(360, 70 + 45 * len(ordered)),
        margin={"l": 210, "r": 30, "t": 60, "b": 50},
    )
    return fig
