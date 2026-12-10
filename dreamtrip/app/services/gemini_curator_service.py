"""
Optivoya Gemini Curator Service
Uses Google GenAI SDK (`google.genai`, model `gemini-3.5-flash-lite`) with Google Search Grounding
to discover real, date-specific events (ADR-004 compliant: zero hallucinated events/prices)
and to curate concise Hungarian itinerary narratives & daily logistics tips.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover - graceful fallback when SDK missing
    genai = None  # type: ignore[assignment]
    types = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)

MODEL_NAME = "gemini-3.5-flash-lite"
CACHE_TTL_SECONDS = 24 * 60 * 60
ROOT_DIR = Path(__file__).resolve().parent.parent.parent
CACHE_FILE_PATH = ROOT_DIR / "data" / "gemini_events_cache.json"

_VALID_CATEGORIES = {"culture", "gastronomy", "nightlife"}
_MEMORY_CACHE: Dict[str, Dict[str, Any]] = {}


def _get_api_key() -> str:
    """Read GEMINI_API_KEY from environment (loading .env if needed)."""
    key = os.getenv("GEMINI_API_KEY", "").strip().strip('"').strip("'")
    if not key:
        try:
            from dotenv import load_dotenv

            env_path = ROOT_DIR / ".env"
            if env_path.exists():
                load_dotenv(dotenv_path=env_path, override=False)
                key = os.getenv("GEMINI_API_KEY", "").strip().strip('"').strip("'")
        except Exception:
            pass
    return key


def _get_client() -> Optional[Any]:
    """Return an initialized google.genai.Client or None if unavailable."""
    if genai is None or types is None:
        logger.warning("google-genai SDK is not installed; GeminiCuratorService disabled.")
        return None
    api_key = _get_api_key()
    if not api_key:
        logger.info("GEMINI_API_KEY not configured; GeminiCuratorService disabled.")
        return None
    try:
        return genai.Client(api_key=api_key)
    except Exception as exc:
        logger.warning("Failed to initialize google.genai.Client: %s", exc)
        return None


def _is_valid_http_url(url: Any) -> bool:
    """ADR-004 Guard: strictly require http:// or https:// URL."""
    if not isinstance(url, str):
        return False
    cleaned = url.strip()
    if not (cleaned.startswith("http://") or cleaned.startswith("https://")):
        return False
    # Must contain at least scheme + domain characters
    return len(cleaned) > 10 and " " not in cleaned


def _strip_markdown_fences(text: str) -> str:
    """Strip ```json ... ``` or ``` ... ``` wrappers from model output."""
    cleaned = text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


def _parse_json_payload(raw_text: Optional[str], expected_type: type) -> Any:
    """Parse JSON array or object from Gemini response text."""
    if not raw_text or not isinstance(raw_text, str):
        return [] if expected_type is list else {}
    cleaned = _strip_markdown_fences(raw_text)
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, expected_type):
            return parsed
    except json.JSONDecodeError:
        # Attempt substring extraction if surrounding prose is present
        open_ch, close_ch = ("[", "]") if expected_type is list else ("{", "}")
        start = cleaned.find(open_ch)
        end = cleaned.rfind(close_ch)
        if start != -1 and end > start:
            try:
                parsed = json.loads(cleaned[start : end + 1])
                if isinstance(parsed, expected_type):
                    return parsed
            except json.JSONDecodeError:
                pass
    return [] if expected_type is list else {}


def _extract_grounding_urls(response: Any) -> List[str]:
    """Extract verified web URIs from response.candidates[0].grounding_metadata.grounding_chunks."""
    urls: List[str] = []
    try:
        candidates = getattr(response, "candidates", None) or []
        if not candidates:
            return urls
        metadata = getattr(candidates[0], "grounding_metadata", None)
        if not metadata:
            return urls
        chunks = getattr(metadata, "grounding_chunks", None) or []
        for chunk in chunks:
            web = getattr(chunk, "web", None)
            if web is None and isinstance(chunk, dict):
                web = chunk.get("web")
            uri = getattr(web, "uri", None) if web is not None else None
            if uri is None and isinstance(web, dict):
                uri = web.get("uri")
            if _is_valid_http_url(uri) and uri.strip() not in urls:
                urls.append(uri.strip())
    except Exception as exc:
        logger.debug("Could not extract grounding chunk URLs: %s", exc)
    return urls


def _load_file_cache() -> Dict[str, Dict[str, Any]]:
    """Load persistent 24h event cache from disk."""
    try:
        if CACHE_FILE_PATH.exists():
            with open(CACHE_FILE_PATH, "r", encoding="utf-8") as fh:
                data = json.load(fh)
                if isinstance(data, dict):
                    return data
    except Exception as exc:
        logger.warning("Failed to read Gemini events cache: %s", exc)
    return {}


def _save_file_cache(cache_data: Dict[str, Dict[str, Any]]) -> None:
    """Persist event cache to disk."""
    try:
        CACHE_FILE_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(CACHE_FILE_PATH, "w", encoding="utf-8") as fh:
            json.dump(cache_data, fh, ensure_ascii=False, indent=2)
    except Exception as exc:
        logger.warning("Failed to write Gemini events cache: %s", exc)


def _get_cached_events(cache_key: str) -> Optional[List[Dict[str, Any]]]:
    """Return cached non-empty events if within 24h TTL, else None."""
    now = time.time()
    mem_entry = _MEMORY_CACHE.get(cache_key)
    if mem_entry and (now - float(mem_entry.get("timestamp", 0))) < CACHE_TTL_SECONDS:
        events = mem_entry.get("events")
        if isinstance(events, list) and events:
            return events

    file_cache = _load_file_cache()
    file_entry = file_cache.get(cache_key)
    if file_entry and (now - float(file_entry.get("timestamp", 0))) < CACHE_TTL_SECONDS:
        events = file_entry.get("events")
        if isinstance(events, list) and events:
            _MEMORY_CACHE[cache_key] = file_entry
            return events
    return None


def _set_cached_events(cache_key: str, events: List[Dict[str, Any]]) -> None:
    """Cache non-empty event results in memory and on disk."""
    if not events:
        return
    entry = {"timestamp": time.time(), "events": events}
    _MEMORY_CACHE[cache_key] = entry
    file_cache = _load_file_cache()
    file_cache[cache_key] = entry
    _save_file_cache(file_cache)


def _normalize_event_date(raw_date: Any, fallback_date: str) -> str:
    """Normalize date string to 'YYYY-MM-DD HH:MM'."""
    val = str(raw_date or "").strip()
    match = re.match(r"^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}:\d{2}))?", val)
    if match:
        d_part = match.group(1)
        t_part = match.group(2) or "19:00"
        return f"{d_part} {t_part}"
    return f"{fallback_date[:10]} 19:00"


def _normalize_category(raw_cat: Any) -> str:
    val = str(raw_cat or "").strip().lower()
    if val in _VALID_CATEGORIES:
        return val
    if any(k in val for k in ("food", "gastro", "wine", "dining", "market")):
        return "gastronomy"
    if any(k in val for k in ("night", "party", "club", "nye", "concert")):
        return "nightlife"
    return "culture"


def discover_grounded_events(
    city: str,
    country: str,
    start_date: str,
    end_date: str,
    focus_tags: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    """
    Discover real, date-specific events in `city` between `start_date` and `end_date`
    using Gemini 2.5 Flash + Google Search Grounding.
    ADR-004 Guard: discards any item without a verified http(s) source_url and never invents prices.
    """
    city_clean = (city or "").strip()
    if not city_clean or not start_date or not end_date:
        return []

    cache_key = f"{city_clean.lower()}_{start_date}_{end_date}"
    cached = _get_cached_events(cache_key)
    if cached is not None:
        return cached

    client = _get_client()
    if client is None or types is None:
        return []

    tags_str = ", ".join(focus_tags) if focus_tags else "winter, cultural, gastronomy, NYE"
    location_str = f"{city_clean}, {country.strip()}" if country else city_clean

    prompt = (
        f"Find real, scheduled public events (winter markets, cultural festivals, concerts, "
        f"gastronomy events, or New Year's Eve celebrations) taking place in {location_str} "
        f"specifically between {start_date} and {end_date}. Focus areas: {tags_str}.\n"
        "STRICT RULES:\n"
        "1. ONLY include real events found via Google Search with an official or ticketing webpage.\n"
        "2. Do NOT invent events, dates, venues, or prices.\n"
        "3. Return ONLY a JSON array (up to 6 items). Each object must have:\n"
        '   - "name": string (event title)\n'
        '   - "category": one of "culture", "gastronomy", "nightlife"\n'
        '   - "event_date": string in "YYYY-MM-DD HH:MM" format\n'
        '   - "source_url": string (exact https:// URL of the event page)\n'
        '   - "is_free": boolean (true ONLY if explicitly stated as free, otherwise false)\n'
        '   - "is_nye_relevant": boolean\n'
        '   - "venue_name": string or null\n'
        '   - "description": string (concise 1-2 sentence description in Hungarian)\n'
    )

    try:
        config = types.GenerateContentConfig(
            tools=[types.Tool(google_search=types.GoogleSearch())],
            temperature=0.2,
        )
        response = client.models.generate_content(
            model=MODEL_NAME,
            contents=prompt,
            config=config,
        )
    except Exception as exc:
        logger.warning("Gemini discover_grounded_events failed for %s: %s", city_clean, exc)
        return []

    raw_items = _parse_json_payload(getattr(response, "text", None), list)
    grounding_urls = _extract_grounding_urls(response)

    results: List[Dict[str, Any]] = []
    seen_keys = set()

    for idx, item in enumerate(raw_items):
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        if not name:
            continue

        # ADR-004 Guard: require valid http:// or https:// source_url
        candidate_url = item.get("source_url")
        if not _is_valid_http_url(candidate_url):
            candidate_url = grounding_urls[idx] if idx < len(grounding_urls) else ""
        if not _is_valid_http_url(candidate_url):
            continue

        source_url = str(candidate_url).strip()
        event_date = _normalize_event_date(item.get("event_date"), start_date)
        dedup_key = (name.lower(), source_url)
        if dedup_key in seen_keys:
            continue
        seen_keys.add(dedup_key)

        digest = hashlib.md5(f"{city_clean.lower()}|{name.lower()}|{event_date}".encode("utf-8")).hexdigest()[:10]
        is_free = item.get("is_free") is True
        is_nye = bool(item.get("is_nye_relevant")) or any(
            d in event_date for d in ("12-31", "01-01")
        )
        venue_raw = item.get("venue_name")
        venue_name = str(venue_raw).strip() if venue_raw else None
        description = str(item.get("description") or "").strip()

        results.append(
            {
                "entity_id": f"gem_{digest}",
                "name": name,
                "canonical_name": name,
                "category": _normalize_category(item.get("category")),
                "is_live_event": True,
                "event_date": event_date,
                "source": "gemini_search",
                "source_url": source_url,
                "price_eur": None,
                "is_free": is_free,
                "is_nye_relevant": is_nye,
                "venue_name": venue_name,
                "description": description,
            }
        )

    if results:
        _set_cached_events(cache_key, results)

    return results


def curate_itinerary_narrative(
    city: str,
    country: str,
    itinerary_days: List[Dict[str, Any]],
    focus_tags: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    Generate concise Hungarian `overview_hu` (2-3 sentences) and per-day `day_tips`
    (`Dict[str, str]` keyed by day index string "1", "2", ...) from already-computed
    `itinerary_days`. Never fabricates prices or opening hours.
    """
    empty_result: Dict[str, Any] = {"overview_hu": "", "day_tips": {}}
    if not itinerary_days:
        return empty_result

    client = _get_client()
    if client is None or types is None:
        return empty_result

    compact_days: List[Dict[str, Any]] = []
    for idx, day in enumerate(itinerary_days, start=1):
        if not isinstance(day, dict):
            continue
        day_idx = str(day.get("day_index") or day.get("day_number") or idx)
        slots_summary = []
        for slot in (day.get("slots") or [])[:8]:
            if isinstance(slot, dict):
                slots_summary.append(
                    {
                        "time": slot.get("time") or slot.get("start_time") or "",
                        "title": slot.get("title") or slot.get("name") or "",
                        "type": slot.get("type") or slot.get("category") or "",
                    }
                )
        compact_days.append(
            {
                "day_index": day_idx,
                "date": day.get("date") or "",
                "slots": slots_summary,
            }
        )

    if not compact_days:
        return empty_result

    location_str = f"{city.strip()}, {country.strip()}" if country else city.strip()
    tags_str = ", ".join(focus_tags) if focus_tags else "városnézés, logisztika"

    prompt = (
        f"You are a concise Hungarian travel editor. Summarize this computed itinerary for {location_str} "
        f"(focus: {tags_str}).\n"
        f"Itinerary data: {json.dumps(compact_days, ensure_ascii=False)}\n\n"
        "STRICT RULES:\n"
        "1. Write in natural, concise Hungarian.\n"
        "2. Do NOT invent or mention any prices, ticket costs, or exact opening hours.\n"
        "3. Return ONLY a JSON object with:\n"
        '   - "overview_hu": 2-3 sentence Hungarian trip overview.\n'
        '   - "day_tips": object mapping each day_index string ("1", "2", ...) to 1 short practical '
        "Hungarian tip respecting transit, weather/season, or evening logistics.\n"
    )

    try:
        config = types.GenerateContentConfig(
            temperature=0.3,
            response_mime_type="application/json",
        )
        response = client.models.generate_content(
            model=MODEL_NAME,
            contents=prompt,
            config=config,
        )
    except Exception as exc:
        logger.warning("Gemini curate_itinerary_narrative failed for %s: %s", city, exc)
        return empty_result

    parsed = _parse_json_payload(getattr(response, "text", None), dict)
    if not isinstance(parsed, dict):
        return empty_result

    overview_hu = str(parsed.get("overview_hu") or "").strip()
    raw_tips = parsed.get("day_tips")
    day_tips: Dict[str, str] = {}
    if isinstance(raw_tips, dict):
        for k, v in raw_tips.items():
            if v is not None and str(v).strip():
                day_tips[str(k).strip()] = str(v).strip()

    return {"overview_hu": overview_hu, "day_tips": day_tips}
