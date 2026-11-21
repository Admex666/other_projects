/**
 * VitaSteps Kitérő — Leaflet Térkép & Útvonal Kezelés (ES Module)
 */

import { state, saveProgress } from './state.js';
import { stopAudio, hideGlobalPlayer } from './audio.js';
import { updateHUD, updateStoryScreen, renderBriefScreen } from './ui.js';
import { handleMapPickClick, openTestPanel } from './test-lab.js';
import { isStopLocked, openPaywallModal } from './paywall.js';
import { trackKiteroEvent } from './tracking.js';

export function initMap() {
  if (!state.tourData || state.map) return;

  const initialCenter = state.tourData.map_center || [47.5085, 19.07];
  const initialZoom = state.tourData.default_zoom || 14;

  state.map = L.map('map-container', {
    zoomControl: false,
    attributionControl: false
  }).setView(initialCenter, initialZoom);

  // Zoom vezérlő jobb alsó sarokba
  L.control.zoom({ position: 'bottomright' }).addTo(state.map);

  // Térképcsempe téma szerint
  const currentTheme = document.body.classList.contains('theme-dark') ? 'dark' : 'light';
  updateMapTileTheme(currentTheme);

  // Útvonal Polyline rajzolása: kizárólag a valódi gyalogos nyomvonalon, zöld színnel
  const latlngs =
    state.tourData.walking_route && state.tourData.walking_route.length > 0
      ? state.tourData.walking_route
      : state.tourData.pois.map((p) => p.coords);

  state.routePolyline = L.polyline(latlngs, {
    color: '#529B72',
    weight: 5,
    opacity: 0.8,
    lineCap: 'round',
    lineJoin: 'round'
  }).addTo(state.map);

  // Megálló markerek elhelyezése
  renderMapStopMarkers();

  // Lebegő vezérlők
  const btnRecenter = document.getElementById('btn-recenter-gps');
  if (btnRecenter) {
    btnRecenter.addEventListener('click', () => {
      if (state.userCoords) {
        state.map.setView(state.userCoords, 16, { animate: true });
      } else {
        centerMapOnActive();
      }
    });
  }

  const btnOpenTest = document.getElementById('btn-open-test');
  if (btnOpenTest) {
    btnOpenTest.addEventListener('click', openTestPanel);
  }

  // Térképes megálló-kijelölő kattintás esemény (Helyi Terepteszt)
  state.map.on('click', (e) => {
    if (!state.isMapPickingMode) return;
    handleMapPickClick([e.latlng.lat, e.latlng.lng]);
  });

  centerMapOnActive();
}

export function updateMapTileTheme(theme) {
  if (!state.map) return;

  // ArcGIS REST formátumban a koordináták sorrendje {z}/{y}/{x}
  const tileUrl =
    theme === 'dark'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';

  if (state.tileLayer) {
    state.map.removeLayer(state.tileLayer);
  }
  state.tileLayer = L.tileLayer(tileUrl, {
    maxZoom: 16,
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ'
  }).addTo(state.map);
}

export function refreshMapRoutePolylines() {
  if (!state.map || !state.tourData) return;
  const latlngs =
    state.tourData.walking_route && state.tourData.walking_route.length > 0
      ? state.tourData.walking_route
      : state.tourData.pois.map((p) => p.coords);

  if (state.routePolyline) {
    state.routePolyline.setLatLngs(latlngs);
  } else {
    state.routePolyline = L.polyline(latlngs, {
      color: '#529B72',
      weight: 5,
      opacity: 0.8,
      lineCap: 'round',
      lineJoin: 'round'
    }).addTo(state.map);
  }
  renderMapStopMarkers();
}

export function renderMapStopMarkers() {
  if (!state.map || !state.tourData) return;

  state.stopMarkers.forEach((m) => state.map.removeLayer(m));
  state.stopMarkers = [];

  state.tourData.pois.forEach((poi, index) => {
    if (!poi.coords) return;
    const isCompleted = state.completedStopIds.has(poi.id);
    const isActive = index === state.activeStopIndex;
    const isLocked = isStopLocked(poi);

    let markerClass = 'kitero-marker';
    if (isCompleted) markerClass += ' completed';
    else if (isLocked) markerClass += ' locked';
    else if (isActive) markerClass += ' active';

    const icon = L.divIcon({
      className: 'custom-leaflet-marker',
      html: `<div class="${markerClass}">${
        isCompleted
          ? '<span class="material-symbols-outlined" style="font-size:16px;">check</span>'
          : isLocked
            ? '<span class="material-symbols-outlined" style="font-size:15px;">lock</span>'
            : index + 1
      }</div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16]
    });

    const marker = L.marker(poi.coords, { icon }).addTo(state.map);
    marker.on('click', () => {
      selectStop(index);
    });
    state.stopMarkers.push(marker);
  });

  updateCompletedPolyline();
}

export function updateCompletedPolyline() {
  if (!state.map || !state.tourData) return;

  if (state.completedPolyline) {
    state.map.removeLayer(state.completedPolyline);
    state.completedPolyline = null;
  }

  const completedCoords = [];
  if (Array.isArray(state.tourData.walking_legs) && state.tourData.walking_legs.length > 0) {
    for (let i = 0; i < state.activeStopIndex; i++) {
      if (state.tourData.walking_legs[i]) {
        completedCoords.push(...state.tourData.walking_legs[i]);
      }
    }
  }

  if (completedCoords.length >= 2) {
    state.completedPolyline = L.polyline(completedCoords, {
      color: '#365A45',
      weight: 6,
      opacity: 1.0,
      lineCap: 'round',
      lineJoin: 'round'
    }).addTo(state.map);
  }
}

export function updateUserMarker(lat, lng, accuracy) {
  if (!state.map) return;

  const coords = [lat, lng];
  const radius = Math.min(accuracy || 10, 50);

  if (!state.userMarker) {
    const gpsIcon = L.divIcon({
      className: 'user-gps-container',
      html: '<div class="user-gps-marker"></div>',
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    });
    state.userMarker = L.marker(coords, { icon: gpsIcon, zIndexOffset: 1000 }).addTo(state.map);

    state.accuracyCircle = L.circle(coords, {
      radius,
      color: '#2563EB',
      fillColor: '#2563EB',
      fillOpacity: 0.12,
      weight: 1
    }).addTo(state.map);
  } else {
    state.userMarker.setLatLng(coords);
    if (state.accuracyCircle) {
      state.accuracyCircle.setLatLng(coords);
      state.accuracyCircle.setRadius(radius);
    }
  }
}

export function centerMapOnActive() {
  if (!state.map || !state.tourData) return;
  const activePoi = state.tourData.pois[state.activeStopIndex];
  if (activePoi && activePoi.coords) {
    state.map.setView(activePoi.coords, 16, { animate: true });
  }
}

export function selectStop(index) {
  if (!state.tourData || index < 0 || index >= state.tourData.pois.length) return;
  const targetPoi = state.tourData.pois[index];
  if (isStopLocked(targetPoi)) {
    openPaywallModal('map_stop_click');
    return;
  }
  if (targetPoi && targetPoi.id === 1) {
    trackKiteroEvent('stop_1_started', { source: 'select_stop' });
  }
  if (index !== state.activeStopIndex) {
    stopAudio();
    hideGlobalPlayer();
  }
  state.activeStopIndex = index;
  saveProgress();

  renderMapStopMarkers();
  updateHUD();
  updateStoryScreen();
  centerMapOnActive();
  renderBriefScreen();
}
