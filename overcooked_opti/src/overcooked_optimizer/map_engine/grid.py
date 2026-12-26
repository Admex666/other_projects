"""Grid construction and station interaction position helpers."""

from __future__ import annotations

from collections import deque

import networkx as nx

from overcooked_optimizer.config.validator import build_and_validate_kitchen_map
from overcooked_optimizer.models.map import KitchenMap, MapConfig, MapObject, Position


def build_map(map_config: MapConfig) -> KitchenMap:
    """Build and validate a KitchenMap from a MapConfig specification."""
    return build_and_validate_kitchen_map(map_config)


def _extract_position(station_or_pos: MapObject | Position) -> Position:
    """Return the (x, y) coordinates from either a MapObject or raw Position."""
    if isinstance(station_or_pos, MapObject):
        return station_or_pos.position
    return station_or_pos


def get_interaction_positions(
    kitchen_map: KitchenMap,
    station_or_pos: MapObject | Position,
    interaction_range: int = 1,
) -> list[Position]:
    """Return all walkable floor tiles within Manhattan interaction_range of a station."""
    if interaction_range < 1:
        raise ValueError(f"interaction_range must be >= 1, got {interaction_range}.")

    ox, oy = _extract_position(station_or_pos)
    candidates: list[Position] = []
    for dy in range(-interaction_range, interaction_range + 1):
        for dx in range(-interaction_range, interaction_range + 1):
            dist = abs(dx) + abs(dy)
            if dist == 0 or dist > interaction_range:
                continue
            nx_pos, ny_pos = ox + dx, oy + dy
            if kitchen_map.is_walkable(nx_pos, ny_pos):
                candidates.append((nx_pos, ny_pos))

    candidates.sort(key=lambda pos: (abs(pos[0] - ox) + abs(pos[1] - oy), pos[1], pos[0]))
    return candidates


def _bfs_distances(kitchen_map: KitchenMap, start: Position) -> dict[Position, int]:
    """Compute unweighted shortest step counts from start across walkable tiles."""
    if not kitchen_map.is_walkable(*start):
        return {}

    deltas = [(1, 0), (-1, 0), (0, 1), (0, -1)]
    if kitchen_map.movement.diagonal_movement:
        deltas.extend([(1, 1), (1, -1), (-1, 1), (-1, -1)])

    distances: dict[Position, int] = {start: 0}
    queue: deque[Position] = deque([start])
    while queue:
        cx, cy = queue.popleft()
        next_dist = distances[(cx, cy)] + 1
        for dx, dy in deltas:
            nxt = (cx + dx, cy + dy)
            if nxt not in distances and kitchen_map.is_walkable(*nxt):
                distances[nxt] = next_dist
                queue.append(nxt)
    return distances


def find_nearest_interaction_position(
    kitchen_map: KitchenMap,
    start: Position,
    station_or_pos: MapObject | Position,
    map_graph: nx.Graph | None = None,
    interaction_range: int = 1,
) -> Position | None:
    """Return the nearest reachable interaction tile around a station from start, or None."""
    candidates = get_interaction_positions(
        kitchen_map,
        station_or_pos,
        interaction_range=interaction_range,
    )
    if not candidates:
        return None

    if map_graph is not None:
        if start not in map_graph:
            return None
        lengths = nx.single_source_dijkstra_path_length(map_graph, start, weight="weight")
        reachable = [(lengths[pos], pos[1], pos[0], pos) for pos in candidates if pos in lengths]
        if not reachable:
            return None
        reachable.sort()
        return reachable[0][3]

    distances = _bfs_distances(kitchen_map, start)
    reachable_bfs = [
        (distances[pos], pos[1], pos[0], pos) for pos in candidates if pos in distances
    ]
    if not reachable_bfs:
        return None
    reachable_bfs.sort()
    return reachable_bfs[0][3]
