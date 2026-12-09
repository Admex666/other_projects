"""
Unit tests for Master Planner Flight Hard Constraints (departure/return time windows)
and Independent AHP Flight Weighting (PROMETHEE II).
"""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import pandas as pd
import pytest

from app.services import planner_service


def _future_dates(offset_days: int = 30, stay_days: int = 4):
    base = datetime.now(timezone.utc).date() + timedelta(days=offset_days)
    ret = base + timedelta(days=stay_days)
    return base.strftime("%Y-%m-%d"), ret.strftime("%Y-%m-%d")


def _make_flight_row(
    fid: str,
    dep_city: str,
    dep_airport: str,
    arr_city: str,
    arr_airport: str,
    dep_time: str,
    arr_time: str,
    duration_h: float,
    stops: int,
    price_huf: float,
    carriers: str = "Wizz Air",
):
    return {
        "id": fid,
        "dep_city": dep_city,
        "dep_airport": dep_airport,
        "dep_time": dep_time,
        "arr_city": arr_city,
        "arr_airport": arr_airport,
        "arr_time": arr_time,
        "duration_h": duration_h,
        "stops": stops,
        "carriers": carriers,
        "carrier_codes": "W6",
        "price_huf": price_huf,
        "price_eur": round(price_huf / 400.0, 2),
        "booking_url": f"https://kiwi.example/{fid}",
    }


@pytest.fixture(autouse=True)
def clear_flights_cache():
    planner_service._FLIGHTS_CACHE.clear()
    yield
    planner_service._FLIGHTS_CACHE.clear()


def test_hard_constraint_out_time_max_excludes_late_flights():
    out_date, in_date = _future_dates(30, 4)
    out_df = pd.DataFrame([
        _make_flight_row("out_morning", "Budapest", "BUD", "Róma", "FCO", f"{out_date}T09:30:00", f"{out_date}T11:15:00", 1.75, 0, 25000),
        _make_flight_row("out_afternoon", "Budapest", "BUD", "Róma", "FCO", f"{out_date}T15:45:00", f"{out_date}T17:30:00", 1.75, 0, 18000),
    ])
    in_df = pd.DataFrame([
        _make_flight_row("in_evening", "Róma", "FCO", "Budapest", "BUD", f"{in_date}T18:00:00", f"{in_date}T19:45:00", 1.75, 0, 20000),
    ])

    def fake_search(origin_name, destination_name, **kwargs):
        return out_df if origin_name == "Budapest" else in_df

    with patch("app.services.planner_service.scraper.get_kiwi_tokens", return_value={}), \
         patch("app.services.planner_service.scraper.search_flights_by_city_name_v2", side_effect=fake_search):
        results = planner_service.search_and_rank_planner_flights(
            origin="Budapest",
            destination="Róma",
            date_mode="exact",
            exact_out_date=out_date,
            exact_in_date=in_date,
            out_time_max="13:00",
        )

    assert len(results) == 1
    assert results[0]["out_id"] == "out_morning"
    assert "09:30" in results[0]["out_dep_time"]


def test_hard_constraint_out_time_max_returns_empty_without_fallback():
    out_date, in_date = _future_dates(31, 4)
    out_df = pd.DataFrame([
        _make_flight_row("out_late1", "Budapest", "BUD", "Róma", "FCO", f"{out_date}T15:45:00", f"{out_date}T17:30:00", 1.75, 0, 18000),
        _make_flight_row("out_late2", "Budapest", "BUD", "Róma", "FCO", f"{out_date}T19:00:00", f"{out_date}T20:45:00", 1.75, 0, 19000),
    ])
    in_df = pd.DataFrame([
        _make_flight_row("in_evening", "Róma", "FCO", "Budapest", "BUD", f"{in_date}T18:00:00", f"{in_date}T19:45:00", 1.75, 0, 20000),
    ])

    def fake_search(origin_name, destination_name, **kwargs):
        return out_df if origin_name == "Budapest" else in_df

    with patch("app.services.planner_service.scraper.get_kiwi_tokens", return_value={}), \
         patch("app.services.planner_service.scraper.search_flights_by_city_name_v2", side_effect=fake_search):
        results = planner_service.search_and_rank_planner_flights(
            origin="Budapest",
            destination="Róma",
            date_mode="exact",
            exact_out_date=out_date,
            exact_in_date=in_date,
            out_time_max="13:00",
        )

    assert results == []


def test_hard_constraint_in_time_min_excludes_morning_returns():
    out_date, in_date = _future_dates(32, 4)
    out_df = pd.DataFrame([
        _make_flight_row("out_1", "Budapest", "BUD", "Róma", "FCO", f"{out_date}T10:00:00", f"{out_date}T11:45:00", 1.75, 0, 22000),
    ])
    in_df = pd.DataFrame([
        _make_flight_row("in_morning", "Róma", "FCO", "Budapest", "BUD", f"{in_date}T08:15:00", f"{in_date}T10:00:00", 1.75, 0, 15000),
        _make_flight_row("in_evening", "Róma", "FCO", "Budapest", "BUD", f"{in_date}T19:30:00", f"{in_date}T21:15:00", 1.75, 0, 26000),
    ])

    def fake_search(origin_name, destination_name, **kwargs):
        return out_df if origin_name == "Budapest" else in_df

    with patch("app.services.planner_service.scraper.get_kiwi_tokens", return_value={}), \
         patch("app.services.planner_service.scraper.search_flights_by_city_name_v2", side_effect=fake_search):
        results = planner_service.search_and_rank_planner_flights(
            origin="Budapest",
            destination="Róma",
            date_mode="exact",
            exact_out_date=out_date,
            exact_in_date=in_date,
            in_time_min="16:00",
        )

    assert len(results) == 1
    assert results[0]["in_id"] == "in_evening"
    assert "19:30" in results[0]["in_dep_time"]


def test_independent_ahp_flight_weights_schedule_beats_price():
    out_date, in_date = _future_dates(33, 4)
    # Combination A: cheap (20,000 Ft total) but inconvenient times (05:00 out, 06:00 in)
    # Combination B: slightly pricier (32,000 Ft total) with ideal times (10:00 out, 18:00 in)
    out_df = pd.DataFrame([
        _make_flight_row("out_bad_cheap", "Budapest", "BUD", "Róma", "FCO", f"{out_date}T05:00:00", f"{out_date}T06:45:00", 1.75, 0, 10000),
        _make_flight_row("out_ideal_pricier", "Budapest", "BUD", "Róma", "FCO", f"{out_date}T10:00:00", f"{out_date}T11:45:00", 1.75, 0, 16000),
    ])
    in_df = pd.DataFrame([
        _make_flight_row("in_bad_cheap", "Róma", "FCO", "Budapest", "BUD", f"{in_date}T06:00:00", f"{in_date}T07:45:00", 1.75, 0, 10000),
        _make_flight_row("in_ideal_pricier", "Róma", "FCO", "Budapest", "BUD", f"{in_date}T18:00:00", f"{in_date}T19:45:00", 1.75, 0, 16000),
    ])

    def fake_search(origin_name, destination_name, **kwargs):
        return out_df if origin_name == "Budapest" else in_df

    with patch("app.services.planner_service.scraper.get_kiwi_tokens", return_value={}), \
         patch("app.services.planner_service.scraper.search_flights_by_city_name_v2", side_effect=fake_search):
        schedule_focused = planner_service.search_and_rank_planner_flights(
            origin="Budapest",
            destination="Róma",
            date_mode="exact",
            exact_out_date=out_date,
            exact_in_date=in_date,
            preferred_out_time="10:00",
            preferred_in_time="18:00",
            flight_weights={"price": 5, "duration": 5, "stops": 5, "stay": 0, "schedule": 85},
        )

        price_focused = planner_service.search_and_rank_planner_flights(
            origin="Budapest",
            destination="Róma",
            date_mode="exact",
            exact_out_date=out_date,
            exact_in_date=in_date,
            preferred_out_time="10:00",
            preferred_in_time="18:00",
            flight_weights={"price": 85, "duration": 5, "stops": 5, "stay": 0, "schedule": 5},
        )

    assert len(schedule_focused) == 4
    assert schedule_focused[0]["out_id"] == "out_ideal_pricier"
    assert schedule_focused[0]["in_id"] == "in_ideal_pricier"

    # Also verify cache key isolation: changing flight_weights re-ranks properly
    assert len(price_focused) == 4
    assert price_focused[0]["out_id"] == "out_bad_cheap"
    assert price_focused[0]["in_id"] == "in_bad_cheap"


def test_scraper_receives_server_side_stopover_filters():
    out_date, in_date = _future_dates(34, 4)
    out_df = pd.DataFrame([
        _make_flight_row("out_direct", "Budapest", "BUD", "Varsó", "WAW", f"{out_date}T09:00:00", f"{out_date}T10:20:00", 1.33, 0, 22000),
    ])
    in_df = pd.DataFrame([
        _make_flight_row("in_direct", "Varsó", "WAW", "Budapest", "BUD", f"{in_date}T18:00:00", f"{in_date}T19:20:00", 1.33, 0, 22000),
    ])

    captured_calls = []

    def fake_search(origin_name, destination_name, **kwargs):
        captured_calls.append({"origin_name": origin_name, "destination_name": destination_name, **kwargs})
        return out_df if origin_name == "Budapest" else in_df

    with patch("app.services.planner_service.scraper.get_kiwi_tokens", return_value={}), \
         patch("app.services.planner_service.scraper.search_flights_by_city_name_v2", side_effect=fake_search):
        planner_service.search_and_rank_planner_flights(
            origin="Budapest",
            destination="Varsó",
            date_mode="exact",
            exact_out_date=out_date,
            exact_in_date=in_date,
            direct_only=True,
            max_stops=2,
        )

    assert len(captured_calls) == 2
    for call in captured_calls:
        assert call["direct_flights_only"] is True
        assert call["max_stopovers"] == 0

    captured_calls.clear()

    with patch("app.services.planner_service.scraper.get_kiwi_tokens", return_value={}), \
         patch("app.services.planner_service.scraper.search_flights_by_city_name_v2", side_effect=fake_search):
        planner_service.search_and_rank_planner_flights(
            origin="Budapest",
            destination="Varsó",
            date_mode="exact",
            exact_out_date=out_date,
            exact_in_date=in_date,
            direct_only=False,
            max_stops=1,
        )

    assert len(captured_calls) == 2
    for call in captured_calls:
        assert call["direct_flights_only"] is False
        assert call["max_stopovers"] == 1


def test_planner_flight_search_request_unified_aliases():
    from app.routers.planner import PlannerFlightSearchRequest as V1FlightReq, MasterPlannerIntake as V1Intake
    from app.api.v2.planner import PlannerFlightSearchRequest as V2FlightReq, MasterPlannerIntake as V2Intake

    for cls in (V1FlightReq, V2FlightReq):
        # Canonical field names
        req_canonical = cls(direct_only=True, max_stops=0, max_duration_h=4.0)
        assert req_canonical.direct_only is True
        assert req_canonical.max_stops == 0
        assert req_canonical.max_duration_h == 4.0

        # Intake-style alias field names
        req_alias = cls(flight_direct_only=True, flight_max_stops=0, max_flight_duration_h=4.0)
        assert req_alias.direct_only is True
        assert req_alias.max_stops == 0
        assert req_alias.max_duration_h == 4.0

    for intake_cls in (V1Intake, V2Intake):
        intake = intake_cls(
            out_time_min="07:00",
            out_time_max="12:00",
            in_time_min="16:00",
            in_time_max="22:00",
            preferred_out_time="09:00",
            preferred_in_time="19:00",
            flight_weights={"price": 40.0, "duration": 20.0, "stops": 15.0, "schedule": 15.0, "stay": 10.0},
        )
        assert intake.out_time_min == "07:00"
        assert intake.out_time_max == "12:00"
        assert intake.in_time_min == "16:00"
        assert intake.in_time_max == "22:00"
        assert intake.preferred_out_time == "09:00"
        assert intake.preferred_in_time == "19:00"
        assert intake.flight_weights["price"] == 40.0
