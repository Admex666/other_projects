/**
 * VitaSteps Kitérő — Soft Paywall, Entitlement & Stripe/Magic Link Unlock
 */

import { state } from './state.js';
import { isTestSession, trackKiteroEvent } from './tracking.js';
import { showToast, refreshAllTourUI, showPurchaseCelebrationModal } from './ui.js';
import { getCurrentUser, getAuthToken, saveAuthSession, renderAuthProfileUI, isLoggedIn } from './auth.js';

function getActiveTourId(tourId) {
  return tourId || state.tourData?.id || state.currentTourId || 'm1';
}

export function getEntitlementKey(tourId) {
  return `kitero_entitlement_${getActiveTourId(tourId)}`;
}

/**
 * Ellenőrzi, hogy az adott túra (2–9. megállók) fel van-e oldva.
 * SZIGORÚ SZABÁLY: A 2–9. fizetős megállók eléréséhez nem elég egy lokális kulcs,
 * hanem a felhasználónak be is kell lennie jelentkezve (isLoggedIn() === true) a profilban!
 * Ha nincs bejelentkezve, a 2–9. pontok zároltak maradnak.
 */
export function isTourUnlocked(tourId) {
  if (state.isFieldTestMode || state.tourData?.is_custom_test || getActiveTourId(tourId) === 'test') {
    return true;
  }

  // Ha a felhasználó nincs bejelentkezve a profiljába, nem tekintjük feloldottnak a fizetős megállókat!
  if (!isLoggedIn()) {
    return false;
  }

  try {
    return Boolean(localStorage.getItem(getEntitlementKey(tourId)));
  } catch (e) {
    return false;
  }
}

/**
 * Lokálisan elmenti a túra jogosultságát.
 */
export function unlockTourLocally(tourId, meta = {}) {
  try {
    const key = getEntitlementKey(tourId);
    const currentUser = getCurrentUser();
    const resolvedEmail = (meta.email || currentUser?.email || '').trim().toLowerCase();
    const resolvedName = meta.name || currentUser?.name || '';

    const payload = {
      unlockedAt: new Date().toISOString(),
      tourId: getActiveTourId(tourId),
      email: resolvedEmail || undefined,
      name: resolvedName || undefined,
      ...meta
    };
    localStorage.setItem(key, JSON.stringify(payload));

    // Ha van e-mail (akár a vásárlásból, akár meglévő sessionből), azonnal bejelentkeztetjük és megerősítjük a profilt!
    if (resolvedEmail) {
      const activeToken = getAuthToken() || meta.token || meta.access_token || `dev_token_${Date.now()}`;
      saveAuthSession({ email: resolvedEmail, name: resolvedName || resolvedEmail.split('@')[0] }, activeToken);
      renderAuthProfileUI();
    }
  } catch (e) {
    console.warn('[Kitérő Paywall] Jogosultság mentési hiba:', e);
  }
}

/**
 * Szabály:
 * - Az 1. megálló (poi.id === 1) mindig INGYENES és NYITVA van.
 * - A 2–9. megállók (poi.id > 1) zároltak, amíg isTourUnlocked(tourId) hamis.
 */
export function isStopLocked(poi) {
  if (!poi) return false;
  if (state.isFieldTestMode || poi.is_custom_test) return false;
  if (poi.id === 1) return false;
  return !isTourUnlocked();
}

/**
 * Megnyitja a Paywall Modalt és beküldi a paywall_viewed eseményt.
 */
export function openPaywallModal(reason = 'stop_locked') {
  const overlay = document.getElementById('paywall-modal-overlay');
  if (!overlay) return;

  const errorEl = document.getElementById('paywall-error-msg');
  if (errorEl) {
    errorEl.textContent = '';
    errorEl.style.display = 'none';
  }

  const bypassBtn = document.getElementById('paywall-test-bypass-btn');
  if (bypassBtn) {
    bypassBtn.style.display = isTestSession() ? 'flex' : 'none';
  }

  // Ha a felhasználó be van jelentkezve, előtöltjük az e-mail mezőt és jelezzük a fiókkötést
  const currentUser = getCurrentUser();
  const emailInput = document.getElementById('paywall-email-input') || document.getElementById('paywall-email');
  const boundEl = document.getElementById('paywall-account-bound');
  if (currentUser && currentUser.email) {
    if (emailInput) {
      emailInput.value = currentUser.email;
    }
    if (boundEl) {
      boundEl.textContent = `Fiókhoz kötve: ${currentUser.email}`;
      boundEl.style.display = 'block';
    }
  } else if (boundEl) {
    boundEl.textContent = '';
    boundEl.style.display = 'none';
  }

  overlay.classList.add('active');
  trackKiteroEvent('paywall_viewed', { reason });
}

export function closePaywallModal() {
  const overlay = document.getElementById('paywall-modal-overlay');
  if (overlay) {
    overlay.classList.remove('active');
  }
}

function showPaywallError(msg) {
  const errorEl = document.getElementById('paywall-error-msg');
  if (!errorEl) return;
  errorEl.textContent = msg;
  errorEl.style.display = msg ? 'block' : 'none';
}

/**
 * Paywall Modal gombjainak és űrlapjainak bekötése.
 */
export function setupPaywall() {
  const overlay = document.getElementById('paywall-modal-overlay');
  const btnClose = document.getElementById('btn-close-paywall');
  const btnCheckout = document.getElementById('paywall-checkout-btn');
  const nameInput = document.getElementById('paywall-name-input');
  const emailInput = document.getElementById('paywall-email-input');
  const tosCheckbox = document.getElementById('paywall-tos-checkbox');
  const expressButtons = document.querySelectorAll('.express-pay-action');

  const btnToggleRestore = document.getElementById('paywall-toggle-restore');
  const restoreSection = document.getElementById('paywall-restore-section');
  const restoreEmailInput = document.getElementById('paywall-restore-email');
  const btnRestore = document.getElementById('paywall-restore-btn');

  const btnTestBypass = document.getElementById('paywall-test-bypass-btn');

  if (btnClose) {
    btnClose.addEventListener('click', closePaywallModal);
  }

  // Input hibaállapot automatikus törlése gépeléskor
  nameInput?.addEventListener('input', () => {
    nameInput.classList.remove('input-error');
    if (!nameInput.classList.contains('input-error') && !emailInput?.classList.contains('input-error')) {
      showPaywallError('');
    }
  });

  emailInput?.addEventListener('input', () => {
    emailInput.classList.remove('input-error');
    if (!nameInput?.classList.contains('input-error') && !emailInput.classList.contains('input-error')) {
      showPaywallError('');
    }
  });

  if (overlay) {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closePaywallModal();
    });
  }

  // Közös fizetésindító függvény
  async function triggerCheckout(paymentMethod = 'standard') {
    showPaywallError('');
    nameInput?.classList.remove('input-error');
    emailInput?.classList.remove('input-error');

    const email = (emailInput?.value || '').trim();
    const name = (nameInput?.value || '').trim();
    const tosAccepted = Boolean(tosCheckbox?.checked);

    const invalidElements = [];

    if (!name || name.length < 2) {
      nameInput?.classList.add('input-error');
      invalidElements.push(nameInput);
    }

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      emailInput?.classList.add('input-error');
      invalidElements.push(emailInput);
    }

    if (!tosAccepted && tosCheckbox) {
      invalidElements.push(tosCheckbox);
    }

    if (invalidElements.length > 0) {
      if (!name && !email) {
        showPaywallError('Kérjük, töltsd ki a neved és az érvényes e-mail címed!');
      } else if (!name || name.length < 2) {
        showPaywallError('Kérjük, add meg a neved a számlázáshoz és az oklevélhez!');
      } else if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showPaywallError('Kérjük, adj meg egy érvényes e-mail címet a hozzáféréshez!');
      } else if (!tosAccepted) {
        showPaywallError('A továbblépéshez el kell fogadnod az ÁSZF-et és az Adatkezelési Tájékoztatót.');
      }

      // Kifejezetten a LEFENTRE/LEGALSÓRA (utolsó hiányzó mezőre) görgetünk és fókuszálunk
      const lowestInvalid = invalidElements[invalidElements.length - 1];
      if (lowestInvalid) {
        lowestInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
        lowestInvalid.focus();
      }
      return;
    }

    const tourId = getActiveTourId();
    const origHtml = btnCheckout.innerHTML;
    btnCheckout.disabled = true;
    btnCheckout.innerHTML = '<span>Fizetési oldal előkészítése...</span>';

    trackKiteroEvent('checkout_started', { email, name, payment_method: paymentMethod });

    try {
      const res = await fetch('/api/kitero', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_checkout',
          email,
          name,
          tour_id: tourId,
          tos_accepted: true,
          payment_method_intent: paymentMethod,
          is_test: isTestSession(),
          auth_token: getAuthToken() || undefined
        })
      });
      const data = await res.json();

      // Dupla vásárlás védelem: ha már korábban kifizette, nem terheljük újra, hanem azonnal feloldjuk!
      if (res.ok && data.alreadyPurchased) {
        if (data.user && data.auth_token) {
          saveAuthSession(data.user, data.auth_token);
          renderAuthProfileUI();
        }
        unlockTourLocally(data.tour_id || tourId, {
          source: 'auto_restore',
          token: data.token
        });
        closePaywallModal();
        refreshAllTourUI();
        showToast(data.message || 'Már rendelkezel hozzáféréssel! A séta sikeresen feloldva.', 'success');
        showPurchaseCelebrationModal();
        return;
      }

      const targetUrl = data.checkoutUrl || data.url;
      if (res.ok && targetUrl) {
        window.location.href = targetUrl;
        return;
      }
      showPaywallError(data.error || 'Nem sikerült elindítani a fizetést. Próbáld újra!');
    } catch (err) {
      console.error('[Kitérő Paywall] Checkout hiba:', err);
      showPaywallError('Hálózati hiba történt. Ellenőrizd az internetkapcsolatot!');
    } finally {
      btnCheckout.disabled = false;
      btnCheckout.innerHTML = origHtml;
    }
  }

  // Fő Stripe Checkout CTA
  if (btnCheckout) {
    btnCheckout.addEventListener('click', () => triggerCheckout('standard'));
  }

  // Apple Pay, Google Pay és Bankkártya gombok bekötése
  expressButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const method = btn.getAttribute('data-method') || 'express';
      trackKiteroEvent('express_pay_clicked', { method });
      triggerCheckout(method);
    });
  });

  // "Már megvettem (Belépés emaillel)" lenyitása
  if (btnToggleRestore && restoreSection) {
    btnToggleRestore.addEventListener('click', () => {
      const isOpen = restoreSection.style.display === 'flex';
      restoreSection.style.display = isOpen ? 'none' : 'flex';
      if (!isOpen) restoreEmailInput?.focus();
    });
  }

  // Korábbi vásárlás visszaállítása emaillel
  if (btnRestore) {
    btnRestore.addEventListener('click', async () => {
      showPaywallError('');
      const email = (restoreEmailInput?.value || '').trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showPaywallError('Add meg a vásárláskor használt e-mail címedet!');
        restoreEmailInput?.focus();
        return;
      }

      const tourId = getActiveTourId();
      const origText = btnRestore.textContent;
      btnRestore.disabled = true;
      btnRestore.textContent = 'Ellenőrzés...';

      try {
        const res = await fetch('/api/kitero', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'check_access',
            email,
            tour_id: tourId
          })
        });
        const data = await res.json();

        if (res.ok && (data.hasAccess || data.unlocked || data.ok)) {
          if (data.user && data.auth_token) {
            saveAuthSession(data.user, data.auth_token);
            renderAuthProfileUI();
          }
          unlockTourLocally(tourId, { source: 'email_restore', email });
          closePaywallModal();
          refreshAllTourUI();
          const msg = data.emailSent
            ? 'Hozzáférés visszaállítva! A belépési linket e-mailben is elküldtük.'
            : 'Hozzáférés sikeresen visszaállítva! Jó felfedezést!';
          showToast(msg, 'success');
          showPurchaseCelebrationModal();
        } else {
          showPaywallError(data.error || 'Nem találtunk aktív vásárlást ehhez az e-mail címhez.');
        }
      } catch (err) {
        console.error('[Kitérő Paywall] Restore hiba:', err);
        showPaywallError('Hálózati hiba a jogosultság ellenőrzésekor.');
      } finally {
        btnRestore.disabled = false;
        btnRestore.textContent = origText;
      }
    });
  }

  // Teszt Bypass gomb (csak isTestSession() esetén)
  if (btnTestBypass) {
    btnTestBypass.addEventListener('click', () => {
      if (!isTestSession()) return;
      const tourId = getActiveTourId();
      unlockTourLocally(tourId, { source: 'test_bypass' });
      trackKiteroEvent('purchase_completed', { source: 'test_bypass', is_test: true });
      closePaywallModal();
      refreshAllTourUI();
      showToast('Teszt feloldás kész! A 2–9. megállók feloldva.', 'success');
      showPurchaseCelebrationModal();
    });
  }
}

/**
 * Post-Payment (Stripe) és Magic Link Auto-Unlock ellenőrzése induláskor.
 */
export async function checkPaymentReturn() {
  try {
    const params = new URLSearchParams(window.location.search);
    const stripeSessionId = params.get('stripe_session_id');
    const magicToken = params.get('token');

    if (!stripeSessionId && !magicToken) return;

    const tourId = getActiveTourId();

    if (stripeSessionId) {
      const res = await fetch('/api/kitero', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_payment',
          stripe_session_id: stripeSessionId,
          tour_id: tourId
        })
      });
      const data = await res.json();

      if (res.ok && (data.ok || data.verified || data.unlocked || data.hasAccess)) {
        if (data.user && data.auth_token) {
          saveAuthSession(data.user, data.auth_token);
          renderAuthProfileUI();
        }
        unlockTourLocally(data.tour_id || tourId, {
          source: 'stripe',
          stripe_session_id: stripeSessionId
        });
        params.delete('stripe_session_id');
        const cleanQuery = params.toString();
        const cleanUrl = `${window.location.pathname}${cleanQuery ? '?' + cleanQuery : ''}${window.location.hash}`;
        window.history.replaceState({}, document.title, cleanUrl);

        trackKiteroEvent('purchase_completed', {
          source: 'stripe',
          stripe_session_id: stripeSessionId
        });
        refreshAllTourUI();
        showToast('Sikeres fizetés! A teljes séta (2–9. megálló) feloldva!', 'success');
        showPurchaseCelebrationModal();
      } else {
        showToast(data.error || 'A fizetés ellenőrzése nem sikerült.', 'error');
      }
      return;
    }

    if (magicToken) {
      const res = await fetch('/api/kitero', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'check_access',
          token: magicToken,
          tour_id: tourId
        })
      });
      const data = await res.json();

      if (res.ok && (data.ok || data.hasAccess || data.unlocked)) {
        if (data.user && data.auth_token) {
          saveAuthSession(data.user, data.auth_token);
          renderAuthProfileUI();
        }
        unlockTourLocally(data.tour_id || tourId, { source: 'magic_link' });
        params.delete('token');
        const cleanQuery = params.toString();
        const cleanUrl = `${window.location.pathname}${cleanQuery ? '?' + cleanQuery : ''}${window.location.hash}`;
        window.history.replaceState({}, document.title, cleanUrl);

        refreshAllTourUI();
        showToast('Hozzáférés aktiválva! Jó felfedezést!', 'success');
      } else {
        showToast(data.error || 'Érvénytelen vagy lejárt hozzáférési link.', 'error');
      }
    }
  } catch (err) {
    console.warn('[Kitérő Paywall] Visszatérési ellenőrzés hiba:', err);
  }
}
