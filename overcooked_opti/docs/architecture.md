# System Architecture

`overcooked-optimizer` is structured as a modular, data-driven spatial production, logistics optimization, discrete-event simulation, and analytics platform. All domain parameters are loaded from YAML configuration files and validated with Pydantic v2 before flowing through pure Python computation layers.

---

## 1. Architectural Principles

1. **Strict Separation of Concerns**: Business rules, spatial routing, CP-SAT scheduling, SimPy discrete-event simulation, KPI analytics, and Plotly visualization live in isolated packages under `src/overcooked_optimizer/`. No optimization or simulation logic belongs in UI components.
2. **Data-Driven Configuration**: Map layouts, station capacities, player speeds, recipe operations, order arrivals, scoring rules, and stochastic error probabilities are externalized into `config/*.yaml`. Every run computes a deterministic SHA-256 `config_hash` (`compute_config_hash`) over the raw YAML payload.
3. **Explainability**: Every scheduler (`ScheduleResult.explanation`), critical-path solver (`CriticalPathResult.explanation`), strategy comparator (`StrategyComparisonResult.explanation`), bottleneck ranker (`BottleneckReport.explanation`), and risk analyzer (`RiskAnalysisReport.summary_explanation`) emits human-readable diagnostic narratives alongside structured numeric outputs.
4. **Reproducibility**: All SimPy replications use an explicit `np.random.Generator(np.random.PCG64(seed))` stream (`base_seed + rep_idx`) so identical configurations and seeds yield identical outcomes across strategies.

---

## 2. Layered Module Structure

| Layer | Package / Module | Core Responsibilities & Public Entry Points |
| :--- | :--- | :--- |
| **Configuration** | `overcooked_optimizer.config` | Loads the 7 required YAML files (`load_configuration`), computes `config_hash` (`compute_config_hash`), and performs cross-file validation (`validate_configuration`, `build_and_validate_kitchen_map`, `validate_players`, `validate_reachability`, `validate_recipes_and_orders`). |
| **Domain Models** | `overcooked_optimizer.models` | Typed Pydantic v2 schemas: `AppConfig`, `ScenarioConfig`, `ScoringConfig`, `MechanicsConfig`, `SimulationConfig`, `KitchenMap`, `MapObject`, `TileType`, `PlayerConfig`, `PlayerState`, `StationConfig`, `StationState`, `IngredientItem`, `RecipeSpec`, `OperationSpec`, `OrderSpec`, `Task`, `ScheduledTask`, `ScheduleSegment`, `ScheduleResult`. |
| **Map Engine** | `overcooked_optimizer.map_engine` | Converts the 2D tile grid into a walkable `KitchenMap` (`build_map`), constructs a weighted NetworkX graph (`build_navigation_graph`), computes shortest paths (`shortest_path`, `shortest_path_to_station`, `compute_pairwise_travel_times`), locates adjacent station tiles (`get_interaction_positions`, `find_nearest_interaction_position`), and runs post-solve spatial/capacity checks (`check_schedule_collisions`). |
| **Production** | `overcooked_optimizer.production` | Expands `RecipeSpec` and `OrderSpec` lists into order-scoped `Task` instances (`RecipeEngine`, `generate_tasks`, `enrich_tasks_with_map`), constructs and validates the task DAG (`build_dependency_graph`), calculates theoretical critical paths (`calculate_critical_path`), and exports Mermaid DAGs (`dependency_graph_to_mermaid`). |
| **Scheduling** | `overcooked_optimizer.scheduling` | Encodes CP-SAT integer millisecond scheduling (`CpSatScheduler`, `TIME_SCALE = 1000`, `to_ms`, `from_ms`), modular constraints (`add_time_horizon_bounds`, `add_precedence_constraints`, `add_station_no_overlap`, `add_player_no_overlap`, `add_unattended_cooking_split`), and greedy heuristic baselines (`generate_naive_schedule`, `generate_role_based_schedule`, `generate_baseline_schedules`). |
| **Optimization** | `overcooked_optimizer.optimization` | Defines the 5 normalized integer objective modes (`ObjectiveMode`, `ObjectiveWeights`, `ObjectiveScales`, `build_cp_sat_objective`), high-level solver entry point (`optimize_schedule`), and side-by-side strategy evaluator (`compare_strategies`). |
| **Simulation** | `overcooked_optimizer.simulation` | Executes `ScheduleResult` objects in SimPy (`run_simulation`, `player_process`, `order_arrival_process`, `unattended_station_process`), injects 8 failure modes (`FailureModel`, `FailureType`), logs `SimEvent` traces, and runs paired Monte Carlo replications (`run_monte_carlo`). |
| **Analytics** | `overcooked_optimizer.analytics` | Aggregates Production, Logistics, Resource Utilization, and Risk KPIs (`calculate_kpis`), computes 4-factor composite station bottleneck rankings (`identify_bottlenecks`), decomposes critical-path vs. contention/stochastic delays (`analyze_critical_path`), and quantifies tail risk (`analyze_risks`). |
| **Visualization** | `overcooked_optimizer.visualization` | Builds 11 interactive Plotly figures (`generate_visualizations`, `create_kitchen_map_figure`, `create_gantt_figure`, `create_production_flow_figure`, `charts.*`) and exports `report.md`, `schedule.csv`, `simulation_results.csv`, `metrics.json`, and `optimized_map.json` (`export_results`, `generate_markdown_report`). |
| **Orchestration** | `overcooked_optimizer.pipeline` | Executes the end-to-end 13-step pipeline (`run_pipeline`) returning a typed `PipelineResult` bundle, invoked by `scripts/run_pipeline.py` and `scripts/generate_report.py`. |
| **UI Layer** | `app/` | Thin Streamlit multipage shell (`app/streamlit_app.py`, `app/_state.py`, and `app/pages/01_kitchen_map.py` through `05_analytics.py`) consuming `run_pipeline` and `visualization` figures with zero embedded business logic. |

---

## 3. Architecture & Dependency Flow

```mermaid
flowchart TD
    YAML["config/*.yaml (7 YAML files)"] --> CFG["config (loader, validator)"]
    CFG --> MOD["models (Pydantic v2 Schemas)"]
    MOD --> MAP["map_engine (Grid, NetworkX Graph, Dijkstra, Collision)"]
    MOD --> PROD["production (RecipeEngine, DAG, Critical Path)"]
    MAP --> SCHED["scheduling (CpSatScheduler, Baselines, Constraints)"]
    PROD --> SCHED
    SCHED --> OPT["optimization (5 Objectives, StrategyComparison)"]
    OPT --> SIM["simulation (SimPy Processes, FailureModel, Monte Carlo)"]
    MAP --> SIM
    PROD --> SIM
    SIM --> ANA["analytics (KPIs, 4-Factor Bottlenecks, CP Breakdown, Risk)"]
    OPT --> ANA
    MAP --> ANA
    ANA --> VIS["visualization (11 Plotly Figures, CSV/JSON/MD Export)"]
    SIM --> VIS
    MAP --> VIS
    PROD --> VIS
    VIS --> PIPE["pipeline.py (run_pipeline -> PipelineResult)"]
    PIPE --> CLI["scripts/run_pipeline.py & scripts/generate_report.py"]
    PIPE --> APP["app/streamlit_app.py & app/pages/* (Streamlit UI)"]
```

### Dependency Discipline

- **`models` sits at the base**: All domain schemas are plain Pydantic models without dependencies on OR-Tools, SimPy, or Plotly.
- **`map_engine` and `production` are solver-agnostic**: Spatial routing (`PathResult`) and recipe DAGs (`CriticalPathResult`) can be tested and reused independently of CP-SAT or SimPy.
- **`scheduling` vs. `optimization`**: `scheduling` owns CP-SAT variable/constraint mechanics and heuristic dispatchers; `optimization` owns multi-objective normalization (`ObjectiveMode`, `ObjectiveScales`) and strategy benchmarking (`compare_strategies`).
- **`simulation` mirrors schedules without mutating them**: `run_simulation` consumes a read-only `ScheduleResult` and `AppConfig` and emits `SimulationRunResult` telemetry.

---

## 4. Future Overcooked! 2 Telemetry Connector Extension Points

The MVP operates exclusively on synthetic YAML inputs, but its interfaces are designed so live game telemetry can replace static YAML without rewriting the optimization, simulation, or analytics engines:

1. **Map & Station Extraction (`MapConfig` / `KitchenMap`)**:
   - A future C# / Unity or BepInEx mod can serialize live level grids, dynamic counters, or conveyor/teleport topologies into `MapConfig` and `MapObject` payloads, bypassing `map.yaml` while preserving `build_navigation_graph` and `shortest_path`.
2. **Real-Time Player & Interaction Telemetry (`PlayerConfig` / `MechanicsConfig`)**:
   - Measured walk speeds (`movement_speed`), pickup/drop latencies (`InteractionMechanics`), and observed action durations (`ActionMechanic`) map directly into `PlayerConfig` and `MechanicsConfig`.
   - Observed mistake frequencies from replay logs can populate `MechanicsConfig.errors` (`ErrorSpec`) directly to calibrate `FailureModel` probabilities.
3. **Dynamic Order & State Streams (`OrderSpec` / `PlayerState` / `StationState`)**:
   - `OrderSpec` (`arrival_time`, `deadline`, `reward`, `priority`) and runtime `PlayerState` / `StationState` models provide the state snapshot structure needed for rolling-horizon replanning after in-game errors or dynamic order arrivals.
4. **Telemetry Adapter Boundary**:
   - Adding a telemetry adapter module (e.g., `overcooked_optimizer.telemetry`) only requires producing a validated `AppConfig` (or updated `Task` / `OrderSpec` list with `earliest_start` offsets) and invoking `optimize_schedule` or `run_pipeline`.
