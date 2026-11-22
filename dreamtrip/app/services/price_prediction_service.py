"""
Flight Price Prediction Service (Yield-Curve Model)
Optivoya (Dreamtrip) AI Travel Platform

Provides flight price trend estimation and buy/wait recommendations using a
continuous, price-aware, seasonality-aware internal airline yield-curve model.
Follows ADR-004 (Honest Scraping and Transparent Failure Policy): all outputs
explicitly declare themselves as yield-model estimates rather than live
scraped external price predictions.
"""

from typing import Dict, Any, Optional, List, Tuple
from pydantic import BaseModel, Field
from datetime import date, datetime, timedelta
import logging

logger = logging.getLogger(__name__)

PROVIDER_NAME = "Ártrend becslés (Yield modell)"

_VOLATILITY_SCORE = {
    "high": 1.0,
    "medium": 0.5,
    "low": 0.0,
}

_PRICE_POSITION_LABELS_HU = {
    "below_average": "átlag alatti (kedvező)",
    "average": "átlagos",
    "above_average": "átlag feletti (magas)",
}


def _easter_sunday(year: int) -> date:
    """Computes Gregorian Easter Sunday using the Anonymous Gregorian algorithm."""
    a = year % 19
    b = year // 100
    c = year % 100
    d = b // 4
    e = b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i = c // 4
    k = c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = ((h + l - 7 * m + 114) % 31) + 1
    return date(year, month, day)


def _percentile(sorted_values: List[float], q: float) -> float:
    """Linearly interpolated percentile for a non-empty sorted list (q in [0, 1])."""
    n = len(sorted_values)
    if n == 1:
        return sorted_values[0]
    pos = q * (n - 1)
    lo = int(pos)
    hi = min(lo + 1, n - 1)
    frac = pos - lo
    return sorted_values[lo] + frac * (sorted_values[hi] - sorted_values[lo])


class PricePredictionRequest(BaseModel):
    airline_code: str = Field(..., description="2-letter IATA airline code, e.g., 'FR', 'W6', 'U2'")
    inbound_airline_code: Optional[str] = Field(
        None, description="Optional 2-letter IATA code for inbound leg when flying mixed airlines"
    )
    origin: str = Field(..., description="3-letter IATA origin airport code, e.g., 'BUD'")
    destination: str = Field(..., description="3-letter IATA destination airport code, e.g., 'BCN'")
    departure_date: str = Field(..., description="Departure date in YYYY-MM-DD format")
    return_date: Optional[str] = Field(None, description="Return date in YYYY-MM-DD format (optional)")
    current_price: float = Field(..., description="Current flight price")
    currency: str = Field("EUR", description="Price currency, e.g., 'EUR', 'HUF'")
    cabin_class: str = Field("economy", description="Cabin class: economy, premium_economy, business")
    passengers: int = Field(1, description="Number of passengers")


class PricePredictionResult(BaseModel):
    airline_code: str
    route: str
    departure_date: str
    current_price: float
    currency: str
    recommendation: str = Field(..., description="'BUY NOW' or 'WAIT'")
    confidence: float = Field(..., description="Model confidence in % (0-100)")
    advice_summary: str = Field(..., description="Short Hungarian explanation for the user")
    price_drop_chance: int = Field(..., description="Estimated probability of price dropping (%, clamped 5-85)")
    estimated_saving: Optional[float] = Field(None, description="Estimated saving if price drops")
    price_range_min: Optional[float] = Field(None, description="Expected or observed minimum fare for route")
    price_range_max: Optional[float] = Field(None, description="Expected or observed maximum fare for route")
    provider: str = Field(PROVIDER_NAME, description="Transparent model provider label (ADR-004)")
    is_estimated: bool = Field(True, description="True when derived from internal yield curve model (ADR-004)")
    price_position: str = Field(
        "average", description="Cohort price position: 'below_average', 'average', or 'above_average'"
    )
    season_type: str = Field("shoulder", description="Travel season classification: 'peak', 'off_peak', or 'shoulder'")
    hints: List[str] = Field(default_factory=list, description="Tactical advice items")


class PricePredictionService:
    """
    Price Prediction and Booking Recommendation Engine.
    Uses a continuous yield-curve model calibrated by airline profile,
    booking horizon, seasonality, and cohort market price position.
    """

    AIRLINE_YIELD_PROFILES: Dict[str, Dict[str, Any]] = {
        "FR": {  # Ryanair
            "name": "Ryanair",
            "code": "FR",
            "sweet_spot_days": (45, 21),  # Prices usually lowest 3-6 weeks before departure
            "late_surge_days": 14,         # Steep price surge starts 14 days out
            "volatility": "high",
            "typical_discount_pct": 0.22,
        },
        "W6": {  # Wizz Air
            "name": "Wizz Air",
            "code": "W6",
            "sweet_spot_days": (60, 28),
            "late_surge_days": 14,
            "volatility": "high",
            "typical_discount_pct": 0.20,
        },
        "U2": {  # EasyJet
            "name": "easyJet",
            "code": "U2",
            "sweet_spot_days": (75, 30),
            "late_surge_days": 21,
            "volatility": "medium",
            "typical_discount_pct": 0.15,
        },
        "LH": {  # Lufthansa
            "name": "Lufthansa",
            "code": "LH",
            "sweet_spot_days": (90, 35),
            "late_surge_days": 21,
            "volatility": "low",
            "typical_discount_pct": 0.12,
        },
        "LO": {  # LOT Polish Airlines
            "name": "LOT Polish Airlines",
            "code": "LO",
            "sweet_spot_days": (70, 25),
            "late_surge_days": 18,
            "volatility": "low",
            "typical_discount_pct": 0.12,
        },
    }

    @staticmethod
    def detect_airline_code(name_or_code: str) -> str:
        """Helper to deduce 2-letter IATA code from string like 'Ryanair', 'Wizz Air', 'FR'."""
        if not name_or_code:
            return "FR"
        val = str(name_or_code).strip().upper()
        if "RYANAIR" in val or val == "FR":
            return "FR"
        if "WIZZ" in val or val == "W6":
            return "W6"
        if "EASYJET" in val or val == "U2":
            return "U2"
        if "LUFTHANSA" in val or val == "LH":
            return "LH"
        if "LOT" in val or val == "LO":
            return "LO"
        if len(val) == 2 and val.isalpha():
            return val
        return "FR"

    def _get_profile(self, airline_code: str) -> Dict[str, Any]:
        code = (airline_code or "FR").strip().upper()
        profile = self.AIRLINE_YIELD_PROFILES.get(code)
        if profile:
            return dict(profile)
        return {
            "name": code,
            "code": code,
            "sweet_spot_days": (50, 25),
            "late_surge_days": 14,
            "volatility": "medium",
            "typical_discount_pct": 0.18,
        }

    def _blend_profiles(self, out_code: str, in_code: Optional[str] = None) -> Dict[str, Any]:
        """Returns single airline profile or averages outbound + inbound profiles for mixed-airline trips."""
        p_out = self._get_profile(out_code)
        out_vol = _VOLATILITY_SCORE.get(p_out.get("volatility", "medium"), 0.5)

        if not in_code or in_code.strip().upper() == p_out["code"]:
            blended = dict(p_out)
            blended["volatility_score"] = out_vol
            blended["is_mixed"] = False
            return blended

        p_in = self._get_profile(in_code)
        in_vol = _VOLATILITY_SCORE.get(p_in.get("volatility", "medium"), 0.5)

        sweet_max = round((p_out["sweet_spot_days"][0] + p_in["sweet_spot_days"][0]) / 2.0, 1)
        sweet_min = round((p_out["sweet_spot_days"][1] + p_in["sweet_spot_days"][1]) / 2.0, 1)
        late_surge = round((p_out["late_surge_days"] + p_in["late_surge_days"]) / 2.0, 1)
        discount_pct = round((p_out["typical_discount_pct"] + p_in["typical_discount_pct"]) / 2.0, 4)
        vol_score = (out_vol + in_vol) / 2.0

        if vol_score >= 0.75:
            vol_label = "high"
        elif vol_score <= 0.25:
            vol_label = "low"
        else:
            vol_label = "medium"

        return {
            "name": f"{p_out['name']} + {p_in['name']}",
            "code": f"{p_out['code']}+{p_in['code']}",
            "sweet_spot_days": (sweet_max, sweet_min),
            "late_surge_days": late_surge,
            "volatility": vol_label,
            "volatility_score": vol_score,
            "typical_discount_pct": discount_pct,
            "is_mixed": True,
        }

    @staticmethod
    def _parse_date(date_str: Optional[str]) -> Optional[date]:
        if not date_str:
            return None
        clean = str(date_str).strip().split("T")[0].split(" ")[0]
        try:
            return datetime.strptime(clean, "%Y-%m-%d").date()
        except Exception:
            return None

    @classmethod
    def _classify_single_date_season(cls, dt: date) -> Tuple[str, str, float]:
        """Classifies a single travel date into peak, off_peak, or shoulder."""
        month, day = dt.month, dt.day

        # Christmas / New Year peak: Dec 20 – Jan 6
        if (month == 12 and day >= 20) or (month == 1 and day <= 6):
            return ("peak", "ünnepi / szilveszteri csúcsszezon", -14.0)

        # Summer peak: Jul 1 – Aug 31
        if month in (7, 8):
            return ("peak", "nyári csúcsszezon", -12.0)

        # Easter window (+/- 5 days around Easter Sunday) or mid-April
        easter = _easter_sunday(dt.year)
        if (easter - timedelta(days=5)) <= dt <= (easter + timedelta(days=5)) or (month == 4 and 10 <= day <= 20):
            return ("peak", "húsvéti / tavaszi csúcsszezon", -11.0)

        # Off-peak: Nov (all of Nov, excluding late Dec) and Jan 10 – Feb 28/29
        if month == 11 or (month == 1 and day >= 10) or month == 2:
            return ("off_peak", "őszi-téli holtszezon", 6.5)

        return ("shoulder", "átmeneti (shoulder) szezon", 0.0)

    @classmethod
    def _detect_season(
        cls, departure_date: Optional[date], return_date: Optional[date] = None
    ) -> Tuple[str, str, float]:
        """
        Detects travel season across departure and optional return date.
        Peak takes precedence over off-peak and shoulder if either leg falls in peak.
        """
        dates = [d for d in (departure_date, return_date) if d is not None]
        if not dates:
            return ("shoulder", "átmeneti (shoulder) szezon", 0.0)

        classified = [cls._classify_single_date_season(d) for d in dates]
        peaks = [c for c in classified if c[0] == "peak"]
        if peaks:
            # Choose the strongest peak penalty (most negative delta)
            return min(peaks, key=lambda item: item[2])

        off_peaks = [c for c in classified if c[0] == "off_peak"]
        if off_peaks:
            return off_peaks[0]

        return classified[0]

    @staticmethod
    def _compute_cohort_stats(cohort_prices: Optional[List[float]]) -> Optional[Dict[str, float]]:
        """Computes min, p25, median, p75, max for a list of positive cohort prices."""
        if not cohort_prices:
            return None
        valid: List[float] = []
        for p in cohort_prices:
            try:
                val = float(p)
                if val > 0:
                    valid.append(val)
            except (TypeError, ValueError):
                continue
        if len(valid) < 2:
            return None
        valid.sort()
        return {
            "min": valid[0],
            "p25": _percentile(valid, 0.25),
            "median": _percentile(valid, 0.50),
            "p75": _percentile(valid, 0.75),
            "max": valid[-1],
            "count": float(len(valid)),
        }

    @staticmethod
    def _evaluate_cohort_position(
        current_price: float, cohort_stats: Optional[Dict[str, float]]
    ) -> Tuple[str, float]:
        """
        Evaluates where current_price sits in the cohort distribution.
        Returns (price_position, drop_chance_delta).
        """
        if not cohort_stats or current_price <= 0:
            return ("average", 0.0)

        min_p = cohort_stats["min"]
        p25 = cohort_stats["p25"]
        median = cohort_stats["median"]
        p75 = cohort_stats["p75"]
        max_p = cohort_stats["max"]

        if max_p <= min_p:
            return ("average", 0.0)

        if current_price <= p25:
            # Bottom quartile: great deal -> -12% to -18% drop chance
            if p25 > min_p:
                ratio = max(0.0, min(1.0, (p25 - current_price) / (p25 - min_p)))
                delta = -(12.0 + 6.0 * ratio)
            else:
                delta = -15.0
            return ("below_average", delta)

        if current_price >= p75:
            # Top quartile: expensive -> +10% to +20% drop chance
            if max_p > p75:
                ratio = max(0.0, min(1.0, (current_price - p75) / (max_p - p75)))
                delta = 10.0 + 10.0 * ratio
            else:
                delta = 15.0
            return ("above_average", delta)

        # Middle 50%: smooth small adjustment around median (-6% to +6%)
        if current_price < median and median > p25:
            delta = -6.0 * ((median - current_price) / (median - p25))
        elif current_price > median and p75 > median:
            delta = 6.0 * ((current_price - median) / (p75 - median))
        else:
            delta = 0.0
        return ("average", delta)

    @staticmethod
    def _continuous_days_drop_chance(days_until: int, profile: Dict[str, Any]) -> float:
        """
        Piecewise-linear continuous yield curve based on exact days until departure
        and airline-specific booking horizon anchors.
        """
        d = float(max(0, days_until))
        sweet_max, sweet_min = float(profile["sweet_spot_days"][0]), float(profile["sweet_spot_days"][1])
        late_threshold = float(profile["late_surge_days"])

        # Ensure strictly increasing anchor x-coordinates
        a1 = max(1.0, late_threshold)
        a2 = max(a1 + 1.0, sweet_min)
        a3 = max(a2 + 1.0, sweet_max)
        a4 = a3 + 45.0
        a5 = a3 + 120.0

        anchors = [
            (0.0, 6.0),
            (a1, 16.0),
            (a2, 24.0),
            (a3, 44.0),
            (a4, 64.0),
            (a5, 74.0),
        ]

        if d >= anchors[-1][0]:
            base = anchors[-1][1]
        else:
            base = anchors[0][1]
            for idx in range(len(anchors) - 1):
                x0, y0 = anchors[idx]
                x1, y1 = anchors[idx + 1]
                if x0 <= d <= x1:
                    t = (d - x0) / (x1 - x0)
                    base = y0 + t * (y1 - y0)
                    break

        # Airline volatility and typical discount differentiation
        vol_score = float(profile.get("volatility_score", 0.5))
        discount_pct = float(profile.get("typical_discount_pct", 0.16))

        if d <= a1:
            # High-volatility LCCs surge steeply inside the late booking window
            airline_adj = -(vol_score - 0.5) * 4.0
        else:
            airline_adj = (vol_score - 0.5) * 6.0 + (discount_pct - 0.16) * 25.0

        return base + airline_adj

    def predict(
        self,
        req: PricePredictionRequest,
        cohort_prices: Optional[List[float]] = None,
        reference_date: Optional[date] = None,
    ) -> PricePredictionResult:
        """
        Executes yield-curve price prediction with optional cohort market sensitivity
        and mixed-airline blending.
        """
        dep_dt = self._parse_date(req.departure_date)
        ret_dt = self._parse_date(req.return_date)
        today = reference_date or date.today()

        if dep_dt is not None:
            days_until_flight = (dep_dt - today).days
        else:
            days_until_flight = 30

        return self._yield_curve_prediction(
            req=req,
            days_until=days_until_flight,
            dep_dt=dep_dt,
            ret_dt=ret_dt,
            cohort_prices=cohort_prices,
        )

    def _yield_curve_prediction(
        self,
        req: PricePredictionRequest,
        days_until: int,
        dep_dt: Optional[date],
        ret_dt: Optional[date],
        cohort_prices: Optional[List[float]] = None,
    ) -> PricePredictionResult:
        """
        Continuous, price-aware, seasonality-aware airline yield-curve estimation model.
        """
        profile = self._blend_profiles(req.airline_code, req.inbound_airline_code)
        sweet_max, sweet_min = profile["sweet_spot_days"]
        late_threshold = profile["late_surge_days"]

        # 1. Base continuous horizon + airline volatility curve
        base_drop_chance = self._continuous_days_drop_chance(days_until, profile)

        # 2. Seasonality adjustment
        season_type, season_label_hu, season_delta = self._detect_season(dep_dt, ret_dt)

        # 3. Cohort / market price sensitivity
        cohort_stats = self._compute_cohort_stats(cohort_prices)
        price_position, cohort_delta = self._evaluate_cohort_position(req.current_price, cohort_stats)

        # 4. Combine & clamp to [5, 85]
        raw_drop_chance = base_drop_chance + season_delta + cohort_delta
        drop_chance = int(round(max(5.0, min(85.0, raw_drop_chance))))

        # 5. Recommendation logic
        if days_until <= late_threshold:
            recommendation = "BUY NOW"
        elif price_position == "below_average":
            # Bottom quartile strongly favors buying now unless very far out with high drop chance
            recommendation = "WAIT" if (drop_chance >= 62 and days_until > sweet_max + 30) else "BUY NOW"
        elif price_position == "above_average" and days_until > 18:
            # Expensive top-quartile flights shift to WAIT when enough horizon remains
            recommendation = "WAIT" if drop_chance >= 45 else "BUY NOW"
        else:
            recommendation = "WAIT" if drop_chance >= 50 else "BUY NOW"

        # 6. Model confidence
        distance_from_mid = abs(drop_chance - 50)
        confidence = round(
            min(92.0, max(55.0, 58.0 + distance_from_mid * 0.75 + (4.0 if cohort_stats else 0.0))),
            1,
        )

        # 7. Estimated saving & expected/observed price range
        discount_pct = float(profile["typical_discount_pct"])
        if recommendation == "WAIT" and req.current_price > 0:
            if cohort_stats and req.current_price > cohort_stats["p25"]:
                cohort_gap = req.current_price - cohort_stats["p25"]
                est_saving = round(min(req.current_price * discount_pct, cohort_gap), 2)
            else:
                scaled_pct = discount_pct * (0.45 + 0.55 * (drop_chance / 85.0))
                est_saving = round(req.current_price * scaled_pct, 2)
            if est_saving <= 0:
                est_saving = None
        else:
            est_saving = None

        if cohort_stats:
            price_min = round(cohort_stats["min"], 2)
            price_max = round(cohort_stats["max"], 2)
        else:
            min_factor = max(0.70, 1.0 - discount_pct * (drop_chance / 85.0))
            max_factor = 1.15 + (0.40 if days_until <= late_threshold else 0.20)
            price_min = round(req.current_price * min_factor, 2)
            price_max = round(req.current_price * max_factor, 2)

        # 8. Clear Hungarian advice_summary & tactical hints
        pos_label_hu = _PRICE_POSITION_LABELS_HU.get(price_position, "átlagos")
        safe_days = max(0, days_until)

        if recommendation == "BUY NOW":
            if days_until <= late_threshold:
                action_hu = "A közeli indulás miatt gyors drágulás várható, a foglalást érdemes mielőbb lezárni."
            elif price_position == "below_average":
                action_hu = "A jelenlegi ár a kínálat alsó negyedében van, ezért a foglalás most kedvező."
            elif season_type == "peak":
                action_hu = "A magas szezonális telítettség miatt árcsökkenés kevésbé valószínű, érdemes foglalni."
            else:
                action_hu = "A jelenlegi árszint stabil, további jelentős csökkenés valószínűsége mérsékelt."
        else:
            if price_position == "above_average":
                action_hu = "A jelenlegi ár a hasonló opciók felső negyedében van, érdemes kivárni vagy olcsóbb időpontot figyelni."
            else:
                action_hu = "Az indulásig még van idő árkorrekcióra vagy légitársasági akcióra, érdemes figyelni az árakat."

        advice = (
            f"Az indulásig {safe_days} nap van hátra ({season_label_hu}). "
            f"A jegyár {pos_label_hu} a(z) {profile['name']} útvonalon. {action_hu}"
        )

        hints: List[str] = []
        if profile.get("is_mixed"):
            hints.append(
                f"Vegyes légitársaság ({profile['name']}): a becslés mindkét járat árazási görbéjét átlagolja."
            )
        if season_type == "peak":
            hints.append(f"Csúcsszezon ({season_label_hu}): a magas töltöttség csökkenti az akciók esélyét.")
        elif season_type == "off_peak":
            hints.append(f"Holtszezon ({season_label_hu}): a légitársaságok gyakrabban indítanak promóciókat.")
        if cohort_stats:
            hints.append(
                f"Piaci sáv a talált járatok alapján: {int(round(price_min))} – {int(round(price_max))} {req.currency}."
            )
        if est_saving is not None:
            hints.append(f"Becsült lehetséges megtakarítás várakozással: ~{int(round(est_saving))} {req.currency}.")
        if days_until <= late_threshold:
            hints.append("Az induláshoz közeledve a fennmaradó helyek ára dinamikusan emelkedik.")
        elif sweet_min <= days_until <= sweet_max:
            hints.append(
                f"A(z) {profile['name']} járatoknál az optimális foglalási ablak jellemzően {int(round(sweet_min))}-{int(round(sweet_max))} nappal indulás előtt van."
            )

        route_str = f"{req.origin.upper()}-{req.destination.upper()}"

        return PricePredictionResult(
            airline_code=profile["code"],
            route=route_str,
            departure_date=req.departure_date,
            current_price=req.current_price,
            currency=req.currency,
            recommendation=recommendation,
            confidence=confidence,
            advice_summary=advice,
            price_drop_chance=drop_chance,
            estimated_saving=est_saving,
            price_range_min=price_min,
            price_range_max=price_max,
            provider=PROVIDER_NAME,
            is_estimated=True,
            price_position=price_position,
            season_type=season_type,
            hints=hints,
        )

    @staticmethod
    def _extract_flight_price(flight: Dict[str, Any]) -> float:
        for key in ("total_price_huf", "price_total_huf", "price_huf"):
            val = flight.get(key)
            if val is not None:
                try:
                    num = float(val)
                    if num > 0:
                        return num
                except (TypeError, ValueError):
                    continue
        return 0.0

    def enrich_flight_with_prediction(
        self,
        flight: Dict[str, Any],
        cohort_prices: Optional[List[float]] = None,
        reference_date: Optional[date] = None,
    ) -> Dict[str, Any]:
        """
        Enriches a flight combination dictionary with yield-curve price prediction metadata.
        Handles both outbound and inbound airlines, blending profiles for mixed-airline trips.
        """
        out_date_str = str(flight.get("out_dep_time") or flight.get("out_date") or "").split("T")[0].split(" ")[0]
        if not out_date_str:
            out_date_str = (reference_date or date.today()).strftime("%Y-%m-%d")

        in_date_raw = flight.get("in_dep_time") or flight.get("in_date") or flight.get("return_date")
        in_date_str = str(in_date_raw).split("T")[0].split(" ")[0] if in_date_raw else None

        out_airline_raw = flight.get("out_carriers") or flight.get("out_airline") or "Ryanair"
        in_airline_raw = flight.get("in_carriers") or flight.get("in_airline") or out_airline_raw

        out_code = self.detect_airline_code(flight.get("out_carrier_codes") or out_airline_raw)
        in_code = self.detect_airline_code(flight.get("in_carrier_codes") or in_airline_raw)

        out_name = str(out_airline_raw).strip()
        in_name = str(in_airline_raw).strip()
        is_mixed_airline = (
            (out_code != in_code)
            or ((out_name.lower() != in_name.lower()) and bool(out_name) and bool(in_name))
        )

        total_price = self._extract_flight_price(flight)
        origin_code = str(flight.get("out_dep_airport") or "BUD")[:3].upper()
        dest_code = str(flight.get("out_arr_airport") or "BCN")[:3].upper()

        req = PricePredictionRequest(
            airline_code=out_code,
            inbound_airline_code=in_code if is_mixed_airline else None,
            origin=origin_code,
            destination=dest_code,
            departure_date=out_date_str,
            return_date=in_date_str,
            current_price=total_price,
            currency="HUF",
        )
        pred = self.predict(req, cohort_prices=cohort_prices, reference_date=reference_date)

        airline_display = f"{out_name} + {in_name}" if is_mixed_airline else out_name

        flight["price_prediction"] = {
            "recommendation": pred.recommendation,
            "price_drop_chance": pred.price_drop_chance,
            "confidence": pred.confidence,
            "advice_summary": pred.advice_summary,
            "hints": pred.hints,
            "provider": pred.provider,
            "is_estimated": pred.is_estimated,
            "price_position": pred.price_position,
            "season_type": pred.season_type,
            "estimated_saving": pred.estimated_saving,
            "price_range_min": pred.price_range_min,
            "price_range_max": pred.price_range_max,
            "out_airline": out_name,
            "in_airline": in_name,
            "is_mixed_airline": is_mixed_airline,
            "airline_display": airline_display,
        }
        # Also ensure top-level keys for easy access
        flight["out_airline"] = out_name
        flight["in_airline"] = in_name
        flight["is_mixed_airline"] = is_mixed_airline
        flight["airline_display"] = airline_display

        return flight

    def enrich_flights_batch(
        self,
        flights: List[Dict[str, Any]],
        reference_date: Optional[date] = None,
    ) -> List[Dict[str, Any]]:
        """
        Enriches a batch of flights using cohort market price statistics (min, p25, median, p75, max)
        extracted from all positive prices in the batch.
        """
        cohort_prices = [p for p in (self._extract_flight_price(f) for f in flights) if p > 0]
        for flight in flights:
            self.enrich_flight_with_prediction(
                flight,
                cohort_prices=cohort_prices if len(cohort_prices) >= 2 else None,
                reference_date=reference_date,
            )
        return flights


price_prediction_service = PricePredictionService()


if __name__ == "__main__":
    svc = PricePredictionService()
    req1 = PricePredictionRequest(
        airline_code="FR",
        origin="BUD",
        destination="BCN",
        departure_date=(date.today() + timedelta(days=8)).strftime("%Y-%m-%d"),
        current_price=110.0,
        currency="EUR",
    )
    res1 = svc.predict(req1)
    print("--- Test 1 (Last minute) ---")
    print(res1.model_dump_json(indent=2))

    req2 = PricePredictionRequest(
        airline_code="W6",
        origin="BUD",
        destination="FCO",
        departure_date=(date.today() + timedelta(days=100)).strftime("%Y-%m-%d"),
        current_price=75.0,
        currency="EUR",
    )
    res2 = svc.predict(req2)
    print("\n--- Test 2 (Early booking) ---")
    print(res2.model_dump_json(indent=2))
