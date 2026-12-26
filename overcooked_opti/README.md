# Overcooked Optimizer

A Python-based spatial production and logistics optimization, discrete-event simulation, analytics, and interactive visualization engine for Overcooked-style kitchens.

`overcooked-optimizer` models a kitchen as a spatial logistics network (`NetworkX`), expands declarative recipes and orders into validated dependency DAGs, solves global player-task-routing schedules via **Google OR-Tools CP-SAT**, stress-tests competing strategies across **500 paired SimPy Monte Carlo replications** with stochastic human/equipment failures, and exports interactive Plotly figures, CSV/JSON datasets, and Markdown optimization reports.

---

## Key Capabilities

- **Data-Driven YAML Configuration & Validation**: All map layouts, stations, players, mechanics, recipes, orders, and simulation settings live in `config/*.yaml`, validated with Pydantic v2 and fingerprinted with a deterministic SHA-256 `config_hash`.
- **Spatial Map & Collision Engine**: Converts a `9x7` zero-indexed grid into a weighted NetworkX navigation graph, computes shortest paths to valid adjacent interaction tiles, and verifies vertex, edge-swap, and station-capacity collisions post-solve.
- **Production DAG & Critical Path**: Distinguishes ingredients, operations, recipes, and orders; validates acyclicity and resource existence; computes theoretical DAG critical paths (`20.00s` for `pizza`); and splits unattended oven cooking (`start_cook` + `cook`).
- **OR-Tools CP-SAT Optimization**: Integer millisecond formulation (`TIME_SCALE = 1000`) with `AddNoOverlap` / `AddCumulative`, `AddCircuit` sequence-dependent routing, 5 objective modes (`makespan`, `travel_time`, `idle_time`, `balanced_workload`, `robustness`), and benchmark comparisons against `naive` and `role_based` heuristics.
- **SimPy Monte Carlo Simulation**: Models players as processes, stations as limited-capacity `simpy.Resource`s, unattended oven cooking, all 8 operational failure modes, deterministic zero-error parity, and seeded `PCG64` reproducibility.
- **Analytics & Automated Reporting**: Computes Production, Logistics, Utilization (strictly separating station wait from unblocked player idle), Risk KPIs, 4-factor composite bottleneck rankings, critical-path delay decomposition, 11 Plotly figures, and automated exports.

---

## Repository Structure

```text
overcooked_opti/
├── config/                         # 7 editable YAML scenario files (pizza_kitchen_01)
│   ├── scenario.yaml
│   ├── map.yaml
│   ├── recipes.yaml
│   ├── players.yaml
│   ├── mechanics.yaml
│   ├── orders.yaml
│   └── simulation.yaml
├── docs/                           # Technical & mathematical documentation suite
│   ├── architecture.md
│   ├── game_model.md
│   ├── production_model.md
│   ├── optimization.md
│   ├── simulation.md
│   ├── metrics.md
│   ├── assumptions.md
│   └── diagrams.md
├── src/overcooked_optimizer/
│   ├── config/                     # YAML loader, SHA-256 config_hash, cross-file validator
│   ├── models/                     # Pydantic v2 domain models
│   ├── map_engine/                 # Grid, NetworkX graph, Dijkstra routing, collision checks
│   ├── production/                 # RecipeEngine, DAG builder, critical path
│   ├── scheduling/                 # CP-SAT scheduler, constraints, naive & role-based baselines
│   ├── optimization/               # 5 objective modes, optimize_schedule, strategy comparison
│   ├── simulation/                 # SimPy processes, 8-mode FailureModel, Monte Carlo runner
│   ├── analytics/                  # KPIs, 4-factor bottlenecks, CP breakdown, risk analysis
│   ├── visualization/              # 11 Plotly figures & CSV/JSON/Markdown exporters
│   └── pipeline.py                 # 13-step end-to-end run_pipeline() orchestrator
├── app/
│   ├── streamlit_app.py            # Main Streamlit overview & sidebar pipeline controls
│   ├── _state.py                   # Shared Streamlit caching & what-if runners
│   └── pages/                      # 5 multipage views (01_kitchen_map .. 05_analytics)
├── scripts/
│   ├── run_pipeline.py             # CLI to run optimization, simulation & exports
│   └── generate_report.py          # CLI to generate/refresh report & artifacts
├── tests/                          # Pytest unit, Streamlit UI & integration tests
├── outputs/                        # Exported CSV, JSON, and Markdown artifacts
│   ├── schedules/schedule.csv
│   ├── simulations/simulation_results.csv
│   └── reports/{metrics.json, optimized_map.json, report.md}
├── docs/                           # Architecture, model, solver, sim & Mermaid docs
├── handover.md                     # Original technical specification
└── pyproject.toml                  # Package metadata & dependencies (Python >= 3.11)
```

---

## Installation

Requires **Python 3.11+**:

```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# Linux / macOS:
# source .venv/bin/activate

pip install -e ".[dev]"
```

---

## Usage Commands

### 1. Run the Test Suite

```bash
pytest
```

Current test suite (`tests/`): **54 tests** covering YAML validation, map/pathfinding, recipe DAGs, CP-SAT constraints & unattended cooking, SimPy zero-error parity & determinism, KPI formulas, bottleneck ranking, Streamlit UI smoke tests, and end-to-end pipeline execution.

### 2. Run the End-to-End Pipeline

```bash
python scripts/run_pipeline.py
```

Supported CLI options:

```bash
python scripts/run_pipeline.py --objective makespan --replications 500 --seed 42
python scripts/run_pipeline.py --objective robustness --replications 200 --seed 42
python scripts/run_pipeline.py --disable-errors --no-export
```

### 3. Generate Reports & Export Artifacts

```bash
python scripts/generate_report.py
```

Exports:
- [outputs/schedules/schedule.csv](outputs/schedules/schedule.csv)
- [outputs/simulations/simulation_results.csv](outputs/simulations/simulation_results.csv)
- [outputs/reports/metrics.json](outputs/reports/metrics.json)
- [outputs/reports/optimized_map.json](outputs/reports/optimized_map.json)
- [outputs/reports/report.md](outputs/reports/report.md)

### 4. Interactive Dashboard (Streamlit)

Launch the 5-page interactive dashboard (`app/streamlit_app.py` + `app/pages/01..05`):

```bash
streamlit run app/streamlit_app.py
```

---

## Configuration Guide (`config/`)

| File | Purpose | Key Parameters |
| :--- | :--- | :--- |
| [scenario.yaml](config/scenario.yaml) | Global horizon & scoring | `time_horizon: 120.0`, `player_count: 2`, `base_order_reward: 100.0`, `on_time_bonus: 20.0`, `missed_order_penalty: 50.0`, `burn_penalty: 15.0` |
| [map.yaml](config/map.yaml) | Grid layout & stations | `9x7` ASCII grid, `legend`, `movement`, 7 `objects` (`storage_1`, `chopping_1`, `oven_1`, `assembly_1`, `plates_1`, `delivery_1`, `sink_1`) |
| [players.yaml](config/players.yaml) | Chef attributes | `Chef A` at `[2, 4]`, `Chef B` at `[6, 4]`, `movement_speed: 2.0`, `interaction_time: 0.5`, `skill_multiplier: 1.0` |
| [mechanics.yaml](config/mechanics.yaml) | Action timings & error rates | Action durations (`chop: 5.0s`, `assemble: 2.0s`, `cook: 12.0s` unattended, etc.), `burn_threshold: 20.0s`, `errors.*` probabilities & recovery times |
| [recipes.yaml](config/recipes.yaml) | Production DAG templates | `pizza` recipe (`dough`, `tomato`, `cheese` -> 6 operations) |
| [orders.yaml](config/orders.yaml) | Order arrivals & deadlines | `order_001` (`0s..60s`), `order_002` (`15s..85s`), `order_003` (`30s..115s`) |
| [simulation.yaml](config/simulation.yaml) | Monte Carlo settings | `replications: 500`, `seed: 42`, `target_score: 250.0`, `error_rate_multiplier: 1.0`, `enable_errors: true`, `timing_tolerance_seconds: 0.01` |

---

## Sample Observed Results (`pizza_kitchen_01`)

From [outputs/reports/report.md](outputs/reports/report.md) and [outputs/reports/metrics.json](outputs/reports/metrics.json) (`500` replications, `seed=42`, `objective=makespan`, config hash `55de1c50...`):

| Strategy | Solver Status | Scheduled Makespan | Mean Sim Makespan | Mean Score | Completion Prob | Target Score Prob (`>= 250`) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| `naive` | `FEASIBLE` | `58.50s` | `67.22s` | `347.4` | `95.6%` | `95.6%` |
| `role_based` | `FEASIBLE` | `74.00s` | `80.89s` | `347.0` | `96.0%` | `96.0%` |
| `optimized` | `OPTIMAL` | `55.50s` | `60.90s` | `352.3` | `97.6%` | `97.6%` |

- **Makespan & Balance**: `optimized` trims scheduled makespan by `5.1%` vs. `naive` (`58.50s -> 55.50s`) and cuts workload imbalance from `40.50s` (`role_based`) to `4.50s`.
- **Critical Path Breakdown (`optimized`)**: `20.00s` theoretical recipe DAG -> `55.50s` scheduled (`+4.50s` travel, `+31.00s` resource/precedence contention) -> `60.90s` simulated mean (`+5.40s` stochastic delay).
- **Primary Bottleneck**: `oven_1` (`oven`, capacity `1`) ranks #1 with composite score `0.361` (`34.8%` utilization, `1.96s` mean wait, `71.7%` makespan impact), ahead of `chopping_1` (`0.289`).
- **Top Failure Driver (`optimized`)**: `station_waiting` (`266` events across 500 runs, `27.2%` share) and `failed_interaction` (`190` events, `19.4%` share); stochastic errors average `1.06`/run (`4.01s` mean recovery time).

---

## Documentation Index

- [Architecture & Extension Points](docs/architecture.md)
- [Game Model & `pizza_kitchen_01`](docs/game_model.md)
- [Production Model & Recipe DAG](docs/production_model.md)
- [CP-SAT Optimization & Strategies](docs/optimization.md)
- [SimPy Simulation & Monte Carlo](docs/simulation.md)
- [Metrics, Bottlenecks & Critical Path](docs/metrics.md)
- [Assumptions & Limitations](docs/assumptions.md)
- [Consolidated Mermaid Diagrams](docs/diagrams.md)

---

## Roadmap (Post-MVP Extensions)

- Real Overcooked! 2 telemetry integration (C# / Unity / BepInEx state extraction & calibrated timings).
- Joint time-expanded Multi-Agent Path Finding (MAPF) inside the scheduler.
- Explicit plate-washing loop tasks, multi-recipe menus, and 4-player kitchens.
- Dynamic order generation and online adaptive replanning after stochastic failures.
