# Consolidated System Diagrams

All architecture, pipeline, recipe DAG, and CP-SAT + SimPy execution sequence diagrams for `overcooked-optimizer`.

---

## 1. End-to-End 13-Step Pipeline Flowchart (`pipeline.py`)

```mermaid
flowchart TD
    S1["1. load_configuration: Load & validate 7 YAML files + SHA-256 config_hash"] --> S2["2. build_map: Construct 9x7 KitchenMap & station registry"]
    S2 --> S3["3. build_navigation_graph: Walkable NetworkX grid graph"]
    S3 --> S4["4. generate_tasks: Expand orders & recipes into 18 Task instances"]
    S4 --> S5["5. build_dependency_graph: Validate & build task DiGraph"]
    S5 --> S6["6. calculate_critical_path: Compute 20.00s theoretical DAG CP"]
    S6 --> S7["7. generate_baseline_schedules: Run naive & role_based heuristics"]
    S7 --> S8["8. optimize_schedule: Solve CP-SAT model & compare_strategies"]
    S8 --> S9["9. run_monte_carlo: 500 paired SimPy replications per strategy"]
    S9 --> S10["10. calculate_kpis & analyze_risks: Production, Logistics, Utilization, Risk"]
    S10 --> S11["11. identify_bottlenecks & analyze_critical_path: 4-factor ranking & delay split"]
    S11 --> S12["12. generate_visualizations: Build 11 Plotly figures"]
    S12 --> S13["13. generate_markdown_report & export_results: CSV, JSON, MD outputs"]
```

---

## 2. Pizza Recipe Dependency DAG (`recipes.yaml`)

```mermaid
flowchart TD
    ing_dough(["dough (storage_1)"]) --> op_prepare["prepare_dough (prepare, 3.0s, storage_1)"]
    ing_tomato(["tomato (storage_1)"]) --> op_chop_tom["chop_tomato (chop, 5.0s, chopping_1)"]
    ing_cheese(["cheese (storage_1)"]) --> op_chop_chs["chop_cheese (chop, 5.0s, chopping_1)"]
    op_prepare --> op_asm["assemble_pizza (assemble, 2.0s, assembly_1)"]
    op_chop_tom --> op_asm
    op_chop_chs --> op_asm
    op_asm --> op_start_cook["start_cook (player+oven, 0.5s)"]
    op_start_cook --> op_cook["cook_pizza (oven_1 unattended, 12.0s)"]
    op_cook --> op_deliv["deliver_pizza (deliver, 1.0s, delivery_1)"]
```

*Note: `chop_tomato` and `chop_cheese` are parallel in the logical DAG, but serialized by `chopping_1` (`capacity: 1`) during scheduling. Critical path is `5.0 + 2.0 + 12.0 + 1.0 = 20.0s`.*

---

## 3. CP-SAT Scheduling & SimPy Simulation Sequence

```mermaid
sequenceDiagram
    participant CLI as "CLI / pipeline.py"
    participant CFG as "config.loader"
    participant PROD as "production & map_engine"
    participant CPSAT as "CpSatScheduler (OR-Tools)"
    participant SIM as "SimPy & FailureModel"
    participant ANA as "analytics & visualization"

    CLI->>CFG: load_configuration("config")
    CFG-->>CLI: AppConfig + config_hash
    CLI->>PROD: build_navigation_graph + generate_tasks + build_dependency_graph
    PROD-->>CLI: navigation_graph, tasks, dependency_graph, critical_path (20.0s)
    CLI->>CPSAT: solve(tasks, dep_graph, players, kitchen_map, objective_mode)
    CPSAT->>CPSAT: Scale to integer ms (x1000) & precompute shortest_path matrix
    CPSAT->>CPSAT: Add precedence, NoOverlap, circuit routing & unattended cook split
    CPSAT-->>CLI: ScheduleResult (OPTIMAL, 55.50s makespan)
    loop For each strategy and replication r in 0..499 (seed = base_seed + r)
        CLI->>SIM: run_simulation(schedule, config, seed)
        SIM->>SIM: Spawn order_arrival_process & player_process generators
        SIM->>SIM: Acquire simpy.Resource stations, inject FailureModel, spawn unattended oven
        SIM-->>CLI: SimulationRunResult (makespan, score, errors, utilization)
    end
    CLI->>ANA: calculate_kpis + identify_bottlenecks + analyze_critical_path + analyze_risks
    ANA-->>CLI: AnalyticsResult, BottleneckReport, CriticalPathBreakdown, RiskAnalysisReport
    CLI->>ANA: generate_visualizations + export_results
    ANA-->>CLI: 11 Plotly Figures + CSV/JSON/Markdown files
```

---

## 4. Component Architecture Diagram

```mermaid
flowchart LR
    subgraph Input["Configuration & Schemas"]
        YAML["config/*.yaml"] --> ConfigLayer["overcooked_optimizer.config"]
        ConfigLayer --> ModelsLayer["overcooked_optimizer.models"]
    end

    subgraph Engines["Domain & Optimization Engines"]
        ModelsLayer --> MapEngine["overcooked_optimizer.map_engine"]
        ModelsLayer --> Production["overcooked_optimizer.production"]
        MapEngine --> Scheduling["overcooked_optimizer.scheduling"]
        Production --> Scheduling
        Scheduling --> Optimization["overcooked_optimizer.optimization"]
    end

    subgraph Evaluation["Simulation, Analytics & Reporting"]
        Optimization --> Simulation["overcooked_optimizer.simulation"]
        MapEngine --> Simulation
        Production --> Simulation
        Simulation --> Analytics["overcooked_optimizer.analytics"]
        Optimization --> Analytics
        MapEngine --> Analytics
        Analytics --> Visualization["overcooked_optimizer.visualization"]
        Simulation --> Visualization
        MapEngine --> Visualization
        Production --> Visualization
    end

    subgraph Delivery["Orchestration & Interfaces"]
        Visualization --> Pipeline["overcooked_optimizer.pipeline"]
        Pipeline --> Scripts["scripts/run_pipeline.py & generate_report.py"]
        Pipeline --> App["app/streamlit_app.py & app/pages/*"]
    end
```
