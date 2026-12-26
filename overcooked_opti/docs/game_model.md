# Game Model & Synthetic Scenario (`pizza_kitchen_01`)

This document describes the spatial coordinate system, tile and station entities, player parameters, mechanics rules, and the synthetic baseline scenario `pizza_kitchen_01`.

---

## 1. Grid Coordinate Convention

Defined in `overcooked_optimizer.models.map` and validated in `overcooked_optimizer.config.validator`:

- **Dimensions**: Rectangular grid of `width` columns and `height` rows (`9x7` in `pizza_kitchen_01`).
- **Origin & Axes**:
  - Zero-indexed `(x, y)` tuples (`Position = tuple[int, int]`).
  - `x` increases **left-to-right** (`0 <= x < width`, i.e., `0..8`).
  - `y` increases **top-to-bottom** (`0 <= y < height`, i.e., `0..6`).
- **Indexing**: `KitchenMap.grid[y][x]` stores the `TileType` at `(x, y)` (`KitchenMap.tile_at(x, y)`).
- **Walkability**: Only `TileType.FLOOR` (`"."`) tiles are walkable (`KitchenMap.is_walkable(x, y)`). Walls (`"#"`) and station tiles are non-walkable obstacles; players interact with stations from orthogonally adjacent floor tiles (`interaction_range: 1`).
- **Unit Scale**: Each tile step has length `tile_size = 1.0` unit (`mechanics.movement.tile_size`).

---

## 2. `TileType` Enum and `MapObject` Model

### `TileType` (`src/overcooked_optimizer/models/map.py`)

| `TileType` Value | Symbol in `map.yaml` | Walkable | Role in Kitchen |
| :--- | :---: | :---: | :--- |
| `wall` | `#` | No | Perimeter or structural barrier |
| `floor` | `.` | Yes | Walkable navigation corridor |
| `ingredient_storage` | `S` | No | Source of raw ingredients (`available_ingredients`) |
| `chopping_board` | `C` | No | Manual chopping station |
| `oven` | `O` | No | Unattended cooking station |
| `assembly_counter` | `A` | No | Manual dish assembly counter |
| `plate_storage` | `P` | No | Clean plate inventory station |
| `delivery` | `D` | No | Serving window for finished dishes |
| `sink` | `W` | No | Dishwashing station |

### `MapObject` Schema

Each non-wall, non-floor tile on the grid must have a corresponding entry in `map.objects`:

- `id: str` — Unique station identifier (e.g., `oven_1`).
- `type: TileType` — Must match `grid[y][x]` at `position`.
- `position: tuple[int, int]` — Zero-indexed `(x, y)` coordinates within map bounds; no two objects may share a coordinate.
- `capacity: int >= 1` — Concurrent task capacity enforced in CP-SAT (`add_station_no_overlap`) and SimPy (`simpy.Resource`).
- `initial_inventory: int | None` — Optional starting item count (e.g., `2` for `plates_1`).
- `available_ingredients: list[str]` — Raw ingredients stocked at `ingredient_storage`.

---

## 3. `PlayerConfig` and `PlayerState`

Defined in `src/overcooked_optimizer/models/player.py` and configured in `config/players.yaml`:

- `id: str` — Unique player identifier (`player_1`, `player_2`).
- `name: str` — Human-readable label (`Chef A`, `Chef B`).
- `start_position: Position` — Initial walkable tile `(x, y)` (validated against bounds, walkability, and player-player overlap).
- `movement_speed: float > 0` — Tiles traversed per second (`2.0` tiles/s).
- `interaction_time: float >= 0` — Duration in seconds required to initiate an unattended task such as `cook` (`0.5` s).
- `skill_multiplier: float > 0` — Manual task speed divisor (`1.0`). As implemented in `get_processing_seconds` (`scheduling/constraints.py`), manual task duration equals `task.duration / player.skill_multiplier`, while unattended station duration (`cook`) is unaffected.

`PlayerState` extends these fields with mutable runtime tracking (`current_task`, `carried_item`, `busy_until`).

---

## 4. `MechanicsConfig`

Defined in `src/overcooked_optimizer/models/config.py` and configured in `config/mechanics.yaml`:

- **`movement` (`MovementMechanics`)**:
  - `base_speed: 2.0`, `tile_size: 1.0`, `turn_penalty: 0.0`, `interaction_range: 1`.
- **`interaction` (`InteractionMechanics`)**:
  - `pickup_time: 0.5` (added to rework duration when `ingredient_loss: true`), `drop_time: 0.5`, `delivery_time: 1.0`.
- **`actions` (`dict[str, ActionMechanic]`)**:
  - `prepare`: `duration: 3.0`, `interruptible: true`, `requires_player: true`, `requires_station: ingredient_storage`.
  - `chop`: `duration: 5.0`, `interruptible: true`, `requires_player: true`, `requires_station: chopping_board`.
  - `assemble`: `duration: 2.0`, `interruptible: true`, `requires_player: true`, `requires_station: assembly_counter`.
  - `cook`: `duration: 12.0`, `interruptible: false`, `requires_player: false`, `requires_player_to_start: true`, `requires_station: oven`, `unattended: true`.
  - `deliver`: `duration: 1.0`, `interruptible: false`, `requires_player: true`, `requires_station: delivery`.
  - `wash`: `duration: 6.0`, `interruptible: true`, `requires_player: true`, `requires_station: sink`.
- **`cooking` (`CookingMechanics`)**:
  - `burn_threshold: 20.0`, `burning_duration: 5.0`, `unattended_processing: true`.
- **`error_model` (`ErrorModelConfig`) & `errors` (`dict[str, ErrorSpec]`)**:
  - Global toggle `error_model.enabled: true` and per-failure `probability`, `recovery_time`, `requires_rework`, and `ingredient_loss` definitions for `wrong_ingredient`, `wrong_drop`, `movement_collision`, `failed_interaction`, and `overcooking`.

---

## 5. Synthetic Scenario: `pizza_kitchen_01`

`pizza_kitchen_01` is a synthetic two-player kitchen scenario (not real Overcooked! 2 telemetry) configured across `config/*.yaml`.

### Scenario & Scoring (`config/scenario.yaml`)

- **Time horizon**: `120.0` seconds.
- **Players**: `2` (`Chef A` at `(2, 4)`, `Chef B` at `(6, 4)`).
- **Plates available**: `2` (configured in `scenario.yaml` and `plates_1`).
- **Scoring**:
  - `base_order_reward`: `100.0`
  - `on_time_bonus`: `20.0` (awarded when completed at or before `order.deadline`)
  - `missed_order_penalty`: `50.0`
  - `burn_penalty`: `15.0` per overcooking event
- **Orders (`config/orders.yaml`)**:
  - `order_001`: `pizza`, `arrival_time: 0.0`, `deadline: 60.0`, `reward: 100.0`
  - `order_002`: `pizza`, `arrival_time: 15.0`, `deadline: 85.0`, `reward: 100.0`
  - `order_003`: `pizza`, `arrival_time: 30.0`, `deadline: 115.0`, `reward: 100.0`
  - Maximum zero-error score across 3 on-time orders: `3 * (100.0 + 20.0) = 360.0`.

### `9x7` Kitchen Grid Layout (`config/map.yaml`)

```text
x:   0 1 2 3 4 5 6 7 8
y=0: # # # # # # # # #
y=1: # S . C . O . . #
y=2: # . . . . . . . #
y=3: # P . A . . . D #
y=4: # . . . . . . . #
y=5: # W . . . . . . #
y=6: # # # # # # # # #
```

### Station & Player Coordinates

| Entity ID | Type | Coordinates `(x, y)` | Capacity / Notes |
| :--- | :--- | :---: | :--- |
| `storage_1` | `ingredient_storage` | `(1, 1)` | `capacity: 99`, stocks `dough`, `tomato`, `cheese` |
| `chopping_1` | `chopping_board` | `(3, 1)` | `capacity: 1` |
| `oven_1` | `oven` | `(5, 1)` | `capacity: 1` |
| `plates_1` | `plate_storage` | `(1, 3)` | `capacity: 2`, `initial_inventory: 2` |
| `assembly_1` | `assembly_counter` | `(3, 3)` | `capacity: 1` |
| `delivery_1` | `delivery` | `(7, 3)` | `capacity: 1` |
| `sink_1` | `sink` | `(1, 5)` | `capacity: 1` |
| `player_1` | `Chef A` | `(2, 4)` | `speed: 2.0`, `interaction_time: 0.5`, `skill: 1.0` |
| `player_2` | `Chef B` | `(6, 4)` | `speed: 2.0`, `interaction_time: 0.5`, `skill: 1.0` |

### Map Validation Rules (`config/validator.py`)

`build_and_validate_kitchen_map`, `validate_players`, and `validate_reachability` automatically reject:
- Row/column dimension mismatches or unknown tile legend characters.
- Out-of-bounds, overlapping, or mismatched `MapObject` entries, or station tiles missing an object definition.
- Players starting out of bounds, on non-walkable tiles, or on the same tile.
- Disconnected walkable floor components between players, or stations with zero reachable adjacent floor tiles (`BFS` over walkable tiles).
