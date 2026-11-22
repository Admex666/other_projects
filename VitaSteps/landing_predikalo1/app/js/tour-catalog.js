/**
 * VitaSteps Kitérő — Moduláris Sétakatalógus & Dinamikus Sétaválasztó (ES Module)
 */

import { state, loadSavedProgress } from './state.js';
import { stopAudio, hideGlobalPlayer } from './audio.js';
import { refreshMapRoutePolylines } from './map.js';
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

  state.originalTourBackup = JSON.parse(JSON.stringify(data));
  state.tourData = JSON.parse(JSON.stringify(data));
  state.currentTourId = tourId;
  state.isFieldTestMode = false;
  return state.tourData;
}

/**
 * Rejtett terepteszt túra (?tour=fieldtest) közvetlen betöltése a tours/test.json fájlból.
 * Nem jelenik meg a tours/index.json katalógusban.
 */
export async function loadFieldTestTour() {
  const res = await fetch('./tours/test.json');
  if (!res.ok) throw new Error('Nem sikerült betölteni a tours/test.json fájlt');
  const data = await res.json();

  state.originalTourBackup = JSON.parse(JSON.stringify(data));
  state.tourData = JSON.parse(JSON.stringify(data));
  state.currentTourId = 'test';
  state.isFieldTestMode = true;
  return state.tourData;
}

/**
 * Dinamikusan rendereli a sétakártyákat a #tours-catalog-container elembe.
 */
export function renderTourSelector() {
  const container = document.getElementById('tours-catalog-container');
  if (!container || !Array.isArray(state.catalog)) return;

  container.innerHTML = '';

  const liveTours = state.catalog.filter((t) => t.type === 'live');
  const comingSoonTours = state.catalog.filter((t) => t.type === 'coming_soon');

  liveTours.forEach((tour) => {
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

  if (state.currentTourId !== tourId || !state.tourData) {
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
  const activeId = state.currentTourId || 'm1';
  const headerTourTitle = document.getElementById('header-tour-title');

  if (headerTourTitle) {
    headerTourTitle.textContent = state.tourData?.short_title || 'Kisföldalatti';
  }

  (state.catalog || [])
    .filter((t) => t.type === 'live')
    .forEach((tour) => {
      const card = document.getElementById(`card-tour-${tour.id}`);
      const badge = document.getElementById(`badge-status-${tour.id}`);
      const btnText = document.getElementById(`btn-text-tour-${tour.id}`);
      const isActive = tour.id === activeId;

      if (card) card.classList.toggle('active-tour', isActive);
      if (badge) badge.style.display = isActive ? 'inline-flex' : 'none';
      if (btnText) {
        if (isActive && state.completedStopIds && state.completedStopIds.size > 0) {
          btnText.textContent = 'Megtekintés / Folytatás';
        } else {
          btnText.textContent = `${tour.short_title || tour.title} Megnyitása`;
        }
      }
    });
}
