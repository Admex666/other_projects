# Discrete-Event Simulation & Monte Carlo Engine

The simulation layer (`overcooked_optimizer.simulation`) replays any `ScheduleResult` inside a SimPy discrete-event environment (`simpy.Environment`) to capture resource queueing, unattended cooking handoffs, stochastic operator errors, rework, and order scoring across Monte Carlo replications.

---

## 1. SimPy Process Architecture (`environment.py`, `processes.py`)

When `run_simulation` executes a `ScheduleResult`:

1. **Stations as Limited-Capacity Resources**: Each `MapObject` in `kitchen_map.objects` is instantiated as `simpy.Resource(env, capacity=obj.capacity)`. Queue lengths (`station_max_queue`), peak occupancy (`max_station_occupancy`), and queue wait durations (`station_wait_times`) are recorded dynamically.
2. **Order Arrivals (`order_arrival_process`)**: Emits `ORDER_ARRIVAL` events at each order's `arrival_time`.
3. **Players as Sequential Processes (`player_process`)**: Each player receives its assigned `ScheduledTask` list sorted by `(start_time, end_time, task_id)`. Any tasks without a player run via `unassigned_task_process`.
4. **Task Execution Lifecycle (`_execute_single_task`)**:
   - **Precedence sync**: Waits on `simpy.AllOf(env, prereq_events)` for all DAG prerequisites.
   - **Scheduled alignment**: If `st.start_time > env.now`, waits until `st.start_time` (`TASK_SCHEDULED_WAIT`), preserving order arrival gates and intentional staggering.
   - **Travel**: Advances `env.timeout(st.travel_time)` (`TRAVEL_START` -> `TRAVEL_END`), sampling travel failures if `travel_time > 0`.
   - **Station acquisition**: Requests `stations[st.assigned_station]` (`STATION_QUEUE_ENTER` -> `STATION_ACQUIRED`), recording `station_wait_time = station_acquired_time - queue_enter_time`.
   - **Manual vs. Unattended Branch**:
     - *Manual tasks*: Player holds the station resource through `interaction_time` and `processing_time` plus any recovery/rework, then releases the station (`STATION_RELEASED`) and triggers `task_done_events[task_id]`.
     - *Unattended tasks (`cook_pizza`)*: Player holds the station for `interaction_time` (`start_cook`, plus any interaction failures), updates `player_busy_times`, and spawns `unattended_station_process` before immediately moving to its next task. `unattended_station_process` holds the `oven_1` resource for `processing_time` (`12.0s`), checks cooking/burn failures, releases the oven, and triggers `task_done_events[task_id]`.

---

## 2. Failure & Error Model (`failures.py`)

`FailureModel` implements all **8 `FailureType` modes** defined in `simulation/failures.py`:

| `FailureType` | Trigger Point | `mechanics.yaml` Probability | Recovery Time (s) | Rework? | Ingredient Loss? | Notes |
| :--- | :--- | ---: | ---: | :---: | :---: | :--- |
| `wrong_ingredient` | Manual non-unattended `prepare`, `chop`, `assemble`, `pickup` | `0.01` | `5.0` | Yes | Yes | Triggers `rework_time = processing_time + pickup_time (0.5s)`. |
| `wrong_drop` | `drop`, `assemble`, `start_cook`, `cook`, `deliver` | `0.03` | `2.0` | No | No | Brief item retrieval delay. |
| `movement_collision` | Travel phase (`travel_time > 0`) | `0.02` | `1.0` | No | No | Navigation recovery delay. |
| `failed_interaction` | Any task with a station (`has_station=True`) | `0.02` | `1.5` | No | No | Station retry delay. |
| `overcooking` | `unattended_station_process` completion | `0.03` (or deterministic if `cook_duration + station_wait_time > burn_threshold`) | `15.0` | Yes | Yes | Incurs `burn_penalty` (`15.0`) on the order and `rework_time = cook_duration + pickup_time`. |
| `station_waiting` | Observed when `station_wait_time > 1e-6` (and errors enabled) | Structural (queueing) | Wait duration | No | No | Logged whenever a player blocks waiting for an occupied station. |
| `missed_deadline` | Order finishes after `order.deadline` or outside `time_horizon` | Structural (timing) | `0.0` | No | No | Logged if `missed or not on_time`. |
| `rework` | Emitted whenever a realized failure has `requires_rework=True` | Cascading | `processing_time + 0.5` | Yes | — | Logged as `REWORK_EXECUTED` event and counted in `rework_count`. |

### Error Scaling and Disabling

Effective probability is `min(1.0, max(0.0, base_probability * error_rate_multiplier))`. Stochastic errors are disabled whenever any of these hold:
- `mechanics.error_model.enabled == False`
- `enable_errors == False` (CLI `--disable-errors`)
- `error_rate_multiplier == 0.0`

*(Note: Even when stochastic sampling is disabled, deterministic burn threshold exceedance `cook_duration + station_wait_time > burn_threshold` in `sample_cooking_failures` would still trigger `OVERCOOKING` if a schedule violated `burn_threshold`.)*

---

## 3. Order Scoring Logic (`environment.py`)

For each order in `config.orders`:

- **Completed within horizon** (`completion_time <= time_horizon + 1e-9`):
  - `reward_earned = base_reward + (on_time_bonus if completion_time <= order.deadline + 1e-9 else 0.0)`
  - `penalty_incurred = burn_count * scoring.burn_penalty`
- **Missed** (`completion_time is None` or `completion_time > time_horizon`):
  - `reward_earned = 0.0`
  - `penalty_incurred = scoring.missed_order_penalty + burn_count * scoring.burn_penalty`
- **Total run score**: Sum of `net_score = reward_earned - penalty_incurred` across all orders. `target_score_achieved` is `True` when `total_score >= simulation.target_score` (`250.0`).

---

## 4. Reproducibility & Zero-Error Deterministic Parity

1. **Seeded PRNG**: `FailureModel` constructs an isolated `np.random.Generator(np.random.PCG64(effective_seed))` per replication. Re-running `run_simulation` or `run_monte_carlo` with the same config and seed produces byte-for-byte identical events and scores.
2. **Paired Strategy Seeds**: In `run_monte_carlo`, replication $r \in \{0, \dots, R-1\}$ uses `seed = base_seed + r` across every strategy so `naive`, `role_based`, and `optimized` face comparable RNG streams.
3. **Zero-Error Deterministic Parity**: Verified in `tests/test_simulation.py`, setting `enable_errors=False` (or `error_rate_multiplier=0.0`) yields `error_count == 0`, `rework_count == 0`, `station_wait_time == 0.0`, and matches the deterministic `ScheduleResult` (`makespan`, `total_travel_time`, `total_idle_time`, and every individual task `end_time`) within `simulation.timing_tolerance_seconds` (`0.01s`).

---

## 5. 500-Replication Monte Carlo Methodology (`monte_carlo.py`)

`run_monte_carlo` executes `replications = 500` runs per strategy (default `seed = 42` in `config/simulation.yaml`) and aggregates `StrategyMonteCarloSummary`:

- `mean_score`, `median_score`, `std_score` (population std `ddof=0`), `p05_score`, `p95_score`
- `mean_makespan`, `all_orders_completion_probability`, `target_score_probability`
- `mean_errors`, `mean_recovery_time`, `mean_idle_time`, `mean_travel_time`, `mean_station_wait_time`

`MonteCarloResult.best_strategy` selects the winning strategy by `(mean_score, all_orders_completion_probability, -mean_makespan, strategy_name)`.
