/**
 * VitaSteps Kitérő — Fiókkezelés (Regisztráció, Bejelentkezés, Kijelentkezés & Session Sync)
 */

import { state } from './state.js';
import { isTestSession, trackKiteroEvent } from './tracking.js';
import { unlockTourLocally, isTourUnlocked } from './paywall.js';
import { stopAudio, hideGlobalPlayer } from './audio.js';
import { showToast, refreshAllTourUI } from './ui.js';

const AUTH_USER_KEY = 'kitero_auth_user';
const AUTH_TOKEN_KEY = 'kitero_auth_token';

let activeAuthTab = 'login';

export function getCurrentUser() {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function getAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || null;
  } catch (e) {
    return null;
  }
}

export function isLoggedIn() {
  const token = getAuthToken();
  const user = getCurrentUser();
  return Boolean(token && user && user.email);
}

/**
 * Biztosítja, hogy az eszköznek mindig legyen aktív felfedezői profilja.
 * Ha valaki fizetett, vagy megadta az e-mailjét/nevét, de valamiért kiesett a session,
 * az entitlement rekordból automatikusan helyreállítja a bejelentkezett felhasználói állapotot!
 */
export function ensureDeviceSession() {
  const existingUser = getCurrentUser();
  const existingToken = getAuthToken();

  if (existingUser && existingToken) {
    return existingUser;
  }

  // Megvizsgáljuk, hogy van-e helyi vásárlási entitlement (pl. kitero_entitlement_m1)
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('kitero_entitlement_')) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.email || parsed.token || parsed.access_token)) {
            const recoveredEmail = (parsed.email || 'felfedezo@kitero.hu').trim().toLowerCase();
            const recoveredName = parsed.name || (recoveredEmail.includes('@') ? recoveredEmail.split('@')[0] : 'Kitérő Felfedező');
            const recoveredToken = parsed.token || parsed.access_token || `dev_session_${Date.now()}`;
            const recoveredUser = { email: recoveredEmail, name: recoveredName };
            saveAuthSession(recoveredUser, recoveredToken);
            return recoveredUser;
          }
        }
      }
    }
  } catch (e) {
    console.warn('[Kitérő Auth] Entitlement session visszaállítási hiba:', e);
  }

  return null;
}

export function saveAuthSession(user, token) {
  try {
    if (user) {
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    }
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
    }
  } catch (e) {
    console.warn('[Kitérő Auth] Session mentési hiba:', e);
  }
}

function clearAuthStorageOnly() {
  try {
    localStorage.removeItem(AUTH_USER_KEY);
    localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch (e) {
    console.warn('[Kitérő Auth] Session törlési hiba:', e);
  }
}

function getUserMonogram(user) {
  if (!user) return 'KF';
  const source = (user.name || user.email || 'KF').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getUnlockedTourIdsFromStorage() {
  const ids = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('kitero_entitlement_')) {
        const tourId = key.replace('kitero_entitlement_', '');
        if (tourId) ids.push(tourId);
      }
    }
  } catch (e) {
    // ignore storage errors
  }
  return ids;
}

function getTourDisplayName(tourId) {
  if (Array.isArray(state.tourCatalog)) {
    const match = state.tourCatalog.find((t) => t.id === tourId);
    if (match?.title) return match.title;
  }
  if (tourId === 'm1') return 'A Kisföldalatti Nyomában';
  if (state.tourData?.id === tourId && state.tourData?.title) {
    return state.tourData.title;
  }
  return tourId.toUpperCase();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Szinkronizálja a mentett fiók munkamenetet a backenddel (`auth_me`),
 * frissíti a felhasználói adatokat és feloldja a fiókhoz tartozó túrákat.
 */
export async function syncAccountSession() {
  const token = getAuthToken();
  if (!token) {
    renderAuthProfileUI();
    return null;
  }

  try {
    const res = await fetch('/api/kitero', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        action: 'auth_me',
        auth_token: token
      })
    });

    if (res.status === 401) {
      clearAuthStorageOnly();
      renderAuthProfileUI();
      return null;
    }

    const data = await res.json();
    if (res.ok && data && data.user) {
      saveAuthSession(data.user, data.auth_token || data.token || token);
      if (Array.isArray(data.unlocked_tours)) {
        data.unlocked_tours.forEach((tourId) => {
          unlockTourLocally(tourId, { source: 'account_sync', email: data.user.email });
        });
      }
      renderAuthProfileUI();
      refreshAllTourUI();
      return data.user;
    }
  } catch (err) {
    console.warn('[Kitérő Auth] Session szinkronizálási hiba:', err);
  }

  renderAuthProfileUI();
  return getCurrentUser();
}

/**
 * Bejelentkezés e-mail + jelszó párossal (`auth_login`).
 */
export async function loginAccount(email, password) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const res = await fetch('/api/kitero', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'auth_login',
      email: cleanEmail,
      password
    })
  });

  const data = await res.json();
  const token = data.auth_token || data.token;
  if (!res.ok || !token || !data.user) {
    return {
      ok: false,
      error: data.error || 'Hibás e-mail cím vagy jelszó.'
    };
  }

  saveAuthSession(data.user, token);
  if (Array.isArray(data.unlocked_tours)) {
    data.unlocked_tours.forEach((tourId) => {
      unlockTourLocally(tourId, { source: 'account_login', email: data.user.email });
    });
  }

  trackKiteroEvent('auth_login_success', { email: data.user.email });
  renderAuthProfileUI();
  refreshAllTourUI();
  return { ok: true, user: data.user, unlocked_tours: data.unlocked_tours || [] };
}

/**
 * Regisztráció (`auth_register`).
 */
export async function registerAccount(email, password, name, tosAccepted) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanName = (name || '').trim();

  const res = await fetch('/api/kitero', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'auth_register',
      email: cleanEmail,
      password,
      name: cleanName,
      tos_accepted: Boolean(tosAccepted),
      is_test: isTestSession()
    })
  });

  const data = await res.json();
  const token = data.auth_token || data.token;
  if (!res.ok || !token || !data.user) {
    return {
      ok: false,
      error: data.error || 'Nem sikerült a regisztráció. Próbáld újra!'
    };
  }

  saveAuthSession(data.user, token);
  if (Array.isArray(data.unlocked_tours)) {
    data.unlocked_tours.forEach((tourId) => {
      unlockTourLocally(tourId, { source: 'account_register', email: data.user.email });
    });
  }

  trackKiteroEvent('auth_register_success', { email: data.user.email });
  renderAuthProfileUI();
  refreshAllTourUI();
  return { ok: true, user: data.user, unlocked_tours: data.unlocked_tours || [] };
}

/**
 * Kijelentkezés: törli a sessiont ÉS az összes lokális jogosultságot,
 * leállítja a hangot, visszazárja a fizetős megállókat és frissíti az összes képernyőt.
 */
export function logoutAccount() {
  try {
    localStorage.removeItem(AUTH_USER_KEY);
    localStorage.removeItem(AUTH_TOKEN_KEY);

    const entitlementKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('kitero_entitlement_')) {
        entitlementKeys.push(key);
      }
    }
    entitlementKeys.forEach((key) => localStorage.removeItem(key));
  } catch (e) {
    console.warn('[Kitérő Auth] Kijelentkezési törlési hiba:', e);
  }

  // Hang leállítása és globális lejátszó elrejtése
  stopAudio();
  hideGlobalPlayer();

  // Ha fizetős megállón állt (2–9.), visszaugrunk az 1. (ingyenes) megállóra
  if (state.activeStopIndex > 0) {
    state.activeStopIndex = 0;
  }

  renderAuthProfileUI();
  refreshAllTourUI();
  showToast('Sikeresen kijelentkeztél. A fizetős megállók zárolva lettek.');
}

/**
 * Profil képernyő (#screen-profile) fiók UI renderelése.
 */
export function renderAuthProfileUI() {
  // Mindig biztosítjuk az eszközhöz kötött aktív sessiont, ha van feloldott tartalom
  ensureDeviceSession();

  const user = getCurrentUser();
  const loggedIn = isLoggedIn();

  const avatarEl = document.getElementById('profile-avatar');
  const nameEl = document.getElementById('profile-name');
  const rankEl = document.getElementById('profile-rank');
  const authContainer = document.getElementById('profile-auth-container');

  if (loggedIn && user) {
    if (avatarEl) avatarEl.textContent = getUserMonogram(user);
    if (nameEl) nameEl.textContent = user.name || user.email || 'Kitérő Felfedező';
    if (rankEl) rankEl.textContent = user.email || 'Bejelentkezett Felfedező';
  } else {
    if (avatarEl) avatarEl.textContent = 'KF';
    if (nameEl) nameEl.textContent = 'Kitérő Felfedező (Vendég)';
    if (rankEl) rankEl.textContent = 'Kezdő Városfelfedező';
  }

  if (!authContainer) return;

  if (loggedIn && user) {
    const unlockedIds = getUnlockedTourIdsFromStorage();
    if (unlockedIds.length === 0 && isTourUnlocked('m1')) {
      unlockedIds.push('m1');
    }

    const toursHtml =
      unlockedIds.length > 0
        ? unlockedIds
            .map(
              (id) => `
            <div class="auth-unlocked-row">
              <span class="auth-unlocked-title">${escapeHtml(getTourDisplayName(id))}</span>
              <span class="auth-unlocked-badge">✅ Feloldva</span>
            </div>
          `
            )
            .join('')
        : `<div class="auth-unlocked-empty">Még nincs feloldott fizetős sétád ebben a fiókban.</div>`;

    authContainer.innerHTML = `
      <div class="auth-card auth-card-signed-in">
        <div class="auth-card-header">
          <div>
            <div class="auth-card-eyebrow">Aktív Kitérő Fiók</div>
            <div class="auth-account-email">${escapeHtml(user.email || '')}</div>
          </div>
          <span class="auth-status-pill">Bejelentkezve</span>
        </div>

        <div class="auth-unlocked-section">
          <div class="auth-section-label">Feloldott sétáid</div>
          <div class="auth-unlocked-list">${toursHtml}</div>
        </div>

        <button type="button" class="btn-inspect auth-logout-btn" id="btn-auth-logout">
          <span>🚪 Kijelentkezés</span>
        </button>
      </div>
    `;

    const btnLogout = document.getElementById('btn-auth-logout');
    if (btnLogout) {
      btnLogout.addEventListener('click', logoutAccount);
    }
    return;
  }

  // Kijelentkezett állapot: Belépés / Regisztráció kártya tab váltóval
  const isRegister = activeAuthTab === 'register';
  authContainer.innerHTML = `
    <div class="auth-card">
      <div class="auth-tabs" role="tablist">
        <button type="button" class="auth-tab-btn ${!isRegister ? 'active' : ''}" id="auth-tab-login">
          Belépés
        </button>
        <button type="button" class="auth-tab-btn ${isRegister ? 'active' : ''}" id="auth-tab-register">
          Regisztráció
        </button>
      </div>

      <form class="auth-form" id="auth-profile-form" novalidate>
        ${
          isRegister
            ? `
          <div class="auth-field">
            <label class="paywall-label" for="auth-name-input">Neved</label>
            <input type="text" id="auth-name-input" class="paywall-input" placeholder="Pl. Kovács Anna" autocomplete="name" required>
          </div>
        `
            : ''
        }

        <div class="auth-field">
          <label class="paywall-label" for="auth-email-input">E-mail cím</label>
          <input type="email" id="auth-email-input" class="paywall-input" placeholder="pelda@email.hu" autocomplete="email" required>
        </div>

        <div class="auth-field">
          <label class="paywall-label" for="auth-password-input">Jelszó</label>
          <input type="password" id="auth-password-input" class="paywall-input" placeholder="${isRegister ? 'Legalább 6 karakter' : 'Jelszavad'}" autocomplete="${isRegister ? 'new-password' : 'current-password'}" required>
        </div>

        ${
          isRegister
            ? `
          <label class="paywall-tos-row">
            <input type="checkbox" id="auth-tos-checkbox">
            <span>
              Elfogadom az <a href="/aszf.html" target="_blank" rel="noopener">ÁSZF</a>-et és az
              <a href="/adatvedelem.html" target="_blank" rel="noopener">Adatkezelési Tájékoztatót</a>.
            </span>
          </label>
        `
            : ''
        }

        <div class="paywall-error-msg" id="auth-error-msg" style="display:none;"></div>

        <button type="submit" class="btn-inspect primary auth-submit-btn" id="auth-submit-btn">
          <span>${isRegister ? 'Fiók létrehozása' : 'Bejelentkezés'}</span>
        </button>
      </form>
    </div>
  `;

  const tabLogin = document.getElementById('auth-tab-login');
  const tabRegister = document.getElementById('auth-tab-register');
  const form = document.getElementById('auth-profile-form');

  if (tabLogin) {
    tabLogin.addEventListener('click', () => {
      activeAuthTab = 'login';
      renderAuthProfileUI();
    });
  }

  if (tabRegister) {
    tabRegister.addEventListener('click', () => {
      activeAuthTab = 'register';
      renderAuthProfileUI();
    });
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('auth-error-msg');
      const submitBtn = document.getElementById('auth-submit-btn');
      const showErr = (msg) => {
        if (!errEl) return;
        errEl.textContent = msg;
        errEl.style.display = msg ? 'block' : 'none';
      };

      showErr('');
      const email = (document.getElementById('auth-email-input')?.value || '').trim();
      const password = document.getElementById('auth-password-input')?.value || '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showErr('Kérjük, adj meg egy érvényes e-mail címet!');
        return;
      }
      if (!password || password.length < 6) {
        showErr('A jelszónak legalább 6 karakter hosszúnak kell lennie.');
        return;
      }

      const origHtml = submitBtn ? submitBtn.innerHTML : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>Folyamatban...</span>';
      }

      try {
        if (activeAuthTab === 'register') {
          const name = (document.getElementById('auth-name-input')?.value || '').trim();
          const tosAccepted = Boolean(document.getElementById('auth-tos-checkbox')?.checked);
          if (!name) {
            showErr('Kérjük, add meg a nevedet!');
            return;
          }
          if (!tosAccepted) {
            showErr('A regisztrációhoz el kell fogadnod az ÁSZF-et és az Adatkezelési Tájékoztatót.');
            return;
          }

          const result = await registerAccount(email, password, name, tosAccepted);
          if (result.ok) {
            showToast('Sikeres regisztráció! Üdv a Kitérőben!', 'success');
          } else {
            showErr(result.error);
          }
        } else {
          const result = await loginAccount(email, password);
          if (result.ok) {
            const count = result.unlocked_tours?.length || 0;
            showToast(
              count > 0
                ? `Sikeres bejelentkezés! ${count} feloldott séta szinkronizálva.`
                : 'Sikeres bejelentkezés!',
              'success'
            );
          } else {
            showErr(result.error);
          }
        }
      } catch (err) {
        console.error('[Kitérő Auth] Űrlap hiba:', err);
        showErr('Hálózati hiba történt. Ellenőrizd az internetkapcsolatot!');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = origHtml;
        }
      }
    });
  }
}

/**
 * Auth modul inicializálása induláskor.
 */
export function setupAuth() {
  window.renderAuthProfileUI = renderAuthProfileUI;
  ensureDeviceSession();
  renderAuthProfileUI();
}
