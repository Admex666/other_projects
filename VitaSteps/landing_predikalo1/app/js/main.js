/**
 * VitaSteps Kitérő — PWA Alkalmazás Belépési Pont (ES Module)
 */

import { state, CUSTOM_TEST_ROUTE_KEY, loadSavedProgress } from './state.js';
import { setupAudioDeck, unlockMobileAudio } from './audio.js';
import { initMap } from './map.js';
import { startGeolocationTracking, setupWakeLock, requestWakeLock } from './gps.js';
import {
  initTheme,
  showScreen,
  showToast,
  updateGestaltRing,
  renderBriefScreen,
  updateHUD,
  updateStoryScreen,
  renderVaultList,
  updateProfileScreen,
  setupDiplomaActions
} from './ui.js';
import {
  setupTestMode,
  updateTestButtonsVisibility,
  ensureTestTemplateLoaded,
  applySavedCustomTestRoute,
  openTestPanel
} from './test-lab.js';
import { loadTourCatalog, loadTourById, renderTourSelector, updateTourSelectorUI } from './tour-catalog.js';
import { trackKiteroEvent } from './tracking.js';
import { setupPaywall, checkPaymentReturn } from './paywall.js';
import { setupAuth, syncAccountSession } from './auth.js';

function setupNavigation() {
  // Alsó fülek
  const navButtons = document.querySelectorAll('.bottom-nav-bar .nav-tab-btn');
  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetScreen = btn.getAttribute('data-screen');
      if (targetScreen) showScreen(targetScreen);
    });
  });

  // Indítás CTA
  const btnStartWalk = document.getElementById('btn-start-walk');
  if (btnStartWalk) {
    btnStartWalk.addEventListener('click', () => {
      unlockMobileAudio();
      if (state.activeStopIndex === 0) {
        trackKiteroEvent('stop_1_started', { source: 'start_walk_cta' });
      }
      showScreen('screen-map');
      requestWakeLock();
      showToast('Séta elindítva! Keresd a következő állomást a térképen.');
    });
  }

  // Gestalt widget kattintás
  const gestaltWidget = document.getElementById('gestalt-progress-widget');
  if (gestaltWidget) {
    gestaltWidget.addEventListener('click', () => {
      if (state.isFinished || state.completedStopIds.size === state.tourData?.pois?.length) {
        showScreen('screen-finish');
      } else {
        showScreen('screen-brief');
      }
    });
  }

  // Vissza a térképhez a történetből
  const btnBackToMap = document.getElementById('btn-back-to-map');
  if (btnBackToMap) {
    btnBackToMap.addEventListener('click', () => showScreen('screen-map'));
  }

  // Profil megnyitása oklevélből
  const btnProfileFromFinish = document.getElementById('btn-view-profile-from-finish');
  if (btnProfileFromFinish) {
    btnProfileFromFinish.addEventListener('click', () => showScreen('screen-profile'));
  }

  // Sétaválasztó (Tour Selector) megnyitása
  const btnOpenToursHeader = document.getElementById('btn-open-tours-header');
  if (btnOpenToursHeader) {
    btnOpenToursHeader.addEventListener('click', () => showScreen('screen-tours'));
  }

  const btnSwitchTourBrief = document.getElementById('btn-switch-tour-brief');
  if (btnSwitchTourBrief) {
    btnSwitchTourBrief.addEventListener('click', () => showScreen('screen-tours'));
  }
}

async function bootstrapApp() {
  initTheme();
  setupNavigation();
  setupTestMode();
  setupWakeLock();
  setupAudioDeck();
  setupDiplomaActions();
  setupPaywall();
  setupAuth();

  try {
    await loadTourCatalog();
    renderTourSelector();

    // Alapértelmezett éles túra (m1) betöltése
    await loadTourById('m1');

    // Ha van mentett helyi terepteszt útvonal, töltsük be a test.json sablont és alkalmazzuk
    const hasCustomRoute = Boolean(localStorage.getItem(CUSTOM_TEST_ROUTE_KEY));
    if (hasCustomRoute) {
      await ensureTestTemplateLoaded();
      applySavedCustomTestRoute();
    }

    loadSavedProgress();
    renderBriefScreen();
    initMap();
    updateGestaltRing();
    updateHUD();
    updateStoryScreen();
    renderVaultList();
    updateProfileScreen();
    updateTourSelectorUI();

    // App megnyitás követése, Fiók session szinkron & Post-Payment / Magic Link ellenőrzés
    trackKiteroEvent('app_opened');
    await syncAccountSession();
    await checkPaymentReturn();

    startGeolocationTracking();

    const params = new URLSearchParams(window.location.search);
    const isTestUrl = params.get('test_mode') === '1';
    updateTestButtonsVisibility(isTestUrl || hasCustomRoute);

    if (isTestUrl) {
      openTestPanel();
    }
  } catch (err) {
    console.error('Hiba a túraadatok betöltésekor:', err);
    showToast('Hiba a túraadatok betöltésekor', 'error');
  }
}

document.addEventListener('DOMContentLoaded', bootstrapApp);
