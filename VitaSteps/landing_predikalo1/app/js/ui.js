/**
 * VitaSteps Kitérő — UI Renderelés, Képernyőváltás, Téma, HUD, Oklevél & Profil (ES Module)
 */

import { state, THEME_KEY, GEOFENCE_RADIUS_METERS, saveProgress, resetAllProgress } from './state.js';
import { stopAudio, hideGlobalPlayer, resetAudioProgress } from './audio.js';
import { updateMapTileTheme, renderMapStopMarkers, centerMapOnActive, selectStop } from './map.js';
import { calculateDistance, formatDistance } from './gps.js';
import { isStopLocked, openPaywallModal, isTourUnlocked } from './paywall.js';
import { trackKiteroEvent } from './tracking.js';

let toastTimer = null;

export function showToast(message, type) {
  const toast = document.getElementById('toast-notice');
  const toastText = document.getElementById('toast-text');
  const toastIcon = document.getElementById('toast-icon');
  const toastCloseBtn = document.getElementById('toast-close-btn');

  if (!toast || !toastText) return;

  toastText.textContent = message;
  if (toastIcon) {
    toastIcon.textContent = type === 'error' ? 'error' : type === 'success' ? 'verified' : 'info';
  }

  if (toastCloseBtn && !toastCloseBtn.dataset.bound) {
    toastCloseBtn.dataset.bound = 'true';
    toastCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toast.classList.remove('show');
      clearTimeout(toastTimer);
    });
  }

  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 4000);
}

export function showPurchaseCelebrationModal() {
  const overlay = document.getElementById('purchase-success-overlay');
  const closeBtn = document.getElementById('btn-close-purchase-success');
  if (!overlay) return;

  overlay.classList.add('active');

  if (closeBtn && !closeBtn.dataset.bound) {
    closeBtn.dataset.bound = 'true';
    closeBtn.addEventListener('click', () => {
      overlay.classList.remove('active');
    });
  }

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      overlay.classList.remove('active');
    }
  });
}

export function initTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
  setTheme(savedTheme);

  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const currentTheme = document.body.classList.contains('theme-dark') ? 'dark' : 'light';
      const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
      setTheme(nextTheme);
    });
  }
}

export function setTheme(theme) {
  document.body.className = 'theme-' + theme;
  localStorage.setItem(THEME_KEY, theme);

  const icon = document.getElementById('theme-icon');
  if (icon) {
    icon.textContent = theme === 'light' ? 'dark_mode' : 'light_mode';
  }

  if (state.map && state.tileLayer) {
    updateMapTileTheme(theme);
  }
}

export function showScreen(screenId) {
  // A vendég szabadon böngészheti a képernyőket (Térkép, Séták listája, Profil, Történet).
  // A Paywallt kizárólag kontextusban dobjuk fel: zárolt állomás kiválasztásakor (térképen vagy listában),
  // vagy az 1. megálló befejezésekor a lejátszóban.
  document.querySelectorAll('.screen-pane').forEach((p) => p.classList.remove('active'));
  const target = document.getElementById(screenId);
  if (target) {
    target.classList.add('active');
  }

  const navButtons = document.querySelectorAll('.bottom-nav-bar .nav-tab-btn');
  navButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-screen') === screenId);
  });

  // Ha a Profil képernyőre lép a felhasználó, azonnal újrarajzoljuk a legfrissebb bejelentkezett állapotot!
  if (screenId === 'screen-profile') {
    updateProfileScreen();
  }

  if (screenId === 'screen-map' && state.map) {
    setTimeout(() => {
      state.map.invalidateSize();
      centerMapOnActive();
    }, 150);
  }
}

export function updateGestaltRing() {
  if (!state.tourData || !state.tourData.pois) return;
  const total = state.tourData.pois.length;
  const completed = state.completedStopIds.size;

  const ringCircle = document.getElementById('gestalt-circle');
  const ringText = document.getElementById('gestalt-text');

  if (ringCircle) {
    const circumference = 44; // 2 * PI * 7
    const offset = total > 0 ? circumference - (completed / total) * circumference : circumference;
    ringCircle.style.strokeDashoffset = offset;
  }

  if (ringText) {
    ringText.textContent = `${completed} / ${total} Megálló`;
  }

  const briefSummary = document.getElementById('brief-progress-summary');
  if (briefSummary) {
    briefSummary.textContent = `${completed} / ${total} kész`;
  }
}

export function renderBriefScreen() {
  if (!state.tourData) return;

  const titleEl = document.getElementById('brief-title');
  const subEl = document.getElementById('brief-subtitle');
  const headerTitle = document.getElementById('header-tour-title');
  const secretsCount = document.getElementById('brief-secrets-count');
  const distEl = document.getElementById('brief-distance-val');
  const durEl = document.getElementById('brief-duration-val');

  if (titleEl) titleEl.textContent = state.tourData.title;
  if (subEl) subEl.textContent = state.tourData.subtitle;
  if (headerTitle) {
    headerTitle.textContent = state.tourData.short_title || 'Kisföldalatti';
  }
  if (secretsCount) secretsCount.textContent = `${state.tourData.pois.length} Titok`;
  if (distEl && state.tourData.distance) distEl.textContent = state.tourData.distance;
  if (durEl && state.tourData.duration) durEl.textContent = state.tourData.duration;

  const container = document.getElementById('brief-stops-container');
  if (!container) return;

  container.innerHTML = '';
  state.tourData.pois.forEach((poi, index) => {
    const isCompleted = state.completedStopIds.has(poi.id);
    const isActive = index === state.activeStopIndex;
    const isLocked = isStopLocked(poi);

    const row = document.createElement('div');
    row.className = `route-stop-line${isLocked ? ' locked' : ''}`;
    row.innerHTML = `
      <span class="stop-num-pill ${isCompleted ? 'completed' : isLocked ? 'locked' : isActive ? 'active' : ''}">
        ${isCompleted ? '<span class="material-symbols-outlined" style="font-size:14px;">check</span>' : index + 1}
      </span>
      <span class="stop-name-text">${poi.name}</span>
      <span class="material-symbols-outlined stop-status-icon ${isCompleted ? 'done' : isLocked ? 'locked' : ''}">
        ${isCompleted ? 'check_circle' : isLocked ? 'lock' : isActive ? 'navigation' : 'lock_open'}
      </span>
    `;
    row.addEventListener('click', () => {
      if (isLocked) {
        openPaywallModal('brief_stop_click');
        return;
      }
      selectStop(index);
      showScreen('screen-map');
    });
    container.appendChild(row);
  });
}

export function updateHUD() {
  if (!state.tourData) return;
  const poi = state.tourData.pois[state.activeStopIndex];
  if (!poi) return;

  const badgeEl = document.getElementById('hud-stop-badge');
  const nameEl = document.getElementById('hud-stop-name');
  const distTag = document.getElementById('hud-distance-tag');
  const distVal = document.getElementById('hud-distance-val');

  if (badgeEl && poi.coords) {
    badgeEl.textContent = `${poi.id}. Megálló • ${poi.coords[0].toFixed(4)}° N`;
  } else if (badgeEl) {
    badgeEl.textContent = `${poi.id}. Megálló`;
  }
  if (nameEl) nameEl.textContent = poi.name;

  if (state.userCoords && poi.coords && distTag && distVal) {
    const distance = calculateDistance(
      state.userCoords[0],
      state.userCoords[1],
      poi.coords[0],
      poi.coords[1]
    );
    if (distance <= GEOFENCE_RADIUS_METERS) {
      distTag.classList.add('arrived');
      distVal.textContent = `Megérkeztél! (${Math.round(distance)}m)`;
    } else {
      distTag.classList.remove('arrived');
      distVal.textContent = formatDistance(distance);
    }
  } else if (distVal) {
    distVal.textContent = 'GPS keresés...';
  }

  const btnOpenStory = document.getElementById('hud-btn-open-story');
  if (btnOpenStory) {
    btnOpenStory.onclick = () => showScreen('screen-story');
  }

  const hudBtnManualUnlock = document.getElementById('hud-btn-manual-unlock');
  if (hudBtnManualUnlock) {
    hudBtnManualUnlock.onclick = () => unlockStopManually(state.activeStopIndex);
  }
}

export function updateStoryScreen() {
  if (!state.tourData) return;
  const poi = state.tourData.pois[state.activeStopIndex];
  if (!poi) return;

  const isCompleted = state.completedStopIds.has(poi.id);

  const photoEl = document.getElementById('story-photo');
  if (photoEl) {
    photoEl.src = poi.photo || 'assets/pois/hero_m1.jpg';
    photoEl.alt = poi.name;
  }

  const unlockText = document.getElementById('story-unlock-text');
  if (unlockText) {
    unlockText.textContent = `${poi.id}. Titok ${isCompleted ? 'feloldva' : 'helyszíni archívum'}`;
  }

  const titleEl = document.getElementById('story-stop-title');
  const addressEl = document.getElementById('story-stop-address');
  if (titleEl) titleEl.textContent = poi.name;
  if (addressEl) addressEl.textContent = poi.address || 'Budapest';

  const matrix = poi.matrix || {
    year: '1896',
    style: 'Historizmus',
    function_change: 'Közlekedés',
    historical_weight: 'Millenniumi emlék'
  };

  const yearEl = document.getElementById('matrix-year');
  const styleEl = document.getElementById('matrix-style');
  const funcEl = document.getElementById('matrix-function');
  const histEl = document.getElementById('matrix-historical');

  if (yearEl) yearEl.textContent = matrix.year;
  if (styleEl) styleEl.textContent = matrix.style;
  if (funcEl) funcEl.textContent = matrix.function_change;
  if (histEl) histEl.textContent = matrix.historical_weight;

  const obsBox = document.getElementById('story-observation-box');
  const obsText = document.getElementById('story-observation-text');
  if (obsBox && obsText) {
    if (poi.detail) {
      obsBox.style.display = 'flex';
      obsText.textContent = poi.detail;
    } else {
      obsBox.style.display = 'none';
    }
  }

  const fullTextEl = document.getElementById('story-full-text');
  if (fullTextEl) {
    if (poi.secrets && poi.secrets.length > 0) {
      fullTextEl.innerHTML = `
        <div class="secrets-container">
          ${poi.secrets
            .map(
              (sec, i) => `
            <div class="secret-card ${i === 0 ? 'open' : ''}">
              <div class="secret-header">
                <div class="secret-title-wrap">
                  <div class="secret-icon-box">
                    <span class="material-symbols-outlined secret-icon">${sec.icon || 'lock_open'}</span>
                  </div>
                  <div class="secret-text-col">
                    <div class="secret-title">${sec.title}</div>
                    <div class="secret-cta-hint">
                      <span class="material-symbols-outlined" style="font-size:13px;">touch_app</span>
                      <span>Koppints a titok felfedéséhez</span>
                    </div>
                  </div>
                </div>
                <div class="secret-right-wrap">
                  <span class="secret-badge">${sec.badge || `${i + 1}. Titok`}</span>
                  <div class="secret-chevron-circle">
                    <span class="material-symbols-outlined" style="font-size:18px;">expand_more</span>
                  </div>
                </div>
              </div>
              <div class="secret-content">
                ${sec.content}
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `;

      const cards = fullTextEl.querySelectorAll('.secret-card');
      cards.forEach((card) => {
        const header = card.querySelector('.secret-header');
        if (header) {
          header.addEventListener('click', () => {
            const isAlreadyOpen = card.classList.contains('open');
            cards.forEach((c) => c.classList.remove('open'));
            if (!isAlreadyOpen) {
              card.classList.add('open');
            }
          });
        }
      });
    } else {
      fullTextEl.textContent = poi.audio_story || poi.desc || '';
    }
  }

  const btnComplete = document.getElementById('btn-complete-stop');
  const completeText = document.getElementById('btn-complete-text');
  const completeIcon = document.getElementById('btn-complete-icon');
  if (btnComplete && completeText) {
    const nextIndex = state.activeStopIndex + 1;
    const nextNum = nextIndex + 1;
    const nextPoi = state.tourData.pois[nextIndex];
    const isNextLocked = nextPoi ? isStopLocked(nextPoi) : false;

    if (state.activeStopIndex === state.tourData.pois.length - 1) {
      completeText.textContent = 'Séta Befejezése & Oklevél átvétele!';
      if (completeIcon) completeIcon.textContent = 'military_tech';
    } else if (isNextLocked) {
      completeText.textContent = `Következő megálló feloldása (${nextNum}/${state.tourData.pois.length})`;
      if (completeIcon) completeIcon.textContent = 'lock_open';
    } else {
      completeText.textContent = `Tovább a következő megállóhoz (${nextNum}/${state.tourData.pois.length})`;
      if (completeIcon) completeIcon.textContent = 'arrow_forward';
    }
    btnComplete.onclick = () => completeCurrentStop();
  }

  const storyBtnManualUnlock = document.getElementById('story-btn-manual-unlock');
  if (storyBtnManualUnlock) {
    storyBtnManualUnlock.onclick = () => unlockStopManually(state.activeStopIndex);
  }

  resetAudioProgress();
}

export function unlockStopManually(index) {
  if (!state.tourData || !state.tourData.pois) return;
  const poi = state.tourData.pois[index];
  if (!poi) return;

  if (isStopLocked(poi)) {
    openPaywallModal('manual_unlock_locked');
    return;
  }

  // Megjelöljük, hogy a helyszínen feloldásra került
  state.completedStopIds.add(poi.id);
  saveProgress();
  updateGestaltRing();
  renderBriefScreen();
  renderMapStopMarkers();
  updateHUD();
  updateStoryScreen();

  trackKiteroEvent('stop_manually_unlocked', {
    stop_id: poi.id,
    stop_name: poi.name
  });

  showToast(`📍 ${poi.name} manuálisan feloldva!`, 'success');
  showScreen('screen-story');
}

export function completeCurrentStop() {
  if (!state.tourData) return;
  const poi = state.tourData.pois[state.activeStopIndex];
  if (poi) {
    state.completedStopIds.add(poi.id);
    if (poi.id === 1) {
      trackKiteroEvent('stop_1_completed');
    }
  }

  stopAudio();

  if (state.completedStopIds.size >= state.tourData.pois.length) {
    state.isFinished = true;
    saveProgress();
    updateGestaltRing();
    renderVaultList();
    renderBriefScreen();
    renderMapStopMarkers();
    updateProfileScreen();
    showScreen('screen-finish');
    showToast(`Gratulálunk! Mind a(z) ${state.tourData.pois.length} megállót sikeresen bejártad!`, 'success');
    return;
  }

  const nextIndex = state.activeStopIndex < state.tourData.pois.length - 1 ? state.activeStopIndex + 1 : state.activeStopIndex;
  const nextPoi = state.tourData.pois[nextIndex];

  if (nextPoi && isStopLocked(nextPoi)) {
    saveProgress();
    updateGestaltRing();
    renderBriefScreen();
    renderMapStopMarkers();
    updateHUD();
    updateStoryScreen();
    openPaywallModal('after_stop_1');
    return;
  }

  state.activeStopIndex = nextIndex;
  saveProgress();
  updateGestaltRing();
  renderBriefScreen();
  renderMapStopMarkers();
  updateHUD();
  updateStoryScreen();
  showScreen('screen-map');
  showToast(`${poi.name} teljesítve! Haladj a következő megállóhoz.`);
}

export function renderVaultList() {
  if (!state.tourData) return;
  const container = document.getElementById('vault-items-list');
  if (!container) return;

  container.innerHTML = '';
  state.tourData.pois.forEach((poi) => {
    const isUnlocked = state.completedStopIds.has(poi.id);
    const row = document.createElement('div');
    row.className = 'vault-row';
    row.innerHTML = `
      <div class="vault-left">
        <span class="material-symbols-outlined" style="font-size:16px; color:${isUnlocked ? 'var(--accent)' : 'var(--text-dim)'};">
          ${isUnlocked ? 'check_circle' : 'lock'}
        </span>
        <span>${poi.id}. ${poi.name}</span>
      </div>
      <span style="font-size:11px; color:${isUnlocked ? 'var(--accent)' : 'var(--text-dim)'}; font-weight:700;">
        ${isUnlocked ? 'Feloldva' : 'Zárolt'}
      </span>
    `;
    container.appendChild(row);
  });

  const diplomaSub = document.getElementById('diploma-subtitle');
  if (diplomaSub) {
    diplomaSub.textContent = `${state.tourData.title} • ${state.completedStopIds.size} / ${state.tourData.pois.length} Megálló Bejárva`;
  }
  const diplomaSecrets = document.getElementById('diploma-secrets-count');
  if (diplomaSecrets) {
    diplomaSecrets.textContent = `${state.completedStopIds.size} / ${state.tourData.pois.length}`;
  }
  const diplomaDist = document.getElementById('diploma-distance');
  if (diplomaDist && state.tourData.distance) {
    diplomaDist.textContent = state.tourData.distance;
  }

  const elapsedEl = document.getElementById('diploma-elapsed-time');
  if (elapsedEl && state.startTime) {
    const now = new Date();
    const diffMinutes = Math.max(1, Math.round((now - state.startTime) / (1000 * 60)));
    const h = Math.floor(diffMinutes / 60);
    const m = diffMinutes % 60;
    elapsedEl.textContent = h > 0 ? `${h}ó ${m}p` : `${m} perc`;
  }
}

export function handleProgressReset() {
  resetAllProgress(() => {
    stopAudio();
    hideGlobalPlayer();
    refreshAllTourUI();
    showScreen('screen-brief');
    showToast('Haladás törölve. Kellemes újrafelfedezést!');
  });
}

export function setupDiplomaActions() {
  const btnShare = document.getElementById('btn-share-walk');
  if (btnShare) {
    btnShare.addEventListener('click', () => {
      const totalStops = state.tourData?.pois?.length || 9;
      const tourTitle = state.tourData?.title || 'A Kisföldalatti Nyomában';
      const dist = state.tourData?.distance || '4.9 km';
      const shareData = {
        title: 'VitaSteps Kitérő — Városi Felfedező Oklevél',
        text: `Sikeresen teljesítettem a(z) ${tourTitle} élménysétát (${dist}, ${state.completedStopIds.size}/${totalStops} feltárt titok)!`,
        url: window.location.href
      };

      if (navigator.share) {
        navigator.share(shareData).catch(() => {});
      } else {
        navigator.clipboard
          .writeText(`${shareData.title}\n${shareData.text}\n${shareData.url}`)
          .then(() => showToast('Oklevél szövege a vágólapra másolva!', 'success'))
          .catch(() => showToast('Oklevél megosztás kész!'));
      }
    });
  }

  const btnReplay = document.getElementById('btn-replay-walk');
  if (btnReplay) {
    btnReplay.addEventListener('click', () => {
      if (confirm('Biztosan újra szeretnéd játszani a sétát az elejétől?')) {
        handleProgressReset();
      }
    });
  }
}

export function updateProfileScreen() {
  // Profil képernyő megnyitásakor vagy frissítésekor szinkronizáljuk az auth fiók UI-t is
  try {
    if (window.renderAuthProfileUI) {
      window.renderAuthProfileUI();
    }
  } catch (e) {}

  if (!state.tourData) return;
  const completedCount = state.completedStopIds.size;
  const total = state.tourData.pois.length;

  const rankEl = document.getElementById('profile-rank');
  const statsEl = document.getElementById('profile-stats-summary');
  const guideStatus = document.getElementById('profile-guide-status');

  if (rankEl && !localStorage.getItem('kitero_auth_token')) {
    rankEl.textContent = completedCount >= total ? 'Fővárosi Városkutató' : 'Kezdő Városfelfedező';
  }
  if (statsEl) {
    statsEl.textContent = `${completedCount >= total ? '1' : '0'} teljesített séta • ${completedCount} titok a zsebben`;
  }
  if (guideStatus) {
    guideStatus.textContent = `${completedCount} / ${total} Kész`;
  }

  const btnReset = document.getElementById('btn-profile-reset');
  if (btnReset) {
    btnReset.onclick = () => {
      if (confirm('Törlöd a helyi haladást és elölről kezded a sétát?')) {
        handleProgressReset();
      }
    };
  }
}

export function refreshAllTourUI() {
  updateGestaltRing();
  renderBriefScreen();
  renderMapStopMarkers();
  updateHUD();
  updateStoryScreen();
  renderVaultList();
  updateProfileScreen();
}
