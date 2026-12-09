from __future__ import annotations

import asyncio
import logging
import json
import httpx
from bs4 import BeautifulSoup
from datetime import datetime, date
from typing import List, Optional, Dict
from app.models.event import EventItem, EventCategory, EventConfidence, EventStatus, EventVenue
from app.services.events.base import BaseEventConnector

logger = logging.getLogger(__name__)

EVENTBRITE_CITY_SLUGS: Dict[str, str] = {
    # Nyugat- és Dél-Európa
    "barcelona": "spain--barcelona",
    "madrid": "spain--madrid",
    "valencia": "spain--valencia",
    "malaga": "spain--malaga",
    "málaga": "spain--malaga",
    "alicante": "spain--alicante",
    "seville": "spain--seville",
    "sevilla": "spain--seville",
    "palma de mallorca": "spain--palma-de-mallorca",
    "palma": "spain--palma-de-mallorca",
    "tenerife": "spain--santa-cruz-de-tenerife",
    "lisbon": "portugal--lisbon",
    "lisszabon": "portugal--lisbon",
    "porto": "portugal--porto",
    "faro": "portugal--faro",
    "funchal": "portugal--funchal",
    "madeira": "portugal--funchal",
    "madeira (funchal)": "portugal--funchal",
    "rome": "italy--rome",
    "róma": "italy--rome",
    "milan": "italy--milan",
    "milánó": "italy--milan",
    "naples": "italy--naples",
    "nápoly": "italy--naples",
    "bologna": "italy--bologna",
    "florence": "italy--florence",
    "firenze": "italy--florence",
    "venice": "italy--venice",
    "velence": "italy--venice",
    "catania": "italy--catania",
    "bari": "italy--bari",
    "palermo": "italy--palermo",
    "paris": "france--paris",
    "párizs": "france--paris",
    "nice": "france--nice",
    "nizza": "france--nice",
    "lyon": "france--lyon",
    "marseille": "france--marseille",
    "bordeaux": "france--bordeaux",
    "london": "united-kingdom--london",
    "edinburgh": "united-kingdom--edinburgh",
    "manchester": "united-kingdom--manchester",
    "birmingham": "united-kingdom--birmingham",
    "dublin": "ireland--dublin",
    "cork": "ireland--cork",
    "amsterdam": "netherlands--amsterdam",
    "amszterdam": "netherlands--amsterdam",
    "eindhoven": "netherlands--eindhoven",
    "brussels": "belgium--brussels",
    "brüsszel": "belgium--brussels",
    "luxembourg": "luxembourg--luxembourg",
    "luxemburg": "luxembourg--luxembourg",
    "berlin": "germany--berlin",
    "munich": "germany--munich",
    "münchen": "germany--munich",
    "frankfurt": "germany--frankfurt",
    "hamburg": "germany--hamburg",
    "cologne": "germany--cologne",
    "köln": "germany--cologne",
    "vienna": "austria--vienna",
    "bécs": "austria--vienna",
    "salzburg": "austria--salzburg",
    "innsbruck": "austria--innsbruck",
    "zurich": "switzerland--zurich",
    "zürich": "switzerland--zurich",
    "geneva": "switzerland--geneva",
    "genf": "switzerland--geneva",
    "basel": "switzerland--basel",
    "bázel": "switzerland--basel",
    # Közép- és Kelet-Európa, Balkán, Baltikum
    "budapest": "hungary--budapest",
    "prague": "czech-republic--prague",
    "prága": "czech-republic--prague",
    "warsaw": "poland--warsaw",
    "varsó": "poland--warsaw",
    "krakow": "poland--krakow",
    "krakkó": "poland--krakow",
    "cracow": "poland--krakow",
    "gdansk": "poland--gdansk",
    "gdańsk": "poland--gdansk",
    "wroclaw": "poland--wroclaw",
    "wrocław": "poland--wroclaw",
    "bratislava": "slovakia--bratislava",
    "pozsony": "slovakia--bratislava",
    "tallinn": "estonia--tallinn",
    "riga": "latvia--riga",
    "vilnius": "lithuania--vilnius",
    "ljubljana": "slovenia--ljubljana",
    "zagreb": "croatia--zagreb",
    "zágráb": "croatia--zagreb",
    "split": "croatia--split",
    "dubrovnik": "croatia--dubrovnik",
    "zadar": "croatia--zadar",
    "zára": "croatia--zadar",
    "zára (zadar)": "croatia--zadar",
    "belgrade": "serbia--belgrade",
    "belgrád": "serbia--belgrade",
    "sarajevo": "bosnia-and-herzegovina--sarajevo",
    "szarajevó": "bosnia-and-herzegovina--sarajevo",
    "podgorica": "montenegro--podgorica",
    "tirana": "albania--tirana",
    "skopje": "north-macedonia--skopje",
    "szkopje": "north-macedonia--skopje",
    "sofia": "bulgaria--sofia",
    "szófia": "bulgaria--sofia",
    "varna": "bulgaria--varna",
    "várna": "bulgaria--varna",
    "burgas": "bulgaria--burgas",
    "burgasz": "bulgaria--burgas",
    "bucharest": "romania--bucharest",
    "bukarest": "romania--bucharest",
    "cluj-napoca": "romania--cluj-napoca",
    "cluj napoca": "romania--cluj-napoca",
    "kolozsvár": "romania--cluj-napoca",
    "timisoara": "romania--timisoara",
    "timișoara": "romania--timisoara",
    "temesvár": "romania--timisoara",
    "chisinau": "moldova--chisinau",
    "chișinău": "moldova--chisinau",
    # Észak-Európa
    "copenhagen": "denmark--copenhagen",
    "koppenhága": "denmark--copenhagen",
    "billund": "denmark--billund",
    "stockholm": "sweden--stockholm",
    "gothenburg": "sweden--gothenburg",
    "göteborg": "sweden--gothenburg",
    "oslo": "norway--oslo",
    "bergen": "norway--bergen",
    "helsinki": "finland--helsinki",
    "reykjavik": "iceland--reykjavik",
    "reykjavík": "iceland--reykjavik",
    # Mediterrán szigetek, Görögország, Törökország
    "athens": "greece--athens",
    "athén": "greece--athens",
    "thessaloniki": "greece--thessaloniki",
    "thesszaloniki": "greece--thessaloniki",
    "santorini": "greece--santorini",
    "szantorini": "greece--santorini",
    "heraklion": "greece--heraklion",
    "kréta": "greece--heraklion",
    "kréta (heraklion)": "greece--heraklion",
    "crete": "greece--heraklion",
    "valletta": "malta--valletta",
    "malta": "malta--valletta",
    "paphos": "cyprus--paphos",
    "páfosz": "cyprus--paphos",
    "larnaca": "cyprus--larnaca",
    "istanbul": "turkey--istanbul",
    "isztambul": "turkey--istanbul",
    # Távoli célpontok
    "dubai": "united-arab-emirates--dubai",
    "dubaj": "united-arab-emirates--dubai",
    "new york": "ny--new-york",
    "tokyo": "japan--tokyo",
    "tokió": "japan--tokyo",
    "bangkok": "thailand--bangkok",
    "bali": "indonesia--bali",
    "denpasar": "indonesia--bali",
    "sydney": "australia--sydney",
}


class EventbriteConnector(BaseEventConnector):
    """Eventbrite nyílt Schema.org JSON-LD eseménykinyerő valós, ellenőrizhető URL-ekkel."""

    def __init__(self):
        super().__init__(name="eventbrite")
        self.headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9,es;q=0.8",
        }

    async def fetch_events(
        self,
        city: str,
        start_date: date,
        end_date: date,
        is_nye_only: bool = False
    ) -> List[EventItem]:
        city_clean = city.strip().lower()
        slug = EVENTBRITE_CITY_SLUGS.get(city_clean)
        if not slug:
            logger.info("Eventbrite: no slug for city '%s', skipping", city)
            return []

        # Tervezett query utak: NYE keresés esetén new-years-eve--events és party--events,
        # decemberi-januári nem csak NYE keresésnél kiegészítve music--events-szel,
        # egyéb időszakban all-events, music--events, arts--events (max 3 párhuzamos kérés)
        query_paths: List[str] = []
        if is_nye_only:
            query_paths = ["new-years-eve--events", "party--events"]
        elif start_date.month == 12 and end_date.month == 1:
            query_paths = ["new-years-eve--events", "party--events", "music--events"]
        else:
            query_paths = ["all-events", "music--events", "arts--events"]

        collected_events: Dict[str, EventItem] = {}
        semaphore = asyncio.Semaphore(3)

        async def _fetch_path(client: httpx.AsyncClient, q_path: str) -> List[EventItem]:
            url = f"https://www.eventbrite.com/d/{slug}/{q_path}/"
            path_events: List[EventItem] = []
            async with semaphore:
                try:
                    resp = await client.get(url, headers=self.headers)
                    if resp.status_code != 200:
                        logger.warning("Eventbrite returned status %s for url %s", resp.status_code, url)
                        return path_events

                    soup = BeautifulSoup(resp.text, "html.parser")
                    scripts = soup.find_all("script", type="application/ld+json")

                    for s in scripts:
                        if not s.string:
                            continue
                        try:
                            data = json.loads(s.string)
                        except Exception:
                            continue

                        items = []
                        if isinstance(data, dict) and data.get("@type") == "ItemList":
                            items = data.get("itemListElement", [])
                        elif isinstance(data, list):
                            for d in data:
                                if isinstance(d, dict) and d.get("@type") == "ItemList":
                                    items.extend(d.get("itemListElement", []))

                        for elem in items:
                            item_obj = elem.get("item", {}) if isinstance(elem, dict) else {}
                            if not item_obj:
                                continue

                            title = (item_obj.get("name") or "").strip()
                            source_url = item_obj.get("url") or ""
                            raw_start = item_obj.get("startDate")

                            if not title or not source_url or not raw_start:
                                continue

                            # Dátum parse-olás (ISO datetime vagy YYYY-MM-DD)
                            try:
                                if "T" in raw_start:
                                    start_dt = datetime.fromisoformat(raw_start.replace("Z", "+00:00"))
                                else:
                                    d_parts = raw_start.split("-")
                                    start_dt = datetime(int(d_parts[0]), int(d_parts[1]), int(d_parts[2]), 20, 0, 0)
                            except Exception:
                                continue

                            # Szigorú ADR-004 intervallum szűrés! Tilos régi vagy intervallumon kívüli esemény
                            if not self.is_within_range(start_dt, start_date, end_date):
                                continue

                            is_nye = self.detect_nye_relevance(title, None, start_dt)
                            if is_nye_only and not is_nye:
                                continue

                            loc = item_obj.get("location", {})
                            venue_name = loc.get("name") if isinstance(loc, dict) else f"Event Venue {city.title()}"
                            venue_addr = None
                            if isinstance(loc, dict) and isinstance(loc.get("address"), dict):
                                addr_obj = loc["address"]
                                venue_addr = f"{addr_obj.get('streetAddress', '')}, {addr_obj.get('addressLocality', '')}".strip(", ")

                            venue = EventVenue(
                                name=venue_name or f"Venue {city.title()}",
                                address=venue_addr,
                                city=city.title(),
                                country=None
                            )

                            category = self.classify_category(title, None, default=EventCategory.PARTY_NIGHTLIFE if is_nye else EventCategory.CULTURE_ARTS)
                            tags = self.extract_tags(title, None)
                            ev_id = "ev_eb_" + source_url.rstrip("/").split("-")[-1]

                            path_events.append(EventItem(
                                id=ev_id,
                                title=title,
                                description=f"Eventbrite listing in {city.title()}",
                                city=city.title(),
                                venue=venue,
                                start_datetime=start_dt,
                                end_datetime=None,
                                category=category,
                                tags=tags,
                                price_min=None,
                                price_max=None,
                                currency="EUR",
                                is_free=False,
                                source="eventbrite",
                                source_url=source_url,
                                image_url=item_obj.get("image"),
                                confidence=EventConfidence.SCRAPED_STRUCTURED,
                                confidence_score=0.85,
                                status=EventStatus.CONFIRMED,
                                is_nye_relevant=is_nye
                            ))

                except Exception as e:
                    logger.error("Eventbrite scraper error for %s on %s: %s", city, q_path, e)
            return path_events

        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            results = await asyncio.gather(*[_fetch_path(client, qp) for qp in query_paths])
            for ev_list in results:
                for event_item in ev_list:
                    if event_item.id not in collected_events:
                        collected_events[event_item.id] = event_item

        return list(collected_events.values())
