"""Map engine package exports for grid construction, navigation graphs, routing, and collisions."""

from overcooked_optimizer.map_engine.collision import (
    CollisionEvent,
    CollisionType,
    check_schedule_collisions,
    detect_edge_swaps,
    detect_station_capacity_violations,
    detect_vertex_collisions,
)
from overcooked_optimizer.map_engine.graph import build_navigation_graph
from overcooked_optimizer.map_engine.grid import (
    build_map,
    find_nearest_interaction_position,
    get_interaction_positions,
)
from overcooked_optimizer.map_engine.pathfinding import (
    PathResult,
    compute_pairwise_travel_times,
    shortest_path,
    shortest_path_to_station,
)

__all__ = [
    "CollisionEvent",
    "CollisionType",
    "PathResult",
    "build_map",
    "build_navigation_graph",
    "check_schedule_collisions",
    "compute_pairwise_travel_times",
    "detect_edge_swaps",
    "detect_station_capacity_violations",
    "detect_vertex_collisions",
    "find_nearest_interaction_position",
    "get_interaction_positions",
    "shortest_path",
    "shortest_path_to_station",
]
