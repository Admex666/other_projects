"""SimPy discrete-event processes for players, stations, and unattended cooking."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import simpy

from overcooked_optimizer.models.config import MechanicsConfig
from overcooked_optimizer.models.task import ActionType, ScheduledTask, Task
from overcooked_optimizer.scheduling.constraints import is_unattended_task
from overcooked_optimizer.simulation.events import ExecutedTaskRecord, SimEvent, SimEventType
from overcooked_optimizer.simulation.failures import FailureModel, FailureType, SampledFailure

if TYPE_CHECKING:
    from collections.abc import Generator


@dataclass
class SimulationContext:
    """Mutable per-run SimPy simulation state shared across player and station processes."""

    env: simpy.Environment
    stations: dict[str, simpy.Resource]
    station_capacities: dict[str, int]
    task_done_events: dict[str, simpy.Event]
    tasks_by_id: dict[str, Task]
    mechanics: MechanicsConfig
    failure_model: FailureModel
    time_horizon: float
    events: list[SimEvent] = field(default_factory=list)
    executed_tasks: list[ExecutedTaskRecord] = field(default_factory=list)
    station_busy_times: dict[str, float] = field(default_factory=dict)
    player_busy_times: dict[str, float] = field(default_factory=dict)
    station_wait_times: dict[str, float] = field(default_factory=dict)
    station_max_queue: dict[str, int] = field(default_factory=dict)
    max_station_occupancy: dict[str, int] = field(default_factory=dict)
    errors_by_type: dict[str, int] = field(default_factory=dict)
    burns_by_order: dict[str, int] = field(default_factory=dict)
    error_count: int = 0
    rework_count: int = 0
    total_travel_time: float = 0.0
    total_station_wait_time: float = 0.0
    total_recovery_time: float = 0.0

    def record_event(
        self,
        event_type: SimEventType,
        order_id: str | None = None,
        task_id: str | None = None,
        player_id: str | None = None,
        station_id: str | None = None,
        duration: float = 0.0,
        error_type: str | None = None,
        details: str = "",
    ) -> None:
        """Append a timestamped SimEvent at env.now."""
        self.events.append(
            SimEvent(
                timestamp=float(self.env.now),
                event_type=event_type,
                order_id=order_id,
                task_id=task_id,
                player_id=player_id,
                station_id=station_id,
                duration=max(0.0, float(duration)),
                error_type=error_type,
                details=details,
            )
        )

    def record_failure(
        self,
        failure: SampledFailure,
        task: ScheduledTask,
        player_id: str | None,
        station_id: str | None,
    ) -> None:
        """Update counters and emit SimEvent for a realized failure."""
        key = failure.error_type.value
        self.error_count += 1
        self.errors_by_type[key] = self.errors_by_type.get(key, 0) + 1
        self.total_recovery_time += failure.recovery_time
        if failure.error_type == FailureType.OVERCOOKING:
            self.burns_by_order[task.order_id] = self.burns_by_order.get(task.order_id, 0) + 1
        self.record_event(
            event_type=SimEventType.ERROR_OCCURRED,
            order_id=task.order_id,
            task_id=task.task_id,
            player_id=player_id,
            station_id=station_id,
            duration=failure.recovery_time,
            error_type=key,
            details=failure.consequence,
        )

    def record_rework(
        self,
        rework_time: float,
        task: ScheduledTask,
        player_id: str | None,
        station_id: str | None,
        reason: FailureType,
    ) -> None:
        """Update rework counters and emit REWORK_EXECUTED event."""
        self.rework_count += 1
        rework_key = FailureType.REWORK.value
        self.errors_by_type[rework_key] = self.errors_by_type.get(rework_key, 0) + 1
        self.record_event(
            event_type=SimEventType.REWORK_EXECUTED,
            order_id=task.order_id,
            task_id=task.task_id,
            player_id=player_id,
            station_id=station_id,
            duration=rework_time,
            error_type=rework_key,
            details=f"Rework triggered by {reason.value}.",
        )


def resolve_task_metadata(
    scheduled_task: ScheduledTask,
    ctx: SimulationContext,
) -> tuple[list[str], str, bool]:
    """Return (prerequisites, action_type, is_unattended) for a ScheduledTask."""
    raw_task = ctx.tasks_by_id.get(scheduled_task.task_id)
    if raw_task is not None:
        return (
            list(raw_task.prerequisites),
            str(raw_task.action_type),
            is_unattended_task(raw_task, ctx.mechanics),
        )

    # Fallback inference for synthetic schedules without matching Task objects
    op_lower = scheduled_task.operation.lower()
    if "cook" in op_lower and scheduled_task.interaction_time > 0.0:
        return [], ActionType.COOK.value, True
    for action in ActionType:
        if op_lower.startswith(action.value):
            return [], action.value, (action == ActionType.COOK)
    return [], ActionType.PREPARE.value, False


def _execute_failures(
    ctx: SimulationContext,
    failures: list[SampledFailure],
    task: ScheduledTask,
    player_id: str | None,
    station_id: str | None,
) -> Generator[simpy.Event, object, tuple[float, float, list[str]]]:
    """Yield recovery and rework delays for sampled failures, returning totals and labels."""
    recovery_total = 0.0
    rework_total = 0.0
    error_labels: list[str] = []

    for failure in failures:
        ctx.record_failure(failure, task=task, player_id=player_id, station_id=station_id)
        error_labels.append(failure.error_type.value)
        if failure.recovery_time > 0.0:
            recovery_total += failure.recovery_time
            yield ctx.env.timeout(failure.recovery_time)
        if failure.requires_rework:
            error_labels.append(FailureType.REWORK.value)
            ctx.record_rework(
                rework_time=failure.rework_time,
                task=task,
                player_id=player_id,
                station_id=station_id,
                reason=failure.error_type,
            )
            if failure.rework_time > 0.0:
                rework_total += failure.rework_time
                yield ctx.env.timeout(failure.rework_time)

    return recovery_total, rework_total, error_labels


def unattended_station_process(
    ctx: SimulationContext,
    scheduled_task: ScheduledTask,
    station_id: str | None,
    req: simpy.resources.resource.Request | None,
    actual_start_time: float,
    travel_start_time: float,
    queue_enter_time: float,
    station_acquired_time: float,
    station_wait_time: float,
    prior_recovery_time: float,
    prior_errors: list[str],
) -> Generator[simpy.Event, object, None]:
    """Hold station unattended during cooking, handle overcooking, and complete the task."""
    env = ctx.env
    station = ctx.stations.get(station_id) if station_id is not None else None
    cook_recovery = 0.0
    cook_rework = 0.0
    cook_errors: list[str] = []

    try:
        ctx.record_event(
            SimEventType.UNATTENDED_COOK_START,
            order_id=scheduled_task.order_id,
            task_id=scheduled_task.task_id,
            player_id=scheduled_task.assigned_player,
            station_id=station_id,
            duration=scheduled_task.processing_time,
        )
        if scheduled_task.processing_time > 0.0:
            yield env.timeout(scheduled_task.processing_time)

        cooking_failures = ctx.failure_model.sample_cooking_failures(
            cook_duration=scheduled_task.processing_time,
            station_wait_time=station_wait_time,
        )
        if cooking_failures:
            cook_recovery, cook_rework, cook_errors = yield from _execute_failures(
                ctx=ctx,
                failures=cooking_failures,
                task=scheduled_task,
                player_id=scheduled_task.assigned_player,
                station_id=station_id,
            )

        ctx.record_event(
            SimEventType.UNATTENDED_COOK_END,
            order_id=scheduled_task.order_id,
            task_id=scheduled_task.task_id,
            player_id=scheduled_task.assigned_player,
            station_id=station_id,
        )
    finally:
        if station is not None and req is not None:
            station.release(req)
            ctx.record_event(
                SimEventType.STATION_RELEASED,
                order_id=scheduled_task.order_id,
                task_id=scheduled_task.task_id,
                player_id=scheduled_task.assigned_player,
                station_id=station_id,
            )

    end_time = float(env.now)
    if station_id is not None:
        ctx.station_busy_times[station_id] = ctx.station_busy_times.get(station_id, 0.0) + (
            end_time - station_acquired_time
        )

    done_event = ctx.task_done_events[scheduled_task.task_id]
    if not done_event.triggered:
        done_event.succeed()

    ctx.executed_tasks.append(
        ExecutedTaskRecord(
            task_id=scheduled_task.task_id,
            order_id=scheduled_task.order_id,
            operation=scheduled_task.operation,
            player_id=scheduled_task.assigned_player,
            station_id=station_id,
            planned_start_time=scheduled_task.start_time,
            planned_end_time=scheduled_task.end_time,
            actual_start_time=actual_start_time,
            travel_start_time=travel_start_time,
            station_queue_enter_time=queue_enter_time,
            station_acquired_time=station_acquired_time,
            station_wait_time=station_wait_time,
            actual_end_time=end_time,
            recovery_time=prior_recovery_time + cook_recovery,
            rework_time=cook_rework,
            errors=[*prior_errors, *cook_errors],
            completed_within_horizon=(end_time <= ctx.time_horizon + 1e-9),
        )
    )
    ctx.record_event(
        SimEventType.TASK_COMPLETED,
        order_id=scheduled_task.order_id,
        task_id=scheduled_task.task_id,
        player_id=scheduled_task.assigned_player,
        station_id=station_id,
    )


def _execute_single_task(
    ctx: SimulationContext,
    st: ScheduledTask,
    player_id: str | None,
) -> Generator[simpy.Event, object, None]:
    """Execute one ScheduledTask: prerequisites, start wait, travel, station, and work."""
    env = ctx.env
    prereqs, action_type, unattended = resolve_task_metadata(st, ctx)

    # 1. Wait for all prerequisite tasks to finish
    prereq_events = [ctx.task_done_events[p] for p in prereqs if p in ctx.task_done_events]
    if prereq_events:
        yield simpy.AllOf(env, prereq_events)

    # 2. Respect planned start_time (captures arrival_time and intentional staggered starts)
    if st.start_time > env.now + 1e-12:
        wait_dur = st.start_time - env.now
        ctx.record_event(
            SimEventType.TASK_SCHEDULED_WAIT,
            order_id=st.order_id,
            task_id=st.task_id,
            player_id=player_id,
            station_id=st.assigned_station,
            duration=wait_dur,
        )
        yield env.timeout(wait_dur)

    actual_start_time = float(env.now)
    travel_start_time = actual_start_time
    task_recovery = 0.0
    task_rework = 0.0
    task_errors: list[str] = []

    # 3. Travel phase (plus movement_collision recovery if sampled)
    if st.travel_time > 0.0:
        ctx.record_event(
            SimEventType.TRAVEL_START,
            order_id=st.order_id,
            task_id=st.task_id,
            player_id=player_id,
            station_id=st.assigned_station,
            duration=st.travel_time,
        )
        yield env.timeout(st.travel_time)
        ctx.total_travel_time += st.travel_time

        travel_failures = ctx.failure_model.sample_travel_failures(st.travel_time)
        if travel_failures:
            rec, rew, errs = yield from _execute_failures(
                ctx=ctx,
                failures=travel_failures,
                task=st,
                player_id=player_id,
                station_id=st.assigned_station,
            )
            task_recovery += rec
            task_rework += rew
            task_errors.extend(errs)

        ctx.record_event(
            SimEventType.TRAVEL_END,
            order_id=st.order_id,
            task_id=st.task_id,
            player_id=player_id,
            station_id=st.assigned_station,
        )

    travel_elapsed = float(env.now) - travel_start_time

    # 4. Acquire station resource (if task requires a station)
    station_id = st.assigned_station
    station = ctx.stations.get(station_id) if station_id is not None else None
    queue_enter_time = float(env.now)
    req: simpy.resources.resource.Request | None = None

    if station is not None and station_id is not None:
        ctx.record_event(
            SimEventType.STATION_QUEUE_ENTER,
            order_id=st.order_id,
            task_id=st.task_id,
            player_id=player_id,
            station_id=station_id,
        )
        req = station.request()
        ctx.station_max_queue[station_id] = max(
            ctx.station_max_queue.get(station_id, 0),
            len(station.queue),
        )
        yield req
        station_acquired_time = float(env.now)
        ctx.max_station_occupancy[station_id] = max(
            ctx.max_station_occupancy.get(station_id, 0),
            station.count,
        )
        ctx.record_event(
            SimEventType.STATION_ACQUIRED,
            order_id=st.order_id,
            task_id=st.task_id,
            player_id=player_id,
            station_id=station_id,
        )
    else:
        station_acquired_time = queue_enter_time

    station_wait_time = max(0.0, station_acquired_time - queue_enter_time)
    if station_wait_time > 1e-9 and station_id is not None:
        ctx.station_wait_times[station_id] = (
            ctx.station_wait_times.get(station_id, 0.0) + station_wait_time
        )
        ctx.total_station_wait_time += station_wait_time
        if ctx.failure_model.enabled and station_wait_time > 1e-6:
            sw_key = FailureType.STATION_WAITING.value
            ctx.errors_by_type[sw_key] = ctx.errors_by_type.get(sw_key, 0) + 1
            task_errors.append(sw_key)

    # 5. Execute interaction and either hand off unattended cooking or finish manually
    if unattended:
        handed_off = False
        try:
            ctx.record_event(
                SimEventType.INTERACTION_START,
                order_id=st.order_id,
                task_id=st.task_id,
                player_id=player_id,
                station_id=station_id,
                duration=st.interaction_time,
            )
            if st.interaction_time > 0.0:
                yield env.timeout(st.interaction_time)

            inter_failures = ctx.failure_model.sample_interaction_failures(
                action_type=action_type,
                has_station=(station is not None),
                processing_time=st.processing_time,
                is_unattended=True,
            )
            if inter_failures:
                rec, rew, errs = yield from _execute_failures(
                    ctx=ctx,
                    failures=inter_failures,
                    task=st,
                    player_id=player_id,
                    station_id=station_id,
                )
                task_recovery += rec
                task_rework += rew
                task_errors.extend(errs)

            ctx.record_event(
                SimEventType.INTERACTION_END,
                order_id=st.order_id,
                task_id=st.task_id,
                player_id=player_id,
                station_id=station_id,
            )

            if player_id is not None:
                player_station_work = float(env.now) - station_acquired_time
                ctx.player_busy_times[player_id] = (
                    ctx.player_busy_times.get(player_id, 0.0)
                    + travel_elapsed
                    + player_station_work
                )

            env.process(
                unattended_station_process(
                    ctx=ctx,
                    scheduled_task=st,
                    station_id=station_id,
                    req=req,
                    actual_start_time=actual_start_time,
                    travel_start_time=travel_start_time,
                    queue_enter_time=queue_enter_time,
                    station_acquired_time=station_acquired_time,
                    station_wait_time=station_wait_time,
                    prior_recovery_time=task_recovery,
                    prior_errors=task_errors,
                )
            )
            handed_off = True
        finally:
            if not handed_off and station is not None and req is not None:
                station.release(req)
        return

    # Manual task: player holds station through interaction + processing + recovery/rework
    try:
        if st.interaction_time > 0.0:
            ctx.record_event(
                SimEventType.INTERACTION_START,
                order_id=st.order_id,
                task_id=st.task_id,
                player_id=player_id,
                station_id=station_id,
                duration=st.interaction_time,
            )
            yield env.timeout(st.interaction_time)
            ctx.record_event(
                SimEventType.INTERACTION_END,
                order_id=st.order_id,
                task_id=st.task_id,
                player_id=player_id,
                station_id=station_id,
            )

        ctx.record_event(
            SimEventType.PROCESSING_START,
            order_id=st.order_id,
            task_id=st.task_id,
            player_id=player_id,
            station_id=station_id,
            duration=st.processing_time,
        )
        if st.processing_time > 0.0:
            yield env.timeout(st.processing_time)

        manual_failures = ctx.failure_model.sample_interaction_failures(
            action_type=action_type,
            has_station=(station is not None),
            processing_time=st.processing_time,
            is_unattended=False,
        )
        if manual_failures:
            rec, rew, errs = yield from _execute_failures(
                ctx=ctx,
                failures=manual_failures,
                task=st,
                player_id=player_id,
                station_id=station_id,
            )
            task_recovery += rec
            task_rework += rew
            task_errors.extend(errs)

        ctx.record_event(
            SimEventType.PROCESSING_END,
            order_id=st.order_id,
            task_id=st.task_id,
            player_id=player_id,
            station_id=station_id,
        )
    finally:
        if station is not None and req is not None:
            station.release(req)
            ctx.record_event(
                SimEventType.STATION_RELEASED,
                order_id=st.order_id,
                task_id=st.task_id,
                player_id=player_id,
                station_id=station_id,
            )

    end_time = float(env.now)
    station_work = end_time - station_acquired_time
    if station_id is not None:
        ctx.station_busy_times[station_id] = (
            ctx.station_busy_times.get(station_id, 0.0) + station_work
        )
    if player_id is not None:
        ctx.player_busy_times[player_id] = (
            ctx.player_busy_times.get(player_id, 0.0) + travel_elapsed + station_work
        )

    done_event = ctx.task_done_events[st.task_id]
    if not done_event.triggered:
        done_event.succeed()

    ctx.executed_tasks.append(
        ExecutedTaskRecord(
            task_id=st.task_id,
            order_id=st.order_id,
            operation=st.operation,
            player_id=player_id,
            station_id=station_id,
            planned_start_time=st.start_time,
            planned_end_time=st.end_time,
            actual_start_time=actual_start_time,
            travel_start_time=travel_start_time,
            station_queue_enter_time=queue_enter_time,
            station_acquired_time=station_acquired_time,
            station_wait_time=station_wait_time,
            actual_end_time=end_time,
            recovery_time=task_recovery,
            rework_time=task_rework,
            errors=task_errors,
            completed_within_horizon=(end_time <= ctx.time_horizon + 1e-9),
        )
    )
    ctx.record_event(
        SimEventType.TASK_COMPLETED,
        order_id=st.order_id,
        task_id=st.task_id,
        player_id=player_id,
        station_id=station_id,
    )


def player_process(
    ctx: SimulationContext,
    player_id: str,
    assigned_tasks: list[ScheduledTask],
) -> Generator[simpy.Event, object, None]:
    """Sequentially execute all ScheduledTasks assigned to one player."""
    ordered = sorted(assigned_tasks, key=lambda st: (st.start_time, st.end_time, st.task_id))
    for st in ordered:
        yield from _execute_single_task(ctx=ctx, st=st, player_id=player_id)


def unassigned_task_process(
    ctx: SimulationContext,
    scheduled_task: ScheduledTask,
) -> Generator[simpy.Event, object, None]:
    """Fallback SimPy process for any ScheduledTask without an assigned player."""
    yield from _execute_single_task(ctx=ctx, st=scheduled_task, player_id=None)


def order_arrival_process(
    ctx: SimulationContext,
    order_id: str,
    arrival_time: float,
    recipe: str,
) -> Generator[simpy.Event, object, None]:
    """Emit ORDER_ARRIVAL event at the order's configured arrival_time."""
    if arrival_time > ctx.env.now:
        yield ctx.env.timeout(arrival_time - ctx.env.now)
    ctx.record_event(
        SimEventType.ORDER_ARRIVAL,
        order_id=order_id,
        details=f"Order '{order_id}' ({recipe}) arrived.",
    )
