"""Interactive Plotly DAG visualization and Mermaid helpers for production flows."""

from __future__ import annotations

from collections import defaultdict

import networkx as nx
import plotly.graph_objects as go

from overcooked_optimizer.models.config import MechanicsConfig
from overcooked_optimizer.models.map import TileType
from overcooked_optimizer.models.recipe import RecipeSpec
from overcooked_optimizer.models.task import ScheduledTask, ScheduleResult
from overcooked_optimizer.production.dependency_graph import (
    CriticalPathResult,
    dependency_graph_to_mermaid,
)
from overcooked_optimizer.production.recipe_engine import RecipeEngine

_LIMITED_STATION_TYPES: frozenset[str] = frozenset(
    {
        TileType.CHOPPING_BOARD.value,
        TileType.OVEN.value,
        TileType.ASSEMBLY_COUNTER.value,
        TileType.DELIVERY.value,
        TileType.SINK.value,
    }
)


def get_production_mermaid(
    dependency_graph: nx.DiGraph | None = None,
    recipes: dict[str, RecipeSpec] | None = None,
    recipe_id: str | None = None,
    mechanics: MechanicsConfig | None = None,
) -> str:
    """Return a Mermaid flowchart TD diagram for a recipe or full task dependency graph."""
    if recipes is not None and recipe_id is not None:
        return RecipeEngine(recipes=recipes, mechanics=mechanics).to_mermaid(recipe_id)
    if dependency_graph is not None:
        return dependency_graph_to_mermaid(dependency_graph)
    raise ValueError("Provide either dependency_graph or (recipes and recipe_id).")


def _compute_layered_positions(
    dependency_graph: nx.DiGraph,
) -> tuple[dict[str, tuple[float, float]], dict[str, int]]:
    """Compute layered (x, y) DAG layout grouped by topological generation and order_id."""
    if dependency_graph.number_of_nodes() == 0:
        return {}, {}

    generations = list(nx.topological_generations(dependency_graph))
    layer_by_node: dict[str, int] = {}
    positions: dict[str, tuple[float, float]] = {}

    # Order groups get consistent vertical lanes
    order_ids = sorted(
        {str(dependency_graph.nodes[n].get("order_id", "")) for n in dependency_graph.nodes}
    )
    order_rank = {oid: idx for idx, oid in enumerate(order_ids)}

    for layer_idx, gen_nodes in enumerate(generations):
        ordered_nodes = sorted(
            (str(n) for n in gen_nodes),
            key=lambda nid: (
                order_rank.get(str(dependency_graph.nodes[nid].get("order_id", "")), 99),
                str(dependency_graph.nodes[nid].get("operation", nid)),
                nid,
            ),
        )
        n_nodes = len(ordered_nodes)
        for row_idx, nid in enumerate(ordered_nodes):
            layer_by_node[nid] = layer_idx
            y_pos = (n_nodes - 1) / 2.0 - float(row_idx)
            positions[nid] = (float(layer_idx), y_pos)

    return positions, layer_by_node


def _identify_resource_conflicts(
    dependency_graph: nx.DiGraph,
    schedule: ScheduleResult | None,
) -> tuple[dict[str, str], list[tuple[str, str, str]]]:
    """Identify tasks competing for shared single-capacity stations and sequential station edges."""
    scheduled_by_id: dict[str, ScheduledTask] = (
        {st.task_id: st for st in schedule.scheduled_tasks} if schedule is not None else {}
    )

    station_tasks: dict[str, list[str]] = defaultdict(list)
    for node_id in dependency_graph.nodes:
        nid = str(node_id)
        attrs = dependency_graph.nodes[node_id]
        st = scheduled_by_id.get(nid)
        station_key: str | None = None

        if st is not None and st.assigned_station:
            req_type = str(attrs.get("required_station") or "")
            if req_type != TileType.INGREDIENT_STORAGE.value:
                station_key = st.assigned_station
        else:
            req_type = str(attrs.get("required_station") or "")
            if req_type in _LIMITED_STATION_TYPES:
                station_key = req_type

        if station_key is not None:
            station_tasks[station_key].append(nid)

    conflict_station_by_task: dict[str, str] = {}
    conflict_edges: list[tuple[str, str, str]] = []

    for station_key, tids in sorted(station_tasks.items()):
        if len(tids) < 2:
            continue
        for tid in tids:
            conflict_station_by_task[tid] = station_key

        if scheduled_by_id:
            ordered = sorted(
                tids,
                key=lambda tid: (
                    scheduled_by_id[tid].start_time if tid in scheduled_by_id else 0.0,
                    tid,
                ),
            )
            for u, v in zip(ordered, ordered[1:], strict=False):
                if not dependency_graph.has_edge(u, v):
                    conflict_edges.append((u, v, station_key))

    return conflict_station_by_task, conflict_edges


def create_production_flow_figure(
    dependency_graph: nx.DiGraph,
    critical_path: CriticalPathResult,
    schedule: ScheduleResult | None = None,
    completed_task_ids: set[str] | None = None,
) -> go.Figure:
    """Create an interactive layered DAG Plotly visualization of the production process."""
    fig = go.Figure()
    if dependency_graph.number_of_nodes() == 0:
        fig.update_layout(
            title="Production Flow DAG (No Tasks)",
            xaxis={"visible": False},
            yaxis={"visible": False},
            plot_bgcolor="#FFFFFF",
            paper_bgcolor="#FFFFFF",
        )
        return fig

    positions, layer_by_node = _compute_layered_positions(dependency_graph)
    completed = completed_task_ids or set()
    cp_nodes = set(critical_path.path_task_ids)
    cp_edges: set[tuple[str, str]] = {
        (u, v)
        for u, v in zip(
            critical_path.path_task_ids,
            critical_path.path_task_ids[1:],
            strict=False,
        )
    }

    # Parallel operations: nodes sharing a layer within the same order or concurrently in DAG
    nodes_by_layer_order: dict[tuple[int, str], list[str]] = defaultdict(list)
    nodes_by_layer: dict[int, list[str]] = defaultdict(list)
    for nid, layer_idx in layer_by_node.items():
        oid = str(dependency_graph.nodes[nid].get("order_id", ""))
        nodes_by_layer_order[(layer_idx, oid)].append(nid)
        nodes_by_layer[layer_idx].append(nid)

    parallel_nodes: set[str] = set()
    for group in nodes_by_layer_order.values():
        if len(group) > 1:
            parallel_nodes.update(group)
    if not parallel_nodes:
        for group in nodes_by_layer.values():
            if len(group) > 1:
                parallel_nodes.update(group)

    conflict_station_by_task, conflict_edges = _identify_resource_conflicts(
        dependency_graph=dependency_graph,
        schedule=schedule,
    )
    scheduled_by_id: dict[str, ScheduledTask] = (
        {st.task_id: st for st in schedule.scheduled_tasks} if schedule is not None else {}
    )

    # 1. Dependency edges (regular vs critical path)
    reg_x: list[float | None] = []
    reg_y: list[float | None] = []
    cp_x: list[float | None] = []
    cp_y: list[float | None] = []

    for u, v in dependency_graph.edges:
        su, sv = str(u), str(v)
        x0, y0 = positions[su]
        x1, y1 = positions[sv]
        if (su, sv) in cp_edges:
            cp_x.extend([x0, x1, None])
            cp_y.extend([y0, y1, None])
        else:
            reg_x.extend([x0, x1, None])
            reg_y.extend([y0, y1, None])

    if reg_x:
        fig.add_trace(
            go.Scatter(
                x=reg_x,
                y=reg_y,
                mode="lines",
                name="Dependency Edge",
                line={"color": "#94A3B8", "width": 1.6},
                hoverinfo="none",
            )
        )

    if cp_x:
        fig.add_trace(
            go.Scatter(
                x=cp_x,
                y=cp_y,
                mode="lines",
                name="Critical Path Edge",
                line={"color": "#EF4444", "width": 3.5},
                hoverinfo="none",
            )
        )

    # 2. Resource conflict edges (tasks sharing a single-capacity station)
    if conflict_edges:
        cx: list[float | None] = []
        cy: list[float | None] = []
        for u, v, _station_key in conflict_edges:
            x0, y0 = positions[u]
            x1, y1 = positions[v]
            cx.extend([x0, x1, None])
            cy.extend([y0, y1, None])
        fig.add_trace(
            go.Scatter(
                x=cx,
                y=cy,
                mode="lines",
                name="Station Contention Sequence",
                line={"color": "#F59E0B", "width": 2.0, "dash": "dot"},
                hoverinfo="none",
            )
        )

    # 3. Highlight halos for parallel operations & resource conflicts
    if parallel_nodes:
        ordered_parallel = sorted(parallel_nodes)
        fig.add_trace(
            go.Scatter(
                x=[positions[nid][0] for nid in ordered_parallel],
                y=[positions[nid][1] for nid in ordered_parallel],
                mode="markers",
                name="Parallel Operations",
                marker={
                    "symbol": "circle-open",
                    "size": 30,
                    "color": "#0EA5E9",
                    "line": {"color": "#0EA5E9", "width": 2.2},
                },
                hoverinfo="skip",
            )
        )

    if conflict_station_by_task:
        ordered_conflicts = sorted(conflict_station_by_task.keys())
        fig.add_trace(
            go.Scatter(
                x=[positions[nid][0] for nid in ordered_conflicts],
                y=[positions[nid][1] for nid in ordered_conflicts],
                mode="markers",
                name="Resource Conflict (Shared Station)",
                marker={
                    "symbol": "diamond-open",
                    "size": 36,
                    "color": "#F59E0B",
                    "line": {"color": "#D97706", "width": 2.4},
                },
                hoverinfo="skip",
            )
        )

    # 4. Task node groups: Completed, Pending (Critical Path), Pending (Non-Critical)
    node_groups: dict[str, list[str]] = {
        "Completed Task": [],
        "Critical Path Task (Pending)": [],
        "Pending Task": [],
    }
    for node_id in sorted(str(n) for n in dependency_graph.nodes):
        if node_id in completed:
            node_groups["Completed Task"].append(node_id)
        elif node_id in cp_nodes:
            node_groups["Critical Path Task (Pending)"].append(node_id)
        else:
            node_groups["Pending Task"].append(node_id)

    group_sizes: dict[str, int] = {
        "Completed Task": 21,
        "Critical Path Task (Pending)": 22,
        "Pending Task": 19,
    }
    group_colors: dict[str, tuple[str, str]] = {
        "Completed Task": ("#10B981", "#047857"),
        "Critical Path Task (Pending)": ("#EF4444", "#991B1B"),
        "Pending Task": ("#475569", "#1E293B"),
    }

    for group_name, node_ids in node_groups.items():
        if not node_ids:
            continue
        fill_color, border_color = group_colors[group_name]
        marker_size = group_sizes[group_name]
        xs = [positions[nid][0] for nid in node_ids]
        ys = [positions[nid][1] for nid in node_ids]
        labels: list[str] = []
        hovers: list[str] = []

        for nid in node_ids:
            attrs = dependency_graph.nodes[nid]
            op = str(attrs.get("operation", nid))
            oid = str(attrs.get("order_id", "-"))
            dur = float(attrs.get("duration", 0.0))
            station = str(attrs.get("required_station") or "none")
            st = scheduled_by_id.get(nid)

            short_op = op.replace("prepare_", "prep_").replace("_pizza", "")
            labels.append(f"{oid}<br>{short_op} ({dur:g}s)")

            status_lbl = "Completed" if nid in completed else "Pending"
            cp_lbl = "Yes" if nid in cp_nodes else "No"
            par_lbl = "Yes" if nid in parallel_nodes else "No"
            conflict_station = conflict_station_by_task.get(nid)
            conflict_lbl = f"Shared station: {conflict_station}" if conflict_station else "None"

            hover_lines = [
                f"<b>{nid}</b>",
                f"Order: {oid} | Operation: {op}",
                f"Action: {attrs.get('action_type', '-')} | Duration: {dur:.2f}s",
                f"Station: {station}",
                f"Status: {status_lbl} | Critical Path: {cp_lbl}",
                f"Parallel Branch: {par_lbl} | Resource Conflict: {conflict_lbl}",
            ]
            if st is not None:
                hover_lines.append(
                    f"Scheduled: {st.assigned_player or 'unassigned'} @ "
                    f"{st.assigned_station or '-'} ({st.start_time:.2f}s-{st.end_time:.2f}s)"
                )
            hovers.append("<br>".join(hover_lines))

        fig.add_trace(
            go.Scatter(
                x=xs,
                y=ys,
                mode="markers+text",
                name=group_name,
                text=labels,
                textposition="top center",
                textfont={"size": 10, "color": "#0F172A"},
                marker={
                    "symbol": "circle",
                    "size": marker_size,
                    "color": fill_color,
                    "line": {"color": border_color, "width": 2},
                },
                hovertext=hovers,
                hoverinfo="text",
            )
        )

    fig.update_layout(
        title=(
            f"Production Flow DAG — Critical Path Duration: {critical_path.duration:.2f}s "
            f"({len(critical_path.path_task_ids)} tasks)"
        ),
        xaxis={
            "title": "Production Stage (Topological Layer)",
            "showgrid": True,
            "gridcolor": "#F1F5F9",
            "zeroline": False,
            "dtick": 1,
        },
        yaxis={
            "showgrid": False,
            "zeroline": False,
            "showticklabels": False,
        },
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=520,
        margin={"l": 40, "r": 30, "t": 70, "b": 50},
        legend={"orientation": "h", "yanchor": "bottom", "y": 1.02, "xanchor": "left", "x": 0.0},
        hovermode="closest",
    )
    return fig
