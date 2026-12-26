"""Validation routines for kitchen maps, players, recipes, and orders."""

from __future__ import annotations

from collections import deque

from overcooked_optimizer.models.config import AppConfig, ScenarioConfig
from overcooked_optimizer.models.map import KitchenMap, MapConfig, MapObject, Position, TileType
from overcooked_optimizer.models.order import OrderSpec
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.recipe import RecipeSpec


class ConfigurationError(ValueError):
    """Raised when YAML configuration or map validation fails."""


def build_and_validate_kitchen_map(map_config: MapConfig) -> KitchenMap:
    """Validate MapConfig dimensions, legend, and object placement, returning a KitchenMap."""
    errors: list[str] = []

    if len(map_config.tiles) != map_config.height:
        errors.append(
            f"Map '{map_config.id}' height mismatch: expected {map_config.height} rows, "
            f"got {len(map_config.tiles)}."
        )

    grid: list[list[TileType]] = []
    for y, row in enumerate(map_config.tiles):
        if len(row) != map_config.width:
            errors.append(
                f"Map '{map_config.id}' row {y} width mismatch: expected {map_config.width}, "
                f"got {len(row)} ('{row}')."
            )
        grid_row: list[TileType] = []
        for x, ch in enumerate(row):
            if ch not in map_config.legend:
                errors.append(
                    f"Map '{map_config.id}' unknown tile symbol '{ch}' at ({x}, {y}) "
                    f"not present in legend."
                )
            else:
                grid_row.append(map_config.legend[ch])
        grid.append(grid_row)

    if errors:
        raise ConfigurationError("\n".join(errors))

    seen_ids: set[str] = set()
    seen_positions: dict[Position, str] = {}
    stations_by_id: dict[str, MapObject] = {}

    for obj in map_config.objects:
        if obj.id in seen_ids:
            errors.append(f"Duplicate map object id '{obj.id}'.")
        seen_ids.add(obj.id)

        x, y = obj.position
        if not (0 <= x < map_config.width and 0 <= y < map_config.height):
            errors.append(
                f"Object '{obj.id}' position {obj.position} is out of bounds for "
                f"{map_config.width}x{map_config.height} map."
            )
            continue

        if obj.position in seen_positions:
            other_id = seen_positions[obj.position]
            errors.append(
                f"Object '{obj.id}' at {obj.position} overlaps with '{other_id}'."
            )
        seen_positions[obj.position] = obj.id

        tile_type = grid[y][x]
        if tile_type != obj.type:
            errors.append(
                f"Object '{obj.id}' at {obj.position} has type '{obj.type.value}', "
                f"but tile symbol '{map_config.tiles[y][x]}' maps to '{tile_type.value}'."
            )

        stations_by_id[obj.id] = obj

    for y, grid_row in enumerate(grid):
        for x, tile_type in enumerate(grid_row):
            if tile_type not in (TileType.WALL, TileType.FLOOR) and (x, y) not in seen_positions:
                errors.append(
                    f"Station tile '{tile_type.value}' at ({x}, {y}) "
                    "has no matching entry in objects."
                )

    if errors:
        raise ConfigurationError("\n".join(errors))

    return KitchenMap(
        id=map_config.id,
        name=map_config.name,
        width=map_config.width,
        height=map_config.height,
        movement=map_config.movement,
        tiles=map_config.tiles,
        legend=map_config.legend,
        grid=grid,
        objects=map_config.objects,
        stations_by_id=stations_by_id,
    )


def _reachable_floor_tiles(kitchen_map: KitchenMap, start: Position) -> set[Position]:
    """Perform BFS over walkable floor tiles from a valid starting position."""
    visited: set[Position] = {start}
    queue: deque[Position] = deque([start])
    deltas = [(1, 0), (-1, 0), (0, 1), (0, -1)]
    if kitchen_map.movement.diagonal_movement:
        deltas.extend([(1, 1), (1, -1), (-1, 1), (-1, -1)])

    while queue:
        cx, cy = queue.popleft()
        for dx, dy in deltas:
            nx, ny = cx + dx, cy + dy
            nxt = (nx, ny)
            if nxt not in visited and kitchen_map.is_walkable(nx, ny):
                visited.add(nxt)
                queue.append(nxt)
    return visited


def validate_players(
    kitchen_map: KitchenMap,
    players: list[PlayerConfig],
    scenario: ScenarioConfig,
) -> None:
    """Validate player count, unique IDs, and walkable starting positions."""
    errors: list[str] = []

    if not players:
        raise ConfigurationError("At least one player must be configured.")

    if len(players) != scenario.player_count:
        errors.append(
            f"Scenario expects {scenario.player_count} players, "
            f"but players.yaml defines {len(players)}."
        )

    seen_ids: set[str] = set()
    seen_positions: dict[Position, str] = {}

    for player in players:
        if player.id in seen_ids:
            errors.append(f"Duplicate player id '{player.id}'.")
        seen_ids.add(player.id)

        px, py = player.start_position
        if not kitchen_map.in_bounds(px, py):
            errors.append(
                f"Player '{player.id}' start_position {player.start_position} is out of bounds."
            )
            continue

        if not kitchen_map.is_walkable(px, py):
            tile_type = kitchen_map.tile_at(px, py)
            errors.append(
                f"Player '{player.id}' start_position {player.start_position} is on non-walkable "
                f"tile '{tile_type.value}'."
            )

        if player.start_position in seen_positions:
            errors.append(
                f"Player '{player.id}' start_position {player.start_position} collides with "
                f"player '{seen_positions[player.start_position]}'."
            )
        seen_positions[player.start_position] = player.id

    if errors:
        raise ConfigurationError("\n".join(errors))


def validate_reachability(kitchen_map: KitchenMap, players: list[PlayerConfig]) -> None:
    """Verify all players and map stations are reachable across walkable floor tiles."""
    if not players:
        return

    reachable = _reachable_floor_tiles(kitchen_map, players[0].start_position)
    errors: list[str] = []

    for player in players[1:]:
        if player.start_position not in reachable:
            errors.append(
                f"Player '{player.id}' at {player.start_position} cannot reach "
                f"player '{players[0].id}' at {players[0].start_position}."
            )

    cardinal_deltas = [(1, 0), (-1, 0), (0, 1), (0, -1)]
    for obj in kitchen_map.objects:
        ox, oy = obj.position
        adjacent_walkable = [
            (ox + dx, oy + dy)
            for dx, dy in cardinal_deltas
            if (ox + dx, oy + dy) in reachable
        ]
        if not adjacent_walkable:
            errors.append(
                f"Station '{obj.id}' ({obj.type.value}) at {obj.position} has no reachable "
                f"adjacent floor tile."
            )

    if errors:
        raise ConfigurationError("\n".join(errors))


def _has_cycle(operations_deps: dict[str, list[str]]) -> bool:
    """Return True if the operation dependency mapping contains a directed cycle."""
    state: dict[str, int] = {}  # 0/absent=unvisited, 1=visiting, 2=visited

    def dfs(node: str) -> bool:
        node_state = state.get(node, 0)
        if node_state == 1:
            return True
        if node_state == 2:
            return False
        state[node] = 1
        for dep in operations_deps.get(node, []):
            if dfs(dep):
                return True
        state[node] = 2
        return False

    return any(dfs(op_id) for op_id in operations_deps)


def validate_recipes_and_orders(
    kitchen_map: KitchenMap,
    recipes: dict[str, RecipeSpec],
    orders: list[OrderSpec],
    scenario: ScenarioConfig,
) -> None:
    """Validate recipe operations, dependency DAGs, station existence, and orders."""
    errors: list[str] = []
    available_station_types = {obj.type for obj in kitchen_map.objects}

    for recipe_id, recipe in recipes.items():
        if not recipe.ingredients:
            errors.append(f"Recipe '{recipe_id}' must declare at least one ingredient.")
        if not recipe.operations:
            errors.append(f"Recipe '{recipe_id}' must declare at least one operation.")

        op_ids: list[str] = [op.id for op in recipe.operations]
        if len(op_ids) != len(set(op_ids)):
            errors.append(f"Recipe '{recipe_id}' contains duplicate operation IDs.")

        op_id_set = set(op_ids)
        ingredient_set = set(recipe.ingredients)
        op_deps: dict[str, list[str]] = {}

        for op in recipe.operations:
            if op.station is not None and op.station not in available_station_types:
                errors.append(
                    f"Recipe '{recipe_id}' operation '{op.id}' requires station "
                    f"'{op.station.value}', which does not exist on map '{kitchen_map.id}'."
                )

            deps_for_op: list[str] = []
            for req in op.requires:
                if req == op.id:
                    errors.append(
                        f"Recipe '{recipe_id}' operation '{op.id}' cannot require itself."
                    )
                elif req in op_id_set:
                    deps_for_op.append(req)
                elif req not in ingredient_set:
                    errors.append(
                        f"Recipe '{recipe_id}' operation '{op.id}' requires unknown "
                        f"ingredient or operation '{req}'."
                    )
            op_deps[op.id] = deps_for_op

        if _has_cycle(op_deps):
            errors.append(f"Recipe '{recipe_id}' contains a cyclic dependency between operations.")

    seen_order_ids: set[str] = set()
    for order in orders:
        if order.id in seen_order_ids:
            errors.append(f"Duplicate order id '{order.id}'.")
        seen_order_ids.add(order.id)

        if order.recipe not in recipes:
            errors.append(f"Order '{order.id}' references unknown recipe '{order.recipe}'.")

        if order.deadline > scenario.time_horizon:
            errors.append(
                f"Order '{order.id}' deadline ({order.deadline}s) exceeds scenario "
                f"time_horizon ({scenario.time_horizon}s)."
            )

    if errors:
        raise ConfigurationError("\n".join(errors))


def validate_configuration(config: AppConfig) -> None:
    """Run full cross-file validation on an assembled AppConfig bundle."""
    validate_players(config.kitchen_map, config.players, config.scenario)
    validate_reachability(config.kitchen_map, config.players)
    validate_recipes_and_orders(
        config.kitchen_map,
        config.recipes,
        config.orders,
        config.scenario,
    )
