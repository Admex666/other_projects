"""Interactive Plotly kitchen map visualization with routes, bottlenecks, and congestion."""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass

import plotly.graph_objects as go

from overcooked_optimizer.analytics.bottlenecks import (
    BottleneckReport,
    StationBottleneckMetric,
)
from overcooked_optimizer.map_engine.collision import check_schedule_collisions
from overcooked_optimizer.models.map import KitchenMap, MapObject, Position, TileType
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.task import ScheduledTask, ScheduleResult


@dataclass(frozen=True)
class _TileVisualStyle:
    """Visual styling metadata for a single kitchen TileType."""

    label: str
    short_code: str
    fill_color: str
    border_color: str
    text_color: str


_TILE_STYLES: dict[TileType, _TileVisualStyle] = {
    TileType.WALL: _TileVisualStyle(
        label="Wall",
        short_code="#",
        fill_color="#334155",
        border_color="#1E293B",
        text_color="#94A3B8",
    ),
    TileType.FLOOR: _TileVisualStyle(
        label="Walkable Floor",
        short_code="",
        fill_color="#F8FAFC",
        border_color="#CBD5E1",
        text_color="#64748B",
    ),
    TileType.INGREDIENT_STORAGE: _TileVisualStyle(
        label="Ingredient Storage",
        short_code="S",
        fill_color="#10B981",
        border_color="#047857",
        text_color="#FFFFFF",
    ),
    TileType.CHOPPING_BOARD: _TileVisualStyle(
        label="Chopping Board",
        short_code="C",
        fill_color="#F59E0B",
        border_color="#B45309",
        text_color="#FFFFFF",
    ),
    TileType.ASSEMBLY_COUNTER: _TileVisualStyle(
        label="Assembly Counter",
        short_code="A",
        fill_color="#0EA5E9",
        border_color="#0369A1",
        text_color="#FFFFFF",
    ),
    TileType.OVEN: _TileVisualStyle(
        label="Oven",
        short_code="O",
        fill_color="#EF4444",
        border_color="#B91C1C",
        text_color="#FFFFFF",
    ),
    TileType.PLATE_STORAGE: _TileVisualStyle(
        label="Plate Storage",
        short_code="P",
        fill_color="#6366F1",
        border_color="#4338CA",
        text_color="#FFFFFF",
    ),
    TileType.SINK: _TileVisualStyle(
        label="Sink",
        short_code="W",
        fill_color="#06B6D4",
        border_color="#0E7490",
        text_color="#FFFFFF",
    ),
    TileType.DELIVERY: _TileVisualStyle(
        label="Delivery Window",
        short_code="D",
        fill_color="#8B5CF6",
        border_color="#6D28D9",
        text_color="#FFFFFF",
    ),
}

_PLAYER_STYLES: list[dict[str, str | float]] = [
    {
        "color": "#2563EB",
        "symbol": "circle",
        "dash": "solid",
        "offset_x": -0.09,
        "offset_y": -0.09,
    },
    {
        "color": "#DB2777",
        "symbol": "diamond",
        "dash": "dash",
        "offset_x": 0.09,
        "offset_y": 0.09,
    },
    {
        "color": "#059669",
        "symbol": "square",
        "dash": "dot",
        "offset_x": -0.09,
        "offset_y": 0.09,
    },
    {
        "color": "#D97706",
        "symbol": "triangle-up",
        "dash": "dashdot",
        "offset_x": 0.09,
        "offset_y": -0.09,
    },
]


def _get_player_style(index: int) -> dict[str, str | float]:
    """Return deterministic visual styling for player index."""
    return _PLAYER_STYLES[index % len(_PLAYER_STYLES)]


def _is_player_visible(
    player: PlayerConfig,
    index: int,
    show_player_1: bool,
    show_player_2: bool,
) -> bool:
    """Resolve player visibility from toggle flags."""
    if player.id == "player_1" or index == 0:
        return show_player_1
    if player.id == "player_2" or index == 1:
        return show_player_2
    return True


def _resolve_bottleneck_lookup(
    bottlenecks: BottleneckReport | None,
    schedule: ScheduleResult | None,
) -> dict[str, StationBottleneckMetric]:
    """Return station_id -> StationBottleneckMetric for the active strategy."""
    if bottlenecks is None:
        return {}
    metrics = bottlenecks.rankings
    if schedule is not None and schedule.strategy_name in bottlenecks.by_strategy:
        metrics = bottlenecks.by_strategy[schedule.strategy_name]
    return {item.station_id: item for item in metrics}


def _format_object_hover(
    obj: MapObject,
    tasks_at_station: list[ScheduledTask],
    bottleneck: StationBottleneckMetric | None,
) -> str:
    """Build rich HTML hover tooltip text for a kitchen map object."""
    style = _TILE_STYLES.get(obj.type)
    type_label = style.label if style is not None else obj.type.value
    lines = [
        f"<b>{obj.id}</b> ({type_label})",
        f"Position: ({obj.position[0]}, {obj.position[1]})",
        f"Capacity: {obj.capacity}",
    ]
    if obj.initial_inventory is not None:
        lines.append(f"Initial inventory: {obj.initial_inventory}")
    if obj.available_ingredients:
        lines.append(f"Ingredients: {', '.join(obj.available_ingredients)}")
    if bottleneck is not None:
        lines.append(
            f"Bottleneck rank #{bottleneck.rank}: score={bottleneck.composite_score:.2f}, "
            f"util={bottleneck.utilization:.0%}, wait={bottleneck.mean_wait_time:.2f}s, "
            f"max_queue={bottleneck.mean_max_queue:.2f}"
        )
    if tasks_at_station:
        lines.append(f"Planned tasks ({len(tasks_at_station)}):")
        for st in tasks_at_station[:6]:
            player_str = st.assigned_player or "unassigned"
            lines.append(
                f"  - {st.order_id}: {st.operation} [{player_str}] "
                f"({st.start_time:.1f}s-{st.end_time:.1f}s)"
            )
        if len(tasks_at_station) > 6:
            lines.append(f"  ... +{len(tasks_at_station) - 6} more")
    return "<br>".join(lines)


def _compute_congestion_points(
    kitchen_map: KitchenMap,
    schedule: ScheduleResult | None,
    bottleneck_by_id: dict[str, StationBottleneckMetric],
) -> list[tuple[Position, float, str]]:
    """Aggregate route traffic, collisions, and station queue waits into congestion points."""
    tile_scores: dict[Position, float] = defaultdict(float)
    tile_reasons: dict[Position, list[str]] = defaultdict(list)

    if schedule is not None:
        route_visits: Counter[Position] = Counter()
        player_sets_by_tile: dict[Position, set[str]] = defaultdict(set)
        for st in schedule.scheduled_tasks:
            for pos in st.route:
                route_visits[pos] += 1
                if st.assigned_player:
                    player_sets_by_tile[pos].add(st.assigned_player)

        for pos, count in route_visits.items():
            shared_players = len(player_sets_by_tile.get(pos, set()))
            if count >= 3 or shared_players >= 2:
                intensity = float(count) + (1.5 if shared_players >= 2 else 0.0)
                tile_scores[pos] += intensity
                tile_reasons[pos].append(
                    f"Route traffic: {count} visits across {max(1, shared_players)} player(s)"
                )

        collisions = check_schedule_collisions(schedule, kitchen_map)
        for col in collisions:
            if col.location is not None:
                tile_scores[col.location] += 3.0
                tile_reasons[col.location].append(f"Collision @ {col.time:.1f}s: {col.description}")

    for obj in kitchen_map.objects:
        metric = bottleneck_by_id.get(obj.id)
        if metric is not None and (metric.mean_wait_time > 0.05 or metric.mean_max_queue > 0.1):
            wait_score = metric.mean_wait_time + metric.mean_max_queue * 2.0
            tile_scores[obj.position] += wait_score
            tile_reasons[obj.position].append(
                f"Station wait: {metric.mean_wait_time:.2f}s/run, "
                f"max queue {metric.mean_max_queue:.2f}"
            )

    points: list[tuple[Position, float, str]] = []
    for pos, score in sorted(tile_scores.items()):
        if score <= 0.0:
            continue
        detail = "<br>".join(tile_reasons[pos])
        points.append((pos, score, f"<b>Hotspot ({pos[0]}, {pos[1]})</b><br>{detail}"))
    return points


def create_kitchen_map_figure(
    kitchen_map: KitchenMap,
    players: list[PlayerConfig],
    schedule: ScheduleResult | None = None,
    bottlenecks: BottleneckReport | None = None,
    show_routes: bool = True,
    show_player_1: bool = True,
    show_player_2: bool = True,
    show_bottlenecks: bool = False,
    show_congestion: bool = False,
    show_task_locations: bool = True,
) -> go.Figure:
    """Create an interactive top-down Plotly figure of the kitchen grid and player routes."""
    fig = go.Figure()

    objects_by_pos: dict[Position, MapObject] = {obj.position: obj for obj in kitchen_map.objects}
    tasks_by_station: dict[str, list[ScheduledTask]] = defaultdict(list)
    if schedule is not None:
        for st in sorted(schedule.scheduled_tasks, key=lambda t: (t.start_time, t.task_id)):
            if st.assigned_station:
                tasks_by_station[st.assigned_station].append(st)

    bottleneck_by_id = _resolve_bottleneck_lookup(bottlenecks, schedule)

    # 1. Tile background shapes (Y=0 at top, X=0 at left)
    shapes: list[dict[str, object]] = []
    tiles_by_type: dict[TileType, list[tuple[int, int, str, str]]] = defaultdict(list)

    for y in range(kitchen_map.height):
        for x in range(kitchen_map.width):
            tile_type = kitchen_map.tile_at(x, y)
            style = _TILE_STYLES.get(tile_type, _TILE_STYLES[TileType.FLOOR])
            shapes.append(
                {
                    "type": "rect",
                    "xref": "x",
                    "yref": "y",
                    "x0": x - 0.5,
                    "x1": x + 0.5,
                    "y0": y - 0.5,
                    "y1": y + 0.5,
                    "fillcolor": style.fill_color,
                    "line": {"color": style.border_color, "width": 1.2},
                    "layer": "below",
                }
            )
            obj = objects_by_pos.get((x, y))
            if obj is not None:
                hover_txt = _format_object_hover(
                    obj=obj,
                    tasks_at_station=tasks_by_station.get(obj.id, []),
                    bottleneck=bottleneck_by_id.get(obj.id),
                )
                label_txt = style.short_code
            else:
                hover_txt = f"<b>{style.label}</b><br>Position: ({x}, {y})"
                label_txt = style.short_code if tile_type == TileType.WALL else ""

            tiles_by_type[tile_type].append((x, y, label_txt, hover_txt))

    # 2. Tile category traces for crisp centered labels, hover tooltips, and legend
    for tile_type, style in _TILE_STYLES.items():
        entries = tiles_by_type.get(tile_type, [])
        if not entries:
            continue
        xs = [e[0] for e in entries]
        ys = [e[1] for e in entries]
        texts = [e[2] for e in entries]
        hovers = [e[3] for e in entries]
        is_station = tile_type not in (TileType.WALL, TileType.FLOOR)
        fig.add_trace(
            go.Scatter(
                x=xs,
                y=ys,
                mode="markers+text" if is_station or tile_type == TileType.WALL else "markers",
                name=style.label,
                text=texts,
                textposition="middle center",
                textfont={
                    "color": style.text_color,
                    "size": 14,
                    "family": "Arial Black, sans-serif",
                },
                marker={
                    "symbol": "square",
                    "size": 22 if is_station else 16,
                    "color": style.fill_color,
                    "opacity": 0.95 if is_station else 0.01,
                    "line": {"color": style.border_color, "width": 1},
                },
                hovertext=hovers,
                hoverinfo="text",
                legendgroup="tiles",
            )
        )

    # 3. Congestion / wait hotspots overlay
    if show_congestion:
        hotspots = _compute_congestion_points(kitchen_map, schedule, bottleneck_by_id)
        if hotspots:
            max_score = max(item[1] for item in hotspots)
            sizes = [18.0 + 22.0 * (item[1] / max_score) for item in hotspots]
            fig.add_trace(
                go.Scatter(
                    x=[item[0][0] for item in hotspots],
                    y=[item[0][1] for item in hotspots],
                    mode="markers",
                    name="Congestion / Wait Hotspot",
                    marker={
                        "symbol": "circle",
                        "size": sizes,
                        "color": "rgba(249, 115, 22, 0.35)",
                        "line": {"color": "#EA580C", "width": 2},
                    },
                    hovertext=[item[2] for item in hotspots],
                    hoverinfo="text",
                    legendgroup="overlays",
                )
            )

    # 4. Bottleneck station highlights
    if show_bottlenecks and bottleneck_by_id:
        ranked = sorted(bottleneck_by_id.values(), key=lambda m: m.rank)
        top_bottlenecks = [m for m in ranked[:2] if m.composite_score > 0.0]
        if not top_bottlenecks and ranked:
            top_bottlenecks = [ranked[0]]

        bx: list[int] = []
        by: list[int] = []
        bhovers: list[str] = []
        btexts: list[str] = []
        for metric in top_bottlenecks:
            obj = kitchen_map.stations_by_id.get(metric.station_id)
            if obj is None:
                continue
            ox, oy = obj.position
            bx.append(ox)
            by.append(oy)
            btexts.append(f"#{metric.rank}")
            bhovers.append(
                f"<b>Bottleneck #{metric.rank}: {obj.id}</b><br>"
                f"Type: {metric.station_type}<br>"
                f"Composite Score: {metric.composite_score:.2f}<br>"
                f"Utilization: {metric.utilization:.0%}<br>"
                f"Mean Wait: {metric.mean_wait_time:.2f}s<br>"
                f"Mean Max Queue: {metric.mean_max_queue:.2f}"
            )
            shapes.append(
                {
                    "type": "rect",
                    "xref": "x",
                    "yref": "y",
                    "x0": ox - 0.48,
                    "x1": ox + 0.48,
                    "y0": oy - 0.48,
                    "y1": oy + 0.48,
                    "fillcolor": "rgba(220, 38, 38, 0.14)",
                    "line": {"color": "#DC2626", "width": 3.5, "dash": "solid"},
                    "layer": "above",
                }
            )
        if bx:
            fig.add_trace(
                go.Scatter(
                    x=bx,
                    y=by,
                    mode="markers+text",
                    name="Bottleneck Station",
                    text=btexts,
                    textposition="top right",
                    textfont={"color": "#991B1B", "size": 11, "family": "Arial Black, sans-serif"},
                    marker={
                        "symbol": "square-open",
                        "size": 34,
                        "color": "#DC2626",
                        "line": {"color": "#DC2626", "width": 3},
                    },
                    hovertext=bhovers,
                    hoverinfo="text",
                    legendgroup="overlays",
                )
            )

    # 5. Planned task locations overlay
    if show_task_locations and schedule is not None and schedule.scheduled_tasks:
        tasks_by_loc: dict[Position, list[ScheduledTask]] = defaultdict(list)
        for st in sorted(schedule.scheduled_tasks, key=lambda t: (t.start_time, t.task_id)):
            loc = st.location
            if (
                loc is None
                and st.assigned_station
                and st.assigned_station in kitchen_map.stations_by_id
            ):
                loc = kitchen_map.stations_by_id[st.assigned_station].position
            if loc is not None:
                tasks_by_loc[loc].append(st)

        if tasks_by_loc:
            lx: list[float] = []
            ly: list[float] = []
            ltext: list[str] = []
            lhover: list[str] = []
            for pos, loc_tasks in sorted(tasks_by_loc.items()):
                lx.append(pos[0] + 0.30)
                ly.append(pos[1] - 0.30)
                ltext.append(str(len(loc_tasks)))
                lines = [f"<b>Planned Tasks at ({pos[0]}, {pos[1]}): {len(loc_tasks)}</b>"]
                for st in loc_tasks:
                    lines.append(
                        f"{st.order_id}: {st.operation} ({st.assigned_player or 'unassigned'}) "
                        f"[{st.start_time:.1f}s - {st.end_time:.1f}s]"
                    )
                lhover.append("<br>".join(lines))

            fig.add_trace(
                go.Scatter(
                    x=lx,
                    y=ly,
                    mode="markers+text",
                    name="Planned Task Locations",
                    text=ltext,
                    textposition="middle center",
                    textfont={"color": "#0F172A", "size": 10, "family": "Arial Black, sans-serif"},
                    marker={
                        "symbol": "circle",
                        "size": 16,
                        "color": "#FDE047",
                        "line": {"color": "#854D0E", "width": 1.5},
                    },
                    hovertext=lhover,
                    hoverinfo="text",
                    legendgroup="overlays",
                )
            )

    # 6. Player routes (with per-player offset and distinct visual styles)
    if show_routes and schedule is not None and schedule.scheduled_tasks:
        tasks_by_player: dict[str, list[ScheduledTask]] = defaultdict(list)
        ordered_tasks = sorted(
            schedule.scheduled_tasks,
            key=lambda t: (t.start_time, t.end_time, t.task_id),
        )
        for st in ordered_tasks:
            if st.assigned_player:
                tasks_by_player[st.assigned_player].append(st)

        for idx, player in enumerate(players):
            if not _is_player_visible(player, idx, show_player_1, show_player_2):
                continue
            p_tasks = tasks_by_player.get(player.id, [])
            p_style = _get_player_style(idx)
            ox_offset = float(p_style["offset_x"])
            oy_offset = float(p_style["offset_y"])

            rx: list[float | None] = []
            ry: list[float | None] = []
            rhovers: list[str] = []
            step_num = 0

            for st in p_tasks:
                if len(st.route) < 2:
                    continue
                step_num += 1
                for pt_idx, (px, py) in enumerate(st.route):
                    rx.append(px + ox_offset)
                    ry.append(py + oy_offset)
                    rhovers.append(
                        f"<b>{player.name} ({player.id}) Route #{step_num}</b><br>"
                        f"Task: {st.operation} ({st.order_id})<br>"
                        f"Target: {st.assigned_station or st.location}<br>"
                        f"Tile: ({px}, {py}) [step {pt_idx + 1}/{len(st.route)}]<br>"
                        f"Travel: {st.travel_time:.2f}s | "
                        f"Window: {st.start_time:.1f}s-{st.end_time:.1f}s"
                    )
                rx.append(None)
                ry.append(None)
                rhovers.append("")

            if rx:
                fig.add_trace(
                    go.Scatter(
                        x=rx,
                        y=ry,
                        mode="lines+markers",
                        name=f"{player.name} Route",
                        line={
                            "color": str(p_style["color"]),
                            "width": 3.2,
                            "dash": str(p_style["dash"]),
                        },
                        marker={
                            "symbol": str(p_style["symbol"]),
                            "size": 7,
                            "color": str(p_style["color"]),
                            "opacity": 0.85,
                        },
                        hovertext=rhovers,
                        hoverinfo="text",
                        connectgaps=False,
                        legendgroup="routes",
                    )
                )

    # 7. Player starting markers
    for idx, player in enumerate(players):
        if not _is_player_visible(player, idx, show_player_1, show_player_2):
            continue
        p_style = _get_player_style(idx)
        px, py = player.start_position
        fig.add_trace(
            go.Scatter(
                x=[px],
                y=[py],
                mode="markers+text",
                name=f"{player.name} ({player.id})",
                text=[f"P{idx + 1}"],
                textposition="middle center",
                textfont={"color": "#FFFFFF", "size": 10, "family": "Arial Black, sans-serif"},
                marker={
                    "symbol": str(p_style["symbol"]),
                    "size": 24,
                    "color": str(p_style["color"]),
                    "line": {"color": "#FFFFFF", "width": 2},
                },
                hovertext=[
                    f"<b>{player.name} ({player.id})</b><br>"
                    f"Start: ({px}, {py})<br>"
                    f"Speed: {player.movement_speed} tiles/s<br>"
                    f"Interaction: {player.interaction_time}s<br>"
                    f"Skill multiplier: {player.skill_multiplier}x"
                ],
                hoverinfo="text",
                legendgroup="players",
            )
        )

    strategy_suffix = (
        f" — Strategy: {schedule.strategy_name} (makespan {schedule.makespan:.2f}s)"
        if schedule is not None
        else " — Base Layout"
    )
    fig.update_layout(
        title=f"Kitchen Map: {kitchen_map.name}{strategy_suffix}",
        shapes=shapes,
        xaxis={
            "title": "Grid X",
            "range": [-0.5, kitchen_map.width - 0.5],
            "dtick": 1,
            "showgrid": False,
            "zeroline": False,
            "constrain": "domain",
        },
        yaxis={
            "title": "Grid Y",
            "range": [kitchen_map.height - 0.5, -0.5],
            "dtick": 1,
            "showgrid": False,
            "zeroline": False,
            "scaleanchor": "x",
            "scaleratio": 1,
        },
        plot_bgcolor="#F8FAFC",
        paper_bgcolor="#FFFFFF",
        height=540,
        margin={"l": 50, "r": 20, "t": 60, "b": 50},
        legend={"orientation": "v", "yanchor": "top", "y": 1.0, "xanchor": "left", "x": 1.02},
        hovermode="closest",
    )
    return fig
