# Analytics & Mathematical Metric Definitions

The analytics layer (`overcooked_optimizer.analytics`) transforms raw `SimulationRunResult` traces, `ScheduleResult` timelines, and `CriticalPathResult` DAGs into four KPI families, a 4-factor composite bottleneck ranking, critical-path delay decomposition, and operational risk profiles.

---

## 1. Production KPIs (`analytics/kpis.py` -> `ProductionKPIs`)

Let $R$ be the number of Monte Carlo replications and $H = \text{scenario.time\_horizon}$ (`120.0s`). For replication $r$:

- **Orders Completed (`orders_completed`)**: Mean across runs of `run.orders_completed` (orders with `completion_time <= H`).
- **Orders Missed (`orders_missed`)**: Mean across runs of `run.orders_missed`.
- **Average Order Completion Time (`average_order_completion_time`)**: Mean of `rec.completion_time - rec.arrival_time` pooled over all orders completed within the horizon across all runs.
- **Throughput (`throughput_per_minute` / `total_throughput`)**: Mean across runs of:

$$\text{throughput\_per\_min}_r = \frac{\text{orders\_completed}_r}{M^{\text{eff}}_r} \times 60.0, \qquad M^{\text{eff}}_r = \begin{cases} \text{makespan}_r & \text{if } \text{makespan}_r > 0 \\ H & \text{otherwise} \end{cases}$$

*(Also reports `total_throughput_orders = orders_completed` as the mean count of completed orders per run.)*

- **Production Cycle Time (`production_cycle_time`)**: Mean across runs of $M^{\text{eff}}_r / \text{orders\_completed}_r$ (or `0.0` if `orders_completed == 0`).
- **Work in Progress (`work_in_progress`)**: Mean across runs of time-weighted active orders over $[0, M^{\text{eff}}_r]$ (consistent with Little's Law):

$$\text{WIP}_r = \frac{1}{M^{\text{eff}}_r} \sum_{o \in \text{orders}} \max\Big(0,\; \min(\text{end}_o, M^{\text{eff}}_r) - \min(\max(0, \text{arrival}_o), M^{\text{eff}}_r)\Big)$$

where $\text{end}_o = \text{completion\_time}_o$ if completed, else $M^{\text{eff}}_r$.

---

## 2. Logistics KPIs (`analytics/kpis.py` -> `LogisticsKPIs`)

- **Total Player Travel Distance (`total_player_travel_distance`)**: Sum of Manhattan step counts along `st.route` multiplied by `tile_size` across all `ScheduledTask`s in the schedule (falling back to `st.travel_time * speed` or `mean_travel_time * default_speed` if no route is stored).
- **Total Travel Time (`total_travel_time`)**: Mean simulated travel time across Monte Carlo runs (`summary.mean_travel_time`).
- **Number of Collisions (`number_of_collisions`)**: Sum of stochastic movement collisions and structural schedule collisions:

$$\text{number\_of\_collisions} = \text{simulated\_collisions} + \text{structural\_collisions}$$

where `simulated_collisions` is the per-run mean count of `FailureType.MOVEMENT_COLLISION` events and `structural_collisions` is `len(check_schedule_collisions(schedule, kitchen_map))` (vertex overlaps, edge swaps, and station capacity violations).
- **Station Waiting Time (`station_waiting_time`)**: Mean total per-run queue waiting time across all stations (`summary.mean_station_wait_time`).
- **Item Transfer Count (`item_transfer_count`)**: Count of DAG dependency edges `(prereq_id, tid)` where either `assigned_station` or `assigned_player` changes between the prerequisite and dependent task.

---

## 3. Resource Utilization & Idle Separation (`ResourceUtilizationKPIs`)

### Utilization Definition

For every player $p$ and every station $s$, utilization is defined strictly over the configured horizon `available_time = scenario.time_horizon` (`120.0s`), clamped to $[0, 1]$:

$$\text{utilization}_i = \operatorname{clamp}_{[0, 1]}\left(\frac{\overline{\text{busy\_time}}_i}{\text{available\_time}}\right)$$

- For players, `player_busy_times[p]` accumulates travel time plus active station/manual work (`start_cook` interaction only for unattended tasks; full interaction + processing + recovery/rework for manual tasks).
- For stations, `station_busy_times[s]` accumulates `end_time - station_acquired_time` (so unattended cooking counts toward `oven_1` busy time, not player busy time).

### Station Wait vs. Unblocked Player Idle Separation

To avoid double-counting resource queueing as unblocked idle time, `analytics/kpis.py` defines unblocked `player_idle_time[p]` per run $r$ as:

$$\text{idle}_{p,r} = \max\Big(0.0,\; \text{makespan}_r - \text{busy}_{p,r} - \text{wait}_{p,r}\Big)$$

where $\text{wait}_{p,r} = \sum_{\text{task } t \text{ of } p} \text{station\_wait\_time}_{t,r}$. `total_idle_time` sums mean unblocked idle across all players.

*(Note: `SimulationRunResult.total_player_idle_time` reports `sum_p max(0, makespan - player_busy[p])` directly from the simulator, whereas `ResourceUtilizationKPIs.total_idle_time` subtracts `station_wait_time` so queueing and unblocked idle remain strictly separated.)*

---

## 4. Risk KPIs (`RiskKPIs`, `analytics/risk_analysis.py`)

- **Error Count (`error_count`)**: Mean total failures logged per replication (`summary.mean_errors`).
- **Recovery Time (`recovery_time`)**: Mean total error recovery delay per replication (`summary.mean_recovery_time`).
- **Rework Count & Ratio (`rework_count`, `rework_ratio`)**: Mean rework events per run, and per-run ratio $\text{rework\_count}_r / |\text{executed\_tasks}_r|$ averaged over runs.
- **Completion Probability (`completion_probability`)**: Fraction of replications where `orders_missed == 0`.
- **Target-Score Probability (`target_score_probability`)**: Fraction of replications where `score >= simulation.target_score` (`250.0`).
- **Score Tail Metrics (`StrategyRiskProfile`)**: `mean_score`, `median_score`, `std_score`, `p05_score`, `p95_score`, `min_score`, `max_score`, and `tail_spread = max(0, p95_score - p05_score)`.

---

## 5. 4-Factor Composite Bottleneck Ranking (`analytics/bottlenecks.py`)

`identify_bottlenecks` ranks all stations without relying on utilization alone, combining four normalized criteria with weights summing to `1.0`:

| Criterion | Weight | Raw Definition | Normalization |
| :--- | :---: | :--- | :--- |
| **Utilization** ($U_s$) | `0.35` | $\overline{\text{busy\_time}}_s / \text{available\_time}$ | Already in $[0, 1]$ |
| **Queue Length** ($\tilde{Q}_s$) | `0.20` | $\overline{\text{max\_queue}}_s$ | $\min\left(1.0,\; \frac{\overline{\text{max\_queue}}_s}{\max(1.0, \max_k \overline{\text{max\_queue}}_k)}\right)$ |
| **Waiting Time** ($\tilde{W}_s$) | `0.25` | $\overline{\text{wait\_time}}_s$ | $\min\left(1.0,\; \frac{\overline{\text{wait\_time}}_s}{\max(1.0,\; \max_k \overline{\text{wait\_time}}_k,\; 0.1 \cdot \overline{M})}\right)$ |
| **Makespan Impact** ($I_s$) | `0.20` | $(\overline{\text{busy\_time}}_s + \overline{\text{wait\_time}}_s) / \overline{M}$ | Clamped to $[0, 1]$ |

where $\overline{M} = \max(\text{sim\_summary.mean\_makespan}, \text{schedule.makespan})$.

$$\text{composite\_score}_s = 0.35\, U_s + 0.20\, \tilde{Q}_s + 0.25\, \tilde{W}_s + 0.20\, I_s$$

Stations are sorted descending by `(composite_score, mean_wait_time, makespan_impact, utilization)` with `station_id` tie-breaker.

---

## 6. Critical Path Delay Decomposition (`analytics/critical_path.py`)

`analyze_critical_path` decomposes total execution duration relative to the theoretical DAG critical path $T_{\text{CP}}$ (`20.00s` for `pizza`):

1. **Deterministic Expansion (`resource_and_travel_delay`)**:
   $$\Delta_{\text{det}} = \max(0.0,\; M_{\text{sched}} - T_{\text{CP}})$$
2. **Travel vs. Resource Contention Split**:
   - `_trace_scheduled_critical_chain` walks backward from the makespan-defining task along tight order, player, or station links to obtain `chain_travel`.
   - `travel_delay = min(resource_and_travel_delay, max(0.0, effective_travel))`
   - `resource_contention_delay = max(0.0, resource_and_travel_delay - travel_delay)`
3. **Stochastic Delay (`stochastic_delay`)**:
   $$\Delta_{\text{stoch}} = \overline{M}_{\text{sim}} - M_{\text{sched}}$$
4. **Total Expansion (`total_delay_vs_theoretical`)**:
   $$\Delta_{\text{total}} = \overline{M}_{\text{sim}} - T_{\text{CP}}$$

In the exported `pizza_kitchen_01` run (`optimized`): `20.00s` theoretical DAG -> `55.50s` scheduled (`+5.50s` travel + `+30.00s` resource/precedence contention) -> `61.10s` simulated mean (`+5.60s` stochastic delay).
