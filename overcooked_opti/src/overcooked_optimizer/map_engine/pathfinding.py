"""Weighted shortest-path routing and pairwise travel-time calculation."""

from __future__ import annotations

import math

import networkx as nx
from pydantic import BaseModel, Field

from overcooked_optimizer.map_engine.grid import get_interaction_positions
from overcooked_optimizer.models.map import KitchenMap, MapObject, Position
from overcooked_optimizer.models.player import PlayerConfig


class PathResult(BaseModel):
    """Result of a spatial shortest-path query."""

    path: list[Position] = Field(default_factory=list)
    steps: int = Field(default=0, ge=0)
    distance: float = Field(default=0.0, ge=0)
    travel_time: float = Field(default=0.0, ge=0)
    reachable: bool = False
    target_interaction_tile: Position | None = None


def _unreachable_result() -> PathResult:
    """Return a canonical unreachable PathResult."""
    return PathResult(
        path=[],
        steps=0,
        distance=0.0,
        travel_time=0.0,
        reachable=False,
        target_interaction_tile=None,
    )


def shortest_path(
    map_graph: nx.Graph,
    start: Position,
    destination: Position,
    player: PlayerConfig | None = None,
    tile_size: float = 1.0,
) -> PathResult:
    """Compute the weighted shortest path between two walkable coordinates."""
    if tile_size <= 0:
        raise ValueError(f"tile_size must be > 0, got {tile_size}.")
    if start not in map_graph or destination not in map_graph:
        return _unreachable_result()

    if start == destination:
        return PathResult(
            path=[start],
            steps=0,
            distance=0.0,
            travel_time=0.0,
            reachable=True,
            target_interaction_tile=None,
        )

    try:
        raw_path = nx.shortest_path(map_graph, source=start, target=destination, weight="weight")
    except nx.NetworkXNoPath:
        return _unreachable_result()

    path: list[Position] = [(int(px), int(py)) for px, py in raw_path]
    distance = 0.0
    graph_travel_time = 0.0
    for u, v in zip(path, path[1:], strict=False):
        edge_data = map_graph[u][v]
        edge_dist = float(edge_data.get("distance", tile_size))
        distance += edge_dist
        graph_travel_time += float(edge_data.get("travel_time", edge_data.get("weight", edge_dist)))

    travel_time = distance / player.movement_speed if player is not None else graph_travel_time
    return PathResult(
        path=path,
        steps=len(path) - 1,
        distance=distance,
        travel_time=travel_time,
        reachable=True,
        target_interaction_tile=None,
    )


def shortest_path_to_station(
    kitchen_map: KitchenMap,
    map_graph: nx.Graph,
    start: Position,
    station: MapObject | Position,
    player: PlayerConfig | None = None,
    tile_size: float = 1.0,
    interaction_range: int = 1,
) -> PathResult:
    """Find the fastest reachable path from start to any valid interaction tile of station."""
    interaction_tiles = get_interaction_positions(
        kitchen_map,
        station,
        interaction_range=interaction_range,
    )
    if not interaction_tiles or start not in map_graph:
        return _unreachable_result()

    best_result: PathResult | None = None
    best_key: tuple[float, int, int, int] | None = None
    for tile in interaction_tiles:
        candidate = shortest_path(
            map_graph,
            start=start,
            destination=tile,
            player=player,
            tile_size=tile_size,
        )
        if not candidate.reachable:
            continue
        sort_key = (candidate.travel_time, candidate.steps, tile[1], tile[0])
        if best_key is None or sort_key < best_key:
            best_key = sort_key
            best_result = candidate.model_copy(update={"target_interaction_tile": tile})

    return best_result if best_result is not None else _unreachable_result()


def _candidate_tiles_for_location(
    kitchen_map: KitchenMap,
    map_graph: nx.Graph,
    pos: Position,
) -> list[Position]:
    """Return walkable positions representing a named tile or station location."""
    if pos in map_graph:
        return [pos]
    return get_interaction_positions(kitchen_map, pos)


def compute_pairwise_travel_times(
    kitchen_map: KitchenMap,
    map_graph: nx.Graph,
    locations: dict[str, Position],
    player: PlayerConfig | None = None,
    tile_size: float = 1.0,
) -> dict[tuple[str, str], float]:
    """Compute minimum travel times between all ordered pairs of named locations.

    If a location coordinate is a non-walkable station tile, its adjacent walkable
    interaction tiles are evaluated automatically. Unreachable pairs map to ``inf``.
    """
    candidates_by_name = {
        name: _candidate_tiles_for_location(kitchen_map, map_graph, pos)
        for name, pos in locations.items()
    }

    travel_times: dict[tuple[str, str], float] = {}
    names = list(locations.keys())
    for src_name in names:
        src_tiles = candidates_by_name[src_name]
        for dst_name in names:
            if src_name == dst_name:
                travel_times[(src_name, dst_name)] = 0.0
                continue

            dst_tiles = candidates_by_name[dst_name]
            best_time = math.inf
            for src_tile in src_tiles:
                for dst_tile in dst_tiles:
                    res = shortest_path(
                        map_graph,
                        start=src_tile,
                        destination=dst_tile,
                        player=player,
                        tile_size=tile_size,
                    )
                    if res.reachable and res.travel_time < best_time:
                        best_time = res.travel_time
            travel_times[(src_name, dst_name)] = best_time

    return travel_times
