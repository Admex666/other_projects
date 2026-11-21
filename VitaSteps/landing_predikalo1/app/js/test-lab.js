/**
 * VitaSteps Kitérő — Teszt Labor, GPS Szimulátor & Helyi Terepteszt (ES Module)
 */

import { state, CUSTOM_TEST_ROUTE_KEY, loadSavedProgress, saveProgress } from './state.js';
import { stopAudio, hideGlobalPlayer, unlockMobileAudio } from './audio.js';
import { refreshMapRoutePolylines, renderMapStopMarkers, centerMapOnActive, selectStop } from './map.js';
import { startGeolocationTracking, updateUserPosition, calculateDistance, requestWakeLock } from './gps.js';
import {
  showToast,
  showScreen,
  updateGestaltRing,
  renderBriefScreen,
  updateHUD,
  updateStoryScreen,
  renderVaultList,
  updateProfileScreen,
  completeCurrentStop,
  handleProgressReset
} from './ui.js';
import { updateTourSelectorUI } from './tour-catalog.js';

export function setupTestMode() {
  const btnTestToggle = document.getElementById('test-mode-toggle-btn');
  if (btnTestToggle) btnTestToggle.addEventListener('click', openTestPanel);

  const btnCloseTest = document.getElementById('btn-close-test');
  if (btnCloseTest) btnCloseTest.addEventListener('click', closeTestPanel);

  const btnNext = document.getElementById('test-btn-next');
  if (btnNext) {
    btnNext.addEventListener('click', () => {
      if (!state.tourData) return;
      teleportToStop(state.activeStopIndex);
      completeCurrentStop();
    });
  }

  const btnUnlockAll = document.getElementById('test-btn-unlock-all');
  if (btnUnlockAll) {
    btnUnlockAll.addEventListener('click', () => {
      if (!state.tourData) return;
      state.tourData.pois.forEach((p) => state.completedStopIds.add(p.id));
      state.isFinished = true;
      saveProgress();
      updateGestaltRing();
      renderVaultList();
      renderBriefScreen();
      renderMapStopMarkers();
      updateProfileScreen();
      closeTestPanel();
      showScreen('screen-finish');
      showToast(`Teszt: Mind a(z) ${state.tourData.pois.length} megálló feloldva!`, 'success');
    });
  }

  const btnRealGPS = document.getElementById('test-btn-real-gps');
  if (btnRealGPS) {
    btnRealGPS.addEventListener('click', () => {
      state.isSimulatedGPS = false;
      showToast('Valós GPS nyomkövetés aktív.');
      startGeolocationTracking();
    });
  }

  const btnReset = document.getElementById('test-btn-reset-data');
  if (btnReset) {
    btnReset.addEventListener('click', () => {
      handleProgressReset();
      closeTestPanel();
    });
  }

  const btnPickMap = document.getElementById('test-btn-pick-map');
  if (btnPickMap) btnPickMap.addEventListener('click', startMapPickerMode);

  const btnSavePicked = document.getElementById('btn-save-picked-route');
  if (btnSavePicked) {
    btnSavePicked.addEventListener('click', () => {
      unlockMobileAudio();
      savePickedRouteAndStart();
    });
  }

  const btnCancelPicked = document.getElementById('btn-cancel-picked-route');
  if (btnCancelPicked) btnCancelPicked.addEventListener('click', cancelMapPickerMode);

  const btnAroundMe = document.getElementById('test-btn-around-me');
  if (btnAroundMe) {
    btnAroundMe.addEventListener('click', () => {
      unlockMobileAudio();
      generateStopsAroundMe();
    });
  }

  const btnRestoreOrig = document.getElementById('test-btn-restore-original');
  if (btnRestoreOrig) {
    btnRestoreOrig.addEventListener('click', () => restoreOriginalRoute('screen-map'));
  }
}

export function updateTestButtonsVisibility(show) {
  const headerTestBtn = document.getElementById('test-mode-toggle-btn');
  const mapTestBtn = document.getElementById('btn-open-test');
  if (headerTestBtn) headerTestBtn.style.display = show ? 'flex' : 'none';
  if (mapTestBtn) mapTestBtn.style.display = show ? 'flex' : 'none';
}

export async function ensureTestTemplateLoaded() {
  if (state.testTourTemplate) return state.testTourTemplate;
  try {
    const res = await fetch('./tours/test.json');
    if (res.ok) {
      state.testTourTemplate = await res.json();
    }
  } catch (e) {
    console.warn('Nem sikerült betölteni a tours/test.json sablont:', e);
  }
  return state.testTourTemplate;
}

export function buildCustomTestTourData(coords, walkingRoute, walkingLegs) {
  const template = state.testTourTemplate;
  const baseTour = state.originalTourBackup;
  const sourcePois = template?.pois || baseTour?.pois || [];
  const count = Math.min(coords.length, sourcePois.length);

  const built = {
    id: 'test',
    is_custom_test: true,
    title: template?.title || 'Helyi Terepteszt',
    short_title: template?.short_title || 'Terepteszt',
    subtitle: template?.subtitle || 'Élő GPS és hangindítás tesztállomás',
    audio_prefix: template?.audio_prefix || 'test_',
    distance: template?.distance || 'Egyedi táv',
    duration: template?.duration || '10 – 20 perc',
    default_zoom: template?.default_zoom || 16,
    map_center: coords[0],
    walking_route: walkingRoute && walkingRoute.length > 0 ? walkingRoute : coords,
    walking_legs: walkingLegs || [],
    pois: sourcePois.slice(0, count).map((poi, idx) => ({
      ...JSON.parse(JSON.stringify(poi)),
      id: idx + 1,
      coords: coords[idx],
      is_custom_test: true
    }))
  };
  return built;
}

export function applySavedCustomTestRoute() {
  try {
    const rawCustom = localStorage.getItem(CUSTOM_TEST_ROUTE_KEY);
    if (!rawCustom) return false;
    const custom = JSON.parse(rawCustom);
    if (Array.isArray(custom.coords) && custom.coords.length >= 2) {
      state.tourData = buildCustomTestTourData(
        custom.coords,
        custom.walking_route,
        custom.walking_legs
      );
      state.currentTourId = 'test';
      return true;
    }
  } catch (e) {
    console.warn('Nem sikerült az egyedi terepteszt útvonalat betölteni:', e);
  }
  return false;
}

export async function fetchOSRMFootRoute(coordsList) {
  if (!Array.isArray(coordsList) || coordsList.length < 2) {
    return { walking_route: coordsList || [], walking_legs: [] };
  }
  try {
    const coordStr = coordsList.map((c) => `${c[1]},${c[0]}`).join(';');
    const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordStr}?overview=full&geometries=geojson&steps=true`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('OSRM HTTP hiba');
    const data = await res.json();
    if (data.routes && data.routes[0]) {
      const route = data.routes[0];
      const walking_route = route.geometry.coordinates.map((pt) => [pt[1], pt[0]]);
      const walking_legs = (route.legs || []).map((leg, i) => {
        const legCoords = [];
        if (Array.isArray(leg.steps)) {
          leg.steps.forEach((step) => {
            if (step.geometry && Array.isArray(step.geometry.coordinates)) {
              step.geometry.coordinates.forEach((c) => legCoords.push([c[1], c[0]]));
            }
          });
        }
        return legCoords.length > 0 ? legCoords : [coordsList[i], coordsList[i + 1]];
      });
      return { walking_route, walking_legs };
    }
  } catch (e) {
    console.warn('OSRM gyalogos útvonal lekérés sikertelen, egyenes szakaszok használata:', e);
  }
  const fallbackLegs = [];
  for (let i = 0; i < coordsList.length - 1; i++) {
    fallbackLegs.push([coordsList[i], coordsList[i + 1]]);
  }
  return { walking_route: coordsList, walking_legs: fallbackLegs };
}

export function startMapPickerMode() {
  closeTestPanel();
  showScreen('screen-map');
  state.isMapPickingMode = true;
  state.pickedCoords = [];
  state.pickedRouteData = null;
  clearPickedPreview();

  const banner = document.getElementById('map-picker-banner');
  const textEl = document.getElementById('map-picker-text');
  const saveBtn = document.getElementById('btn-save-picked-route');
  if (banner) banner.style.display = 'flex';
  if (textEl) textEl.textContent = '📍 Bökj a térképre az 1. megálló lerakásához! (0 kijelölve)';
  if (saveBtn) saveBtn.disabled = true;

  if (state.map) {
    setTimeout(() => {
      state.map.invalidateSize();
      if (state.userCoords) {
        state.map.setView(state.userCoords, 17, { animate: true });
      }
    }, 150);
  }
}

export function clearPickedPreview() {
  if (!state.map) return;
  state.pickedMarkers.forEach((m) => state.map.removeLayer(m));
  state.pickedMarkers = [];
  if (state.pickedPreviewLine) {
    state.map.removeLayer(state.pickedPreviewLine);
    state.pickedPreviewLine = null;
  }
}

export async function handleMapPickClick(latlng) {
  const maxStops = state.testTourTemplate?.pois?.length || state.originalTourBackup?.pois?.length || 9;
  if (state.pickedCoords.length >= maxStops) {
    showToast(`Maximum ${maxStops} megálló jelölhető ki!`, 'info');
    return;
  }

  state.pickedCoords.push(latlng);
  const count = state.pickedCoords.length;

  if (state.map) {
    const icon = L.divIcon({
      className: 'custom-leaflet-marker',
      html: `<div class="kitero-marker active">${count}</div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16]
    });
    const m = L.marker(latlng, { icon }).addTo(state.map);
    state.pickedMarkers.push(m);
  }

  const textEl = document.getElementById('map-picker-text');
  const saveBtn = document.getElementById('btn-save-picked-route');
  if (textEl) {
    if (count < maxStops) {
      textEl.textContent = `📍 Bökj a térképre a(z) ${count + 1}. megálló lerakásához! (${count} kijelölve)`;
    } else {
      textEl.textContent = `📍 Elérted a maximális ${count} megállót! Kattints a Mentésre.`;
    }
  }
  if (saveBtn) saveBtn.disabled = count < 2;

  if (count >= 2) {
    state.pickedRouteData = await fetchOSRMFootRoute(state.pickedCoords);
    if (state.map && state.pickedRouteData) {
      if (state.pickedPreviewLine) state.map.removeLayer(state.pickedPreviewLine);
      state.pickedPreviewLine = L.polyline(state.pickedRouteData.walking_route, {
        color: '#529B72',
        weight: 5,
        dashArray: '6, 6',
        opacity: 0.9
      }).addTo(state.map);
    }
  }
}

export async function savePickedRouteAndStart() {
  if (state.pickedCoords.length < 2) return;
  await ensureTestTemplateLoaded();
  const routeInfo = state.pickedRouteData || (await fetchOSRMFootRoute(state.pickedCoords));
  state.isMapPickingMode = false;
  const banner = document.getElementById('map-picker-banner');
  if (banner) banner.style.display = 'none';
  clearPickedPreview();

  const coordsCopy = [...state.pickedCoords];
  applyCustomCoordinatesToTour(coordsCopy, routeInfo.walking_route, routeInfo.walking_legs);
  showToast(`Helyi terepteszt elindítva (${coordsCopy.length} megállóval)! Sétálj az 1. ponthoz!`, 'success');
}

export function cancelMapPickerMode() {
  state.isMapPickingMode = false;
  state.pickedCoords = [];
  state.pickedRouteData = null;
  clearPickedPreview();
  const banner = document.getElementById('map-picker-banner');
  if (banner) banner.style.display = 'none';
}

export function applyCustomCoordinatesToTour(coords, walkingRoute, walkingLegs) {
  stopAudio();
  hideGlobalPlayer();
  state.geofenceTriggeredIds.clear();

  state.tourData = buildCustomTestTourData(coords, walkingRoute, walkingLegs);
  state.currentTourId = 'test';

  localStorage.setItem(
    CUSTOM_TEST_ROUTE_KEY,
    JSON.stringify({
      coords,
      walking_route: state.tourData.walking_route,
      walking_legs: state.tourData.walking_legs
    })
  );

  updateTestButtonsVisibility(true);

  state.completedStopIds.clear();
  state.activeStopIndex = 0;
  state.isFinished = false;
  state.startTime = new Date();
  saveProgress();

  state.isSimulatedGPS = false;
  startGeolocationTracking();
  requestWakeLock();

  updateGestaltRing();
  renderBriefScreen();
  refreshMapRoutePolylines();
  updateHUD();
  updateStoryScreen();
  renderVaultList();
  updateProfileScreen();
  updateTourSelectorUI();
  showScreen('screen-map');
  centerMapOnActive();
}

export function generateStopsAroundMe() {
  const createFromBase = async (lat, lng) => {
    await ensureTestTemplateLoaded();
    const coords = [
      [lat + 0.0004, lng + 0.0004],
      [lat + 0.0008, lng + 0.0008],
      [lat + 0.0012, lng + 0.0012]
    ];
    closeTestPanel();
    showToast('Gyalogos tesztútvonal tervezése a környékeden...');
    const routeInfo = await fetchOSRMFootRoute(coords);
    applyCustomCoordinatesToTour(coords, routeInfo.walking_route, routeInfo.walking_legs);
    updateUserPosition(lat, lng, 10);
    showToast('3 megálló lerakva köréd (~50m-enként)! Indulhat a séta!', 'success');
  };

  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => createFromBase(pos.coords.latitude, pos.coords.longitude),
      () => {
        if (state.userCoords) {
          createFromBase(state.userCoords[0], state.userCoords[1]);
        } else {
          showToast('Nem sikerült lekérni a valós GPS pozíciót! Engedélyezd a helymeghatározást.', 'error');
        }
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  } else if (state.userCoords) {
    createFromBase(state.userCoords[0], state.userCoords[1]);
  } else {
    showToast('A böngésző nem támogatja a GPS helymeghatározást.', 'error');
  }
}

export function restoreOriginalRoute(targetScreen = 'screen-map') {
  stopAudio();
  hideGlobalPlayer();
  state.geofenceTriggeredIds.clear();

  localStorage.removeItem(CUSTOM_TEST_ROUTE_KEY);
  if (state.originalTourBackup) {
    state.tourData = JSON.parse(JSON.stringify(state.originalTourBackup));
    state.currentTourId = state.tourData.id || 'm1';
    if (state.tourData.is_custom_test) delete state.tourData.is_custom_test;
    if (Array.isArray(state.tourData.pois)) {
      state.tourData.pois.forEach((p) => {
        if (p.is_custom_test) delete p.is_custom_test;
      });
    }
  }

  cancelMapPickerMode();
  loadSavedProgress();

  const params = new URLSearchParams(window.location.search);
  updateTestButtonsVisibility(params.get('test_mode') === '1');

  updateGestaltRing();
  renderBriefScreen();
  refreshMapRoutePolylines();
  updateHUD();
  updateStoryScreen();
  renderVaultList();
  updateProfileScreen();
  updateTourSelectorUI();
  closeTestPanel();
  showScreen(targetScreen);
  if (targetScreen === 'screen-map') {
    centerMapOnActive();
  }
  showToast('Eredeti Kisföldalatti útvonal (9 megálló) visszaállítva!', 'success');
}

export function openTestPanel() {
  renderTestGrid();
  const overlay = document.getElementById('test-panel-overlay');
  if (overlay) overlay.classList.add('active');
  updateTestTelemetry();
}

export function closeTestPanel() {
  const overlay = document.getElementById('test-panel-overlay');
  if (overlay) overlay.classList.remove('active');
}

export function renderTestGrid() {
  if (!state.tourData) return;
  const grid = document.getElementById('test-stops-grid');
  if (!grid) return;

  grid.innerHTML = '';
  state.tourData.pois.forEach((poi, index) => {
    const btn = document.createElement('button');
    btn.className = `test-poi-btn ${index === state.activeStopIndex ? 'active' : ''}`;
    btn.textContent = `${poi.id}. ${poi.name.split(' ')[0]}`;
    btn.title = poi.name;
    btn.addEventListener('click', () => {
      teleportToStop(index);
    });
    grid.appendChild(btn);
  });
}

export function teleportToStop(index) {
  if (!state.tourData || !state.tourData.pois[index]) return;
  const targetPoi = state.tourData.pois[index];
  if (!targetPoi.coords) return;

  state.isSimulatedGPS = true;
  const simLat = targetPoi.coords[0] + 0.00008;
  const simLng = targetPoi.coords[1] + 0.00008;

  selectStop(index);
  updateUserPosition(simLat, simLng, 5);

  if (state.map) {
    state.map.setView([simLat, simLng], 17, { animate: true });
  }

  renderTestGrid();
  showToast(`Teleportálva: ${targetPoi.name} (10m)`, 'success');
}

export function updateTestTelemetry() {
  const dump = document.getElementById('test-telemetry-dump');
  if (!dump || !state.tourData) return;

  const currentPoi = state.tourData.pois[state.activeStopIndex];
  const dist =
    state.userCoords && currentPoi && currentPoi.coords
      ? Math.round(
          calculateDistance(
            state.userCoords[0],
            state.userCoords[1],
            currentPoi.coords[0],
            currentPoi.coords[1]
          )
        )
      : 'N/A';

  dump.textContent = `GPS: ${state.isSimulatedGPS ? 'SZIMULÁLT' : 'ÉLES'} | Cél: ${currentPoi?.name || 'N/A'} | Táv: ${dist}m | Geofence: 35m`;
}
