"""NetworkX spatial navigation graph builder for kitchen grids."""

from __future__ import annotations

import math

import networkx as nx

from overcooked_optimizer.models.map import KitchenMap, Position, TileType


def build_navigation_graph(
    kitchen_map: KitchenMap,
    speed: float | None = None,
    tile_size: float = 1.0,
) -> nx.Graph:
    """Build an undirected weighted navigation graph over walkable floor tiles.

    Walkable tiles (``TileType.FLOOR``) become nodes ``(x, y)``. Adjacent walkable
    tiles are connected by edges carrying ``distance``, ``travel_time``, and ``weight``.
    Walls and station tiles are excluded and therefore not traversable.
    """
    effective_speed = kitchen_map.movement.speed_tiles_per_second if speed is None else speed
    if effective_speed <= 0:
        raise ValueError(f"Movement speed must be > 0, got {effective_speed}.")
    if tile_size <= 0:
        raise ValueError(f"tile_size must be > 0, got {tile_size}.")

    graph = nx.Graph()
    for y in range(kitchen_map.height):
        for x in range(kitchen_map.width):
            if kitchen_map.tile_at(x, y) == TileType.FLOOR:
                pos: Position = (x, y)
                graph.add_node(pos, x=x, y=y, pos=pos)

    neighbor_offsets: list[tuple[int, int, float]] = [
        (1, 0, tile_size),
        (0, 1, tile_size),
    ]
    if kitchen_map.movement.diagonal_movement:
        diag_dist = math.sqrt(2.0) * tile_size
        neighbor_offsets.extend([(1, 1, diag_dist), (-1, 1, diag_dist)])

    for x, y in list(graph.nodes):
        for dx, dy, dist in neighbor_offsets:
            nxt = (x + dx, y + dy)
            if nxt in graph:
                travel_time = dist / effective_speed
                graph.add_edge(
                    (x, y),
                    nxt,
                    distance=dist,
                    travel_time=travel_time,
                    weight=travel_time,
                )

    return graph
