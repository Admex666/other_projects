# ADR-001: Overcooked Optimizer MVP Architecture & Modeling Choices

**Status:** Accepted  
**Date:** 2026-12-26  

## Context
We built `overcooked-optimizer` from scratch using synthetic `pizza_kitchen_01` YAML configuration (`config/`) with a strict separation of concerns across domain models, spatial graph routing, recipe DAGs, optimization, discrete-event simulation, analytics, visualization, and a Streamlit UI.

## Decisions
1. **Millisecond Integer Scaling & `AddCircuit` Routing in CP-SAT**:
   - All durations are scaled by `TIME_SCALE = 1000` (milliseconds) in `CpSatScheduler`.
   - Sequence-dependent travel times between stations are modeled inside CP-SAT using per-player `add_circuit` with optional self-loops and `add_element` interaction-tile selection, pruned via DAG ancestor reachability.
2. **Unattended Cooking Split**:
   - Oven `cook` operations are split into a short player+station `start_cook` interaction (`interaction_time`) and an unattended station-only `cook` duration (`12.0s`), while a total station-occupancy interval `[start_cook.start, cook.end]` prevents overlapping oven usage.
   - SimPy mirrors this via `unattended_station_process` releasing the player immediately after `interaction_time` while holding the `simpy.Resource` oven lock until `cook` finishes.
3. **Zero Business Logic in Streamlit**:
   - `app/streamlit_app.py` and `app/pages/01..05` delegate all computations to `overcooked_optimizer.pipeline.run_pipeline` and `overcooked_optimizer.visualization.*`, using `app/_state.py` solely for caching and what-if parameter overrides.
4. **4-Factor Composite Bottleneck Ranking**:
   - Station bottlenecks are ranked via `0.35 * utilization + 0.20 * norm_queue + 0.25 * norm_wait + 0.20 * makespan_impact` rather than utilization alone.

## Consequences
- CP-SAT finds `OPTIMAL` schedules for 3 pizza orders (18 tasks, 2 players) in under 1 second (`55.50s` makespan vs `58.50s` naive and `74.00s` role-based).
- Zero-error SimPy execution matches scheduled task start/end times and makespans within `0.01s`.
- Future Overcooked! 2 telemetry connectors can replace `config/*.yaml` loaders and `MechanicsConfig` values without rewriting `scheduling/`, `simulation/`, or `analytics/`.
