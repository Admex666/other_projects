/**
 * VitaSteps Kitérő — Moduláris Sétakatalógus & Dinamikus Sétaválasztó (ES Module)
 */

import { state, CUSTOM_TEST_ROUTE_KEY, loadSavedProgress } from './state.js';
import { stopAudio, hideGlobalPlayer, unlockMobileAudio } from './audio.js';
import { refreshMapRoutePolylines, centerMapOnActive } from './map.js';
import {
  showToast,
  showScreen,
  updateGestaltRing,
  renderBriefScreen,
  updateHUD,
  updateStoryScreen,
  renderVaultList,
  updateProfileScreen
} from './ui.js';
import {
  updateTestButtonsVisibility,
  ensureTestTemplateLoaded,
  applySavedCustomTestRoute,
  restoreOriginalRoute,
  generateStopsAroundMe,
  startMapPickerMode
} from './test-lab.js';

/**
 * Betölti a központi sétakatalógust (tours/index.json).
 */
export async function loadTourCatalog() {
  const res = await fetch('./tours/index.json');
  if (!res.ok) throw new Error('Nem sikerült betölteni a tours/index.json fájlt');
  state.catalog = await res.json();
  return state.catalog;
}

/**
 * Betölt egy konkrét sétát ID alapján a tours/<id>.json fájlból.
 */
export async function loadTourById(tourId) {
  const meta = state.catalog.find((t) => t.id === tourId);
  if (!meta || !meta.data_file) {
    throw new Error(`Ismeretlen vagy nem indítható séta: ${tourId}`);
  }

  const res = await fetch(`./${meta.data_file}`);
  if (!res.ok) throw new Error(`Nem sikerült betölteni: ${meta.data_file}`);
  const data = await res.json();

  if (tourId === 'test') {
    state.testTourTemplate = data;
    return data;
  }

  state.originalTourBackup = JSON.parse(JSON.stringify(data));
  state.tourData = JSON.parse(JSON.stringify(data));
  state.currentTourId = tourId;
  return state.tourData;
}

/**
 * Dinamikusan rendereli a sétakártyákat a #tours-catalog-container elembe.
 */
export function renderTourSelector() {
  const container = document.getElementById('tours-catalog-container');
  if (!container || !Array.isArray(state.catalog)) return;

  container.innerHTML = '';

  const liveAndTestTours = state.catalog.filter((t) => t.type === 'live' || t.type === 'test');
  const comingSoonTours = state.catalog.filter((t) => t.type === 'coming_soon');

  liveAndTestTours.forEach((tour) => {
    if (tour.type === 'live') {
      const card = document.createElement('div');
      card.className = 'tour-card';
      card.id = `card-tour-${tour.id}`;
      card.dataset.tour = tour.id;

      const badgesHtml = (tour.badges || [])
        .map((b, i) => `<span class="tour-badge ${i === 0 ? 'badge-dest' : 'badge-cat'}">${b}</span>`)
        .join('');

      card.innerHTML = `
        <div class="tour-card-media">
          <img src="${tour.hero_image || 'assets/pois/hero_m1.jpg'}" alt="${tour.title}" class="tour-card-img">
          <div class="tour-card-badges">
            ${badgesHtml}
            <span class="tour-badge badge-status" id="badge-status-${tour.id}">Aktív Séta</span>
          </div>
        </div>
        <div class="tour-card-body">
          <h2 class="tour-card-title">${tour.title}</h2>
          <p class="tour-card-sub">${tour.subtitle || ''}</p>
          <div class="tour-card-metrics">
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">pin_drop</span>
              <span class="metric-val">${tour.stops_count} megálló</span>
            </div>
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">directions_walk</span>
              <span class="metric-val">${tour.distance}</span>
            </div>
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">schedule</span>
              <span class="metric-val">${tour.duration || '1.5 – 2 óra'}</span>
            </div>
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">record_voice_over</span>
              <span class="metric-val">${tour.narrator || 'Imre narráció'}</span>
            </div>
          </div>
          <p class="tour-card-desc">${tour.description || ''}</p>
          <div class="tour-card-actions">
            <button class="btn-tour-cta primary" id="btn-tour-${tour.id}-open">
              <span class="material-symbols-outlined" style="font-size:18px;">explore</span>
              <span id="btn-text-tour-${tour.id}">${tour.short_title || tour.title} Megnyitása</span>
            </button>
          </div>
        </div>
      `;

      card.addEventListener('click', () => selectTour(tour.id));
      const openBtn = card.querySelector(`#btn-tour-${tour.id}-open`);
      if (openBtn) {
        openBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          selectTour(tour.id);
        });
      }
      container.appendChild(card);
    } else if (tour.type === 'test') {
      const card = document.createElement('div');
      card.className = 'tour-card test-tour-card';
      card.id = 'card-tour-test';
      card.dataset.tour = 'test';

      const badgeClasses = ['badge-test', 'badge-loc', 'badge-voice'];
      const badgesHtml = (tour.badges || [])
        .map((b, i) => `<span class="tour-badge ${badgeClasses[i] || 'badge-test'}">${b}</span>`)
        .join('');

      card.innerHTML = `
        <div class="tour-card-media test-media">
          <div class="tour-test-pattern">
            <div class="test-radar-circle"></div>
            <span class="material-symbols-outlined test-hero-icon">near_me</span>
          </div>
          <div class="tour-card-badges">
            ${badgesHtml}
            <span class="tour-badge badge-status" id="badge-status-test" style="display:none;">Aktív Teszt</span>
          </div>
        </div>
        <div class="tour-card-body">
          <h2 class="tour-card-title">${tour.title}</h2>
          <p class="tour-card-sub">${tour.subtitle || ''}</p>
          <div class="tour-card-metrics">
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">scatter_plot</span>
              <span class="metric-val">${tour.stops_count} megálló</span>
            </div>
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">route</span>
              <span class="metric-val">${tour.distance}</span>
            </div>
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">record_voice_over</span>
              <span class="metric-val">${tour.narrator || 'Imre tesztnarráció'}</span>
            </div>
          </div>
          <p class="tour-card-desc">${tour.description || ''}</p>
          <div class="tour-test-quick-actions">
            <button class="btn-test-quick primary" id="btn-tour-test-around-me">
              <span class="material-symbols-outlined" style="font-size:16px;">bolt</span>
              <span>⚡ 3 megálló lerakása körém</span>
            </button>
            <button class="btn-test-quick" id="btn-tour-test-pick-map">
              <span class="material-symbols-outlined" style="font-size:16px;">edit_location_alt</span>
              <span>🗺️ Megállók kijelölése a térképen</span>
            </button>
            <button class="btn-test-quick subtle" id="btn-tour-test-open">
              <span class="material-symbols-outlined" style="font-size:16px;">play_circle</span>
              <span id="btn-text-tour-test">Teszt Séta Betöltése</span>
            </button>
          </div>
        </div>
      `;

      card.addEventListener('click', (e) => {
        if (
          e.target.closest('#btn-tour-test-around-me') ||
          e.target.closest('#btn-tour-test-pick-map')
        ) {
          return;
        }
        selectTour('test');
      });

      const btnAroundMe = card.querySelector('#btn-tour-test-around-me');
      if (btnAroundMe) {
        btnAroundMe.addEventListener('click', (e) => {
          e.stopPropagation();
          unlockMobileAudio();
          selectTour('test');
          generateStopsAroundMe();
        });
      }

      const btnPickMap = card.querySelector('#btn-tour-test-pick-map');
      if (btnPickMap) {
        btnPickMap.addEventListener('click', (e) => {
          e.stopPropagation();
          unlockMobileAudio();
          selectTour('test');
          startMapPickerMode();
        });
      }

      const btnOpen = card.querySelector('#btn-tour-test-open');
      if (btnOpen) {
        btnOpen.addEventListener('click', (e) => {
          e.stopPropagation();
          selectTour('test');
        });
      }

      container.appendChild(card);
    }
  });

  if (comingSoonTours.length > 0) {
    const heading = document.createElement('div');
    heading.className = 'tours-section-heading';
    heading.textContent = 'Hamarosan Érkező Séták';
    container.appendChild(heading);

    comingSoonTours.forEach((tour) => {
      const card = document.createElement('div');
      card.className = 'tour-card coming-soon-card';
      card.innerHTML = `
        <div class="tour-card-body">
          <div class="tour-card-header-row">
            <div>
              <h3 class="tour-card-title small">${tour.title}</h3>
              <p class="tour-card-sub">${tour.subtitle || tour.description || ''}</p>
            </div>
            <span class="tour-badge badge-soon">Hamarosan</span>
          </div>
          <div class="tour-card-metrics">
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">pin_drop</span>
              <span class="metric-val">${tour.stops_count} megálló</span>
            </div>
            <div class="tour-metric-item">
              <span class="material-symbols-outlined metric-icon">directions_walk</span>
              <span class="metric-val">${tour.distance}</span>
            </div>
          </div>
        </div>
      `;
      container.appendChild(card);
    });
  }

  updateTourSelectorUI();
}

export async function selectTour(tourId) {
  stopAudio();
  hideGlobalPlayer();
  state.geofenceTriggeredIds.clear();

  if (tourId === 'test') {
    const headerTourTitle = document.getElementById('header-tour-title');
    if (headerTourTitle) headerTourTitle.textContent = 'Terepteszt';
    updateTestButtonsVisibility(true);

    await ensureTestTemplateLoaded();
    const hasSaved = Boolean(localStorage.getItem(CUSTOM_TEST_ROUTE_KEY));
    if (hasSaved) {
      applySavedCustomTestRoute();
      loadSavedProgress();
      refreshMapRoutePolylines();
      renderBriefScreen();
      updateHUD();
      updateStoryScreen();
      updateGestaltRing();
      renderVaultList();
      updateProfileScreen();
      updateTourSelectorUI();
      showScreen('screen-map');
      centerMapOnActive();
      showToast('Mentett terepteszt betöltve!', 'success');
    } else {
      updateTourSelectorUI();
      showScreen('screen-map');
      showToast('Válassz akciót: ⚡ 3 megálló lerakása köréd, vagy 🗺️ kijelölés a térképen!');
    }
    return;
  }

  // Éles (live) séta kiválasztása
  if (tourId === 'm1' && (state.tourData?.is_custom_test || localStorage.getItem(CUSTOM_TEST_ROUTE_KEY))) {
    restoreOriginalRoute('screen-brief');
    showToast('Kisföldalatti séta aktív!', 'success');
    return;
  }

  if (state.currentTourId !== tourId || !state.tourData || state.tourData.is_custom_test) {
    try {
      await loadTourById(tourId);
      loadSavedProgress();
      refreshMapRoutePolylines();
      renderBriefScreen();
      updateHUD();
      updateStoryScreen();
      updateGestaltRing();
      renderVaultList();
      updateProfileScreen();
    } catch (err) {
      console.error('Séta betöltési hiba:', err);
      showToast('Nem sikerült betölteni a választott sétát.', 'error');
      return;
    }
  }

  const headerTourTitle = document.getElementById('header-tour-title');
  if (headerTourTitle) {
    headerTourTitle.textContent = state.tourData?.short_title || 'Kisföldalatti';
  }
  updateTourSelectorUI();
  showScreen('screen-brief');
  showToast(`${state.tourData?.short_title || 'Séta'} aktív!`, 'success');
}

export function updateTourSelectorUI() {
  const isCustom = Boolean(
    state.tourData?.is_custom_test || localStorage.getItem(CUSTOM_TEST_ROUTE_KEY)
  );

  const cardM1 = document.getElementById('card-tour-m1');
  const badgeM1 = document.getElementById('badge-status-m1');
  const btnTextM1 = document.getElementById('btn-text-tour-m1');

  const cardTest = document.getElementById('card-tour-test');
  const badgeTest = document.getElementById('badge-status-test');
  const btnTextTest = document.getElementById('btn-text-tour-test');

  const headerTourTitle = document.getElementById('header-tour-title');

  if (isCustom) {
    if (headerTourTitle) headerTourTitle.textContent = 'Terepteszt';
    if (cardM1) cardM1.classList.remove('active-tour');
    if (badgeM1) badgeM1.style.display = 'none';
    if (btnTextM1) btnTextM1.textContent = 'Visszaváltás Kisföldalattira';

    if (cardTest) cardTest.classList.add('active-tour');
    if (badgeTest) badgeTest.style.display = 'inline-flex';
    if (btnTextTest) btnTextTest.textContent = 'Teszt Folytatása a Térképen';
  } else {
    if (headerTourTitle) headerTourTitle.textContent = state.tourData?.short_title || 'Kisföldalatti';
    if (cardM1) cardM1.classList.add('active-tour');
    if (badgeM1) badgeM1.style.display = 'inline-flex';
    if (btnTextM1) {
      btnTextM1.textContent =
        state.completedStopIds && state.completedStopIds.size > 0
          ? 'Megtekintés / Folytatás'
          : 'Kisföldalatti Megnyitása';
    }

    if (cardTest) cardTest.classList.remove('active-tour');
    if (badgeTest) badgeTest.style.display = 'none';
    if (btnTextTest) {
      btnTextTest.textContent = localStorage.getItem(CUSTOM_TEST_ROUTE_KEY)
        ? 'Mentett Teszt Betöltése'
        : 'Teszt Séta Betöltése';
    }
  }
}
