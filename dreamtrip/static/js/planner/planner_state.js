/**
 * Optivoya — Master Planner State & Navigation Module
 * Central reactive state store, stepper synchronization, and cache management.
 */

(function () {
    const _now = new Date();
    _now.setHours(0, 0, 0, 0);
    const _addDays = (d, n) => {
        const r = new Date(d);
        r.setDate(r.getDate() + n);
        return r;
    };
    const _toIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    
    // Default departure: 3 weeks (21 days) from today
    const _defOut = _addDays(_now, 21);
    const _defIn = _addDays(_defOut, 7);
    const _outWindowEnd = _addDays(_defOut, 14);
    const _inWindowStart = _addDays(_defOut, 7);
    const _inWindowEnd = _addDays(_defOut, 21);

    const PlannerState = {
        step: 0,
        date_mode: 'exact',
        exact_fp: null,
        interval_out_fp: null,
        interval_in_fp: null,
        criteria_completed: false,
        pollInterval: null,
        dummy_mode: localStorage.getItem('optivoya_dummy_mode') === 'true',

        toggleDummyMode(enabled) {
            this.dummy_mode = Boolean(enabled);
            localStorage.setItem('optivoya_dummy_mode', this.dummy_mode ? 'true' : 'false');
            this.updateDummyModeUI();
            if (typeof showToast === 'function') {
                showToast(this.dummy_mode ? 'Szimulációs mód aktív (Dummy adatok — 0 token).' : 'Élő keresések aktívak.', 'info');
            }
        },

        updateDummyModeUI() {
            const toggle = document.getElementById('dummyModeToggle');
            if (toggle) toggle.checked = this.dummy_mode;
            const label = document.getElementById('dummyModeStatusLabel');
            if (label) label.innerText = this.dummy_mode ? 'Dummy BE' : 'Dummy KI';
            const widget = document.getElementById('dummyModeWidget');
            if (widget) {
                widget.style.background = this.dummy_mode ? 'rgba(245, 158, 11, 0.12)' : 'var(--bg-surface-subtle)';
                widget.style.borderColor = this.dummy_mode ? 'rgba(245, 158, 11, 0.5)' : 'var(--border-subtle)';
            }
        },

        getSessionId() {
            return (window.OptivoyaTelemetry && window.OptivoyaTelemetry.sessionId) 
                || sessionStorage.getItem('optivoya_session_id') 
                || 'sess_planner';
        },

        intake: {
            origin: "Budapest (BUD)",
            adults: 2,
            children: 0,
            date_mode: "exact",
            month: String(_defOut.getMonth() + 1),
            year: _defOut.getFullYear(),
            duration: 7,
            exact_out_date: _toIso(_defOut),
            exact_in_date: _toIso(_defIn),
            out_from: _toIso(_defOut),
            out_to: _toIso(_outWindowEnd),
            in_from: _toIso(_inWindowStart),
            in_to: _toIso(_inWindowEnd),
            min_stay: 5,
            max_stay: 10,
            has_departure_pref: false,
            departure_hour: 0,
            flight_direct_only: false,
            flight_max_stops: 1,
            max_flight_duration_h: 0,
            out_time_min: "00:00",
            out_time_max: "23:59",
            in_time_min: "00:00",
            in_time_max: "23:59",
            flight_weights: {
                price: 35,
                duration: 20,
                stops: 15,
                schedule: 20,
                stay: 10
            },
            hotel_min_stars: 3,
            hotel_min_rating: 7.5,
            hotel_types: ["hotel", "apartment", "resort", "guesthouse"],
            breakfast: false,
            amenities: [],
            ahp_weights: {
                total_cost: 25.0,
                weather: 25.0,
                safety: 25.0,
                experience: 25.0
            },
            experience_preferences: {
                culture: 70,
                gastronomy: 80,
                beach: 50,
                nature: 60,
                nightlife: 40,
                authenticity: 75,
                relaxation: 60,
                adventure: 40
            },
            logistics_preferences: {
                day_start: "09:00",
                day_end: "20:00",
                lunch_window: "13:00-14:00",
                dinner_window: "19:30-21:00",
                max_walking_minutes: 30,
                preferred_transit: "walking"
            },
            promethee_params: {
                price: { type: 5, q: 5000, p: 35000 },
                duration: { type: 5, q: 0.5, p: 3.0 },
                stay: { type: 5, q: 1.0, p: 3.0 }
            },
            stay_weights: {
                price: 35.0,
                rating: 30.0,
                location: 20.0,
                amenities: 15.0
            }
        },

        destinations: [],
        selectedDest: null,
        flights: [],
        selectedFlight: null,
        stays: [],
        selectedStay: null,
        selectedActivities: [],

        canAccessStep(stepNum) {
            if (stepNum === 0) return true; // Preferenciák mindig elérhető
            if (stepNum === 1) {
                // Célállomások csak akkor, ha már lefutott a keresés és vannak célállomások
                return Boolean(this.destinations && this.destinations.length > 0);
            }
            if (stepNum === 2) {
                // Járatok csak akkor, ha van kiválasztott célállomás és vannak járatok
                return Boolean(this.selectedDest && this.flights && this.flights.length > 0);
            }
            if (stepNum === 3) {
                // Szállások csak akkor, ha van kiválasztott célállomás + járat és vannak szállások
                return Boolean(this.selectedDest && this.selectedFlight && this.stays && this.stays.length > 0);
            }
            if (stepNum === 4) {
                // Programok csak akkor, ha van kiválasztott célállomás + járat + szállás
                return Boolean(this.selectedDest && this.selectedFlight && this.selectedStay);
            }
            if (stepNum === 5) {
                // Kész Terv csak akkor, ha van kiválasztott célállomás + járat + szállás
                return Boolean(this.selectedDest && this.selectedFlight && this.selectedStay);
            }
            return false;
        },

        setStep(stepNum, force = false) {
            if (!force && !this.canAccessStep(stepNum)) {
                console.warn(`[STEP BLOCKED] Lépés (${stepNum}) még nem érhető el.`);
                // Ha a felhasználó egy még nem elérhető lépésre kattintott, jelezzük finoman
                const toastFn = window.showToast || (window.TripCart && window.TripCart.showToast);
                if (typeof toastFn === 'function') {
                    const stepNames = ["Preferenciák", "Célállomás", "Járat", "Szállás", "Programok", "Kész Terv"];
                    toastFn(`Kérlek először fejezd be a korábbi lépést a(z) "${stepNames[stepNum] || stepNum}" feloldásához!`, 'info');
                }
                return false;
            }

            if (window.OptivoyaTelemetry && this.step !== stepNum) {
                window.OptivoyaTelemetry.trackEvent('step_navigation', 'master_planner', {
                    to_step: stepNum,
                    from_step: this.step,
                    step_name: ["Preferenciák", "Célállomás", "Járat", "Szállás", "Programok", "Kész Terv"][stepNum] || String(stepNum)
                });
            }

            this.step = stepNum;

            // Ha visszalépünk egy korábbi lépésre, győződjünk meg róla, hogy a nézet ki van rajzolva
            if (stepNum === 1 && window.PlannerDestinations && this.destinations && this.destinations.length > 0) {
                window.PlannerDestinations.renderDestinations();
            } else if (stepNum === 2 && window.PlannerFlights && this.flights && this.flights.length > 0) {
                window.PlannerFlights.renderFlights();
            } else if (stepNum === 3 && window.PlannerStays && this.stays && this.stays.length > 0) {
                window.PlannerStays.renderStays();
            } else if (stepNum === 4 && window.PlannerActivities) {
                window.PlannerActivities.initActivities();
            } else if (stepNum === 5 && window.PlannerSummary) {
                window.PlannerSummary.renderFinalSummary();
            }

            this.updateStepperUI();

            const loader = document.getElementById('wizardLoading');
            if (loader) loader.style.display = 'none';

            this.syncToUrlAndStorage();

            window.scrollTo({ top: 0, behavior: 'smooth' });
            return true;
        },

        updateStepperUI() {
            for (let i = 0; i <= 5; i++) {
                const node = document.getElementById(`stepNode${i}`);
                const conn = document.getElementById(`stepConn${i}`);
                const sec = document.getElementById(`wizardStep${i}`);
                const isAccessible = this.canAccessStep(i);

                if (node) {
                    node.classList.remove('active', 'completed', 'disabled');
                    if (i < this.step) {
                        node.classList.add('completed');
                    } else if (i === this.step) {
                        node.classList.add('active');
                    }

                    if (!isAccessible && i > this.step) {
                        node.classList.add('disabled');
                        node.style.cursor = 'not-allowed';
                        node.style.opacity = '0.45';
                    } else {
                        node.style.cursor = 'pointer';
                        node.style.opacity = '1';
                    }
                }

                if (conn) {
                    conn.classList.remove('completed');
                    if (i < this.step) conn.classList.add('completed');
                }

                if (sec) {
                    sec.style.display = (i === this.step) ? 'block' : 'none';
                }
            }
        },


        showLoader(title, subtitle) {
            for (let i = 0; i <= 5; i++) {
                const sec = document.getElementById(`wizardStep${i}`);
                if (sec) sec.style.display = 'none';
            }
            const loader = document.getElementById('wizardLoading');
            if (loader) {
                loader.style.display = 'block';
                const tEl = document.getElementById('wizardLoadingTitle');
                const sEl = document.getElementById('wizardLoadingSubtitle');
                const pEl = document.getElementById('wizardProgressBar');
                if (tEl) tEl.innerText = title || "Elemzés folyamatban...";
                if (sEl) sEl.innerText = subtitle || "Valós adatok feldolgozása...";
                if (pEl) pEl.style.width = '20%';
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
        },

        getSessionCache(key) {
            try {
                const raw = sessionStorage.getItem(`optivoya_cache_${key}`);
                if (!raw) return null;
                const item = JSON.parse(raw);
                if (Date.now() - item.ts > 30 * 60 * 1000) { // 30 perc TTL
                    sessionStorage.removeItem(`optivoya_cache_${key}`);
                    return null;
                }
                return item.data;
            } catch (e) {
                return null;
            }
        },

        setSessionCache(key, data) {
            try {
                sessionStorage.setItem(`optivoya_cache_${key}`, JSON.stringify({
                    ts: Date.now(),
                    data: data
                }));
            } catch (e) { }
        },

        syncToUrlAndStorage() {
            const SNAPSHOT_KEY = 'optivoya_planner_snapshot_v1';
            const buildSnapshot = (limit) => ({
                ts: Date.now(),
                step: this.step,
                criteria_completed: this.criteria_completed,
                intake: this.intake,
                destinations: limit ? (this.destinations || []).slice(0, limit) : (this.destinations || []),
                selectedDest: this.selectedDest,
                flights: limit ? (this.flights || []).slice(0, limit) : (this.flights || []),
                selectedFlight: this.selectedFlight,
                stays: limit ? (this.stays || []).slice(0, limit) : (this.stays || []),
                selectedStay: this.selectedStay,
                selectedActivities: this.selectedActivities || []
            });

            try {
                sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(buildSnapshot(0)));
            } catch (e) {
                try {
                    sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(buildSnapshot(25)));
                } catch (e2) {
                    console.warn('[PlannerState] Snapshot storage quota exceeded:', e2);
                }
            }

            try {
                const url = new URL(window.location.href);
                const sp = url.searchParams;
                sp.set('step', String(this.step ?? 0));

                if (this.intake?.origin) sp.set('origin', this.intake.origin);
                else sp.delete('origin');

                if (this.intake?.date_mode) sp.set('mode', this.intake.date_mode);
                else sp.delete('mode');

                const outDate = this.intake?.date_mode === 'interval'
                    ? this.intake?.out_from
                    : (this.intake?.exact_out_date || this.intake?.out_from);
                const inDate = this.intake?.date_mode === 'interval'
                    ? this.intake?.in_to
                    : (this.intake?.exact_in_date || this.intake?.in_to);

                if (outDate) sp.set('out', outDate);
                else sp.delete('out');

                if (inDate) sp.set('in', inDate);
                else sp.delete('in');

                if (this.intake?.adults != null) sp.set('adults', String(this.intake.adults));
                else sp.delete('adults');

                const destName = this.selectedDest?.name || this.selectedDest?.city;
                if (destName) sp.set('dest', destName);
                else sp.delete('dest');

                sp.set('direct', this.intake?.flight_direct_only ? '1' : '0');

                const newUrl = `${url.pathname}${sp.toString() ? '?' + sp.toString() : ''}${url.hash || ''}`;
                if (window.history && typeof window.history.replaceState === 'function') {
                    window.history.replaceState(null, '', newUrl);
                }
            } catch (e) {
                console.warn('[PlannerState] URL sync failed:', e);
            }
        },

        restoreFromUrlAndStorage() {
            try {
                const urlParams = new URLSearchParams(window.location.search);
                if (urlParams.has('load_trip')) {
                    return false;
                }

                const SNAPSHOT_KEY = 'optivoya_planner_snapshot_v1';
                const raw = sessionStorage.getItem(SNAPSHOT_KEY);
                if (!raw) return false;

                const snap = JSON.parse(raw);
                const MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours
                if (!snap || !snap.ts || (Date.now() - snap.ts > MAX_AGE_MS)) {
                    sessionStorage.removeItem(SNAPSHOT_KEY);
                    return false;
                }

                this.criteria_completed = Boolean(snap.criteria_completed);

                if (snap.intake && typeof snap.intake === 'object') {
                    const base = this.intake;
                    this.intake = Object.assign({}, base, snap.intake);
                    if (snap.intake.flight_weights) {
                        this.intake.flight_weights = Object.assign({}, base.flight_weights, snap.intake.flight_weights);
                    }
                    if (snap.intake.ahp_weights) {
                        this.intake.ahp_weights = Object.assign({}, base.ahp_weights, snap.intake.ahp_weights);
                    }
                    if (snap.intake.experience_preferences) {
                        this.intake.experience_preferences = Object.assign({}, base.experience_preferences, snap.intake.experience_preferences);
                    }
                    if (snap.intake.logistics_preferences) {
                        this.intake.logistics_preferences = Object.assign({}, base.logistics_preferences, snap.intake.logistics_preferences);
                    }
                    if (snap.intake.promethee_params) {
                        this.intake.promethee_params = Object.assign({}, base.promethee_params, snap.intake.promethee_params);
                    }
                    if (snap.intake.stay_weights) {
                        this.intake.stay_weights = Object.assign({}, base.stay_weights, snap.intake.stay_weights);
                    }
                }

                this.destinations = Array.isArray(snap.destinations) ? snap.destinations : [];
                this.selectedDest = snap.selectedDest || null;
                this.flights = Array.isArray(snap.flights) ? snap.flights : [];
                this.selectedFlight = snap.selectedFlight || null;
                this.stays = Array.isArray(snap.stays) ? snap.stays : [];
                this.selectedStay = snap.selectedStay || null;
                this.selectedActivities = Array.isArray(snap.selectedActivities) ? snap.selectedActivities : [];

                // Sync key DOM inputs
                const setVal = (id, val) => {
                    if (val === undefined || val === null) return;
                    const el = document.getElementById(id);
                    if (el) el.value = String(val);
                };

                setVal('origin', this.intake.origin);
                setVal('adults_count', this.intake.adults);
                setVal('children_count', this.intake.children);
                const adultsDisp = document.getElementById('adults_display');
                if (adultsDisp && this.intake.adults != null) adultsDisp.innerText = String(this.intake.adults);
                const childrenDisp = document.getElementById('children_display');
                if (childrenDisp && this.intake.children != null) childrenDisp.innerText = String(this.intake.children);

                const directCb = document.getElementById('mod_direct_only');
                if (directCb) directCb.checked = Boolean(this.intake.flight_direct_only);

                setVal('mod_out_time_min', this.intake.out_time_min);
                setVal('mod_out_time_max', this.intake.out_time_max);
                setVal('mod_in_time_min', this.intake.in_time_min);
                setVal('mod_in_time_max', this.intake.in_time_max);
                setVal('mod_flight_out_time', this.intake.preferred_out_time || '');
                setVal('mod_flight_in_time', this.intake.preferred_in_time || '');

                if (this.intake.flight_weights) {
                    setVal('mod_fw_price', this.intake.flight_weights.price);
                    setVal('mod_fw_duration', this.intake.flight_weights.duration);
                    setVal('mod_fw_stops', this.intake.flight_weights.stops);
                    setVal('mod_fw_schedule', this.intake.flight_weights.schedule);
                    setVal('mod_fw_stay', this.intake.flight_weights.stay);
                }

                window.PlannerIntake?.updateDecisionDNACard?.();
                window.PlannerFlights?.updateFlightWeightLabels?.();

                const urlStepRaw = urlParams.get('step');
                const parsedUrlStep = urlStepRaw !== null ? parseInt(urlStepRaw, 10) : NaN;
                const targetStep = !isNaN(parsedUrlStep) ? parsedUrlStep : (typeof snap.step === 'number' ? snap.step : 0);

                let resolvedStep = Math.max(0, Math.min(5, targetStep));
                if (!this.canAccessStep(resolvedStep)) {
                    resolvedStep = 0;
                    for (let s = 5; s >= 0; s--) {
                        if (this.canAccessStep(s)) {
                            resolvedStep = s;
                            break;
                        }
                    }
                }

                this.setStep(resolvedStep, true);
                return true;
            } catch (e) {
                console.warn('[PlannerState] Snapshot restore failed:', e);
                return false;
            }
        }
    };

    window.PlannerState = PlannerState;
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => PlannerState.updateDummyModeUI());
    } else {
        PlannerState.updateDummyModeUI();
    }
})();
