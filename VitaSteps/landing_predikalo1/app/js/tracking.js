/**
 * VitaSteps Kitérő — Analitika & Eseménykövetés (is_test szűréssel)
 */

import { state } from './state.js';

const SESSION_ID_KEY = 'kitero_session_id';
const UTM_STORAGE_KEY = 'kitero_utm_attribution';

/**
 * Kiolvassa és elmenti az URL-ből az UTM / Meta hirdetési paramétereket (fbclid, utm_*),
 * hogy a későbbi eseményeknél és vásárlásnál is megmaradjon a kreatív-szintű attribúció.
 */
export function getUtmAttribution() {
  try {
    const params = new URLSearchParams(window.location.search);
    const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid'];
    const found = {};
    let hasNew = false;

    for (const k of keys) {
      const val = params.get(k);
      if (val) {
        found[k] = val;
        hasNew = true;
      }
    }

    if (hasNew) {
      const existing = JSON.parse(localStorage.getItem(UTM_STORAGE_KEY) || '{}');
      const merged = { ...existing, ...found, landed_at: existing.landed_at || new Date().toISOString() };
      localStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(merged));
      return merged;
    }

    return JSON.parse(localStorage.getItem(UTM_STORAGE_KEY) || '{}');
  } catch (e) {
    return {};
  }
}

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
 * Meta Pixel (fbq) konverziós esemény továbbítása éles forgalomnál.
 */
function fireMetaPixelEvent(eventType, tourId, extra = {}) {
  if (typeof window.fbq !== 'function') return;
  try {
    switch (eventType) {
      case 'app_opened':
        window.fbq('track', 'ViewContent', {
          content_name: 'VitaSteps Kitérő App',
          content_ids: [tourId],
          content_type: 'product'
        });
        break;
      case 'stop_1_started':
      case 'guest_preview_started':
        window.fbq('track', 'StartTrial', {
          content_name: '1. Megálló Ingyenes Kóstoló',
          content_ids: [tourId]
        });
        break;
      case 'paywall_viewed':
        window.fbq('trackCustom', 'PaywallViewed', {
          content_ids: [tourId],
          reason: extra.reason || 'stop_locked'
        });
        break;
      case 'checkout_started':
        window.fbq('track', 'InitiateCheckout', {
          value: 3990,
          currency: 'HUF',
          content_ids: [tourId],
          content_type: 'product'
        });
        break;
      case 'purchase_completed':
        window.fbq('track', 'Purchase', {
          value: Number(extra.amount_huf || 3990),
          currency: 'HUF',
          content_ids: [tourId],
          content_type: 'product'
        });
        break;
      default:
        break;
    }
  } catch (e) {
    // ignore pixel errors
  }
}

/**
 * Nem-blokkoló eseménykövetés a /api/kitero végpontra (Supabase `kitero_events`) + Meta Pixelre.
 * Hibánál csendben logol, sosem töri el az alkalmazást.
 */
export async function trackKiteroEvent(eventType, extra = {}) {
  try {
    const tourId = state.tourData?.id || state.currentTourId || 'm1';
    const isTest = isTestSession();
    const utm = getUtmAttribution();
    const { email, stop_id, ...restExtra } = extra || {};

    if (!isTest) {
      fireMetaPixelEvent(eventType, tourId, extra);
    }

    const payload = {
      action: 'track_event',
      session_id: getSessionId(),
      tour_id: tourId,
      event_type: eventType,
      stop_id: stop_id ?? null,
      email: email || null,
      is_test: isTest,
      metadata: {
        ...utm,
        ...restExtra
      }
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
