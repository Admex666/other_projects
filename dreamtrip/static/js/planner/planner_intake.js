/**
 * Optivoya — Master Planner Intake & Preferences Module
 * Handles origin autocomplete, date mode tabs, intake duration, steppers and Decision DNA card.
 */

(function () {
    const MONTH_NAMES = [
        "Január", "Február", "Március", "Április", "Május", "Június",
        "Július", "Augusztus", "Szeptember", "Október", "November", "December"
    ];

    const PlannerIntake = {
        setOrigin(city) {
            const inp = document.getElementById('origin');
            if (inp) inp.value = city;
            document.querySelectorAll('.quick-pill').forEach(el => {
                if (el.innerText.includes(city.split(' ')[0])) {
                    el.classList.add('active');
                } else {
                    el.classList.remove('active');
                }
            });
            if (window.PlannerState) window.PlannerState.intake.origin = city;
        },

        switchDateMode(mode) {
            if (window.PlannerState) {
                window.PlannerState.date_mode = mode;
                window.PlannerState.intake.date_mode = mode;
            }
            const modes = ['exact', 'interval'];
            modes.forEach(m => {
                const btn = document.getElementById(`tab_mode_${m}`);
                const pnl = document.getElementById(`panel_mode_${m}`);
                const isActive = (m === mode);
                if (btn) {
                    btn.classList.toggle('active', isActive);
                    if (isActive) {
                        btn.style.background = 'var(--bg-surface)';
                        btn.style.color = 'var(--primary)';
                        btn.style.border = '1.5px solid var(--primary)';
                        btn.style.boxShadow = '0 2px 10px var(--accent-glow)';
                    } else {
                        btn.style.background = 'transparent';
                        btn.style.color = 'var(--text-muted)';
                        btn.style.border = '1.5px solid transparent';
                        btn.style.boxShadow = 'none';
                    }
                }
                if (pnl) {
                    pnl.style.display = isActive ? 'block' : 'none';
                }
            });
        },

        onDurationSliderChange(val) {
            const numVal = parseInt(val, 10) || 7;
            const num = document.getElementById('month_duration_input');
            const disp = document.getElementById('month_duration_display');
            const badge = document.getElementById('month_duration_badge');
            const sl = document.getElementById('month_duration_slider');
            if (sl) sl.value = numVal;
            if (num) num.value = numVal;
            if (disp) disp.innerText = `${numVal} nap`;
            if (badge) badge.innerText = `${numVal} napos utazás`;
            if (window.PlannerState) window.PlannerState.intake.duration = numVal;
        },

        initYearAndMonthPickers() {
            const yearSelect = document.getElementById('intake_year');
            const monthSelect = document.getElementById('intake_month');
            if (!yearSelect || !monthSelect) return;

            const now = new Date();
            const currentYear = now.getFullYear();
            const currentMonth = now.getMonth() + 1;

            yearSelect.innerHTML = '';
            for (let y = currentYear; y <= currentYear + 2; y++) {
                const opt = document.createElement('option');
                opt.value = y;
                opt.innerText = y;
                if (y === currentYear) opt.selected = true;
                yearSelect.appendChild(opt);
            }

            this.updateMonthDropdown(currentYear, currentMonth);
        },

        updateMonthDropdown(selectedYear, preferredMonth = null) {
            const monthSelect = document.getElementById('intake_month');
            if (!monthSelect) return;

            const now = new Date();
            const currentYear = now.getFullYear();
            const currentMonth = now.getMonth() + 1;
            const currentDay = now.getDate();

            const isCurrentYear = (parseInt(selectedYear, 10) === currentYear);
            const effectiveMinMonth = (isCurrentYear && currentDay >= 24) ? Math.min(12, currentMonth + 1) : currentMonth;
            const minMonth = isCurrentYear ? effectiveMinMonth : 1;

            const prevVal = preferredMonth !== null ? parseInt(preferredMonth, 10) : parseInt(monthSelect.value, 10);

            monthSelect.innerHTML = '';
            for (let m = minMonth; m <= 12; m++) {
                const opt = document.createElement('option');
                opt.value = m;
                opt.innerText = MONTH_NAMES[m - 1];
                monthSelect.appendChild(opt);
            }

            if (prevVal && prevVal >= minMonth && prevVal <= 12) {
                monthSelect.value = prevVal;
            } else {
                monthSelect.value = minMonth;
            }

            if (window.PlannerState) {
                window.PlannerState.intake.year = parseInt(selectedYear, 10);
                window.PlannerState.intake.month = String(monthSelect.value);
            }
        },

        onYearChange(year) {
            this.updateMonthDropdown(year);
        },

        onMonthChange(month) {
            if (window.PlannerState) window.PlannerState.intake.month = String(month);
        },

        applyExactPreset(daysFromNow, durationDays, btn) {
            const validDays = Math.max(0, parseInt(daysFromNow, 10) || 0);
            const validDur = Math.max(1, parseInt(durationDays, 10) || 7);
            if (window.PlannerState && window.PlannerState.exact_fp) {
                window.PlannerState.exact_fp.applyPreset(validDays, validDur);
            } else {
                const s = new Date();
                s.setHours(0, 0, 0, 0);
                s.setDate(s.getDate() + validDays);
                const e = new Date(s);
                e.setDate(s.getDate() + validDur);
                const formatIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                const outInp = document.getElementById('exact_out_date');
                const inInp = document.getElementById('exact_in_date');
                if (outInp) outInp.value = formatIso(s);
                if (inInp) inInp.value = formatIso(e);
                const pLabel = document.getElementById('exact_date_primary');
                if (pLabel) {
                    const months = ['jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'];
                    pLabel.innerText = `${months[s.getMonth()]} ${s.getDate()}. — ${months[e.getMonth()]} ${e.getDate()}.`;
                }
            }
            document.querySelectorAll('#panel_mode_exact .preset-pill').forEach(p => p.classList.remove('active'));
            if (btn) btn.classList.add('active');
        },

        toggleDeparturePref(checked) {
            const box = document.getElementById('departure_time_box');
            if (box) box.style.display = checked ? 'block' : 'none';
            if (window.PlannerState) window.PlannerState.intake.has_departure_pref = checked;
        },

        onDepHourChange(val) {
            const hour = parseInt(val, 10) || 0;
            const badge = document.getElementById('dep_hour_badge');
            let label = `${String(hour).padStart(2, '0')}:00`;
            if (hour === 0) label += ' (Éjfél / Kora hajnal)';
            else if (hour > 0 && hour < 6) label += ' (Hajnal)';
            else if (hour >= 6 && hour < 12) label += ' (Reggel / Délelőtt)';
            else if (hour >= 12 && hour < 18) label += ' (Délután)';
            else label += ' (Este / Éjjel)';
            if (badge) badge.innerText = label;
            if (window.PlannerState) window.PlannerState.intake.departure_hour = hour;
        },

        setMaxDuration(hours) {
            const input = document.getElementById('intake_max_flight_duration');
            const disp = document.getElementById('intake_max_flight_duration_display');
            if (input) input.value = hours;
            if (disp) disp.innerText = hours === 0 ? 'Korlátlan' : `${hours} óra`;
            document.querySelectorAll('.quick-pill').forEach(el => {
                if (hours === 0 && el.innerText === 'Korlátlan') el.classList.add('active');
                else if (el.innerText.includes(`${hours}ó`)) el.classList.add('active');
                else if (el.innerText.includes('ó') || el.innerText === 'Korlátlan') el.classList.remove('active');
            });
            if (window.PlannerState) window.PlannerState.intake.max_flight_duration_h = hours;
        },

        onRatingChange(val) {
            const r = parseFloat(val) || 0;
            const badge = document.getElementById('hotel_rating_badge');
            let txt = `${r.toFixed(1)}+`;
            if (r >= 8.5) txt += ' Kiváló';
            else if (r >= 8.0) txt += ' Nagyon jó';
            else if (r >= 7.0) txt += ' Jó';
            else txt += ' Bármilyen';
            if (badge) badge.innerText = txt;
        },

        toggleExperienceTag(cat, el) {
            const state = window.PlannerState;
            if (!state) return;
            if (!state.intake.experience_preferences) {
                state.intake.experience_preferences = {};
            }
            const current = state.intake.experience_preferences[cat] || 25;
            const isHigh = current >= 70;
            const newVal = isHigh ? 20 : 85;
            state.intake.experience_preferences[cat] = newVal;
            if (el) {
                if (newVal >= 70) el.classList.add('active');
                else el.classList.remove('active');
            }
            this.updateDecisionDNACard();
        },

        toggleFlightDay(direction, day, el) {
            const state = window.PlannerState;
            if (!state) return;
            const key = direction === 'out' ? 'preferred_out_days' : 'preferred_in_days';
            if (!state.intake[key]) state.intake[key] = [];
            const idx = state.intake[key].indexOf(day);
            if (idx > -1) {
                state.intake[key].splice(idx, 1);
                if (el) el.classList.remove('active');
            } else {
                state.intake[key].push(day);
                if (el) el.classList.add('active');
            }
        },

        updateDecisionDNACard() {
            const unconf = document.getElementById('dna_unconfigured_view');
            const conf = document.getElementById('dna_configured_view');
            const mainCtaBtn = document.getElementById('btn_main_step0_cta');
            const mainCtaIcon = document.getElementById('btn_main_step0_cta_icon');
            const mainCtaLabel = document.getElementById('btn_main_step0_cta_label');
            const mainCtaSubtext = document.getElementById('btn_main_step0_cta_subtext');
            const state = window.PlannerState;
            if (!state) return;

            if (state.criteria_completed) {
                if (unconf) unconf.style.display = 'none';
                if (conf) conf.style.display = 'block';

                const ahpEl = document.getElementById('dna_card_ahp_summary');
                if (ahpEl && state.intake.ahp_weights) {
                    const w = state.intake.ahp_weights;
                    const expNames = {
                        gastronomy: "Gasztronómia",
                        culture: "Kultúra",
                        authenticity: "Autentikusság",
                        beach: "Tengerpart",
                        nature: "Természet",
                        relaxation: "Pihenés",
                        nightlife: "Éjszakai élet",
                        adventure: "Kaland"
                    };
                    const activeExp = Object.entries(state.intake.experience_preferences || {})
                        .filter(([k, v]) => v >= 60)
                        .map(([k, v]) => expNames[k] || k);
                    const expTagsStr = activeExp.length > 0 ? `<div style="font-size: 11px; color: var(--text-muted); font-weight: 600; margin-top: 3px;">Fókusz: ${activeExp.join(', ')}</div>` : '';
                    ahpEl.innerHTML = `Költség: ${w.total_cost}% · Klíma: ${w.weather}% · Biztonság: ${w.safety}% · Élmények: ${w.experience || 25}%${expTagsStr}`;
                }

                const promEl = document.getElementById('dna_card_prom_summary');
                if (promEl && state.intake.promethee_params) {
                    const pPrice = state.intake.promethee_params.price;
                    const pDur = state.intake.promethee_params.duration;
                    const qPStr = pPrice.type === 5 ? `≤${(pPrice.q / 1000)}k Ft közömbös` : `Lineáris`;
                    const qDStr = pDur.type === 5 ? `≤${Math.round(pDur.q * 60)}p tűrés` : `Lineáris`;
                    const wf = state.intake.flight_ahp_weights;
                    const fwStr = wf
                        ? `<div style="font-size: 11px; color: var(--text-muted); font-weight: 600; margin-top: 3px;">Ár: ${wf.price ?? 0}% · Menetidő: ${wf.duration ?? 0}% · Átszállás: ${wf.stops ?? 0}%${wf.schedule !== undefined ? ` · Időpont: ${wf.schedule}%` : ''}</div>`
                        : '';
                    promEl.innerHTML = `Ár: ${qPStr} · Menetidő: ${qDStr}${fwStr}`;
                }

                const stayEl = document.getElementById('dna_card_stay_summary');
                if (stayEl) {
                    const stars = state.intake.hotel_min_stars ? `${state.intake.hotel_min_stars}★+` : 'Bármilyen kategória';
                    const rating = `${state.intake.hotel_min_rating}+ Értékelés`;
                    const bf = state.intake.breakfast ? '· ☕ Reggelivel' : '';
                    stayEl.innerHTML = `${stars} · ${rating} ${bf}`;
                }

                if (mainCtaIcon) mainCtaIcon.innerText = 'travel_explore';
                if (mainCtaLabel) mainCtaLabel.innerText = 'Célállomások Keresése & Tervezés Indítása →';
                if (mainCtaSubtext) mainCtaSubtext.innerText = 'A rendszer az egyéni szempontjaid alapján rangsorolja a legmegfelelőbb európai úti célokat.';
            } else {
                if (unconf) unconf.style.display = 'flex';
                if (conf) conf.style.display = 'none';

                if (mainCtaIcon) mainCtaIcon.innerText = 'tune';
                if (mainCtaLabel) mainCtaLabel.innerText = 'Saját szempontok beállítása (A kereséshez kötelező) →';
                if (mainCtaSubtext) mainCtaSubtext.innerText = 'Kattints a gombra a prioritásaid rögzítéséhez, hogy a rendszer a te igényeidre szabhassa a javaslatokat!';
            }
        },

        openDecisionDNA() {
            if (!window.DecisionDNAWizard) {
                console.error("[PlannerIntake] DecisionDNAWizard is not loaded!");
                return;
            }
            if (!window.PlannerState) {
                console.error("[PlannerIntake] PlannerState is not loaded!");
                return;
            }
            const state = window.PlannerState;
            try {
                const wizard = new window.DecisionDNAWizard({
                    initialIntake: state.intake,
                    onSave: function (savedDNA) {
                        if (savedDNA.ahp_weights) state.intake.ahp_weights = savedDNA.ahp_weights;
                        if (savedDNA.flight_ahp_weights) {
                            state.intake.flight_ahp_weights = savedDNA.flight_ahp_weights;
                            const fw = savedDNA.flight_ahp_weights;
                            state.intake.flight_weights = {
                                price: fw.price ?? 35,
                                duration: fw.duration ?? 25,
                                stops: fw.stops ?? 20,
                                schedule: fw.schedule ?? 20,
                                stay: state.intake.flight_weights?.stay ?? 10
                            };
                            const weightInputMap = {
                                mod_fw_price: state.intake.flight_weights.price,
                                mod_fw_duration: state.intake.flight_weights.duration,
                                mod_fw_stops: state.intake.flight_weights.stops,
                                mod_fw_schedule: state.intake.flight_weights.schedule
                            };
                            Object.entries(weightInputMap).forEach(([id, val]) => {
                                const el = document.getElementById(id);
                                if (el) el.value = val;
                            });
                        }
                        if (savedDNA.flight_schedule) {
                            const fs = savedDNA.flight_schedule;
                            if (fs.preferred_out_time) state.intake.preferred_out_time = fs.preferred_out_time;
                            if (fs.preferred_in_time) state.intake.preferred_in_time = fs.preferred_in_time;
                            if (fs.out_time_min) state.intake.out_time_min = fs.out_time_min;
                            if (fs.out_time_max) state.intake.out_time_max = fs.out_time_max;
                            if (fs.in_time_min) state.intake.in_time_min = fs.in_time_min;
                            if (fs.in_time_max) state.intake.in_time_max = fs.in_time_max;

                            const scheduleInputMap = {
                                mod_flight_out_time: state.intake.preferred_out_time,
                                mod_flight_in_time: state.intake.preferred_in_time,
                                mod_out_time_min: state.intake.out_time_min,
                                mod_out_time_max: state.intake.out_time_max,
                                mod_in_time_min: state.intake.in_time_min,
                                mod_in_time_max: state.intake.in_time_max
                            };
                            Object.entries(scheduleInputMap).forEach(([id, val]) => {
                                const el = document.getElementById(id);
                                if (el && val) el.value = val;
                            });
                        }
                        window.PlannerFlights?.updateFlightWeightLabels?.();
                        if (savedDNA.stay_ahp_weights) state.intake.stay_ahp_weights = savedDNA.stay_ahp_weights;
                        if (savedDNA.promethee_params) {
                            state.intake.promethee_params = savedDNA.promethee_params;
                            if (savedDNA.promethee_params.direct_only !== undefined) {
                                state.intake.flight_direct_only = Boolean(savedDNA.promethee_params.direct_only);
                                state.intake.flight_max_stops = state.intake.flight_direct_only ? 0 : 1;
                                const cb = document.getElementById('mod_direct_only');
                                if (cb) cb.checked = state.intake.flight_direct_only;
                            }
                        }
                        if (savedDNA.dest_promethee) state.intake.dest_promethee = savedDNA.dest_promethee;
                        if (savedDNA.stay_promethee) state.intake.stay_promethee = savedDNA.stay_promethee;
                        if (savedDNA.stay) {
                            state.intake.hotel_min_stars = savedDNA.stay.hotel_min_stars;
                            state.intake.hotel_min_rating = savedDNA.stay.hotel_min_rating;
                            state.intake.breakfast = savedDNA.stay.breakfast;
                            state.intake.hotel_types = savedDNA.stay.hotel_types;
                            state.intake.amenities = savedDNA.stay.amenities;
                        }
                        state.criteria_completed = true;
                        PlannerIntake.updateDecisionDNACard();

                        if (window.TripCart) {
                            window.TripCart.showToast("Döntési DNS élesítve! Célállomások betöltése...", "🧬");
                        }

                        // Invariant: Changing DNA triggers a fresh destination search and clears downstream selections
                        window.PlannerDestinations.startPlanning();
                    }
                });
                wizard.show();
            } catch (e) {
                console.error("[PlannerIntake] Exception inside openDecisionDNA:", e);
            }
        }
    };

    window.PlannerIntake = PlannerIntake;
})();
