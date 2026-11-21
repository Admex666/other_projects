/**
 * VitaSteps Kitérő — GPS Követés, Geofencing (35m) & Screen Wake Lock (ES Module)
 */

import { state, GEOFENCE_RADIUS_METERS } from './state.js';
import { updateUserMarker } from './map.js';
import { playAudio } from './audio.js';
import { showToast, updateHUD } from './ui.js';
import { updateTestTelemetry } from './test-lab.js';

export function startGeolocationTracking() {
  if (!('geolocation' in navigator)) {
    console.warn('Geolocation nem érhető el a böngészőben');
    if (!state.userCoords && state.tourData && state.tourData.pois.length > 0 && state.tourData.pois[0].coords) {
      state.userCoords = [
        state.tourData.pois[0].coords[0] - 0.0015,
        state.tourData.pois[0].coords[1] - 0.0015
      ];
      updateUserPosition(state.userCoords[0], state.userCoords[1], 15);
    }
    return;
  }

  // Párhuzamos watchPosition szivárgás megakadályozása
  if (state.geoWatchId !== null) {
    navigator.geolocation.clearWatch(state.geoWatchId);
    state.geoWatchId = null;
  }

  state.geoWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      if (state.isSimulatedGPS) return;
      updateUserPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
    },
    (err) => {
      console.warn('GPS lekérési figyelmeztetés:', err.message);
      if (!state.userCoords && state.tourData && state.tourData.pois.length > 0 && state.tourData.pois[0].coords) {
        updateUserPosition(
          state.tourData.pois[0].coords[0] - 0.001,
          state.tourData.pois[0].coords[1] - 0.001,
          20
        );
      }
    },
    {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 10000
    }
  );
}

export function updateUserPosition(lat, lng, accuracy) {
  state.userCoords = [lat, lng];
  state.userAccuracy = accuracy || 10;

  updateUserMarker(lat, lng, state.userAccuracy);
  checkGeofence();
  updateHUD();
  updateTestTelemetry();
}

export function checkGeofence() {
  if (!state.userCoords || !state.tourData) return;
  // Valós GPS módban a pontatlan (>50m) fixeket eldobja
  if (!state.isSimulatedGPS && state.userAccuracy > 50) return;

  const currentPoi = state.tourData.pois[state.activeStopIndex];
  if (!currentPoi || !currentPoi.coords) return;

  const distance = calculateDistance(
    state.userCoords[0],
    state.userCoords[1],
    currentPoi.coords[0],
    currentPoi.coords[1]
  );

  if (distance <= GEOFENCE_RADIUS_METERS) {
    onGeofenceArrival(currentPoi, distance);
  }
}

export function onGeofenceArrival(poi, distance) {
  // Végtelen újra-elsülés (spamming) megakadályozása
  if (state.geofenceTriggeredIds.has(poi.id)) return;
  state.geofenceTriggeredIds.add(poi.id);

  const isAlreadyCompleted = state.completedStopIds.has(poi.id);

  const distTag = document.getElementById('hud-distance-tag');
  const distVal = document.getElementById('hud-distance-val');
  if (distTag && distVal) {
    distTag.classList.add('arrived');
    distVal.textContent = `Megérkeztél! (${Math.round(distance)}m)`;
  }

  if (!isAlreadyCompleted) {
    if ('vibrate' in navigator) {
      try {
        navigator.vibrate([200, 100, 200]);
      } catch (e) {}
    }
    showToast(`Megérkeztél a(z) ${poi.id}. állomáshoz: ${poi.name}!`, 'success');
    if (!state.isAudioPlaying) {
      playAudio('hook');
    }
  }
}

/**
 * Távolság számítás két GPS koordináta között (Haversine formula, méterben)
 */
export function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

export function formatDistance(meters) {
  if (meters < 1000) {
    return `${Math.round(meters)} méterre`;
  }
  return `${(meters / 1000).toFixed(1)} km-re`;
}

// ══════════════════════════════════════════════════════════════
// SCREEN WAKE LOCK API (visibilitychange visszaállítással)
// ══════════════════════════════════════════════════════════════
export function setupWakeLock() {
  const btnWake = document.getElementById('btn-wakelock');
  if (btnWake) {
    btnWake.addEventListener('click', toggleWakeLock);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.isWakeLockDesired) {
      requestWakeLock();
    }
  });
}

export async function requestWakeLock() {
  state.isWakeLockDesired = true;
  if ('wakeLock' in navigator) {
    try {
      state.wakeLockSentinel = await navigator.wakeLock.request('screen');
      updateWakeLockUI(true);
      state.wakeLockSentinel.addEventListener('release', () => {
        updateWakeLockUI(false);
        state.wakeLockSentinel = null;
      });
    } catch (err) {
      console.warn('WakeLock kérelem sikertelen:', err);
    }
  }
}

export function toggleWakeLock() {
  if (state.wakeLockSentinel) {
    state.isWakeLockDesired = false;
    state.wakeLockSentinel.release();
    state.wakeLockSentinel = null;
    updateWakeLockUI(false);
    showToast('Képernyő ébrentartása kikapcsolva.');
  } else {
    requestWakeLock();
    showToast('Képernyő ébrentartása bekapcsolva séta közben.');
  }
}

export function updateWakeLockUI(active) {
  const btnWake = document.getElementById('btn-wakelock');
  if (btnWake) {
    btnWake.classList.toggle('active', active);
  }
}
