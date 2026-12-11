from app.services.deep_pool_day_planner_service import (
    DeepPoolDayPlannerService,
    ESTIMATED_PRICE_LABEL,
    FREE_PRICE_LABEL,
    REAL_PRICE_LABEL,
    UNVERIFIED_HOURS_LABEL,
)


def _sample_trip_inputs(breakfast_included: bool = False, in_dep_time: str = "2027-01-02T17:30:00"):
    destination = {"city": "Barcelona", "country": "Spanyolország"}
    out_flight = {
        "airline": "Wizz Air",
        "dep_airport": "BUD",
        "arr_airport": "BCN",
        "out_dep_time": "2026-12-30T08:30:00",
        "out_arr_time": "2026-12-30T11:10:00",
        "stops": 0,
        "roundtrip_price_huf": 86000,
    }
    in_flight = {
        "airline": "Wizz Air",
        "dep_airport": "BCN",
        "arr_airport": "BUD",
        "in_dep_time": in_dep_time,
        "in_arr_time": "2027-01-02T20:15:00" if in_dep_time.startswith("2027-01-02T17") else "2027-01-02T12:15:00",
        "stops": 0,
    }
    accommodation = {
        "name": "Hotel El Raval Boutique",
        "total_price_huf": 144000,
        "breakfast": breakfast_included,
        "rating": 8.6,
    }
    outbound_transfer = {
        "airport_code": "BCN",
        "distance_km": 14.5,
        "mode": "transit",
        "transit_time_min": 37,
        "cost_huf": 3060,
        "formula_explanation": "2.55 EUR × 3 × 400 Ft/EUR",
    }
    inbound_transfer = {
        "airport_code": "BCN",
        "distance_km": 14.5,
        "mode": "transit",
        "transit_time_min": 37,
        "cost_huf": 3060,
        "formula_explanation": "2.55 EUR × 3 × 400 Ft/EUR",
    }
    baggage_estimate = {
        "estimated_cost_huf": 34000,
        "formula_explanation": "2 kabinbőrönd × 2 irány × 8 500 Ft",
    }
    live_events = [
        {
            "id": "ev_nye_bcn",
            "title": "Barcelona NYE Rooftop Party",
            "category": "party_nightlife",
            "start_datetime": "2026-12-31T22:00:00",
            "price_min": 35.0,
            "currency": "EUR",
            "source": "resident_advisor",
            "source_url": "https://ra.co/events/12345",
        },
        {
            "id": "ev_tapas_jan1",
            "title": "El Born New Year Tapas Walk",
            "category": "gastronomy",
            "start_datetime": "2027-01-01T19:30:00",
            "is_free": True,
            "source": "local_agenda",
            "source_url": "https://barcelona.cat/events/tapas",
        },
    ]
    evergreen_pois = [
        {
            "id": "poi_sagrada",
            "name": "Sagrada Família",
            "category": "landmark",
            "opening_hours": {"weekday_text": ["09:00-18:00"]},
        },
        {
            "id": "poi_gothic",
            "name": "Barri Gòtic",
            "category": "neighborhood",
            # Missing opening_hours -> must trigger ADR-004 [Ellenőrizetlen nyitvatartás]
        },
        {
            "id": "poi_guell",
            "name": "Park Güell",
            "category": "park",
            "opening_hours": {"periods": [{"open": "09:30", "close": "17:30"}]},
        },
        {
            "id": "poi_boqueria",
            "name": "Mercat de la Boqueria",
            "category": "market",
            "opening_hours": None,
        },
        {
            "id": "poi_barceloneta",
            "name": "Barceloneta sétány",
            "category": "beach",
        },
    ]
    numbeo_rates = {
        "meal_inexpensive_eur": 15.0,
        "meal_midrange_eur": 30.0,
        "coffee_eur": 2.2,
    }
    logistics_preferences = {
        "day_start": "09:30",
        "lunch_window": "13:30-14:30",
        "dinner_window": "20:00-21:30",
        "max_walking_minutes": 30,
    }
    return {
        "destination": destination,
        "out_flight": out_flight,
        "in_flight": in_flight,
        "accommodation": accommodation,
        "outbound_transfer": outbound_transfer,
        "inbound_transfer": inbound_transfer,
        "baggage_estimate": baggage_estimate,
        "live_events": live_events,
        "evergreen_pois": evergreen_pois,
        "numbeo_rates": numbeo_rates,
        "logistics_preferences": logistics_preferences,
    }


def test_4_day_door_to_door_itinerary_structure_and_no_poi_duplication():
    inputs = _sample_trip_inputs(breakfast_included=False, in_dep_time="2027-01-02T17:30:00")
    plan = DeepPoolDayPlannerService.build_door_to_door_plan(
        **inputs,
        adults=2,
        eur_huf_rate=400.0,
    )

    days = plan["itinerary_days"]
    assert len(days) == 4
    assert [d["date"] for d in days] == ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]

    # Day 1: takeoff -> outbound transfer -> check-in -> dinner
    day1_types = [s["slot_type"] for s in days[0]["slots"]]
    assert day1_types == ["flight_outbound", "transfer_outbound", "check_in", "dinner"]
    transfer_slot = days[0]["slots"][1]
    assert transfer_slot["transit_time_min"] == 37
    assert transfer_slot["mode"] == "transit"
    assert transfer_slot["cost_huf"] == 3060
    assert "formula_explanation" in transfer_slot

    # Middle Day 2 (2026-12-31): respects custom windows and schedules Dec 31 NYE party
    day2_slots = days[1]["slots"]
    day2_types = [s["slot_type"] for s in day2_slots]
    assert "breakfast" in day2_types
    assert "poi_morning" in day2_types
    assert "lunch" in day2_types
    assert "poi_afternoon" in day2_types
    assert "dinner" in day2_types
    assert "live_event" in day2_types

    lunch_slot = next(s for s in day2_slots if s["slot_type"] == "lunch")
    assert lunch_slot["time"] == "13:30-14:30" or lunch_slot["time"] == "13:30 - 14:30"
    dinner_slot = next(s for s in day2_slots if s["slot_type"] == "dinner")
    assert dinner_slot["time"] == "20:00 - 21:30"

    nye_slot = next(s for s in day2_slots if s["slot_type"] == "live_event")
    assert nye_slot["event_id"] == "ev_nye_bcn"
    assert nye_slot["cost_huf"] == 28000  # 35 EUR * 2 adults * 400
    assert nye_slot["price_label"] == REAL_PRICE_LABEL

    # Middle Day 3 (2027-01-01): schedules Jan 1 free event
    day3_nye = [s for s in days[2]["slots"] if s["slot_type"] == "live_event"]
    assert len(day3_nye) == 1
    assert day3_nye[0]["event_id"] == "ev_tapas_jan1"
    assert day3_nye[0]["cost_huf"] == 0
    assert day3_nye[0]["price_label"] == FREE_PRICE_LABEL

    # Last Day (2027-01-02, afternoon flight 17:30): breakfast -> check_out -> poi_morning -> transfer_inbound -> flight_inbound
    day4_types = [s["slot_type"] for s in days[3]["slots"]]
    assert day4_types == ["breakfast", "check_out", "poi_morning", "transfer_inbound", "flight_inbound"]

    # No duplicate POIs across all days
    poi_ids = [
        s["poi_id"]
        for d in days
        for s in d["slots"]
        if s.get("poi_id") is not None
    ]
    assert len(poi_ids) == len(set(poi_ids))
    assert len(poi_ids) == 5


def test_last_day_morning_flight_skips_morning_poi():
    inputs = _sample_trip_inputs(breakfast_included=True, in_dep_time="2027-01-02T09:30:00")
    plan = DeepPoolDayPlannerService.build_door_to_door_plan(
        **inputs,
        adults=2,
        eur_huf_rate=400.0,
    )
    day4_types = [s["slot_type"] for s in plan["itinerary_days"][3]["slots"]]
    assert "poi_morning" not in day4_types
    assert day4_types == ["breakfast", "check_out", "transfer_inbound", "flight_inbound"]

    # Breakfast included -> 0 Ft
    breakfast_slot = plan["itinerary_days"][1]["slots"][0]
    assert breakfast_slot["cost_huf"] == 0


def test_adr004_unverified_opening_hours_honesty():
    inputs = _sample_trip_inputs()
    plan = DeepPoolDayPlannerService.build_door_to_door_plan(**inputs, adults=2, eur_huf_rate=400.0)

    poi_slots = [
        s
        for d in plan["itinerary_days"]
        for s in d["slots"]
        if s["slot_type"] in ("poi_morning", "poi_afternoon")
    ]
    by_id = {s["poi_id"]: s for s in poi_slots}
    assert by_id["poi_sagrada"]["opening_hours_status"] == "[Nyitva / Ellenőrzött]"
    assert by_id["poi_guell"]["opening_hours_status"] == "[Nyitva / Ellenőrzött]"
    assert by_id["poi_gothic"]["opening_hours_status"] == UNVERIFIED_HOURS_LABEL
    assert by_id["poi_boqueria"]["opening_hours_status"] == UNVERIFIED_HOURS_LABEL
    assert by_id["poi_barceloneta"]["opening_hours_status"] == UNVERIFIED_HOURS_LABEL


def test_trip_ledger_real_vs_estimated_and_per_person_math():
    inputs = _sample_trip_inputs(breakfast_included=False, in_dep_time="2027-01-02T17:30:00")
    plan = DeepPoolDayPlannerService.build_door_to_door_plan(
        **inputs,
        adults=2,
        eur_huf_rate=400.0,
    )

    ledger = plan["ledger"]
    summary = plan["summary"]
    by_key = {item["key"]: item for item in ledger}

    # Real price items: Repjegy (86000) + Szállás (144000) + NYE Event (28000) = 258000
    assert by_key["flight"]["price_label"] == REAL_PRICE_LABEL
    assert by_key["flight"]["amount_huf"] == 86000
    assert by_key["accommodation"]["price_label"] == REAL_PRICE_LABEL
    assert by_key["accommodation"]["amount_huf"] == 144000
    assert by_key["events_real"]["price_label"] == REAL_PRICE_LABEL
    assert by_key["events_real"]["amount_huf"] == 28000

    # Estimated price items: Poggyász (34000) + Transfer (6120) + Meals
    # Meals: 3 breakfasts * (2.2*2.5*2*400 = 4400) = 13200
    #        2 lunches * (15*2*400 = 12000) = 24000
    #        3 dinners * (30*2*400 = 24000) = 72000
    #        Total meals = 109200
    assert by_key["baggage"]["price_label"] == ESTIMATED_PRICE_LABEL
    assert by_key["baggage"]["amount_huf"] == 34000
    assert by_key["transfer"]["price_label"] == ESTIMATED_PRICE_LABEL
    assert by_key["transfer"]["amount_huf"] == 6120
    assert by_key["meals"]["price_label"] == ESTIMATED_PRICE_LABEL
    assert by_key["meals"]["amount_huf"] == 109200

    assert summary["real_total_huf"] == 258000
    assert summary["estimated_total_huf"] == 34000 + 6120 + 109200
    assert summary["total_huf"] == summary["real_total_huf"] + summary["estimated_total_huf"]
    assert summary["per_person_huf"] == round(summary["total_huf"] / 2)


def test_trip_ledger_accepts_price_total_huf_for_accommodation():
    inputs = _sample_trip_inputs()
    inputs["accommodation"] = {"name": "Test Stay", "price_total_huf": 190519, "nights": 6}
    plan = DeepPoolDayPlannerService.build_door_to_door_plan(
        **inputs,
        adults=2,
        eur_huf_rate=400.0,
    )

    by_key = {item["key"]: item for item in plan["ledger"]}
    assert by_key["accommodation"]["amount_huf"] == 190519
    assert by_key["accommodation"]["price_label"] == REAL_PRICE_LABEL
    assert plan["summary"]["total_huf"] == sum(item["amount_huf"] for item in plan["ledger"])


def test_ledger_and_meal_slots_include_structured_breakdown():
    for bf_included in (False, True):
        inputs = _sample_trip_inputs(breakfast_included=bf_included, in_dep_time="2027-01-02T17:30:00")
        plan = DeepPoolDayPlannerService.build_door_to_door_plan(
            **inputs,
            adults=2,
            eur_huf_rate=400.0,
        )

        # Every ledger item has a structured breakdown list whose amounts sum to item["amount_huf"]
        for item in plan["ledger"]:
            assert isinstance(item.get("breakdown"), list)
            assert len(item["breakdown"]) > 0
            assert sum(b["amount_huf"] for b in item["breakdown"]) == item["amount_huf"]
            for b in item["breakdown"]:
                assert isinstance(b["label"], str) and b["label"]
                assert isinstance(b["amount_huf"], int)

        meals_item = next(item for item in plan["ledger"] if item["key"] == "meals")
        assert len(meals_item["breakdown"]) == 3
        meals_total = meals_item["amount_huf"]
        assert sum(b["amount_huf"] for b in meals_item["breakdown"]) == meals_total

        # Meal slots in itinerary_days also have structured breakdown summing to slot cost and meals_total
        meal_slots = [
            s
            for d in plan["itinerary_days"]
            for s in d["slots"]
            if s["slot_type"] in ("breakfast", "lunch", "dinner")
        ]
        assert len(meal_slots) > 0
        slot_breakdown_sum = 0
        for s in meal_slots:
            assert isinstance(s.get("breakdown"), list)
            assert len(s["breakdown"]) == 1
            assert s["breakdown"][0]["amount_huf"] == s["cost_huf"]
            slot_breakdown_sum += sum(b["amount_huf"] for b in s["breakdown"])
            if s["slot_type"] == "breakfast" and bf_included:
                assert "(szállásban)" in s["breakdown"][0]["label"]
                assert s["breakdown"][0]["amount_huf"] == 0
            else:
                assert "detail" in s["breakdown"][0]

        assert slot_breakdown_sum == meals_total
