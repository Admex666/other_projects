"""
Google Maps Places Scraper Connector
Implements automated browser scraping (via Playwright) modeled after open-source tools like gosom/google-maps-scraper,
extracting place names, ratings, review counts, categories, addresses, hours status, weekly hours, and coordinates
without requiring a paid API key.
"""
import json
import logging
import os
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .base import BaseConnector, DestinationSeed, RawSourceRecord

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 7 * 24 * 3600  # 7 days
DEFAULT_CACHE_FILE = Path(__file__).resolve().parents[4] / "data" / "google_maps_poi_cache.json"
_MEMORY_CACHE: Dict[Tuple[str, str], Dict[str, Any]] = {}

_HOURS_STATUS_RE = re.compile(r"^(Open|Closed|Opens|Closes)\b.*", re.IGNORECASE)
_RATING_LINE_RE = re.compile(r"^[1-5]\.\d(\s*\([\d,.\s]+\))?$")
_PRICE_MARKER_RE = re.compile(r"^[$€£¥zł]+$", re.IGNORECASE)
_WEEKDAY_HOURS_RE = re.compile(
    r"^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b[\s:\t]*(.+)$",
    re.IGNORECASE,
)


def _strip_pua_and_icons(segment: str) -> str:
    """Removes Google Maps Private-Use-Area icon glyphs (e.g. \\ue934) and trims whitespace."""
    cleaned = re.sub(r"[\ue000-\uf8ff]", "", segment or "")
    return cleaned.strip()


def parse_feed_card_text(text: str) -> Dict[str, Optional[str]]:
    """
    Deterministically parses a Google Maps feed card's innerText into
    category, address, and hours_status without requiring a browser.
    """
    category: Optional[str] = None
    address: Optional[str] = None
    hours_status: Optional[str] = None

    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]

    # Pass 1: extract hours_status first so "Open · Closes 8 pm" isn't treated as category · address
    non_hours_lines: List[str] = []
    for line in lines:
        cleaned_line = _strip_pua_and_icons(line)
        if not cleaned_line:
            continue
        m_hours = _HOURS_STATUS_RE.match(cleaned_line)
        if m_hours and hours_status is None:
            hours_status = m_hours.group(0).strip()
            continue
        non_hours_lines.append(line)

    # Pass 2: find '·' separated metadata line (e.g. "Tourist attraction ·  · Pl. Defilad 1")
    for line in non_hours_lines:
        if "·" not in line:
            continue
        raw_segments = [_strip_pua_and_icons(seg) for seg in line.split("·")]
        segments: List[str] = []
        for seg in raw_segments:
            if not seg:
                continue
            if _RATING_LINE_RE.match(seg) or _PRICE_MARKER_RE.match(seg):
                continue
            # Ignore pure punctuation / symbol segments
            if not re.search(r"[A-Za-z0-9À-ž]", seg):
                continue
            segments.append(seg)

        if not segments:
            continue

        if len(segments) >= 2:
            first_seg = segments[0]
            # First segment is category unless it looks like a street address with digits
            if not re.search(r"\d", first_seg):
                category = first_seg
            address = segments[-1]
            break
        else:
            only_seg = segments[0]
            if re.search(r"\d", only_seg):
                address = only_seg
            else:
                category = only_seg
            break

    return {
        "category": category,
        "address": address,
        "hours_status": hours_status,
    }


def parse_weekly_hours_table(table_text: str) -> Dict[str, str]:
    """Parses Google Maps detail-panel weekly opening hours table text into {weekday: hours}."""
    hours: Dict[str, str] = {}
    for line in (table_text or "").splitlines():
        cleaned = _strip_pua_and_icons(line)
        if not cleaned:
            continue
        m = _WEEKDAY_HOURS_RE.match(cleaned)
        if m:
            hours[m.group(1).lower()] = m.group(2).strip()
    return hours


class GoogleMapsConnector(BaseConnector):
    def __init__(
        self,
        parser_version: str = "v1.0",
        timeout_sec: int = 30,
        cache_file: Optional[Path] = None,
    ):
        super().__init__(name="google_maps", license_name="Proprietary / Web Data", parser_version=parser_version)
        self.timeout_sec = timeout_sec
        self.cache_file = Path(cache_file) if cache_file is not None else DEFAULT_CACHE_FILE

    @staticmethod
    def _build_cache_key(seed: DestinationSeed, limit: int) -> str:
        return f"{seed.name.strip().lower()}_{limit}"

    def _load_from_cache(self, cache_key: str) -> Optional[List[RawSourceRecord]]:
        now = time.time()
        mem_key = (str(self.cache_file), cache_key)
        mem_entry = _MEMORY_CACHE.get(mem_key)
        if mem_entry and (now - mem_entry.get("ts", 0)) < CACHE_TTL_SECONDS:
            raw_list = mem_entry.get("records") or []
            if raw_list:
                return [RawSourceRecord(**item) for item in raw_list]

        if not self.cache_file.exists():
            return None

        try:
            with self.cache_file.open("r", encoding="utf-8") as fh:
                disk_data = json.load(fh)
            entry = disk_data.get(cache_key)
            if isinstance(entry, dict) and (now - entry.get("ts", 0)) < CACHE_TTL_SECONDS:
                raw_list = entry.get("records") or []
                if raw_list:
                    _MEMORY_CACHE[mem_key] = entry
                    return [RawSourceRecord(**item) for item in raw_list]
        except Exception as exc:
            logger.warning("[GOOGLE MAPS CACHE WARN] Failed reading cache %s: %s", self.cache_file, exc)

        return None

    def _save_to_cache(self, cache_key: str, records: List[RawSourceRecord]) -> None:
        if not records:
            return
        entry = {
            "ts": time.time(),
            "records": [r.to_dict() for r in records],
        }
        mem_key = (str(self.cache_file), cache_key)
        _MEMORY_CACHE[mem_key] = entry

        try:
            self.cache_file.parent.mkdir(parents=True, exist_ok=True)
            disk_data: Dict[str, Any] = {}
            if self.cache_file.exists():
                try:
                    with self.cache_file.open("r", encoding="utf-8") as fh:
                        loaded = json.load(fh)
                        if isinstance(loaded, dict):
                            disk_data = loaded
                except Exception:
                    disk_data = {}
            disk_data[cache_key] = entry
            with self.cache_file.open("w", encoding="utf-8") as fh:
                json.dump(disk_data, fh, ensure_ascii=False, indent=2)
        except Exception as exc:
            logger.warning("[GOOGLE MAPS CACHE WARN] Failed writing cache %s: %s", self.cache_file, exc)

    def fetch_records(
        self,
        seed: DestinationSeed,
        limit: int = 25,
        include_weekly_hours: bool = False,
        max_detail_clicks: int = 5,
    ) -> List[RawSourceRecord]:
        """Scrapes Google Maps search results for attractions & experiences in destination."""
        cache_key = self._build_cache_key(seed, limit)
        cached = self._load_from_cache(cache_key)
        if cached is not None:
            return cached[:limit]

        # 1. Check if official API key is provided for faster direct REST execution
        api_key = os.getenv("GOOGLE_MAPS_API_KEY")
        if api_key:
            records = self._fetch_via_places_api(seed, api_key, limit)
        else:
            # 2. Otherwise run open browser scraper
            records = self._fetch_via_playwright(
                seed,
                limit,
                include_weekly_hours=include_weekly_hours,
                max_detail_clicks=max_detail_clicks,
            )

        if records:
            self._save_to_cache(cache_key, records)
        return records

    def _fetch_via_places_api(self, seed: DestinationSeed, api_key: str, limit: int) -> List[RawSourceRecord]:
        import requests

        records: List[RawSourceRecord] = []
        now_iso = datetime.utcnow().isoformat()
        try:
            url = "https://maps.googleapis.com/maps/api/place/nearbysearch/json"
            params = {
                "location": f"{seed.lat},{seed.lon}",
                "radius": int(seed.radius_km * 1000),
                "type": "tourist_attraction",
                "key": api_key,
            }
            resp = requests.get(url, params=params, timeout=self.timeout_sec)
            if resp.status_code == 200:
                data = resp.json()
                for item in data.get("results", [])[:limit]:
                    records.append(
                        RawSourceRecord(
                            source=self.name,
                            source_id=item.get("place_id", ""),
                            destination_id=seed.destination_id,
                            name_candidate=item.get("name", ""),
                            raw_payload=item,
                            license=self.license_name,
                            retrieved_at=now_iso,
                            parser_version=self.parser_version,
                        )
                    )
        except Exception as e:
            print(f"[GOOGLE MAPS API WARN] Direct Places API failed: {e}")
        return records

    def _fetch_via_playwright(
        self,
        seed: DestinationSeed,
        limit: int,
        include_weekly_hours: bool = False,
        max_detail_clicks: int = 5,
    ) -> List[RawSourceRecord]:
        from playwright.sync_api import sync_playwright

        records: List[RawSourceRecord] = []
        now_iso = datetime.utcnow().isoformat()
        search_query = f"top tourist attractions in {seed.name} {seed.country}".strip()
        url = f"https://www.google.com/maps/search/{search_query.replace(' ', '+')}/@{seed.lat},{seed.lon},13z?hl=en"

        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                context = browser.new_context(
                    user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
                    locale="en-US",
                )
                page = context.new_page()
                page.goto(url, timeout=self.timeout_sec * 1000, wait_until="domcontentloaded")
                page.wait_for_timeout(2500)

                # Consent handle (Google GDPR modal)
                try:
                    consent_btn = page.locator(
                        "button:has-text('Accept all'), button:has-text('I agree'), form:has(button) button:visible"
                    ).first
                    if consent_btn.is_visible():
                        consent_btn.click()
                        page.wait_for_timeout(1500)
                except Exception:
                    pass

                # Scroll the feed panel to load more items
                try:
                    feed = page.locator("div[role='feed']")
                    if feed.is_visible():
                        scroll_count = min(max(limit // 5, 3), 8)
                        for _ in range(scroll_count):
                            feed.evaluate("el => el.scrollBy(0, 2000)")
                            page.wait_for_timeout(1200)
                except Exception:
                    pass

                # Extract place anchors and cards
                places_data = page.evaluate(
                    """() => {
                    const results = [];
                    const anchors = document.querySelectorAll("div[role='feed'] a[aria-label], a[href*='/maps/place/']");
                    const seen = new Set();

                    for (const a of anchors) {
                        const name = a.getAttribute('aria-label') || a.innerText;
                        const href = a.getAttribute('href') || '';
                        if (!name || name.length < 3 || seen.has(name)) continue;
                        seen.add(name);

                        const card = a.closest("div[jsaction]") || a.parentElement;
                        let rating = null;
                        let reviewCount = null;
                        let category = null;
                        let address = null;
                        let hoursStatus = null;
                        let rawText = '';

                        if (card) {
                            rawText = card.innerText || '';
                            const rateMatch = rawText.match(/([1-5]\\.[0-9])/);
                            if (rateMatch) rating = parseFloat(rateMatch[1]);

                            const revMatch = rawText.match(/\\(([0-9,.]+)\\)/);
                            if (revMatch) reviewCount = parseInt(revMatch[1].replace(/[,.]/g, ''), 10);

                            const hoursMatch = rawText.match(/^(Open|Closed|Opens|Closes)\\b.*/im);
                            if (hoursMatch) hoursStatus = hoursMatch[0].trim();

                            const lines = rawText.split(/\\r?\\n/).map(l => l.trim()).filter(Boolean);
                            for (const line of lines) {
                                if (/^(Open|Closed|Opens|Closes)\\b/i.test(line)) continue;
                                if (!line.includes('·')) continue;
                                const segs = line.split('·')
                                    .map(s => s.replace(/[\\uE000-\\uF8FF]/g, '').trim())
                                    .filter(s => s && !/^[1-5]\\.[0-9](\\s*\\([0-9,.\\s]+\\))?$/.test(s) && !/^[$€£¥]+$/.test(s) && /[A-Za-z0-9]/.test(s));
                                if (segs.length >= 2) {
                                    if (!/\\d/.test(segs[0])) category = segs[0];
                                    address = segs[segs.length - 1];
                                    break;
                                } else if (segs.length === 1) {
                                    if (/\\d/.test(segs[0])) address = segs[0];
                                    else category = segs[0];
                                    break;
                                }
                            }
                        }

                        let lat = null;
                        let lon = null;
                        const coordMatch = href.match(/!3d([0-9.-]+)!4d([0-9.-]+)/) || href.match(/@([0-9.-]+),([0-9.-]+)/);
                        if (coordMatch) {
                            lat = parseFloat(coordMatch[1]);
                            lon = parseFloat(coordMatch[2]);
                        }

                        results.push({
                            name: name.trim(),
                            href: href,
                            rating: rating,
                            review_count: reviewCount,
                            category: category,
                            address: address,
                            hours_status: hoursStatus,
                            raw_text: rawText,
                            lat: lat,
                            lon: lon
                        });
                    }
                    return results;
                }"""
                )

                selected_places = (places_data or [])[:limit]

                # Optional Tier-2 detail click for weekly opening hours
                if include_weekly_hours and selected_places:
                    for idx, p_item in enumerate(selected_places[:max_detail_clicks]):
                        item_name = p_item.get("name")
                        if not item_name:
                            continue
                        try:
                            target_link = page.locator("div[role='feed'] a[aria-label]").filter(has_text=item_name).first
                            if target_link.count() == 0:
                                target_link = page.locator(f"div[role='feed'] a[aria-label=\"{item_name}\"]").first
                            target_link.click(timeout=3000)
                            page.wait_for_timeout(1200)

                            hours_table = page.locator("div[role='main'] table, table").first
                            if hours_table.is_visible(timeout=2000):
                                table_text = hours_table.inner_text(timeout=2000)
                                p_item["opening_hours_text"] = table_text
                                p_item["opening_hours"] = parse_weekly_hours_table(table_text)

                            # Close detail panel or navigate back to keep feed clean
                            back_btn = page.locator("button[aria-label='Back'], button[aria-label='Close']").first
                            if back_btn.is_visible(timeout=1000):
                                back_btn.click()
                                page.wait_for_timeout(600)
                        except Exception as detail_exc:
                            logger.debug("Detail click %d (%s) skipped: %s", idx, item_name, detail_exc)

                browser.close()

                for p_item in selected_places:
                    name = p_item.get("name")
                    if not name:
                        continue

                    # Backfill/normalize card metadata via deterministic Python parser
                    parsed_card = parse_feed_card_text(p_item.get("raw_text") or "")
                    if not p_item.get("category") and parsed_card.get("category"):
                        p_item["category"] = parsed_card["category"]
                    if not p_item.get("address") and parsed_card.get("address"):
                        p_item["address"] = parsed_card["address"]
                    if not p_item.get("hours_status") and parsed_card.get("hours_status"):
                        p_item["hours_status"] = parsed_card["hours_status"]

                    href = p_item.get("href", "")
                    slug_match = re.search(r"/maps/place/([^/]+)", href)
                    source_id = slug_match.group(1) if slug_match else name.replace(" ", "_").lower()

                    records.append(
                        RawSourceRecord(
                            source=self.name,
                            source_id=source_id,
                            destination_id=seed.destination_id,
                            name_candidate=name,
                            raw_payload=p_item,
                            license=self.license_name,
                            retrieved_at=now_iso,
                            parser_version=self.parser_version,
                        )
                    )

        except Exception as e:
            print(f"[GOOGLE MAPS SCRAPER ERROR] Playwright scraping failed: {e}")

        return records

    def fetch_activities_formatted(
        self,
        city: str,
        country: str = "",
        lat: float = 0.0,
        lon: float = 0.0,
        limit: int = 12,
        include_weekly_hours: bool = False,
    ) -> List[Dict[str, Any]]:
        """Fetches Google Maps POIs and formats them for the /api/destinations/{id}/activities contract."""
        clean_city = (city or "").strip()
        if not clean_city:
            return []

        seed = DestinationSeed(
            destination_id=f"GMAPS_{clean_city.upper().replace(' ', '_')}",
            name=clean_city,
            country=(country or "").strip(),
            lat=float(lat or 0.0),
            lon=float(lon or 0.0),
        )
        records = self.fetch_records(
            seed,
            limit=limit,
            include_weekly_hours=include_weekly_hours,
        )

        formatted: List[Dict[str, Any]] = []
        for rec in records:
            payload = rec.raw_payload if isinstance(rec.raw_payload, dict) else {}
            source_id = rec.source_id or rec.name_candidate.replace(" ", "_").lower()
            entity_id = source_id if source_id.startswith("gmaps_") else f"gmaps_{source_id}"
            description = str(payload.get("description") or "").strip()
            if not description:
                desc_parts: List[str] = []
                if payload.get("address"):
                    desc_parts.append(str(payload["address"]).strip())
                if payload.get("rating") is not None:
                    rating_str = f"★ {payload['rating']}"
                    if payload.get("review_count") is not None:
                        rating_str += f" ({payload['review_count']} reviews)"
                    desc_parts.append(rating_str)
                description = " · ".join(desc_parts)
            formatted.append(
                {
                    "entity_id": entity_id,
                    "name": rec.name_candidate,
                    "category": payload.get("category") or "Attraction",
                    "description": description,
                    "address": payload.get("address"),
                    "rating": payload.get("rating"),
                    "review_count": payload.get("review_count"),
                    "lat": payload.get("lat"),
                    "lon": payload.get("lon"),
                    "hours_status": payload.get("hours_status"),
                    "opening_hours": payload.get("opening_hours") or {},
                    "source": "google_maps",
                    "source_url": payload.get("href") or "",
                }
            )
        return formatted
