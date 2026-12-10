import json
from pathlib import Path

from app.services.door_to_door_logistics_service import DoorToDoorLogisticsService
from app.services.numbeo_service import (
    get_city_cost_and_safety,
    get_city_transit_and_taxi_rates,
)

REQUIRED_AIRPORTS = {
    "BUD", "WAW", "WMI", "KRK", "MXP", "LIN", "BGY", "FCO", "CIA",
    "BCN", "GRO", "MAD", "AGP", "VLC", "ALC", "SVQ", "LIS", "OPO",
    "FNC", "PRG", "VIE", "ATH", "JTR", "PFO", "LCA", "MLA", "CTA",
    "BRI", "NAP", "BLQ", "FLR", "VCE", "LHR", "LGW", "STN", "CDG",
    "ORY", "BVA", "AMS", "BER", "ZRH", "BRU", "CPH", "ARN", "OSL",
    "HEL", "DUB", "IST", "SAW", "DXB", "TIA", "SOF", "OTP", "BEG",
    "LJU", "SJJ",
}


def test_airports_json_contains_required_airports():
    airports_path = Path(__file__).resolve().parents[1] / "data" / "airports.json"
    assert airports_path.exists()
    data = json.loads(airports_path.read_text(encoding="utf-8"))
    assert len(data) >= 35
    assert REQUIRED_AIRPORTS.issubset(set(data.keys()))
    assert data["WMI"]["is_secondary"] is True
    assert data["WAW"]["is_secondary"] is False
    assert isinstance(data["WMI"]["lat"], float)
    assert isinstance(data["WMI"]["lon"], float)


def test_numbeo_transit_and_taxi_rates_explicit_vs_fallback():
    warsaw = get_city_transit_and_taxi_rates("Warsaw", "Poland")
    assert warsaw["is_taxi_estimated"] is False
    assert warsaw["transport_ticket_eur"] == 1.10
    assert warsaw["taxi_start_eur"] > 0
    assert warsaw["taxi_per_km_eur"] > 0
    assert warsaw["meal_inexpensive_eur"] > 0
    assert warsaw["meal_midrange_eur"] > 0
    assert warsaw["coffee_eur"] > 0

    for city in ["barcelona", "varsó", "milánó", "róma", "prága", "bécs", "lisszabon", "athén", "páfosz", "london", "párizs", "berlin", "budapest"]:
        res = get_city_transit_and_taxi_rates(city)
        assert res["is_taxi_estimated"] is False, f"Expected explicit taxi for {city}"

    fallback_city = get_city_transit_and_taxi_rates("Sofia", "Bulgaria", "europe_east")
    assert fallback_city["is_taxi_estimated"] is True
    assert fallback_city["taxi_start_eur"] > 0
    assert fallback_city["taxi_per_km_eur"] > 0

    # Regression check for get_city_cost_and_safety
    daily_eur, safety, breakdown = get_city_cost_and_safety("Warsaw", "Poland")
    assert daily_eur > 0
    assert safety > 0
    assert "profiles" in breakdown


def test_waw_vs_wmi_transfer_difference():
    service = DoorToDoorLogisticsService()
    hotel_lat, hotel_lon = 52.2297, 21.0122  # Central Warsaw

    waw = service.estimate_airport_transfer(
        airport_code="WAW",
        hotel_lat=hotel_lat,
        hotel_lon=hotel_lon,
        city_name="Warsaw",
        country="Poland",
        event_time_hhmm="14:00",
        prefer_public_transit=True,
        eur_huf_rate=400.0,
    )
    wmi = service.estimate_airport_transfer(
        airport_code="WMI",
        hotel_lat=hotel_lat,
        hotel_lon=hotel_lon,
        city_name="Warsaw",
        country="Poland",
        event_time_hhmm="14:00",
        prefer_public_transit=True,
        eur_huf_rate=400.0,
    )

    assert waw["mode"] == "transit"
    assert wmi["mode"] == "transit"
    assert wmi["distance_km"] > waw["distance_km"] * 2.5
    assert wmi["transit_time_min"] > waw["transit_time_min"]
    assert wmi["taxi_cost_huf"] > waw["taxi_cost_huf"]
    assert waw["transit_cost_huf"] == round(1.10 * 3.0 * 400.0)
    assert waw["cost_huf"] == waw["transit_cost_huf"]
    assert "Vonaljegy × 3 (reptéri zónajegy / expressz)" in waw["formula_explanation"]
    assert waw["is_estimated"] is True


def test_forced_night_taxi_rule_and_unknown_airport():
    service = DoorToDoorLogisticsService()
    hotel_lat, hotel_lon = 41.3874, 2.1686  # Central Barcelona

    early = service.estimate_airport_transfer(
        airport_code="BCN",
        hotel_lat=hotel_lat,
        hotel_lon=hotel_lon,
        city_name="Barcelona",
        country="Spain",
        event_time_hhmm="06:20",
        prefer_public_transit=True,
        eur_huf_rate=400.0,
    )
    assert early["mode"] == "forced_night_taxi"
    assert early["cost_huf"] == early["taxi_cost_huf"]
    assert early["is_estimated"] is True

    late = service.estimate_airport_transfer(
        airport_code="BCN",
        hotel_lat=hotel_lat,
        hotel_lon=hotel_lon,
        city_name="Barcelona",
        country="Spain",
        event_time_hhmm="23:30",
        prefer_public_transit=True,
        eur_huf_rate=400.0,
    )
    assert late["mode"] == "forced_night_taxi"
    assert late["cost_huf"] == late["taxi_cost_huf"]

    daytime_ok = service.estimate_airport_transfer(
        airport_code="BCN",
        hotel_lat=hotel_lat,
        hotel_lon=hotel_lon,
        city_name="Barcelona",
        country="Spain",
        event_time_hhmm="07:00",
        prefer_public_transit=True,
        eur_huf_rate=400.0,
    )
    assert daytime_ok["mode"] == "transit"

    unknown = service.estimate_airport_transfer(
        airport_code="XYZ",
        hotel_lat=hotel_lat,
        hotel_lon=hotel_lon,
        city_name="Barcelona",
        country="Spain",
        event_time_hhmm="12:00",
        prefer_public_transit=False,
        eur_huf_rate=400.0,
    )
    assert unknown["distance_km"] == 22.5
    assert unknown["mode"] == "taxi"
    assert unknown["cost_huf"] == unknown["taxi_cost_huf"]


def test_mixed_airline_baggage_calculation():
    service = DoorToDoorLogisticsService()

    no_bags = service.estimate_baggage_cost(
        cabin_bags=0, nights=4, is_mixed_airline=True, out_airline="Wizz Air", in_airline="Ryanair"
    )
    assert no_bags["cost_huf"] == 0
    assert no_bags["estimated_baggage_huf"] == 0
    assert no_bags["is_estimated"] is True

    single = service.estimate_baggage_cost(
        cabin_bags=1, nights=4, is_mixed_airline=False, out_airline="Wizz Air", in_airline="Wizz Air"
    )
    assert single["cost_huf"] == 17000
    assert single["is_estimated"] is True

    mixed = service.estimate_baggage_cost(
        cabin_bags=2, nights=5, is_mixed_airline=True, out_airline="Wizz Air", in_airline="Ryanair"
    )
    assert mixed["cost_huf"] == 34000
    assert mixed["estimated_baggage_huf"] == 34000
    assert "Wizz Air" in mixed["formula_explanation"]
    assert "Ryanair" in mixed["formula_explanation"]
    assert mixed["is_estimated"] is True
