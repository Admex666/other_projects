# Production Model & Recipe Dependency Engine

The production layer (`overcooked_optimizer.production`) translates declarative recipes and arriving orders into validated Directed Acyclic Graphs (DAGs) of executable tasks and computes their theoretical critical path.

---

## 1. Core Concepts: Ingredients, Operations, Recipes, and Orders

The model (`models/ingredient.py`, `models/recipe.py`, `models/order.py`, `models/task.py`) distinguishes four distinct concepts:

1. **Ingredients (`IngredientItem`, `IngredientState`)**: Inventory items (`dough`, `tomato`, `cheese`) that transition through lifecycle states (`raw` -> `prepared` / `chopped` -> `assembled` -> `cooking` -> `cooked` / `burned` -> `delivered`).
2. **Operations (`OperationSpec`)**: Reusable recipe steps (`id`, `type`, `duration`, `requires`, `station`, `unattended`). An operation can depend on raw ingredients and/or upstream operations within the same recipe.
3. **Recipes (`RecipeSpec`)**: Declarative production templates mapping required `ingredients`, `operations`, and directed `dependency_edges` (`(prerequisite_op, dependent_op)`).
4. **Orders (`OrderSpec`)**: Time-bounded production demands (`id`, `recipe`, `arrival_time`, `deadline`, `reward`, `priority`, `status`). `OrderSpec._validate_timing` enforces `deadline > arrival_time`.

When `RecipeEngine.generate_tasks` (or `generate_tasks` in `production/task_generator.py`) instantiates an order, each `OperationSpec` becomes a unique `Task` with ID `"{order_id}__{op.id}"`, `earliest_start = order.arrival_time`, resolved `required_station`, `required_player`, `input_materials`, and `output_materials`.

---

## 2. `pizza` Recipe Definition (`config/recipes.yaml`)

Each pizza order expands into **6 tasks** (18 total tasks across `order_001`, `order_002`, and `order_003`):

| Operation ID | `ActionType` | Duration (s) | Prerequisites (`requires`) | Station (`TileType`) | `required_player` |
| :--- | :--- | ---: | :--- | :--- | :---: |
| `prepare_dough` | `prepare` | `3.0` | `dough` (raw ingredient) | `ingredient_storage` (`storage_1`) | `True` |
| `chop_tomato` | `chop` | `5.0` | `tomato` (raw ingredient) | `chopping_board` (`chopping_1`) | `True` |
| `chop_cheese` | `chop` | `5.0` | `cheese` (raw ingredient) | `chopping_board` (`chopping_1`) | `True` |
| `assemble_pizza` | `assemble` | `2.0` | `prepare_dough`, `chop_tomato`, `chop_cheese` | `assembly_counter` (`assembly_1`) | `True` |
| `cook_pizza` | `cook` | `12.0` | `assemble_pizza` | `oven` (`oven_1`) | `False` (`unattended: true`) |
| `deliver_pizza` | `deliver` | `1.0` | `cook_pizza` | `delivery` (`delivery_1`) | `True` |

Parallelism in the recipe DAG:
- `prepare_dough`, `chop_tomato`, and `chop_cheese` have no inter-operation dependencies and may run in parallel in the DAG.
- However, `chop_tomato` and `chop_cheese` both require `chopping_board` (`chopping_1`, capacity `1`), so resource constraints serialize them during scheduling even though they are parallel branches in the logical DAG.

---

## 3. Mermaid Recipe DAG Diagram (`pizza`)

```mermaid
flowchart TD
    ing_dough(["dough"]) --> op_prepare_dough["prepare_dough (prepare, 3s)"]
    ing_tomato(["tomato"]) --> op_chop_tomato["chop_tomato (chop, 5s)"]
    ing_cheese(["cheese"]) --> op_chop_cheese["chop_cheese (chop, 5s)"]
    op_prepare_dough --> op_assemble_pizza["assemble_pizza (assemble, 2s)"]
    op_chop_tomato --> op_assemble_pizza
    op_chop_cheese --> op_assemble_pizza
    op_assemble_pizza --> op_cook_pizza["cook_pizza (cook, 12s, unattended)"]
    op_cook_pizza --> op_deliver_pizza["deliver_pizza (deliver, 1s)"]
```

*(Programmatically generated via `RecipeEngine.to_mermaid("pizza")` or `dependency_graph_to_mermaid(graph)`.)*

---

## 4. DAG Validation Rules

Both `validate_recipes_and_orders` (`config/validator.py`) and `build_dependency_graph` (`production/dependency_graph.py`) enforce strict structural integrity:

1. **No empty definitions**: Every recipe declares at least one ingredient and at least one operation.
2. **Unique identifiers**: Operation IDs within a recipe, order IDs, and generated `Task.id` values must be unique.
3. **No self-dependencies or missing prerequisites**: A task/operation cannot require itself, and every operation prerequisite must exist in the task graph or recipe.
4. **Acyclicity (DAG check)**: `_has_cycle` (during config load) and `nx.is_directed_acyclic_graph(graph)` (during graph construction) reject any directed cycle.
5. **Station availability**: Every `required_station` type and `assigned_station` ID must exist on `KitchenMap`.
6. **Ingredient availability**: Raw inputs required by operations/tasks must be declared in `recipe.ingredients` and present in `ingredient_storage.available_ingredients` (`storage_1`).
7. **Order validity**: Every `OrderSpec.recipe` must exist in `recipes`, and `order.deadline <= scenario.time_horizon`.

---

## 5. Theoretical Critical Path (`20.0s` for `pizza`)

`calculate_critical_path(dependency_graph)` computes the longest-duration directed path through the dependency DAG using topological dynamic programming (`_longest_path_in_dag`), **explicitly ignoring player movement, arrival times, and station/player capacity contention**.

For a single `pizza` order, the parallel upstream branch durations are:
- `prepare_dough`: `3.0s`
- `chop_tomato`: `5.0s`
- `chop_cheese`: `5.0s`

Downstream serial chain:
- `assemble_pizza` (`2.0s`) + `cook_pizza` (`12.0s`) + `deliver_pizza` (`1.0s`) = `15.0s`.

Therefore, the theoretical critical path duration is:

$$\text{CP}_{\text{pizza}} = \max(3.0, 5.0, 5.0) + 2.0 + 12.0 + 1.0 = 5.0 + 15.0 = 20.0\text{ s}$$

In `pizza_kitchen_01`, the 3 orders are independent sub-DAGs in `dependency_graph`, so `calculate_critical_path` reports `20.0s` per order (`by_order`) and `20.00s` overall (`chop_tomato -> assemble_pizza -> cook_pizza -> deliver_pizza`). The `analytics.critical_path.analyze_critical_path` module then measures how much deterministic overhead (`+35.50s` under `optimized`: `5.50s` travel + `30.00s` resource/precedence contention -> `55.50s` scheduled) and stochastic delay (`+5.60s` -> `61.10s` simulated mean) expand makespan beyond this `20.00s` theoretical lower bound.

---

## 6. Unattended Cooking Split (`start_cook` + `cook`)

In `recipes.yaml` and `mechanics.yaml`, `cook_pizza` is marked `unattended: true` (`requires_player: false`, `requires_player_to_start: true`).

1. **`RecipeEngine`**: Sets `Task.required_player = False` on `cook_pizza` (`duration = 12.0s`).
2. **Schedulers (`scheduling/constraints.py`)**: `is_unattended_task` detects `cook_pizza` and splits it into two coupled intervals:
   - **`start_cook`**: Occupies **both** the assigned player and the oven station for `interaction_time` (`0.5s` from `player.interaction_time`, or `mechanics.interaction.drop_time` fallback).
   - **`cook`**: Occupies **only** the oven station (`oven_1`) for `cook_duration` (`12.0s`), freeing the player immediately after `start_cook` ends to prepare/chop/deliver other orders.
3. **Discrete-Event Simulation (`simulation/processes.py`)**: The player process holds `oven_1` during `start_cook` (`interaction_time`), spawns an asynchronous `unattended_station_process` holding the `simpy.Resource` lock for `12.0s`, and immediately returns to execute its next assigned task.
