"""
Optivoya Router: Destination Matcher Module (Candidate Scoring, Climate, Safety & Ranking)
"""
from typing import List, Dict, Optional, Any
from datetime import date
import asyncio
import logging
from pydantic import BaseModel
from fastapi import APIRouter, Request, BackgroundTasks, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

from app.core.config import templates, IS_PRODUCTION
from app.core.auth import get_current_user
from app.services.destination_service import get_filtered_destinations, load_all_destinations
from app.services.destination_scoring_service import calculate_destination_rankings

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Destinations"])

destination_sessions: Dict[str, Any] = {}
dest_calculation_status: Dict[str, Any] = {}

class DestConstraints(BaseModel):
    date_mode: str = "month"
    exact_out_date: Optional[str] = None
    exact_in_date: Optional[str] = None
    out_from: Optional[str] = None
    out_to: Optional[str] = None
    in_from: Optional[str] = None
    in_to: Optional[str] = None
    min_stay: Optional[int] = None
    max_stay: Optional[int] = None
    month: str = "9"
    duration: int = 7
    origin: str = "Budapest"
    budget_daily: float = 150.0
    budget_strictness: str = "soft"
    exclusions: List[str] = []
    adults: int = 2
    children: int = 0

class DestCriteria(BaseModel):
    criteria: List[str]

class DestAHP(BaseModel):
    comparisons: Dict[str, float]

def get_dest_session(user: str):
    if user not in destination_sessions:
        destination_sessions[user] = {"filtered": [], "criteria": [], "weights": [], "constraints": {}}
    return destination_sessions[user]

@router.get("/destination-matcher", response_class=HTMLResponse)
async def destination_matcher_page(request: Request):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/", status_code=303)
    if IS_PRODUCTION:
        return RedirectResponse(url="/home", status_code=303)
    if user:
        session = get_dest_session(user)
        session["results"] = []
        if user in dest_calculation_status:
            dest_calculation_status[user] = {"status": "idle", "progress": 0}
    return templates.TemplateResponse("destination/destination_matcher.html", {"request": request, "user": user})

@router.get("/destination-criteria", response_class=HTMLResponse)
async def destination_criteria_page(request: Request):
    user = get_current_user(request)
    return templates.TemplateResponse("destination/destination_criteria.html", {"request": request, "user": user})

@router.get("/destination-ahp", response_class=HTMLResponse)
async def destination_ahp_page(request: Request):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/", status_code=303)
    session = get_dest_session(user)
    crit_map = {
        "weather": "Időjárás", "cost": "Költségek", "safety": "Biztonság", 
        "vibe": "Hangulat", "crowds": "Tömeg", "travel_time": "Utazás"
    }
    selected_criteria = [{"id": c, "name": crit_map.get(c, c)} for c in session.get("criteria", [])]
    return templates.TemplateResponse("destination/destination_ahp.html", {
        "request": request, 
        "selected_criteria": selected_criteria
    })

@router.post("/api/destination-constraints")
async def save_constraints(data: DestConstraints, request: Request):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "Unauthorized"}, status_code=401)
    session = get_dest_session(user)
    session["constraints"] = data.dict()
    filtered = get_filtered_destinations(data.exclusions)
    session["filtered"] = filtered
    return {"status": "ok", "count": len(filtered)}

@router.post("/api/destination-criteria")
async def save_criteria(data: DestCriteria, request: Request):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "Unauthorized"}, status_code=401)
    session = get_dest_session(user)
    session["criteria"] = data.criteria
    return {"status": "ok"}


# ====================================================================
# EXPERIENCE & ACTIVITY INTELLIGENCE V2 ENDPOINTS
# ====================================================================

@router.get("/api/destinations/{destination_id}/experience-profile")
@router.get("/api/v2/destinations/{destination_id}/experience-profile")
async def get_destination_experience_profile(destination_id: str):
    """Instant lookup (<2ms) of pre-aggregated experience profile from ultra-fast cache."""
    from app.services.experience.cache import experience_cache
    profile = experience_cache.get_destination_profile(destination_id)
    if not profile and "bari" in destination_id.lower():
        profile = experience_cache.get_destination_profile("IT_BARI")
    if not profile:
        raise HTTPException(status_code=404, detail="Experience profile not found for destination")
    return profile

_EVENT_CATEGORY_MAP = {
    "party_nightlife": "nightlife",
    "music": "culture",
    "culture_arts": "culture",
    "community_festival": "culture",
    "gastronomy": "gastronomy",
    "sports_wellness": "active_adventure",
    "other": "other",
}


def _resolve_city_name(destination_id: str, city: Optional[str]) -> str:
    if city and city.strip():
        return city.strip()
    parts = [p for p in destination_id.strip().split("_") if p]
    if len(parts) >= 2:
        if len(parts[0]) == 2 and parts[0].isalpha():
            parts = parts[1:]
        elif len(parts[-1]) == 2 and parts[-1].isalpha():
            parts = parts[:-1]
    return " ".join(parts).title() if parts else destination_id.strip()


def _parse_iso_date(raw: Optional[str]) -> Optional[date]:
    if not raw or not raw.strip():
        return None
    try:
        return date.fromisoformat(raw.strip()[:10])
    except ValueError:
        return None


@router.get("/api/destinations/{destination_id}/activities")
@router.get("/api/v2/destinations/{destination_id}/activities")
async def get_destination_activities(
    destination_id: str,
    category: Optional[str] = None,
    persona: Optional[str] = None,
    price_level: Optional[str] = None,
    indoor_outdoor: Optional[str] = None,
    city: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    include_live_events: bool = True,
    include_google_maps: bool = True,
):
    """Returns canonical experience entities and optional live date-specific events for destination."""
    from app.services.experience.cache import experience_cache, is_synthetic_mock_entity
    dest_key = destination_id.upper()
    if not dest_key.startswith("IT_") and "bari" in dest_key.lower():
        dest_key = "IT_BARI"

    entities = experience_cache.get_destination_entities(dest_key, category=category)
    if not entities and "bari" in destination_id.lower():
        entities = experience_cache.get_destination_entities("IT_BARI", category=category)

    # Apply filters (ADR-004: strip any synthetic/mock POIs)
    filtered = [e for e in (entities or []) if not is_synthetic_mock_entity(e)]
    if persona:
        filtered = [e for e in filtered if persona in e.get("metadata", {}).get("persona_tags", [])]
    if price_level:
        filtered = [e for e in filtered if e.get("price_level") == price_level]
    if indoor_outdoor:
        filtered = [e for e in filtered if e.get("metadata", {}).get("indoor_outdoor") == indoor_outdoor]

    from app.services.experience.trip_generator import trip_generator
    recommended = [
        r for r in (trip_generator.generate_recommended_experiences(dest_key, persona=persona, limit=8) or [])
        if not is_synthetic_mock_entity(r)
    ]

    city_name = _resolve_city_name(destination_id, city)
    dest_country = ""
    dest_lat = 0.0
    dest_lon = 0.0
    if city_name or destination_id:
        try:
            for d_item in load_all_destinations():
                item_id = str(d_item.get("id") or "").upper()
                item_city = str(d_item.get("city") or "").strip().lower()
                if item_id == dest_key or (city_name and item_city == city_name.lower()):
                    dest_country = str(d_item.get("country") or "")
                    dest_lat = float(d_item.get("lat") or 0.0)
                    dest_lon = float(d_item.get("lon") or 0.0)
                    if not city_name:
                        city_name = str(d_item.get("city") or "")
                    break
        except Exception:
            pass

    if include_google_maps and city_name:
        try:
            from app.services.experience.connectors.google_maps_connector import GoogleMapsConnector

            gmaps_connector = GoogleMapsConnector()
            gmaps_items = await asyncio.wait_for(
                asyncio.to_thread(
                    gmaps_connector.fetch_activities_formatted,
                    city_name,
                    dest_country,
                    dest_lat,
                    dest_lon,
                    12,
                    include_weekly_hours=False,
                ),
                timeout=25.0,
            )
            existing_by_name: Dict[str, int] = {}
            for idx, existing in enumerate(filtered):
                ename = str(existing.get("name") or "").strip().lower()
                if ename and ename not in existing_by_name:
                    existing_by_name[ename] = idx

            for item in gmaps_items or []:
                item_name = str(item.get("name") or "").strip().lower()
                if not item_name:
                    continue
                if item_name in existing_by_name:
                    idx = existing_by_name[item_name]
                    existing_item = filtered[idx]
                    existing_oh = existing_item.get("opening_hours")
                    existing_hs = str(existing_item.get("hours_status") or "").strip()
                    if not existing_oh and not existing_hs and (item.get("opening_hours") or item.get("hours_status")):
                        enriched = dict(existing_item)
                        if item.get("opening_hours"):
                            enriched["opening_hours"] = item["opening_hours"]
                        if item.get("hours_status"):
                            enriched["hours_status"] = item["hours_status"]
                        filtered[idx] = enriched
                    continue
                existing_by_name[item_name] = len(filtered)
                filtered.append(item)
        except Exception as exc:
            logger.warning("Google Maps fallback failed for %s (%s): %s", dest_key, city_name, exc)

    def _has_verified_hours(item: Dict[str, Any]) -> bool:
        oh = item.get("opening_hours")
        has_oh = (isinstance(oh, dict) and len(oh) > 0) or (isinstance(oh, str) and bool(oh.strip()))
        hs = str(item.get("hours_status") or "").strip()
        return has_oh or bool(hs)

    filtered.sort(key=lambda item: not _has_verified_hours(item))

    live_events: List[Dict[str, Any]] = []
    if include_live_events:
        parsed_start = _parse_iso_date(start_date)
        parsed_end = _parse_iso_date(end_date)
        if parsed_start and parsed_end and city_name:
            try:
                from app.models.event import EventQuery
                from app.services.event_intelligence_service import EventIntelligenceService

                event_service = EventIntelligenceService()
                search_res = await asyncio.wait_for(
                    event_service.search_events(
                        EventQuery(
                            city=city_name,
                            start_date=parsed_start,
                            end_date=parsed_end,
                        )
                    ),
                    timeout=8.0,
                )
                for cat_summary in (search_res.categories or {}).values():
                    for ev in cat_summary.events:
                        raw_cat = ev.category.value if hasattr(ev.category, "value") else str(ev.category)
                        mapped_cat = _EVENT_CATEGORY_MAP.get(raw_cat, "other")
                        if category and mapped_cat != category:
                            continue
                        live_events.append({
                            "entity_id": ev.id,
                            "name": ev.title,
                            "canonical_name": ev.title,
                            "category": mapped_cat,
                            "is_live_event": True,
                            "event_date": ev.start_datetime.strftime("%Y-%m-%d %H:%M"),
                            "source": ev.source,
                            "source_url": ev.source_url,
                            "price_eur": float(ev.price_min) if ev.price_min is not None else None,
                            "is_free": bool(ev.is_free),
                            "is_nye_relevant": bool(ev.is_nye_relevant),
                            "venue_name": ev.venue.name if ev.venue else None,
                            "description": ev.description,
                        })
            except Exception as exc:
                logger.warning("Live event fetch failed for %s (%s): %s", dest_key, city_name, exc)

            # Grounded Gemini Search events (ADR-004 guarded, max 10s timeout)
            try:
                from app.services import gemini_curator_service

                country_name = ""
                try:
                    for d_item in load_all_destinations():
                        if (d_item.get("id") or "").upper() == dest_key or (d_item.get("city") or "").strip().lower() == city_name.lower():
                            country_name = str(d_item.get("country") or "")
                            break
                except Exception:
                    pass

                gemini_events = await asyncio.wait_for(
                    asyncio.to_thread(
                        gemini_curator_service.discover_grounded_events,
                        city_name,
                        country_name,
                        parsed_start.isoformat(),
                        parsed_end.isoformat(),
                    ),
                    timeout=10.0,
                )
                existing_names = {str(e.get("name") or "").strip().lower() for e in live_events}
                existing_urls = {str(e.get("source_url") or "").strip() for e in live_events if e.get("source_url")}
                for g_ev in gemini_events or []:
                    if category and g_ev.get("category") != category:
                        continue
                    g_name = str(g_ev.get("name") or "").strip().lower()
                    g_url = str(g_ev.get("source_url") or "").strip()
                    if g_name in existing_names or (g_url and g_url in existing_urls):
                        continue
                    existing_names.add(g_name)
                    if g_url:
                        existing_urls.add(g_url)
                    live_events.append(g_ev)
            except Exception as exc:
                logger.warning("Gemini grounded event fetch failed for %s (%s): %s", dest_key, city_name, exc)

            live_events.sort(key=lambda item: (not item["is_nye_relevant"], item["event_date"]))

    return {
        "destination_id": dest_key,
        "count": len(filtered),
        "activities": filtered,
        "recommended": recommended,
        "live_events": live_events,
        "live_events_count": len(live_events),
    }

@router.get("/api/destinations/{destination_id}/itinerary")
@router.get("/api/v2/destinations/{destination_id}/itinerary")
async def get_destination_itinerary(
    destination_id: str,
    days: int = 3,
    start_date: Optional[str] = None,
    persona: Optional[str] = None,
    selected_activities: Optional[str] = None,
    day_start: Optional[str] = None,
    day_end: Optional[str] = None,
    max_walk: Optional[int] = None
):
    """Generates an intelligent multi-day activity itinerary using the walkability graph and temporal slots."""
    from app.services.experience.trip_generator import trip_generator
    dest_key = destination_id.upper()
    if not dest_key.startswith("IT_") and "bari" in dest_key.lower():
        dest_key = "IT_BARI"

    selected_ids = [s.strip() for s in selected_activities.split(",") if s.strip()] if selected_activities else None
    logistics = {}
    if day_start: logistics["day_start_time"] = day_start
    if day_end: logistics["day_end_time"] = day_end
    if max_walk: logistics["max_walking_minutes"] = max_walk

    itinerary = trip_generator.generate_trip_itinerary(
        destination_id=dest_key,
        num_days=days,
        start_date_str=start_date,
        persona=persona,
        selected_activity_ids=selected_ids,
        logistics=logistics
    )
    return itinerary
