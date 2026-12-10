from __future__ import annotations

import hashlib
import json
import logging
import re
import time as time_module
from datetime import date, datetime, time, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote, urljoin

from bs4 import BeautifulSoup
from playwright.async_api import async_playwright

from app.models.event import (
    EventCategory,
    EventConfidence,
    EventItem,
    EventStatus,
    EventVenue,
)
from app.services.events.base import BaseEventConnector

logger = logging.getLogger(__name__)

GYG_BASE_URL = "https://www.getyourguide.com"
DEFAULT_CACHE_PATH = Path("data/gyg_cache.json")
CACHE_TTL_SECONDS = 86400  # 24 hours
FETCH_TIMEOUT_MS = 15000   # 15 seconds

CHALLENGE_MARKERS = (
    "just a moment",
    "attention required",
    "cf-browser-verification",
    "verify you are human",
    "access denied",
    "enable javascript and cookies to continue",
)


class GetYourGuideConnector(BaseEventConnector):
    """GetYourGuide Playwright-based activity & tour connector (ADR-004 Honest Scraping)."""

    def __init__(self, cache_path: Optional[Path | str] = None, cache_only: bool = False):
        super().__init__(name="getyourguide")
        self.cache_path = Path(cache_path) if cache_path is not None else DEFAULT_CACHE_PATH
        self.cache_only = cache_only
        self._memory_cache: Dict[str, Dict[str, Any]] = {}

    @staticmethod
    def build_cache_key(city: str, start_date: date, end_date: date) -> str:
        return f"{city.strip().lower()}_{start_date.isoformat()}_{end_date.isoformat()}"

    @staticmethod
    def build_search_url(city: str, start_date: date, end_date: date) -> str:
        return (
            f"{GYG_BASE_URL}/s/?q={quote(city.strip())}"
            f"&date_from={start_date.isoformat()}"
            f"&date_to={end_date.isoformat()}"
            f"&currency=EUR"
        )

    def _get_cached_events(self, cache_key: str) -> Optional[List[EventItem]]:
        now = time_module.time()

        # 1. Check in-memory cache
        mem_entry = self._memory_cache.get(cache_key)
        if mem_entry and (now - mem_entry.get("timestamp", 0)) < CACHE_TTL_SECONDS:
            return [EventItem.model_validate(item) for item in mem_entry.get("events", [])]

        # 2. Check disk cache
        if not self.cache_path.exists():
            return None

        try:
            raw = json.loads(self.cache_path.read_text(encoding="utf-8"))
        except Exception as exc:
            logger.warning("Failed to read GetYourGuide disk cache %s: %s", self.cache_path, exc)
            return None

        if not isinstance(raw, dict):
            return None

        disk_entry = raw.get(cache_key)
        if not isinstance(disk_entry, dict):
            return None

        if (now - disk_entry.get("timestamp", 0)) >= CACHE_TTL_SECONDS:
            return None

        raw_events = disk_entry.get("events", [])
        if not raw_events:
            return None

        try:
            events = [EventItem.model_validate(item) for item in raw_events]
        except Exception as exc:
            logger.warning("Invalid cached GetYourGuide event payload for %s: %s", cache_key, exc)
            return None

        self._memory_cache[cache_key] = {
            "timestamp": disk_entry["timestamp"],
            "events": raw_events,
        }
        return events

    def _save_to_cache(self, cache_key: str, events: List[EventItem]) -> None:
        # Never poison the 24h cache with empty/blocked responses
        if not events:
            return

        now = time_module.time()
        serialized = [ev.model_dump(mode="json") for ev in events]
        entry = {"timestamp": now, "events": serialized}
        self._memory_cache[cache_key] = entry

        disk_data: Dict[str, Any] = {}
        if self.cache_path.exists():
            try:
                loaded = json.loads(self.cache_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    disk_data = loaded
            except Exception:
                disk_data = {}

        disk_data[cache_key] = entry
        try:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(
                json.dumps(disk_data, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        except Exception as exc:
            logger.warning("Failed to write GetYourGuide disk cache %s: %s", self.cache_path, exc)

    @staticmethod
    def _is_challenge_page(html: str) -> bool:
        lower_html = html.lower()
        return any(marker in lower_html for marker in CHALLENGE_MARKERS)

    @classmethod
    def _classify_gyg_category(cls, title: str, description: Optional[str]) -> EventCategory:
        text = f"{title} {description or ''}".lower()

        if re.search(r"\b(food|wine|tapas|tasting|cooking|dinner|gastro|paella|culinary|brunch)\b", text):
            return EventCategory.GASTRONOMY
        if re.search(
            r"\b(museum|tour|palace|cathedral|basilica|castle|art|history|exhibition|skip-the-line|monument|gallery)\b",
            text,
        ):
            return EventCategory.CULTURE_ARTS
        if re.search(r"\b(cruise|bus|lights|festival|parade|market|christmas|fireworks|hop-on|boat)\b", text):
            return EventCategory.COMMUNITY_FESTIVAL

        return cls.classify_category(title, description, default=EventCategory.OTHER)

    @staticmethod
    def _extract_price_eur(card_text: str) -> Optional[float]:
        patterns = (
            r"€\s*(\d+(?:[.,]\d{1,2})?)",
            r"(\d+(?:[.,]\d{1,2})?)\s*€",
            r"EUR\s*(\d+(?:[.,]\d{1,2})?)",
        )
        for pattern in patterns:
            match = re.search(pattern, card_text, re.IGNORECASE)
            if match:
                try:
                    return float(match.group(1).replace(",", "."))
                except ValueError:
                    continue
        return None

    @staticmethod
    def _extract_rating_and_duration(card_text: str) -> tuple[Optional[str], Optional[str]]:
        rating_match = re.search(r"\b([1-5]\.\d)\s*(?:\(\s*[\d,.]+\s*(?:reviews?)?\s*\))?", card_text, re.IGNORECASE)
        duration_match = re.search(
            r"\b(\d+(?:\.\d+)?\s*(?:-|to)?\s*(?:\d+(?:\.\d+)?\s*)?(?:hours?|hrs?|days?|minutes?|mins?))\b",
            card_text,
            re.IGNORECASE,
        )
        rating = rating_match.group(1) if rating_match else None
        duration = duration_match.group(1).strip() if duration_match else None
        return rating, duration

    def parse_activity_cards(
        self,
        html: str,
        city: str,
        start_date: date,
        end_date: date,
    ) -> List[EventItem]:
        """Parse GetYourGuide activity cards from rendered HTML into EventItem objects."""
        if not html or self._is_challenge_page(html):
            return []

        soup = BeautifulSoup(html, "html.parser")
        card_selectors = (
            '[data-test-id="vertical-activity-card"]',
            '[data-test-id="activity-card"]',
            "article.activity-card",
            ".vertical-activity-card",
            ".activity-card",
        )

        cards = []
        for selector in card_selectors:
            found = soup.select(selector)
            if found:
                cards = found
                break

        if not cards:
            # Fallback: anchor links pointing to GYG activity detail pages (-t<id>/)
            cards = [
                a for a in soup.find_all("a", href=True)
                if re.search(r"-t\d+/?(?:\?|$)", a["href"])
            ]

        events: List[EventItem] = []
        seen_urls: set[str] = set()
        default_dt = datetime.combine(start_date, time(10, 0), tzinfo=timezone.utc)
        city_clean = city.strip().title()

        for card in cards:
            anchor = card if card.name == "a" and card.get("href") else card.find("a", href=True)
            if not anchor:
                continue

            href = (anchor.get("href") or "").strip()
            if not href:
                continue

            source_url = urljoin(GYG_BASE_URL, href)
            if not source_url.startswith("http"):
                continue

            # Normalize URL without tracking query fragments for deduplication
            canonical_url = source_url.split("#")[0]
            if canonical_url in seen_urls:
                continue

            title_el = card.select_one(
                '[data-test-id*="title"], .activity-card-title, h3, h2'
            )
            title = ""
            if title_el:
                title = " ".join(title_el.get_text(" ", strip=True).split())
            if not title:
                title = " ".join(
                    (anchor.get("title") or anchor.get("aria-label") or anchor.get_text(" ", strip=True)).split()
                )
            if len(title) < 2:
                continue

            seen_urls.add(canonical_url)

            card_text = " ".join(card.get_text(" ", strip=True).split())
            price_min = self._extract_price_eur(card_text)
            rating, duration = self._extract_rating_and_duration(card_text)

            desc_parts = [f"GetYourGuide activity in {city_clean}"]
            if rating:
                desc_parts.append(f"Rating: {rating}")
            if duration:
                desc_parts.append(f"Duration: {duration}")
            description = " | ".join(desc_parts)

            category = self._classify_gyg_category(title, description)
            tags = self.extract_tags(title, description)
            is_nye = self.detect_nye_relevance(title, description, default_dt)

            ev_hash = hashlib.md5(canonical_url.encode("utf-8")).hexdigest()[:10]
            events.append(
                EventItem(
                    id=f"ev_gyg_{ev_hash}",
                    title=title,
                    description=description,
                    city=city_clean,
                    venue=EventVenue(name=f"GetYourGuide {city_clean}", city=city_clean),
                    start_datetime=default_dt,
                    category=category,
                    tags=tags,
                    price_min=price_min,
                    currency="EUR",
                    is_free=(price_min == 0.0) if price_min is not None else False,
                    source=self.name,
                    source_url=canonical_url,
                    confidence=EventConfidence.SCRAPED_STRUCTURED,
                    confidence_score=0.85,
                    status=EventStatus.CONFIRMED,
                    is_nye_relevant=is_nye,
                )
            )

        return events

    async def _fetch_html_with_playwright(self, url: str) -> Optional[str]:
        """Launch headless Chromium with a fresh context per query (ADR-004)."""
        try:
            async with async_playwright() as p:
                browser = await p.chromium.launch(headless=True)
                context = None
                page = None
                try:
                    context = await browser.new_context(
                        user_agent=(
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                            "AppleWebKit/537.36 (KHTML, like Gecko) "
                            "Chrome/124.0.0.0 Safari/537.36"
                        ),
                        locale="en-US",
                    )
                    page = await context.new_page()
                    response = await page.goto(url, wait_until="domcontentloaded", timeout=FETCH_TIMEOUT_MS)

                    if response is None or response.status >= 400:
                        status = response.status if response else "no-response"
                        logger.warning("GetYourGuide returned HTTP %s for %s (ADR-004 clean abort)", status, url)
                        return None

                    try:
                        await page.wait_for_selector(
                            '[data-test-id="vertical-activity-card"], [data-test-id="activity-card"], article.activity-card',
                            timeout=4000,
                        )
                    except Exception:
                        # Selector wait may time out if layout differs or 0 results; inspect rendered DOM anyway
                        pass

                    html = await page.content()
                    if self._is_challenge_page(html):
                        logger.warning("GetYourGuide challenge/anti-bot page detected for %s (ADR-004)", url)
                        return None

                    return html
                finally:
                    if page is not None:
                        await page.close()
                    if context is not None:
                        await context.close()
                    await browser.close()
        except Exception as exc:
            logger.warning("GetYourGuide Playwright fetch failed for %s: %s", url, exc)
            return None

    async def fetch_events(
        self,
        city: str,
        start_date: date,
        end_date: date,
        is_nye_only: bool = False,
    ) -> List[EventItem]:
        cache_key = self.build_cache_key(city, start_date, end_date)
        cached = self._get_cached_events(cache_key)
        if cached is not None:
            return [ev for ev in cached if not is_nye_only or ev.is_nye_relevant]

        if self.cache_only:
            return []

        url = self.build_search_url(city, start_date, end_date)
        html = await self._fetch_html_with_playwright(url)
        if not html:
            return []

        events = self.parse_activity_cards(html, city=city, start_date=start_date, end_date=end_date)
        self._save_to_cache(cache_key, events)

        return [ev for ev in events if not is_nye_only or ev.is_nye_relevant]
