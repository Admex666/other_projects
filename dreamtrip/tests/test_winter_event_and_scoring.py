"""
Optivoya Test Suite — Eventbrite Multi-City Engine & Winter Seasonal Attractiveness Scoring
"""

import json
import pytest
from datetime import date
from pathlib import Path
from unittest.mock import patch

from app.services.events.eventbrite_connector import EventbriteConnector, EVENTBRITE_CITY_SLUGS
from app.services.destination_scoring_service import (
    _compute_seasonal_winter_adjustment,
    calculate_destination_rankings,
)


def test_eventbrite_slugs_cover_key_european_cities_and_all_destinations():
    expected = {
        "Varsó": "poland--warsaw",
        "Milánó": "italy--milan",
        "Prága": "czech-republic--prague",
        "Bécs": "austria--vienna",
        "Róma": "italy--rome",
        "Krakkó": "poland--krakow",
        "Athén": "greece--athens",
    }
    for city, slug in expected.items():
        assert EVENTBRITE_CITY_SLUGS.get(city.strip().lower()) == slug

    destinations_path = Path("data/destinations.json")
    destinations = json.loads(destinations_path.read_text(encoding="utf-8"))
    missing = [
        d.get("city") or d.get("name")
        for d in destinations
        if (d.get("city") or d.get("name", "")).strip().lower() not in EVENTBRITE_CITY_SLUGS
    ]
    assert missing == [], f"Unmapped destinations in EVENTBRITE_CITY_SLUGS: {missing}"


def test_winter_seasonal_scoring_penalizes_cold_beach_resorts_and_rewards_cultural_cities():
    beach_dims = {
        "beach": {"absolute": 92.0},
        "culture": {"absolute": 55.0},
        "food": {"absolute": 60.0},
        "nightlife": {"absolute": 50.0},
        "authenticity": {"absolute": 58.0},
    }
    cultural_dims = {
        "beach": {"absolute": 20.0},
        "culture": {"absolute": 92.0},
        "food": {"absolute": 90.0},
        "nightlife": {"absolute": 85.0},
        "authenticity": {"absolute": 88.0},
    }

    beach_adj = _compute_seasonal_winter_adjustment(
        month=12, temp_max=8.0, dims=beach_dims, event_count=0
    )
    cultural_adj = _compute_seasonal_winter_adjustment(
        month=12, temp_max=8.0, dims=cultural_dims, event_count=2
    )

    assert beach_adj["is_winter"] is True
    assert cultural_adj["is_winter"] is True
    assert beach_adj["winter_appeal"] == "low_seasonal"
    assert "Nyári fókuszú úti cél" in beach_adj["winter_badge"]
    assert cultural_adj["winter_appeal"] == "high"
    assert "Erős téli kínálat" in cultural_adj["winter_badge"]
    assert beach_adj["s_exp_winter"] < cultural_adj["s_exp_winter"]

    # Full calculate_destination_rankings check with mocked experience_cache
    candidates = [
        {
            "id": "BEACH_RESORT",
            "name": "Cold Beach Resort",
            "city": "Cold Beach Resort",
            "country": "Greece",
            "region": "Europe",
            "weather_score_direct": 0.40,
            "event_count": 0,
            "event_categories": [],
            "top_events": [],
            "is_event_enriched": True,
            "raw_metrics": {
                "flight_price_huf": 70000.0,
                "flight_duration_h": 3.0,
                "daily_cost_eur": 45.0,
                "daily_cost_huf": 18000.0,
                "total_trip_cost_huf": 200000.0,
                "est_hotel_cost_huf": 60000.0,
                "nightly_hotel_cost_huf": 12000.0,
                "temp_min": 3.0,
                "temp_max": 8.0,
                "avg_temp": 5.5,
                "safety_index": 80.0,
            },
        },
        {
            "id": "CULTURAL_CITY",
            "name": "Winter Cultural City",
            "city": "Winter Cultural City",
            "country": "Czechia",
            "region": "Europe",
            "weather_score_direct": 0.40,
            "event_count": 2,
            "event_categories": ["culture_arts", "music"],
            "top_events": [{"title": "Winter Gala", "is_nye_relevant": True}],
            "is_event_enriched": True,
            "raw_metrics": {
                "flight_price_huf": 70000.0,
                "flight_duration_h": 3.0,
                "daily_cost_eur": 45.0,
                "daily_cost_huf": 18000.0,
                "total_trip_cost_huf": 200000.0,
                "est_hotel_cost_huf": 60000.0,
                "nightly_hotel_cost_huf": 12000.0,
                "temp_min": 3.0,
                "temp_max": 8.0,
                "avg_temp": 5.5,
                "safety_index": 80.0,
            },
        },
    ]

    mock_profiles = {
        "BEACH_RESORT": {"total_experiences": 30, "experience_vector": {"dimensions": beach_dims}},
        "CULTURAL_CITY": {"total_experiences": 35, "experience_vector": {"dimensions": cultural_dims}},
    }

    with patch(
        "app.services.experience.cache.experience_cache.get_destination_profile",
        side_effect=lambda key: mock_profiles.get(key),
    ):
        ranked = calculate_destination_rankings(
            candidates_raw=candidates,
            weights={"total_cost": 25.0, "weather": 25.0, "safety": 25.0, "experience": 25.0},
            target_temp=20.0,
            adults=2,
            month=12,
        )

    by_id = {r["id"]: r for r in ranked}
    beach_res = by_id["BEACH_RESORT"]
    cult_res = by_id["CULTURAL_CITY"]

    assert beach_res["subscores"]["experience"] < cult_res["subscores"]["experience"]
    assert beach_res["winter_appeal"] == "low_seasonal"
    assert beach_res["metrics"]["winter_appeal"] == "low_seasonal"
    assert "Nyári fókuszú úti cél" in beach_res["winter_badge"]
    assert any("Nyári fókuszú" in r for r in beach_res["reasons_neg"])

    assert cult_res["winter_appeal"] == "high"
    assert cult_res["metrics"]["winter_appeal"] == "high"
    assert "Erős téli kínálat" in cult_res["winter_badge"]
    assert any("Erős téli" in r for r in cult_res["reasons_pos"])


@pytest.mark.asyncio
async def test_eventbrite_live_smoke_warsaw_and_prague():
    connector = EventbriteConnector()
    start_d = date(2026, 12, 28)
    end_d = date(2027, 1, 3)

    for city in ("Varsó", "Prága"):
        events = await connector.fetch_events(
            city=city,
            start_date=start_d,
            end_date=end_d,
            is_nye_only=False,
        )
        assert isinstance(events, list)
        assert len(events) > 0, f"Expected live Eventbrite events for {city} in {start_d}..{end_d}"
        for ev in events:
            assert ev.source == "eventbrite"
            assert ev.source_url.startswith("https://")
            assert start_d <= ev.start_datetime.date() <= end_d
