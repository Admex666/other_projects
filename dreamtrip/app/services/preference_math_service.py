"""
Preference Math Service for Optivoya V3.
Provides:
1. Free-weight normalization (arbitrary non-negative scores -> sum 1.0).
2. Asymmetric climate comfort curve with ColdPenalty(T).
3. Pure PROMETHEE II Type 5 threshold calibration from WTP (no double-counting into price).
"""

import math
from typing import Dict


def normalize_free_weights(weights_raw: Dict[str, float]) -> Dict[str, float]:
    """Normalize arbitrary non-negative weights so their sum equals 1.0.

    If all weights are zero, falls back to equal weights across all keys.
    Raises ValueError if any weight is negative.
    """
    if not weights_raw:
        return {}

    for key, val in weights_raw.items():
        if val < 0:
            raise ValueError(f"Weight for '{key}' must be non-negative, got {val}")

    total = float(sum(weights_raw.values()))
    if total == 0.0:
        equal_w = 1.0 / len(weights_raw)
        return {k: equal_w for k in weights_raw}

    return {k: float(v) / total for k, v in weights_raw.items()}


def calculate_asymmetric_climate_score(
    temp_c: float,
    target_temp_c: float = 18.0,
    sigma_cold: float = 4.5,
    sigma_hot: float = 7.5,
) -> float:
    """Calculate asymmetric climate comfort score in [0.0, 1.0].

    Uses sigma_cold when temp_c < target_temp_c and sigma_hot when temp_c >= target_temp_c,
    multiplied by ColdPenalty(T) below 8.0 C.
    """
    if sigma_cold <= 0 or sigma_hot <= 0:
        raise ValueError("sigma_cold and sigma_hot must be positive")

    sigma = sigma_cold if temp_c < target_temp_c else sigma_hot
    cold_penalty = 1.0 if temp_c >= 8.0 else max(0.35, 1.0 - 0.065 * (8.0 - temp_c))
    raw_score = math.exp(-((temp_c - target_temp_c) ** 2) / (2.0 * (sigma ** 2))) * cold_penalty
    return round(min(1.0, max(0.0, raw_score)), 4)


def calibrate_promethee_thresholds_from_wtp(
    wtp_huf_per_hour: float = 8000.0,
    wtp_huf_per_km_night: float = 4000.0,
) -> Dict[str, Dict[str, float]]:
    """Calibrate PROMETHEE II Type 5 (q, p) thresholds purely from WTP.

    WTP never modifies monetary prices directly (no double-counting). Instead:
    - Higher wtp_huf_per_hour widens the price indifference/preference thresholds (less price-sensitive)
      and tightens the duration preference threshold (more time-sensitive).
    - Higher wtp_huf_per_km_night tightens the center-distance threshold for accommodation.
    """
    if wtp_huf_per_hour < 0 or wtp_huf_per_km_night < 0:
        raise ValueError("WTP values must be non-negative")

    effective_hour_wtp = max(1000.0, float(wtp_huf_per_hour))
    effective_km_wtp = max(500.0, float(wtp_huf_per_km_night))

    # Price thresholds (HUF): baseline 8000 HUF/h -> q=4800, p=32000
    p_price = round(max(10000.0, effective_hour_wtp * 4.0), 2)
    q_price = round(p_price * 0.15, 2)

    # Duration thresholds (hours): baseline 8000 HUF/h -> q=0.6, p=3.0
    p_duration = round(min(6.0, max(1.0, (8000.0 / effective_hour_wtp) * 3.0)), 2)
    q_duration = round(max(0.25, p_duration * 0.2), 2)

    # Center distance thresholds (km): baseline 4000 HUF/km/night -> q=0.5, p=3.0
    p_dist = round(min(8.0, max(1.0, (4000.0 / effective_km_wtp) * 3.0)), 2)
    q_dist = round(max(0.3, p_dist * 0.17), 2)

    return {
        "price": {"type": 5.0, "q": q_price, "p": p_price},
        "duration": {"type": 5.0, "q": q_duration, "p": p_duration},
        "center_distance": {"type": 5.0, "q": q_dist, "p": p_dist},
    }
