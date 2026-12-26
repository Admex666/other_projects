"""Interactive Plotly Gantt chart for player and station schedules."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

import plotly.graph_objects as go

from overcooked_optimizer.models.map import KitchenMap, MapObject, TileType
from overcooked_optimizer.models.task import ActionType, ScheduleResult, ScheduleSegment
from overcooked_optimizer.simulation.events import (
    ExecutedTaskRecord,
    SimEvent,
    SimEventType,
    SimulationRunResult,
)

CATEGORY_MOVEMENT = "Movement"
CATEGORY_MANUAL = "Manual processing"
CATEGORY_AUTOMATIC = "Automatic processing"
CATEGORY_WAITING = "Waiting"
CATEGORY_RECOVERY = "Recovery"

_CATEGORY_ORDER: list[str] = [
    CATEGORY_MOVEMENT,
    CATEGORY_MANUAL,
    CATEGORY_AUTOMATIC,
    CATEGORY_WAITING,
    CATEGORY_RECOVERY,
]

_CATEGORY_COLORS: dict[str, str] = {
    CATEGORY_MOVEMENT: "#3B82F6",
    CATEGORY_MANUAL: "#10B981",
    CATEGORY_AUTOMATIC: "#F97316",
    CATEGORY_WAITING: "#94A3B8",
    CATEGORY_RECOVERY: "#EF4444",
}

_STATION_DISPLAY_PRIORITY: dict[TileType, int] = {
    TileType.CHOPPING_BOARD: 0,
    TileType.ASSEMBLY_COUNTER: 1,
    TileType.OVEN: 2,
    TileType.SINK: 3,
    TileType.DELIVERY: 4,
    TileType.INGREDIENT_STORAGE: 5,
    TileType.PLATE_STORAGE: 6,
}

_CORE_STATION_TYPES: frozenset[TileType] = frozenset(
    {
        TileType.CHOPPING_BOARD,
        TileType.ASSEMBLY_COUNTER,
        TileType.OVEN,
        TileType.SINK,
    }
)


@dataclass(frozen=True)
class _GanttEntry:
    """Normalized interval record used to build Plotly horizontal bars."""

    row_label: str
    category: str
    start_time: float
    end_time: float
    task_id: str
    order_id: str
    label: str


def _classify_segment_category(raw_category: str) -> str:
    """Map raw ActionType / segment category strings into the 5 canonical Gantt categories."""
    cat = raw_category.strip().lower()
    if cat == ActionType.MOVE.value:
        return CATEGORY_MOVEMENT
    if cat == ActionType.COOK.value:
        return CATEGORY_AUTOMATIC
    if cat == ActionType.WAIT.value:
        return CATEGORY_WAITING
    if cat in (ActionType.RECOVER.value, "recovery", "rework", "error"):
        return CATEGORY_RECOVERY
    return CATEGORY_MANUAL


def _format_player_label(player_id: str) -> str:
    """Convert 'player_1' -> 'Player 1' cleanly while preserving custom IDs."""
    if player_id.startswith("player_") and player_id[7:].isdigit():
        return f"Player {player_id[7:]}"
    return player_id


def _format_station_label(obj: MapObject) -> str:
    """Format a human-readable station row label."""
    type_names = {
        TileType.CHOPPING_BOARD: "Chopping board",
        TileType.ASSEMBLY_COUNTER: "Assembly counter",
        TileType.OVEN: "Oven",
        TileType.SINK: "Sink",
        TileType.DELIVERY: "Delivery",
        TileType.INGREDIENT_STORAGE: "Storage",
        TileType.PLATE_STORAGE: "Plate storage",
    }
    base = type_names.get(obj.type, obj.type.value.replace("_", " ").title())
    return f"{base} ({obj.id})"


def _build_row_order(
    kitchen_map: KitchenMap,
    schedule: ScheduleResult,
    entries: list[_GanttEntry],
) -> tuple[list[str], dict[str, str]]:
    """Build deterministic Y-axis row labels and resource_id -> row_label mapping."""
    resource_to_label: dict[str, str] = {}

    # Players from schedule segments or scheduled tasks
    player_ids: set[str] = set()
    for seg in schedule.segments:
        if seg.resource_type == "player":
            player_ids.add(seg.resource_id)
    for st in schedule.scheduled_tasks:
        if st.assigned_player:
            player_ids.add(st.assigned_player)
    for entry in entries:
        if entry.row_label.startswith("player_"):
            player_ids.add(entry.row_label)

    ordered_players = sorted(player_ids)
    row_order: list[str] = []
    for pid in ordered_players:
        lbl = _format_player_label(pid)
        resource_to_label[pid] = lbl
        row_order.append(lbl)

    # Stations: core stations always included, plus any station present in schedule/sim entries
    active_station_ids: set[str] = {
        seg.resource_id for seg in schedule.segments if seg.resource_type == "station"
    }
    for st in schedule.scheduled_tasks:
        if st.assigned_station:
            active_station_ids.add(st.assigned_station)
    for entry in entries:
        if entry.row_label in kitchen_map.stations_by_id:
            active_station_ids.add(entry.row_label)

    sorted_stations = sorted(
        kitchen_map.objects,
        key=lambda obj: (_STATION_DISPLAY_PRIORITY.get(obj.type, 99), obj.id),
    )
    for obj in sorted_stations:
        if obj.type in _CORE_STATION_TYPES or obj.id in active_station_ids:
            lbl = _format_station_label(obj)
            resource_to_label[obj.id] = lbl
            row_order.append(lbl)

    return row_order, resource_to_label


def _entries_from_schedule(segments: list[ScheduleSegment]) -> list[_GanttEntry]:
    """Convert ScheduleSegment records into normalized _GanttEntry objects."""
    entries: list[_GanttEntry] = []
    for seg in segments:
        if seg.end_time - seg.start_time <= 1e-6:
            continue
        entries.append(
            _GanttEntry(
                row_label=seg.resource_id,
                category=_classify_segment_category(seg.category),
                start_time=float(seg.start_time),
                end_time=float(seg.end_time),
                task_id=seg.task_id or "-",
                order_id=seg.order_id or "-",
                label=seg.label or seg.category,
            )
        )
    return entries


def _entries_from_simulation(
    sim_run: SimulationRunResult,
    schedule: ScheduleResult,
) -> list[_GanttEntry]:
    """Extract simulated timeline segments (including wait and recovery) from simulation."""
    if not sim_run.events and not sim_run.executed_tasks:
        return _entries_from_schedule(schedule.segments)

    if not sim_run.events:
        # Lightweight fallback when a test constructs ExecutedTaskRecords without SimEvents
        entries: list[_GanttEntry] = []
        for et in sim_run.executed_tasks:
            row_id = et.player_id or et.station_id or "unknown"
            if et.station_wait_time > 1e-6:
                entries.append(
                    _GanttEntry(
                        row_label=row_id,
                        category=CATEGORY_WAITING,
                        start_time=et.station_queue_enter_time,
                        end_time=et.station_acquired_time,
                        task_id=et.task_id,
                        order_id=et.order_id,
                        label=f"queue wait ({et.station_id or 'station'})",
                    )
                )
            active_end = max(
                et.station_acquired_time,
                et.actual_end_time - et.recovery_time - et.rework_time,
            )
            if active_end - et.station_acquired_time > 1e-6:
                entries.append(
                    _GanttEntry(
                        row_label=row_id,
                        category=CATEGORY_MANUAL,
                        start_time=et.station_acquired_time,
                        end_time=active_end,
                        task_id=et.task_id,
                        order_id=et.order_id,
                        label=f"{et.operation} ({et.order_id})",
                    )
                )
            rec_total = et.recovery_time + et.rework_time
            if rec_total > 1e-6:
                entries.append(
                    _GanttEntry(
                        row_label=row_id,
                        category=CATEGORY_RECOVERY,
                        start_time=active_end,
                        end_time=et.actual_end_time,
                        task_id=et.task_id,
                        order_id=et.order_id,
                        label=f"recovery ({', '.join(et.errors) or et.operation})",
                    )
                )
        return entries

    entries = []
    exec_by_task: dict[str, ExecutedTaskRecord] = {
        et.task_id: et for et in sim_run.executed_tasks
    }
    events_by_task: dict[str, list[SimEvent]] = defaultdict(list)
    for ev in sim_run.events:
        if ev.task_id:
            events_by_task[ev.task_id].append(ev)

    # Track player active intervals so unblocked idle waiting gaps can be surfaced too
    player_busy_intervals: dict[str, list[tuple[float, float]]] = defaultdict(list)

    for task_id, evs in events_by_task.items():
        evs_sorted = sorted(evs, key=lambda e: e.timestamp)
        et_rec: ExecutedTaskRecord | None = exec_by_task.get(task_id)
        order_id = (et_rec.order_id if et_rec is not None else evs_sorted[0].order_id) or "-"
        operation = et_rec.operation if et_rec is not None else task_id
        player_id = (
            et_rec.player_id
            if et_rec is not None
            else next((e.player_id for e in evs_sorted if e.player_id), None)
        )
        station_id = (
            et_rec.station_id
            if et_rec is not None
            else next((e.station_id for e in evs_sorted if e.station_id), None)
        )

        for ev in evs_sorted:
            dur = float(ev.duration)
            if dur <= 1e-6:
                continue
            start_t = float(ev.timestamp)
            end_t = start_t + dur

            if ev.event_type == SimEventType.TRAVEL_START and player_id:
                entries.append(
                    _GanttEntry(
                        row_label=player_id,
                        category=CATEGORY_MOVEMENT,
                        start_time=start_t,
                        end_time=end_t,
                        task_id=task_id,
                        order_id=order_id,
                        label=f"move -> {station_id or operation}",
                    )
                )
                player_busy_intervals[player_id].append((start_t, end_t))

            elif ev.event_type == SimEventType.INTERACTION_START:
                if player_id:
                    entries.append(
                        _GanttEntry(
                            row_label=player_id,
                            category=CATEGORY_MANUAL,
                            start_time=start_t,
                            end_time=end_t,
                            task_id=task_id,
                            order_id=order_id,
                            label=f"start_cook ({order_id})",
                        )
                    )
                    player_busy_intervals[player_id].append((start_t, end_t))
                if station_id:
                    entries.append(
                        _GanttEntry(
                            row_label=station_id,
                            category=CATEGORY_MANUAL,
                            start_time=start_t,
                            end_time=end_t,
                            task_id=task_id,
                            order_id=order_id,
                            label=f"start_cook ({order_id})",
                        )
                    )

            elif ev.event_type == SimEventType.PROCESSING_START:
                if player_id:
                    entries.append(
                        _GanttEntry(
                            row_label=player_id,
                            category=CATEGORY_MANUAL,
                            start_time=start_t,
                            end_time=end_t,
                            task_id=task_id,
                            order_id=order_id,
                            label=f"{operation} ({order_id})",
                        )
                    )
                    player_busy_intervals[player_id].append((start_t, end_t))
                if station_id:
                    entries.append(
                        _GanttEntry(
                            row_label=station_id,
                            category=CATEGORY_MANUAL,
                            start_time=start_t,
                            end_time=end_t,
                            task_id=task_id,
                            order_id=order_id,
                            label=f"{operation} ({order_id})",
                        )
                    )

            elif ev.event_type == SimEventType.UNATTENDED_COOK_START and station_id:
                entries.append(
                    _GanttEntry(
                        row_label=station_id,
                        category=CATEGORY_AUTOMATIC,
                        start_time=start_t,
                        end_time=end_t,
                        task_id=task_id,
                        order_id=order_id,
                        label=f"{operation} ({order_id})",
                    )
                )

            elif ev.event_type in (SimEventType.ERROR_OCCURRED, SimEventType.REWORK_EXECUTED):
                target_row = player_id or station_id
                if target_row:
                    err_lbl = ev.error_type or ev.event_type.value
                    entries.append(
                        _GanttEntry(
                            row_label=target_row,
                            category=CATEGORY_RECOVERY,
                            start_time=start_t,
                            end_time=end_t,
                            task_id=task_id,
                            order_id=order_id,
                            label=f"recover: {err_lbl}",
                        )
                    )
                    if target_row == player_id:
                        player_busy_intervals[player_id].append((start_t, end_t))
                if station_id and station_id != target_row:
                    entries.append(
                        _GanttEntry(
                            row_label=station_id,
                            category=CATEGORY_RECOVERY,
                            start_time=start_t,
                            end_time=end_t,
                            task_id=task_id,
                            order_id=order_id,
                            label=f"recover: {ev.error_type or ev.event_type.value}",
                        )
                    )

        # Station queue wait
        if et_rec is not None and et_rec.station_wait_time > 1e-6 and player_id:
            entries.append(
                _GanttEntry(
                    row_label=player_id,
                    category=CATEGORY_WAITING,
                    start_time=et_rec.station_queue_enter_time,
                    end_time=et_rec.station_acquired_time,
                    task_id=task_id,
                    order_id=order_id,
                    label=f"wait for {station_id or 'station'}",
                )
            )
            player_busy_intervals[player_id].append(
                (et_rec.station_queue_enter_time, et_rec.station_acquired_time)
            )

    # Add inter-task waiting gaps for players
    for pid, intervals in player_busy_intervals.items():
        ordered = sorted(intervals)
        cursor = 0.0
        for s_t, e_t in ordered:
            if s_t - cursor > 1e-4:
                entries.append(
                    _GanttEntry(
                        row_label=pid,
                        category=CATEGORY_WAITING,
                        start_time=cursor,
                        end_time=s_t,
                        task_id="-",
                        order_id="-",
                        label="wait",
                    )
                )
            cursor = max(cursor, e_t)

    return entries


def create_gantt_figure(
    schedule: ScheduleResult,
    kitchen_map: KitchenMap,
    sim_run: SimulationRunResult | None = None,
    title: str | None = None,
) -> go.Figure:
    """Create an interactive Plotly Gantt chart for players and kitchen stations."""
    raw_entries = (
        _entries_from_simulation(sim_run=sim_run, schedule=schedule)
        if sim_run is not None
        else _entries_from_schedule(schedule.segments)
    )

    row_order, resource_to_label = _build_row_order(kitchen_map, schedule, raw_entries)
    resolved_entries = [
        _GanttEntry(
            row_label=resource_to_label.get(e.row_label, e.row_label),
            category=e.category,
            start_time=e.start_time,
            end_time=e.end_time,
            task_id=e.task_id,
            order_id=e.order_id,
            label=e.label,
        )
        for e in raw_entries
    ]

    entries_by_category: dict[str, list[_GanttEntry]] = defaultdict(list)
    for entry in resolved_entries:
        entries_by_category[entry.category].append(entry)

    fig = go.Figure()
    for category in _CATEGORY_ORDER:
        cat_entries = entries_by_category.get(category, [])
        if not cat_entries:
            # Keep legend consistent when Recovery or Waiting is zero in deterministic view
            if category == CATEGORY_RECOVERY and sim_run is None:
                continue
            fig.add_trace(
                go.Bar(
                    x=[0.0],
                    y=[row_order[0]] if row_order else ["Player 1"],
                    base=[0.0],
                    orientation="h",
                    name=category,
                    marker={"color": _CATEGORY_COLORS[category]},
                    visible="legendonly",
                    showlegend=True,
                )
            )
            continue

        fig.add_trace(
            go.Bar(
                x=[e.end_time - e.start_time for e in cat_entries],
                y=[e.row_label for e in cat_entries],
                base=[e.start_time for e in cat_entries],
                orientation="h",
                name=category,
                marker={
                    "color": _CATEGORY_COLORS[category],
                    "line": {"color": "#FFFFFF", "width": 0.8},
                },
                customdata=[
                    [e.label, e.order_id, e.task_id, e.start_time, e.end_time]
                    for e in cat_entries
                ],
                hovertemplate=(
                    "<b>%{y}</b><br>"
                    "Category: " + category + "<br>"
                    "Activity: %{customdata[0]}<br>"
                    "Order: %{customdata[1]} | Task: %{customdata[2]}<br>"
                    "Start: %{customdata[3]:.2f}s | End: %{customdata[4]:.2f}s<br>"
                    "Duration: %{x:.2f}s<extra></extra>"
                ),
            )
        )

    max_time = max(
        [schedule.makespan]
        + [e.end_time for e in resolved_entries]
        + ([sim_run.makespan] if sim_run is not None else [0.0])
    )
    default_title = (
        f"Execution Gantt ({schedule.strategy_name} — Simulated Seed {sim_run.seed}, "
        f"Makespan {sim_run.makespan:.2f}s)"
        if sim_run is not None
        else f"Schedule Gantt — {schedule.strategy_name} (Makespan {schedule.makespan:.2f}s)"
    )

    fig.update_layout(
        title=title or default_title,
        barmode="overlay",
        xaxis={
            "title": "Time (seconds)",
            "range": [0.0, max(1.0, max_time * 1.05)],
            "showgrid": True,
            "gridcolor": "#E2E8F0",
            "zeroline": True,
        },
        yaxis={
            "title": "Resource",
            "categoryorder": "array",
            "categoryarray": row_order,
            "autorange": "reversed",
            "showgrid": True,
            "gridcolor": "#F1F5F9",
        },
        plot_bgcolor="#FFFFFF",
        paper_bgcolor="#FFFFFF",
        height=max(380, 90 + 48 * max(1, len(row_order))),
        margin={"l": 150, "r": 30, "t": 60, "b": 50},
        legend={"orientation": "h", "yanchor": "bottom", "y": 1.02, "xanchor": "left", "x": 0.0},
    )
    return fig
