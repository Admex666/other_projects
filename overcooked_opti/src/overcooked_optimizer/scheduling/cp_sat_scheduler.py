"""OR-Tools CP-SAT scheduler with sequence-dependent travel and unattended cooking."""

from __future__ import annotations

import time
from typing import TYPE_CHECKING, Any

import networkx as nx
from ortools.sat.python import cp_model

from overcooked_optimizer.map_engine.grid import get_interaction_positions
from overcooked_optimizer.map_engine.pathfinding import shortest_path
from overcooked_optimizer.models.config import MechanicsConfig
from overcooked_optimizer.models.map import KitchenMap, MapObject, Position
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.task import ScheduledTask, ScheduleResult, Task
from overcooked_optimizer.production.dependency_graph import calculate_critical_path

if TYPE_CHECKING:
    from overcooked_optimizer.optimization.objective import ObjectiveMode, ObjectiveWeights
from overcooked_optimizer.scheduling.constraints import (
    TaskIntervalVars,
    add_player_no_overlap,
    add_precedence_constraints,
    add_station_no_overlap,
    add_time_horizon_bounds,
    add_unattended_cooking_split,
    build_schedule_explanation,
    build_segments_and_metrics,
    from_ms,
    get_player_interaction_seconds,
    get_processing_seconds,
    is_unattended_task,
    resolve_graphs,
    resolve_route_for_task,
    resolve_task_station,
    to_ms,
)

_SOLVER_STATUS_NAMES: dict[cp_model.CpSolverStatus, str] = {
    cp_model.OPTIMAL: "OPTIMAL",
    cp_model.FEASIBLE: "FEASIBLE",
    cp_model.INFEASIBLE: "INFEASIBLE",
    cp_model.MODEL_INVALID: "MODEL_INVALID",
    cp_model.UNKNOWN: "UNKNOWN",
}


class CpSatScheduler:
    """Exact CP-SAT scheduler modeling precedence, resource capacities, and grid routing."""

    def __init__(
        self,
        time_horizon: float = 120.0,
        time_limit_seconds: float = 10.0,
        num_search_workers: int = 8,
        random_seed: int = 42,
    ) -> None:
        if time_horizon <= 0:
            raise ValueError(f"time_horizon must be > 0, got {time_horizon}.")
        if time_limit_seconds <= 0:
            raise ValueError(f"time_limit_seconds must be > 0, got {time_limit_seconds}.")
        self.time_horizon = time_horizon
        self.time_limit_seconds = time_limit_seconds
        self.num_search_workers = num_search_workers
        self.random_seed = random_seed

    def solve(
        self,
        tasks: list[Task],
        graph: nx.Graph | nx.DiGraph | None,
        players: list[PlayerConfig],
        kitchen_map: KitchenMap,
        mechanics: MechanicsConfig | None = None,
        map_graph: nx.Graph | None = None,
        objective_mode: ObjectiveMode | str = "makespan",
        weights: ObjectiveWeights | None = None,
        strategy_name: str = "optimized",
    ) -> ScheduleResult:
        """Build and solve the CP-SAT scheduling model for the provided tasks and map."""
        from overcooked_optimizer.optimization.objective import (
            ObjectiveMetricVars,
            ObjectiveScales,
            build_cp_sat_objective,
            normalize_objective_mode,
        )

        if not players:
            raise ValueError("At least one player is required to schedule tasks.")

        resolved_mode = normalize_objective_mode(objective_mode)

        if not tasks:
            return ScheduleResult(
                strategy_name=strategy_name,
                objective_mode=resolved_mode.value,
                makespan=0.0,
                total_travel_time=0.0,
                total_idle_time=0.0,
                workload_imbalance=0.0,
                scheduled_tasks=[],
                segments=[],
                solver_status="OPTIMAL",
                solve_time_seconds=0.0,
                explanation=(
                    f"Strategy '{strategy_name}' ({resolved_mode.value}) received 0 tasks; "
                    "makespan is 0.00s."
                ),
            )

        dep_graph, nav_graph = resolve_graphs(
            tasks=tasks,
            graph=graph,
            kitchen_map=kitchen_map,
            mechanics=mechanics,
            map_graph=map_graph,
        )

        tile_size = mechanics.movement.tile_size if mechanics is not None else 1.0
        interaction_range = mechanics.movement.interaction_range if mechanics is not None else 1
        horizon_ms = to_ms(self.time_horizon)

        num_tasks = len(tasks)
        num_players = len(players)
        task_idx_by_id = {task.id: idx for idx, task in enumerate(tasks)}
        tasks_by_id = {task.id: task for task in tasks}

        # Precompute ancestor/descendant sets to prune impossible circuit arcs (desc -> anc)
        ancestors_by_idx: list[set[int]] = [
            {task_idx_by_id[str(anc)] for anc in nx.ancestors(dep_graph, task.id)}
            for task in tasks
        ]

        # Collect stations and candidate interaction tiles per task
        task_stations: list[MapObject | None] = [
            resolve_task_station(task, kitchen_map) for task in tasks
        ]
        task_cand_tiles: list[list[Position]] = []
        all_tiles_set: set[Position] = set()

        for p in players:
            if p.start_position not in nav_graph:
                raise ValueError(
                    f"Player '{p.id}' start_position {p.start_position} is not walkable."
                )
            all_tiles_set.add(p.start_position)

        for j, task in enumerate(tasks):
            station = task_stations[j]
            if station is not None:
                cands = [
                    pos
                    for pos in get_interaction_positions(
                        kitchen_map, station, interaction_range=interaction_range
                    )
                    if pos in nav_graph
                ]
                if not cands:
                    raise ValueError(
                        f"Station '{station.id}' at {station.position} has no reachable "
                        "interaction tiles."
                    )
                task_cand_tiles.append(cands)
                all_tiles_set.update(cands)
            elif task.location is not None and task.location in nav_graph:
                task_cand_tiles.append([task.location])
                all_tiles_set.add(task.location)
            else:
                task_cand_tiles.append([])

        idx_to_tile = sorted(all_tiles_set)
        tile_to_idx = {pos: idx for idx, pos in enumerate(idx_to_tile)}
        num_tiles = len(idx_to_tile)

        # Precompute flat pairwise travel_ms matrix per player
        flat_travel_by_player: list[list[int]] = []
        max_travel_ms = 0
        for p in players:
            table: list[int] = [0] * (num_tiles * num_tiles)
            for u, src_pos in enumerate(idx_to_tile):
                for v, dst_pos in enumerate(idx_to_tile):
                    if u == v:
                        table[u * num_tiles + v] = 0
                        continue
                    res = shortest_path(
                        nav_graph,
                        start=src_pos,
                        destination=dst_pos,
                        player=p,
                        tile_size=tile_size,
                    )
                    if res.reachable:
                        t_ms = to_ms(res.travel_time)
                        table[u * num_tiles + v] = t_ms
                        if t_ms > max_travel_ms:
                            max_travel_ms = t_ms
                    else:
                        table[u * num_tiles + v] = horizon_ms + 1
            flat_travel_by_player.append(table)

        model = cp_model.CpModel()

        # Task decision variables
        task_vars_list: list[TaskIntervalVars] = []
        task_vars_by_id: dict[str, TaskIntervalVars] = {}
        tile_vars: list[cp_model.IntVar] = []
        pred_tile_vars: list[cp_model.IntVar] = []

        x_vars: list[list[cp_model.IntVar]] = [
            [model.new_bool_var(f"x_{p}_{j}") for j in range(num_tasks)]
            for p in range(num_players)
        ]

        station_intervals: dict[str, list[cp_model.IntervalVar]] = {
            obj.id: [] for obj in kitchen_map.objects
        }
        station_capacities: dict[str, int] = {
            obj.id: obj.capacity for obj in kitchen_map.objects
        }
        player_assigned_intervals: dict[str, list[tuple[cp_model.IntVar, cp_model.IntervalVar]]] = {
            p.id: [] for p in players
        }
        task_presence_vars: dict[str, list[cp_model.IntVar]] = {t.id: [] for t in tasks}

        player_busy_terms: list[list[cp_model.IntVar]] = [[] for _ in range(num_players)]
        player_work_terms: list[list[cp_model.IntVar]] = [[] for _ in range(num_players)]

        for j, task in enumerate(tasks):
            unattended = is_unattended_task(task, mechanics)
            move_start = model.new_int_var(0, horizon_ms, f"move_start_{j}")
            travel_ms_var = model.new_int_var(0, max_travel_ms, f"travel_{j}")
            action_start = model.new_int_var(0, horizon_ms, f"action_start_{j}")
            model.add(action_start == move_start + travel_ms_var)

            # Tile variables for exact spatial routing
            pred_tile = model.new_int_var(0, num_tiles - 1, f"pred_tile_{j}")
            pred_tile_vars.append(pred_tile)

            if task_cand_tiles[j]:
                allowed_tile_ids = [tile_to_idx[pos] for pos in task_cand_tiles[j]]
                tile_var = model.new_int_var_from_domain(
                    cp_model.Domain.FromValues(allowed_tile_ids), f"tile_{j}"
                )
                tile_vars.append(tile_var)

                flat_idx = model.new_int_var(0, num_tiles * num_tiles - 1, f"tile_pair_{j}")
                model.add(flat_idx == pred_tile * num_tiles + tile_var)

                # Bind travel time according to assigned player (single add_element if same table)
                if all(
                    flat_travel_by_player[p_idx] == flat_travel_by_player[0]
                    for p_idx in range(1, num_players)
                ):
                    model.add_element(flat_idx, flat_travel_by_player[0], travel_ms_var)
                else:
                    for p_idx in range(num_players):
                        p_travel = model.new_int_var(0, horizon_ms + 1, f"ptravel_{p_idx}_{j}")
                        model.add_element(flat_idx, flat_travel_by_player[p_idx], p_travel)
                        model.add(travel_ms_var == p_travel).only_enforce_if(x_vars[p_idx][j])
            else:
                tile_var = model.new_int_var(0, num_tiles - 1, f"tile_{j}")
                tile_vars.append(tile_var)
                model.add(tile_var == pred_tile)
                model.add(travel_ms_var == 0)

            # Player-dependent interaction and processing durations
            inter_options = [
                to_ms(get_player_interaction_seconds(task, p, mechanics)) for p in players
            ]
            proc_options = [
                to_ms(get_processing_seconds(task, p, mechanics)) for p in players
            ]

            if len(set(inter_options)) == 1:
                inter_dur_expr: cp_model.IntVar | int = inter_options[0]
            else:
                inter_var = model.new_int_var(
                    min(inter_options), max(inter_options), f"inter_{j}"
                )
                for p_idx, val in enumerate(inter_options):
                    model.add(inter_var == val).only_enforce_if(x_vars[p_idx][j])
                inter_dur_expr = inter_var

            if len(set(proc_options)) == 1:
                proc_dur_expr: cp_model.IntVar | int = proc_options[0]
            else:
                proc_var = model.new_int_var(
                    min(proc_options), max(proc_options), f"proc_{j}"
                )
                for p_idx, val in enumerate(proc_options):
                    model.add(proc_var == val).only_enforce_if(x_vars[p_idx][j])
                proc_dur_expr = proc_var

            station = task_stations[j]
            start_cook_iv: cp_model.IntervalVar | None = None
            cook_iv: cp_model.IntervalVar | None = None
            station_iv: cp_model.IntervalVar | None = None

            if unattended:
                cook_dur_ms = to_ms(float(task.duration))
                (
                    start_cook_iv,
                    cook_iv,
                    station_iv,
                    player_end,
                    task_end,
                ) = add_unattended_cooking_split(
                    model=model,
                    prefix=f"t{j}",
                    action_start=action_start,
                    interaction_ms=inter_dur_expr,
                    cook_duration_ms=cook_dur_ms,
                    horizon_ms=horizon_ms,
                )
                if station is not None:
                    station_intervals[station.id].append(station_iv)
            else:
                player_end = model.new_int_var(0, horizon_ms, f"player_end_{j}")
                task_end = model.new_int_var(0, horizon_ms, f"task_end_{j}")
                model.add(player_end == action_start + inter_dur_expr + proc_dur_expr)
                model.add(task_end == player_end)
                if station is not None:
                    if isinstance(proc_dur_expr, int) and isinstance(inter_dur_expr, int):
                        st_dur: cp_model.IntVar | int = inter_dur_expr + proc_dur_expr
                    else:
                        st_dur = model.new_int_var(0, horizon_ms, f"st_dur_{j}")
                        model.add(st_dur == inter_dur_expr + proc_dur_expr)
                    station_iv = model.new_interval_var(
                        action_start, st_dur, task_end, f"st_iv_{j}"
                    )
                    station_intervals[station.id].append(station_iv)

            tv = TaskIntervalVars(
                task=task,
                move_start=move_start,
                action_start=action_start,
                player_end=player_end,
                task_end=task_end,
                travel_ms=travel_ms_var,
                is_unattended=unattended,
                station_interval=station_iv,
                start_cook_interval=start_cook_iv,
                cook_interval=cook_iv,
            )
            task_vars_list.append(tv)
            task_vars_by_id[task.id] = tv

            # Optional player intervals & workload accounting
            p_span_dur = model.new_int_var(0, horizon_ms, f"p_span_dur_{j}")
            model.add(p_span_dur == player_end - move_start)

            p_work_dur = model.new_int_var(0, horizon_ms, f"p_work_dur_{j}")
            model.add(p_work_dur == player_end - action_start)

            for p_idx, player in enumerate(players):
                presence = x_vars[p_idx][j]
                task_presence_vars[task.id].append(presence)
                opt_iv = model.new_optional_interval_var(
                    move_start, p_span_dur, player_end, presence, f"p_iv_{p_idx}_{j}"
                )
                player_assigned_intervals[player.id].append((presence, opt_iv))

                busy_term = model.new_int_var(0, horizon_ms, f"busy_{p_idx}_{j}")
                model.add(busy_term == p_span_dur).only_enforce_if(presence)
                model.add(busy_term == 0).only_enforce_if(presence.Not())
                player_busy_terms[p_idx].append(busy_term)

                work_term = model.new_int_var(0, horizon_ms, f"work_{p_idx}_{j}")
                model.add(work_term == p_work_dur).only_enforce_if(presence)
                model.add(work_term == 0).only_enforce_if(presence.Not())
                player_work_terms[p_idx].append(work_term)

        # Core modular constraints
        add_time_horizon_bounds(model, task_vars_list, horizon_ms)
        add_precedence_constraints(model, task_vars_by_id, dep_graph)
        add_station_no_overlap(model, station_intervals, station_capacities)
        add_player_no_overlap(model, player_assigned_intervals, task_presence_vars)

        # Per-player sequence-dependent travel via add_circuit
        for p_idx, player in enumerate(players):
            depot_tile_id = tile_to_idx[player.start_position]
            arcs: list[tuple[int, int, Any]] = []

            player_idle_flag = model.new_bool_var(f"p_{p_idx}_no_tasks")
            model.add(sum(x_vars[p_idx]) == 0).only_enforce_if(player_idle_flag)
            model.add(sum(x_vars[p_idx]) >= 1).only_enforce_if(player_idle_flag.Not())
            arcs.append((0, 0, player_idle_flag))

            for j in range(num_tasks):
                # Self-loop when task j is NOT assigned to player p
                arcs.append((j + 1, j + 1, x_vars[p_idx][j].Not()))

                # Depot -> task j
                arc_first = model.new_bool_var(f"arc_{p_idx}_0_{j}")
                arcs.append((0, j + 1, arc_first))
                model.add_implication(arc_first, x_vars[p_idx][j])
                model.add(pred_tile_vars[j] == depot_tile_id).only_enforce_if(arc_first)

                # Task j -> depot
                arc_last = model.new_bool_var(f"arc_{p_idx}_{j}_0")
                arcs.append((j + 1, 0, arc_last))
                model.add_implication(arc_last, x_vars[p_idx][j])

                # Task i -> task j
                for i in range(num_tasks):
                    if i == j:
                        continue
                    if j in ancestors_by_idx[i]:
                        # Cannot transition from descendant i to ancestor j
                        continue
                    arc_seq = model.new_bool_var(f"arc_{p_idx}_{i}_{j}")
                    arcs.append((i + 1, j + 1, arc_seq))
                    model.add_implication(arc_seq, x_vars[p_idx][i])
                    model.add_implication(arc_seq, x_vars[p_idx][j])
                    model.add(pred_tile_vars[j] == tile_vars[i]).only_enforce_if(arc_seq)
                    model.add(
                        task_vars_list[j].move_start >= task_vars_list[i].player_end
                    ).only_enforce_if(arc_seq)

            model.add_circuit(arcs)

        # Objective variables
        makespan_ms = model.new_int_var(0, horizon_ms, "makespan_ms")
        model.add_max_equality(makespan_ms, [tv.task_end for tv in task_vars_list])

        max_total_travel = num_tasks * max(1, max_travel_ms)
        total_travel_ms = model.new_int_var(0, max_total_travel, "total_travel_ms")
        model.add(total_travel_ms == sum(tv.travel_ms for tv in task_vars_list))

        player_busy_totals: list[cp_model.IntVar] = []
        player_idle_obj_vars: list[cp_model.IntVar] = []
        for p_idx in range(num_players):
            p_busy = model.new_int_var(0, horizon_ms, f"p_busy_total_{p_idx}")
            model.add(p_busy == sum(player_busy_terms[p_idx]))
            player_busy_totals.append(p_busy)

            p_work = model.new_int_var(0, horizon_ms, f"p_work_total_{p_idx}")
            model.add(p_work == sum(player_work_terms[p_idx]))

            p_idle = model.new_int_var(0, horizon_ms, f"p_idle_obj_{p_idx}")
            model.add(p_idle == makespan_ms - p_work)
            player_idle_obj_vars.append(p_idle)

        total_idle_ms = model.new_int_var(0, num_players * horizon_ms, "total_idle_ms")
        model.add(total_idle_ms == sum(player_idle_obj_vars))

        max_workload_ms = model.new_int_var(0, horizon_ms, "max_workload_ms")
        min_workload_ms = model.new_int_var(0, horizon_ms, "min_workload_ms")
        model.add_max_equality(max_workload_ms, player_busy_totals)
        model.add_min_equality(min_workload_ms, player_busy_totals)
        workload_imbalance_ms = model.new_int_var(0, horizon_ms, "workload_imbalance_ms")
        model.add(workload_imbalance_ms == max_workload_ms - min_workload_ms)

        # Risk penalty: post-cook waiting delay (burn risk) + workload imbalance
        cook_wait_vars: list[cp_model.IntVar] = []
        for j, tv in enumerate(task_vars_list):
            if tv.is_unattended:
                for succ_id in dep_graph.successors(tv.task.id):
                    succ_tv = task_vars_by_id[str(succ_id)]
                    wait_var = model.new_int_var(0, horizon_ms, f"cook_wait_{j}_{succ_id}")
                    model.add(wait_var == succ_tv.action_start - tv.task_end)
                    cook_wait_vars.append(wait_var)

        risk_upper = horizon_ms * (len(cook_wait_vars) + 1)
        risk_penalty_ms = model.new_int_var(0, risk_upper, "risk_penalty_ms")
        model.add(risk_penalty_ms == sum(cook_wait_vars) + workload_imbalance_ms)

        cp_res = calculate_critical_path(dep_graph)
        cp_ms = max(1, to_ms(cp_res.duration))
        scales = ObjectiveScales(
            makespan_ms=cp_ms,
            travel_ms=max(1, num_tasks * 2000),
            idle_ms=max(1, num_players * cp_ms),
            risk_ms=cp_ms,
            imbalance_ms=cp_ms,
        )

        obj_coeffs = build_cp_sat_objective(
            model=model,
            mode=resolved_mode,
            vars_bundle=ObjectiveMetricVars(
                makespan_ms=makespan_ms,
                total_travel_ms=total_travel_ms,
                total_idle_ms=total_idle_ms,
                workload_imbalance_ms=workload_imbalance_ms,
                risk_penalty_ms=risk_penalty_ms,
            ),
            scales=scales,
            weights=weights,
        )

        # Solve
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = self.time_limit_seconds
        solver.parameters.num_search_workers = self.num_search_workers
        solver.parameters.random_seed = self.random_seed

        t0 = time.perf_counter()
        status = solver.solve(model)
        solve_time = time.perf_counter() - t0
        status_str = _SOLVER_STATUS_NAMES.get(status, "UNKNOWN")

        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return ScheduleResult(
                strategy_name=strategy_name,
                objective_mode=resolved_mode.value,
                makespan=0.0,
                total_travel_time=0.0,
                total_idle_time=0.0,
                workload_imbalance=0.0,
                scheduled_tasks=[],
                segments=[],
                solver_status=status_str,
                solve_time_seconds=solve_time,
                explanation=(
                    f"CP-SAT solver finished with status {status_str} in {solve_time:.3f}s; "
                    f"no feasible schedule found within {self.time_horizon:.1f}s."
                ),
            )

        # Reconstruct exact per-player task order and grid routes
        scheduled_tasks: list[ScheduledTask] = []
        for p_idx, player in enumerate(players):
            assigned_indices = [
                j for j in range(num_tasks) if solver.boolean_value(x_vars[p_idx][j])
            ]
            assigned_indices.sort(
                key=lambda j: (
                    solver.value(task_vars_list[j].move_start),
                    solver.value(task_vars_list[j].action_start),
                    tasks[j].id,
                )
            )
            cur_pos = player.start_position
            for j in assigned_indices:
                task = tasks[j]
                tv = task_vars_list[j]
                station = task_stations[j]
                chosen_tile: Position | None = (
                    idx_to_tile[solver.value(tile_vars[j])] if task_cand_tiles[j] else None
                )
                route, travel_time, end_pos = resolve_route_for_task(
                    kitchen_map=kitchen_map,
                    map_graph=nav_graph,
                    current_pos=cur_pos,
                    station=station,
                    player=player,
                    mechanics=mechanics,
                    target_tile=chosen_tile,
                )
                move_start_s = from_ms(solver.value(tv.move_start))
                end_s = from_ms(solver.value(tv.task_end))
                interaction_s = get_player_interaction_seconds(task, player, mechanics)
                processing_s = get_processing_seconds(task, player, mechanics)

                scheduled_tasks.append(
                    ScheduledTask(
                        task_id=task.id,
                        order_id=task.order_id,
                        operation=task.operation,
                        assigned_player=player.id,
                        assigned_station=station.id if station is not None else None,
                        travel_time=travel_time,
                        interaction_time=interaction_s,
                        processing_time=processing_s,
                        start_time=move_start_s,
                        end_time=end_s,
                        location=station.position if station is not None else task.location,
                        route=route,
                    )
                )
                cur_pos = end_pos

        scheduled_tasks.sort(key=lambda st: (st.start_time, st.end_time, st.task_id))

        segments, makespan, total_travel, total_idle, imbalance = build_segments_and_metrics(
            scheduled_tasks=scheduled_tasks,
            tasks_by_id=tasks_by_id,
            players=players,
            kitchen_map=kitchen_map,
            mechanics=mechanics,
        )

        coeff_summary = ", ".join(f"{k}={v}" for k, v in obj_coeffs.items())
        rationale = (
            f"CP-SAT solver status: {status_str} ({solve_time:.3f}s) optimizing "
            f"'{resolved_mode.value}' (integer weights: {coeff_summary}). "
            "Players were dynamically assigned via sequence-dependent routing circuits to "
            "parallelize preparation, free players during unattended oven cooking, and "
            "respect all DAG and single-capacity station constraints."
        )
        explanation = build_schedule_explanation(
            strategy_name=strategy_name,
            objective_mode=resolved_mode.value,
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
            objective_mode=resolved_mode.value,
            makespan=makespan,
            total_travel_time=total_travel,
            total_idle_time=total_idle,
            workload_imbalance=imbalance,
            scheduled_tasks=scheduled_tasks,
            segments=segments,
            solver_status=status_str,
            solve_time_seconds=solve_time,
            explanation=explanation,
        )
