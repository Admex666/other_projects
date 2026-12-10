import json
from pathlib import Path
from typing import Any, Dict, Optional

from app.services.exchange_service import get_eur_huf_rate
from app.services.geo_experience_layer import calculate_haversine_distance_km
from app.services.numbeo_service import get_city_transit_and_taxi_rates

_AIRPORTS_PATH = Path(__file__).resolve().parents[2] / "data" / "airports.json"
_AIRPORTS_CACHE: Optional[Dict[str, Dict[str, Any]]] = None

UNKNOWN_AIRPORT_HAVERSINE_KM = 18.0
ROAD_DISTANCE_FACTOR = 1.25
ESTIMATED_CABIN_BAG_LEG_HUF = 8500


def _load_airports() -> Dict[str, Dict[str, Any]]:
    """Loads and caches airport coordinates from data/airports.json."""
    global _AIRPORTS_CACHE
    if _AIRPORTS_CACHE is None:
        if _AIRPORTS_PATH.exists():
            with _AIRPORTS_PATH.open("r", encoding="utf-8") as f:
                _AIRPORTS_CACHE = json.load(f)
        else:
            _AIRPORTS_CACHE = {}
    return _AIRPORTS_CACHE


def _is_night_or_early_morning(event_time_hhmm: Optional[str]) -> bool:
    """Returns True when event time is strictly before 07:00 or at/after 22:30."""
    if not event_time_hhmm:
        return False
    raw = event_time_hhmm.strip()
    if "T" in raw:
        raw = raw.split("T", 1)[1]
    parts = raw.split(":")
    if len(parts) < 2:
        return False
    try:
        hour = int(parts[0])
        minute = int(parts[1][:2])
    except ValueError:
        return False
    total_minutes = hour * 60 + minute
    return total_minutes < (7 * 60) or total_minutes >= (22 * 60 + 30)


class DoorToDoorLogisticsService:
    """Computes door-to-door airport transfers and mixed-airline baggage estimates."""

    def estimate_airport_transfer(
        self,
        airport_code: str,
        hotel_lat: float,
        hotel_lon: float,
        city_name: str,
        country: str = "",
        event_time_hhmm: Optional[str] = None,
        prefer_public_transit: bool = True,
        eur_huf_rate: Optional[float] = None,
    ) -> Dict[str, Any]:
        """
        Estimates airport-to-hotel transfer time, cost (HUF), and mode using
        real airport coordinates, Numbeo unit rates, and night-taxi rules.
        """
        code = (airport_code or "").strip().upper()
        airports = _load_airports()
        airport = airports.get(code)

        if airport:
            raw_km = calculate_haversine_distance_km(
                float(airport["lat"]),
                float(airport["lon"]),
                float(hotel_lat),
                float(hotel_lon),
            )
            airport_name = str(airport.get("name") or code)
        else:
            raw_km = UNKNOWN_AIRPORT_HAVERSINE_KM
            airport_name = code or "Ismeretlen reptér"

        distance_km = round(raw_km * ROAD_DISTANCE_FACTOR, 2)
        rate = float(eur_huf_rate) if eur_huf_rate is not None else float(get_eur_huf_rate())
        rates = get_city_transit_and_taxi_rates(city_name=city_name, country=country)

        public_transit_time_min = round(12 + (distance_km / 35.0) * 60)
        transit_cost_huf = round((rates["transport_ticket_eur"] * 3.0) * rate)

        taxi_time_min = round(8 + (distance_km / 42.0) * 60)
        taxi_cost_huf = round(
            (rates["taxi_start_eur"] + distance_km * rates["taxi_per_km_eur"]) * rate
        )

        forced_night = _is_night_or_early_morning(event_time_hhmm)
        if forced_night:
            mode = "forced_night_taxi"
            selected_time_min = taxi_time_min
            selected_cost_huf = taxi_cost_huf
            taxi_tag = "[Becsült: régiós taxi tarifa]" if rates["is_taxi_estimated"] else "[Becsült]"
            formula_explanation = (
                f"Éjszakai/kora reggeli taxi szabály ({event_time_hhmm} < 07:00 vagy >= 22:30): "
                f"({rates['taxi_start_eur']:.2f} € alap + {distance_km:.1f} km × "
                f"{rates['taxi_per_km_eur']:.2f} €/km) × {rate:.0f} Ft/€ {taxi_tag}"
            )
        elif prefer_public_transit:
            mode = "transit"
            selected_time_min = public_transit_time_min
            selected_cost_huf = transit_cost_huf
            formula_explanation = (
                f"Vonaljegy × 3 (reptéri zónajegy / expressz): "
                f"{rates['transport_ticket_eur']:.2f} € × 3 × {rate:.0f} Ft/€ [Becsült]"
            )
        else:
            mode = "taxi"
            selected_time_min = taxi_time_min
            selected_cost_huf = taxi_cost_huf
            taxi_tag = "[Becsült: régiós taxi tarifa]" if rates["is_taxi_estimated"] else "[Becsült]"
            formula_explanation = (
                f"Taxi becslés: ({rates['taxi_start_eur']:.2f} € alap + {distance_km:.1f} km × "
                f"{rates['taxi_per_km_eur']:.2f} €/km) × {rate:.0f} Ft/€ {taxi_tag}"
            )

        return {
            "airport_code": code,
            "airport_name": airport_name,
            "distance_km": distance_km,
            "mode": mode,
            "transit_time_min": selected_time_min,
            "cost_huf": selected_cost_huf,
            "transit_cost_huf": transit_cost_huf,
            "taxi_cost_huf": taxi_cost_huf,
            "formula_explanation": formula_explanation,
            "is_estimated": True,
        }

    def estimate_baggage_cost(
        self,
        cabin_bags: int,
        nights: int,
        is_mixed_airline: bool,
        out_airline: str = "",
        in_airline: str = "",
    ) -> Dict[str, Any]:
        """
        Estimates round-trip cabin baggage fees for low-cost and mixed-airline itineraries.
        """
        bags = max(0, int(cabin_bags))
        if bags == 0:
            return {
                "cabin_bags": 0,
                "nights": nights,
                "is_mixed_airline": is_mixed_airline,
                "cost_huf": 0,
                "estimated_baggage_huf": 0,
                "formula_explanation": "0 db kabinbőrönd (ingyenes kézipoggyász) = 0 Ft [Becsült]",
                "is_estimated": True,
            }

        total_huf = bags * 2 * ESTIMATED_CABIN_BAG_LEG_HUF
        if is_mixed_airline:
            out_label = out_airline.strip() or "odaút légitársaság"
            in_label = in_airline.strip() or "visszaút légitársaság"
            formula_explanation = (
                f"{bags} kabinbőrönd × 2 irány × {ESTIMATED_CABIN_BAG_LEG_HUF:,} Ft "
                f"(kombinált járat: {out_label} + {in_label} külön poggyászdíj) [Becsült]"
            ).replace(",", " ")
        else:
            airline_label = (out_airline or in_airline).strip() or "fapados légitársaság"
            formula_explanation = (
                f"{bags} kabinbőrönd × 2 irány × {ESTIMATED_CABIN_BAG_LEG_HUF:,} Ft "
                f"({airline_label}) [Becsült]"
            ).replace(",", " ")

        return {
            "cabin_bags": bags,
            "nights": nights,
            "is_mixed_airline": is_mixed_airline,
            "cost_huf": total_huf,
            "estimated_baggage_huf": total_huf,
            "formula_explanation": formula_explanation,
            "is_estimated": True,
        }
