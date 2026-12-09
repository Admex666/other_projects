/**
 * Optivoya — Master Planner Destinations Module
 * Handles destination search API, polling, climate/safety/cost card rendering, and selection.
 */

(function () {
    const PlannerDestinations = {
        async startPlanning() {
            const state = window.PlannerState;
            if (!state) return;

            if (!state.criteria_completed) {
                // User opted to search immediately with default balanced criteria
                state.criteria_completed = true;
                if (window.PlannerIntake) window.PlannerIntake.updateDecisionDNACard();
            }

            // Invariant: Changing preferences and starting a new search clears all subsequent steps (Destinations, Flights, Stays)
            state.destinations = [];
            state.selectedDest = null;
            state.flights = [];
            state.selectedFlight = null;
            state.stays = [];
            state.selectedStay = null;

            if (window.TripCart) {
                const trip = window.TripCart.getTrip();
                trip.destination = null;
                trip.flight.selected_flight = null;
                trip.flight.shortlist = [];
                trip.accommodation.selected_accommodation = null;
                trip.accommodation.shortlist = [];
                trip.status = 'initialized';
                window.TripCart.saveTrip(trip);
            }

            // Invalidate flight & stay session caches
            try {
                Object.keys(sessionStorage).forEach(k => {
                    if (k.startsWith('optivoya_cache_')) {
                        sessionStorage.removeItem(k);
                    }
                });
            } catch (e) { }

            const stayTypeBoxes = document.querySelectorAll('input[name="stay_types"]:checked');
            const selectedStayTypes = Array.from(stayTypeBoxes).map(cb => cb.value);

            const amenityBoxes = document.querySelectorAll('input[name="amenities"]:checked');
            const selectedAmenities = Array.from(amenityBoxes).map(cb => cb.value);

            const _today = new Date();
            _today.setHours(0, 0, 0, 0);
            const _addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
            const _toIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const _defOut = _toIso(_addDays(_today, 21));
            const _defIn = _toIso(_addDays(_today, 28));
            const _defOutWindowEnd = _toIso(_addDays(_today, 35));
            const _defInWindowStart = _toIso(_addDays(_today, 28));
            const _defInWindowEnd = _toIso(_addDays(_today, 42));

            const sanitizeDate = (val, fallback) => {
                if (!val) return fallback;
                const p = new Date(val);
                if (isNaN(p) || p < _today) return fallback;
                return val;
            };

            const outExact = sanitizeDate(document.getElementById('exact_out_date')?.value, _defOut);
            const inExact = sanitizeDate(document.getElementById('exact_in_date')?.value, _defIn);
            const outFrom = sanitizeDate(document.getElementById('interval_out_from')?.value, _defOut);
            const outTo = sanitizeDate(document.getElementById('interval_out_to')?.value, _defOutWindowEnd);
            const inFrom = sanitizeDate(document.getElementById('interval_in_from')?.value, _defInWindowStart);
            const inTo = sanitizeDate(document.getElementById('interval_in_to')?.value, _defInWindowEnd);

            let durationVal = 7;
            if (state.date_mode === 'month') {
                durationVal = parseInt(document.getElementById('month_duration_input')?.value || 7, 10);
            } else if (state.date_mode === 'interval') {
                durationVal = parseInt(document.getElementById('interval_max_stay_input')?.value || 7, 10);
            } else if (state.date_mode === 'exact') {
                const d1 = new Date(outExact);
                const d2 = new Date(inExact);
                durationVal = Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)));
            }

            const stopsEl = document.getElementById('intake_flight_stops');
            const parsedStops = stopsEl ? parseInt(stopsEl.value, 10) : NaN;
            const resolvedDirectOnly = stopsEl
                ? parsedStops === 0
                : Boolean(state.intake.flight_direct_only || state.intake.promethee_params?.direct_only);
            const resolvedMaxStops = stopsEl
                ? (Number.isNaN(parsedStops) ? 1 : parsedStops)
                : (resolvedDirectOnly ? 0 : (state.intake.flight_max_stops ?? 1));

            state.intake = {
                ...state.intake,
                origin: document.getElementById('origin')?.value || "Budapest (BUD)",
                adults: parseInt(document.getElementById('adults_count')?.value || 2, 10),
                children: parseInt(document.getElementById('children_count')?.value || 0, 10),
                date_mode: state.date_mode,
                year: parseInt(document.getElementById('intake_year')?.value || _today.getFullYear(), 10),
                month: document.getElementById('intake_month')?.value || String(_today.getMonth() + 1),
                duration: durationVal,
                exact_out_date: outExact,
                exact_in_date: inExact,
                out_from: outFrom,
                out_to: outTo,
                in_from: inFrom,
                in_to: inTo,
                min_stay: parseInt(document.getElementById('interval_min_stay_input')?.value || 5, 10),
                max_stay: parseInt(document.getElementById('interval_max_stay_input')?.value || 10, 10),
                target_temp: 24.0,
                min_safety: 50,
                preferred_regions: ["europe_south", "europe_west", "europe_central"],
                flight_direct_only: resolvedDirectOnly,
                flight_max_stops: resolvedMaxStops,
                preferred_departure_time: state.intake.has_departure_pref ? (state.intake.departure_hour < 12 ? 'morning' : (state.intake.departure_hour < 18 ? 'afternoon' : 'evening')) : 'any',
                max_flight_duration_h: parseFloat(document.getElementById('intake_max_flight_duration')?.value) || 0,
                hotel_min_stars: parseInt(document.getElementById('intake_hotel_stars')?.value, 10) || 3,
                hotel_min_rating: parseFloat(document.getElementById('intake_hotel_rating')?.value) || 7.5,
                hotel_types: selectedStayTypes.length > 0 ? selectedStayTypes : ["hotel", "apartment", "resort", "guesthouse"],
                breakfast: document.getElementById('intake_breakfast')?.checked || false,
                amenities: selectedAmenities,
                ahp_weights: state.intake.ahp_weights,
                stay_weights: state.intake.stay_weights,
                experience_preferences: state.intake.experience_preferences,
                logistics_preferences: state.intake.logistics_preferences
            };

            state.showLoader(
                "Célállomások Kiértékelése és Rangsorolása",
                "Éghajlati adatok, repülőjegy árak és megélhetési indexek összehasonlítása az egyéni prioritások alapján..."
            );

            try {
                const payload = {
                    ...state.intake,
                    dummy_mode: Boolean(state.dummy_mode)
                };

                await fetch('/api/planner/init-destinations', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Planner-Dummy-Mode': state.dummy_mode ? 'true' : 'false',
                        'X-Session-ID': state.getSessionId()
                    },
                    body: JSON.stringify(payload)
                });

                if (state.pollInterval) clearInterval(state.pollInterval);
                state.pollInterval = setInterval(this.pollDestinations.bind(this), state.dummy_mode ? 400 : 1200);
            } catch (e) {
                alert("Hiba a keresés indításakor: " + e.message);
                state.setStep(0);
            }
        },

        async pollDestinations() {
            const state = window.PlannerState;
            if (!state) return;

            try {
                const res = await fetch('/api/planner/destinations-status');
                const data = await res.json();

                const pBar = document.getElementById('wizardProgressBar');
                const pSub = document.getElementById('wizardLoadingSubtitle');

                if (data.status === 'running') {
                    if (pBar) pBar.style.width = (data.progress || 30) + '%';
                    if (pSub && data.status_text) pSub.innerText = data.status_text;
                } else if (data.status === 'done') {
                    clearInterval(state.pollInterval);
                    if (pBar) pBar.style.width = '100%';

                    state.destinations = data.results || [];
                    if (window.PlannerIntake) window.PlannerIntake.updateDecisionDNACard();
                    this.renderDestinations();
                    state.setStep(1);

                } else if (data.status === 'error') {
                    clearInterval(state.pollInterval);
                    alert("Hiba történt a kalkuláció során: " + (data.error || 'Ismeretlen hiba'));
                    state.setStep(0);
                }
            } catch (e) {
                console.error("Poll error:", e);
            }
        },

        renderDestinations() {
            const state = window.PlannerState;
            const grid = document.getElementById('destinationsGrid');
            if (!grid || !state) return;

            if (state.destinations.length === 0) {
                grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 40px; color: var(--text-secondary);">Nem találtunk a szigorú feltételeknek megfelelő célállomást. Kérlek engedékenyebb szűrőket állíts be!</div>`;
                return;
            }

            // User target temperature
            const targetTemp = parseFloat(state.intake?.target_temp || 24.0);

            // Compute cohort min/max for continuous colour scaling
            const computeCohortRange = (arr) => {
                const valid = arr.filter(v => typeof v === 'number' && !isNaN(v));
                if (valid.length === 0) return { min: 0, max: 1, count: 0, mean: 0 };
                const min = Math.min(...valid);
                const max = Math.max(...valid);
                const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
                const variance = valid.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / valid.length;
                return { min, max, count: valid.length, mean, std: Math.sqrt(variance) };
            };

            const tempDiffs = state.destinations.map(d => {
                const t = d.metrics?.temp_avg ?? d.metrics?.temp_raw ?? d.metrics?.temp_celsius;
                return (t !== null && t !== undefined) ? Math.abs(t - targetTemp) : null;
            });
            const flightPrices = state.destinations.map(d => d.metrics?.flight_price_raw || d.metrics?.flight_price_huf || null);
            const safetyScores = state.destinations.map(d => d.metrics?.safety_raw ?? d.metrics?.safety ?? null);
            const dailyCosts = state.destinations.map(d => d.metrics?.daily_cost_raw_huf || ((d.metrics?.daily_cost_raw || 35) * 400));
            const scores = state.destinations.map(d => d.score ?? null);

            const tempStats = computeCohortRange(tempDiffs);
            const flightStats = computeCohortRange(flightPrices);
            const safetyStats = computeCohortRange(safetyScores);
            const costStats = computeCohortRange(dailyCosts);
            const scoreStats = computeCohortRange(scores);

            /**
             * Continuous colour scale: green (120°) → yellow (60°) → red (0°) in HSL.
             * t=0 → best colour, t=1 → worst colour.
             * higherIsBetter=true  → high value = good (t near 0)
             * higherIsBetter=false → low value  = good (t near 0)
             */
            const getRelativeStyle = (val, stats, higherIsBetter = false) => {
                if (val === null || val === undefined || isNaN(val)) {
                    return {
                        color: 'var(--text-main)',
                        bg: 'var(--bg-surface-subtle)',
                        border: 'var(--border-subtle)'
                    };
                }

                // t = 0 (best) … 1 (worst) within the cohort min–max range
                let t;
                if (stats.count <= 1 || stats.max - stats.min < 0.001) {
                    t = 0; // single or uniform → treat as best
                } else {
                    const norm = (val - stats.min) / (stats.max - stats.min); // 0=min, 1=max
                    t = higherIsBetter ? (1 - norm) : norm;                    // 0=best, 1=worst
                }

                // Clamp to [0, 1]
                t = Math.max(0, Math.min(1, t));

                // Continuous HSL interpolation: green (hue 120) → yellow (60) → red (0)
                const hue = Math.round(120 * (1 - t));   // 120 → 0
                const saturation = 75;
                // Lighten towards midrange so pure red/green are only at extremes
                const lightness = Math.round(32 + t * 8); // 32–40%

                const textColor = `hsl(${hue}, ${saturation}%, ${lightness}%)`;
                const bgAlpha = 0.09 + 0.04 * (1 - Math.abs(t - 0.5) * 2); // slightly stronger at extremes
                const bgColor = `hsla(${hue}, ${saturation}%, 55%, ${bgAlpha.toFixed(3)})`;
                const borderColor = `hsla(${hue}, ${saturation}%, 48%, ${(bgAlpha * 2.5).toFixed(3)})`;

                return { color: textColor, bg: bgColor, border: borderColor };
            };

            const pillStyle = (styleObj) =>
                `background: ${styleObj.bg}; color: ${styleObj.color}; border: 1px solid ${styleObj.border}; padding: 5px 11px; border-radius: 8px; display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 600;`;

            grid.innerHTML = state.destinations.map((dest, idx) => {
                const m = dest.metrics || {};

                // Relative evaluation for each metric:
                const tempRaw = m.temp_avg ?? m.temp_raw ?? m.temp_celsius ?? null;
                const tempDiff = (tempRaw !== null && tempRaw !== undefined) ? Math.abs(tempRaw - targetTemp) : null;
                const tempStyle = getRelativeStyle(tempDiff, tempStats, false); // Lower distance to target temp is better

                const flightRaw = m.flight_price_raw || m.flight_price_huf || null;
                const flightStyle = getRelativeStyle(flightRaw, flightStats, false); // Lower flight price is better

                const safetyRaw = m.safety_raw ?? m.safety ?? null;
                const safetyStyle = getRelativeStyle(safetyRaw, safetyStats, true); // Higher safety is better

                const costRaw = m.daily_cost_raw_huf || ((m.daily_cost_raw || 35) * 400);
                const costStyle = getRelativeStyle(costRaw, costStats, false); // Lower daily cost is better

                return `
                    <div class="planner-dest-card" style="background: var(--bg-surface); border: 1.5px solid var(--border-subtle); border-radius: var(--radius-lg); overflow: hidden; box-shadow: var(--shadow-sm); display: flex; flex-direction: column; transition: all 0.2s ease;">
                        
                        <!-- KÉP ÉS OVERLAY SÁVOK -->
                        <div style="position: relative; height: 180px; overflow: hidden; background: var(--bg-surface-subtle);">
                            <img src="${dest.image || 'https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=600&q=80'}" alt="${dest.name}" style="width: 100%; height: 100%; object-fit: cover;" loading="lazy" onerror="this.src='https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=600&q=80'">
                            <div style="position: absolute; inset: 0; background: linear-gradient(to top, rgba(15, 23, 42, 0.75) 0%, transparent 60%);"></div>
                            
                            <!-- RANG ÉS PONTSZÁM -->
                            <div style="position: absolute; top: 12px; left: 12px; display: flex; gap: 8px;">
                                <span style="background: rgba(15, 23, 42, 0.75); color: #fff; font-weight: 800; font-size: 12px; padding: 4px 10px; border-radius: 20px; backdrop-filter: blur(6px); border: 1px solid rgba(255, 255, 255, 0.15);">
                                    #${dest.rank || (idx + 1)} Választás
                                </span>
                            </div>

                            <div style="position: absolute; top: 12px; right: 12px;">
                                <span style="background: var(--primary); color: #fff; font-weight: 800; font-size: 13px; padding: 4px 10px; border-radius: 20px; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.4); font-family: var(--font-mono);">
                                    ★ ${dest.score || 85} pont
                                </span>
                            </div>

                            <!-- VÁROS NÉV ÉS ORSZÁG -->
                            <div style="position: absolute; bottom: 12px; left: 16px; right: 16px; color: #fff;">
                                <h3 style="font-size: 20px; font-weight: 800; margin: 0; text-shadow: 0 2px 4px rgba(0,0,0,0.5);">${dest.name}</h3>
                                <div style="font-size: 12.5px; opacity: 0.9; text-shadow: 0 1px 2px rgba(0,0,0,0.5); font-weight: 500;">${dest.country} • ${dest.region || 'Európa'}</div>
                            </div>
                        </div>

                        <!-- TARTALOM & METRIKÁK -->
                        <div style="padding: 16px; flex: 1; display: flex; flex-direction: column;">
                            
                            <!-- RELATÍV PILL METRIKÁK -->
                            <div style="display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 14px;">
                                <span style="${pillStyle(tempStyle)}" title="Várható nappali csúcshőmérséklet (Cél: ${targetTemp}°C)">
                                    <span class="material-symbols-outlined" style="font-size: 14px;">thermostat</span>
                                    ${m.temp_formatted ? m.temp_formatted.split('/')[0].trim() : `${tempRaw || 22}°C`}
                                </span>
                                <span style="${pillStyle(flightStyle)}" title="Becsült retúr repülőjegy ára 1 főre">
                                    <span class="material-symbols-outlined" style="font-size: 14px;">flight</span>
                                    ${m.flight_price_per_person_formatted || '~45 000 Ft / fő'}
                                </span>
                                <span style="${pillStyle(safetyStyle)}" title="Numbeo Közbiztonsági Index (0-100)">
                                    <span class="material-symbols-outlined" style="font-size: 14px;">shield</span>
                                    Biztonság: ${Math.round(m.safety_raw || 65)}/100
                                </span>
                                <span style="${pillStyle(costStyle)}" title="Helyi megélhetési és napi költési költség / fő">
                                    <span class="material-symbols-outlined" style="font-size: 14px;">wallet</span>
                                    ${m.daily_cost_formatted || '~25 000 Ft / nap'}
                                </span>
                                ${dest.subscores?.experience !== undefined ? `
                                <span style="background: rgba(37, 99, 235, 0.08); color: var(--primary); border: 1px solid rgba(37, 99, 235, 0.25); padding: 5px 11px; border-radius: 8px; display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 700;" title="Személyre szabott élmény-illeszkedési index">
                                    <span class="material-symbols-outlined" style="font-size: 14px;">attractions</span>
                                    Élmény: ${Math.round(dest.subscores.experience * 100)}/100
                                </span>
                                ` : ''}
                                ${(dest.winter_badge || m.winter_badge) ? (() => {
                                    const wBadge = dest.winter_badge || m.winter_badge;
                                    const wAppeal = dest.winter_appeal || m.winter_appeal;
                                    const badgeStyle = wAppeal === 'high'
                                        ? 'background: rgba(14, 165, 233, 0.12); color: #0284c7; border: 1px solid rgba(14, 165, 233, 0.3);'
                                        : (wAppeal === 'low_seasonal'
                                            ? 'background: rgba(245, 158, 11, 0.12); color: #b45309; border: 1px solid rgba(245, 158, 11, 0.3);'
                                            : 'background: var(--bg-surface-subtle); color: var(--text-secondary); border: 1px solid var(--border-subtle);');
                                    return `<span style="${badgeStyle} padding: 5px 11px; border-radius: 999px; display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 700;" title="Szezonális téli értékelés">${wBadge}</span>`;
                                })() : ''}
                            </div>

                            <!-- EXPERIENCE HIGHLIGHTS & VIBE BLOCK -->
                            ${dest.experience_profile ? `
                            <div style="background: rgba(37, 99, 235, 0.04); border: 1px solid rgba(37, 99, 235, 0.16); border-radius: 12px; padding: 12px 14px; margin-bottom: 16px;">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                                    <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--primary); display: flex; align-items: center; gap: 5px;">
                                        <span class="material-symbols-outlined" style="font-size: 15px;">explore</span>
                                        <span>Élmények & Karakter</span>
                                    </span>
                                    <span style="font-size: 11.5px; font-weight: 800; font-family: var(--font-mono); color: var(--primary); background: var(--accent-glow); padding: 2px 8px; border-radius: 6px;">
                                        ${dest.experience_profile.total_experiences || dest.experience_profile.experience_vector?.total_entities || 20}+ élmény
                                    </span>
                                </div>
                                ${dest.experience_profile.experience_vector?.top_dimensions && dest.experience_profile.experience_vector.top_dimensions.length > 0 ? `
                                <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px;">
                                    ${dest.experience_profile.experience_vector.top_dimensions.map(dim => {
                                        const dimLabels = { culture: '🏛️ Kultúra', nature: '🌿 Természet', romance: '🍷 Romantika', food: '🍽️ Gasztronómia', beach: '🏖️ Strand', nightlife: '🍸 Éjszakai élet', adventure: '🧗 Kaland', authenticity: '🏺 Helyi élet' };
                                        return `<span style="font-size: 11px; font-weight: 700; background: var(--bg-surface); border: 1px solid var(--border-subtle); padding: 2px 7px; border-radius: 6px; color: var(--text-secondary);">${dimLabels[dim] || dim}</span>`;
                                    }).join('')}
                                </div>
                                ` : ''}
                                ${dest.experience_profile.top_experiences_summary && dest.experience_profile.top_experiences_summary.length > 0 ? `
                                <div style="font-size: 11.5px; color: var(--text-secondary); line-height: 1.45;">
                                    <strong style="color: var(--text-main);">Kiemelt látnivalók:</strong> ${dest.experience_profile.top_experiences_summary.slice(0, 3).map(h => h.canonical_name || h.name).join(' · ')}
                                </div>
                                ` : ''}
                            </div>
                            ` : ''}

                            <!-- LIVE EVENT INTELLIGENCE BLOCK -->
                            ${(dest.top_events && dest.top_events.length > 0) || dest.event_count > 0 ? `
                            <div style="background: rgba(16, 185, 129, 0.04); border: 1px solid rgba(16, 185, 129, 0.2); border-radius: 12px; padding: 12px 14px; margin-bottom: 16px;">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 6px;">
                                    <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #059669; display: flex; align-items: center; gap: 5px;">
                                        <span class="material-symbols-outlined" style="font-size: 15px;">celebration</span>
                                        <span>Élő Programok (${dest.event_count || dest.top_events.length} db)</span>
                                    </span>
                                    ${dest.event_pricing?.min_program_cost_eur !== undefined && dest.event_pricing.min_program_cost_eur !== null ? `
                                        <span style="font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 6px; ${dest.event_pricing.is_estimated ? 'background: rgba(234, 179, 8, 0.15); color: #b45309; border: 1px solid rgba(234, 179, 8, 0.35);' : 'background: rgba(16, 185, 129, 0.15); color: #059669; border: 1px solid rgba(16, 185, 129, 0.35);'}">
                                            ${dest.event_pricing.is_estimated ? '[Becsült]' : '[Valós ár]'} Min: ${dest.event_pricing.min_program_cost_eur} EUR
                                        </span>
                                    ` : ''}
                                </div>
                                ${dest.top_events && dest.top_events.length > 0 ? `
                                <div style="display: flex; flex-direction: column; gap: 5px;">
                                    ${dest.top_events.slice(0, 2).map(ev => `
                                        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; padding: 4px 6px; background: var(--bg-surface); border-radius: 6px; border: 1px solid var(--border-subtle);">
                                            <span style="font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px;" title="${ev.title}">${ev.title}</span>
                                            <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                                                ${ev.price_min ? `<span style="font-weight: 700;">${ev.price_min} ${ev.currency || 'EUR'} <span style="font-size: 9px; color: #059669; font-weight: 700;">[Valós ár]</span></span>` : '<span style="font-size: 9px; color: #b45309; font-weight: 700;">[Becsült]</span>'}
                                                <a href="${ev.source_url}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: none; font-weight: 700;">${ev.source} ↗</a>
                                            </div>
                                        </div>
                                    `).join('')}
                                </div>
                                ` : ''}
                            </div>
                            ` : ''}
                        </div>

                        <!-- CTA BUTTON -->
                        <div style="padding: 0 16px 16px 16px;">
                            <button type="button" class="btn btn-primary" onclick="Wizard.selectDestination(${idx})" style="width: 100%; padding: 12px 16px; font-size: 13.5px; font-weight: 600; display: flex; justify-content: space-between; align-items: center; border-radius: var(--radius-md);">
                                <span>${dest.name} — Járatok keresése</span>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                                    <line x1="5" y1="12" x2="19" y2="12"></line>
                                    <polyline points="12 5 19 12 12 19"></polyline>
                                </svg>
                            </button>
                        </div>
                    </div>
                `;
            }).join('');
        },


        async selectDestination(index) {
            const state = window.PlannerState;
            if (!state) return;
            const dest = state.destinations[index];
            if (!dest) return;

            state.selectedDest = dest;
            state.flights = [];
            state.selectedFlight = null;
            state.stays = [];
            state.selectedStay = null;
            state.syncToUrlAndStorage?.();

            const cityClean = (dest.city || dest.name || '').toUpperCase().replace(/\s+/g, '_');
            const countryCode = (dest.country ? dest.country.slice(0, 2) : 'EU').toUpperCase();
            const destId = dest.id || dest.dest_id || `${cityClean}_${countryCode}`;

            if (window.TripCart) {
                window.TripCart.setDestination({
                    id: destId,
                    dest_id: destId,
                    name: dest.name,
                    city: dest.city || dest.name,
                    country: dest.country,
                    region: dest.region,
                    rank: dest.rank,
                    score: dest.score,
                    duration: state.intake.duration,
                    adults: state.intake.adults,
                    children: state.intake.children,
                    origin: state.intake.origin,
                    daily_cost_eur: dest.metrics?.daily_cost_raw || 35.0,
                    flight_price_huf: dest.metrics?.flight_price_raw || 45000,
                    numbeo: dest.metrics?.numbeo_breakdown || {}
                });
            }

            if (window.PlannerFlights) {
                await window.PlannerFlights.triggerFlightSearch(dest);
            }
        },

        recalculateDestinations() {
            const state = window.PlannerState;
            if (!state) return;
            const tempInput = document.getElementById('mod_temp');
            const safetyInput = document.getElementById('mod_safety');
            if (tempInput) state.intake.target_temp = parseFloat(tempInput.value) || 24.0;
            if (safetyInput) state.intake.min_safety = parseInt(safetyInput.value, 10) || 50;
            this.startPlanning();
        }
    };

    window.PlannerDestinations = PlannerDestinations;
})();
