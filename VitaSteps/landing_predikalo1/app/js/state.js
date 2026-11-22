/**
 * VitaSteps Kitérő — Központi Állapotkezelés & Perzisztencia (ES Module)
 */

export const THEME_KEY = 'kitero_theme';
export const CUSTOM_TEST_ROUTE_KEY = 'kitero_custom_test_route_v1';
export const GEOFENCE_RADIUS_METERS = 35;

export const state = {
  // Sétakatalógus & Aktív túra
  catalog: [],
  currentTourId: 'm1',
  isFieldTestMode: false,
  tourData: null,
  originalTourBackup: null,
  testTourTemplate: null,

  // Haladás
  activeStopIndex: 0,
  completedStopIds: new Set(),
  geofenceTriggeredIds: new Set(),
  startTime: null,
  isFinished: false,

  // Térképes megálló-kijelölő (Helyi Terepteszt)
  isMapPickingMode: false,
  pickedCoords: [],
  pickedMarkers: [],
  pickedPreviewLine: null,
  pickedRouteData: null,

  // Felhasználói GPS pozíció
  userCoords: null, // [lat, lng]
  userAccuracy: 0,
  isSimulatedGPS: false,
  geoWatchId: null,

  // Leaflet térkép rétegek
  map: null,
  stopMarkers: [],
  userMarker: null,
  accuracyCircle: null,
  routePolyline: null,
  completedPolyline: null,
  tileLayer: null,

  // Wake Lock API
  wakeLockSentinel: null,
  isWakeLockDesired: false,

  // Vendég előnézet állapot
  guestPreviewSeenStop1: typeof sessionStorage !== 'undefined' && sessionStorage.getItem('kitero_guest_preview_seen_stop1') === 'true',

  // Audio lejátszó
  audioMode: 'hook', // 'hook' | 'story'
  isAudioPlaying: false,
  playbackRate: 1.0,
  audioTimer: null,
  audioElapsedSec: 0,
  audioTotalSec: 150,
  activeUtterance: null,
  fallbackTriggered: false,
  nativeAudio: typeof Audio !== 'undefined' ? new Audio() : null
};

/**
 * Sétánként elkülönített localStorage kulcs a haladás mentéséhez.
 */
export function getProgressStorageKey() {
  if (state.tourData?.is_custom_test || state.currentTourId === 'test') {
    return 'kitero_progress_custom_test';
  }
  const id = state.tourData?.id || state.currentTourId || 'm1';
  return `kitero_progress_${id}`;
}

export function loadSavedProgress() {
  state.completedStopIds = new Set();
  state.activeStopIndex = 0;
  state.startTime = null;
  state.isFinished = false;

  try {
    const raw = localStorage.getItem(getProgressStorageKey());
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data.completedStopIds)) {
        state.completedStopIds = new Set(data.completedStopIds);
      }
      if (typeof data.activeStopIndex === 'number') {
        const maxIdx = Math.max(0, (state.tourData?.pois?.length || 9) - 1);
        state.activeStopIndex = Math.min(data.activeStopIndex, maxIdx);
      }
      if (data.startTime) {
        state.startTime = new Date(data.startTime);
      }
      if (data.isFinished) {
        state.isFinished = true;
      }
    }
  } catch (e) {
    console.warn('Nem sikerült a korábbi haladást visszaállítani', e);
  }

  if (!state.startTime) {
    state.startTime = new Date();
  }
}

export function saveProgress() {
  const payload = {
    completedStopIds: Array.from(state.completedStopIds),
    activeStopIndex: state.activeStopIndex,
    startTime: state.startTime ? state.startTime.toISOString() : null,
    isFinished: state.isFinished
  };
  localStorage.setItem(getProgressStorageKey(), JSON.stringify(payload));
}

export function resetAllProgress(onAfterReset) {
  localStorage.removeItem(getProgressStorageKey());
  state.completedStopIds.clear();
  state.geofenceTriggeredIds.clear();
  state.activeStopIndex = 0;
  state.isFinished = false;
  state.startTime = new Date();

  if (typeof onAfterReset === 'function') {
    onAfterReset();
  }
}
