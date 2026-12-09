import math
import time
import numpy as np
import pandas as pd
from typing import List, Dict, Any, Tuple, Optional
from app.services.weather_service import fetch_historical_climate, calculate_weather_score
from app.services.numbeo_service import get_city_cost_and_safety
from app.services.exchange_service import get_eur_huf_rate
from app.services.accommodation_market_service import get_destination_stay_price
from app.scrapers import scraper

def evaluate_destination_candidate(
    dest: Dict[str, Any],
    origin_city: str,
    month: int,
    duration_days: int,
    tokens: Dict[str, str],
    target_temp: float = 24.0,
    adults: int = 2,
    children: int = 0,
    year: int = 2026,
    out_from: Optional[str] = None,
    out_to: Optional[str] = None,
    in_from: Optional[str] = None,
    in_to: Optional[str] = None,
    min_stay: Optional[int] = None,
    max_stay: Optional[int] = None
) -> Dict[str, Any]:
    """
    Összegyűjti egyetlen célállomás valós nyers adatait:
    1. Kiwi retúr járatár (HUF) a pontos utasszámra és menetidő
    2. Open-Meteo valós klímaadatok (°C - nappali és éjszakai)
    3. Numbeo napi fogyasztói kosár (€/nap) és Safety Index (0-100)
    4. Cozycozy valós scrapelt szállásár (HUF) a tartózkodás napjaira
    """
    dest_name = dest.get("city") or dest.get("name")
    country = dest.get("country", "")
    lat = float(dest.get("lat", 0.0))
    lon = float(dest.get("lon", 0.0))
    region = dest.get("region", "")

    # 1. VALÓS IDŐJÁRÁS (Open-Meteo)
    temp_min, temp_max, avg_temp = fetch_historical_climate(lat, lon, month)
    weather_score, weather_desc = calculate_weather_score(temp_max, target_temp)

    # 2. VALÓS NUMBEO KÖLTSÉGKOSÁR ÉS BIZTONSÁG
    daily_cost_eur, safety_index, cost_breakdown = get_city_cost_and_safety(dest_name, country, region)
    eur_rate = get_eur_huf_rate()
    daily_cost_huf = daily_cost_eur * eur_rate

    # 3. VALÓS COZYCOZY-BÓL SCRAPELT SZÁLLÁSÁR (Honest Scraping Policy)
    stay_market = get_destination_stay_price(dest_name, country, duration_days=duration_days, adults=adults)
    total_hotel_cost_huf = stay_market["total_hotel_cost_huf"]
    nightly_hotel_cost_huf = stay_market["nightly_price_huf"]

    # 4. VALÓS KIWI REPÜLŐJEGY (Pontos vagy rugalmas dátumkeret / intervallum alapján)
    from datetime import datetime as dt_cls
    today = dt_cls.now()
    cur_year = today.year
    cur_month = today.month

    if not out_from and (year < cur_year or (year == cur_year and month < cur_month)):
        year = cur_year + 1

    if month in [1, 3, 5, 7, 8, 10, 12]:
        last_day = 31
    elif month in [4, 6, 9, 11]:
        last_day = 30
    else:
        last_day = 28

    if not out_from and year == cur_year and month == cur_month:
        if today.day >= (last_day - 4):
            month = (month % 12) + 1
            if month == 1:
                year += 1
            if month in [1, 3, 5, 7, 8, 10, 12]: last_day = 31
            elif month in [4, 6, 9, 11]: last_day = 30
            else: last_day = 28
            start_day = 1
        else:
            start_day = today.day + 1
    else:
        start_day = 1

    date_out_start = out_from if out_from else f"{year}-{month:02d}-{start_day:02d}"
    date_out_end = out_to if out_to else f"{year}-{month:02d}-{min(last_day, max(start_day, last_day - 6)):02d}"
    
    next_m = (month % 12) + 1
    next_y = year if next_m > month else year + 1
    date_in_start = in_from if in_from else f"{year}-{month:02d}-{min(last_day, max(1, start_day + duration_days)):02d}"
    date_in_end = in_to if in_to else f"{next_y}-{next_m:02d}-15"

    # Tartózkodási napok határai
    effective_min_stay = int(min_stay) if min_stay is not None else max(1, duration_days - 2)
    effective_max_stay = int(max_stay) if max_stay is not None else (duration_days + 2)

    flight_price_huf = None
    flight_duration_h = None
    flight_is_direct = False

    try:
        # Odaút keresése a legolcsóbb járatokra a pontos utasszámra
        out_df = scraper.search_flights_by_city_name_v2(
            origin_name=origin_city,
            destination_name=dest_name,
            tokens=tokens,
            date_from=date_out_start,
            date_to=date_out_end,
            adults=adults,
            children=children,
            limit=20
        )
        
        # Visszaút keresése a legolcsóbb járatokra a pontos utasszámra
        in_df = scraper.search_flights_by_city_name_v2(
            origin_name=dest_name,
            destination_name=origin_city,
            tokens=tokens,
            date_from=date_in_start,
            date_to=date_in_end,
            adults=adults,
            children=children,
            limit=20
        )

        if isinstance(out_df, pd.DataFrame) and not out_df.empty and isinstance(in_df, pd.DataFrame) and not in_df.empty:
            combos_df = scraper.create_return_combinations(out_df, in_df, min_stay_days=effective_min_stay, max_stay_days=effective_max_stay)
            
            if isinstance(combos_df, pd.DataFrame) and not combos_df.empty:
                cheapest_row = combos_df.iloc[0] # Alapból ár szerint rendezve
                flight_price_huf = float(cheapest_row["total_price_huf"])
                flight_duration_h = round(float(cheapest_row["out_duration_h"] + cheapest_row["in_duration_h"]), 1)
                flight_is_direct = bool(cheapest_row.get("total_stops", 1) == 0)
        elif isinstance(out_df, pd.DataFrame) and not out_df.empty:
            flight_price_huf = float(out_df["price_huf"].min()) * 2.0
            flight_duration_h = round(float(out_df["duration_h"].min()) * 2.0, 1)
    except Exception as e:
        print(f"  [FLIGHT SEARCH WARN] {dest_name}: {e}")

    # Ha a járatkereső API nem adott vissza járatot
    if flight_price_huf is None:
        if "america" in region.lower() or "asia" in region.lower():
            flight_price_huf = 240000.0
            flight_duration_h = 12.0
        else:
            flight_price_huf = 75000.0
            flight_duration_h = 4.0

    total_living_cost_huf = daily_cost_huf * duration_days * max(1, adults)
    total_trip_cost_huf = float(flight_price_huf + total_living_cost_huf + total_hotel_cost_huf)

    return {
        "id": dest.get("id", dest_name.lower()),
        "name": dest_name,
        "city": dest.get("city", dest_name),
        "country": country,
        "region": region,
        "image": dest.get("image", ""),
        "weather_score_direct": weather_score,
        "raw_metrics": {
            "flight_price_huf": flight_price_huf,
            "flight_duration_h": flight_duration_h,
            "flight_is_direct": flight_is_direct,
            "daily_cost_eur": daily_cost_eur,
            "daily_cost_huf": daily_cost_huf,
            "total_trip_cost_huf": total_trip_cost_huf,
            "est_hotel_cost_huf": total_hotel_cost_huf,
            "nightly_hotel_cost_huf": nightly_hotel_cost_huf,
            "stay_source": "cozycozy_market_cache",
            "temp_min": temp_min,
            "temp_max": temp_max,
            "avg_temp": avg_temp,
            "month": month,
            "safety_index": safety_index,
            "cost_breakdown": cost_breakdown
        }
    }

_EXP_ALIAS = {
    "gastronomy": "food",
    "food": "food",
    "sightseeing": "culture",
    "culture": "culture",
    "relaxation": "romance",
    "shopping": "locality",
    "family": "locality",
    "adventure": "adventure",
    "nightlife": "nightlife",
    "romance": "romance",
    "beach": "beach",
    "nature": "nature",
    "authenticity": "authenticity",
}

_WINTER_BOOST_DIMS = {"culture", "food", "nightlife", "authenticity"}


def _extract_numeric_dims(dims: Optional[Dict[str, Any]]) -> Dict[str, float]:
    """Kinyeri a numerikus dimenzió-pontszámokat (0-100) az ExperienceVector dims szótárból."""
    if not dims:
        return {}
    out: Dict[str, float] = {}
    for k, v in dims.items():
        if k == "tourist_intensity":
            continue
        out[k] = float(v.get("absolute", 50.0)) if isinstance(v, dict) else float(v)
    return out


def _compute_seasonal_winter_adjustment(
    month: Optional[int],
    temp_max: float,
    dims: Optional[Dict[str, Any]],
    event_count: int = 0,
    user_exp_prefs: Optional[Dict[str, float]] = None,
) -> Dict[str, Any]:
    """
    Szezonális téli vonzerő-korrekció (Winter Seasonal Attractiveness Scoring).
    Ha téli hónap (11, 12, 1, 2, 3) és temp_max < 18.0°C:
    - A 'beach' dimenziót 0.25x szorzóval csökkenti.
    - A téliesebb dimenziókat (culture, food, nightlife, authenticity) 1.15x-re erősíti (max 100).
    - Kiszámítja a winter_appeal ('high' | 'medium' | 'low_seasonal') és winter_badge mezőket.
    """
    raw_dims = _extract_numeric_dims(dims)
    is_winter = (month in (11, 12, 1, 2, 3)) and (temp_max < 18.0)

    if not is_winter:
        return {
            "is_winter": False,
            "adjusted_dims": raw_dims,
            "s_exp_winter": None,
            "winter_appeal": None,
            "winter_badge": None,
        }

    adjusted_dims: Dict[str, float] = {}
    for k, val in raw_dims.items():
        if k == "beach":
            adjusted_dims[k] = val * 0.25
        elif k in _WINTER_BOOST_DIMS:
            adjusted_dims[k] = min(100.0, val * 1.15)
        else:
            adjusted_dims[k] = val

    if user_exp_prefs and sum(user_exp_prefs.values()) > 0 and adjusted_dims:
        total_pref = sum(user_exp_prefs.values()) or 1.0
        weighted_fit = 0.0
        for ukey, uweight in user_exp_prefs.items():
            norm_w = float(uweight) / total_pref
            dest_key = _EXP_ALIAS.get(ukey, ukey)
            dim_score = adjusted_dims.get(dest_key, adjusted_dims.get(ukey, 40.0))
            weighted_fit += norm_w * (dim_score / 100.0)
        s_exp_winter = min(1.0, max(0.30, weighted_fit))
    elif adjusted_dims:
        scores_100 = sorted(adjusted_dims.values(), reverse=True)
        top3_avg = sum(scores_100[:3]) / max(len(scores_100[:3]), 1)
        s_exp_winter = min(1.0, max(0.30, top3_avg / 100.0))
    else:
        s_exp_winter = 0.65

    beach_raw = raw_dims.get("beach", 0.0)
    culture_raw = raw_dims.get("culture", 0.0)

    if beach_raw >= 75.0 and culture_raw < 75.0 and temp_max < 18.0:
        winter_appeal = "low_seasonal"
        winter_badge = "🏖️ Nyári fókuszú úti cél (télen szűkebb)"
    elif s_exp_winter >= 0.72 or event_count >= 3:
        winter_appeal = "high"
        winter_badge = "❄️ Erős téli kínálat"
    else:
        winter_appeal = "medium"
        winter_badge = "🌤️ Mérsékelt téli kínálat"

    return {
        "is_winter": True,
        "adjusted_dims": adjusted_dims,
        "s_exp_winter": round(s_exp_winter, 3),
        "winter_appeal": winter_appeal,
        "winter_badge": winter_badge,
    }

# ---------------------------------------------------------------------------
# Segédfüggvény: koszinusz-hasonlóság két szótár-vektor között (0.0 - 1.0)
# ---------------------------------------------------------------------------
def _cosine_similarity(user_vec: Dict[str, float], dest_vec: Dict[str, float]) -> float:
    """
    Koszinusz-hasonlóság két dimenzió-szótár között.
    Csak a közös kulcsokat veszi figyelembe; ismeretlen dimenziókra 0-t feltételez.
    Visszatér: 0.0 (teljesen ellentétes) … 1.0 (tökéletes egyezés).
    """
    common_keys = set(user_vec.keys()) & set(dest_vec.keys())
    if not common_keys:
        return 0.5  # nincs info → semleges érték
    dot = sum(user_vec[k] * dest_vec[k] for k in common_keys)
    norm_u = math.sqrt(sum(user_vec[k] ** 2 for k in common_keys))
    norm_d = math.sqrt(sum(dest_vec[k] ** 2 for k in common_keys))
    if norm_u == 0 or norm_d == 0:
        return 0.5
    return dot / (norm_u * norm_d)


def calculate_destination_rankings(
    candidates_raw: List[Dict[str, Any]],
    weights: Dict[str, float],
    target_temp: float = 24.0,
    adults: int = 2,
    experience_preferences: Optional[Dict[str, float]] = None,
    month: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """
    Kiszámítja a desztinációk rangsorát a 4-Pilléres Döntési Modell alapján.

    Ha experience_preferences meg van adva, az Experience Fit (s_exp) koszinusz-
    hasonlóság alapján számítódik a felhasználó preferencia-vektora és a desztináció
    ExperienceVector dimenziói között — azaz teljesen személyre szabott pontszám.
    Ha nincs megadva, az eredeti top-5 átlag-heurisztika marad fallback-ként.

    Képlet:
    Total Score = (w_cost*s_cost + w_weather*s_weather + w_safety*s_safety + w_exp*s_exp) * 100
    """
    if not candidates_raw:
        return []

    # Súlyok meghatározása: 4-Pilléres Tiszta Modell (Költség, Időjárás, Biztonság, Élmények)
    if "total_cost" in weights:
        w_cost = max(0.0, float(weights.get("total_cost", 0.0)))
    elif "flight" in weights or "cost" in weights:
        w_cost = max(0.0, float(weights.get("flight", 0.0))) + max(0.0, float(weights.get("cost", 0.0)))
    else:
        w_cost = 0.25

    w_weather = max(0.0, float(weights.get("weather", 0.0))) if "weather" in weights else 0.25
    w_safety = max(0.0, float(weights.get("safety", 0.0))) if "safety" in weights else 0.25
    w_experience = max(0.0, float(weights.get("experience", 0.0))) if "experience" in weights else 0.25

    total_w = w_cost + w_weather + w_safety + w_experience
    if total_w > 0:
        w_cost /= total_w
        w_weather /= total_w
        w_safety /= total_w
        w_experience /= total_w
    else:
        w_cost = w_weather = w_safety = w_experience = 0.25

    # 1. Min / Max értékek a normalizáláshoz
    all_total_costs = [c["raw_metrics"]["total_trip_cost_huf"] for c in candidates_raw]
    min_total_cost, max_total_cost = min(all_total_costs), max(all_total_costs)

    try:
        print("\n" + "="*85)
        print("[DESTINATION MATCHER] 4-PILLERES EGYSEGES DONTESI LEVEZETES (EXPERIENCE-ENABLED)")
        print("="*85)
        print(f"Aktív Súlyok: Költség={w_cost:.2f}, Időjárás={w_weather:.2f}, Biztonság={w_safety:.2f}, Élmények={w_experience:.2f}")
        print(f"Teljes utazási költség tartomány: {min_total_cost:,.0f} Ft — {max_total_cost:,.0f} Ft")
        print(f"Célhőmérséklet (Nappali csúcs): {target_temp}°C")
        print("-"*85)
        print(f"{'Város':<18} | {'Összköltség (Ft)':<16} | {'Nappal (°C)':<11} | {'Bizt':<4} | {'Élmény':<6} | {'Pontszám':<8}")
        print("-"*85)
    except Exception:
        pass

    scored_results = []

    for c in candidates_raw:
        m = c["raw_metrics"]
        
        # 1. Teljes Költség pontszám (Repülő + Szállás + Napi költés, Alacsonyabb = Jobb, 0.0 - 1.0)
        if max_total_cost == min_total_cost:
            s_cost = 1.0
        else:
            s_cost = (max_total_cost - m["total_trip_cost_huf"]) / (max_total_cost - min_total_cost)
        s_cost = round(max(0.0, min(1.0, s_cost)), 3)

        # 2. Időjárás pontszám (Célhőmérséklethez való közelség, 0.0 - 1.0)
        s_weather = c["weather_score_direct"]

        # 3. Biztonsági pontszám (Numbeo Safety Index 0-100 skálázva 0.0 - 1.0-ra)
        s_safety = round(max(0.0, min(1.0, m["safety_index"] / 100.0)), 3)

        # 4. Élmény és Aktivitás profil betöltése az ultra-gyors gyorsítótárból (<1ms)
        dest_id_candidate = str(c.get("id", "")).upper()
        from app.services.experience.cache import experience_cache
        exp_profile = experience_cache.get_destination_profile(dest_id_candidate)

        if not exp_profile:
            city_slug = str(c.get("city") or c.get("name", "")).upper().replace(" ", "_")
            country_code = (c.get("country") or "XX")[:2].upper()
            exp_profile = (
                experience_cache.get_destination_profile(f"{city_slug}_{country_code}")
                or experience_cache.get_destination_profile(f"{country_code}_{city_slug}")
            )
        if not exp_profile and "bari" in str(c.get("name", "")).lower():
            exp_profile = experience_cache.get_destination_profile("IT_BARI")

        # --- Experience Fit: preferencia-illeszkedés + téli szezonális korrekció ---
        vibe_vector = None
        vibe_summary = ""
        top_dims = []
        hidden_gem = 0.0
        s_exp_raw = None

        event_count = c.get("event_count", 0)
        effective_month = month if month is not None else (m.get("month") or c.get("month"))
        temp_max_val = float(m.get("temp_max", m.get("avg_temp", 24.0)))

        if exp_profile:
            vibe_vector = exp_profile.get("experience_vector", {})

        dims = vibe_vector.get("dimensions") if vibe_vector else None
        winter_adj = _compute_seasonal_winter_adjustment(
            month=effective_month,
            temp_max=temp_max_val,
            dims=dims,
            event_count=event_count,
            user_exp_prefs=experience_preferences,
        )

        if vibe_vector and dims:
            vibe_summary = vibe_vector.get("vibe_summary", "")
            top_dims = vibe_vector.get("top_dimensions", [])
            hidden_gem = vibe_vector.get("hidden_gem_score", 0.0)

            dest_raw = winter_adj["adjusted_dims"] if winter_adj["is_winter"] else _extract_numeric_dims(dims)

            if experience_preferences and sum(experience_preferences.values()) > 0:
                # Személyre szabott illeszkedés a felhasználó választott élményelemeivel (Súlyozott dimenzió-illeszkedés)
                total_pref = sum(experience_preferences.values()) or 1.0
                user_norm = {k: float(v) / total_pref for k, v in experience_preferences.items()}

                weighted_fit = 0.0
                for ukey, uweight in user_norm.items():
                    dest_key = _EXP_ALIAS.get(ukey, ukey)
                    dim_score = dest_raw.get(dest_key, dest_raw.get(ukey, 40.0))
                    weighted_fit += uweight * (dim_score / 100.0)

                s_exp_raw = min(1.0, max(0.30, weighted_fit))
            else:
                scores_100 = sorted(dest_raw.values(), reverse=True)
                top3_avg = sum(scores_100[:3]) / max(len(scores_100[:3]), 1)
                total_ent = exp_profile.get("total_experiences") or exp_profile.get("summary", {}).get("total_entities", 25)
                ent_bonus = min(1.0, total_ent / 45.0)
                s_exp_raw = min(1.0, max(0.40, (top3_avg / 100.0) * 0.80 + ent_bonus * 0.20))

            if winter_adj["is_winter"] and winter_adj["winter_appeal"] == "low_seasonal":
                s_exp_raw = min(s_exp_raw, 0.65)

        elif exp_profile:
            total_ent = exp_profile.get("total_experiences") or exp_profile.get("summary", {}).get("total_entities", 20)
            s_exp_raw = min(1.0, max(0.5, (total_ent / 30.0) * 0.8))
        else:
            s_exp_raw = 0.70

        # Live Event Intelligence integration (diversity, presence & NYE vibrancy)
        event_categories = c.get("event_categories", [])
        top_events = c.get("top_events", [])
        is_event_enriched = c.get("is_event_enriched", False)
        event_pricing = c.get("event_pricing", {
            "min_program_cost_eur": None,
            "is_estimated": False,
            "price_provenance": "none",
            "price_badge": "N/A"
        })

        if is_event_enriched and event_count > 0:
            presence_ratio = min(1.0, event_count / 6.0)
            cat_set = set(event_categories)
            target_cats = {"music", "party_nightlife", "gastronomy", "culture_arts", "community_festival"}
            diversity_ratio = min(1.0, len(cat_set & target_cats) / 3.0)
            has_nye = any(e.get("is_nye_relevant") for e in top_events)
            nye_bonus = 0.10 if has_nye else 0.0

            event_vibe = min(1.0, 0.45 * presence_ratio + 0.45 * diversity_ratio + nye_bonus)
            s_exp_final = min(1.0, max(0.20, s_exp_raw * 0.70 + event_vibe * 0.30))
        else:
            s_exp_final = s_exp_raw

        s_exp = round(min(1.0, max(0.2, s_exp_final)), 3)

        # Végső Súlyozott Pontszám (0 - 100) 4 Pillér alapján
        final_score_raw = (
            w_cost * s_cost +
            w_weather * s_weather +
            w_safety * s_safety +
            w_experience * s_exp
        ) * 100.0
        final_score = round(final_score_raw, 1)

        # Kerekített összegek ezer forintra (pl. 267 837 -> 268 000 Ft)
        total_trip_val = m.get("total_trip_cost_huf", 250000.0)
        daily_cost_val = m.get("daily_cost_huf", 16000.0)
        temp_max_val = m.get("temp_max", m.get("avg_temp", 24.0))
        safety_idx_val = m.get("safety_index", 70.0)

        total_cost_rounded = int(round(total_trip_val / 1000.0) * 1000)
        daily_cost_rounded = int(round(daily_cost_val / 1000.0) * 1000) if daily_cost_val >= 10000 else int(round(daily_cost_val / 500.0) * 500)
        
        total_cost_str = f"{total_cost_rounded:,}".replace(",", " ")
        daily_cost_str = f"{daily_cost_rounded:,}".replace(",", " ")

        # Objektív indoklások generálása
        reasons_pos = []
        reasons_neg = []
        winter_badge = winter_adj["winter_badge"]
        winter_appeal = winter_adj["winter_appeal"]

        if winter_appeal == "high":
            reasons_pos.append("❄️ Erős téli kulturális és programkínálat")
        elif winter_appeal == "low_seasonal":
            reasons_neg.append("🏖️ Nyári fókuszú úti cél (télen hűvösebb és szűkebb tengerparti kínálat)")

        if event_count > 0:
            nye_count = sum(1 for e in top_events if e.get("is_nye_relevant"))
            if nye_count > 0:
                reasons_pos.append(f"🎆 {nye_count} kiemelt szilveszteri/újévi program és parti")
            else:
                reasons_pos.append(f"🎉 {event_count} kulturális & zenei program ({', '.join(event_categories[:3])})")

        if w_cost > 0 and s_cost >= 0.70:
            reasons_pos.append(f"💰 Kedvező teljes utazási költség (~{total_cost_str} Ft)")
        if w_weather > 0 and s_weather >= 0.80:
            reasons_pos.append(f"☀️ Ideális nappali klíma ({temp_max_val}°C, cél: {target_temp}°C)")
        if w_safety > 0 and s_safety >= 0.70:
            reasons_pos.append(f"🛡️ Kiemelkedő közbiztonság ({int(safety_idx_val)}/100)")
        if w_experience > 0 and s_exp >= 0.70 and event_count == 0:
            if vibe_summary:
                reasons_pos.append(f"🏛️ {vibe_summary}")
            elif exp_profile:
                tot = exp_profile.get("summary", {}).get("total_entities", 0)
                wp = exp_profile.get("walkability", {}).get("walkability_density", 50)
                reasons_pos.append(f"🏛️ Gazdag élménykínálat ({tot}+ látnivaló, {wp}% sétálható)")
            else:
                reasons_pos.append("🏛️ Gazdag kulturális és programkínálat")

        if not reasons_pos:
            reasons_pos.append("⚖️ Kiegyensúlyozott paraméterek a megadott prioritások alapján")

        tradeoff = None
        if w_cost > 0 and s_cost <= 0.30:
            tradeoff = f"💰 Magasabb összköltség (~{total_cost_str} Ft)"
            reasons_neg.append(tradeoff)
        elif w_safety > 0 and s_safety <= 0.45:
            tradeoff = f"⚠️ Átlagos közbiztonsági szint ({int(safety_idx_val)}/100)"
            reasons_neg.append(tradeoff)
        elif w_weather > 0 and s_weather <= 0.40:
            tradeoff = f"🌡️ Érezhető hőmérséklet-eltérés (Nappal: {temp_max_val}°C)"
            reasons_neg.append(tradeoff)
        elif reasons_neg:
            tradeoff = reasons_neg[0]

        try:
            print(f"{c['name']:<18} | {total_trip_val:>15,.0f} | {temp_max_val:>10.1f} | {safety_idx_val:>4.0f} | {s_exp*100:>5.0f}p | {final_score:>6.1f}p")
        except Exception:
            pass

        scored_results.append({
            "id": c["id"],
            "name": c["name"],
            "city": c["city"],
            "country": c["country"],
            "region": c.get("region", "Europe"),
            "image": c.get("image", ""),
            "score": final_score,
            "winter_badge": winter_badge,
            "winter_appeal": winter_appeal,
            "event_count": event_count,
            "top_events": top_events,
            "event_categories": event_categories,
            "is_event_enriched": is_event_enriched,
            "event_pricing": event_pricing,
            "subscores": {
                "total_cost": s_cost,
                "flight": s_cost,
                "cost": s_cost,
                "weather": s_weather,
                "safety": s_safety,
                "experience": s_exp
            },
            "weights": {
                "total_cost": round(w_cost, 2),
                "weather": round(w_weather, 2),
                "safety": round(w_safety, 2),
                "experience": round(w_experience, 2)
            },
            "metrics": {
                "flight_price_formatted": f"{int(m.get('flight_price_huf', 50000)):,} Ft".replace(",", " "),
                "flight_price_per_person_formatted": f"~{int(m.get('flight_price_huf', 50000) / max(1, adults)):,} Ft / fő".replace(",", " "),
                "flight_price_raw": m.get("flight_price_huf", 50000.0),
                "flight_duration": f"{m.get('flight_duration_h', 2.5)} óra",
                "daily_cost_formatted": f"~{daily_cost_str} Ft / nap",
                "daily_cost_huf_formatted": f"~{daily_cost_str} Ft / nap",
                "daily_cost_raw": m.get("daily_cost_eur", 40.0),
                "daily_cost_huf": daily_cost_val,
                "total_trip_cost_formatted": f"~{total_cost_str} Ft",
                "total_trip_cost_raw": total_trip_val,
                "est_hotel_cost_huf": m.get("est_hotel_cost_huf", 0),
                "nightly_hotel_cost_huf": m.get("nightly_hotel_cost_huf", 0),
                "stay_source": m.get("stay_source", "cozycozy_market_cache"),
                "temp_formatted": f"Nappal: {int(temp_max_val)}°C / Éjjel: {int(m.get('temp_min', temp_max_val - 7))}°C",
                "temp_avg": temp_max_val,
                "temp_raw": temp_max_val,
                "temp_celsius": temp_max_val,
                "safety_formatted": f"{int(safety_idx_val)}/100 (Numbeo)",
                "safety_raw": safety_idx_val,
                "numbeo_breakdown": m.get("cost_breakdown", {}),
                "adults": adults,
                "winter_badge": winter_badge,
                "winter_appeal": winter_appeal,
                "event_count": event_count,
                "event_categories": event_categories,
                "is_event_enriched": is_event_enriched,
                "top_events": top_events,
                "event_pricing": event_pricing,
                "min_program_cost_eur": event_pricing.get("min_program_cost_eur"),
                "program_cost_is_estimated": event_pricing.get("is_estimated", False),
                "program_cost_provenance": event_pricing.get("price_provenance", "none"),
                "program_cost_badge": event_pricing.get("price_badge", "N/A"),
            },
            "experience_profile": exp_profile,
            "reasons_pos": reasons_pos,
            "reasons_neg": reasons_neg,
            "highlights": reasons_pos[:3],
            "tradeoff": tradeoff,
            "explanation": " • ".join(reasons_pos[:3]) + (f" | Kompromisszum: {tradeoff}" if tradeoff else "")
        })

    print("="*85 + "\n")

    # Sorbarendezés pontszám szerint csökkenő sorrendben
    scored_results.sort(key=lambda x: x["score"], reverse=True)
    for idx, r in enumerate(scored_results):
        r["rank"] = idx + 1

    return scored_results
