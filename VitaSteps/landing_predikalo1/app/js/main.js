/**
 * VitaSteps Kitérő — PWA Alkalmazás Belépési Pont (ES Module)
 */

import { state, loadSavedProgress } from './state.js';
import { setupAudioDeck, unlockMobileAudio, playAudio } from './audio.js';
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
import { selectStop } from './map.js';
import { loadTourCatalog, loadTourById, loadFieldTestTour, renderTourSelector, updateTourSelectorUI } from './tour-catalog.js';
import { trackKiteroEvent } from './tracking.js';
import { setupPaywall, checkPaymentReturn, isTourUnlocked } from './paywall.js';
import { setupAuth, syncAccountSession, isLoggedIn } from './auth.js';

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
  setupWakeLock();
  setupAudioDeck();
  setupDiplomaActions();
  setupPaywall();
  setupAuth();

  try {
    const urlParams = new URLSearchParams(window.location.search);
    const isFieldTest = urlParams.get('tour') === 'fieldtest';

    await loadTourCatalog();
    renderTourSelector();

    if (isFieldTest) {
      // Rejtett terepteszt túra (?tour=fieldtest) betöltése közvetlenül a tours/test.json-ból
      await loadFieldTestTour();
    } else {
      // Alapértelmezett éles túra (m1) betöltése
      await loadTourById('m1');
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

    // iOS A2HS banner inicializálása
    setupIosInstallPrompt();

    if (isFieldTest) {
      // Terepteszt módban: nincs vendég üdvözlő modal, nincs paywall, közvetlen térkép nézet
      showScreen('screen-map');
      showToast('Terepteszt mód aktív — mind a 9 megálló nyitva a GPS-teszthez.', 'success');
    } else {
      // Vendég üdvözlő modal inicializálása
      setupGuestWelcomeModal();
    }
  } catch (err) {
    console.error('Hiba a túraadatok betöltésekor:', err);
    showToast('Hiba a túraadatok betöltésekor', 'error');
  }
}

/**
 * iOS Add to Homescreen (A2HS) útmutató banner
 * Észleli, ha iOS Safariban fut és még nincs hozzáadva a főképernyőhöz (nem standalone)
 */
function setupIosInstallPrompt() {
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
  const isSafari = isIos && /Safari/i.test(ua) && !/CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua);
  const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const dismissed = localStorage.getItem('kitero_ios_a2hs_dismissed');

  const banner = document.getElementById('ios-a2hs-banner');
  const closeBtn = document.getElementById('btn-close-ios-a2hs');

  if (isIos && isSafari && !isStandalone && !dismissed && banner) {
    // 2.5 másodperc késleltetéssel finoman jelenítjük meg, hogy ne zavarja az indító élményt
    setTimeout(() => {
      banner.style.display = 'block';
    }, 2500);
  }

  if (closeBtn && banner) {
    closeBtn.addEventListener('click', () => {
      banner.style.display = 'none';
      localStorage.setItem('kitero_ios_a2hs_dismissed', 'true');
    });
  }
}

/**
 * Üdvözlő modal nem regisztrált látogatóknak (#guest-welcome-overlay)
 * Ha !isLoggedIn() ÉS !isTourUnlocked(), felugrik az üdvözlő modal
 */
function setupGuestWelcomeModal() {
  const overlay = document.getElementById('guest-welcome-overlay');
  const btnPreview = document.getElementById('btn-guest-preview-walk');
  const btnLogin = document.getElementById('btn-guest-login');

  if (!overlay || !btnPreview || !btnLogin) return;

  // Csak akkor jelenítjük meg, ha a felhasználó nincs belépve ÉS a túra nincs feloldva
  if (!isLoggedIn() && !isTourUnlocked()) {
    overlay.style.display = 'flex';
  }

  // Fő CTA: "1. Megálló Hanganyag Indítása (Ingyen)"
  btnPreview.addEventListener('click', () => {
    overlay.style.display = 'none';
    state.guestPreviewSeenStop1 = true;
    try {
      sessionStorage.setItem('kitero_guest_preview_seen_stop1', 'true');
    } catch (e) {}

    trackKiteroEvent('guest_preview_started', { stop_id: 1 });
    unlockMobileAudio();
    selectStop(0);
    showScreen('screen-story');
    playAudio('hook');
    showToast('Most szól az 1. megálló bevezetője! Hallgasd meg Imre történetét.');
  });

  // Másodlagos gomb: "Már van fiókom / Belépés"
  btnLogin.addEventListener('click', () => {
    overlay.style.display = 'none';
    showScreen('screen-profile');
  });
}

document.addEventListener('DOMContentLoaded', bootstrapApp);
