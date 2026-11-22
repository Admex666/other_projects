from datetime import date, timedelta

from app.services.price_prediction_service import (
    PROVIDER_NAME,
    PricePredictionRequest,
    PricePredictionService,
)


def test_cohort_cheap_vs_expensive_same_date_differentiates():
    """Cheap vs expensive flights in the same cohort on the same date must diverge meaningfully (not flat 28%)."""
    svc = PricePredictionService()
    ref_date = date(2026, 9, 1)
    dep_date = (ref_date + timedelta(days=35)).strftime("%Y-%m-%d")  # 2026-10-06 (shoulder, 35 days out)

    flights = [
        {
            "out_dep_time": f"{dep_date}T06:30:00",
            "in_dep_time": "2026-10-10T20:00:00",
            "out_airline": "Ryanair",
            "in_airline": "Ryanair",
            "out_dep_airport": "BUD",
            "out_arr_airport": "BCN",
            "total_price_huf": 24000,
        },
        {
            "out_dep_time": f"{dep_date}T10:00:00",
            "in_dep_time": "2026-10-10T20:00:00",
            "out_airline": "Ryanair",
            "in_airline": "Ryanair",
            "out_dep_airport": "BUD",
            "out_arr_airport": "BCN",
            "total_price_huf": 34000,
        },
        {
            "out_dep_time": f"{dep_date}T14:00:00",
            "in_dep_time": "2026-10-10T20:00:00",
            "out_airline": "Ryanair",
            "in_airline": "Ryanair",
            "out_dep_airport": "BUD",
            "out_arr_airport": "BCN",
            "total_price_huf": 42000,
        },
        {
            "out_dep_time": f"{dep_date}T18:00:00",
            "in_dep_time": "2026-10-10T20:00:00",
            "out_airline": "Ryanair",
            "in_airline": "Ryanair",
            "out_dep_airport": "BUD",
            "out_arr_airport": "BCN",
            "total_price_huf": 56000,
        },
        {
            "out_dep_time": f"{dep_date}T21:00:00",
            "in_dep_time": "2026-10-10T20:00:00",
            "out_airline": "Ryanair",
            "in_airline": "Ryanair",
            "out_dep_airport": "BUD",
            "out_arr_airport": "BCN",
            "total_price_huf": 78000,
        },
    ]

    enriched = svc.enrich_flights_batch(flights, reference_date=ref_date)

    cheap_pred = enriched[0]["price_prediction"]
    mid_pred = enriched[2]["price_prediction"]
    expensive_pred = enriched[4]["price_prediction"]

    assert cheap_pred["price_position"] == "below_average"
    assert mid_pred["price_position"] == "average"
    assert expensive_pred["price_position"] == "above_average"

    # Must NOT be flat 28%, and expensive must have meaningfully higher drop_chance than cheap
    assert cheap_pred["price_drop_chance"] < mid_pred["price_drop_chance"] < expensive_pred["price_drop_chance"]
    assert expensive_pred["price_drop_chance"] - cheap_pred["price_drop_chance"] >= 20
    assert cheap_pred["recommendation"] == "BUY NOW"
    assert expensive_pred["recommendation"] == "WAIT"
    assert "átlag alatti" in cheap_pred["advice_summary"]
    assert "átlag feletti" in expensive_pred["advice_summary"]


def test_continuous_days_curve_no_flat_bucket():
    """Days inside the old 21-60 day window must vary smoothly instead of returning a constant 28%."""
    svc = PricePredictionService()
    ref_date = date(2026, 9, 1)

    chances = []
    for days in (22, 30, 38, 45, 58):
        dep = (ref_date + timedelta(days=days)).strftime("%Y-%m-%d")
        req = PricePredictionRequest(
            airline_code="FR",
            origin="BUD",
            destination="BCN",
            departure_date=dep,
            current_price=40000.0,
            currency="HUF",
        )
        res = svc.predict(req, reference_date=ref_date)
        chances.append(res.price_drop_chance)

    # Strictly increasing across the booking horizon (not flat 28%)
    assert chances == sorted(chances)
    assert len(set(chances)) >= 4


def test_peak_nye_vs_off_peak_seasonality():
    """Peak NYE (2026-12-28) vs off-peak (2027-02-10) at identical horizon must differ in season_type and drop_chance."""
    svc = PricePredictionService()

    nye_dep = date(2026, 12, 28)
    off_dep = date(2027, 2, 10)

    # Use identical 35-day booking horizon for both so only seasonality differs
    nye_ref = nye_dep - timedelta(days=35)
    off_ref = off_dep - timedelta(days=35)

    req_nye = PricePredictionRequest(
        airline_code="W6",
        origin="BUD",
        destination="FCO",
        departure_date=nye_dep.strftime("%Y-%m-%d"),
        current_price=45000.0,
        currency="HUF",
    )
    req_off = PricePredictionRequest(
        airline_code="W6",
        origin="BUD",
        destination="FCO",
        departure_date=off_dep.strftime("%Y-%m-%d"),
        current_price=45000.0,
        currency="HUF",
    )

    res_nye = svc.predict(req_nye, reference_date=nye_ref)
    res_off = svc.predict(req_off, reference_date=off_ref)

    assert res_nye.season_type == "peak"
    assert res_off.season_type == "off_peak"
    assert res_nye.price_drop_chance < res_off.price_drop_chance
    assert (res_off.price_drop_chance - res_nye.price_drop_chance) >= 15
    assert "szilveszteri" in res_nye.advice_summary or "csúcsszezon" in res_nye.advice_summary


def test_mixed_airlines_blending_and_flag():
    """Mixed airlines (Ryanair + Wizz Air) must blend both airline profiles and set is_mixed_airline=True."""
    svc = PricePredictionService()
    ref_date = date(2026, 9, 1)
    dep_date = (ref_date + timedelta(days=40)).strftime("%Y-%m-%d")

    blended = svc._blend_profiles("FR", "W6")
    fr = svc._get_profile("FR")
    w6 = svc._get_profile("W6")

    assert blended["is_mixed"] is True
    assert blended["sweet_spot_days"] == (
        round((fr["sweet_spot_days"][0] + w6["sweet_spot_days"][0]) / 2.0, 1),
        round((fr["sweet_spot_days"][1] + w6["sweet_spot_days"][1]) / 2.0, 1),
    )
    assert blended["late_surge_days"] == round((fr["late_surge_days"] + w6["late_surge_days"]) / 2.0, 1)
    assert blended["typical_discount_pct"] == round(
        (fr["typical_discount_pct"] + w6["typical_discount_pct"]) / 2.0, 4
    )

    flight = {
        "out_dep_time": f"{dep_date}T07:00:00",
        "in_dep_time": "2026-10-15T19:00:00",
        "out_airline": "Ryanair",
        "in_airline": "Wizz Air",
        "out_dep_airport": "BUD",
        "out_arr_airport": "MAD",
        "total_price_huf": 38000,
    }
    enriched = svc.enrich_flight_with_prediction(flight, reference_date=ref_date)

    assert enriched["is_mixed_airline"] is True
    assert enriched["airline_display"] == "Ryanair + Wizz Air"
    assert enriched["price_prediction"]["is_mixed_airline"] is True
    assert enriched["price_prediction"]["airline_display"] == "Ryanair + Wizz Air"
    assert "Ryanair + Wizz Air" in enriched["price_prediction"]["advice_summary"]


def test_adr004_honesty_policy_and_clamping():
    """ADR-004: is_estimated must be True, provider must not claim AirHint scraping, drop_chance clamped [5, 85]."""
    svc = PricePredictionService()
    ref_date = date(2026, 9, 1)

    # Extreme last-minute peak cheap flight -> should clamp >= 5
    flight_low = {
        "out_dep_time": "2026-12-26T08:00:00",
        "out_airline": "Ryanair",
        "in_airline": "Ryanair",
        "out_dep_airport": "BUD",
        "out_arr_airport": "LON",
        "total_price_huf": 15000,
    }
    # Extreme far-out off-peak expensive flight -> should clamp <= 85
    flight_high = {
        "out_dep_time": "2027-02-15T08:00:00",
        "out_airline": "Ryanair",
        "in_airline": "Ryanair",
        "out_dep_airport": "BUD",
        "out_arr_airport": "LON",
        "total_price_huf": 120000,
    }

    res_low = svc.enrich_flight_with_prediction(
        flight_low,
        cohort_prices=[15000, 40000, 80000],
        reference_date=date(2026, 12, 25),
    )["price_prediction"]

    res_high = svc.enrich_flight_with_prediction(
        flight_high,
        cohort_prices=[25000, 50000, 120000],
        reference_date=ref_date,
    )["price_prediction"]

    for pred in (res_low, res_high):
        assert pred["is_estimated"] is True
        assert pred["provider"] == PROVIDER_NAME
        assert "airhint" not in pred["provider"].lower()
        assert 5 <= pred["price_drop_chance"] <= 85

    # Also verify PricePredictionResult directly
    direct = svc.predict(
        PricePredictionRequest(
            airline_code="LH",
            origin="BUD",
            destination="FRA",
            departure_date="2026-10-20",
            current_price=65000.0,
            currency="HUF",
        ),
        reference_date=ref_date,
    )
    assert direct.is_estimated is True
    assert direct.provider == PROVIDER_NAME
    assert "airhint" not in direct.provider.lower()
    assert 5 <= direct.price_drop_chance <= 85
