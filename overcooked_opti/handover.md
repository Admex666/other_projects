# OVERCOOKED OPTIMIZER
## Technical Product Specification & Coding Agent Handover

**Project type:** Python-based logistics optimization, discrete-event simulation and interactive visualization  
**Version:** MVP 0.1  
**Data source:** Synthetic / dummy Overcooked! 2 game data  
**Initial scenario:** Two-player static pizza kitchen  
**Primary language:** Python 3.11+  
**Documentation:** Markdown + Mermaid  
**Configuration:** YAML  
**Interface:** Streamlit + Plotly  
**Optimization:** Google OR-Tools CP-SAT  
**Simulation:** SimPy or custom discrete-event engine  
**Status:** Build from scratch, using synthetic data

---

# 0. MISSION

Build a working Overcooked-style kitchen optimization system.

The system must model a kitchen as a spatial production and logistics network.

It must be capable of:

1. Representing a kitchen map as a grid.
2. Representing ingredients, stations, players, orders and recipes.
3. Defining production processes as dependency graphs.
4. Calculating movement paths and travel times.
5. Assigning tasks to players.
6. Scheduling tasks under resource and precedence constraints.
7. Calculating production throughput and bottlenecks.
8. Simulating execution, including random mistakes and delays.
9. Comparing different strategies.
10. Optimizing expected performance and robustness.
11. Visually presenting the kitchen, player routes, task schedules, production flows and risks.

The first version must work WITHOUT access to the actual Overcooked! 2 game.

All data must come from editable YAML files.

IMPORTANT: This is not a static dashboard or a hardcoded demonstration. Implement reusable engines that consume configuration files and produce calculated outputs.

The architecture must allow replacing synthetic data with real game telemetry in a later version without rewriting the optimization engine.

---

# 1. CORE DESIGN PRINCIPLES

## 1.1 Separation of concerns

Separate the following layers:

- Game data
- Map representation
- Production logic
- Movement logic
- Resource management
- Scheduling
- Optimization
- Simulation
- Analytics
- Visualization

Do not put business logic inside Streamlit components.

## 1.2 Data-driven architecture

All important parameters must be configurable through YAML:

- Map layout
- Object locations
- Movement speed
- Interaction times
- Recipe definitions
- Processing times
- Player count
- Station capacities
- Error probabilities
- Order generation
- Scoring rules
- Simulation parameters

Avoid hardcoding game-specific assumptions in the engine.

## 1.3 Explainability

Every optimization result must be explainable.

The application should answer:

- Why was this player assigned this task?
- Why is this order processed first?
- Which station is the bottleneck?
- What happens if a player makes a mistake?
- Why is strategy A better than strategy B?
- What is the cost of a particular movement?
- How much idle time is generated?

Use human-readable explanations, not only mathematical outputs.

## 1.4 Reproducibility

Every simulation must support a random seed.

The same configuration and seed must produce the same result.

Record the configuration hash and simulation parameters with each result.

---

# 2. PROJECT STRUCTURE

Create the following repository:

```text
overcooked-optimizer/
│
├── README.md
├── pyproject.toml
├── .gitignore
│
├── config/
│   ├── scenario.yaml
│   ├── map.yaml
│   ├── recipes.yaml
│   ├── players.yaml
│   ├── mechanics.yaml
│   ├── orders.yaml
│   └── simulation.yaml
│
├── docs/
│   ├── architecture.md
│   ├── game_model.md
│   ├── production_model.md
│   ├── optimization.md
│   ├── simulation.md
│   ├── metrics.md
│   ├── assumptions.md
│   └── diagrams.md
│
├── src/
│   └── overcooked_optimizer/
│       ├── __init__.py
│       ├── config/
│       │   ├── loader.py
│       │   └── validator.py
│       │
│       ├── models/
│       │   ├── map.py
│       │   ├── player.py
│       │   ├── ingredient.py
│       │   ├── station.py
│       │   ├── recipe.py
│       │   ├── order.py
│       │   └── task.py
│       │
│       ├── map_engine/
│       │   ├── grid.py
│       │   ├── graph.py
│       │   ├── pathfinding.py
│       │   └── collision.py
│       │
│       ├── production/
│       │   ├── recipe_engine.py
│       │   ├── dependency_graph.py
│       │   └── task_generator.py
│       │
│       ├── scheduling/
│       │   ├── cp_sat_scheduler.py
│       │   ├── constraints.py
│       │   └── baseline_scheduler.py
│       │
│       ├── optimization/
│       │   ├── objective.py
│       │   ├── optimizer.py
│       │   └── strategy_comparison.py
│       │
│       ├── simulation/
│       │   ├── environment.py
│       │   ├── processes.py
│       │   ├── events.py
│       │   ├── failures.py
│       │   └── monte_carlo.py
│       │
│       ├── analytics/
│       │   ├── kpis.py
│       │   ├── bottlenecks.py
│       │   ├── critical_path.py
│       │   └── risk_analysis.py
│       │
│       ├── visualization/
│       │   ├── kitchen_map.py
│       │   ├── gantt.py
│       │   ├── network_diagram.py
│       │   ├── charts.py
│       │   └── report.py
│       │
│       └── pipeline.py
│
├── app/
│   ├── streamlit_app.py
│   └── pages/
│       ├── 01_kitchen_map.py
│       ├── 02_production_flow.py
│       ├── 03_schedule.py
│       ├── 04_simulation.py
│       └── 05_analytics.py
│
├── tests/
│   ├── test_config.py
│   ├── test_map.py
│   ├── test_pathfinding.py
│   ├── test_production.py
│   ├── test_scheduling.py
│   ├── test_simulation.py
│   └── test_metrics.py
│
├── outputs/
│   ├── schedules/
│   ├── simulations/
│   └── reports/
│
└── scripts/
    ├── run_pipeline.py
    └── generate_report.py
```

---

# 3. SYNTHETIC SCENARIO

Create a fictitious kitchen called `pizza_kitchen_01`.

## 3.1 Scenario parameters

- Two players.
- Static rectangular kitchen.
- One oven.
- One chopping board.
- One assembly counter.
- One ingredient storage area.
- One serving window.
- Two plates.
- One sink.
- Three pizza orders.
- 120 seconds of available game time.

Use synthetic values, not purported real Overcooked! 2 measurements.

## 3.2 map.yaml

Create a 9x7 grid.

Coordinate convention:

- X increases from left to right.
- Y increases from top to bottom.
- Coordinates are zero-indexed.
- One tile represents one movement unit.

Example map:

```yaml
map:
  id: pizza_kitchen_01
  name: Synthetic Pizza Kitchen
  width: 9
  height: 7

  movement:
    speed_tiles_per_second: 2.0
    diagonal_movement: false
    allow_item_throwing: true

  tiles:
    - "#########"
    - "#S.C.O.#"
    - "#.......#"
    - "#P.A...D#"
    - "#.......#"
    - "#W.....#"
    - "#########"

  legend:
    "#": wall
    ".": floor
    "S": ingredient_storage
    "C": chopping_board
    "O": oven
    "A": assembly_counter
    "P": plate_storage
    "D": delivery
    "W": sink

  objects:
    - id: storage_1
      type: ingredient_storage
      position: [1, 1]
      capacity: 99

    - id: chopping_1
      type: chopping_board
      position: [3, 1]
      capacity: 1

    - id: oven_1
      type: oven
      position: [5, 1]
      capacity: 1

    - id: assembly_1
      type: assembly_counter
      position: [3, 3]
      capacity: 1

    - id: plates_1
      type: plate_storage
      position: [1, 3]
      initial_inventory: 2

    - id: delivery_1
      type: delivery
      position: [7, 3]
      capacity: 1

    - id: sink_1
      type: sink
      position: [1, 5]
      capacity: 1
```

NOTE: The map strings are illustrative. Ensure all coordinates correspond to the intended grid, all objects occupy valid tiles and all important stations are reachable.

Add automated map validation.

## 3.3 players.yaml

```yaml
players:
  - id: player_1
    name: Chef A
    start_position: [2, 4]
    movement_speed: 2.0
    interaction_time: 0.5
    skill_multiplier: 1.0

  - id: player_2
    name: Chef B
    start_position: [6, 4]
    movement_speed: 2.0
    interaction_time: 0.5
    skill_multiplier: 1.0
```

Skill multiplier modifies manual task duration. It does not change automatic station processing times.

## 3.4 mechanics.yaml

```yaml
mechanics:
  movement:
    base_speed: 2.0
    tile_size: 1.0
    turn_penalty: 0.0
    interaction_range: 1

  interaction:
    pickup_time: 0.5
    drop_time: 0.5
    delivery_time: 1.0

  actions:
    chop:
      duration: 5.0
      interruptible: true
      requires_player: true
      requires_station: chopping_board

    assemble:
      duration: 2.0
      interruptible: true
      requires_player: true
      requires_station: assembly_counter

    cook:
      duration: 12.0
      interruptible: false
      requires_player_to_start: true
      requires_station: oven
      unattended: true

    wash:
      duration: 6.0
      interruptible: true
      requires_player: true
      requires_station: sink

  cooking:
    burn_threshold: 20.0
    burning_duration: 5.0
    unattended_processing: true

  error_model:
    wrong_drop_probability: 0.03
    movement_collision_probability: 0.02
    wrong_ingredient_probability: 0.01
    failed_interaction_probability: 0.02
```

All error probabilities are hypothetical initial parameters.

The error model must be configurable and easy to disable.

---

# 4. RECIPE AND PRODUCTION MODEL

## 4.1 recipes.yaml

Create a basic pizza recipe.

```yaml
recipes:
  pizza:
    name: Basic Pizza
    ingredients:
      - dough
      - tomato
      - cheese

    operations:
      - id: prepare_dough
        type: prepare
        duration: 3
        requires:
          - dough

      - id: chop_tomato
        type: chop
        duration: 5
        requires:
          - tomato
        station: chopping_board

      - id: chop_cheese
        type: chop
        duration: 5
        requires:
          - cheese
        station: chopping_board

      - id: assemble_pizza
        type: assemble
        duration: 2
        requires:
          - prepare_dough
          - chop_tomato
          - chop_cheese
        station: assembly_counter

      - id: cook_pizza
        type: cook
        duration: 12
        requires:
          - assemble_pizza
        station: oven

      - id: deliver_pizza
        type: deliver
        duration: 1
        requires:
          - cook_pizza
        station: delivery
```

The engine must distinguish:

- Ingredients as inventory items.
- Processing operations as tasks.
- Recipes as directed dependency graphs.
- Finished products as deliverable outputs.

Create a generic dependency graph builder.

Example Mermaid output:

```mermaid
flowchart TD
    A[Dough] --> D[Assembly]
    B[Tomato] --> C[Chopping]
    E[Cheese] --> F[Chopping]
    C --> D
    F --> D
    D --> G[Cooking]
    G --> H[Delivery]
```

Allow parallel operations where dependencies permit them.

IMPORTANT: Two chopping operations cannot overlap if they use the same chopping board.

---

# 5. DATA MODEL

Use Pydantic models for input validation and internal data structures.

Define the following entities.

## Map

- id
- width
- height
- tiles
- objects
- movement settings

## Player

- id
- position
- movement speed
- interaction duration
- skill multiplier
- current task
- carried item

## Station

- id
- type
- position
- capacity
- processing time
- current state

## Ingredient

- id
- type
- position
- processing state
- quantity

## Recipe

- id
- required ingredients
- operations
- dependency edges

## Order

- id
- recipe
- arrival time
- deadline
- reward
- status

## Task

- id
- operation
- order_id
- prerequisites
- duration
- required_station
- required_player
- location
- earliest_start
- start_time
- end_time

Task durations should be represented in seconds internally.

---

# 6. MAP ENGINE

Implement a graph representation of the kitchen.

## 6.1 Grid to graph

- Every walkable tile becomes a graph node.
- Every horizontally or vertically adjacent walkable tile creates an edge.
- Walls cannot be traversed.
- Moving between adjacent tiles costs `tile_size / movement_speed` seconds.

Use NetworkX.

## 6.2 Pathfinding

Implement:

```python
def shortest_path(
    map_graph,
    start,
    destination,
    player=None
) -> PathResult:
    ...
```

Return:

- Path coordinates.
- Number of steps.
- Distance.
- Travel time.
- Reachability status.

Use weighted shortest path.

## 6.3 Interaction positions

Players generally interact with objects from adjacent tiles.

Generate all valid interaction positions around each station.

A task requires:

1. Reaching a valid interaction tile.
2. Performing pickup if needed.
3. Performing the station action.
4. Optionally transporting the resulting item to another location.

## 6.4 Collision model

MVP:

- Two players cannot occupy the same tile simultaneously.
- Edge swapping is forbidden.
- Station capacity cannot be exceeded.
- Two players cannot use a single-capacity station simultaneously.

Implement collision detection as a separate module.

For the initial scheduler, use a simplified travel-time approximation. Add time-expanded path planning and joint collision-free movement as a later extension.

---

# 7. PRODUCTION ENGINE

Generate task instances for each order.

Example:

```python
tasks = recipe_engine.generate_tasks(
    recipe="pizza",
    order_id="order_001"
)
```

Each task must contain:

- Task ID.
- Order ID.
- Duration.
- Dependencies.
- Required station.
- Required action.
- Input materials.
- Output materials.

Implement a Directed Acyclic Graph (DAG).

Validate:

- No cycles.
- All dependencies exist.
- All required stations exist.
- All ingredients are available.

Calculate the critical path.

The critical path is the longest duration path through the dependency graph, ignoring resource conflicts and movement.

Clearly distinguish:

- Critical path duration.
- Actual scheduled completion time.
- Total production time including transport.

---

# 8. SCHEDULING ENGINE

Use Google OR-Tools CP-SAT.

This is the core optimization engine.

Official reference:
https://developers.google.com/optimization/scheduling

## 8.1 Decision variables

For each task i:

- start[i]
- end[i]
- duration[i]
- assigned_player[i]
- assigned_station[i]

Use interval variables for scheduling.

## 8.2 Constraints

### Precedence constraints

If task B requires task A:

```python
start[B] >= end[A]
```

### Station capacity

A single-capacity station cannot process two tasks simultaneously.

Use:

```python
model.AddNoOverlap(station_intervals)
```

### Player capacity

A player cannot perform two manual tasks simultaneously.

Use NoOverlap constraints for each player's assigned intervals.

### Player assignment

A manual task must be assigned to exactly one available player.

Use optional intervals or alternative resource assignment.

### Automatic processing

Cooking can continue unattended.

A player is required to start cooking, but does not need to remain assigned for the full processing duration.

Model this as two different activities:

1. Start cooking: player activity.
2. Cooking: station activity.

This is important to avoid incorrectly occupying a player throughout automatic cooking.

### Time horizon

The schedule must fit into the available game duration.

### Transport

Include movement time between task locations.

For MVP, add movement time as a sequence-dependent transition cost or use a simplified travel-time approximation.

Do not pretend that independent pairwise movement estimates guarantee a collision-free global route.

## 8.3 Objective function

Implement several optimization modes.

MODE A: Minimum completion time.

```python
minimize(makespan)
```

MODE B: Minimum total movement.

```python
minimize(total_travel_time)
```

MODE C: Minimum idle time.

```python
minimize(total_player_idle_time)
```

MODE D: Balanced workload.

Minimize the difference between player workloads.

MODE E: Robustness-oriented.

Minimize a weighted combination:

```python
objective = (
    1.0 * makespan
    + 0.4 * total_travel_time
    + 0.3 * idle_time
    + 0.5 * risk_penalty
)
```

These coefficients are tunable demonstration values, not universal constants.

Important: CP-SAT operates with integer coefficients. Scale durations to integer milliseconds or another consistent integer time unit.

Do not combine objectives without normalizing their scales.

Allow the user to select an objective from the interface.

---

# 9. BASELINE STRATEGIES

Create at least three strategies.

## Strategy A: Naive

- Players work independently.
- No global optimization.
- Each player selects the nearest available task.
- No advanced sequencing.

## Strategy B: Role-based

- Player 1 focuses on preparation and assembly.
- Player 2 focuses on cooking, plating and delivery.
- Tasks are assigned based on fixed roles.

## Strategy C: Optimized

- Global scheduling.
- Dynamic player assignment.
- Station capacity constraints.
- Movement costs.
- Precedence constraints.
- Workload balancing.

Compare all strategies using identical orders, maps and simulation seeds.

Do not assume that the optimized strategy always wins. It must demonstrate measurable results.

---

# 10. SIMULATION ENGINE

Use SimPy for discrete-event simulation.

Official documentation:
https://simpy.readthedocs.io/en/stable/

Model:

- Players as processes.
- Stations as limited-capacity resources.
- Orders as arriving jobs.
- Processing as timed events.
- Failures as random events.
- Cooking as unattended processing.
- Delivery as a completion event.

Example pseudocode:

```python
def player_process(env, player, schedule, stations):

    for task in schedule:

        yield env.timeout(task.travel_time)

        with stations[task.station].request() as request:

            yield request

            yield env.timeout(task.interaction_time)

            if random_failure(task):
                yield env.timeout(task.recovery_time)

            yield env.timeout(task.processing_time)
```

This is conceptual pseudocode.

Implement correct resource acquisition, task interruption, automatic processing and item handover logic.

A single shared station must not be used by multiple players beyond its capacity.

## 10.1 Error types

Implement:

- Wrong ingredient selection.
- Wrong drop location.
- Movement collision.
- Failed interaction.
- Station waiting.
- Missed deadline.
- Overcooking.
- Rework.

Each error must have:

- Probability.
- Consequence.
- Recovery duration.
- Whether the task must be repeated.
- Whether an ingredient is lost.
- Whether the order is affected.

Example:

```yaml
errors:
  wrong_ingredient:
    probability: 0.01
    recovery_time: 5
    requires_rework: true
    ingredient_loss: true

  movement_collision:
    probability: 0.02
    recovery_time: 1
    requires_rework: false
    ingredient_loss: false

  overcooking:
    probability: 0.03
    recovery_time: 15
    requires_rework: true
    ingredient_loss: true
```

These are illustrative probabilities.

## 10.2 Monte Carlo

Run at least 500 simulation replications per strategy in the initial demo.

Use a configurable seed.

Produce:

- Mean score.
- Median score.
- Standard deviation.
- 5th percentile.
- 95th percentile.
- Probability of completing all orders.
- Probability of achieving the target score.
- Average errors.
- Average recovery time.
- Average idle time.

The optimizer's predicted schedule and the simulation's actual execution must be distinguishable.

---

# 11. ANALYTICS ENGINE

Implement the following KPIs.

## Production

- Orders completed.
- Orders missed.
- Average order completion time.
- Total throughput.
- Production cycle time.
- Work in progress.

## Logistics

- Total player travel distance.
- Total travel time.
- Number of collisions.
- Station waiting time.
- Item transfer count.

## Resource utilization

- Player utilization.
- Station utilization.
- Idle time.
- Bottleneck utilization.

## Risk

- Error count.
- Recovery time.
- Rework ratio.
- Completion probability.
- Target-score probability.

Define utilization:

```python
utilization = busy_time / available_time
```

Define station waiting time separately from player idle time.

## Bottleneck analysis

Rank stations based on:

- Utilization.
- Queue length.
- Waiting time.
- Impact on total makespan.

Do not identify a bottleneck based on utilization alone.

## Critical path

Display the critical production chain.

Differentiate it from resource-induced delays.

---

# 12. VISUALIZATION AND USER INTERFACE

Use Streamlit and Plotly.

The UI must be understandable by a non-technical user.

Use explanatory labels and tooltips.

## PAGE 1: Kitchen Map

Display the actual 9x7 grid.

Represent:

- Walls.
- Walkable tiles.
- Ingredients.
- Stations.
- Delivery window.
- Players.
- Player routes.
- Planned task locations.

Use distinct visual styles for the two players.

Allow toggling:

- Original map.
- Optimized routes.
- Player 1 route.
- Player 2 route.
- Bottleneck locations.
- Congestion locations.

Display a legend.

Clicking an object should show its properties.

## PAGE 2: Production Flow

Display the recipe DAG.

Use NetworkX and Plotly, or render Mermaid diagrams.

Highlight:

- Completed tasks.
- Pending tasks.
- Critical path.
- Parallel operations.
- Resource conflicts.

Include a simple explanation of the production process.

## PAGE 3: Schedule

Display a Gantt chart.

Rows:

- Player 1.
- Player 2.
- Chopping board.
- Assembly counter.
- Oven.
- Sink.

Columns:

- Start time.
- End time.

Use different visual categories for:

- Movement.
- Manual processing.
- Automatic processing.
- Waiting.
- Recovery.

Allow switching between baseline and optimized strategies.

## PAGE 4: Simulation

Provide controls for:

- Number of replications.
- Random seed.
- Error rate multiplier.
- Movement speed.
- Number of players.

Display:

- Score distribution.
- Completion rate.
- Error frequency.
- Performance comparison.

## PAGE 5: Analytics

Display:

- KPI cards.
- Bottleneck ranking.
- Critical path.
- Resource utilization chart.
- Player workload balance.
- Risk analysis.

Include plain-language explanations.

Example:

"The oven is the current bottleneck. Its utilization is 92%, while the chopping board is utilized only 48%. Assigning additional preparation work to Player 1 will not increase throughput unless oven utilization is addressed."

This is an illustrative explanation, not a predefined result.

---

# 13. REPORT GENERATION

Generate a Markdown report for each optimization run.

Example structure:

```markdown
# Kitchen Optimization Report

## Scenario
Pizza Kitchen 01
2 players
120 seconds

## Recommended strategy
Optimized

## Performance
Orders completed: ...
Expected score: ...
Completion probability: ...

## Player allocation
Player 1: ...
Player 2: ...

## Bottlenecks
1. ...
2. ...

## Risk analysis
Most common failure: ...

## Recommendations
1. ...
2. ...
3. ...
```

Also export:

- schedule.csv
- simulation_results.csv
- metrics.json
- optimized_map.json
- report.md

All generated values must come from actual calculations.

---

# 14. TESTING REQUIREMENTS

Use pytest.

At minimum:

1. YAML files load successfully.
2. Invalid map coordinates are rejected.
3. Walls are not traversable.
4. Pathfinding returns valid shortest paths.
5. Unreachable objects are identified.
6. Recipe DAG has no cycles.
7. All prerequisites are respected.
8. Station capacity is never exceeded.
9. Player capacity is never exceeded.
10. Cooking can continue without occupying a player.
11. Simulation is deterministic for the same seed.
12. Error probabilities can be set to zero.
13. Zero-error simulation matches the deterministic execution model within the defined timing tolerance.
14. All metrics are calculated correctly.
15. CSV and Markdown exports are valid.

Create synthetic unit tests with known expected outcomes.

Add at least one integration test running the complete pipeline.

---

# 15. TECHNICAL DEPENDENCIES

Use the following initial stack:

```toml
[project]
name = "overcooked-optimizer"
version = "0.1.0"
requires-python = ">=3.11"

dependencies = [
    "numpy",
    "pandas",
    "networkx",
    "pydantic",
    "pyyaml",
    "ortools",
    "simpy",
    "plotly",
    "streamlit",
    "scipy",
    "matplotlib"
]

[project.optional-dependencies]
dev = [
    "pytest",
    "pytest-cov",
    "ruff",
    "mypy"
]
```

Prefer clean, typed Python code.

Do not introduce a database for the MVP. YAML and local file outputs are sufficient.

Use a `pyproject.toml`-based installation.

---

# 16. END-TO-END PIPELINE

Implement the following:

```python
def run_pipeline(config_directory):

    # 1. Load and validate input
    config = load_configuration(config_directory)

    # 2. Build kitchen map
    kitchen = build_map(config.map)

    # 3. Generate spatial graph
    graph = build_navigation_graph(kitchen)

    # 4. Generate orders and production tasks
    orders = load_orders(config.orders)
    tasks = generate_tasks(orders, config.recipes)

    # 5. Build dependency graph
    dependencies = build_dependency_graph(tasks)

    # 6. Analyze critical path
    critical_path = calculate_critical_path(dependencies)

    # 7. Generate baseline strategies
    baselines = generate_baseline_schedules(tasks, graph)

    # 8. Run optimizer
    optimized_schedule = optimize_schedule(
        tasks=tasks,
        graph=graph,
        players=config.players,
        stations=kitchen.stations
    )

    # 9. Simulate all strategies
    simulation_results = run_monte_carlo(
        strategies=[*baselines, optimized_schedule],
        config=config.simulation
    )

    # 10. Analyze results
    metrics = calculate_kpis(simulation_results)

    # 11. Identify bottlenecks
    bottlenecks = identify_bottlenecks(metrics)

    # 12. Generate visualization
    visualizations = generate_visualizations(
        kitchen,
        optimized_schedule,
        simulation_results
    )

    # 13. Export report
    export_results(
        metrics,
        optimized_schedule,
        simulation_results
    )

    return PipelineResult(...)
```

---

# 17. EXPECTED DELIVERABLES

The Coding Agent must produce:

1. A fully functioning Python project.
2. All dummy YAML configuration files.
3. Pydantic data models.
4. Map and pathfinding engine.
5. Recipe and dependency engine.
6. CP-SAT scheduling engine.
7. Three baseline/optimization strategies.
8. Discrete-event simulation.
9. Monte Carlo simulation.
10. Analytics and bottleneck detection.
11. Interactive Streamlit dashboard.
12. Mermaid documentation.
13. Unit and integration tests.
14. Example CSV, JSON and Markdown outputs.
15. README with installation and usage instructions.

The project must be runnable locally.

Expected commands:

```bash
pip install -e ".[dev]"

pytest

python scripts/run_pipeline.py

streamlit run app/streamlit_app.py
```

---

# 18. ACCEPTANCE CRITERIA

The MVP is complete only if:

- The project runs from a clean installation.
- All configuration files load.
- The synthetic map renders correctly.
- All recipe dependencies are respected.
- At least three strategies can be compared.
- The optimized strategy is generated by an actual solver.
- The simulation executes multiple replications.
- Random failures influence the results.
- The same seed reproduces the same simulation.
- The Gantt chart reflects the actual schedule.
- Player routes are visible on the kitchen map.
- Bottlenecks are calculated from simulation data.
- The report exports automatically.
- Tests pass.

Do not fabricate results to make the optimizer appear successful.

If a constraint is not implemented, document it as a limitation.

---

# 19. IMPLEMENTATION ORDER

Implement in this order:

**Phase 1 – Foundation**
- Repository setup.
- YAML configuration.
- Pydantic models.
- Synthetic scenario.
- Map validation.

**Phase 2 – Map and Production**
- Grid graph.
- Pathfinding.
- Interaction positions.
- Recipe DAG.
- Task generation.
- Critical path.

**Phase 3 – Optimization**
- CP-SAT model.
- Player assignments.
- Station constraints.
- Baseline strategies.
- Gantt schedule.

**Phase 4 – Simulation**
- SimPy environment.
- Resource processes.
- Error injection.
- Monte Carlo.
- Reproducibility.

**Phase 5 – Analytics**
- KPIs.
- Bottlenecks.
- Workload balance.
- Risk analysis.

**Phase 6 – Visualization**
- Kitchen map.
- Player routes.
- Production network.
- Gantt chart.
- Dashboard.
- Report generation.

**Phase 7 – Validation**
- Unit tests.
- Integration tests.
- Benchmark comparisons.
- Documentation.

Do not skip directly to dashboard development.

---

# 20. FUTURE EXTENSIONS (NOT PART OF MVP)

Design the architecture so these can be added later:

- Real Overcooked! 2 game-state extraction.
- C# / Unity connector.
- BepInEx integration.
- Automated map recognition.
- Real measured interaction times.
- Dynamic and moving platforms.
- Teleports.
- Multiple kitchen layouts.
- Four-player support.
- More complex recipes.
- Dynamic order generation.
- Adaptive replanning after mistakes.
- Reinforcement learning.
- Automated gameplay execution.

The synthetic data model must remain compatible with future real game data.

---

# FINAL INSTRUCTION TO THE CODING AGENT

Build the actual working project, not just a design document.

Make reasonable implementation decisions where the specification is incomplete. Document those decisions in `docs/assumptions.md`.

Prioritize mathematical correctness, modularity, reproducibility and explainability.

Use synthetic values transparently.

The most important requirement is that the entire pipeline works end to end:

**YAML input → Kitchen model → Production DAG → Optimization → Gantt schedule → Monte Carlo simulation → Analytics → Interactive visualization → Report.**

At the end, provide:

1. A summary of implemented functionality.
2. The exact commands to run the application.
3. A list of generated output files.
4. Test results.
5. Known limitations.
6. Recommended next development steps.

Do not stop after creating the project skeleton. Implement and execute the MVP, fix errors, and verify the acceptance criteria.
