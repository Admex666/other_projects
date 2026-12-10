"""
Phase 4 tests for Optivoya V3 Progressive Workspace UI (/planner-v3)
and POST /api/planner/build-door-to-door endpoint.
"""
import sys
import types
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


def test_planner_v3_page_returns_200():
    res = client.get("/planner-v3")
    assert res.status_code == 200
    assert "Optivoya V3" in res.text
    assert "/static/js/planner/planner_v3.js" in res.text
    assert "TripLedger" in res.text


def test_build_door_to_door_fallback_or_live():
    payload = {
        "destination": {"city": "Barcelona", "country": "Spanyolország", "id": "ES_BCN"},
        "out_flight": {
            "airline": "Wizz Air",
            "dep_airport": "BUD",
            "arr_airport": "BCN",
            "dep_time": "06:15",
            "arr_time": "23:10",
            "price_huf": 78000,
        },
        "in_flight": {
            "airline": "Wizz Air",
            "dep_airport": "BCN",
            "arr_airport": "BUD",
            "dep_time": "06:30",
            "arr_time": "09:15",
        },
        "accommodation": {
            "name": "Hotel Barcelona Center",
            "nights": 4,
            "price_total_huf": 140000,
            "distance_to_center_km": 12.5,
            "rating": 8.4,
            "breakfast": False,
        },
        "live_events": [
            {"entity_id": "ev1", "name": "NYE Rooftop Party", "price_eur": 35, "is_free": False}
        ],
        "evergreen_pois": [
            {"entity_id": "poi1", "name": "Sagrada Familia"}
        ],
        "logistics_preferences": {"day_start": "09:00", "day_end": "20:30"},
        "adults": 2,
        "cabin_bags": 2,
        "prefer_public_transit": True,
    }
    res = client.post("/api/planner/build-door-to-door", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    plan = data["plan"]
    assert "transfers" in plan
    assert "itinerary_days" in plan
    assert "ledger" in plan
    total_huf = plan.get("summary", {}).get("total_huf") or (
        plan["ledger"].get("total_huf") if isinstance(plan["ledger"], dict) else sum(x["amount_huf"] for x in plan["ledger"])
    )
    assert total_huf > 0
    # Late arrival (23:10) and early departure (06:30) trigger forced_night_taxi
    assert plan["transfers"]["outbound_transfer"]["mode"] == "forced_night_taxi"
    assert plan["transfers"]["inbound_transfer"]["mode"] == "forced_night_taxi"


def test_build_door_to_door_with_mocked_services():
    mock_logistics_cls = MagicMock()
    mock_logistics_inst = mock_logistics_cls.return_value
    mock_logistics_inst.estimate_airport_transfer.side_effect = [
        {"airport_code": "BCN", "distance_km": 14.0, "mode": "transit", "transit_time_min": 36, "cost_huf": 4800, "formula_explanation": "mock_out"},
        {"airport_code": "BCN", "distance_km": 14.0, "mode": "transit", "transit_time_min": 36, "cost_huf": 4800, "formula_explanation": "mock_in"},
    ]
    mock_logistics_inst.estimate_baggage_cost.return_value = {"estimated_baggage_huf": 34000, "cost_huf": 34000}

    mock_day_planner_cls = MagicMock()
    mock_day_planner_cls.build_door_to_door_plan.return_value = {
        "destination": {"city": "Barcelona", "country": "Spanyolország"},
        "transfers": {"outbound_transfer": {"mode": "transit"}, "inbound_transfer": {"mode": "transit"}},
        "itinerary_days": [{"day_number": 1, "slots": [{"time": "10:00", "title": "Felszállás"}]}],
        "ledger": [{"key": "flight", "label": "Repülő", "amount_huf": 80000, "is_estimated": False}],
        "summary": {"total_huf": 250000, "per_person_huf": 125000},
    }

    fake_logistics_mod = types.ModuleType("app.services.door_to_door_logistics_service")
    fake_logistics_mod.DoorToDoorLogisticsService = mock_logistics_cls

    fake_planner_mod = types.ModuleType("app.services.deep_pool_day_planner_service")
    fake_planner_mod.DeepPoolDayPlannerService = mock_day_planner_cls

    with patch.dict(sys.modules, {
        "app.services.door_to_door_logistics_service": fake_logistics_mod,
        "app.services.deep_pool_day_planner_service": fake_planner_mod,
    }):
        res = client.post("/api/planner/build-door-to-door", json={
            "destination": {"city": "Barcelona", "country": "Spanyolország"},
            "out_flight": {"arr_airport": "BCN", "arr_time": "14:00", "price_huf": 80000},
            "in_flight": {"dep_airport": "BCN", "dep_time": "16:00"},
            "accommodation": {"name": "Hotel Test", "nights": 3, "price_total_huf": 90000, "distance_to_center_km": 1.2},
            "adults": 2,
            "cabin_bags": 2,
            "prefer_public_transit": True,
        })

    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["plan"]["summary"]["total_huf"] == 250000
    mock_day_planner_cls.build_door_to_door_plan.assert_called_once()
