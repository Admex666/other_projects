"""SimPy simulation environment runner and order scoring logic."""

from __future__ import annotations

from collections import defaultdict

import simpy

from overcooked_optimizer.models.config import AppConfig
from overcooked_optimizer.models.task import ScheduledTask, ScheduleResult, Task
from overcooked_optimizer.production.task_generator import generate_tasks
from overcooked_optimizer.simulation.events import (
    OrderExecutionRecord,
    SimEventType,
    SimulationRunResult,
)
from overcooked_optimizer.simulation.failures import FailureModel, FailureType
from overcooked_optimizer.simulation.processes import (
    SimulationContext,
    order_arrival_process,
    player_process,
    unassigned_task_process,
)


def _resolve_tasks_lookup(
    config: AppConfig,
    tasks_by_id: dict[str, Task] | None,
) -> dict[str, Task]:
    """Build task metadata lookup from caller input or configuration."""
    if tasks_by_id is not None:
        return tasks_by_id
    if not config.orders:
        return {}
    generated = generate_tasks(
        orders=config.orders,
        recipes=config.recipes,
        kitchen_map=config.kitchen_map,
        mechanics=config.mechanics,
    )
    return {t.id: t for t in generated}


def run_simulation(
    schedule: ScheduleResult,
    config: AppConfig,
    seed: int | None = None,
    tasks_by_id: dict[str, Task] | None = None,
    error_rate_multiplier: float | None = None,
    enable_errors: bool | None = None,
) -> SimulationRunResult:
    """Execute a ScheduleResult inside a SimPy discrete-event simulation."""
    effective_seed = int(seed if seed is not None else config.simulation.seed)
    time_horizon = float(config.simulation.time_horizon)
    resolved_tasks = _resolve_tasks_lookup(config, tasks_by_id)

    env = simpy.Environment()
    stations: dict[str, simpy.Resource] = {
        obj.id: simpy.Resource(env, capacity=obj.capacity)
        for obj in config.kitchen_map.objects
    }
    station_capacities: dict[str, int] = {
        obj.id: obj.capacity for obj in config.kitchen_map.objects
    }
    task_done_events: dict[str, simpy.Event] = {
        st.task_id: env.event() for st in schedule.scheduled_tasks
    }

    failure_model = FailureModel(
        mechanics=config.mechanics,
        sim_config=config.simulation,
        seed=effective_seed,
        enable_errors=enable_errors,
        error_rate_multiplier=error_rate_multiplier,
    )

    ctx = SimulationContext(
        env=env,
        stations=stations,
        station_capacities=station_capacities,
        task_done_events=task_done_events,
        tasks_by_id=resolved_tasks,
        mechanics=config.mechanics,
        failure_model=failure_model,
        time_horizon=time_horizon,
        station_busy_times={obj.id: 0.0 for obj in config.kitchen_map.objects},
        player_busy_times={player.id: 0.0 for player in config.players},
        station_wait_times={obj.id: 0.0 for obj in config.kitchen_map.objects},
        station_max_queue={obj.id: 0 for obj in config.kitchen_map.objects},
        max_station_occupancy={obj.id: 0 for obj in config.kitchen_map.objects},
    )

    for order in config.orders:
        env.process(
            order_arrival_process(
                ctx=ctx,
                order_id=order.id,
                arrival_time=order.arrival_time,
                recipe=order.recipe,
            )
        )

    known_player_ids = {p.id for p in config.players}
    tasks_by_player: dict[str, list[ScheduledTask]] = defaultdict(list)
    unassigned_tasks: list[ScheduledTask] = []

    for st in schedule.scheduled_tasks:
        if st.assigned_station is not None and st.assigned_station not in stations:
            raise ValueError(
                f"ScheduledTask '{st.task_id}' references unknown station '{st.assigned_station}'."
            )
        if st.assigned_player is not None and st.assigned_player in known_player_ids:
            tasks_by_player[st.assigned_player].append(st)
        else:
            unassigned_tasks.append(st)

    for player in config.players:
        p_tasks = tasks_by_player.get(player.id, [])
        if p_tasks:
            env.process(player_process(ctx=ctx, player_id=player.id, assigned_tasks=p_tasks))

    for st in unassigned_tasks:
        env.process(unassigned_task_process(ctx=ctx, scheduled_task=st))

    env.run()

    makespan = max((et.actual_end_time for et in ctx.executed_tasks), default=0.0)
    total_player_idle_time = sum(
        max(0.0, makespan - busy) for busy in ctx.player_busy_times.values()
    )

    exec_by_order: dict[str, list] = defaultdict(list)
    for et in ctx.executed_tasks:
        exec_by_order[et.order_id].append(et)

    planned_by_order: dict[str, list[ScheduledTask]] = defaultdict(list)
    for st in schedule.scheduled_tasks:
        planned_by_order[st.order_id].append(st)

    scoring = config.scenario.scoring
    order_records: list[OrderExecutionRecord] = []
    accounted_burn_orders: set[str] = set()

    for order in config.orders:
        planned_tasks = planned_by_order.get(order.id, [])
        exec_tasks = exec_by_order.get(order.id, [])
        all_tasks_done = bool(planned_tasks) and len(exec_tasks) == len(planned_tasks)
        completion_time = (
            max((t.actual_end_time for t in exec_tasks), default=None) if all_tasks_done else None
        )
        completed = completion_time is not None
        completed_within_horizon = (
            completion_time is not None and completion_time <= time_horizon + 1e-9
        )
        on_time = (
            completed_within_horizon
            and completion_time is not None
            and completion_time <= order.deadline + 1e-9
        )
        missed = not completed_within_horizon

        burn_count = ctx.burns_by_order.get(order.id, 0)
        accounted_burn_orders.add(order.id)
        burn_penalty_total = burn_count * scoring.burn_penalty

        base_reward = order.reward if order.reward > 0 else scoring.base_order_reward
        if completed_within_horizon and completion_time is not None:
            reward_earned = base_reward + (scoring.on_time_bonus if on_time else 0.0)
            penalty_incurred = burn_penalty_total
            ctx.record_event(
                SimEventType.ORDER_COMPLETED,
                order_id=order.id,
                details=(
                    f"Order '{order.id}' completed at {completion_time:.2f}s "
                    f"(deadline {order.deadline:.2f}s, on_time={on_time})."
                ),
            )
            # Align synthetic completion event timestamp to actual order completion time
            ctx.events[-1].timestamp = float(completion_time)
        else:
            reward_earned = 0.0
            penalty_incurred = scoring.missed_order_penalty + burn_penalty_total
            miss_ts = (
                min(float(completion_time), time_horizon)
                if completion_time is not None
                else time_horizon
            )
            ctx.record_event(
                SimEventType.ORDER_MISSED,
                order_id=order.id,
                error_type=FailureType.MISSED_DEADLINE.value,
                details=f"Order '{order.id}' missed horizon ({time_horizon:.2f}s).",
            )
            ctx.events[-1].timestamp = miss_ts

        if missed or not on_time:
            md_key = FailureType.MISSED_DEADLINE.value
            ctx.errors_by_type[md_key] = ctx.errors_by_type.get(md_key, 0) + 1

        net_score = reward_earned - penalty_incurred
        order_records.append(
            OrderExecutionRecord(
                order_id=order.id,
                recipe=order.recipe,
                arrival_time=order.arrival_time,
                deadline=order.deadline,
                completion_time=completion_time,
                completed=completed,
                completed_within_horizon=completed_within_horizon,
                on_time=on_time,
                missed=missed,
                reward_earned=reward_earned,
                penalty_incurred=penalty_incurred,
                net_score=net_score,
                burn_count=burn_count,
            )
        )

    extra_burns = sum(
        count
        for oid, count in ctx.burns_by_order.items()
        if oid not in accounted_burn_orders
    )
    total_score = sum(r.net_score for r in order_records) - extra_burns * scoring.burn_penalty

    orders_completed = sum(1 for r in order_records if r.completed_within_horizon)
    orders_missed = sum(1 for r in order_records if r.missed)
    all_orders_completed = orders_missed == 0
    target_score_achieved = total_score >= config.simulation.target_score

    ctx.events.sort(key=lambda ev: (ev.timestamp, ev.event_type.value))
    ctx.executed_tasks.sort(key=lambda et: (et.actual_start_time, et.actual_end_time, et.task_id))

    return SimulationRunResult(
        strategy_name=schedule.strategy_name,
        seed=effective_seed,
        makespan=makespan,
        score=total_score,
        orders_completed=orders_completed,
        orders_missed=orders_missed,
        all_orders_completed=all_orders_completed,
        target_score_achieved=target_score_achieved,
        total_travel_time=ctx.total_travel_time,
        total_station_wait_time=ctx.total_station_wait_time,
        total_player_idle_time=total_player_idle_time,
        total_recovery_time=ctx.total_recovery_time,
        error_count=ctx.error_count,
        rework_count=ctx.rework_count,
        errors_by_type=dict(sorted(ctx.errors_by_type.items())),
        station_busy_times=ctx.station_busy_times,
        player_busy_times=ctx.player_busy_times,
        station_wait_times=ctx.station_wait_times,
        station_max_queue=ctx.station_max_queue,
        max_station_occupancy=ctx.max_station_occupancy,
        executed_tasks=ctx.executed_tasks,
        events=ctx.events,
        order_records=order_records,
    )
