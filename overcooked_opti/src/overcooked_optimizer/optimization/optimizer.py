"""High-level optimization entry point wrapping CpSatScheduler."""

from __future__ import annotations

import networkx as nx

from overcooked_optimizer.models.config import MechanicsConfig
from overcooked_optimizer.models.map import KitchenMap
from overcooked_optimizer.models.player import PlayerConfig
from overcooked_optimizer.models.task import ScheduleResult, Task
from overcooked_optimizer.optimization.objective import ObjectiveMode, ObjectiveWeights
from overcooked_optimizer.scheduling.cp_sat_scheduler import CpSatScheduler


def optimize_schedule(
    tasks: list[Task],
    graph: nx.Graph | nx.DiGraph | None,
    players: list[PlayerConfig],
    kitchen_map: KitchenMap,
    mechanics: MechanicsConfig | None = None,
    objective_mode: ObjectiveMode | str = "makespan",
    time_horizon: float = 120.0,
    time_limit_seconds: float = 10.0,
    weights: ObjectiveWeights | None = None,
    map_graph: nx.Graph | None = None,
    strategy_name: str = "optimized",
) -> ScheduleResult:
    """Solve the global kitchen scheduling problem using OR-Tools CP-SAT."""
    scheduler = CpSatScheduler(
        time_horizon=time_horizon,
        time_limit_seconds=time_limit_seconds,
    )
    return scheduler.solve(
        tasks=tasks,
        graph=graph,
        players=players,
        kitchen_map=kitchen_map,
        mechanics=mechanics,
        map_graph=map_graph,
        objective_mode=objective_mode,
        weights=weights,
        strategy_name=strategy_name,
    )
