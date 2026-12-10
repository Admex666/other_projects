/* Optivoya V3 — 3-Step Progressive Workspace Controller */
(function () {
  "use strict";

  const VIBE_PRESETS = {
    warm: { cost: 60, weather: 120, experience: 70, comfort: 50, targetTemp: 22 },
    balanced: { cost: 100, weather: 60, experience: 80, comfort: 40, targetTemp: 18 },
    cheap: { cost: 140, weather: 30, experience: 50, comfort: 20, targetTemp: 15 },
    city: { cost: 70, weather: 40, experience: 130, comfort: 60, targetTemp: 16 },
  };

  function defaultFutureDate(daysOffset) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    return d.toISOString().slice(0, 10);
  }

  const state = {
    step: 1,
    dummyMode: false,
    origin: "Budapest (BUD)",
    adults: 2,
    cabinBags: 2,
    minStay: 4,
    maxStay: 6,
    outFrom: defaultFutureDate(21),
    outTo: defaultFutureDate(23),
    inFrom: defaultFutureDate(25),
    inTo: defaultFutureDate(28),
    weightsRaw: { cost: 100, weather: 60, experience: 80, comfort: 40 },
    weightsNorm: { cost: 0.357, weather: 0.214, experience: 0.286, comfort: 0.143 },
    targetTemp: 18,
    sigmaCold: 4.5,
    sigmaHot: 7.5,
    directOnly: false,
    maxBudgetPerPerson: 220000,
    wtpHour: 8000,
    wtpKm: 4000,
    preferPublicTransit: true,
    outTimeMin: "06:00",
    outTimeMax: "22:00",
    inTimeMin: "08:00",
    inTimeMax: "23:59",
    dayStart: "09:00",
    dayEnd: "20:30",

    destinations: [],
    selectedDest: null,
    flights: [],
    selectedFlightIdx: 0,
    stays: [],
    selectedStayIdx: 0,
    liveEvents: [],
    evergreenPois: [],
    selectedEventIds: new Set(),
    selectedPoiIds: new Set(),
    doorToDoorPlan: null,
    pollTimer: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function formatHuf(val) {
    const n = Math.round(Number(val) || 0);
    return n.toLocaleString("hu-HU") + " Ft";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 3200);
  }

  /* ==================== URL STATE SYNC ==================== */
  function syncUrlState() {
    try {
      const p = new URLSearchParams();
      p.set("step", String(state.step));
      p.set("origin", state.origin);
      p.set("out_from", state.outFrom);
      p.set("out_to", state.outTo);
      p.set("in_from", state.inFrom);
      p.set("in_to", state.inTo);
      p.set("adults", String(state.adults));
      p.set("bags", String(state.cabinBags));
      p.set("w_cost", String(state.weightsRaw.cost));
      p.set("w_weather", String(state.weightsRaw.weather));
      p.set("w_exp", String(state.weightsRaw.experience));
      p.set("w_comf", String(state.weightsRaw.comfort));
      p.set("temp", String(state.targetTemp));
      p.set("direct", state.directOnly ? "1" : "0");
      p.set("budget", String(state.maxBudgetPerPerson));
      if (state.dummyMode) p.set("dummy", "1");
      if (state.selectedDest) {
        p.set("dest", state.selectedDest.city || state.selectedDest.name || "");
      }
      history.replaceState(null, "", "?" + p.toString());
    } catch (_) {
      /* ignore in restricted contexts */
    }
  }

  function hydrateFromUrl() {
    try {
      const p = new URLSearchParams(window.location.search);
      if (p.has("origin")) state.origin = p.get("origin");
      if (p.has("out_from")) state.outFrom = p.get("out_from");
      if (p.has("out_to")) state.outTo = p.get("out_to");
      if (p.has("in_from")) state.inFrom = p.get("in_from");
      if (p.has("in_to")) state.inTo = p.get("in_to");
      if (p.has("adults")) state.adults = Math.max(1, parseInt(p.get("adults"), 10) || 2);
      if (p.has("bags")) state.cabinBags = Math.max(0, parseInt(p.get("bags"), 10) || 0);
      if (p.has("w_cost")) state.weightsRaw.cost = Math.max(0, Number(p.get("w_cost")) || 0);
      if (p.has("w_weather")) state.weightsRaw.weather = Math.max(0, Number(p.get("w_weather")) || 0);
      if (p.has("w_exp")) state.weightsRaw.experience = Math.max(0, Number(p.get("w_exp")) || 0);
      if (p.has("w_comf")) state.weightsRaw.comfort = Math.max(0, Number(p.get("w_comf")) || 0);
      if (p.has("temp")) state.targetTemp = Number(p.get("temp")) || 18;
      if (p.has("direct")) state.directOnly = p.get("direct") === "1";
      if (p.has("budget")) state.maxBudgetPerPerson = Number(p.get("budget")) || 220000;
      if (p.get("dummy") === "1") state.dummyMode = true;
    } catch (_) {
      /* ignore */
    }
  }

  function applyStateToInputs() {
    if ($("origin-select")) $("origin-select").value = state.origin;
    if ($("out-from-input")) $("out-from-input").value = state.outFrom;
    if ($("out-to-input")) $("out-to-input").value = state.outTo;
    if ($("in-from-input")) $("in-from-input").value = state.inFrom;
    if ($("in-to-input")) $("in-to-input").value = state.inTo;
    if ($("min-stay-input")) $("min-stay-input").value = state.minStay;
    if ($("max-stay-input")) $("max-stay-input").value = state.maxStay;
    if ($("cabin-bags-input")) $("cabin-bags-input").value = state.cabinBags;
    if ($("w-cost")) $("w-cost").value = state.weightsRaw.cost;
    if ($("w-weather")) $("w-weather").value = state.weightsRaw.weather;
    if ($("w-experience")) $("w-experience").value = state.weightsRaw.experience;
    if ($("w-comfort")) $("w-comfort").value = state.weightsRaw.comfort;
    if ($("target-temp-input")) $("target-temp-input").value = state.targetTemp;
    if ($("sigma-cold-input")) $("sigma-cold-input").value = state.sigmaCold;
    if ($("sigma-hot-input")) $("sigma-hot-input").value = state.sigmaHot;
    if ($("direct-only-step1")) $("direct-only-step1").checked = state.directOnly;
    if ($("direct-only-step2")) $("direct-only-step2").checked = state.directOnly;
    if ($("budget-slider")) $("budget-slider").value = state.maxBudgetPerPerson;
    if ($("budget-display")) $("budget-display").textContent = formatHuf(state.maxBudgetPerPerson);
    if ($("dummy-mode-toggle")) $("dummy-mode-toggle").checked = state.dummyMode;

    document.querySelectorAll(".seg-btn[data-adults]").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.adults) === state.adults);
    });
    updateNormalizedWeights();
  }

  /* ==================== STEP 1 CONTROLS ==================== */
  window.syncFromInputs = function () {
    if ($("origin-select")) state.origin = $("origin-select").value;
    if ($("out-from-input")) state.outFrom = $("out-from-input").value;
    if ($("out-to-input")) state.outTo = $("out-to-input").value;
    if ($("in-from-input")) state.inFrom = $("in-from-input").value;
    if ($("in-to-input")) state.inTo = $("in-to-input").value;
    if ($("min-stay-input")) state.minStay = Math.max(1, parseInt($("min-stay-input").value, 10) || 4);
    if ($("max-stay-input")) state.maxStay = Math.max(state.minStay, parseInt($("max-stay-input").value, 10) || 6);
    if ($("cabin-bags-input")) state.cabinBags = Math.max(0, parseInt($("cabin-bags-input").value, 10) || 0);
    if ($("target-temp-input")) state.targetTemp = Number($("target-temp-input").value) || 18;
    if ($("sigma-cold-input")) state.sigmaCold = Number($("sigma-cold-input").value) || 4.5;
    if ($("sigma-hot-input")) state.sigmaHot = Number($("sigma-hot-input").value) || 7.5;
    if ($("wtp-hour-input")) state.wtpHour = Number($("wtp-hour-input").value) || 8000;
    if ($("wtp-km-input")) state.wtpKm = Number($("wtp-km-input").value) || 4000;
    if ($("prefer-transit-input")) state.preferPublicTransit = Boolean($("prefer-transit-input").checked);
    if ($("out-time-min")) state.outTimeMin = $("out-time-min").value;
    if ($("out-time-max")) state.outTimeMax = $("out-time-max").value;
    if ($("in-time-min")) state.inTimeMin = $("in-time-min").value;
    if ($("in-time-max")) state.inTimeMax = $("in-time-max").value;
    if ($("day-start-input")) state.dayStart = $("day-start-input").value;
    if ($("day-end-input")) state.dayEnd = $("day-end-input").value;
    syncUrlState();
  };

  window.setAdults = function (n) {
    state.adults = n;
    document.querySelectorAll(".seg-btn[data-adults]").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.adults) === n);
    });
    syncUrlState();
  };

  window.syncDummyMode = function (checked) {
    state.dummyMode = Boolean(checked);
    syncUrlState();
    showToast(state.dummyMode ? "Szimulációs mód bekapcsolva" : "Élő API mód bekapcsolva");
  };

  window.syncDirectToggle = function (checked) {
    state.directOnly = Boolean(checked);
    if ($("direct-only-step1")) $("direct-only-step1").checked = state.directOnly;
    if ($("direct-only-step2")) $("direct-only-step2").checked = state.directOnly;
    syncUrlState();
    if (state.step === 2) renderDestinations();
  };

  window.updateBudget = function (val) {
    state.maxBudgetPerPerson = Number(val) || 220000;
    if ($("budget-display")) $("budget-display").textContent = formatHuf(state.maxBudgetPerPerson);
    syncUrlState();
  };

  window.updateNormalizedWeights = function () {
    const c = Math.max(0, Number($("w-cost")?.value ?? state.weightsRaw.cost) || 0);
    const w = Math.max(0, Number($("w-weather")?.value ?? state.weightsRaw.weather) || 0);
    const e = Math.max(0, Number($("w-experience")?.value ?? state.weightsRaw.experience) || 0);
    const f = Math.max(0, Number($("w-comfort")?.value ?? state.weightsRaw.comfort) || 0);
    state.weightsRaw = { cost: c, weather: w, experience: e, comfort: f };

    const sum = c + w + e + f;
    if (sum <= 0) {
      state.weightsNorm = { cost: 0.25, weather: 0.25, experience: 0.25, comfort: 0.25 };
    } else {
      state.weightsNorm = {
        cost: c / sum,
        weather: w / sum,
        experience: e / sum,
        comfort: f / sum,
      };
    }

    if ($("pct-cost")) $("pct-cost").textContent = Math.round(state.weightsNorm.cost * 100) + "%";
    if ($("pct-weather")) $("pct-weather").textContent = Math.round(state.weightsNorm.weather * 100) + "%";
    if ($("pct-experience")) $("pct-experience").textContent = Math.round(state.weightsNorm.experience * 100) + "%";
    if ($("pct-comfort")) $("pct-comfort").textContent = Math.round(state.weightsNorm.comfort * 100) + "%";
    syncUrlState();
  };

  window.applyVibePreset = function (key, btnEl) {
    const preset = VIBE_PRESETS[key];
    if (!preset) return;
    document.querySelectorAll(".vibe-chip").forEach((b) => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");

    if ($("w-cost")) $("w-cost").value = preset.cost;
    if ($("w-weather")) $("w-weather").value = preset.weather;
    if ($("w-experience")) $("w-experience").value = preset.experience;
    if ($("w-comfort")) $("w-comfort").value = preset.comfort;
    if ($("target-temp-input")) $("target-temp-input").value = preset.targetTemp;
    state.targetTemp = preset.targetTemp;
    updateNormalizedWeights();
  };

  window.toggleDrawer = function (id, btn) {
    const el = $(id);
    if (!el) return;
    el.classList.toggle("open");
    if (btn) {
      const ch = btn.querySelector(".chevron");
      if (ch) ch.textContent = el.classList.contains("open") ? "▴" : "▾";
    }
  };

  window.toggleAccordion = function (id) {
    const el = $(id);
    if (el) el.classList.toggle("collapsed");
  };

  /* ==================== NAVIGATION ==================== */
  window.goToStep = function (stepNum) {
    if (stepNum === 3 && !state.selectedDest) {
      showToast("Előbb válassz ki egy célállomást a 2. lépésben.");
      return;
    }
    state.step = stepNum;
    [1, 2, 3].forEach((n) => {
      const sec = $("step-" + n);
      const nav = $("nav-step-" + n);
      if (sec) sec.classList.toggle("active", n === stepNum);
      if (nav) {
        nav.classList.toggle("active", n === stepNum);
        nav.classList.toggle("completed", n < stepNum);
      }
    });
    syncUrlState();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /* ==================== STEP 2: DESTINATIONS ==================== */
  window.launchDestinationSearch = async function () {
    window.syncFromInputs();
    updateNormalizedWeights();
    window.goToStep(2);

    $("step2-context-line").textContent =
      `${state.origin} · ${state.outFrom} – ${state.inTo} (${state.minStay}–${state.maxStay} éj) · ${state.adults} fő · Max keret: ${formatHuf(state.maxBudgetPerPerson)}/fő`;

    const progCard = $("dest-progress-card");
    progCard.classList.add("active");
    $("dest-progress-bar").style.width = "10%";
    $("dest-progress-pct").textContent = "10%";
    $("dest-progress-text").textContent = "Célállomások elemzésének indítása...";
    $("dest-grid").innerHTML = "";

    const payload = {
      origin: state.origin,
      date_mode: "interval",
      out_from: state.outFrom,
      out_to: state.outTo,
      in_from: state.inFrom,
      in_to: state.inTo,
      min_stay: state.minStay,
      max_stay: state.maxStay,
      duration: Math.round((state.minStay + state.maxStay) / 2),
      adults: state.adults,
      children: 0,
      target_temp: state.targetTemp,
      min_safety: 50,
      flight_direct_only: state.directOnly,
      out_time_min: state.outTimeMin,
      out_time_max: state.outTimeMax,
      in_time_min: state.inTimeMin,
      in_time_max: state.inTimeMax,
      weight_total_cost: Math.round(state.weightsNorm.cost * 100),
      weight_weather: Math.round(state.weightsNorm.weather * 100),
      weight_experience: Math.round(state.weightsNorm.experience * 100),
      weight_safety: Math.round(state.weightsNorm.comfort * 100),
      ahp_weights: {
        total_cost: Math.round(state.weightsNorm.cost * 100),
        weather: Math.round(state.weightsNorm.weather * 100),
        experience: Math.round(state.weightsNorm.experience * 100),
        safety: Math.round(state.weightsNorm.comfort * 100),
      },
      logistics_preferences: {
        day_start: state.dayStart,
        day_end: state.dayEnd,
        prefer_public_transit: state.preferPublicTransit,
      },
      dummy_mode: state.dummyMode,
    };

    try {
      const res = await fetch("/api/planner/init-destinations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      pollDestinationsStatus();
    } catch (err) {
      progCard.classList.remove("active");
      $("dest-grid").innerHTML = `<div class="card">Hiba a célállomások indításakor: ${escapeHtml(err.message)}</div>`;
    }
  };

  function pollDestinationsStatus() {
    clearTimeout(state.pollTimer);
    state.pollTimer = setTimeout(async () => {
      try {
        const res = await fetch("/api/planner/destinations-status");
        const data = await res.json();
        const prog = Math.min(100, Number(data.progress) || 0);
        $("dest-progress-bar").style.width = prog + "%";
        $("dest-progress-pct").textContent = prog + "%";
        if (data.status_text) $("dest-progress-text").textContent = data.status_text;

        if (data.status === "done") {
          $("dest-progress-card").classList.remove("active");
          state.destinations = Array.isArray(data.results) ? data.results : [];
          renderDestinations();
        } else if (data.status === "error") {
          $("dest-progress-card").classList.remove("active");
          $("dest-grid").innerHTML = `<div class="card">Hiba történt: ${escapeHtml(data.error || "Ismeretlen hiba")}</div>`;
        } else {
          pollDestinationsStatus();
        }
      } catch (err) {
        $("dest-progress-card").classList.remove("active");
        $("dest-grid").innerHTML = `<div class="card">Hálózati hiba: ${escapeHtml(err.message)}</div>`;
      }
    }, 750);
  }

  function extractDestTemp(d) {
    const raw =
      d?.metrics?.temp_raw ??
      d?.metrics?.temp_avg ??
      d?.metrics?.temp_celsius ??
      d?.avg_temp_c ??
      d?.temp_c ??
      d?.weather?.avg_temp ??
      12;
    return Number(raw);
  }

  function extractDestCostPp(d) {
    const direct = Number(d?.total_cost_per_person_huf || d?.est_total_per_person_huf || 0);
    if (direct > 0) return direct;
    if (d?.metrics?.total_trip_cost_raw) {
      const adults = Math.max(1, Number(d.metrics.adults || state.adults || 1));
      return Math.round(Number(d.metrics.total_trip_cost_raw) / adults);
    }
    return Number(d?.estimated_total_huf || d?.total_price_huf || 0);
  }

  function buildDestReasons(d) {
    if (Array.isArray(d.reasons_pos) && d.reasons_pos.length) return d.reasons_pos.slice(0, 3);
    if (Array.isArray(d.reasons) && d.reasons.length) return d.reasons.slice(0, 3);
    const reasons = [];
    const temp = extractDestTemp(d);
    reasons.push(`Várható átlaghőmérséklet: ${temp.toFixed(1)}°C (cél: ${state.targetTemp}°C)`);
    const flightPrice = d.metrics?.flight_price_raw ?? d.flight_price_huf;
    if (flightPrice) reasons.push(`Repülőjegy ~${formatHuf(flightPrice)}`);
    const safety = d.metrics?.safety_raw ?? d.safety_index;
    if (safety) reasons.push(`Biztonsági index: ${safety}/100`);
    const eventCount = d.event_count ?? d.metrics?.event_count ?? d.live_events_count;
    if (eventCount) reasons.push(`${eventCount} élő esemény az időszakban`);
    return reasons.slice(0, 3);
  }

  window.renderDestinations = function () {
    const sortBy = $("sort-select") ? $("sort-select").value : "match";
    const minTemp = Number($("min-temp-select") ? $("min-temp-select").value : -20);

    let list = state.destinations.filter((d) => {
      const t = extractDestTemp(d);
      if (t < minTemp) return false;
      if (state.directOnly && d.has_direct_flight === false) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "cheapest") return extractDestCostPp(a) - extractDestCostPp(b);
      if (sortBy === "warmest") return extractDestTemp(b) - extractDestTemp(a);
      return Number(b.match_pct || b.score || 0) - Number(a.match_pct || a.score || 0);
    });

    $("dest-count-label").textContent = `${list.length} város rangsorolva`;
    const grid = $("dest-grid");
    if (!list.length) {
      grid.innerHTML = `<div class="card" style="grid-column:1/-1;">Nincs a szűrőknek megfelelő város. Próbáld meg lazítani a hőmérsékleti vagy közvetlen járat szűrőt.</div>`;
      return;
    }

    grid.innerHTML = list
      .map((d, idx) => {
        const city = d.city || d.name || "Város";
        const country = d.country || "";
        const matchPct = Math.round(Number(d.match_pct || d.final_score || d.score || 75));
        const temp = extractDestTemp(d);
        const costPp = extractDestCostPp(d);
        const winterBadge = d.winter_badge || (temp >= 15 ? "☀️ Enyhe téli úti cél" : temp >= 7 ? "🧥 Városnéző klíma" : "❄️ Hűvösebb téli idő");
        const reasons = buildDestReasons(d);
        const adultsCount = Math.max(1, Number(d.metrics?.adults || state.adults || 1));
        const flightEst = d.metrics?.flight_price_raw
          ? Math.round(Number(d.metrics.flight_price_raw) / adultsCount)
          : (d.flight_price_huf || Math.round(costPp * 0.4));
        const stayEst = d.metrics?.est_hotel_cost_huf
          ? Math.round(Number(d.metrics.est_hotel_cost_huf) / adultsCount)
          : (d.stay_price_huf || Math.round(costPp * 0.35));
        const dailyEst = d.metrics?.daily_cost_huf
          ? Math.round((Number(d.metrics.daily_cost_huf) * Math.max(1, state.nights || 5)) / adultsCount)
          : (d.daily_cost_huf || Math.round(costPp * 0.25));

        return `
        <article class="dest-card">
          <div>
            <div class="dest-header">
              <div>
                <h3 class="dest-city">${escapeHtml(city)}</h3>
                <div class="dest-country">${escapeHtml(country)} · ${temp.toFixed(1)}°C</div>
              </div>
              <span class="match-badge">${matchPct}% egyezés</span>
            </div>
            <div class="season-pill">${escapeHtml(winterBadge)}</div>
          </div>

          <div class="dest-why">
            <div class="dest-why-title">Miért pont ez?</div>
            <ul>${reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>
          </div>

          <div class="dest-price-block">
            <div class="dest-price-row">
              <div>
                <div class="dest-price-main">${formatHuf(costPp)} <span class="badge-est">[Becsült]</span></div>
                <div class="dest-price-sub">/ fő teljes becsült csomag</div>
              </div>
            </div>
            <button type="button" class="details-toggle" onclick="toggleDestBreakdown(${idx})">Részletek ▾</button>
            <div class="dest-breakdown" id="dest-bd-${idx}">
              <div class="breakdown-line"><span>Repülő (becsült)</span><strong>${formatHuf(flightEst)}</strong></div>
              <div class="breakdown-line"><span>Szállás (becsült)</span><strong>${formatHuf(stayEst)}</strong></div>
              <div class="breakdown-line"><span>Napi költés (Numbeo)</span><strong>${formatHuf(dailyEst)}</strong></div>
            </div>
          </div>

          <button type="button" class="btn btn-primary" onclick="selectDestination(${idx}, '${escapeHtml(city)}')">
            Csomag összerakása →
          </button>
        </article>`;
      })
      .join("");
  };

  window.toggleDestBreakdown = function (idx) {
    const el = $("dest-bd-" + idx);
    if (el) el.classList.toggle("open");
  };

  window.selectDestination = async function (_idx, cityName) {
    const found = state.destinations.find((d) => (d.city || d.name) === cityName) || state.destinations[0];
    if (!found) return;
    state.selectedDest = found;
    state.selectedFlightIdx = 0;
    state.selectedStayIdx = 0;
    state.selectedEventIds.clear();
    state.selectedPoiIds.clear();

    $("step3-title").textContent = `Ajtótól-Ajtóig Csomag — ${found.city || found.name}`;
    window.goToStep(3);
    await loadStep3Data();
  };

  /* ==================== STEP 3: SUPPLY + DEPENDENCY CASCADE ==================== */
  async function loadStep3Data() {
    const city = state.selectedDest.city || state.selectedDest.name;
    const country = state.selectedDest.country || "";
    const destId = state.selectedDest.id || state.selectedDest.destination_id || city.toUpperCase();

    $("flight-list").innerHTML = `<div class="pick-meta">Repülőjáratok keresése...</div>`;
    $("stay-list").innerHTML = `<div class="pick-meta">Szállások keresése...</div>`;
    $("event-list").innerHTML = `<div class="pick-meta">Programok és élő események betöltése...</div>`;

    // 1. Flights
    try {
      const fRes = await fetch("/api/planner/search-flights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: state.origin,
          destination: city,
          date_mode: "interval",
          out_from: state.outFrom,
          out_to: state.outTo,
          in_from: state.inFrom,
          in_to: state.inTo,
          min_stay: state.minStay,
          max_stay: state.maxStay,
          duration: Math.round((state.minStay + state.maxStay) / 2),
          adults: state.adults,
          direct_only: state.directOnly,
          out_time_min: state.outTimeMin,
          out_time_max: state.outTimeMax,
          in_time_min: state.inTimeMin,
          in_time_max: state.inTimeMax,
          flight_weights: state.weightsNorm,
          promethee_params: {
            wtp_huf_per_hour_saved: state.wtpHour,
            wtp_huf_per_km_center_night: state.wtpKm,
          },
          dummy_mode: state.dummyMode,
        }),
      });
      const fData = await fRes.json();
      state.flights = Array.isArray(fData.flights) ? fData.flights : [];
    } catch (_) {
      state.flights = [];
    }
    renderFlights();

    // 2. Activities (Live Events + Evergreen POIs)
    try {
      const aRes = await fetch(
        `/api/destinations/${encodeURIComponent(destId)}/activities?city=${encodeURIComponent(city)}&start_date=${encodeURIComponent(state.outFrom)}&end_date=${encodeURIComponent(state.inTo)}&include_live_events=true`
      );
      const aData = await aRes.json();
      state.liveEvents = Array.isArray(aData.live_events) ? aData.live_events : [];
      state.evergreenPois = Array.isArray(aData.activities) ? aData.activities : [];
      state.evergreenPois.slice(0, 3).forEach((p) => {
        if (p.entity_id || p.id) state.selectedPoiIds.add(p.entity_id || p.id);
      });
    } catch (_) {
      state.liveEvents = [];
      state.evergreenPois = [];
    }
    renderEvents();

    // 3. Stays + Build Door-to-Door (Dependency Cascade)
    await refreshStaysAndCascade();
  }

  function getFlightStayDates() {
    const fl = state.flights[state.selectedFlightIdx];
    const outLeg = fl ? fl.outbound || fl.out_leg || fl : {};
    const inLeg = fl ? fl.inbound || fl.in_leg || {} : {};
    const checkin = (outLeg.dep_date || outLeg.departure_date || state.outFrom).slice(0, 10);
    const checkout = (inLeg.dep_date || inLeg.departure_date || state.inTo).slice(0, 10);
    let nights = Number(fl?.stay_nights || fl?.nights || 0);
    if (!nights && checkin && checkout) {
      const diff = Math.round((new Date(checkout) - new Date(checkin)) / 86400000);
      nights = Math.max(1, diff || state.minStay);
    }
    return { checkin, checkout, nights: nights || state.minStay };
  }

  async function refreshStaysAndCascade() {
    const city = state.selectedDest.city || state.selectedDest.name;
    const country = state.selectedDest.country || "";
    const { checkin, checkout, nights } = getFlightStayDates();
    $("stay-nights-pill").textContent = `${nights} éjszaka (${checkin} – ${checkout})`;

    try {
      const sRes = await fetch("/api/planner/search-stays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city,
          country,
          checkin,
          checkout,
          stay_nights: nights,
          adults: state.adults,
          price_max: state.maxBudgetPerPerson,
          dummy_mode: state.dummyMode,
        }),
      });
      const sData = await sRes.json();
      state.stays = Array.isArray(sData.stays) ? sData.stays : [];
      state.selectedStayIdx = 0;
    } catch (_) {
      state.stays = [];
    }
    renderStays();
    await rebuildDoorToDoor();
  }

  window.selectFlight = async function (idx) {
    state.selectedFlightIdx = idx;
    renderFlights();
    showToast("Járat kiválasztva — szállás, transzfer és útiterv frissítése...");
    await refreshStaysAndCascade();
  };

  window.selectStay = async function (idx) {
    state.selectedStayIdx = idx;
    renderStays();
    await rebuildDoorToDoor();
  };

  window.toggleActivityItem = async function (kind, id) {
    const set = kind === "live" ? state.selectedEventIds : state.selectedPoiIds;
    if (set.has(id)) set.delete(id);
    else set.add(id);
    renderEvents();
    await rebuildDoorToDoor();
  };

  function normalizeFlightLegs(f) {
    if (!f) {
      return {
        outLeg: { dep_airport: "BUD", arr_airport: "AIR", dep_time: "", arr_time: "", airline: "Légitársaság", stops: 0 },
        inLeg: { dep_airport: "AIR", arr_airport: "BUD", dep_time: "", arr_time: "", airline: "Légitársaság", stops: 0 },
        airlineDisplay: "Légitársaság",
        priceHuf: 0,
        stops: 0,
      };
    }
    const rawOut = f.outbound || f.out_leg || f;
    const rawIn = f.inbound || f.in_leg || f;
    const outAirline = rawOut.airline || f.out_airline || f.out_carriers || f.airline || "Légitársaság";
    const inAirline = rawIn.airline || f.in_airline || f.in_carriers || outAirline;
    const airlineDisplay =
      f.airline_display || (outAirline !== inAirline ? `${outAirline} + ${inAirline}` : outAirline);

    const outLeg = {
      dep_airport: rawOut.dep_airport || f.out_dep_airport || "BUD",
      arr_airport: rawOut.arr_airport || f.out_arr_airport || "Cél",
      dep_time: rawOut.dep_time || f.out_dep_time || "",
      arr_time: rawOut.arr_time || f.out_arr_time || "",
      airline: outAirline,
      stops: rawOut.stops ?? f.out_stops ?? 0,
      price_huf: Number(f.total_price_huf || f.price_huf || rawOut.price_huf || 0),
    };
    const inLeg = {
      dep_airport: rawIn.dep_airport || f.in_dep_airport || outLeg.arr_airport,
      arr_airport: rawIn.arr_airport || f.in_arr_airport || outLeg.dep_airport,
      dep_time: rawIn.dep_time || f.in_dep_time || "",
      arr_time: rawIn.arr_time || f.in_arr_time || "",
      airline: inAirline,
      stops: rawIn.stops ?? f.in_stops ?? 0,
    };
    const totalStops = (outLeg.stops || 0) + (inLeg.stops || 0);
    return {
      outLeg,
      inLeg,
      airlineDisplay,
      priceHuf: outLeg.price_huf,
      stops: totalStops,
    };
  }

  async function rebuildDoorToDoor() {
    if (!state.selectedDest) return;
    const rawFlight = state.flights[state.selectedFlightIdx] || {
      airline: "Nincs elérhető járat",
      price_huf: 0,
      outbound: { dep_airport: "BUD", arr_airport: "AIR", dep_time: `${state.outFrom}T09:00:00`, arr_time: `${state.outFrom}T12:00:00` },
      inbound: { dep_airport: "AIR", arr_airport: "BUD", dep_time: `${state.inTo}T16:00:00`, arr_time: `${state.inTo}T19:00:00` },
    };
    const { outLeg, inLeg, priceHuf } = normalizeFlightLegs(rawFlight);
    const outPayload = { ...rawFlight, ...outLeg, price_huf: priceHuf };
    const stay = state.stays[state.selectedStayIdx] || null;
    const selEvents = state.liveEvents.filter((e) => state.selectedEventIds.has(e.entity_id || e.id));
    const selPois = state.evergreenPois.filter((p) => state.selectedPoiIds.has(p.entity_id || p.id));

    $("ledger-status-pill").textContent = "Számítás...";
    try {
      const res = await fetch("/api/planner/build-door-to-door", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destination: {
            city: state.selectedDest.city || state.selectedDest.name,
            country: state.selectedDest.country || "",
            id: state.selectedDest.id || state.selectedDest.destination_id || "",
          },
          out_flight: outPayload,
          in_flight: inLeg,
          accommodation: stay,
          live_events: selEvents,
          evergreen_pois: selPois,
          logistics_preferences: {
            day_start: state.dayStart,
            day_end: state.dayEnd,
            prefer_public_transit: state.preferPublicTransit,
          },
          adults: state.adults,
          cabin_bags: state.cabinBags,
          prefer_public_transit: state.preferPublicTransit,
        }),
      });
      const data = await res.json();
      if (data.status === "ok" && data.plan) {
        state.doorToDoorPlan = data.plan;
        renderTransfers(data.plan.transfers);
        renderItinerary(data.plan.itinerary_days || []);
        renderLedger(data.plan.ledger, data.plan.summary);
        $("ledger-status-pill").textContent = data.is_fallback ? "Alap modell" : "Élő";
      }
    } catch (err) {
      $("ledger-status-pill").textContent = "Hiba";
      showToast("Nem sikerült a Door-to-Door terv frissítése: " + err.message);
    }
  }

  function renderFlights() {
    const el = $("flight-list");
    $("flight-summary-pill").textContent = `${state.flights.length} járat`;
    if (!state.flights.length) {
      el.innerHTML = `<div class="pick-meta">Nem található járat a megadott feltételekkel (ADR-004: nincs kitalált járat).</div>`;
      return;
    }
    const fmtShort = (dt) => (dt ? String(dt).replace("T", " ").slice(0, 16) : "–");
    el.innerHTML = state.flights
      .slice(0, 8)
      .map((f, idx) => {
        const { outLeg, inLeg, airlineDisplay, priceHuf, stops } = normalizeFlightLegs(f);
        const ppHuf = Math.round(priceHuf / Math.max(1, state.adults));
        const stopsLabel = stops === 0 ? "Közvetlen" : `${stops} átszállás`;
        const pred = f.price_prediction;
        const predHtml = pred
          ? ` · ${pred.recommendation === "BUY NOW" ? "🎯 Most vedd" : "⏳ Várj"} (${pred.price_drop_chance}% csökkenés <span class="badge-est">[Becsült]</span>)`
          : "";
        return `
        <div class="pick-card ${idx === state.selectedFlightIdx ? "selected" : ""}" onclick="selectFlight(${idx})">
          <div class="pick-main">
            <div>
              <div class="pick-route">${escapeHtml(airlineDisplay)} · ${escapeHtml(outLeg.dep_airport)} → ${escapeHtml(outLeg.arr_airport)}</div>
              <div class="pick-meta">Oda: ${escapeHtml(fmtShort(outLeg.dep_time))} – ${escapeHtml(fmtShort(outLeg.arr_time).slice(11))} · Vissza: ${escapeHtml(fmtShort(inLeg.dep_time))} · ${stopsLabel}${predHtml}</div>
            </div>
            <div class="pick-price">
              <div class="pick-price-pp">${formatHuf(ppHuf)} / fő <span class="badge-real">[Valós ár]</span></div>
              <div class="pick-price-total">Összesen (${state.adults} fő): ${formatHuf(priceHuf)}</div>
            </div>
          </div>
        </div>`;
      })
      .join("");
  }

  function renderTransfers(transfers) {
    const el = $("transfer-list");
    if (!transfers) {
      el.innerHTML = `<div class="pick-meta">Válassz járatot a reptéri transzfer levezetéséhez.</div>`;
      return;
    }
    const items = [
      { title: "Érkezési transzfer (Reptér → Szállás)", data: transfers.outbound_transfer },
      { title: "Hazaindulási transzfer (Szállás → Reptér)", data: transfers.inbound_transfer },
    ];
    el.innerHTML = items
      .filter((x) => x.data)
      .map((x) => {
        const t = x.data;
        const isNight = t.mode === "forced_night_taxi";
        const modeLabel =
          t.mode === "forced_night_taxi"
            ? "🌙 Kötelező éjszakai/kora reggeli Taxi"
            : t.mode === "taxi"
            ? "🚕 Taxi"
            : "🚆 Reptéri tömegközlekedés";
        return `
        <div class="transfer-box ${isNight ? "night" : ""}">
          <div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <strong>${escapeHtml(x.title)} (${escapeHtml(t.airport_code || "")})</strong>
            <strong>${formatHuf(t.cost_huf)} <span class="badge-est">[Becsült]</span></strong>
          </div>
          <div class="pick-meta">${modeLabel} · ${t.distance_km} km · ~${t.transit_time_min} perc</div>
          <div class="pick-meta" style="margin-top:4px;">Képlet: <code>${escapeHtml(t.formula_explanation || "")}</code></div>
        </div>`;
      })
      .join("");
  }

  function renderStays() {
    const el = $("stay-list");
    if (!state.stays.length) {
      el.innerHTML = `<div class="pick-meta">Nem található szállás a megadott időszakra.</div>`;
      return;
    }
    el.innerHTML = state.stays
      .slice(0, 8)
      .map((s, idx) => {
        const total = Number(s.price_total_huf || s.total_price_huf || 0);
        const isEst = Boolean(s.is_market_benchmark);
        const badge = isEst ? `<span class="badge-est">[Becsült]</span>` : `<span class="badge-real">[Valós ár]</span>`;
        return `
        <div class="pick-card ${idx === state.selectedStayIdx ? "selected" : ""}" onclick="selectStay(${idx})">
          <div class="pick-main">
            <div>
              <div class="pick-route">${escapeHtml(s.name || "Szállás")}</div>
              <div class="pick-meta">⭐ ${s.rating || "-"} · ${s.distance_to_center_km ?? "-"} km a központtól ${s.breakfast ? "· Reggelivel" : ""}</div>
            </div>
            <div class="pick-price">
              <div class="pick-price-pp">${formatHuf(total)} ${badge}</div>
              <div class="pick-price-total">${s.stay_nights || state.minStay} éjszaka</div>
            </div>
          </div>
        </div>`;
      })
      .join("");
  }

  function renderEvents() {
    const totalSel = state.selectedEventIds.size + state.selectedPoiIds.size;
    $("events-count-pill").textContent = `${totalSel} kiválasztva`;
    const combined = [
      ...state.liveEvents.map((e) => ({ kind: "live", item: e })),
      ...state.evergreenPois.slice(0, 8).map((p) => ({ kind: "poi", item: p })),
    ];
    const el = $("event-list");
    if (!combined.length) {
      el.innerHTML = `<div class="pick-meta">Nincs elérhető program vagy élő esemény ehhez az időszakhoz.</div>`;
      return;
    }
    el.innerHTML = combined
      .map(({ kind, item }) => {
        const id = String(item.entity_id || item.id || item.name);
        const checked = kind === "live" ? state.selectedEventIds.has(id) : state.selectedPoiIds.has(id);
        const ohBadge = item.opening_hours
          ? `<span class="badge-real">[Nyitva]</span>`
          : `<span class="badge-warn">[Ellenőrizetlen nyitvatartás]</span>`;
        const typeTag = kind === "live" ? `<span class="badge-est">Élő esemény</span>` : `<span class="badge-real">Látnivaló</span>`;
        return `
        <label class="pick-card ${checked ? "selected" : ""}" style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
          <div style="display:flex; align-items:flex-start; gap:10px;">
            <input type="checkbox" ${checked ? "checked" : ""} onchange="toggleActivityItem('${kind}', '${escapeHtml(id)}')" />
            <div>
              <div class="pick-route">${escapeHtml(item.name || item.canonical_name)} ${typeTag}</div>
              <div class="pick-meta">${escapeHtml(item.event_date || item.category || "")} ${ohBadge}</div>
            </div>
          </div>
          <div class="pick-price-total">${item.is_free ? "Ingyenes" : item.price_eur ? item.price_eur + " €" : ""}</div>
        </label>`;
      })
      .join("");
  }

  function renderItinerary(days) {
    $("itinerary-days-pill").textContent = `${days.length} nap`;
    const el = $("itinerary-list");
    if (!days.length) {
      el.innerHTML = `<div class="pick-meta">Az útiterv a járat és szállás kiválasztása után jelenik meg.</div>`;
      return;
    }
    el.innerHTML = days
      .map((d) => {
        const slotsHtml = (d.slots || [])
          .map((sl) => {
            const label = sl.badge || sl.price_label || sl.opening_hours_status || "";
            const badgeCls =
              label === "[Valós ár]" || label === "[Nyitva]" || label === "[Ingyenes]" || label === "[Szállásban]"
                ? "badge-real"
                : label === "[Ellenőrizetlen nyitvatartás]"
                ? "badge-warn"
                : "badge-est";
            const tooltip = sl.formula_explanation ? `title="${escapeHtml(sl.formula_explanation)}"` : "";
            return `
            <div class="slot-row" ${tooltip}>
              <div style="display:flex; gap:10px;">
                <span class="slot-time">${escapeHtml(sl.time || "")}</span>
                <span>${escapeHtml(sl.title || "")} ${label ? `<span class="${badgeCls}">${escapeHtml(label)}</span>` : ""}</span>
              </div>
              <strong>${sl.cost_huf ? formatHuf(sl.cost_huf) : ""}</strong>
            </div>`;
          })
          .join("");
        const dayTitle = d.label ? `${d.day || d.day_number}. nap — ${d.label}` : `${d.day || d.day_number}. nap`;
        return `
        <div class="day-card">
          <div class="day-title">${escapeHtml(dayTitle)}</div>
          ${slotsHtml}
        </div>`;
      })
      .join("");
  }

  function renderLedger(ledger, summary) {
    if (!ledger) return;
    const items = Array.isArray(ledger) ? ledger : ledger.items || [];
    const totalHuf = summary?.total_huf ?? ledger.total_huf ?? items.reduce((s, it) => s + (Number(it.amount_huf) || 0), 0);
    const ppHuf = summary?.per_person_huf ?? ledger.per_person_huf ?? Math.round(totalHuf / Math.max(1, state.adults));

    $("ledger-items").innerHTML = items
      .map((it) => {
        const badgeText = it.badge || it.price_label || (it.is_estimated ? "[Becsült]" : "[Valós ár]");
        const badgeCls = it.is_estimated ? "badge-est" : "badge-real";
        const formula = it.formula || it.formula_explanation || "";
        return `
        <div class="summary-row" title="${escapeHtml(formula)}">
          <span class="summary-label">
            ${escapeHtml(it.label)}
            <span class="${badgeCls}">${escapeHtml(badgeText)}</span>
          </span>
          <span class="summary-val">${formatHuf(it.amount_huf)}</span>
        </div>`;
      })
      .join("");
    $("ledger-total").textContent = formatHuf(totalHuf);
    $("ledger-pp").textContent = formatHuf(ppHuf) + " / fő";
  }

  window.copyShareUrl = function () {
    syncUrlState();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(window.location.href).then(
        () => showToast("Megosztható URL vágólapra másolva!"),
        () => showToast("URL frissítve a címsorban.")
      );
    } else {
      showToast("URL frissítve a címsorban.");
    }
  };

  window.saveTripSnapshot = async function () {
    if (!state.selectedDest) return;
    const fl = state.flights[state.selectedFlightIdx] || {};
    const stay = state.stays[state.selectedStayIdx] || {};
    try {
      const res = await fetch("/api/trip/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: state.origin,
          adults: state.adults,
          destination: state.selectedDest,
          flight: { selected_flight: fl },
          accommodation: { selected_accommodation: stay },
          plan: state.doorToDoorPlan,
        }),
      });
      if (res.ok) showToast("Csomag sikeresen mentve és szinkronizálva!");
      else showToast("Mentési figyelmeztetés: HTTP " + res.status);
    } catch (err) {
      showToast("Mentési hiba: " + err.message);
    }
  };

  /* ==================== INIT ==================== */
  document.addEventListener("DOMContentLoaded", function () {
    hydrateFromUrl();
    applyStateToInputs();
  });
})();
