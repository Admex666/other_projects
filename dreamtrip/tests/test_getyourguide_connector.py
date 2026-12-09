import json
import time as time_module
from datetime import date
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.models.event import EventCategory, EventConfidence
from app.services.event_intelligence_service import EventIntelligenceService
from app.services.events.getyourguide_connector import (
    CACHE_TTL_SECONDS,
    GetYourGuideConnector,
)


SAMPLE_GYG_HTML = """
<html>
  <body>
    <div data-test-id="vertical-activity-card">
      <a href="/barcelona-l45/sagrada-familia-skip-the-line-guided-tour-t123456/">
        <h3 data-test-id="activity-card-title">Sagrada Familia Skip-the-Line Guided Tour</h3>
      </a>
      <span class="rating">4.8 (2,410)</span>
      <span class="duration">1.5 hours</span>
      <span data-test-id="price">From €49.50</span>
    </div>
    <div data-test-id="vertical-activity-card">
      <a href="/barcelona-l45/barcelona-tapas-and-wine-walking-tour-t654321/">
        <h3 data-test-id="activity-card-title">Barcelona Tapas &amp; Wine Tasting</h3>
      </a>
      <span class="rating">4.9 (890)</span>
      <span class="duration">3 hours</span>
      <span data-test-id="price">65,00 €</span>
    </div>
    <div data-test-id="vertical-activity-card">
      <a href="https://www.getyourguide.com/barcelona-l45/christmas-lights-bus-cruise-t999888/">
        <h3 data-test-id="activity-card-title">Christmas Lights Open-Top Bus &amp; Harbor Cruise</h3>
      </a>
      <span class="duration">90 minutes</span>
      <span data-test-id="price">EUR 25</span>
    </div>
  </body>
</html>
"""


def _make_mock_playwright(status: int = 200, html: str = SAMPLE_GYG_HTML):
    response = MagicMock()
    response.status = status

    page = AsyncMock()
    page.goto = AsyncMock(return_value=response)
    page.wait_for_selector = AsyncMock()
    page.content = AsyncMock(return_value=html)
    page.close = AsyncMock()

    context = AsyncMock()
    context.new_page = AsyncMock(return_value=page)
    context.close = AsyncMock()

    browser = AsyncMock()
    browser.new_context = AsyncMock(return_value=context)
    browser.close = AsyncMock()

    pw_instance = MagicMock()
    pw_instance.chromium.launch = AsyncMock(return_value=browser)

    pw_cm = AsyncMock()
    pw_cm.__aenter__ = AsyncMock(return_value=pw_instance)
    pw_cm.__aexit__ = AsyncMock(return_value=False)
    return pw_cm, pw_instance


def test_parse_activity_cards_extracts_fields_categories_and_urls(tmp_path):
    connector = GetYourGuideConnector(cache_path=tmp_path / "gyg_cache.json")
    start_d = date(2026, 12, 28)
    end_d = date(2027, 1, 3)

    events = connector.parse_activity_cards(SAMPLE_GYG_HTML, city="barcelona", start_date=start_d, end_date=end_d)

    assert len(events) == 3

    tour = events[0]
    assert tour.title == "Sagrada Familia Skip-the-Line Guided Tour"
    assert tour.source == "getyourguide"
    assert tour.source_url == "https://www.getyourguide.com/barcelona-l45/sagrada-familia-skip-the-line-guided-tour-t123456/"
    assert tour.price_min == 49.50
    assert tour.currency == "EUR"
    assert tour.category == EventCategory.CULTURE_ARTS
    assert "4.8" in (tour.description or "")
    assert "1.5 hours" in (tour.description or "")
    assert tour.confidence == EventConfidence.SCRAPED_STRUCTURED
    assert tour.confidence_score == 0.85
    assert start_d <= tour.start_datetime.date() <= end_d

    food = events[1]
    assert food.category == EventCategory.GASTRONOMY
    assert food.price_min == 65.00
    assert "4.9" in (food.description or "")
    assert "3 hours" in (food.description or "")

    cruise = events[2]
    assert cruise.category == EventCategory.COMMUNITY_FESTIVAL
    assert cruise.price_min == 25.00
    assert "90 minutes" in (cruise.description or "")


@pytest.mark.asyncio
async def test_adr004_403_and_challenge_page_return_empty_without_caching(tmp_path):
    cache_file = tmp_path / "gyg_cache.json"
    connector = GetYourGuideConnector(cache_path=cache_file)
    start_d = date(2026, 12, 28)
    end_d = date(2027, 1, 3)

    pw_403, _ = _make_mock_playwright(status=403, html="<html><body>Forbidden</body></html>")
    with patch("app.services.events.getyourguide_connector.async_playwright", return_value=pw_403):
        result_403 = await connector.fetch_events("Barcelona", start_d, end_d)
    assert result_403 == []
    assert not cache_file.exists()

    challenge_html = "<html><head><title>Just a moment...</title></head><body>cf-browser-verification</body></html>"
    pw_challenge, _ = _make_mock_playwright(status=200, html=challenge_html)
    with patch("app.services.events.getyourguide_connector.async_playwright", return_value=pw_challenge):
        result_challenge = await connector.fetch_events("Barcelona", start_d, end_d)
    assert result_challenge == []
    assert not cache_file.exists()


@pytest.mark.asyncio
async def test_24h_memory_and_disk_cache_avoids_relaunching_playwright(tmp_path):
    cache_file = tmp_path / "gyg_cache.json"
    connector = GetYourGuideConnector(cache_path=cache_file)
    start_d = date(2026, 12, 28)
    end_d = date(2027, 1, 3)

    pw_cm, _ = _make_mock_playwright(status=200, html=SAMPLE_GYG_HTML)
    with patch("app.services.events.getyourguide_connector.async_playwright", return_value=pw_cm) as pw_mock:
        first_run = await connector.fetch_events("Barcelona", start_d, end_d)
        second_run = await connector.fetch_events("Barcelona", start_d, end_d)

    assert len(first_run) == 3
    assert len(second_run) == 3
    assert pw_mock.call_count == 1
    assert cache_file.exists()

    # Fresh connector instance should hit disk cache without launching Playwright
    fresh_connector = GetYourGuideConnector(cache_path=cache_file)
    with patch("app.services.events.getyourguide_connector.async_playwright") as pw_mock_fresh:
        third_run = await fresh_connector.fetch_events("Barcelona", start_d, end_d)
    assert len(third_run) == 3
    assert pw_mock_fresh.call_count == 0

    # Expired disk cache (> 24h) should trigger a new Playwright fetch
    raw_cache = json.loads(cache_file.read_text(encoding="utf-8"))
    key = GetYourGuideConnector.build_cache_key("Barcelona", start_d, end_d)
    raw_cache[key]["timestamp"] = time_module.time() - CACHE_TTL_SECONDS - 10
    cache_file.write_text(json.dumps(raw_cache), encoding="utf-8")

    expired_connector = GetYourGuideConnector(cache_path=cache_file)
    pw_cm_2, _ = _make_mock_playwright(status=200, html=SAMPLE_GYG_HTML)
    with patch("app.services.events.getyourguide_connector.async_playwright", return_value=pw_cm_2) as pw_mock_expired:
        fourth_run = await expired_connector.fetch_events("Barcelona", start_d, end_d)
    assert len(fourth_run) == 3
    assert pw_mock_expired.call_count == 1


def test_event_intelligence_service_wires_getyourguide_connector():
    service = EventIntelligenceService()
    connector_names = [c.name for c in service.connectors]
    assert "getyourguide" in connector_names
