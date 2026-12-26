"""Collision detection for player movement trajectories and station capacities."""

from __future__ import annotations

from collections import defaultdict
from enum import StrEnum

from pydantic import BaseModel, Field

from overcooked_optimizer.models.map import KitchenMap, Position
from overcooked_optimizer.models.task import ScheduledTask, ScheduleResult, ScheduleSegment


class CollisionType(StrEnum):
    """Canonical collision and capacity violation categories."""

    VERTEX = "vertex"
    EDGE_SWAP = "edge_swap"
    STATION_CAPACITY = "station_capacity"


class CollisionEvent(BaseModel):
    """Detected spatial or resource conflict between scheduled entities."""

    time: float = Field(ge=0)
    collision_type: CollisionType | str
    entities: list[str] = Field(default_factory=list)
    location: Position | None = None
    description: str


TimedPosition = tuple[float, Position]


def _build_occupancy_intervals(
    points: list[TimedPosition],
) -> list[tuple[float, float, Position]]:
    """Convert a sorted sequence of (time, position) points into occupancy intervals."""
    if not points:
        return []
    ordered = sorted(points, key=lambda item: item[0])
    collapsed: list[TimedPosition] = []
    for t, pos in ordered:
        if collapsed and collapsed[-1][1] == pos and abs(t - collapsed[-1][0]) < 1e-12:
            continue
        collapsed.append((t, pos))

    intervals: list[tuple[float, float, Position]] = []
    for idx, (t_start, pos) in enumerate(collapsed):
        t_end = collapsed[idx + 1][0] if idx + 1 < len(collapsed) else t_start
        if intervals and intervals[-1][2] == pos and abs(intervals[-1][1] - t_start) < 1e-12:
            prev_start, _, _ = intervals[-1]
            intervals[-1] = (prev_start, t_end, pos)
        else:
            intervals.append((t_start, t_end, pos))
    return intervals


def detect_vertex_collisions(
    trajectories: dict[str, list[TimedPosition]],
    time_tolerance: float = 1e-6,
) -> list[CollisionEvent]:
    """Detect instances where two players occupy the same tile simultaneously."""
    intervals_by_player = {
        player_id: _build_occupancy_intervals(points)
        for player_id, points in trajectories.items()
    }
    player_ids = sorted(intervals_by_player.keys())
    events: list[CollisionEvent] = []
    seen: set[tuple[float, str, str, Position]] = set()

    for i, p1 in enumerate(player_ids):
        for p2 in player_ids[i + 1 :]:
            for s1, e1, pos1 in intervals_by_player[p1]:
                for s2, e2, pos2 in intervals_by_player[p2]:
                    if pos1 != pos2:
                        continue
                    overlap_start = max(s1, s2)
                    overlap_end = min(e1, e2)
                    is_point_match = (
                        abs(e1 - s1) <= time_tolerance
                        and abs(e2 - s2) <= time_tolerance
                        and abs(s1 - s2) <= time_tolerance
                    )
                    has_interval_overlap = overlap_end - overlap_start > time_tolerance
                    if has_interval_overlap or is_point_match:
                        key = (round(overlap_start, 6), p1, p2, pos1)
                        if key in seen:
                            continue
                        seen.add(key)
                        events.append(
                            CollisionEvent(
                                time=overlap_start,
                                collision_type=CollisionType.VERTEX,
                                entities=[p1, p2],
                                location=pos1,
                                description=(
                                    f"Players {p1} and {p2} both occupy tile {pos1} "
                                    f"at t={overlap_start:.2f}s."
                                ),
                            )
                        )

    events.sort(key=lambda ev: (ev.time, ev.entities))
    return events


def _extract_move_steps(
    points: list[TimedPosition],
) -> list[tuple[float, float, Position, Position]]:
    """Extract adjacent-tile movement steps (t_start, t_end, src, dst) from a trajectory."""
    ordered = sorted(points, key=lambda item: item[0])
    steps: list[tuple[float, float, Position, Position]] = []
    for (t0, p0), (t1, p1) in zip(ordered, ordered[1:], strict=False):
        if p0 != p1 and (abs(p0[0] - p1[0]) + abs(p0[1] - p1[1])) == 1:
            steps.append((t0, t1, p0, p1))
    return steps


def detect_edge_swaps(
    trajectories: dict[str, list[TimedPosition]],
    time_tolerance: float = 1e-6,
) -> list[CollisionEvent]:
    """Detect instances where two players swap adjacent tiles in overlapping steps."""
    steps_by_player = {
        player_id: _extract_move_steps(points)
        for player_id, points in trajectories.items()
    }
    player_ids = sorted(steps_by_player.keys())
    events: list[CollisionEvent] = []
    seen: set[tuple[float, str, str, Position, Position]] = set()

    for i, p1 in enumerate(player_ids):
        for p2 in player_ids[i + 1 :]:
            for s1, e1, u1, v1 in steps_by_player[p1]:
                for s2, e2, u2, v2 in steps_by_player[p2]:
                    if u1 != v2 or v1 != u2:
                        continue
                    overlap_start = max(s1, s2)
                    overlap_end = min(e1, e2)
                    simultaneous_instant = (
                        abs(e1 - s1) <= time_tolerance
                        and abs(e2 - s2) <= time_tolerance
                        and abs(s1 - s2) <= time_tolerance
                    )
                    if overlap_end - overlap_start > time_tolerance or simultaneous_instant:
                        edge_pair = (min(u1, v1), max(u1, v1))
                        key = (round(overlap_start, 6), p1, p2, edge_pair[0], edge_pair[1])
                        if key in seen:
                            continue
                        seen.add(key)
                        events.append(
                            CollisionEvent(
                                time=overlap_start,
                                collision_type=CollisionType.EDGE_SWAP,
                                entities=[p1, p2],
                                location=u1,
                                description=(
                                    f"Players {p1} and {p2} swap adjacent tiles "
                                    f"{u1} <-> {v1} at t={overlap_start:.2f}s."
                                ),
                            )
                        )

    events.sort(key=lambda ev: (ev.time, ev.entities))
    return events


def detect_station_capacity_violations(
    segments: list[ScheduleSegment],
    kitchen_map: KitchenMap,
    scheduled_tasks: list[ScheduledTask] | None = None,
    time_tolerance: float = 1e-6,
) -> list[CollisionEvent]:
    """Detect intervals where active station usage exceeds the station's configured capacity."""
    usage_by_station: dict[str, list[tuple[float, float, str]]] = defaultdict(list)

    for seg in segments:
        is_station = (
            seg.resource_type == "station" or seg.resource_id in kitchen_map.stations_by_id
        )
        if not is_station:
            continue
        if seg.end_time - seg.start_time <= time_tolerance:
            continue
        label = seg.task_id or seg.label or "task"
        usage_by_station[seg.resource_id].append((seg.start_time, seg.end_time, label))

    if not usage_by_station and scheduled_tasks:
        for task in scheduled_tasks:
            if not task.assigned_station:
                continue
            station_start = task.start_time + task.travel_time
            if task.end_time - station_start <= time_tolerance:
                continue
            usage_by_station[task.assigned_station].append(
                (station_start, task.end_time, task.task_id)
            )

    events: list[CollisionEvent] = []
    for station_id, intervals in sorted(usage_by_station.items()):
        station = kitchen_map.stations_by_id.get(station_id)
        capacity = station.capacity if station is not None else 1
        location = station.position if station is not None else None

        # Sweep line: end events (-1) must precede start events (+1) at identical timestamps.
        sweep_points: list[tuple[float, int, str]] = []
        for start_t, end_t, label in intervals:
            sweep_points.append((start_t + time_tolerance, 1, label))
            sweep_points.append((end_t - time_tolerance, -1, label))
        sweep_points.sort(key=lambda item: (item[0], item[1], item[2]))

        active: list[str] = []
        in_violation = False
        for t_pt, delta, label in sweep_points:
            if delta == -1:
                if label in active:
                    active.remove(label)
                if len(active) <= capacity:
                    in_violation = False
            else:
                active.append(label)
                if len(active) > capacity and not in_violation:
                    in_violation = True
                    event_time = max(0.0, t_pt - time_tolerance)
                    events.append(
                        CollisionEvent(
                            time=event_time,
                            collision_type=CollisionType.STATION_CAPACITY,
                            entities=[station_id, *sorted(active)],
                            location=location,
                            description=(
                                f"Station '{station_id}' capacity {capacity} exceeded "
                                f"({len(active)} concurrent tasks: {', '.join(sorted(active))}) "
                                f"at t={event_time:.2f}s."
                            ),
                        )
                    )

    events.sort(key=lambda ev: (ev.time, ev.entities))
    return events


def _trajectories_from_schedule(schedule: ScheduleResult) -> dict[str, list[TimedPosition]]:
    """Reconstruct player timed trajectories from ScheduledTask routes and timings."""
    tasks_by_player: dict[str, list[ScheduledTask]] = defaultdict(list)
    for task in schedule.scheduled_tasks:
        if task.assigned_player and task.route:
            tasks_by_player[task.assigned_player].append(task)

    trajectories: dict[str, list[TimedPosition]] = {}
    for player_id, tasks in tasks_by_player.items():
        ordered = sorted(tasks, key=lambda item: (item.start_time, item.end_time))
        points: list[TimedPosition] = []
        for idx, task in enumerate(ordered):
            route = task.route
            if len(route) >= 2 and task.travel_time > 0:
                step_dt = task.travel_time / (len(route) - 1)
                for step_idx, pos in enumerate(route):
                    points.append((task.start_time + step_idx * step_dt, pos))
            else:
                points.append((task.start_time, route[0]))

            station_tile = route[-1]
            hold_until = task.end_time
            if idx + 1 < len(ordered) and ordered[idx + 1].start_time > hold_until:
                hold_until = ordered[idx + 1].start_time
            points.append((hold_until, station_tile))
        trajectories[player_id] = points

    return trajectories


def check_schedule_collisions(
    schedule: ScheduleResult,
    kitchen_map: KitchenMap,
    time_tolerance: float = 1e-6,
) -> list[CollisionEvent]:
    """Run vertex, edge-swap, and station capacity collision checks on a ScheduleResult."""
    trajectories = _trajectories_from_schedule(schedule)
    events: list[CollisionEvent] = []
    events.extend(detect_vertex_collisions(trajectories, time_tolerance=time_tolerance))
    events.extend(detect_edge_swaps(trajectories, time_tolerance=time_tolerance))
    events.extend(
        detect_station_capacity_violations(
            schedule.segments,
            kitchen_map,
            scheduled_tasks=schedule.scheduled_tasks,
            time_tolerance=time_tolerance,
        )
    )
    events.sort(key=lambda ev: (ev.time, str(ev.collision_type), ev.entities))
    return events
