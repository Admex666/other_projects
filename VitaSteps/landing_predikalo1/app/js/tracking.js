/**
 * VitaSteps Kitérő — Analitika & Eseménykövetés (is_test szűréssel)
 */

import { state } from './state.js';

const SESSION_ID_KEY = 'kitero_session_id';

/**
 * Anonim munkamenet-azonosító lekérése vagy generálása.
 */
export function getSessionId() {
  try {
    let sid = localStorage.getItem(SESSION_ID_KEY);
    if (!sid) {
      sid =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `ks_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(SESSION_ID_KEY, sid);
    }
    return sid;
  } catch (e) {
    return `ks_mem_${Date.now()}`;
  }
}

/**
 * Automatikus teszt-munkamenet detektálás.
 * true, ha ?test_mode=1 van az URL-ben, vagy test/custom_test túra fut, vagy localhost/127.0.0.1.
 */
export function isTestSession() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('test_mode') === '1' || params.get('is_test') === '1') return true;
    if (params.get('tour') === 'fieldtest' || params.get('tour') === 'test') return true;
    if (state.isFieldTestMode) return true;
    if (state.currentTourId === 'test') return true;
    if (state.tourData?.is_custom_test) return true;

    // Ha az oldal útvonala tartalmazza a test szót (pl. /test-lab, /test)
    if (window.location.pathname.includes('/test')) return true;
  } catch (e) {
    // ignore
  }
  return false;
}

/**
 * Nem-blokkoló eseménykövetés a /api/kitero végpontra.
 * Hibánál csendben logol, sosem töri el az alkalmazást.
 */
export async function trackKiteroEvent(eventType, extra = {}) {
  try {
    const payload = {
      action: 'track_event',
      session_id: getSessionId(),
      tour_id: state.tourData?.id || state.currentTourId || 'm1',
      event_type: eventType,
      is_test: isTestSession(),
      ...extra
    };

    fetch('/api/kitero', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    }).catch((err) => {
      console.warn('[Kitérő Tracking] Küldési hiba (elnyelve):', err);
    });
  } catch (err) {
    console.warn('[Kitérő Tracking] Váratlan hiba (elnyelve):', err);
  }
}
