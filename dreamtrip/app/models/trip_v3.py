"""
Canonical Pydantic v2 schemas for Optivoya V3 (TripSpecification & DoorToDoorTripPlan).
Shared across Preference, Supply, Scoring, Logistics, DayPlanner, and Ledger domains.
"""

from datetime import date
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, model_validator


# ---------------------------------------------------------------------------
# Input Contract: TripSpecification
# ---------------------------------------------------------------------------


class DateWindowSpec(BaseModel):
    mode: Literal["interval", "exact", "month"] = "interval"
    out_from: Optional[date] = None
    out_to: Optional[date] = None
    in_from: Optional[date] = None
    in_to: Optional[date] = None
    min_stay: int = Field(default=3, ge=1)
    max_stay: int = Field(default=7, ge=1)

    @model_validator(mode="after")
    def _validate_stay_bounds(self) -> "DateWindowSpec":
        if self.max_stay < self.min_stay:
            raise ValueError("max_stay must be >= min_stay")
        return self


class TravelersSpec(BaseModel):
    adults: int = Field(default=2, ge=1)
    children: int = Field(default=0, ge=0)
    cabin_bags: int = Field(default=0, ge=0)


class WeightsRaw(BaseModel):
    cost: float = Field(default=100.0, ge=0.0)
    weather: float = Field(default=60.0, ge=0.0)
    experience: float = Field(default=80.0, ge=0.0)
    comfort: float = Field(default=40.0, ge=0.0)

    def to_dict(self) -> Dict[str, float]:
        return {
            "cost": self.cost,
            "weather": self.weather,
            "experience": self.experience,
            "comfort": self.comfort,
        }


class ComfortCurves(BaseModel):
    target_temp_c: float = 18.0
    sigma_cold: float = Field(default=4.5, gt=0.0)
    sigma_hot: float = Field(default=7.5, gt=0.0)
    max_stops: int = Field(default=1, ge=0)
    layover_penalty_equiv_huf: float = Field(default=20000.0, ge=0.0)


class WtpThresholds(BaseModel):
    huf_per_hour_saved: float = Field(default=8000.0, ge=0.0)
    huf_per_km_center_night: float = Field(default=4000.0, ge=0.0)


class HardConstraints(BaseModel):
    direct_only: bool = False
    max_budget_per_person_huf: Optional[float] = Field(default=None, ge=0.0)
    out_time_min: str = "00:00"
    out_time_max: str = "23:59"
    in_time_min: str = "00:00"
    in_time_max: str = "23:59"
    hotel_min_rating: float = Field(default=0.0, ge=0.0, le=10.0)
    hotel_min_stars: int = Field(default=0, ge=0, le=5)


class LogisticsPreferences(BaseModel):
    day_start: str = "09:00"
    day_end: str = "20:30"
    lunch_window: str = "13:00-14:00"
    dinner_window: str = "19:30-21:00"
    max_walking_minutes: int = Field(default=30, ge=0)
    prefer_public_transit: bool = True


class TripSpecification(BaseModel):
    origin: str = "Budapest (BUD)"
    date_window: DateWindowSpec = Field(default_factory=DateWindowSpec)
    travelers: TravelersSpec = Field(default_factory=TravelersSpec)
    weights_raw: WeightsRaw = Field(default_factory=WeightsRaw)
    comfort_curves: ComfortCurves = Field(default_factory=ComfortCurves)
    wtp_thresholds: WtpThresholds = Field(default_factory=WtpThresholds)
    hard_constraints: HardConstraints = Field(default_factory=HardConstraints)
    logistics_preferences: LogisticsPreferences = Field(default_factory=LogisticsPreferences)
    vibe_focus: List[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Output Contract: DoorToDoorTripPlan
# ---------------------------------------------------------------------------


class DestinationSummary(BaseModel):
    city: str
    country: str
    match_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    winter_appeal: float = Field(default=0.0, ge=0.0)
    winter_badge: Optional[str] = None
    reasons: List[str] = Field(default_factory=list)


class FlightLegSpec(BaseModel):
    airline: str
    dep_airport: str
    arr_airport: str
    dep_time: str
    arr_time: str
    stops: int = Field(default=0, ge=0)


class FlightSummary(BaseModel):
    out_leg: FlightLegSpec
    in_leg: FlightLegSpec
    base_price_huf: float = Field(ge=0.0)
    estimated_baggage_huf: float = Field(default=0.0, ge=0.0)
    price_prediction: Dict[str, Any] = Field(default_factory=lambda: {"is_estimated": True})


class TransferEstimate(BaseModel):
    airport_code: str
    distance_km: float = Field(ge=0.0)
    mode: Literal["transit", "forced_night_taxi", "taxi"]
    transit_time_min: float = Field(ge=0.0)
    cost_huf: float = Field(ge=0.0)
    formula_explanation: str
    is_estimated: bool = True


class TransfersSummary(BaseModel):
    outbound_transfer: TransferEstimate
    inbound_transfer: TransferEstimate


class AccommodationSummary(BaseModel):
    name: str
    nights: int = Field(ge=1)
    total_price_huf: float = Field(ge=0.0)
    distance_to_center_km: float = Field(default=0.0, ge=0.0)
    rating: float = Field(default=0.0, ge=0.0, le=10.0)


class ItinerarySlot(BaseModel):
    start_time: str
    end_time: str
    title: str
    slot_type: str
    location_name: Optional[str] = None
    opening_hours_status: str = "[Ellenőrizetlen nyitvatartás]"
    cost_huf: float = Field(default=0.0, ge=0.0)
    is_estimated: bool = False
    formula_explanation: Optional[str] = None


class ItineraryDay(BaseModel):
    day_number: int = Field(ge=1)
    date_str: Optional[str] = None
    summary: str = ""
    slots: List[ItinerarySlot] = Field(default_factory=list)


class LedgerItem(BaseModel):
    category: str
    label: str
    amount_huf: float = Field(ge=0.0)
    is_estimated: bool = False
    price_badge: str = "[Valós ár]"
    formula_explanation: Optional[str] = None


class TripLedgerSummary(BaseModel):
    items: List[LedgerItem] = Field(default_factory=list)
    total_huf: float = Field(default=0.0, ge=0.0)
    per_person_huf: float = Field(default=0.0, ge=0.0)


class DoorToDoorTripPlan(BaseModel):
    destination: DestinationSummary
    flight: FlightSummary
    transfers: TransfersSummary
    accommodation: AccommodationSummary
    itinerary_days: List[ItineraryDay] = Field(default_factory=list)
    ledger: TripLedgerSummary = Field(default_factory=TripLedgerSummary)
