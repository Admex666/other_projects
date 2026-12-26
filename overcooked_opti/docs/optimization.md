# Optimization & Scheduling Engine

The scheduling and optimization layers (`overcooked_optimizer.scheduling` and `overcooked_optimizer.optimization`) assign tasks to players, route players across the grid, enforce precedence and station capacities, and compare global optimization against greedy baselines.

---

## 1. Google OR-Tools CP-SAT Formulation

Implemented in `CpSatScheduler` (`src/overcooked_optimizer/scheduling/cp_sat_scheduler.py`) with modular constraint builders in `src/overcooked_optimizer/scheduling/constraints.py`.

### Integer Millisecond Scaling

CP-SAT operates strictly on integer variables. All durations, timestamps, and pairwise travel times are scaled by `TIME_SCALE = 1000` using `to_ms(seconds)` and converted back via `from_ms(milliseconds)`:

- `horizon_ms = to_ms(time_horizon)` (`120_000` ms for `pizza_kitchen_01`).
- Shortest-path travel times between all relevant tiles (player `start_position`s and valid station interaction tiles) are precomputed per player via `shortest_path` and stored in flat lookup arrays `flat_travel_by_player`.

### Decision & Interval Variables (for each task $j$)

- **Assignment Booleans**: `x[p][j] in {0, 1}` indicating whether player $p$ performs task $j$.
- **Timing Variables**:
  - `move_start[j]` — Time player $p$ departs for task $j$'s station.
  - `travel_ms[j]` — Sequence-dependent travel time bound via `model.add_element(flat_idx, table, travel_ms[j])` from `(pred_tile[j], tile[j])`.
  - `action_start[j] = move_start[j] + travel_ms[j]` — Arrival at the chosen interaction tile.
  - `player_end[j]` — Time player $p$ is released (`action_start + inter_dur` for unattended tasks; `action_start + inter_dur + proc_dur` for manual tasks).
  - `task_end[j]` — Time task $j$'s output is ready (`action_start + inter_dur + cook_dur` for unattended tasks; `player_end[j]` for manual tasks).
- **Tile Selection**: `tile[j]` restricted to valid walkable interaction tiles adjacent to task $j$'s station (`get_interaction_positions`), and `pred_tile[j]` capturing the previous tile visited by the assigned player.
- **Optional Player Intervals**: `opt_iv[p][j]` spans `[move_start[j], player_end[j]]` with presence literal `x[p][j]`.
- **Station Intervals**: `station_iv[j]` spans `[action_start[j], task_end[j]]`. For unattended tasks (`add_unattended_cooking_split`), the model explicitly creates `start_cook_iv` (`[action_start, start_cook_end]`), `cook_iv` (`[start_cook_end, cook_end]`), and the combined `total_station_iv` (`[action_start, cook_end]`) added to the station's resource constraint.

### Core Constraints

1. **Time Horizon (`add_time_horizon_bounds`)**:
   - `move_start[j] >= to_ms(task.earliest_start)`, `action_start[j] >= move_start[j]`, `player_end[j] <= horizon_ms`, `task_end[j] <= horizon_ms`.
2. **DAG Precedence (`add_precedence_constraints`)**:
   - For every edge `(u, v)` in `dependency_graph`: `move_start[v] >= task_end[u]`.
3. **Station Capacity (`add_station_no_overlap`)**:
   - `model.add_no_overlap(station_intervals[s])` when station `capacity <= 1` (`chopping_1`, `assembly_1`, `oven_1`, `delivery_1`, `sink_1`).
   - `model.add_cumulative(intervals, [1, ...], capacity)` when `capacity > 1` (`storage_1`, `plates_1`).
4. **Player Assignment & Capacity (`add_player_no_overlap`)**:
   - `model.add_exactly_one(task_presence_vars[j])` ensures every task has exactly one player.
   - `model.add_no_overlap(player_intervals[p])` prevents overlapping manual/start-cook tasks on the same player.
5. **Sequence-Dependent Routing (`model.add_circuit`)**:
   - For each player $p$, a Hamiltonian circuit over depot node `0` and task nodes `1..N` tracks task execution order:
     - Unused task $j$ takes self-loop `(j+1, j+1, ~x[p][j])`; an idle player takes `(0, 0, p_no_tasks)`.
     - First task `(0, j+1)` binds `pred_tile[j]` to `player.start_position`.
     - Consecutive tasks `(i+1, j+1)` bind `pred_tile[j] == tile[i]` and `move_start[j] >= player_end[i]`.
     - Impossible backward arcs `(i+1, j+1)` where `j in ancestors(i)` are pruned before adding to the circuit.

---

## 2. Five Optimization Objective Modes (`optimization/objective.py`)

Selectable via `--objective` on the CLI or `objective_mode` in `optimize_schedule` / `run_pipeline`:

| Mode (`ObjectiveMode`) | Integer CP-SAT Objective (`build_cp_sat_objective`) | Primary Intent |
| :--- | :--- | :--- |
| `makespan` | `1000 * makespan_ms + 1 * total_travel_ms` | Minimize total completion time with travel tie-breaker. |
| `travel_time` | `1000 * total_travel_ms + 1 * makespan_ms` | Minimize total walking time with makespan tie-breaker. |
| `idle_time` | `1000 * total_idle_ms + 10 * total_travel_ms` | Minimize `sum_p (makespan_ms - work_ms[p])`. |
| `balanced_workload` | `1000 * workload_imbalance_ms + 10 * makespan_ms + 1 * total_travel_ms` | Minimize `max_p(busy[p]) - min_p(busy[p])`. |
| `robustness` | Normalized integer combination using `ObjectiveWeights` & `ObjectiveScales` | Jointly trade off makespan (`1.0`), travel (`0.4`), idle (`0.3`), post-cook wait + imbalance `risk_penalty_ms` (`0.5`), and optional `workload_imbalance` (`0.0`). |

For `robustness`, `CpSatScheduler` scales each weight $w_k$ relative to reference scale $S_k$ (`cp_ms` for makespan/risk/imbalance, `num_tasks * 2000` for travel, `num_players * cp_ms` for idle):

$$c_k = \max\left(1,\; \operatorname{round}\left(\frac{w_k \cdot \text{numerator\_base}}{\max(1, S_k)}\right)\right), \quad \text{numerator\_base} = \max(1{,}000{,}000,\; 100 \cdot \max_m S_m)$$

---

## 3. Three Compared Scheduling Strategies

`compare_strategies` (`optimization/strategy_comparison.py`) benchmarks three strategies on identical orders, maps, and simulation seeds:

1. **Strategy A — `naive` (`generate_naive_schedule`)**:
   - Greedy discrete-event dispatch: whenever the earliest-available player becomes free, they select the nearest ready DAG task (prioritizing tasks already unlocked by `earliest_start` and prerequisite completion, then earliest `action_start`, then lowest `travel_time`).
   - No global lookahead or cross-player coordination.
2. **Strategy B — `role_based` (`generate_role_based_schedule`)**:
   - Fixed functional specialization (`_assign_player_roles`): `player_1` (`Chef A`) is restricted to preparation (`prepare`, `chop`, `assemble`, `pickup`, `drop`), while `player_2` (`Chef B`) handles `cook`, `start_cook`, `deliver`, and `wash`.
   - Reduces travel (`9.00s` in `pizza_kitchen_01`) but creates severe workload imbalance (`40.50s`) and long makespan (`74.00s`) because `Chef B` idles while `Chef A` executes all 12 prep/assembly tasks serially.
3. **Strategy C — `optimized` (`optimize_schedule`)**:
   - Global CP-SAT optimization with dynamic player assignment, sequence-dependent routing circuits, station `NoOverlap`, and unattended oven release.
   - In `pizza_kitchen_01` (`makespan` mode, 120s horizon, seed 42), CP-SAT reaches `OPTIMAL` in `3.205s` with `55.50s` makespan (`-5.1%` vs `naive` `58.50s`, `-25.0%` vs `role_based` `74.00s`), `10.00s` travel, and `4.50s` workload imbalance.
