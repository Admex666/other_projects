"""Tests for Google Maps POI merging/prioritization in destinations.py and
event_date / entity_id / hours_status handling in DeepPoolDayPlannerService.
"""
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from app.main import app
from app.services.deep_pool_day_planner_service import (
    DeepPoolDayPlannerService,
    UNVERIFIED_HOURS_LABEL,
)


client = TestClient(app)


def test_activities_always_merges_gmaps_and_sorts_verified_hours_first():
    cached_pois = [
        {"entity_id": f"cached_{i}", "name": f"Cached Spot {i}", "category": "museum"}
        for i in range(15)
    ]
    gmaps_pois = [
        {
            "entity_id": "gmaps_colosseum",
            "name": "Colosseum",
            "category": "Attraction",
            "hours_status": "Open · Closes 7 PM",
            "opening_hours": {"monday": "9 AM–7 PM"},
            "source": "google_maps",
        },
        {
            "entity_id": "gmaps_cached_0",
            "name": "Cached Spot 0",
            "category": "museum",
            "hours_status": "Nyitva · 09:00–18:00",
            "opening_hours": {},
            "source": "google_maps",
        },
    ]

    mock_gmaps = MagicMock()
    mock_gmaps.fetch_activities_formatted.return_value = gmaps_pois

    with (
        patch("app.services.experience.cache.experience_cache.get_destination_entities", return_value=cached_pois),
        patch("app.services.experience.trip_generator.trip_generator.generate_recommended_experiences", return_value=[]),
        patch("app.services.experience.connectors.google_maps_connector.GoogleMapsConnector", return_value=mock_gmaps),
    ):
        res = client.get("/api/destinations/IT_ROM/activities?city=Rome&include_live_events=false")

    assert res.status_code == 200
    mock_gmaps.fetch_activities_formatted.assert_called_once()
    _, kwargs = mock_gmaps.fetch_activities_formatted.call_args
    assert kwargs.get("include_weekly_hours") is False

    data = res.json()
    activities = data["activities"]
    # 15 cached + 1 new gmaps ("Colosseum"); "Cached Spot 0" was enriched, not duplicated
    assert len(activities) == 16
    assert activities[0]["name"] in {"Cached Spot 0", "Colosseum"}
    assert activities[1]["name"] in {"Cached Spot 0", "Colosseum"}
    assert activities[0]["name"] != activities[1]["name"]
    # Cached Spot 0 got enriched with hours_status
    enriched_spot_0 = next(a for a in activities if a["name"] == "Cached Spot 0")
    assert enriched_spot_0["hours_status"] == "Nyitva · 09:00–18:00"


def test_activities_survives_gmaps_failure():
    cached_pois = [
        {"entity_id": f"cached_{i}", "name": f"Cached Spot {i}", "category": "museum"}
        for i in range(13)
    ]
    mock_gmaps = MagicMock()
    mock_gmaps.fetch_activities_formatted.side_effect = RuntimeError("Playwright crashed")

    with (
        patch("app.services.experience.cache.experience_cache.get_destination_entities", return_value=cached_pois),
        patch("app.services.experience.trip_generator.trip_generator.generate_recommended_experiences", return_value=[]),
        patch("app.services.experience.connectors.google_maps_connector.GoogleMapsConnector", return_value=mock_gmaps),
    ):
        res = client.get("/api/destinations/IT_ROM/activities?city=Rome&include_live_events=false")

    assert res.status_code == 200
    assert res.json()["count"] == 13


def test_day_planner_matches_event_date_entity_id_and_hours_status():
    plan = DeepPoolDayPlannerService.build_door_to_door_plan(
        destination={"city": "Róma", "country": "Olaszország"},
        out_flight={"out_dep_time": "2026-12-30T08:00:00", "out_arr_time": "2026-12-30T10:00:00", "roundtrip_price_huf": 70000},
        in_flight={"in_dep_time": "2027-01-01T18:00:00", "in_arr_time": "2027-01-01T20:00:00"},
        accommodation={"name": "Hotel Roma", "total_price_huf": 100000, "breakfast": True},
        outbound_transfer={"cost_huf": 3000, "transit_time_min": 30},
        inbound_transfer={"cost_huf": 3000, "transit_time_min": 30},
        baggage_estimate={"estimated_cost_huf": 20000},
        live_events=[
            {
                "entity_id": "ev_gem_1",
                "name": "Római Szilveszteri Koncert",
                "category": "culture_music",
                "event_date": "2026-12-31 20:00",
                "is_free": True,
                "source": "gemini_grounded",
            }
        ],
        evergreen_pois=[
            {
                "entity_id": "gmaps_pantheon",
                "canonical_name": "Pantheon",
                "category": "Attraction",
                "hours_status": "Nyitva · 09:00–19:00",
                "opening_hours": {},
            }
        ],
        adults=2,
    )

    all_slots = [slot for day in plan["itinerary_days"] for slot in day["slots"]]
    event_slots = [s for s in all_slots if s.get("event_id") == "ev_gem_1"]
    assert len(event_slots) == 1
    assert event_slots[0]["title"] == "Római Szilveszteri Koncert"
    assert event_slots[0]["time"] == "20:00"

    poi_slots = [s for s in all_slots if s.get("poi_id") == "gmaps_pantheon"]
    assert len(poi_slots) == 1
    assert poi_slots[0]["title"] == "Pantheon"
    assert poi_slots[0]["opening_hours_status"] == "[Nyitva · 09:00–19:00]"
    assert poi_slots[0]["opening_hours_status"] != UNVERIFIED_HOURS_LABEL


def test_activities_filters_synthetic_mock_pois_and_handles_empty_gmaps():
    from app.services.experience.cache import experience_cache

    # Clear L1 cache for MIL so _load_fallback_entities reads poi_cache.json
    experience_cache._l1_entities.pop("MIL", None)

    mock_gmaps = MagicMock()
    mock_gmaps.fetch_activities_formatted.return_value = []

    with (
        patch("app.core.supabase.is_supabase_configured", return_value=False),
        patch("app.services.experience.connectors.google_maps_connector.GoogleMapsConnector", return_value=mock_gmaps),
    ):
        res = client.get("/api/destinations/MIL/activities?city=Milan&include_live_events=false")

    assert res.status_code == 200
    data = res.json()
    assert data["count"] == 0
    assert data["activities"] == []
    assert data["recommended"] == []

    # Also verify router-level filtering if mocked/cached entities contain synthetic POIs
    mixed_entities = [
        {"entity_id": "mock_123", "name": "Főtér és Történelmi Városközpont", "description": "Main Street 102"},
        {"id": "legacy_1", "name": "Dummy Spot", "address": "Main Street 45, Milan"},
        {"entity_id": "real_duomo", "name": "Duomo di Milano", "description": "Piazza del Duomo"},
    ]
    with (
        patch("app.services.experience.cache.experience_cache.get_destination_entities", return_value=mixed_entities),
        patch("app.services.experience.trip_generator.trip_generator.generate_recommended_experiences", return_value=mixed_entities),
        patch("app.services.experience.connectors.google_maps_connector.GoogleMapsConnector", return_value=mock_gmaps),
    ):
        res_mixed = client.get("/api/destinations/MIL/activities?city=Milan&include_live_events=false")

    assert res_mixed.status_code == 200
    mixed_data = res_mixed.json()
    assert mixed_data["count"] == 1
    assert [a["entity_id"] for a in mixed_data["activities"]] == ["real_duomo"]
    assert [r["entity_id"] for r in mixed_data["recommended"]] == ["real_duomo"]
