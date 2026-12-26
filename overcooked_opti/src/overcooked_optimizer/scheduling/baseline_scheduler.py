"""Baseline heuristic schedulers (Strategy A: Naive, Strategy B: Role-Based)."""

from __future__ import annotations

import networkx as nx

from overcooked_optimizer.models.config import MechanicsConfig
from overcooked_optimizer.models.map import KitchenMap, Position
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.task import (
    ActionType,
    ScheduledTask,
    ScheduleResult,
    Task,
)
from overcooked_optimizer.scheduling.constraints import (
    build_schedule_explanation,
    build_segments_and_metrics,
    get_player_interaction_seconds,
    get_processing_seconds,
    is_unattended_task,
    resolve_graphs,
    resolve_route_for_task,
    resolve_task_station,
)

PREP_ROLE_ACTIONS: frozenset[str] = frozenset(
    {
        ActionType.PREPARE.value,
        ActionType.CHOP.value,
        ActionType.ASSEMBLE.value,
        ActionType.PICKUP.value,
        ActionType.DROP.value,
    }
)

COOK_DELIVER_ROLE_ACTIONS: frozenset[str] = frozenset(
    {
        ActionType.COOK.value,
        ActionType.START_COOK.value,
        ActionType.DELIVER.value,
        ActionType.WASH.value,
    }
)


def _assign_player_roles(players: list[PlayerConfig]) -> dict[str, str]:
    """Assign each player to 'prep' or 'cook_deliver' round-robin (or 'all' if solo)."""
    if len(players) == 1:
        return {players[0].id: "all"}
    return {
        player.id: ("prep" if idx % 2 == 0 else "cook_deliver")
        for idx, player in enumerate(players)
    }


def _task_role(task: Task) -> str:
    """Classify a task into 'prep' or 'cook_deliver'."""
    action_str = str(task.action_type)
    if action_str in COOK_DELIVER_ROLE_ACTIONS:
        return "cook_deliver"
    return "prep"


def _empty_schedule_result(
    strategy_name: str,
    objective_mode: str,
    explanation: str,
) -> ScheduleResult:
    """Return a clean zero-task ScheduleResult."""
    return ScheduleResult(
        strategy_name=strategy_name,
        objective_mode=objective_mode,
        makespan=0.0,
        total_travel_time=0.0,
        total_idle_time=0.0,
        workload_imbalance=0.0,
        scheduled_tasks=[],
        segments=[],
        solver_status="FEASIBLE",
        solve_time_seconds=0.0,
        explanation=explanation,
    )


def _evaluate_candidate(
    task: Task,
    player: PlayerConfig,
    player_free_at: float,
    player_pos: Position,
    completed_end: dict[str, float],
    station_slots: dict[str, list[float]],
    kitchen_map: KitchenMap,
    map_graph: nx.Graph,
    mechanics: MechanicsConfig | None,
) -> tuple[
    float,
    float,
    float,
    float,
    float,
    list[Position],
    Position,
    str | None,
    Position | None,
    int,
]:
    """Compute exact feasible timing and route for assigning (player, task)."""
    prereq_end = max((completed_end[pre] for pre in task.prerequisites), default=0.0)
    station = resolve_task_station(task, kitchen_map)
    route, travel_time, end_pos = resolve_route_for_task(
        kitchen_map=kitchen_map,
        map_graph=map_graph,
        current_pos=player_pos,
        station=station,
        player=player,
        mechanics=mechanics,
    )

    earliest_depart = max(player_free_at, float(task.earliest_start), prereq_end)
    arrival = earliest_depart + travel_time

    slot_idx = 0
    station_avail = 0.0
    station_id: str | None = None
    station_pos: Position | None = task.location
    if station is not None:
        station_id = station.id
        station_pos = station.position
        slots = station_slots[station_id]
        slot_idx = min(range(len(slots)), key=lambda idx: slots[idx])
        station_avail = slots[slot_idx]

    action_start = max(arrival, station_avail)
    move_start = action_start - travel_time

    interaction_time = get_player_interaction_seconds(task, player, mechanics)
    processing_time = get_processing_seconds(task, player, mechanics)
    unattended = is_unattended_task(task, mechanics)

    player_end = (
        action_start + interaction_time
        if unattended
        else action_start + interaction_time + processing_time
    )
    task_end = action_start + interaction_time + processing_time

    return (
        move_start,
        action_start,
        player_end,
        task_end,
        travel_time,
        route,
        end_pos,
        station_id,
        station_pos,
        slot_idx,
    )


def _run_greedy_dispatch(
    strategy_name: str,
    tasks: list[Task],
    graph: nx.Graph | nx.DiGraph | None,
    players: list[PlayerConfig],
    kitchen_map: KitchenMap,
    mechanics: MechanicsConfig | None,
    map_graph: nx.Graph | None,
    time_horizon: float,
    role_restricted: bool,
    rationale: str,
) -> ScheduleResult:
    """Execute discrete-event greedy dispatch for baseline scheduling strategies."""
    if not players:
        raise ValueError("At least one player is required to build a schedule.")

    if not tasks:
        return _empty_schedule_result(
            strategy_name=strategy_name,
            objective_mode="heuristic",
            explanation=f"Strategy '{strategy_name}' received 0 tasks; makespan is 0.00s.",
        )

    dep_graph, nav_graph = resolve_graphs(
        tasks=tasks,
        graph=graph,
        kitchen_map=kitchen_map,
        mechanics=mechanics,
        map_graph=map_graph,
    )

    tasks_by_id: dict[str, Task] = {t.id: t for t in tasks}
    unscheduled: set[str] = set(tasks_by_id.keys())
    completed_end: dict[str, float] = {}
    scheduled_tasks: list[ScheduledTask] = []

    player_by_id = {p.id: p for p in players}
    player_free_at: dict[str, float] = {p.id: 0.0 for p in players}
    player_pos: dict[str, Position] = {p.id: p.start_position for p in players}
    station_slots: dict[str, list[float]] = {
        obj.id: [0.0] * obj.capacity for obj in kitchen_map.objects
    }
    player_roles = _assign_player_roles(players)

    while unscheduled:
        ready_ids = sorted(
            tid
            for tid in unscheduled
            if all(pre in completed_end for pre in dep_graph.predecessors(tid))
        )
        if not ready_ids:
            raise ValueError("Deadlock detected: no ready tasks remain in DAG.")

        if not role_restricted:
            # Naive: pick the earliest-available player, who greedily chooses nearest ready task.
            chosen_player_id = min(
                (p.id for p in players),
                key=lambda pid: (player_free_at[pid], players.index(player_by_id[pid])),
            )
            chosen_player = player_by_id[chosen_player_id]
            p_time = player_free_at[chosen_player_id]

            candidates = []
            for tid in ready_ids:
                task = tasks_by_id[tid]
                eval_res = _evaluate_candidate(
                    task=task,
                    player=chosen_player,
                    player_free_at=p_time,
                    player_pos=player_pos[chosen_player_id],
                    completed_end=completed_end,
                    station_slots=station_slots,
                    kitchen_map=kitchen_map,
                    map_graph=nav_graph,
                    mechanics=mechanics,
                )
                move_start, action_start, _, _, travel_time, *_ = eval_res
                prereq_end = max((completed_end[pre] for pre in task.prerequisites), default=0.0)
                is_unlocked_now = max(float(task.earliest_start), prereq_end) <= p_time + 1e-6
                if is_unlocked_now:
                    rank = (0, action_start, travel_time, tid)
                else:
                    rank = (1, action_start, travel_time, tid)
                candidates.append((rank, chosen_player, task, eval_res))

            candidates.sort(key=lambda item: item[0])
            _, best_player, best_task, best_eval = candidates[0]
        else:
            # Role-based: filter by player role, fallback to all players only if role absent.
            candidates = []
            for tid in ready_ids:
                task = tasks_by_id[tid]
                req_role = _task_role(task)
                eligible_players = [
                    p for p in players if player_roles[p.id] in ("all", req_role)
                ]
                if not eligible_players:
                    eligible_players = players

                for p in eligible_players:
                    eval_res = _evaluate_candidate(
                        task=task,
                        player=p,
                        player_free_at=player_free_at[p.id],
                        player_pos=player_pos[p.id],
                        completed_end=completed_end,
                        station_slots=station_slots,
                        kitchen_map=kitchen_map,
                        map_graph=nav_graph,
                        mechanics=mechanics,
                    )
                    _, action_start, _, task_end, travel_time, *_ = eval_res
                    rank = (
                        0,
                        action_start,
                        player_free_at[p.id],
                        f"{travel_time:.6f}_{tid}_{p.id}",
                    )
                    candidates.append((rank, p, task, eval_res))

            candidates.sort(key=lambda item: (item[0][1], item[0][2], item[0][3]))
            _, best_player, best_task, best_eval = candidates[0]

        (
            move_start,
            action_start,
            player_end,
            task_end,
            travel_time,
            route,
            end_pos,
            station_id,
            station_pos,
            slot_idx,
        ) = best_eval

        interaction_time = get_player_interaction_seconds(best_task, best_player, mechanics)
        processing_time = get_processing_seconds(best_task, best_player, mechanics)

        scheduled_tasks.append(
            ScheduledTask(
                task_id=best_task.id,
                order_id=best_task.order_id,
                operation=best_task.operation,
                assigned_player=best_player.id,
                assigned_station=station_id,
                travel_time=travel_time,
                interaction_time=interaction_time,
                processing_time=processing_time,
                start_time=move_start,
                end_time=task_end,
                location=station_pos,
                route=route,
            )
        )

        player_free_at[best_player.id] = player_end
        player_pos[best_player.id] = end_pos
        if station_id is not None:
            station_slots[station_id][slot_idx] = task_end

        completed_end[best_task.id] = task_end
        unscheduled.remove(best_task.id)

    segments, makespan, total_travel, total_idle, imbalance = build_segments_and_metrics(
        scheduled_tasks=scheduled_tasks,
        tasks_by_id=tasks_by_id,
        players=players,
        kitchen_map=kitchen_map,
        mechanics=mechanics,
    )

    solver_status = "FEASIBLE" if makespan <= time_horizon + 1e-6 else "OVER_HORIZON"
    explanation = build_schedule_explanation(
        strategy_name=strategy_name,
        objective_mode="heuristic",
        scheduled_tasks=scheduled_tasks,
        tasks_by_id=tasks_by_id,
        players=players,
        makespan=makespan,
        total_travel_time=total_travel,
        total_idle_time=total_idle,
        workload_imbalance=imbalance,
        mechanics=mechanics,
        assignment_rationale=rationale,
    )

    return ScheduleResult(
        strategy_name=strategy_name,
        objective_mode="heuristic",
        makespan=makespan,
        total_travel_time=total_travel,
        total_idle_time=total_idle,
        workload_imbalance=imbalance,
        scheduled_tasks=scheduled_tasks,
        segments=segments,
        solver_status=solver_status,
        solve_time_seconds=0.0,
        explanation=explanation,
    )


def generate_naive_schedule(
    tasks: list[Task],
    graph: nx.Graph | nx.DiGraph | None,
    players: list[PlayerConfig],
    kitchen_map: KitchenMap,
    mechanics: MechanicsConfig | None = None,
    map_graph: nx.Graph | None = None,
    time_horizon: float = 120.0,
) -> ScheduleResult:
    """Strategy A (naive): players greedily select the nearest available ready task."""
    return _run_greedy_dispatch(
        strategy_name="naive",
        tasks=tasks,
        graph=graph,
        players=players,
        kitchen_map=kitchen_map,
        mechanics=mechanics,
        map_graph=map_graph,
        time_horizon=time_horizon,
        role_restricted=False,
        rationale=(
            "Assignment rule: each free player greedily selects the nearest ready task "
            "(by travel time and earliest station availability) without global lookahead."
        ),
    )


def generate_role_based_schedule(
    tasks: list[Task],
    graph: nx.Graph | nx.DiGraph | None,
    players: list[PlayerConfig],
    kitchen_map: KitchenMap,
    mechanics: MechanicsConfig | None = None,
    map_graph: nx.Graph | None = None,
    time_horizon: float = 120.0,
) -> ScheduleResult:
    """Strategy B (role_based): fixed division between prep/assembly and cook/delivery."""
    return _run_greedy_dispatch(
        strategy_name="role_based",
        tasks=tasks,
        graph=graph,
        players=players,
        kitchen_map=kitchen_map,
        mechanics=mechanics,
        map_graph=map_graph,
        time_horizon=time_horizon,
        role_restricted=True,
        rationale=(
            "Assignment rule: fixed role specialization — Player 1 handles preparation "
            "(prepare, chop, assemble) while Player 2 handles cooking, washing, and delivery."
        ),
    )


def generate_baseline_schedules(
    tasks: list[Task],
    graph: nx.Graph | nx.DiGraph | None,
    players: list[PlayerConfig],
    kitchen_map: KitchenMap,
    mechanics: MechanicsConfig | None = None,
    map_graph: nx.Graph | None = None,
    time_horizon: float = 120.0,
) -> list[ScheduleResult]:
    """Generate both baseline strategies: [naive_schedule, role_based_schedule]."""
    naive = generate_naive_schedule(
        tasks=tasks,
        graph=graph,
        players=players,
        kitchen_map=kitchen_map,
        mechanics=mechanics,
        map_graph=map_graph,
        time_horizon=time_horizon,
    )
    role_based = generate_role_based_schedule(
        tasks=tasks,
        graph=graph,
        players=players,
        kitchen_map=kitchen_map,
        mechanics=mechanics,
        map_graph=map_graph,
        time_horizon=time_horizon,
    )
    return [naive, role_based]
