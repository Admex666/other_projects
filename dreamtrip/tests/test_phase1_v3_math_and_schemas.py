"""
Unit tests for Optivoya V3 Phase 1:
- Canonical Pydantic v2 schemas (TripSpecification, DoorToDoorTripPlan)
- Free-weight normalization
- Asymmetric climate comfort curve + ColdPenalty
- Pure PROMETHEE II WTP threshold calibration
- Stage 1 candidate pruning
"""

import math
import pytest
from pydantic import ValidationError

from app.models.trip_v3 import (
    AccommodationSummary,
    ComfortCurves,
    DateWindowSpec,
    DestinationSummary,
    DoorToDoorTripPlan,
    FlightLegSpec,
    FlightSummary,
    HardConstraints,
    ItineraryDay,
    ItinerarySlot,
    LedgerItem,
    LogisticsPreferences,
    TransferEstimate,
    TransfersSummary,
    TravelersSpec,
    TripLedgerSummary,
    TripSpecification,
    WeightsRaw,
    WtpThresholds,
)
from app.services.destination_matching_service import DestinationMatchingService
from app.services.preference_math_service import (
    calculate_asymmetric_climate_score,
    calibrate_promethee_thresholds_from_wtp,
    normalize_free_weights,
)


# ---------------------------------------------------------------------------
# Schema Validation Tests
# ---------------------------------------------------------------------------


def test_trip_specification_defaults_and_full_payload():
    default_spec = TripSpecification()
    assert default_spec.origin == "Budapest (BUD)"
    assert default_spec.weights_raw.cost == 100.0
    assert default_spec.comfort_curves.target_temp_c == 18.0

    payload = {
        "origin": "Budapest (BUD)",
        "date_window": {
            "mode": "interval",
            "out_from": "2026-12-28",
            "out_to": "2026-12-29",
            "in_from": "2027-01-02",
            "in_to": "2027-01-03",
            "min_stay": 4,
            "max_stay": 6,
        },
        "travelers": {"adults": 2, "children": 0, "cabin_bags": 2},
        "weights_raw": {"cost": 300, "weather": 100, "experience": 50, "comfort": 50},
        "comfort_curves": {
            "target_temp_c": 18.0,
            "sigma_cold": 4.5,
            "sigma_hot": 7.5,
            "max_stops": 1,
            "layover_penalty_equiv_huf": 20000,
        },
        "wtp_thresholds": {"huf_per_hour_saved": 8000, "huf_per_km_center_night": 4000},
        "hard_constraints": {
            "direct_only": False,
            "max_budget_per_person_huf": 220000,
            "out_time_min": "06:00",
            "out_time_max": "14:00",
            "in_time_min": "12:00",
            "in_time_max": "23:59",
            "hotel_min_rating": 7.5,
            "hotel_min_stars": 3,
        },
        "logistics_preferences": {
            "day_start": "09:00",
            "day_end": "20:30",
            "lunch_window": "13:00-14:00",
            "dinner_window": "19:30-21:00",
            "max_walking_minutes": 30,
            "prefer_public_transit": True,
        },
        "vibe_focus": ["warm_winter", "gastronomy", "nightlife"],
    }
    spec = TripSpecification.model_validate(payload)
    assert spec.date_window.min_stay == 4
    assert spec.hard_constraints.max_budget_per_person_huf == 220000
    assert spec.vibe_focus == ["warm_winter", "gastronomy", "nightlife"]


def test_trip_specification_rejects_invalid_stay_and_negative_weight():
    with pytest.raises(ValidationError):
        DateWindowSpec(min_stay=6, max_stay=4)

    with pytest.raises(ValidationError):
        WeightsRaw(cost=-10, weather=50, experience=50, comfort=50)


def test_door_to_door_trip_plan_validation():
    plan = DoorToDoorTripPlan(
        destination=DestinationSummary(
            city="Valencia",
            country="Spain",
            match_pct=91.5,
            winter_appeal=0.88,
            winter_badge="Warm Winter",
            reasons=["Mild winter sun", "Direct flight"],
        ),
        flight=FlightSummary(
            out_leg=FlightLegSpec(
                airline="Wizz Air",
                dep_airport="BUD",
                arr_airport="VLC",
                dep_time="2026-12-28T07:15:00",
                arr_time="2026-12-28T10:05:00",
                stops=0,
            ),
            in_leg=FlightLegSpec(
                airline="Wizz Air",
                dep_airport="VLC",
                arr_airport="BUD",
                dep_time="2027-01-02T19:00:00",
                arr_time="2027-01-02T21:50:00",
                stops=0,
            ),
            base_price_huf=78000.0,
            estimated_baggage_huf=17000.0,
        ),
        transfers=TransfersSummary(
            outbound_transfer=TransferEstimate(
                airport_code="VLC",
                distance_km=9.5,
                mode="transit",
                transit_time_min=28.3,
                cost_huf=1800.0,
                formula_explanation="Numbeo ticket * 3.0",
                is_estimated=True,
            ),
            inbound_transfer=TransferEstimate(
                airport_code="VLC",
                distance_km=9.5,
                mode="transit",
                transit_time_min=28.3,
                cost_huf=1800.0,
                formula_explanation="Numbeo ticket * 3.0",
                is_estimated=True,
            ),
        ),
        accommodation=AccommodationSummary(
            name="Hotel Valencia Center",
            nights=5,
            total_price_huf=165000.0,
            distance_to_center_km=1.2,
            rating=8.7,
        ),
        itinerary_days=[
            ItineraryDay(
                day_number=1,
                date_str="2026-12-28",
                summary="Arrival & Old Town",
                slots=[
                    ItinerarySlot(
                        start_time="11:30",
                        end_time="13:00",
                        title="Check-in & Tapas",
                        slot_type="meal",
                        opening_hours_status="[Ellenőrizetlen nyitvatartás]",
                        cost_huf=6500.0,
                        is_estimated=True,
                    )
                ],
            )
        ],
        ledger=TripLedgerSummary(
            items=[
                LedgerItem(
                    category="flight",
                    label="Base Flight",
                    amount_huf=78000.0,
                    is_estimated=False,
                    price_badge="[Valós ár]",
                ),
                LedgerItem(
                    category="baggage",
                    label="Cabin Bags",
                    amount_huf=17000.0,
                    is_estimated=True,
                    price_badge="[Becsült]",
                ),
            ],
            total_huf=263600.0,
            per_person_huf=131800.0,
        ),
    )
    assert plan.destination.city == "Valencia"
    assert plan.transfers.outbound_transfer.mode == "transit"
    assert len(plan.ledger.items) == 2


# ---------------------------------------------------------------------------
# Free-Weight Normalization Tests
# ---------------------------------------------------------------------------


def test_normalize_free_weights_arbitrary_values():
    norm = normalize_free_weights({"cost": 300, "weather": 100, "experience": 50, "comfort": 50})
    assert pytest.approx(sum(norm.values()), rel=1e-9) == 1.0
    assert pytest.approx(norm["cost"]) == 0.6
    assert pytest.approx(norm["weather"]) == 0.2
    assert pytest.approx(norm["experience"]) == 0.1
    assert pytest.approx(norm["comfort"]) == 0.1


def test_normalize_free_weights_all_zero_fallback():
    norm = normalize_free_weights({"cost": 0, "weather": 0, "experience": 0, "comfort": 0})
    assert pytest.approx(sum(norm.values()), rel=1e-9) == 1.0
    for v in norm.values():
        assert pytest.approx(v) == 0.25


def test_normalize_free_weights_negative_raises():
    with pytest.raises(ValueError):
        normalize_free_weights({"cost": 100, "weather": -1})


# ---------------------------------------------------------------------------
# Asymmetric Climate Curve Tests
# ---------------------------------------------------------------------------


def test_asymmetric_climate_score_warmer_beats_colder():
    target = 18.0
    score_target = calculate_asymmetric_climate_score(18.0, target_temp_c=target)
    score_22 = calculate_asymmetric_climate_score(22.0, target_temp_c=target)
    score_14 = calculate_asymmetric_climate_score(14.0, target_temp_c=target)

    assert score_target == 1.0
    assert score_22 > score_14


def test_asymmetric_climate_score_cold_penalty_at_2c():
    score_2c = calculate_asymmetric_climate_score(2.0, target_temp_c=18.0)
    # Without ColdPenalty, exp(-16^2 / (2 * 4.5^2))
    raw_gauss = math.exp(-((2.0 - 18.0) ** 2) / (2.0 * (4.5 ** 2)))
    expected_penalty = max(0.35, 1.0 - 0.065 * (8.0 - 2.0))
    assert expected_penalty == pytest.approx(0.61)
    assert score_2c == round(raw_gauss * expected_penalty, 4)
    assert score_2c < round(raw_gauss, 4)


# ---------------------------------------------------------------------------
# Pure PROMETHEE II WTP Calibration Tests
# ---------------------------------------------------------------------------


def test_calibrate_promethee_thresholds_from_wtp():
    low_wtp = calibrate_promethee_thresholds_from_wtp(wtp_huf_per_hour=4000.0, wtp_huf_per_km_night=2000.0)
    high_wtp = calibrate_promethee_thresholds_from_wtp(wtp_huf_per_hour=16000.0, wtp_huf_per_km_night=8000.0)

    assert set(low_wtp.keys()) >= {"price", "duration"}
    for key in ("price", "duration"):
        assert 0.0 <= low_wtp[key]["q"] < low_wtp[key]["p"]
        assert 0.0 <= high_wtp[key]["q"] < high_wtp[key]["p"]

    # Higher WTP/hour -> wider price threshold (less price sensitive), tighter duration threshold
    assert high_wtp["price"]["p"] > low_wtp["price"]["p"]
    assert high_wtp["duration"]["p"] < low_wtp["duration"]["p"]


# ---------------------------------------------------------------------------
# Two-Stage Pruning Tests
# ---------------------------------------------------------------------------


def test_prune_candidates_stage1_top_n_and_hard_constraints():
    candidates = [
        {"city": f"City{i}", "stage1_score": float(i), "stops": 0 if i % 2 == 0 else 1, "estimated_total_huf": 100000 + i * 10000}
        for i in range(1, 16)
    ]

    top, remaining = DestinationMatchingService.prune_candidates_stage1(
        candidates, max_candidates=10, direct_only=False, max_budget_per_person_huf=None
    )
    assert len(top) == 10
    assert len(remaining) == 5
    assert top[0]["city"] == "City15"
    assert top[-1]["city"] == "City6"

    # Direct-only + budget cap
    top_strict, rem_strict = DestinationMatchingService.prune_candidates_stage1(
        candidates, max_candidates=5, direct_only=True, max_budget_per_person_huf=200000.0
    )
    assert all(c["stops"] == 0 for c in top_strict + rem_strict)
    assert all(c["estimated_total_huf"] <= 200000.0 for c in top_strict + rem_strict)
    assert len(top_strict) <= 5
