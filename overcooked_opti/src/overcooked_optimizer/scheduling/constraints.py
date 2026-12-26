"""CP-SAT integer scaling helpers, modular scheduling constraints, and segment builders."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

import networkx as nx
from ortools.sat.python import cp_model

from overcooked_optimizer.map_engine.graph import build_navigation_graph
from overcooked_optimizer.models.config import MechanicsConfig
from overcooked_optimizer.models.map import KitchenMap, MapObject, Position, TileType
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.task import (
    ActionType,
    ScheduledTask,
    ScheduleSegment,
    Task,
)
from overcooked_optimizer.production.dependency_graph import build_dependency_graph

TIME_SCALE: int = 1000


def to_ms(seconds: float) -> int:
    """Convert floating-point seconds to integer milliseconds for CP-SAT."""
    return int(round(seconds * TIME_SCALE))


def from_ms(milliseconds: int) -> float:
    """Convert integer milliseconds back to floating-point seconds."""
    return milliseconds / TIME_SCALE


@dataclass
class TaskIntervalVars:
    """CP-SAT variable bundle representing a single scheduled task."""

    task: Task
    move_start: cp_model.IntVar
    action_start: cp_model.IntVar
    player_end: cp_model.IntVar
    task_end: cp_model.IntVar
    travel_ms: cp_model.IntVar
    is_unattended: bool
    station_interval: cp_model.IntervalVar | None = None
    start_cook_interval: cp_model.IntervalVar | None = None
    cook_interval: cp_model.IntervalVar | None = None


def resolve_graphs(
    tasks: list[Task],
    graph: nx.Graph | nx.DiGraph | None,
    kitchen_map: KitchenMap,
    mechanics: MechanicsConfig | None = None,
    map_graph: nx.Graph | None = None,
    dependency_graph: nx.DiGraph | None = None,
) -> tuple[nx.DiGraph, nx.Graph]:
    """Resolve both dependency DAG and spatial navigation graph from flexible inputs."""
    dep_graph = dependency_graph
    nav_graph = map_graph

    if isinstance(graph, nx.DiGraph):
        if dep_graph is None:
            dep_graph = graph
    elif isinstance(graph, nx.Graph):
        if nav_graph is None:
            nav_graph = graph

    if dep_graph is None:
        dep_graph = build_dependency_graph(tasks, kitchen_map=kitchen_map)
    if nav_graph is None:
        tile_size = mechanics.movement.tile_size if mechanics is not None else 1.0
        nav_graph = build_navigation_graph(kitchen_map, tile_size=tile_size)

    return dep_graph, nav_graph


def resolve_task_station(task: Task, kitchen_map: KitchenMap) -> MapObject | None:
    """Resolve the MapObject for a task, or None if the task requires no station."""
    if task.assigned_station is not None:
        station = kitchen_map.stations_by_id.get(task.assigned_station)
        if station is None:
            raise ValueError(
                f"Task '{task.id}' references unknown station '{task.assigned_station}'."
            )
        return station

    if task.required_station is None:
        return None

    station_type = (
        task.required_station
        if isinstance(task.required_station, TileType)
        else TileType(task.required_station)
    )
    matches = kitchen_map.get_objects_by_type(station_type)
    if not matches:
        raise ValueError(
            f"Task '{task.id}' requires station '{station_type.value}' "
            f"absent from map '{kitchen_map.id}'."
        )
    return matches[0]


def is_unattended_task(task: Task, mechanics: MechanicsConfig | None = None) -> bool:
    """Return True when a task only needs a player to start, then runs unattended."""
    if not task.required_player:
        return True
    action_str = str(task.action_type)
    if mechanics is not None and action_str in mechanics.actions:
        return mechanics.actions[action_str].unattended
    return action_str == ActionType.COOK.value


def get_player_interaction_seconds(
    task: Task,
    player: PlayerConfig,
    mechanics: MechanicsConfig | None = None,
) -> float:
    """Return player interaction time required to initiate an unattended task."""
    if not is_unattended_task(task, mechanics):
        return 0.0
    if player.interaction_time > 0:
        return float(player.interaction_time)
    if mechanics is not None:
        return float(mechanics.interaction.drop_time)
    return 0.0


def get_processing_seconds(
    task: Task,
    player: PlayerConfig,
    mechanics: MechanicsConfig | None = None,
) -> float:
    """Return task processing time, applying skill_multiplier only to manual work."""
    if is_unattended_task(task, mechanics):
        return float(task.duration)
    return float(task.duration) / float(player.skill_multiplier)


def add_time_horizon_bounds(
    model: cp_model.CpModel,
    task_vars: list[TaskIntervalVars],
    horizon_ms: int,
) -> None:
    """Constrain all task starts and ends within [earliest_start, horizon_ms]."""
    for tv in task_vars:
        earliest_ms = to_ms(tv.task.earliest_start)
        if earliest_ms > horizon_ms:
            raise ValueError(
                f"Task '{tv.task.id}' earliest_start ({tv.task.earliest_start}s) "
                f"exceeds time_horizon ({from_ms(horizon_ms)}s)."
            )
        model.add(tv.move_start >= earliest_ms)
        model.add(tv.action_start >= tv.move_start)
        model.add(tv.player_end <= horizon_ms)
        model.add(tv.task_end <= horizon_ms)


def add_precedence_constraints(
    model: cp_model.CpModel,
    task_vars_by_id: dict[str, TaskIntervalVars],
    dependency_graph: nx.DiGraph,
) -> None:
    """Enforce DAG precedence: successor task start >= predecessor task end."""
    for prereq_id, succ_id in dependency_graph.edges:
        prereq_vars = task_vars_by_id[str(prereq_id)]
        succ_vars = task_vars_by_id[str(succ_id)]
        model.add(succ_vars.move_start >= prereq_vars.task_end)


def add_station_no_overlap(
    model: cp_model.CpModel,
    station_intervals: dict[str, list[cp_model.IntervalVar]],
    station_capacities: dict[str, int] | None = None,
) -> None:
    """Enforce station capacity using add_no_overlap (cap=1) or add_cumulative (cap>1)."""
    for station_id, intervals in station_intervals.items():
        if len(intervals) <= 1:
            continue
        cap = 1 if station_capacities is None else station_capacities.get(station_id, 1)
        if cap <= 1:
            model.add_no_overlap(intervals)
        else:
            model.add_cumulative(intervals, [1] * len(intervals), cap)


def add_player_no_overlap(
    model: cp_model.CpModel,
    task_assigned_intervals: dict[str, list[tuple[cp_model.IntVar, cp_model.IntervalVar]]],
    task_presence_vars: dict[str, list[cp_model.IntVar]],
) -> None:
    """Enforce single-player capacity with optional intervals and exactly-one assignment."""
    for task_id, presences in task_presence_vars.items():
        if not presences:
            raise ValueError(f"Task '{task_id}' has no eligible player assignments.")
        model.add_exactly_one(presences)

    for _player_id, entries in task_assigned_intervals.items():
        intervals = [interval for _, interval in entries]
        if len(intervals) > 1:
            model.add_no_overlap(intervals)


def add_unattended_cooking_split(
    model: cp_model.CpModel,
    prefix: str,
    action_start: cp_model.IntVar,
    interaction_ms: cp_model.IntVar | int,
    cook_duration_ms: int,
    horizon_ms: int,
) -> tuple[
    cp_model.IntervalVar,
    cp_model.IntervalVar,
    cp_model.IntervalVar,
    cp_model.IntVar,
    cp_model.IntVar,
]:
    """Split an unattended cooking task into start_cook (player+station) + cook (station-only).

    Returns ``(start_cook_interval, cook_interval, total_station_interval,
    start_cook_end, cook_end)``.
    """
    start_cook_end = model.new_int_var(0, horizon_ms, f"{prefix}_start_cook_end")
    cook_end = model.new_int_var(0, horizon_ms, f"{prefix}_cook_end")
    total_station_dur = model.new_int_var(
        cook_duration_ms, horizon_ms, f"{prefix}_total_station_dur"
    )

    model.add(start_cook_end == action_start + interaction_ms)
    model.add(cook_end == start_cook_end + cook_duration_ms)
    model.add(total_station_dur == interaction_ms + cook_duration_ms)

    start_cook_interval = model.new_interval_var(
        action_start, interaction_ms, start_cook_end, f"{prefix}_start_cook_iv"
    )
    cook_interval = model.new_interval_var(
        start_cook_end, cook_duration_ms, cook_end, f"{prefix}_cook_iv"
    )
    total_station_interval = model.new_interval_var(
        action_start, total_station_dur, cook_end, f"{prefix}_station_iv"
    )
    return (
        start_cook_interval,
        cook_interval,
        total_station_interval,
        start_cook_end,
        cook_end,
    )


def build_segments_and_metrics(
    scheduled_tasks: list[ScheduledTask],
    tasks_by_id: dict[str, Task],
    players: list[PlayerConfig],
    kitchen_map: KitchenMap,
    mechanics: MechanicsConfig | None = None,
) -> tuple[list[ScheduleSegment], float, float, float, float]:
    """Construct Gantt ScheduleSegments and compute schedule KPIs from ScheduledTasks."""
    ordered_tasks = sorted(
        scheduled_tasks,
        key=lambda st: (st.start_time, st.end_time, st.task_id),
    )

    tasks_by_player: dict[str, list[ScheduledTask]] = defaultdict(list)
    for st in ordered_tasks:
        if st.assigned_player is not None:
            tasks_by_player[st.assigned_player].append(st)

    segments: list[ScheduleSegment] = []
    busy_by_player: dict[str, float] = {p.id: 0.0 for p in players}

    for player in players:
        p_tasks = sorted(
            tasks_by_player.get(player.id, []),
            key=lambda st: (st.start_time, st.end_time, st.task_id),
        )
        cursor = 0.0
        for st in p_tasks:
            raw_task = tasks_by_id[st.task_id]
            unattended = is_unattended_task(raw_task, mechanics)

            if st.start_time - cursor > 1e-6:
                segments.append(
                    ScheduleSegment(
                        resource_id=player.id,
                        resource_type="player",
                        category=ActionType.WAIT.value,
                        task_id=None,
                        order_id=None,
                        start_time=cursor,
                        end_time=st.start_time,
                        label="wait",
                    )
                )

            action_start = st.start_time + st.travel_time
            if st.travel_time > 1e-6:
                dest_label = st.assigned_station or st.operation
                segments.append(
                    ScheduleSegment(
                        resource_id=player.id,
                        resource_type="player",
                        category=ActionType.MOVE.value,
                        task_id=st.task_id,
                        order_id=st.order_id,
                        start_time=st.start_time,
                        end_time=action_start,
                        label=f"move -> {dest_label}",
                    )
                )

            if unattended:
                player_action_end = action_start + st.interaction_time
                segments.append(
                    ScheduleSegment(
                        resource_id=player.id,
                        resource_type="player",
                        category=ActionType.START_COOK.value,
                        task_id=st.task_id,
                        order_id=st.order_id,
                        start_time=action_start,
                        end_time=player_action_end,
                        label=f"start_cook ({st.order_id})",
                    )
                )
                busy_by_player[player.id] += st.travel_time + st.interaction_time
                cursor = player_action_end
            else:
                category = str(raw_task.action_type)
                segments.append(
                    ScheduleSegment(
                        resource_id=player.id,
                        resource_type="player",
                        category=category,
                        task_id=st.task_id,
                        order_id=st.order_id,
                        start_time=action_start,
                        end_time=st.end_time,
                        label=f"{st.operation} ({st.order_id})",
                    )
                )
                busy_by_player[player.id] += st.end_time - st.start_time
                cursor = st.end_time

    for st in ordered_tasks:
        if not st.assigned_station:
            continue
        raw_task = tasks_by_id[st.task_id]
        action_start = st.start_time + st.travel_time
        if is_unattended_task(raw_task, mechanics):
            cook_start = action_start + st.interaction_time
            if st.interaction_time > 1e-6:
                segments.append(
                    ScheduleSegment(
                        resource_id=st.assigned_station,
                        resource_type="station",
                        category=ActionType.START_COOK.value,
                        task_id=st.task_id,
                        order_id=st.order_id,
                        start_time=action_start,
                        end_time=cook_start,
                        label=f"start_cook ({st.order_id})",
                    )
                )
            segments.append(
                ScheduleSegment(
                    resource_id=st.assigned_station,
                    resource_type="station",
                    category=ActionType.COOK.value,
                    task_id=st.task_id,
                    order_id=st.order_id,
                    start_time=cook_start,
                    end_time=st.end_time,
                    label=f"{st.operation} ({st.order_id})",
                )
            )
        else:
            segments.append(
                ScheduleSegment(
                    resource_id=st.assigned_station,
                    resource_type="station",
                    category=str(raw_task.action_type),
                    task_id=st.task_id,
                    order_id=st.order_id,
                    start_time=action_start,
                    end_time=st.end_time,
                    label=f"{st.operation} ({st.order_id})",
                )
            )

    # Ensure deterministic segment ordering
    segments.sort(
        key=lambda seg: (seg.start_time, seg.end_time, seg.resource_type, seg.resource_id)
    )

    makespan = max((st.end_time for st in ordered_tasks), default=0.0)
    total_travel_time = sum(st.travel_time for st in ordered_tasks)
    total_idle_time = sum(max(0.0, makespan - busy_by_player[p.id]) for p in players)
    workloads = [busy_by_player[p.id] for p in players]
    workload_imbalance = (max(workloads) - min(workloads)) if len(workloads) > 1 else 0.0

    # Ensure station IDs in segments match kitchen_map if needed (already assigned)
    _ = kitchen_map
    return segments, makespan, total_travel_time, total_idle_time, workload_imbalance


def build_schedule_explanation(
    strategy_name: str,
    objective_mode: str,
    scheduled_tasks: list[ScheduledTask],
    tasks_by_id: dict[str, Task],
    players: list[PlayerConfig],
    makespan: float,
    total_travel_time: float,
    total_idle_time: float,
    workload_imbalance: float,
    mechanics: MechanicsConfig | None = None,
    assignment_rationale: str = "",
) -> str:
    """Build a human-readable explanation covering assignments, order timing, travel, and idle."""
    if not scheduled_tasks:
        return (
            f"Strategy '{strategy_name}' ({objective_mode}) received 0 tasks; "
            "makespan is 0.00s."
        )

    player_counts: dict[str, int] = {p.id: 0 for p in players}
    player_busy: dict[str, float] = {p.id: 0.0 for p in players}
    station_busy: dict[str, float] = defaultdict(float)
    order_completion: dict[str, float] = defaultdict(float)

    for st in scheduled_tasks:
        raw_task = tasks_by_id[st.task_id]
        unattended = is_unattended_task(raw_task, mechanics)
        if st.assigned_player is not None:
            player_counts[st.assigned_player] = player_counts.get(st.assigned_player, 0) + 1
            busy_dur = (
                st.travel_time + st.interaction_time
                if unattended
                else (st.end_time - st.start_time)
            )
            player_busy[st.assigned_player] = player_busy.get(st.assigned_player, 0.0) + busy_dur
        if st.assigned_station is not None:
            station_busy[st.assigned_station] += st.end_time - (st.start_time + st.travel_time)
        if st.end_time > order_completion[st.order_id]:
            order_completion[st.order_id] = st.end_time

    player_summaries = [
        f"{p.id} ({p.name}): {player_counts[p.id]} tasks, "
        f"busy {player_busy[p.id]:.2f}s, idle {max(0.0, makespan - player_busy[p.id]):.2f}s"
        for p in players
    ]
    ordered_completions = sorted(order_completion.items(), key=lambda item: (item[1], item[0]))
    order_flow = ", ".join(f"{oid} @ {tend:.2f}s" for oid, tend in ordered_completions)

    bottleneck_text = "none"
    if station_busy:
        b_station, b_time = max(station_busy.items(), key=lambda item: item[1])
        util_pct = (b_time / makespan * 100.0) if makespan > 0 else 0.0
        bottleneck_text = f"{b_station} ({b_time:.2f}s busy, {util_pct:.1f}% of makespan)"

    parts = [
        f"Strategy '{strategy_name}' (objective: {objective_mode}) scheduled "
        f"{len(scheduled_tasks)} tasks with makespan {makespan:.2f}s.",
        f"Order completion sequence: {order_flow}.",
        f"Player allocation: {'; '.join(player_summaries)}.",
        f"Movement & idle: total travel cost {total_travel_time:.2f}s, "
        f"total player idle time {total_idle_time:.2f}s, "
        f"workload imbalance {workload_imbalance:.2f}s.",
        f"Highest-load station: {bottleneck_text}.",
    ]
    if assignment_rationale:
        parts.append(assignment_rationale)
    return " ".join(parts)


def resolve_route_for_task(
    kitchen_map: KitchenMap,
    map_graph: nx.Graph,
    current_pos: Position,
    station: MapObject | None,
    player: PlayerConfig,
    mechanics: MechanicsConfig | None = None,
    target_tile: Position | None = None,
) -> tuple[list[Position], float, Position]:
    """Compute grid route, travel time, and ending player position for a task."""
    from overcooked_optimizer.map_engine.pathfinding import (
        shortest_path,
        shortest_path_to_station,
    )

    if station is None:
        return [current_pos], 0.0, current_pos

    tile_size = mechanics.movement.tile_size if mechanics is not None else 1.0
    interaction_range = mechanics.movement.interaction_range if mechanics is not None else 1

    if target_tile is not None:
        path_res = shortest_path(
            map_graph,
            start=current_pos,
            destination=target_tile,
            player=player,
            tile_size=tile_size,
        )
        end_pos = target_tile
    else:
        path_res = shortest_path_to_station(
            kitchen_map,
            map_graph,
            start=current_pos,
            station=station,
            player=player,
            tile_size=tile_size,
            interaction_range=interaction_range,
        )
        end_pos = path_res.target_interaction_tile or current_pos

    if not path_res.reachable:
        raise ValueError(
            f"Station '{station.id}' at {station.position} is unreachable from {current_pos} "
            f"for player '{player.id}'."
        )

    return path_res.path, float(path_res.travel_time), end_pos
