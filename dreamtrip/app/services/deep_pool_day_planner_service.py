from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Any, Dict, List, Optional, Set, Tuple


DEFAULT_LOGISTICS_PREFERENCES: Dict[str, Any] = {
    "day_start": "09:00",
    "day_end": "21:30",
    "lunch_window": "13:00-14:00",
    "dinner_window": "19:30-21:00",
    "max_walking_minutes": 30,
    "prefer_public_transit": True,
}

REAL_PRICE_LABEL = "[Valós ár]"
ESTIMATED_PRICE_LABEL = "[Becsült]"
FREE_PRICE_LABEL = "Ingyenes"
UNVERIFIED_HOURS_LABEL = "[Ellenőrizetlen nyitvatartás]"


def _parse_datetime(value: Any, fallback: Optional[datetime] = None) -> datetime:
    """Parse ISO or common datetime strings into a naive local datetime."""
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    if isinstance(value, date):
        return datetime.combine(value, time(12, 0))
    if isinstance(value, str) and value.strip():
        raw = value.strip()
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(raw)
            return dt.replace(tzinfo=None)
        except ValueError:
            for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
                try:
                    return datetime.strptime(raw, fmt)
                except ValueError:
                    continue
    if fallback is not None:
        return fallback
    raise ValueError(f"Cannot parse datetime from value: {value!r}")


def _parse_hhmm(value: str, default_hour: int, default_min: int) -> time:
    try:
        parts = str(value).strip().split(":")
        return time(int(parts[0]), int(parts[1]))
    except (ValueError, IndexError, TypeError):
        return time(default_hour, default_min)


def _parse_window(window_str: str, default_start: str, default_end: str) -> Tuple[str, str]:
    if isinstance(window_str, str) and "-" in window_str:
        left, right = window_str.split("-", 1)
        s = left.strip()
        e = right.strip()
        if s and e:
            return s, e
    return default_start, default_end


def _fmt_time(dt: datetime) -> str:
    return dt.strftime("%H:%M")


def _add_minutes(t: time, minutes: int) -> str:
    base = datetime.combine(date.today(), t) + timedelta(minutes=minutes)
    return base.strftime("%H:%M")


def _resolve_opening_hours_status(poi: Dict[str, Any]) -> str:
    """ADR-004 Honesty: NEVER invent opening hours if structured data is missing."""
    hours_status = str(poi.get("hours_status") or "").strip()
    has_valid_hours_status = bool(hours_status) and hours_status.lower() not in {
        "unverified",
        "unknown",
        "n/a",
        UNVERIFIED_HOURS_LABEL.lower(),
    }

    opening_hours = poi.get("opening_hours")
    has_opening_hours = (
        isinstance(opening_hours, dict)
        and bool(opening_hours.get("periods") or opening_hours.get("weekday_text") or len(opening_hours) > 0)
    ) or (isinstance(opening_hours, str) and bool(opening_hours.strip()))

    if has_opening_hours or has_valid_hours_status:
        return f"[{hours_status}]" if hours_status else "[Nyitva / Ellenőrzött]"
    return UNVERIFIED_HOURS_LABEL


def _poi_identity(poi: Dict[str, Any]) -> str:
    pid = poi.get("id") or poi.get("poi_id") or poi.get("entity_id")
    if pid is not None and str(pid).strip():
        return f"id:{str(pid).strip().lower()}"
    name = poi.get("name") or poi.get("canonical_name") or poi.get("title") or ""
    return f"name:{str(name).strip().lower()}"


def _event_identity(event: Dict[str, Any]) -> str:
    eid = event.get("id") or event.get("event_id") or event.get("entity_id")
    if eid is not None and str(eid).strip():
        return f"id:{str(eid).strip().lower()}"
    title = str(event.get("title") or event.get("name") or "").strip().lower()
    start = str(event.get("start_datetime") or event.get("event_date") or event.get("date") or "").strip()
    return f"title:{title}|{start}"


def _resolve_event_cost_huf(
    event: Dict[str, Any], adults: int, eur_huf_rate: float
) -> Tuple[int, str, str]:
    """Return (cost_huf, price_label, formula_explanation) for a live event."""
    is_marked_estimated = bool(event.get("is_estimated", False))
    if event.get("is_free") is True:
        return 0, FREE_PRICE_LABEL, "Ingyenes belépés"

    if event.get("cost_huf") is not None or event.get("price_huf") is not None:
        raw_huf = event.get("cost_huf") if event.get("cost_huf") is not None else event.get("price_huf")
        cost = round(float(raw_huf))
        if cost <= 0:
            return 0, FREE_PRICE_LABEL, "Ingyenes belépés"
        label = ESTIMATED_PRICE_LABEL if is_marked_estimated else REAL_PRICE_LABEL
        return cost, label, f"Esemény belépő: {cost:,} Ft".replace(",", " ")

    price_min = event.get("price_min")
    if price_min is not None:
        val = float(price_min)
        if val <= 0:
            return 0, FREE_PRICE_LABEL, "Ingyenes belépés"
        currency = str(event.get("currency") or "EUR").upper()
        if currency == "HUF":
            cost = round(val * adults)
            formula = f"{round(val):,} Ft × {adults} fő".replace(",", " ")
        else:
            cost = round(val * adults * eur_huf_rate)
            formula = f"{val:.2f} {currency} × {adults} fő × {eur_huf_rate:.0f} Ft/EUR"
        label = ESTIMATED_PRICE_LABEL if is_marked_estimated else REAL_PRICE_LABEL
        return cost, label, formula

    if is_marked_estimated:
        return 0, ESTIMATED_PRICE_LABEL, "Becsült díj nem megadva"
    return 0, FREE_PRICE_LABEL, "Ingyenes / nyilvános program"


class DeepPoolDayPlannerService:
    """Phase 3: Door-to-Door Day-by-Day Planner & Derived Cost TripLedger."""

    @classmethod
    def build_door_to_door_plan(
        cls,
        destination: Dict[str, Any],
        out_flight: Dict[str, Any],
        in_flight: Dict[str, Any],
        accommodation: Dict[str, Any],
        outbound_transfer: Dict[str, Any],
        inbound_transfer: Dict[str, Any],
        baggage_estimate: Optional[Dict[str, Any]] = None,
        live_events: Optional[List[Dict[str, Any]]] = None,
        evergreen_pois: Optional[List[Dict[str, Any]]] = None,
        numbeo_rates: Optional[Dict[str, Any]] = None,
        logistics_preferences: Optional[Dict[str, Any]] = None,
        adults: int = 2,
        eur_huf_rate: float = 400.0,
    ) -> Dict[str, Any]:
        adults = max(1, int(adults or 1))
        eur_huf_rate = float(eur_huf_rate or 400.0)
        prefs = {**DEFAULT_LOGISTICS_PREFERENCES, **(logistics_preferences or {})}
        rates = numbeo_rates or {}
        baggage = baggage_estimate or {}
        events = list(live_events or [])
        pois = list(evergreen_pois or [])

        # Parse flight datetimes
        out_dep_dt = _parse_datetime(out_flight.get("out_dep_time") or out_flight.get("dep_time"))
        out_arr_dt = _parse_datetime(
            out_flight.get("out_arr_time") or out_flight.get("arr_time"),
            fallback=out_dep_dt + timedelta(hours=2),
        )
        in_dep_dt = _parse_datetime(
            in_flight.get("in_dep_time") or in_flight.get("dep_time") or in_flight.get("in_arr_time")
        )
        in_arr_dt = _parse_datetime(
            in_flight.get("in_arr_time") or in_flight.get("arr_time"),
            fallback=in_dep_dt + timedelta(hours=2),
        )

        start_date = out_dep_dt.date()
        end_date = in_arr_dt.date()
        if end_date < start_date:
            end_date = start_date

        total_days = (end_date - start_date).days + 1
        nights = max(0, total_days - 1)

        # Numbeo meal rates (support both *_eur and plain keys from numbeo_service.py)
        coffee_eur = float(rates.get("coffee_eur") or rates.get("coffee") or 2.8)
        meal_inexp_eur = float(rates.get("meal_inexpensive_eur") or rates.get("meal_inexpensive") or 14.0)
        meal_mid_eur = float(rates.get("meal_midrange_eur") or rates.get("meal_midrange") or 28.0)

        has_breakfast = bool(accommodation.get("breakfast") or accommodation.get("breakfast_included"))
        if has_breakfast:
            breakfast_pp_huf = 0
            breakfast_cost_huf = 0
            breakfast_label = "[Szállásban]"
            breakfast_formula = "Szállásár tartalmazza a reggelit (0 Ft)"
        else:
            breakfast_pp_huf = round(coffee_eur * 2.5 * eur_huf_rate)
            breakfast_cost_huf = round(coffee_eur * 2.5 * adults * eur_huf_rate)
            breakfast_label = ESTIMATED_PRICE_LABEL
            breakfast_formula = f"{coffee_eur:.2f} EUR (kávé) × 2.5 × {adults} fő × {eur_huf_rate:.0f} Ft/EUR"

        lunch_pp_huf = round(meal_inexp_eur * eur_huf_rate)
        lunch_cost_huf = round(meal_inexp_eur * adults * eur_huf_rate)
        lunch_formula = f"{meal_inexp_eur:.2f} EUR (olcsó étterem) × {adults} fő × {eur_huf_rate:.0f} Ft/EUR"

        dinner_pp_huf = round(meal_mid_eur * eur_huf_rate)
        dinner_cost_huf = round(meal_mid_eur * adults * eur_huf_rate)
        dinner_formula = f"{meal_mid_eur:.2f} EUR (középkategóriás vacsora) × {adults} fő × {eur_huf_rate:.0f} Ft/EUR"

        day_start_time = _parse_hhmm(prefs["day_start"], 9, 0)
        lunch_start, lunch_end = _parse_window(prefs["lunch_window"], "13:00", "14:00")
        dinner_start, dinner_end = _parse_window(prefs["dinner_window"], "19:30", "21:00")

        used_pois: Set[str] = set()
        used_events: Set[str] = set()
        scheduled_events_for_ledger: List[Dict[str, Any]] = []
        meal_counts = {"breakfast": 0, "lunch": 0, "dinner": 0}

        def pop_next_poi() -> Optional[Dict[str, Any]]:
            for poi in pois:
                key = _poi_identity(poi)
                if key not in used_pois:
                    used_pois.add(key)
                    return poi
            return None

        def pop_matching_event(target_date: date, time_bucket: str) -> Optional[Dict[str, Any]]:
            """Find an unused live_event matching target_date and bucket ('daytime' | 'evening' | 'any')."""
            for ev in events:
                key = _event_identity(ev)
                if key in used_events:
                    continue
                ev_dt_raw = ev.get("start_datetime") or ev.get("event_date") or ev.get("date")
                if not ev_dt_raw:
                    continue
                try:
                    ev_dt = _parse_datetime(ev_dt_raw)
                except ValueError:
                    continue
                if ev_dt.date() != target_date:
                    continue
                if time_bucket == "daytime" and ev_dt.hour >= 17:
                    continue
                if time_bucket == "evening" and ev_dt.hour < 17:
                    continue
                used_events.add(key)
                return ev
            return None

        def make_poi_slot(poi: Dict[str, Any], slot_type: str, time_range: str) -> Dict[str, Any]:
            title = poi.get("name") or poi.get("canonical_name") or poi.get("title") or "Látnivaló"
            oh_status = _resolve_opening_hours_status(poi)
            return {
                "slot_type": slot_type,
                "time": time_range,
                "title": title,
                "subtitle": poi.get("category") or "Evergreen POI",
                "poi_id": poi.get("id") or poi.get("poi_id") or poi.get("entity_id"),
                "category": poi.get("category"),
                "opening_hours": poi.get("opening_hours"),
                "opening_hours_status": oh_status,
                "cost_huf": 0,
                "price_label": FREE_PRICE_LABEL,
                "formula_explanation": "Városi látnivaló / séta",
            }

        def make_event_slot(ev: Dict[str, Any], slot_type: str, fallback_time: str) -> Dict[str, Any]:
            ev_dt = _parse_datetime(ev.get("start_datetime") or ev.get("event_date") or ev.get("date"))
            has_explicit_time = bool(ev.get("start_datetime")) or (
                bool(ev.get("event_date")) and (ev_dt.hour != 0 or ev_dt.minute != 0)
            )
            time_str = _fmt_time(ev_dt) if has_explicit_time else fallback_time
            if ev.get("end_datetime"):
                end_dt = _parse_datetime(ev["end_datetime"])
                time_str = f"{_fmt_time(ev_dt)} - {_fmt_time(end_dt)}"
            cost_huf, price_label, formula = _resolve_event_cost_huf(ev, adults, eur_huf_rate)
            slot = {
                "slot_type": slot_type,
                "time": time_str,
                "title": ev.get("title") or ev.get("name") or "Élő program",
                "subtitle": ev.get("venue_name") or (ev.get("venue") or {}).get("name") or ev.get("category") or "Live Event",
                "event_id": ev.get("id") or ev.get("event_id") or ev.get("entity_id"),
                "category": ev.get("category"),
                "source": ev.get("source"),
                "source_url": ev.get("source_url"),
                "start_datetime": ev.get("start_datetime"),
                "is_live_event": True,
                "cost_huf": cost_huf,
                "price_label": price_label,
                "formula_explanation": formula,
            }
            scheduled_events_for_ledger.append(slot)
            return slot

        def make_meal_slot(meal_type: str, time_range: str) -> Dict[str, Any]:
            meal_counts[meal_type] += 1
            if meal_type == "breakfast":
                if has_breakfast:
                    bf_breakdown = [{"label": f"1 reggeli × {adults} fő × 0 Ft (szállásban)", "amount_huf": 0}]
                else:
                    bf_breakdown = [{
                        "label": f"1 reggeli × {adults} fő × {breakfast_pp_huf:,} Ft".replace(",", " "),
                        "detail": f"Numbeo kávé/pékség ({coffee_eur:.2f} EUR × 2.5 × {eur_huf_rate:.0f} Ft/EUR)",
                        "amount_huf": breakfast_cost_huf,
                    }]
                return {
                    "slot_type": "breakfast",
                    "time": time_range,
                    "title": "Reggeli" + (" (Szállás)" if has_breakfast else " (Kávézó / Pékség)"),
                    "subtitle": "Napi indítás",
                    "cost_huf": breakfast_cost_huf,
                    "price_label": breakfast_label,
                    "formula_explanation": breakfast_formula,
                    "breakdown": bf_breakdown,
                }
            if meal_type == "lunch":
                return {
                    "slot_type": "lunch",
                    "time": time_range,
                    "title": "Ebéd",
                    "subtitle": "Helyi bisztró / olcsóbb étterem",
                    "cost_huf": lunch_cost_huf,
                    "price_label": ESTIMATED_PRICE_LABEL,
                    "formula_explanation": lunch_formula,
                    "breakdown": [{
                        "label": f"1 ebéd × {adults} fő × {lunch_pp_huf:,} Ft".replace(",", " "),
                        "detail": f"Numbeo olcsó étterem ({meal_inexp_eur:.2f} EUR × {eur_huf_rate:.0f} Ft/EUR)",
                        "amount_huf": lunch_cost_huf,
                    }],
                }
            return {
                "slot_type": "dinner",
                "time": time_range,
                "title": "Vacsora",
                "subtitle": "Középkategóriás étterem",
                "cost_huf": dinner_cost_huf,
                "price_label": ESTIMATED_PRICE_LABEL,
                "formula_explanation": dinner_formula,
                "breakdown": [{
                    "label": f"1 vacsora × {adults} fő × {dinner_pp_huf:,} Ft".replace(",", " "),
                    "detail": f"Numbeo középkategóriás ({meal_mid_eur:.2f} EUR × {eur_huf_rate:.0f} Ft/EUR)",
                    "amount_huf": dinner_cost_huf,
                }],
            }

        hotel_name = accommodation.get("name") or "Kiválasztott szállás"
        city_name = destination.get("city") or destination.get("name") or "Célállomás"
        itinerary_days: List[Dict[str, Any]] = []

        for day_idx in range(total_days):
            current_date = start_date + timedelta(days=day_idx)
            date_iso = current_date.isoformat()
            is_first = day_idx == 0
            is_last = day_idx == total_days - 1
            slots: List[Dict[str, Any]] = []

            if is_first:
                # Day 1: Takeoff -> Landing + Outbound Transfer -> Check-in -> Optional Evening Event -> Dinner
                out_dep_ap = out_flight.get("dep_airport") or out_flight.get("origin") or "BUD"
                out_arr_ap = out_flight.get("arr_airport") or out_flight.get("destination") or city_name
                slots.append({
                    "slot_type": "flight_outbound",
                    "time": f"{_fmt_time(out_dep_dt)} - {_fmt_time(out_arr_dt)}",
                    "title": f"Odautazás repülővel ({out_dep_ap} → {out_arr_ap})",
                    "subtitle": f"{out_flight.get('airline', 'Légitársaság')} • {out_flight.get('stops', 0)} átszállás",
                    "cost_huf": 0,
                    "price_label": REAL_PRICE_LABEL,
                    "formula_explanation": "Lásd a Repjegy tételnél a költségkönyvelésben",
                })

                tr_min = int(outbound_transfer.get("transit_time_min") or 35)
                tr_end_dt = out_arr_dt + timedelta(minutes=tr_min)
                slots.append({
                    "slot_type": "transfer_outbound",
                    "time": f"{_fmt_time(out_arr_dt)} - {_fmt_time(tr_end_dt)}",
                    "title": f"Reptéri transzfer a szállásra ({outbound_transfer.get('mode', 'transit')})",
                    "subtitle": f"{outbound_transfer.get('airport_code', out_arr_ap)} → {hotel_name} (~{tr_min} perc)",
                    "airport_code": outbound_transfer.get("airport_code", out_arr_ap),
                    "distance_km": outbound_transfer.get("distance_km"),
                    "mode": outbound_transfer.get("mode", "transit"),
                    "transit_time_min": tr_min,
                    "cost_huf": round(float(outbound_transfer.get("cost_huf") or 0)),
                    "price_label": ESTIMATED_PRICE_LABEL,
                    "formula_explanation": outbound_transfer.get("formula_explanation") or "Reptéri transzfer becslés",
                })

                checkin_dt = tr_end_dt + timedelta(minutes=15)
                slots.append({
                    "slot_type": "check_in",
                    "time": _fmt_time(checkin_dt),
                    "title": f"Check-in: {hotel_name}",
                    "subtitle": "Csomagok elhelyezése, felfrissülés",
                    "cost_huf": 0,
                    "price_label": REAL_PRICE_LABEL,
                    "formula_explanation": "Lásd a Szállás tételnél",
                })

                if not is_last:
                    slots.append(make_meal_slot("dinner", f"{dinner_start} - {dinner_end}"))
                    evening_ev = pop_matching_event(current_date, "evening")
                    if evening_ev:
                        slots.append(make_event_slot(evening_ev, "live_event", f"{dinner_end} - 23:30"))

            if not is_first and not is_last:
                # Middle Days: Breakfast -> Morning POI -> Lunch -> Afternoon POI -> Dinner -> Evening Live Event
                bf_start = _add_minutes(day_start_time, -45)
                bf_end = _fmt_time(datetime.combine(current_date, day_start_time))
                slots.append(make_meal_slot("breakfast", f"{bf_start} - {bf_end}"))

                morning_ev = pop_matching_event(current_date, "daytime")
                if morning_ev:
                    slots.append(make_event_slot(morning_ev, "poi_morning", f"{bf_end} - {lunch_start}"))
                else:
                    m_poi = pop_next_poi()
                    if m_poi:
                        slots.append(make_poi_slot(m_poi, "poi_morning", f"{bf_end} - {lunch_start}"))

                slots.append(make_meal_slot("lunch", f"{lunch_start} - {lunch_end}"))

                afternoon_ev = pop_matching_event(current_date, "daytime")
                if afternoon_ev:
                    slots.append(make_event_slot(afternoon_ev, "poi_afternoon", f"{lunch_end} - 17:30"))
                else:
                    a_poi = pop_next_poi()
                    if a_poi:
                        slots.append(make_poi_slot(a_poi, "poi_afternoon", f"{lunch_end} - 17:30"))

                slots.append(make_meal_slot("dinner", f"{dinner_start} - {dinner_end}"))

                evening_ev = pop_matching_event(current_date, "evening")
                if evening_ev:
                    slots.append(make_event_slot(evening_ev, "live_event", f"{dinner_end} - 23:59"))

            if is_last and not is_first:
                # Last Day: Breakfast -> Check-out -> Morning POI (only if flight is afternoon/evening) -> Inbound Transfer -> Return Flight
                bf_start = _add_minutes(day_start_time, -45)
                bf_end = _fmt_time(datetime.combine(current_date, day_start_time))
                slots.append(make_meal_slot("breakfast", f"{bf_start} - {bf_end}"))

                slots.append({
                    "slot_type": "check_out",
                    "time": bf_end,
                    "title": f"Check-out: {hotel_name}",
                    "subtitle": "Kijelentkezés / csomagmegőrzés",
                    "cost_huf": 0,
                    "price_label": REAL_PRICE_LABEL,
                    "formula_explanation": "Szállás része",
                })

                if in_dep_dt.hour >= 13:
                    m_poi = pop_next_poi()
                    if m_poi:
                        slots.append(make_poi_slot(m_poi, "poi_morning", f"{bf_end} - 12:00"))

            if is_last:
                tr_in_min = int(inbound_transfer.get("transit_time_min") or 35)
                airport_buffer_min = 90
                tr_in_end_dt = in_dep_dt - timedelta(minutes=airport_buffer_min)
                tr_in_start_dt = tr_in_end_dt - timedelta(minutes=tr_in_min)
                in_dep_ap = in_flight.get("dep_airport") or out_flight.get("arr_airport") or city_name
                in_arr_ap = in_flight.get("arr_airport") or out_flight.get("dep_airport") or "BUD"

                slots.append({
                    "slot_type": "transfer_inbound",
                    "time": f"{_fmt_time(tr_in_start_dt)} - {_fmt_time(tr_in_end_dt)}",
                    "title": f"Reptéri transzfer vissza ({inbound_transfer.get('mode', 'transit')})",
                    "subtitle": f"{hotel_name} → {inbound_transfer.get('airport_code', in_dep_ap)} (~{tr_in_min} perc)",
                    "airport_code": inbound_transfer.get("airport_code", in_dep_ap),
                    "distance_km": inbound_transfer.get("distance_km"),
                    "mode": inbound_transfer.get("mode", "transit"),
                    "transit_time_min": tr_in_min,
                    "cost_huf": round(float(inbound_transfer.get("cost_huf") or 0)),
                    "price_label": ESTIMATED_PRICE_LABEL,
                    "formula_explanation": inbound_transfer.get("formula_explanation") or "Reptéri transzfer becslés",
                })

                slots.append({
                    "slot_type": "flight_inbound",
                    "time": f"{_fmt_time(in_dep_dt)} - {_fmt_time(in_arr_dt)}",
                    "title": f"Hazautazás repülővel ({in_dep_ap} → {in_arr_ap})",
                    "subtitle": f"{in_flight.get('airline', 'Légitársaság')} • {in_flight.get('stops', 0)} átszállás",
                    "cost_huf": 0,
                    "price_label": REAL_PRICE_LABEL,
                    "formula_explanation": "Lásd a Repjegy tételnél a költségkönyvelésben",
                })

            day_label = "Érkezés napja" if is_first else ("Hazautazás napja" if is_last else f"{day_idx + 1}. nap")
            itinerary_days.append({
                "day_number": day_idx + 1,
                "date": date_iso,
                "day_label": day_label,
                "slots": slots,
            })

        # Build TripLedger
        ledger = cls._build_ledger(
            out_flight=out_flight,
            in_flight=in_flight,
            baggage=baggage,
            outbound_transfer=outbound_transfer,
            inbound_transfer=inbound_transfer,
            accommodation=accommodation,
            nights=nights,
            scheduled_events=scheduled_events_for_ledger,
            meal_counts=meal_counts,
            breakfast_cost_huf=breakfast_cost_huf,
            lunch_cost_huf=lunch_cost_huf,
            dinner_cost_huf=dinner_cost_huf,
            breakfast_pp_huf=breakfast_pp_huf,
            lunch_pp_huf=lunch_pp_huf,
            dinner_pp_huf=dinner_pp_huf,
            has_breakfast=has_breakfast,
            adults=adults,
        )

        total_huf = sum(item["amount_huf"] for item in ledger)
        real_total_huf = sum(item["amount_huf"] for item in ledger if item["price_label"] == REAL_PRICE_LABEL)
        estimated_total_huf = sum(item["amount_huf"] for item in ledger if item["price_label"] == ESTIMATED_PRICE_LABEL)

        summary = {
            "total_huf": total_huf,
            "per_person_huf": round(total_huf / adults),
            "real_total_huf": real_total_huf,
            "estimated_total_huf": estimated_total_huf,
            "adults": adults,
            "nights": nights,
            "days_count": total_days,
            "eur_huf_rate": eur_huf_rate,
        }

        return {
            "destination": destination,
            "itinerary_days": itinerary_days,
            "ledger": ledger,
            "summary": summary,
        }

    @staticmethod
    def _build_ledger(
        out_flight: Dict[str, Any],
        in_flight: Dict[str, Any],
        baggage: Dict[str, Any],
        outbound_transfer: Dict[str, Any],
        inbound_transfer: Dict[str, Any],
        accommodation: Dict[str, Any],
        nights: int,
        scheduled_events: List[Dict[str, Any]],
        meal_counts: Dict[str, int],
        breakfast_cost_huf: int,
        lunch_cost_huf: int,
        dinner_cost_huf: int,
        has_breakfast: bool,
        adults: int,
        breakfast_pp_huf: Optional[int] = None,
        lunch_pp_huf: Optional[int] = None,
        dinner_pp_huf: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        ledger: List[Dict[str, Any]] = []
        bf_pp = breakfast_pp_huf if breakfast_pp_huf is not None else round(breakfast_cost_huf / max(1, adults))
        lu_pp = lunch_pp_huf if lunch_pp_huf is not None else round(lunch_cost_huf / max(1, adults))
        di_pp = dinner_pp_huf if dinner_pp_huf is not None else round(dinner_cost_huf / max(1, adults))

        # 1. Repjegy ([Valós ár])
        if out_flight.get("roundtrip_price_huf") is not None:
            flight_total = round(float(out_flight["roundtrip_price_huf"]))
        elif out_flight.get("total_price_huf") is not None and in_flight.get("total_price_huf") is None:
            flight_total = round(float(out_flight["total_price_huf"]))
        else:
            out_p = float(out_flight.get("price_huf") or out_flight.get("total_price_huf") or 0)
            in_p = float(in_flight.get("price_huf") or in_flight.get("total_price_huf") or 0)
            flight_total = round(out_p + in_p)

        ledger.append({
            "key": "flight",
            "category": "flight",
            "label": "Repjegy",
            "amount_huf": flight_total,
            "price_label": REAL_PRICE_LABEL,
            "is_estimated": False,
            "formula_explanation": f"Oda-vissza repülőjegy {adults} főre",
            "breakdown": [{"label": f"Oda-vissza repülőjegy ({adults} fő)", "amount_huf": flight_total}],
        })

        # 2. Poggyász ([Becsült] if > 0)
        baggage_cost = round(float(baggage.get("estimated_cost_huf") or baggage.get("cost_huf") or 0))
        if baggage_cost > 0:
            ledger.append({
                "key": "baggage",
                "category": "baggage",
                "label": "Poggyász",
                "amount_huf": baggage_cost,
                "price_label": ESTIMATED_PRICE_LABEL,
                "is_estimated": True,
                "formula_explanation": baggage.get("formula_explanation") or "Kabinbőrönd / feladott poggyász becslés",
                "breakdown": [{"label": baggage.get("formula_explanation") or "Poggyász becslés", "amount_huf": baggage_cost}],
            })

        # 3. Oda-vissza reptéri transzfer ([Becsült])
        out_tr_cost = round(float(outbound_transfer.get("cost_huf") or 0))
        in_tr_cost = round(float(inbound_transfer.get("cost_huf") or 0))
        tr_total = out_tr_cost + in_tr_cost
        tr_formula = (
            f"Oda ({outbound_transfer.get('mode', 'transit')}): "
            f"{outbound_transfer.get('formula_explanation', f'{out_tr_cost} Ft')} | "
            f"Vissza ({inbound_transfer.get('mode', 'transit')}): "
            f"{inbound_transfer.get('formula_explanation', f'{in_tr_cost} Ft')}"
        )
        ledger.append({
            "key": "transfer",
            "category": "transfer",
            "label": "Oda-vissza reptéri transzfer",
            "amount_huf": tr_total,
            "price_label": ESTIMATED_PRICE_LABEL,
            "is_estimated": True,
            "formula_explanation": tr_formula,
            "breakdown": [
                {"label": "Érkezési transzfer", "amount_huf": out_tr_cost},
                {"label": "Hazaindulási transzfer", "amount_huf": in_tr_cost},
            ],
        })

        # 4. Szállás ([Valós ár])
        stay_total = round(float(accommodation.get("total_price_huf") or accommodation.get("price_total_huf") or accommodation.get("price_huf") or 0))
        ledger.append({
            "key": "accommodation",
            "category": "accommodation",
            "label": "Szállás",
            "amount_huf": stay_total,
            "price_label": REAL_PRICE_LABEL,
            "is_estimated": False,
            "formula_explanation": f"{accommodation.get('name', 'Szállás')} ({nights} éjszaka)",
            "breakdown": (
                [{"label": f"{nights} éjszaka × {round(stay_total / max(1, nights)):,} Ft/éj".replace(",", " "), "amount_huf": stay_total}]
                if nights > 0
                else []
            ),
        })

        # 5. Programbelépők ([Valós ár] / Ingyenes / [Becsült] only if marked)
        real_events = [e for e in scheduled_events if e["price_label"] == REAL_PRICE_LABEL and e["cost_huf"] > 0]
        est_events = [e for e in scheduled_events if e["price_label"] == ESTIMATED_PRICE_LABEL and e["cost_huf"] > 0]
        free_events = [e for e in scheduled_events if e["cost_huf"] == 0]

        if real_events:
            real_ev_total = sum(e["cost_huf"] for e in real_events)
            titles = ", ".join(e["title"] for e in real_events)
            ledger.append({
                "key": "events_real",
                "category": "events",
                "label": "Programbelépők",
                "amount_huf": real_ev_total,
                "price_label": REAL_PRICE_LABEL,
                "is_estimated": False,
                "formula_explanation": f"Élő programok: {titles}",
                "breakdown": [{"label": e["title"], "amount_huf": e["cost_huf"]} for e in real_events],
            })
        if est_events:
            est_ev_total = sum(e["cost_huf"] for e in est_events)
            titles = ", ".join(e["title"] for e in est_events)
            ledger.append({
                "key": "events_estimated",
                "category": "events",
                "label": "Programbelépők (becsült)",
                "amount_huf": est_ev_total,
                "price_label": ESTIMATED_PRICE_LABEL,
                "is_estimated": True,
                "formula_explanation": f"Becsült programbelépők: {titles}",
                "breakdown": [{"label": e["title"], "amount_huf": e["cost_huf"]} for e in est_events],
            })
        if not real_events and not est_events and free_events:
            ledger.append({
                "key": "events_free",
                "category": "events",
                "label": "Programbelépők",
                "amount_huf": 0,
                "price_label": FREE_PRICE_LABEL,
                "is_estimated": False,
                "formula_explanation": "Ingyenes városi programok / látnivalók",
                "breakdown": [{"label": e["title"], "amount_huf": 0} for e in free_events],
            })

        # 6. Napi étkezések ([Becsült] with Numbeo formula)
        meals_total = (
            meal_counts["breakfast"] * breakfast_cost_huf
            + meal_counts["lunch"] * lunch_cost_huf
            + meal_counts["dinner"] * dinner_cost_huf
        )
        bf_note = "0 Ft (szállásban)" if has_breakfast else f"{meal_counts['breakfast']}×{breakfast_cost_huf} Ft"
        meals_formula = (
            f"Numbeo becslés ({adults} fő): Reggeli ({bf_note}), "
            f"Ebéd ({meal_counts['lunch']}×{lunch_cost_huf} Ft), "
            f"Vacsora ({meal_counts['dinner']}×{dinner_cost_huf} Ft)"
        )
        ledger.append({
            "key": "meals",
            "category": "meals",
            "label": "Napi étkezések",
            "amount_huf": meals_total,
            "price_label": ESTIMATED_PRICE_LABEL,
            "is_estimated": True,
            "formula_explanation": meals_formula,
            "breakdown": [
                {
                    "label": (
                        f"{meal_counts['breakfast']} reggeli × {adults} fő × {0 if has_breakfast else bf_pp:,} Ft".replace(",", " ")
                        + (" (szállásban)" if has_breakfast else "")
                    ),
                    "amount_huf": meal_counts["breakfast"] * breakfast_cost_huf,
                },
                {
                    "label": f"{meal_counts['lunch']} ebéd × {adults} fő × {lu_pp:,} Ft".replace(",", " "),
                    "amount_huf": meal_counts["lunch"] * lunch_cost_huf,
                },
                {
                    "label": f"{meal_counts['dinner']} vacsora × {adults} fő × {di_pp:,} Ft".replace(",", " "),
                    "amount_huf": meal_counts["dinner"] * dinner_cost_huf,
                },
            ],
        })

        return ledger
