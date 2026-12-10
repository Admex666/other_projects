"""
Unit & Integration Tests for GoogleMapsConnector (2-tier Playwright, 7-day cache),
DeepPoolDayPlannerService opening_hours_status resolution (ADR-004), and
GET /api/destinations/{destination_id}/activities Google Maps fallback.
"""
from datetime import datetime
from fastapi.testclient import TestClient

from app.main import app
from app.services.deep_pool_day_planner_service import (
    DeepPoolDayPlannerService,
    UNVERIFIED_HOURS_LABEL,
)
from app.services.experience.connectors.base import DestinationSeed, RawSourceRecord
from app.services.experience.connectors.google_maps_connector import (
    GoogleMapsConnector,
    parse_feed_card_text,
    parse_weekly_hours_table,
)


def test_parse_feed_card_text_warsaw_samples():
    card_1 = (
        "Palace of Culture and Science\n"
        "4.6(105,234)\n"
        "Tourist attraction · \ue934 · Pl. Defilad 1\n"
        "Open · Closes 8 pm"
    )
    parsed_1 = parse_feed_card_text(card_1)
    assert parsed_1["category"] == "Tourist attraction"
    assert parsed_1["address"] == "Pl. Defilad 1"
    assert parsed_1["hours_status"] == "Open · Closes 8 pm"

    card_2 = (
        "POLIN Museum of the History of Polish Jews\n"
        "4.8(23,456)\n"
        "Museum · Mordechaja Anielewicza 6\n"
        "Closed · Opens 10 am Fri"
    )
    parsed_2 = parse_feed_card_text(card_2)
    assert parsed_2["category"] == "Museum"
    assert parsed_2["address"] == "Mordechaja Anielewicza 6"
    assert parsed_2["hours_status"] == "Closed · Opens 10 am Fri"

    card_3 = "Tourist attraction · Pl. Defilad 1"
    parsed_3 = parse_feed_card_text(card_3)
    assert parsed_3["category"] == "Tourist attraction"
    assert parsed_3["address"] == "Pl. Defilad 1"
    assert parsed_3["hours_status"] is None


def test_parse_weekly_hours_table():
    table_text = (
        "Friday\t10 AM–8 PM\n"
        "Saturday\t10 AM–8 PM\n"
        "Monday\tClosed\n"
    )
    parsed = parse_weekly_hours_table(table_text)
    assert parsed == {
        "friday": "10 AM–8 PM",
        "saturday": "10 AM–8 PM",
        "monday": "Closed",
    }


def test_7day_cache_hit_avoids_playwright_and_skips_empty(tmp_path, monkeypatch):
    monkeypatch.delenv("GOOGLE_MAPS_API_KEY", raising=False)
    cache_file = tmp_path / "google_maps_poi_cache.json"
    connector = GoogleMapsConnector(cache_file=cache_file)
    seed = DestinationSeed(
        destination_id="PL_WARSAW",
        name="Warsaw",
        country="Poland",
        lat=52.2297,
        lon=21.0122,
    )

    calls = {"count": 0}

    def fake_playwright(self, s, limit, include_weekly_hours=False, max_detail_clicks=5):
        calls["count"] += 1
        return [
            RawSourceRecord(
                source="google_maps",
                source_id="palace_of_culture",
                destination_id=s.destination_id,
                name_candidate="Palace of Culture and Science",
                raw_payload={
                    "name": "Palace of Culture and Science",
                    "category": "Tourist attraction",
                    "address": "Pl. Defilad 1",
                    "hours_status": "Open · Closes 8 pm",
                    "rating": 4.6,
                    "review_count": 105234,
                    "lat": 52.2318,
                    "lon": 21.0067,
                    "href": "https://www.google.com/maps/place/Palace+of+Culture",
                },
                license="Proprietary / Web Data",
                retrieved_at=datetime.utcnow().isoformat(),
            )
        ]

    monkeypatch.setattr(GoogleMapsConnector, "_fetch_via_playwright", fake_playwright)

    # First call: executes Playwright and populates disk + memory cache
    first = connector.fetch_records(seed, limit=12)
    assert len(first) == 1
    assert calls["count"] == 1
    assert cache_file.exists()

    # Second call with fresh instance (disk cache hit): must NOT launch Playwright
    connector_2 = GoogleMapsConnector(cache_file=cache_file)
    second = connector_2.fetch_records(seed, limit=12)
    assert len(second) == 1
    assert second[0].name_candidate == "Palace of Culture and Science"
    assert calls["count"] == 1

    # Empty result must NOT be cached
    empty_seed = DestinationSeed(
        destination_id="XX_EMPTY",
        name="EmptyCity",
        country="Nowhere",
        lat=0.0,
        lon=0.0,
    )
    monkeypatch.setattr(GoogleMapsConnector, "_fetch_via_playwright", lambda *a, **kw: [])
    res_empty_1 = connector_2.fetch_records(empty_seed, limit=12)
    assert res_empty_1 == []

    # Next call should still invoke _fetch_via_playwright because empty wasn't cached
    invoked = {"yes": False}

    def second_attempt(*a, **kw):
        invoked["yes"] = True
        return []

    monkeypatch.setattr(GoogleMapsConnector, "_fetch_via_playwright", second_attempt)
    connector_2.fetch_records(empty_seed, limit=12)
    assert invoked["yes"] is True


def test_day_planner_opening_hours_status_with_google_maps_fields():
    plan = DeepPoolDayPlannerService.build_door_to_door_plan(
        destination={"city": "Warsaw", "country": "Poland"},
        out_flight={"dep_time": "2026-12-28T08:00:00", "arr_time": "2026-12-28T09:20:00", "arr_airport": "WAW", "price_huf": 22500},
        in_flight={"dep_time": "2026-12-30T19:00:00", "arr_time": "2026-12-30T20:20:00", "dep_airport": "WAW", "price_huf": 22500},
        accommodation={"name": "Hotel Centrum", "total_price_huf": 60000, "nights": 2, "breakfast_included": True},
        outbound_transfer={"mode": "transit", "cost_huf": 2000, "transit_time_min": 25},
        inbound_transfer={"mode": "transit", "cost_huf": 2000, "transit_time_min": 25},
        evergreen_pois=[
            {
                "id": "poi_hours_status",
                "name": "Palace of Culture and Science",
                "category": "Tourist attraction",
                "hours_status": "Open · Closes 8 pm",
                "opening_hours": {},
            },
            {
                "id": "poi_weekly_only",
                "name": "POLIN Museum",
                "category": "Museum",
                "opening_hours": {"monday": "10 AM–6 PM"},
            },
            {
                "id": "poi_missing_all",
                "name": "Unknown Monument",
                "category": "Monument",
            },
        ],
        live_events=[],
        numbeo_rates={"coffee": 3.0, "meal_inexpensive": 10.0, "meal_midrange": 25.0},
        adults=2,
        eur_huf_rate=400.0,
    )

    poi_slots = [
        s
        for d in plan["itinerary_days"]
        for s in d["slots"]
        if s["slot_type"] in ("poi_morning", "poi_afternoon")
    ]
    by_id = {s["poi_id"]: s for s in poi_slots}
    assert by_id["poi_hours_status"]["opening_hours_status"] == "[Open · Closes 8 pm]"
    assert by_id["poi_weekly_only"]["opening_hours_status"] == "[Nyitva / Ellenőrzött]"
    assert by_id["poi_missing_all"]["opening_hours_status"] == UNVERIFIED_HOURS_LABEL


def test_get_destination_activities_merges_google_maps(monkeypatch):
    from app.services.experience.cache import experience_cache

    monkeypatch.setattr(
        experience_cache,
        "get_destination_entities",
        lambda dest_key, category=None: [
            {"entity_id": "local_1", "name": "Palace of Culture and Science", "category": "culture"},
            {"entity_id": "local_2", "name": "Lazienki Park", "category": "nature"},
        ],
    )

    mock_gmaps_items = [
        {
            "entity_id": "gmaps_palace",
            "name": "palace of culture and science",  # duplicate (case-insensitive) -> should be skipped
            "category": "Tourist attraction",
            "address": "Pl. Defilad 1",
            "rating": 4.6,
            "review_count": 105234,
            "lat": 52.2318,
            "lon": 21.0067,
            "hours_status": "Open · Closes 8 pm",
            "opening_hours": {},
            "source": "google_maps",
            "source_url": "https://www.google.com/maps/place/Palace",
        },
        {
            "entity_id": "gmaps_polin",
            "name": "POLIN Museum",
            "category": "Museum",
            "address": "Mordechaja Anielewicza 6",
            "rating": 4.8,
            "review_count": 23456,
            "lat": 52.2494,
            "lon": 20.9931,
            "hours_status": "Closed · Opens 10 am Fri",
            "opening_hours": {"friday": "10 AM–6 PM"},
            "source": "google_maps",
            "source_url": "https://www.google.com/maps/place/POLIN",
        },
    ]

    monkeypatch.setattr(
        GoogleMapsConnector,
        "fetch_activities_formatted",
        lambda self, city, country="", lat=0.0, lon=0.0, limit=12, include_weekly_hours=False: mock_gmaps_items,
    )

    client = TestClient(app)
    resp = client.get("/api/destinations/warsaw_pl/activities?city=Warsaw&include_live_events=false")
    assert resp.status_code == 200
    data = resp.json()
    names = [a["name"] for a in data["activities"]]
    assert data["count"] == 3
    assert "Palace of Culture and Science" in names
    assert "Lazienki Park" in names
    assert "POLIN Museum" in names
    # Duplicate lowercase entry must not be appended twice
    assert sum(1 for n in names if n.lower() == "palace of culture and science") == 1
