"""Page 1: Interactive Kitchen Map, Route Inspector, and Station Properties."""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import streamlit as st

_APP_DIR = Path(__file__).resolve().parents[1]
if str(_APP_DIR) not in sys.path:
    sys.path.insert(0, str(_APP_DIR))

from _state import (  # noqa: E402
    format_station_type,
    format_strategy_name,
    get_schedule_by_name,
    get_strategy_options,
    render_sidebar,
)

from overcooked_optimizer.visualization.kitchen_map import create_kitchen_map_figure  # noqa: E402

st.set_page_config(
    page_title="Kitchen Map — Overcooked Optimizer",
    page_icon="🗺️",
    layout="wide",
)

result = render_sidebar()

st.title("🗺️ Kitchen Map & Route Explorer")
st.markdown(
    "Inspect the physical kitchen grid, compare chef walking routes across strategies, "
    "spot congestion or bottleneck stations, and examine individual station metrics."
)

strategy_opts = get_strategy_options(result)
ctrl_col, toggle_col = st.columns([1, 2])

with ctrl_col:
    selected_strategy = st.selectbox(
        "Strategy to Display on Map",
        options=strategy_opts,
        index=0,
        format_func=format_strategy_name,
        key="map_strategy_selector",
        help="Switch between Naive, Role-Based, and Optimized schedules to compare routes.",
    )

with toggle_col:
    st.markdown("**Map Layers & Overlays**")
    t1, t2, t3 = st.columns(3)
    original_map_only = t1.checkbox(
        "Original map only (hide routes/overlays)",
        value=False,
        key="map_original_only",
        help="Show the clean kitchen layout without any routes or analytical overlays.",
    )
    show_routes = t2.checkbox(
        "Show strategy routes",
        value=True,
        disabled=original_map_only,
        key="map_show_routes",
    )
    show_task_locations = t3.checkbox(
        "Planned task locations",
        value=True,
        disabled=original_map_only,
        key="map_show_tasks",
    )

    t4, t5, t6 = st.columns(3)
    show_player_1 = t4.checkbox(
        "Player 1 route",
        value=True,
        disabled=original_map_only or not show_routes,
        key="map_show_p1",
    )
    show_player_2 = t5.checkbox(
        "Player 2 route",
        value=True,
        disabled=original_map_only or not show_routes,
        key="map_show_p2",
    )
    show_bottlenecks = t6.checkbox(
        "Bottleneck locations",
        value=True,
        disabled=original_map_only,
        key="map_show_bottlenecks",
    )
    show_congestion = st.checkbox(
        "Congestion locations",
        value=True,
        disabled=original_map_only,
        key="map_show_congestion",
        help="Highlights tiles with heavy foot traffic, potential collisions, or queue waiting.",
    )

active_schedule = get_schedule_by_name(result, selected_strategy)
fig = create_kitchen_map_figure(
    kitchen_map=result.kitchen_map,
    players=result.config.players,
    schedule=None if original_map_only else active_schedule,
    bottlenecks=None if original_map_only else result.bottlenecks,
    show_routes=False if original_map_only else show_routes,
    show_player_1=show_player_1,
    show_player_2=show_player_2,
    show_bottlenecks=False if original_map_only else show_bottlenecks,
    show_congestion=False if original_map_only else show_congestion,
    show_task_locations=False if original_map_only else show_task_locations,
)

map_col, inspector_col = st.columns([2, 1])

with map_col:
    st.plotly_chart(fig, width="stretch")

with inspector_col:
    st.subheader("Object Inspector")
    st.caption(
        "Select any station or equipment on the grid to view its capacity, "
        "simulated utilization, queue wait, and assigned tasks."
    )

    station_objects = result.kitchen_map.objects
    station_ids = [obj.id for obj in station_objects]
    obj_by_id = {obj.id: obj for obj in station_objects}

    if station_ids:
        selected_obj_id = st.selectbox(
            "Inspect Station / Object",
            options=station_ids,
            format_func=lambda sid: (
                f"{sid} — {format_station_type(obj_by_id[sid].type.value)} "
                f"@ {obj_by_id[sid].position}"
            ),
            key="map_object_inspector",
        )
        obj = obj_by_id[selected_obj_id]

        bn_list = result.bottlenecks.by_strategy.get(
            selected_strategy,
            result.bottlenecks.rankings,
        )
        bn_metric = next((m for m in bn_list if m.station_id == obj.id), None)

        st.markdown(f"**{obj.id}** ({format_station_type(obj.type.value)})")
        p1, p2 = st.columns(2)
        p1.metric("Grid Position", f"({obj.position[0]}, {obj.position[1]})")
        p2.metric("Capacity", f"{obj.capacity}")

        if bn_metric is not None:
            p3, p4 = st.columns(2)
            p3.metric("Utilization", f"{bn_metric.utilization:.1%}")
            p4.metric("Bottleneck Rank", f"#{bn_metric.rank}")

            p5, p6 = st.columns(2)
            p5.metric("Mean Wait Time", f"{bn_metric.mean_wait_time:.2f}s")
            p6.metric("Mean Max Queue", f"{bn_metric.mean_max_queue:.2f}")

        if obj.initial_inventory is not None:
            st.caption(f"Initial inventory: {obj.initial_inventory}")
        if obj.available_ingredients:
            st.caption(f"Available ingredients: {', '.join(obj.available_ingredients)}")

        station_tasks = [
            st_task
            for st_task in sorted(
                active_schedule.scheduled_tasks,
                key=lambda t: (t.start_time, t.task_id),
            )
            if st_task.assigned_station == obj.id
        ]
        st.markdown(f"**Planned Tasks ({len(station_tasks)})**")
        if station_tasks:
            task_rows = [
                {
                    "Order": t.order_id,
                    "Operation": t.operation,
                    "Player": t.assigned_player or "-",
                    "Start (s)": round(t.start_time, 1),
                    "End (s)": round(t.end_time, 1),
                }
                for t in station_tasks
            ]
            st.dataframe(pd.DataFrame(task_rows), width="stretch", hide_index=True)
        else:
            st.info("No tasks scheduled directly at this station.")
    else:
        st.info("No station objects defined on this map.")

with st.expander("Map Legend & Symbols Guide", expanded=False):
    st.markdown(
        """
- **Grid Tiles:**
  - `#` **Wall**: Impassable boundary.
  - **Walkable Floor**: Open tiles where chefs move.
  - `S` **Ingredient Storage**: Raw dough, tomato, and cheese pickup/prep.
  - `C` **Chopping Board**: Manual chopping (capacity 1).
  - `A` **Assembly Counter**: Combines prepared dough, chopped tomato, and chopped cheese.
  - `O` **Oven**: Unattended baking (capacity 1 — chef only starts cooking, then is free).
  - `P` **Plate Storage**: Available serving plates.
  - `W` **Sink**: Dishwashing station.
  - `D` **Delivery Window**: Final order handoff.
- **Overlays:**
  - **Solid / Dashed Colored Lines**: Each chef's planned walking path across tasks.
  - **Yellow Numbered Badges**: Number of scheduled tasks occurring at that tile.
  - **Red Border (`#1`, `#2`)**: Top bottleneck stations constraining overall flow.
  - **Orange Glow**: Foot-traffic or queue-wait congestion hotspots.
"""
    )
