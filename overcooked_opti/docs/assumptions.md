# Modeling Assumptions, Synthetic Parameters & Known Limitations

This document transparently records every synthetic parameter choice, MVP modeling simplification, and known boundary in `overcooked-optimizer`.

---

## 1. Synthetic Scenario Parameters (Not Live Telemetry)

All numbers in `config/*.yaml` for `pizza_kitchen_01` are **synthetic MVP demonstration parameters**, not measurements extracted from Overcooked! 2:

- **Grid & Speed**: `9x7` static grid, `speed_tiles_per_second: 2.0`, `tile_size: 1.0`, `turn_penalty: 0.0`, `interaction_range: 1`.
- **Action Durations (`mechanics.yaml`)**: `prepare: 3.0s`, `chop: 5.0s`, `assemble: 2.0s`, `cook: 12.0s` (unattended), `deliver: 1.0s`, `wash: 6.0s`, `pickup_time: 0.5s`, `drop_time: 0.5s`, `burn_threshold: 20.0s`.
- **Orders & Horizon (`orders.yaml`, `scenario.yaml`)**: 3 identical `pizza` orders arriving at `0.0s`, `15.0s`, and `30.0s` with deadlines `60.0s`, `85.0s`, and `115.0s` inside a `120.0s` horizon.
- **Scoring (`scenario.yaml`)**: `base_order_reward: 100.0`, `on_time_bonus: 20.0`, `missed_order_penalty: 50.0`, `burn_penalty: 15.0`, `target_score: 250.0`.
- **Stochastic Error Probabilities (`mechanics.yaml`)**: `wrong_drop: 0.03` (`2.0s`), `movement_collision: 0.02` (`1.0s`), `wrong_ingredient: 0.01` (`5.0s` + rework + ingredient loss), `failed_interaction: 0.02` (`1.5s`), `overcooking: 0.03` (`15.0s` + rework + ingredient loss).

---

## 2. Spatial & Pathfinding Assumptions

1. **Simplified Travel Approximation in CP-SAT vs. Post-Solve Collision Checks**:
   - `CpSatScheduler` precomputes exact single-agent weighted shortest paths (`shortest_path`) between valid interaction tiles and models sequence-dependent travel via `model.add_circuit`.
   - CP-SAT does **not** enforce time-expanded Multi-Agent Path Finding (MAPF) vertex or edge-swap avoidance constraints during optimization.
   - Instead, spatial conflicts are checked post-solve by `check_schedule_collisions` (`map_engine/collision.py`), which reports `VERTEX`, `EDGE_SWAP`, and `STATION_CAPACITY` events. In `pizza_kitchen_01`, `naive` exhibits `2` structural collisions while `role_based` and `optimized` exhibit `0`.
2. **Static Rectangular Grid**:
   - Only `TileType.FLOOR` (`"."`) tiles are walkable; diagonal movement is disabled (`diagonal_movement: false`); there are no moving platforms, conveyors, or teleports.
   - `allow_item_throwing: true` is parsed in `MovementSettings` (`map.yaml`), but item-throwing trajectories across counters or corridors are not modeled in `shortest_path` or `SimPy` processes.
3. **Single-Station-Type Binding in `RecipeEngine`**:
   - `_resolve_station_binding` binds `assigned_station` directly when exactly one station of `required_station` exists on the map. If multiple stations of the same type exist, `assigned_station` remains `None` and `resolve_task_station` picks `matches[0]` unless explicitly specified.

---

## 3. Scheduling & Simulation Assumptions

1. **Fixed Horizon & Static Order List**:
   - All orders and arrival times are known upfront in `orders.yaml`. Dynamic/online order generation during execution is not part of the MVP.
   - CP-SAT requires all tasks to complete within `scenario.time_horizon` (`120.0s`).
2. **Non-Adaptive Schedule Replay in SimPy**:
   - `run_simulation` replays a fixed `ScheduleResult` (player assignments, task sequence, planned `route`, and `start_time` lower bounds) using SimPy `Resource` locks and `AllOf` precedence synchronization.
   - When an error (`wrong_ingredient`, `overcooking`, `failed_interaction`, etc.) occurs, the assigned player absorbs the recovery and rework delay on the same station rather than triggering online CP-SAT replanning or dynamic task handoff to the other player.
3. **Plate Inventory & Dishwashing Cycle (`plates_1`, `sink_1`)**:
   - `plates_1` (`plate_storage`, `initial_inventory: 2`, `capacity: 2`) and `sink_1` (`sink`, `capacity: 1`, `wash: 6.0s`) are defined in `map.yaml` and `mechanics.yaml` and validated for reachability.
   - However, the `pizza` recipe in `config/recipes.yaml` only includes `prepare_dough`, `chop_tomato`, `chop_cheese`, `assemble_pizza`, `cook_pizza`, and `deliver_pizza`. Because no explicit `plate` or `wash` operations exist in `recipes.yaml`, `plates_1` and `sink_1` record `0.0%` utilization in `pizza_kitchen_01`.
4. **Independent Rework Time Formula**:
   - When a failure has `requires_rework: true`, `FailureModel._realize_failure` sets `rework_time = rework_base_duration + (pickup_time if ingredient_loss else 0.0)`, simulating re-execution in place without adding extra walking trips back to `storage_1`.
5. **Dual Role of `station_waiting` and `missed_deadline` in Risk Counts**:
   - Stochastic errors (`failed_interaction`, `wrong_drop`, `movement_collision`, `wrong_ingredient`, `overcooking`) are counted in `SimulationRunResult.error_count`.
   - Structural events (`station_waiting`, `missed_deadline`) and cascading `rework` events are also recorded in `errors_by_type` and displayed in `RiskAnalysisReport.failure_breakdown` (`total_errors` sums all `errors_by_type` entries, while `mean_errors` reflects `SimulationRunResult.error_count`).

---

## 4. UI Layer Status

- All 11 interactive Plotly visualizations (`kitchen_map`, `production_flow`, `gantt`, `gantt_simulated`, `score_distribution`, `completion_rate`, `error_frequency`, `strategy_comparison`, `utilization`, `workload_balance`, `bottleneck_ranking`) and all 5 file exporters are fully implemented in `src/overcooked_optimizer/visualization/`.
- The Streamlit multipage front-end (`app/streamlit_app.py`, `app/_state.py`, and `app/pages/01_kitchen_map.py`..`05_analytics.py`) is mounted directly on top of `run_pipeline` and `visualization/` without embedding domain, solver, or simulation logic inside UI components.
