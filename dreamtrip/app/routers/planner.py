import asyncio
import os
import time
from fastapi import APIRouter, Request, BackgroundTasks, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from typing import List, Dict, Optional, Any
from datetime import datetime, timedelta, timezone
from pydantic import BaseModel, Field, model_validator

def _get_future_date(days: int = 21) -> datetime:
    return datetime.now(timezone.utc).date() + timedelta(days=days)

def _get_default_month() -> str:
    return str(_get_future_date(21).month)

def _get_default_year() -> int:
    return _get_future_date(21).year

def _get_default_checkin() -> str:
    return _get_future_date(21).strftime("%Y-%m-%d")

def _get_default_checkout() -> str:
    return _get_future_date(28).strftime("%Y-%m-%d")


from app.core.config import templates, IS_PRODUCTION
from app.core.auth import get_current_user, is_dummy_mode_allowed, is_advisor_user, get_user_role
from app.models.models import UnifiedTrip
from app.services.planner_service import (
    calculate_planner_destinations_sync,
    search_and_rank_planner_flights
)
from app.services.dummy_planner_service import (
    generate_dummy_destinations,
    generate_dummy_flights,
    generate_dummy_stays
)
from app.services.exchange_service import get_eur_huf_rate
from app.services.analytics_service import record_telemetry_event
from app.scrapers.accommodation_scraper import get_all_stays, parse_accommodation_results

router = APIRouter(tags=["Master Planner"])


# In-memory status & active trips
planner_dest_status: Dict[str, Any] = {}
active_trips: Dict[str, Any] = {}

# Pydantic Schemas
class MasterPlannerIntake(BaseModel):
    origin: str = "Budapest"
    date_mode: str = "month"
    month: str = Field(default_factory=_get_default_month)
    year: int = Field(default_factory=_get_default_year)
    duration: int = 7
    exact_out_date: Optional[str] = None
    exact_in_date: Optional[str] = None
    out_from: Optional[str] = None
    out_to: Optional[str] = None
    in_from: Optional[str] = None
    in_to: Optional[str] = None
    min_stay: Optional[int] = None
    max_stay: Optional[int] = None
    adults: int = 2
    children: int = 0
    target_temp: float = 24.0
    min_safety: int = 50
    preferred_regions: Optional[List[str]] = None
    exclusions: Optional[List[str]] = None
    flight_direct_only: bool = False
    flight_max_stops: int = 1
    preferred_departure_time: str = "any"
    max_flight_duration_h: Optional[float] = None
    out_time_min: Optional[str] = None
    out_time_max: Optional[str] = None
    in_time_min: Optional[str] = None
    in_time_max: Optional[str] = None
    preferred_out_time: Optional[str] = None
    preferred_in_time: Optional[str] = None
    flight_weights: Optional[Dict[str, float]] = None
    hotel_min_stars: int = 3
    hotel_min_rating: float = 7.5
    hotel_types: Optional[List[str]] = None
    breakfast: bool = False
    amenities: Optional[List[str]] = None
    weight_total_cost: float = 25.0
    weight_weather: float = 25.0
    weight_safety: float = 25.0
    weight_experience: float = 25.0
    ahp_comparisons: Optional[Dict[str, float]] = None
    ahp_weights: Optional[Dict[str, float]] = None
    # Level 2: Élménykategória-preferenciák (0-100 skálán, opcionális)
    experience_preferences: Optional[Dict[str, float]] = None
    # Logisztikai preferenciák (opcionális)
    logistics_preferences: Optional[Dict[str, Any]] = None
    dummy_mode: Optional[bool] = False

class PlannerFlightSearchRequest(BaseModel):
    origin: str = "Budapest"
    destination: str = "Róma"
    date_mode: str = "month"
    month: int = Field(default_factory=lambda: int(_get_default_month()))
    year: int = Field(default_factory=_get_default_year)
    duration: int = 7
    exact_out_date: Optional[str] = None
    exact_in_date: Optional[str] = None
    out_from: Optional[str] = None
    out_to: Optional[str] = None
    in_from: Optional[str] = None
    in_to: Optional[str] = None
    min_stay: Optional[int] = None
    max_stay: Optional[int] = None
    adults: int = 2
    children: int = 0
    direct_only: bool = False
    max_stops: int = 1
    departure_pref: str = "any"
    max_duration_h: Optional[float] = None
    weights: Optional[Dict[str, float]] = None
    promethee_params: Optional[Dict[str, Any]] = None
    preferred_out_days: Optional[List[int]] = None
    preferred_in_days: Optional[List[int]] = None
    preferred_out_time: Optional[str] = None
    preferred_in_time: Optional[str] = None
    out_time_min: Optional[str] = None
    out_time_max: Optional[str] = None
    in_time_min: Optional[str] = None
    in_time_max: Optional[str] = None
    flight_weights: Optional[Dict[str, float]] = None
    dummy_mode: Optional[bool] = False

    @model_validator(mode="before")
    @classmethod
    def _unify_flight_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            d = dict(data)
            if d.get("direct_only") is None and d.get("flight_direct_only") is not None:
                d["direct_only"] = d["flight_direct_only"]
            if d.get("max_stops") is None and d.get("flight_max_stops") is not None:
                d["max_stops"] = d["flight_max_stops"]
            if d.get("max_duration_h") is None and d.get("max_flight_duration_h") is not None:
                d["max_duration_h"] = d["max_flight_duration_h"]
            return d
        return data

class PlannerStaySearchRequest(BaseModel):
    city: str = "Róma"
    country: Optional[str] = "Olaszország"
    checkin: Optional[str] = None
    checkout: Optional[str] = None
    stay_nights: Optional[int] = None
    adults: int = 2
    min_stars: int = 3
    min_rating: float = 7.5
    price_min: float = 0.0
    price_max: Optional[float] = None
    hotel_types: Optional[List[str]] = None
    breakfast: bool = False
    amenities: Optional[List[str]] = None
    dummy_mode: Optional[bool] = False

# Background Task
def run_planner_destinations_task(user_key: str, data: MasterPlannerIntake, is_dummy: bool = False, session_id: Optional[str] = None):
    global planner_dest_status
    planner_dest_status[user_key] = {
        "status": "running",
        "progress": 25,
        "status_text": "[Szimulációs mód] Célállomások gyors betöltése..." if is_dummy else "Célállomások éghajlati és repülési adatainak elemzése..."
    }
    try:
        if is_dummy:
            time.sleep(0.35)
            results = generate_dummy_destinations(data)
            planner_dest_status[user_key] = {
                "status": "done",
                "progress": 100,
                "count": len(results),
                "results": results,
                "is_dummy": True
            }
            record_telemetry_event(
                user_id=user_key.replace("planner_", ""),
                session_id=session_id,
                event_type="search_completed",
                module="destination_matcher",
                search_params={
                    "origin": data.origin,
                    "month": data.month,
                    "duration": data.duration,
                    "adults": data.adults,
                    "dummy_mode": True
                },
                results_count=len(results),
                success=True
            )
            return

        def on_prog(p, txt):
            planner_dest_status[user_key]["progress"] = p
            planner_dest_status[user_key]["status_text"] = txt

        weights = data.ahp_weights or {
            "total_cost": getattr(data, "weight_total_cost", 25.0),
            "weather": data.weight_weather,
            "safety": data.weight_safety,
            "experience": getattr(data, "weight_experience", 25.0)
        }

        m_int = 9
        try:
            if data.month != "any":
                m_int = int(data.month)
        except Exception:
            m_int = 9

        results = calculate_planner_destinations_sync(
            origin=data.origin,
            adults=data.adults,
            children=data.children,
            date_mode=data.date_mode,
            month=m_int,
            duration_days=data.duration,
            exact_out_date=data.exact_out_date,
            exact_in_date=data.exact_in_date,
            out_from=data.out_from,
            out_to=data.out_to,
            in_from=data.in_from,
            in_to=data.in_to,
            min_stay=data.min_stay,
            max_stay=data.max_stay,
            year=data.year,
            target_temp=data.target_temp,
            min_safety=data.min_safety,
            preferred_regions=data.preferred_regions,
            exclusions=data.exclusions,
            weights=weights,
            ahp_comparisons=data.ahp_comparisons,
            experience_preferences=data.experience_preferences,
            progress_callback=on_prog
        )

        planner_dest_status[user_key] = {
            "status": "done",
            "progress": 100,
            "count": len(results),
            "results": results
        }
        record_telemetry_event(
            user_id=user_key.replace("planner_", ""),
            session_id=session_id,
            event_type="search_completed",
            module="destination_matcher",
            search_params={
                "origin": data.origin,
                "month": data.month,
                "duration": data.duration,
                "adults": data.adults,
                "target_temp": data.target_temp,
                "min_safety": data.min_safety
            },
            results_count=len(results),
            success=True
        )
    except Exception as e:
        print(f"[PLANNER ERROR] {e}")
        planner_dest_status[user_key] = {
            "status": "error",
            "progress": 0,
            "error": str(e)
        }
        record_telemetry_event(
            user_id=user_key.replace("planner_", ""),
            session_id=session_id,
            event_type="search_completed",
            module="destination_matcher",
            search_params={"origin": data.origin, "month": data.month},
            success=False,
            error_message=str(e)
        )

# HTML View
@router.get("/planner", response_class=HTMLResponse)
async def master_planner_page(request: Request):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/", status_code=303)
    dummy_allowed = is_dummy_mode_allowed(user)
    is_advisor = is_advisor_user(user)
    role = get_user_role(user)
    return templates.TemplateResponse("planner/planner_wizard.html", {
        "request": request,
        "user": user,
        "role": role,
        "is_advisor": is_advisor,
        "dummy_mode_allowed": dummy_allowed,
        "is_production": IS_PRODUCTION
    })


@router.get("/planner-mockup", response_class=HTMLResponse)
async def master_planner_mockup_page(request: Request):
    """Standalone interactive 3-step progressive wireframe mockup (no auth redirect)."""
    return templates.TemplateResponse("planner/planner_mockup.html", {
        "request": request
    })


# API Endpoints
@router.post("/api/planner/init-destinations")
async def init_planner_destinations(data: MasterPlannerIntake, background_tasks: BackgroundTasks, request: Request):
    user = get_current_user(request) or "guest_planner"
    session_id = request.headers.get("x-session-id") or request.cookies.get("optivoya_session_id")
    user_key = f"planner_{user}"
    is_dummy = is_dummy_mode_allowed(user) and (
        bool(data.dummy_mode)
        or request.headers.get("x-planner-dummy-mode") == "true"
        or request.cookies.get("planner_dummy_mode") == "1"
        or request.query_params.get("dummy") == "1"
    )
    planner_dest_status[user_key] = {
        "status": "running",
        "progress": 0,
        "status_text": "[Szimulációs mód] Célállomások indítása..." if is_dummy else "Keresés indítása..."
    }
    background_tasks.add_task(run_planner_destinations_task, user_key, data, is_dummy, session_id)
    return JSONResponse({"status": "ok", "message": "Destination calculation started", "is_dummy": is_dummy})

@router.get("/api/planner/destinations-status")
async def get_planner_destinations_status(request: Request):
    user = get_current_user(request) or "guest_planner"
    user_key = f"planner_{user}"
    return JSONResponse(planner_dest_status.get(user_key, {"status": "idle"}))

@router.post("/api/planner/search-flights")
async def api_planner_search_flights(req: PlannerFlightSearchRequest, request: Request):
    t0 = time.perf_counter()
    user = get_current_user(request) or "guest_planner"
    session_id = request.headers.get("x-session-id") or request.cookies.get("optivoya_session_id")
    is_dummy = is_dummy_mode_allowed(user) and (
        bool(req.dummy_mode)
        or request.headers.get("x-planner-dummy-mode") == "true"
        or request.cookies.get("planner_dummy_mode") == "1"
        or request.query_params.get("dummy") == "1"
    )
    if is_dummy:
        flights = generate_dummy_flights(req)
        duration_ms = round((time.perf_counter() - t0) * 1000, 1)
        record_telemetry_event(
            user_id=user,
            session_id=session_id,
            event_type="search_completed",
            module="flight_intelligence",
            search_params={
                "origin": req.origin,
                "destination": req.destination,
                "dummy_mode": True
            },
            duration_ms=duration_ms,
            results_count=len(flights),
            success=True
        )
        return JSONResponse({"status": "ok", "count": len(flights), "flights": flights, "is_dummy": True})

    try:
        flights = search_and_rank_planner_flights(
            origin=req.origin,
            destination=req.destination,
            date_mode=req.date_mode,
            month=req.month,
            duration_days=req.duration,
            exact_out_date=req.exact_out_date,
            exact_in_date=req.exact_in_date,
            out_from=req.out_from,
            out_to=req.out_to,
            in_from=req.in_from,
            in_to=req.in_to,
            min_stay=req.min_stay,
            max_stay=req.max_stay,
            adults=req.adults,
            children=req.children,
            direct_only=req.direct_only,
            max_stops=req.max_stops,
            year=req.year,
            departure_pref=req.departure_pref,
            max_duration_h=req.max_duration_h,
            weights=req.weights,
            promethee_params=req.promethee_params,
            preferred_out_days=req.preferred_out_days,
            preferred_in_days=req.preferred_in_days,
            preferred_out_time=req.preferred_out_time,
            preferred_in_time=req.preferred_in_time,
            out_time_min=req.out_time_min,
            out_time_max=req.out_time_max,
            in_time_min=req.in_time_min,
            in_time_max=req.in_time_max,
            flight_weights=req.flight_weights
        )

        duration_ms = round((time.perf_counter() - t0) * 1000, 1)
        record_telemetry_event(
            user_id=user,
            session_id=session_id,
            event_type="search_completed",
            module="flight_intelligence",
            search_params={
                "origin": req.origin,
                "destination": req.destination,
                "date_mode": req.date_mode,
                "month": req.month,
                "duration": req.duration,
                "adults": req.adults
            },
            duration_ms=duration_ms,
            results_count=len(flights),
            success=True
        )

        return JSONResponse({"status": "ok", "count": len(flights), "flights": flights})
    except Exception as e:
        print(f"[PLANNER FLIGHT ERROR] {e}")
        record_telemetry_event(
            user_id=user,
            session_id=session_id,
            event_type="search_completed",
            module="flight_intelligence",
            search_params={"origin": req.origin, "destination": req.destination},
            success=False,
            error_message=str(e)
        )
        return JSONResponse({"status": "error", "error": str(e)}, status_code=500)


_PLANNER_STAYS_CACHE: Dict[str, List[Dict[str, Any]]] = {}

@router.post("/api/planner/search-stays")
async def api_planner_search_stays(req: PlannerStaySearchRequest, request: Request):
    t_start = time.perf_counter()
    user = get_current_user(request) or "guest_planner"
    session_id = request.headers.get("x-session-id") or request.cookies.get("optivoya_session_id")
    is_dummy = is_dummy_mode_allowed(user) and (
        bool(req.dummy_mode)
        or request.headers.get("x-planner-dummy-mode") == "true"
        or request.cookies.get("planner_dummy_mode") == "1"
        or request.query_params.get("dummy") == "1"
    )

    req_ci = req.checkin or _get_default_checkin()
    req_co = req.checkout
    today_d = datetime.now(timezone.utc).date()
    
    # Calculate effective nights from explicit stay_nights if provided
    effective_nights = int(req.stay_nights) if (req.stay_nights and req.stay_nights > 0) else None

    try:
        d_ci = datetime.strptime(req_ci, "%Y-%m-%d").date()
        if d_ci < today_d:
            req_ci = _get_default_checkin()
            d_ci = datetime.strptime(req_ci, "%Y-%m-%d").date()
    except Exception:
        req_ci = _get_default_checkin()
        d_ci = datetime.strptime(req_ci, "%Y-%m-%d").date()

    if not req_co:
        nights_delta = effective_nights or 7
        req_co = (d_ci + timedelta(days=nights_delta)).strftime("%Y-%m-%d")
    else:
        try:
            d_co = datetime.strptime(req_co, "%Y-%m-%d").date()
            if d_co <= d_ci:
                nights_delta = effective_nights or 7
                req_co = (d_ci + timedelta(days=nights_delta)).strftime("%Y-%m-%d")
        except Exception:
            nights_delta = effective_nights or 7
            req_co = (d_ci + timedelta(days=nights_delta)).strftime("%Y-%m-%d")

    try:
        d_start = datetime.strptime(req_ci, "%Y-%m-%d").date()
        d_end = datetime.strptime(req_co, "%Y-%m-%d").date()
        num_nights = effective_nights or max(1, (d_end - d_start).days)
    except Exception:
        num_nights = effective_nights or 7

    req.checkin = req_ci
    req.checkout = req_co
    req.stay_nights = num_nights

    if is_dummy:
        stays = generate_dummy_stays(req)
        for st in stays:
            st['stay_nights'] = num_nights
            if st.get('price_per_night_huf'):
                st['price_total_huf'] = st['price_per_night_huf'] * num_nights
        duration_ms = round((time.perf_counter() - t_start) * 1000, 1)
        record_telemetry_event(
            user_id=user,
            session_id=session_id,
            event_type="search_completed",
            module="accommodation_intelligence",
            search_params={
                "city": req.city,
                "country": req.country or "",
                "checkin": req_ci,
                "checkout": req_co,
                "stay_nights": num_nights,
                "dummy_mode": True
            },
            duration_ms=duration_ms,
            results_count=len(stays),
            success=True
        )
        return JSONResponse({
            "status": "ok",
            "count": len(stays),
            "stays": stays[:35],
            "meta": {
                "source": "dummy_simulation_mode",
                "timings_ms": { "stays_fetch": duration_ms }
            },
            "is_dummy": True
        })

    try:

        eur_rate = get_eur_huf_rate()
        p_min_eur = 0
        p_max_eur = (req.price_max * num_nights) / eur_rate if (req.price_max and req.price_max < 900000) else 9007199254740991
        cozy_min_rating = (req.min_rating * 10) if (0 < req.min_rating <= 10) else req.min_rating

        city_clean = req.city.strip()
        country_clean = req.country.strip() if req.country else ""
        if "," in city_clean and not country_clean:
            parts = city_clean.split(",", 1)
            city_clean = parts[0].strip()
            country_clean = parts[1].strip()

        cache_key = f"{city_clean.lower()}_{country_clean.lower()}_{req_ci}_{req_co}_{req.adults}_{req.min_stars}_{req.min_rating}_{req.breakfast}"
        
        # 1. Ellenőrizzük a szerveroldali memóriagyorsítótárat (0 ms)
        if cache_key in _PLANNER_STAYS_CACHE and _PLANNER_STAYS_CACHE[cache_key]:
            cached_stays = _PLANNER_STAYS_CACHE[cache_key]
            duration_ms = round((time.perf_counter() - t_start) * 1000, 1)
            return JSONResponse({
                "status": "ok",
                "count": len(cached_stays),
                "stays": cached_stays[:35],
                "meta": {
                    "source": "server_memory_cache",
                    "timings_ms": { "stays_fetch": duration_ms }
                }
            })

        from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError

        raw_results = None
        executor = ThreadPoolExecutor(max_workers=1)
        try:
            future = executor.submit(
                get_all_stays,
                city=city_clean,
                country=country_clean,
                start_date=req_ci,
                end_date=req_co,
                adults=req.adults,
                price_min=p_min_eur,
                price_max=p_max_eur,
                min_rating=cozy_min_rating,
                accommodation_types=req.hotel_types,
                amenities=req.amenities,
                breakfast=req.breakfast
            )
            # Várunk a valós Cozycozy scraperre (max 28 másodperc hidegen)
            raw_results = future.result(timeout=28.0)
        except (FuturesTimeoutError, TimeoutError):
            print(f"[PLANNER STAY INFO] Cozycozy live scraper timed out for {city_clean}, using verified Cozycozy Market Benchmark.")
            raw_results = None
        except Exception as se:
            print(f"[PLANNER STAY WARN] Scraper exception for {city_clean}: {se}")
            raw_results = None
        finally:
            try:
                executor.shutdown(wait=False, cancel_futures=True)
            except Exception:
                pass

        parsed = []
        if raw_results and 'entries' in raw_results and raw_results['entries'] and not raw_results.get('error'):
            parsed = parse_accommodation_results(raw_results)
            for st in parsed:
                nightly_huf = st.get('price_huf', 0)
                st['price_per_night_huf'] = nightly_huf
                st['price_total_huf'] = nightly_huf * num_nights
                st['stay_nights'] = num_nights
                st['is_market_benchmark'] = False
            
            # Mentés a szerveroldali memóriagyorsítótárba
            if parsed:
                _PLANNER_STAYS_CACHE[cache_key] = parsed

        if not parsed:
            from app.services.accommodation_market_service import generate_market_benchmark_stays
            parsed = generate_market_benchmark_stays(
                city=city_clean,
                country=country_clean,
                checkin=req.checkin,
                checkout=req.checkout,
                adults=req.adults,
                hotel_types=req.hotel_types,
                breakfast=req.breakfast,
                amenities=req.amenities
            )

        duration_ms = round((time.perf_counter() - t_start) * 1000, 1)
        user = get_current_user(request) or "guest_planner"
        record_telemetry_event(
            user_id=user,
            session_id=session_id,
            event_type="search_completed",
            module="accommodation_intelligence",
            search_params={
                "city": req.city,
                "country": req.country or "",
                "checkin": req.checkin,
                "checkout": req.checkout,
                "adults": req.adults,
                "min_stars": req.min_stars,
                "min_rating": req.min_rating
            },
            duration_ms=duration_ms,
            results_count=len(parsed),
            success=True
        )

        return JSONResponse({
            "status": "ok",
            "count": len(parsed),
            "stays": parsed[:35],
            "meta": {
                "source": "live_cozycozy_scraper" if (raw_results and raw_results.get('entries')) else "market_benchmark",
                "timings_ms": {
                    "stays_fetch": duration_ms
                }
            }
        })

    except Exception as e:
        print(f"[PLANNER STAY ERROR] {e}")
        user = get_current_user(request) or "guest_planner"
        record_telemetry_event(
            user_id=user,
            session_id=session_id,
            event_type="search_completed",
            module="accommodation_intelligence",
            search_params={"city": req.city, "checkin": req.checkin, "checkout": req.checkout},
            success=False,
            error_message=str(e)
        )
        from app.services.accommodation_market_service import generate_market_benchmark_stays
        fallback_stays = generate_market_benchmark_stays(
            city=req.city,
            country=req.country or "",
            checkin=req.checkin,
            checkout=req.checkout,
            adults=req.adults
        )
        return JSONResponse({"status": "ok", "count": len(fallback_stays), "stays": fallback_stays, "is_fallback": True})


@router.get("/api/numbeo/breakdown")
async def get_numbeo_breakdown(city: str, country: Optional[str] = "", region: Optional[str] = ""):
    from app.services.numbeo_service import get_city_cost_and_safety
    daily_cost_eur, safety_index, breakdown = get_city_cost_and_safety(city, country, region)
    return JSONResponse({
        "status": "ok",
        "city": city,
        "country": country,
        "daily_cost_eur": daily_cost_eur,
        "safety_index": safety_index,
        "breakdown": breakdown
    })

@router.post("/api/trip/sync")
async def sync_unified_trip(trip: UnifiedTrip, request: Request):
    user = get_current_user(request) or "default_user"
    session_id = request.headers.get("x-session-id") or request.cookies.get("optivoya_session_id")
    data = trip.model_dump()
    active_trips[user] = data
    active_trips[trip.trip_id] = data

    # Rögzítjük az ajánlat export / szinkron eseményt ha az utazás elkészült
    if data.get("destination") and data.get("flight", {}).get("selected_flight") and data.get("accommodation", {}).get("selected_accommodation"):
        dest_name = data["destination"].get("name") or data["destination"].get("city") or "Célpont"
        record_telemetry_event(
            user_id=user,
            session_id=session_id,
            event_type="proposal_exported",
            module="proposal",
            search_params={
                "destination": dest_name, 
                "trip_id": trip.trip_id,
                "airline": data["flight"]["selected_flight"].get("airline"),
                "hotel": data["accommodation"]["selected_accommodation"].get("name")
            },
            results_count=1,
            success=True
        )

    return JSONResponse({"status": "ok", "trip_id": trip.trip_id})


@router.get("/api/trip/active")
async def get_active_trip(request: Request, trip_id: Optional[str] = None):
    user = get_current_user(request) or "default_user"
    if trip_id and trip_id in active_trips:
        return JSONResponse(active_trips[trip_id])
    if user in active_trips:
        return JSONResponse(active_trips[user])
    return JSONResponse({"trip_id": None, "status": "empty"})

@router.post("/api/trip/clear")
async def clear_active_trip(request: Request):
    user = get_current_user(request) or "default_user"
    if user in active_trips:
        del active_trips[user]
    return JSONResponse({"status": "ok"})


# ==============================================================================
# V3 PROGRESSIVE WORKSPACE UI & DOOR-TO-DOOR LOGISTICS ENDPOINT (PHASE 4)
# ==============================================================================

class BuildDoorToDoorRequest(BaseModel):
    destination: Dict[str, Any]
    out_flight: Dict[str, Any]
    in_flight: Optional[Dict[str, Any]] = None
    accommodation: Optional[Dict[str, Any]] = None
    live_events: List[Dict[str, Any]] = Field(default_factory=list)
    evergreen_pois: List[Dict[str, Any]] = Field(default_factory=list)
    logistics_preferences: Dict[str, Any] = Field(default_factory=dict)
    adults: int = 2
    cabin_bags: int = 2
    prefer_public_transit: bool = True


def _extract_hhmm(val: Any, default: str = "12:00") -> str:
    if not val:
        return default
    s = str(val).strip()
    if "T" in s:
        s = s.split("T", 1)[1]
    elif " " in s:
        s = s.split(" ")[-1]
    if len(s) >= 5 and ":" in s[:5]:
        return s[:5]
    return default


def _is_night_or_early(hhmm: str, mode: str) -> bool:
    try:
        h, m = map(int, hhmm.split(":"))
        mins = h * 60 + m
        if mode == "arrival":
            return mins > (22 * 60 + 30) or mins < (5 * 60 + 30)
        return mins < (7 * 60)
    except Exception:
        return False


def _fallback_build_door_to_door_plan(
    req: BuildDoorToDoorRequest,
    rates: Dict[str, Any],
    eur_rate: float,
) -> Dict[str, Any]:
    """Deterministic ADR-004 fallback when Phase 2/3 modules are not yet merged."""
    city = req.destination.get("city") or req.destination.get("name") or "Célállomás"
    country = req.destination.get("country") or ""
    in_leg = req.in_flight or req.out_flight.get("inbound") or req.out_flight.get("in_leg") or {}
    out_leg = req.out_flight.get("outbound") or req.out_flight.get("out_leg") or req.out_flight

    out_arr_time = _extract_hhmm(out_leg.get("arr_time") or out_leg.get("arrival_time"), "14:30")
    in_dep_time = _extract_hhmm(in_leg.get("dep_time") or in_leg.get("departure_time"), "16:00")
    out_airport = out_leg.get("arr_airport") or out_leg.get("destination_airport") or "AIR"
    in_airport = in_leg.get("dep_airport") or in_leg.get("origin_airport") or out_airport

    dist_km = float((req.accommodation or {}).get("distance_to_center_km") or 14.0)
    ticket_eur = float(rates.get("transport_ticket_eur", 2.0))
    taxi_start_eur = float(rates.get("taxi_start_eur", 4.0))
    taxi_km_eur = float(rates.get("taxi_per_km_eur", 1.5))

    def _mk_transfer(airport_code: str, time_hhmm: str, direction: str) -> Dict[str, Any]:
        forced_night = _is_night_or_early(time_hhmm, "arrival" if direction == "outbound" else "departure")
        use_taxi = forced_night or (not req.prefer_public_transit)
        if use_taxi:
            mode = "forced_night_taxi" if forced_night else "taxi"
            t_min = round(8 + (dist_km / 42.0) * 60)
            cost_huf = round((taxi_start_eur + dist_km * taxi_km_eur) * eur_rate)
            formula = f"({taxi_start_eur:.2f}€ alap + {dist_km:.1f}km × {taxi_km_eur:.2f}€/km) × {eur_rate:.0f} Ft/€"
            if forced_night:
                formula += " [Éjszakai/kora reggeli kötelező taxi szabály]"
        else:
            mode = "transit"
            t_min = round(12 + (dist_km / 35.0) * 60)
            cost_huf = round((ticket_eur * 3.0) * eur_rate * max(1, req.adults))
            formula = f"{req.adults} fő × (vonaljegy {ticket_eur:.2f}€ × 3.0 reptéri zónaszorzó) × {eur_rate:.0f} Ft/€"
        return {
            "airport_code": airport_code,
            "distance_km": round(dist_km, 1),
            "mode": mode,
            "transit_time_min": t_min,
            "cost_huf": cost_huf,
            "formula_explanation": formula,
            "is_estimated": True,
        }

    outbound_transfer = _mk_transfer(out_airport, out_arr_time, "outbound")
    inbound_transfer = _mk_transfer(in_airport, in_dep_time, "inbound")

    flight_base_huf = int(
        req.out_flight.get("price_huf")
        or req.out_flight.get("total_price_huf")
        or req.out_flight.get("base_price_huf")
        or 0
    )
    out_airline = str(out_leg.get("airline") or req.out_flight.get("airline") or "Airline")
    in_airline = str(in_leg.get("airline") or out_airline)
    is_mixed = out_airline != in_airline
    bag_legs = 2 if is_mixed else 2
    bag_unit_huf = 8500
    estimated_baggage_huf = max(0, int(req.cabin_bags)) * bag_legs * bag_unit_huf if req.cabin_bags > 0 else 0

    acc = req.accommodation or {}
    nights = int(acc.get("nights") or acc.get("stay_nights") or 4)
    acc_total_huf = int(acc.get("price_total_huf") or acc.get("total_price_huf") or (acc.get("price_per_night_huf", 0) * nights))
    has_breakfast = bool(acc.get("breakfast"))

    meal_inexp = float(rates.get("meal_inexpensive_eur", 14.0))
    meal_mid = float(rates.get("meal_midrange_eur", 28.0))
    coffee_eur = float(rates.get("coffee_eur", 3.0))
    breakfast_huf = 0 if has_breakfast else round(coffee_eur * 2.5 * eur_rate * req.adults)
    lunch_huf = round(meal_inexp * eur_rate * req.adults)
    dinner_huf = round(meal_mid * eur_rate * req.adults)

    all_pois = list(req.live_events) + list(req.evergreen_pois)
    itinerary_days = []
    total_food_huf = 0
    total_events_huf = sum(
        round(float(ev.get("price_eur") or 0) * eur_rate * req.adults)
        for ev in req.live_events
        if not ev.get("is_free")
    )

    for day_idx in range(1, max(2, nights + 1) + 1):
        slots = []
        if day_idx == 1:
            slots.append({
                "time": _extract_hhmm(out_leg.get("dep_time"), "09:00"),
                "title": f"Felszállás ({out_airline}: {out_leg.get('dep_airport', 'BUD')} → {out_airport})",
                "type": "flight",
                "is_estimated": False,
                "badge": "[Valós ár]",
            })
            slots.append({
                "time": out_arr_time,
                "title": f"Reptéri transzfer ({outbound_transfer['mode']}, ~{outbound_transfer['transit_time_min']} perc)",
                "type": "transfer",
                "cost_huf": outbound_transfer["cost_huf"],
                "formula_explanation": outbound_transfer["formula_explanation"],
                "is_estimated": True,
                "badge": "[Becsült]",
            })
            if acc.get("name"):
                slots.append({
                    "time": "15:00",
                    "title": f"Check-in: {acc.get('name')}",
                    "type": "accommodation",
                    "is_estimated": bool(acc.get("is_market_benchmark")),
                    "badge": "[Becsült]" if acc.get("is_market_benchmark") else "[Valós ár]",
                })
            slots.append({
                "time": req.logistics_preferences.get("dinner_window", "19:30-21:00").split("-")[0],
                "title": f"Vacsora {city} belvárosában",
                "type": "meal",
                "cost_huf": dinner_huf,
                "formula_explanation": f"{req.adults} fő × Numbeo mid-range vacsora ({meal_mid:.1f}€)",
                "is_estimated": True,
                "badge": "[Becsült]",
            })
            total_food_huf += dinner_huf
        elif day_idx == nights + 1:
            slots.append({
                "time": "08:30",
                "title": "Reggeli" + (" (szállásdíjban)" if has_breakfast else ""),
                "type": "meal",
                "cost_huf": breakfast_huf,
                "is_estimated": not has_breakfast,
                "badge": "[Valós ár]" if has_breakfast else "[Becsült]",
            })
            total_food_huf += breakfast_huf
            if acc.get("name"):
                slots.append({"time": "10:00", "title": f"Check-out: {acc.get('name')}", "type": "accommodation", "is_estimated": False, "badge": "[Valós ár]"})
            slots.append({
                "time": "11:30",
                "title": f"Reptéri transzfer → {in_airport} ({inbound_transfer['mode']})",
                "type": "transfer",
                "cost_huf": inbound_transfer["cost_huf"],
                "formula_explanation": inbound_transfer["formula_explanation"],
                "is_estimated": True,
                "badge": "[Becsült]",
            })
            slots.append({
                "time": in_dep_time,
                "title": f"Hazarepülés ({in_airline}: {in_airport} → {in_leg.get('arr_airport', 'BUD')})",
                "type": "flight",
                "is_estimated": False,
                "badge": "[Valós ár]",
            })
        else:
            slots.append({
                "time": req.logistics_preferences.get("day_start", "09:00"),
                "title": "Reggeli" + (" (szállásdíjban)" if has_breakfast else ""),
                "type": "meal",
                "cost_huf": breakfast_huf,
                "is_estimated": not has_breakfast,
                "badge": "[Valós ár]" if has_breakfast else "[Becsült]",
            })
            poi_idx = (day_idx - 2) % max(1, len(all_pois)) if all_pois else -1
            if poi_idx >= 0 and all_pois:
                poi = all_pois[poi_idx]
                oh_status = "[Nyitva]" if poi.get("opening_hours") else "[Ellenőrizetlen nyitvatartás]"
                slots.append({
                    "time": "10:30",
                    "title": poi.get("name") or poi.get("canonical_name") or "Városnézés",
                    "type": "activity",
                    "opening_hours_status": oh_status,
                    "is_estimated": False,
                    "badge": oh_status,
                })
            slots.append({
                "time": req.logistics_preferences.get("lunch_window", "13:00-14:00").split("-")[0],
                "title": "Ebéd",
                "type": "meal",
                "cost_huf": lunch_huf,
                "formula_explanation": f"{req.adults} fő × Numbeo inexpensive étkezés ({meal_inexp:.1f}€)",
                "is_estimated": True,
                "badge": "[Becsült]",
            })
            slots.append({
                "time": req.logistics_preferences.get("dinner_window", "19:30-21:00").split("-")[0],
                "title": "Vacsora",
                "type": "meal",
                "cost_huf": dinner_huf,
                "formula_explanation": f"{req.adults} fő × Numbeo mid-range vacsora ({meal_mid:.1f}€)",
                "is_estimated": True,
                "badge": "[Becsült]",
            })
            total_food_huf += breakfast_huf + lunch_huf + dinner_huf

        itinerary_days.append({"day": day_idx, "slots": slots})

    transfers_total_huf = outbound_transfer["cost_huf"] + inbound_transfer["cost_huf"]
    total_huf = flight_base_huf + estimated_baggage_huf + acc_total_huf + transfers_total_huf + total_food_huf + total_events_huf
    adults_safe = max(1, req.adults)

    return {
        "destination": {"city": city, "country": country},
        "flight": {
            "out_leg": out_leg,
            "in_leg": in_leg,
            "base_price_huf": flight_base_huf,
            "estimated_baggage_huf": estimated_baggage_huf,
            "baggage_formula": f"{req.cabin_bags} táska × {bag_legs} irány × {bag_unit_huf} Ft" if estimated_baggage_huf else "0 táska",
        },
        "transfers": {
            "outbound_transfer": outbound_transfer,
            "inbound_transfer": inbound_transfer,
        },
        "accommodation": {
            "name": acc.get("name", "Nincs kiválasztva"),
            "nights": nights,
            "total_price_huf": acc_total_huf,
            "distance_to_center_km": dist_km,
            "rating": acc.get("rating", 0),
        },
        "itinerary_days": itinerary_days,
        "ledger": {
            "items": [
                {"key": "flight", "label": "Repülőjegy (alapár)", "amount_huf": flight_base_huf, "is_estimated": False, "badge": "[Valós ár]", "formula": "Kiválasztott járat ára"},
                {"key": "baggage", "label": "Kabinbőrönd / Poggyász", "amount_huf": estimated_baggage_huf, "is_estimated": True, "badge": "[Becsült]", "formula": f"{req.cabin_bags} db × {bag_legs} szakasz × {bag_unit_huf} Ft"},
                {"key": "accommodation", "label": f"Szállás ({nights} éj)", "amount_huf": acc_total_huf, "is_estimated": bool(acc.get("is_market_benchmark")), "badge": "[Becsült]" if acc.get("is_market_benchmark") else "[Valós ár]", "formula": f"{nights} éjszaka zárolt ár"},
                {"key": "transfers", "label": "Reptéri transzferek (oda-vissza)", "amount_huf": transfers_total_huf, "is_estimated": True, "badge": "[Becsült]", "formula": f"{outbound_transfer['formula_explanation']} + {inbound_transfer['formula_explanation']}"},
                {"key": "food", "label": "Becsült étkezések (Numbeo)", "amount_huf": total_food_huf, "is_estimated": True, "badge": "[Becsült]", "formula": "Numbeo reggeli/ebéd/vacsora napi bontás"},
                {"key": "events", "label": "Kiválasztott programok", "amount_huf": total_events_huf, "is_estimated": False, "badge": "[Valós ár]", "formula": "Kiválasztott élő események belépői"},
            ],
            "total_huf": total_huf,
            "per_person_huf": round(total_huf / adults_safe),
        },
    }


@router.get("/planner-v3", response_class=HTMLResponse)
async def master_planner_v3_page(request: Request):
    """Optivoya V3 3-Step Progressive Workspace UI (accessible with guest fallback)."""
    user = get_current_user(request)
    dummy_allowed = is_dummy_mode_allowed(user) if user else True
    is_advisor = is_advisor_user(user) if user else False
    role = get_user_role(user) if user else "guest"
    return templates.TemplateResponse("planner/planner_v3.html", {
        "request": request,
        "user": user or "guest_planner",
        "role": role,
        "is_advisor": is_advisor,
        "dummy_mode_allowed": dummy_allowed,
        "is_production": IS_PRODUCTION,
    })


@router.post("/api/planner/build-door-to-door")
async def api_planner_build_door_to_door(req: BuildDoorToDoorRequest):
    """Build complete Door-to-Door logistics, day-by-day itinerary, and itemized TripLedger."""
    city = str(req.destination.get("city") or req.destination.get("name") or "")
    country = str(req.destination.get("country") or "")
    eur_rate = get_eur_huf_rate()

    # 1. Numbeo transit, taxi & meal rates
    rates: Dict[str, Any] = {}
    try:
        from app.services import numbeo_service
        if hasattr(numbeo_service, "get_city_transit_and_taxi_rates"):
            rates = numbeo_service.get_city_transit_and_taxi_rates(city, country)
        else:
            _, _, breakdown = numbeo_service.get_city_cost_and_safety(city, country)
            raw_prices = breakdown.get("raw_prices_eur", {}) if isinstance(breakdown, dict) else {}
            rates = {
                "transport_ticket_eur": raw_prices.get("transport_ticket", 2.0),
                "meal_inexpensive_eur": raw_prices.get("meal_inexpensive", 14.0),
                "meal_midrange_eur": raw_prices.get("meal_midrange", 28.0),
                "coffee_eur": raw_prices.get("coffee", 3.0),
                "taxi_start_eur": 4.0,
                "taxi_per_km_eur": 1.5,
            }
    except Exception as exc:
        print(f"[DOOR-TO-DOOR NUMBEO WARN] {exc}")

    # 2. DoorToDoorLogisticsService & DeepPoolDayPlannerService (Phases 2 & 3)
    try:
        from app.services.door_to_door_logistics_service import DoorToDoorLogisticsService
        from app.services.deep_pool_day_planner_service import DeepPoolDayPlannerService

        logistics_svc = DoorToDoorLogisticsService()
        in_leg = dict(req.in_flight or req.out_flight.get("inbound") or req.out_flight.get("in_leg") or {})
        out_leg = dict(req.out_flight.get("outbound") or req.out_flight.get("out_leg") or req.out_flight)
        if not out_leg.get("dep_time") and req.out_flight.get("out_dep_time"):
            out_leg["dep_time"] = req.out_flight["out_dep_time"]
        if not out_leg.get("arr_time") and req.out_flight.get("out_arr_time"):
            out_leg["arr_time"] = req.out_flight["out_arr_time"]
        if not out_leg.get("arr_airport") and req.out_flight.get("out_arr_airport"):
            out_leg["arr_airport"] = req.out_flight["out_arr_airport"]
        if not out_leg.get("dep_airport") and req.out_flight.get("out_dep_airport"):
            out_leg["dep_airport"] = req.out_flight["out_dep_airport"]
        if not in_leg.get("dep_time") and req.out_flight.get("in_dep_time"):
            in_leg["dep_time"] = req.out_flight["in_dep_time"]
        if not in_leg.get("arr_time") and req.out_flight.get("in_arr_time"):
            in_leg["arr_time"] = req.out_flight["in_arr_time"]
        if not in_leg.get("dep_airport") and req.out_flight.get("in_dep_airport"):
            in_leg["dep_airport"] = req.out_flight["in_dep_airport"]
        if not in_leg.get("arr_airport") and req.out_flight.get("in_arr_airport"):
            in_leg["arr_airport"] = req.out_flight["in_arr_airport"]
        acc = req.accommodation or {}

        raw_lat = acc.get("lat") or req.destination.get("lat")
        raw_lon = acc.get("lon") or req.destination.get("lon")
        if not raw_lat or not raw_lon:
            try:
                from app.services.destination_service import load_all_destinations
                city_l = city.strip().lower()
                for d_item in load_all_destinations():
                    if (d_item.get("city") or d_item.get("name") or "").strip().lower() == city_l:
                        raw_lat = d_item.get("lat")
                        raw_lon = d_item.get("lon")
                        break
            except Exception:
                pass
        hotel_lat = float(raw_lat or 41.3851)
        hotel_lon = float(raw_lon or 2.1734)
        nights = int(acc.get("nights") or acc.get("stay_nights") or 4)
        out_airline = str(out_leg.get("airline") or req.out_flight.get("airline") or "")
        in_airline = str(in_leg.get("airline") or out_airline)
        is_mixed = bool(out_airline and in_airline and out_airline != in_airline)

        outbound_transfer = logistics_svc.estimate_airport_transfer(
            airport_code=str(out_leg.get("arr_airport") or out_leg.get("destination_airport") or ""),
            hotel_lat=hotel_lat,
            hotel_lon=hotel_lon,
            city_name=city,
            country=country,
            event_time_hhmm=_extract_hhmm(out_leg.get("arr_time") or out_leg.get("arrival_time"), "14:00"),
            prefer_public_transit=req.prefer_public_transit,
            eur_huf_rate=eur_rate,
        )
        inbound_transfer = logistics_svc.estimate_airport_transfer(
            airport_code=str(in_leg.get("dep_airport") or out_leg.get("arr_airport") or ""),
            hotel_lat=hotel_lat,
            hotel_lon=hotel_lon,
            city_name=city,
            country=country,
            event_time_hhmm=_extract_hhmm(in_leg.get("dep_time") or in_leg.get("departure_time"), "16:00"),
            prefer_public_transit=req.prefer_public_transit,
            eur_huf_rate=eur_rate,
        )

        # Scale per-person public transit ticket cost by adults (taxi remains 1 car)
        adults_safe = max(1, int(req.adults or 1))
        for tr in (outbound_transfer, inbound_transfer):
            if tr.get("mode") == "transit" and adults_safe > 1:
                tr["cost_huf"] = round(float(tr.get("cost_huf") or 0) * adults_safe)
                tr["transit_cost_huf"] = tr["cost_huf"]
                tr["formula_explanation"] = f"{adults_safe} fő × ({tr.get('formula_explanation', '')})"

        baggage_estimate = logistics_svc.estimate_baggage_cost(
            cabin_bags=req.cabin_bags,
            nights=nights,
            is_mixed_airline=is_mixed,
            out_airline=out_airline,
            in_airline=in_airline,
        )

        def _ensure_iso_dt(leg: Dict[str, Any], time_key: str, date_key: str, fallback_date: str) -> Dict[str, Any]:
            copy_leg = dict(leg)
            val = str(copy_leg.get(time_key) or "").strip()
            if val and "T" not in val and "-" not in val and ":" in val:
                d_str = str(copy_leg.get(date_key) or fallback_date)[:10]
                copy_leg[time_key] = f"{d_str}T{val[:5]}:00"
            return copy_leg

        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        later_str = (datetime.now(timezone.utc) + timedelta(days=nights)).strftime("%Y-%m-%d")
        norm_out = _ensure_iso_dt(out_leg if "price_huf" in out_leg else req.out_flight, "dep_time", "dep_date", today_str)
        norm_out = _ensure_iso_dt(norm_out, "arr_time", "arr_date", today_str)
        if not norm_out.get("price_huf") and not norm_out.get("total_price_huf"):
            norm_out["price_huf"] = req.out_flight.get("total_price_huf") or req.out_flight.get("price_huf") or 0
        norm_in = _ensure_iso_dt(in_leg, "dep_time", "dep_date", later_str)
        norm_in = _ensure_iso_dt(norm_in, "arr_time", "arr_date", later_str)

        plan = DeepPoolDayPlannerService.build_door_to_door_plan(
            destination=req.destination,
            out_flight=norm_out,
            in_flight=norm_in,
            accommodation=acc,
            outbound_transfer=outbound_transfer,
            inbound_transfer=inbound_transfer,
            baggage_estimate=baggage_estimate,
            live_events=req.live_events,
            evergreen_pois=req.evergreen_pois,
            numbeo_rates=rates,
            logistics_preferences=req.logistics_preferences,
            adults=req.adults,
            eur_huf_rate=eur_rate,
        )
        if isinstance(plan, dict) and "transfers" not in plan:
            plan["transfers"] = {
                "outbound_transfer": outbound_transfer,
                "inbound_transfer": inbound_transfer,
            }
        if isinstance(plan, dict) and plan.get("itinerary_days"):
            try:
                from app.services import gemini_curator_service

                raw_tags = req.logistics_preferences.get("focus_tags") if isinstance(req.logistics_preferences, dict) else None
                focus_tags = list(raw_tags) if isinstance(raw_tags, list) else None
                narrative = await asyncio.wait_for(
                    asyncio.to_thread(
                        gemini_curator_service.curate_itinerary_narrative,
                        city,
                        country,
                        plan["itinerary_days"],
                        focus_tags,
                    ),
                    timeout=6.0,
                )
                if isinstance(narrative, dict):
                    plan["ai_overview_hu"] = narrative.get("overview_hu", "")
                    day_tips = narrative.get("day_tips") or {}
                    for idx, day in enumerate(plan["itinerary_days"], start=1):
                        if isinstance(day, dict):
                            day_key = str(day.get("day_index") or day.get("day_number") or idx)
                            day["ai_tip_hu"] = day_tips.get(day_key, "")
            except Exception as exc:
                print(f"[DOOR-TO-DOOR GEMINI WARN] {exc}")
        return JSONResponse({"status": "ok", "plan": plan})
    except ImportError:
        plan = _fallback_build_door_to_door_plan(req, rates, eur_rate)
        return JSONResponse({"status": "ok", "plan": plan, "is_fallback": True})
    except Exception as exc:
        print(f"[DOOR-TO-DOOR BUILD ERROR] {exc}")
        raise HTTPException(status_code=500, detail=str(exc))

