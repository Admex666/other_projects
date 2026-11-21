// ===== ADMIN VITASTEPS KITÉRŐ FUNNEL MODULE =====

let kiteroFunnelData = null;
let kiteroRecipientFilter = 'all'; // 'all', 'opened', 'scrolled', 'pricing', 'leads', 'sent'
let kiteroSearchQuery = '';
let kiteroShowTestSessions = false;

function toggleKiteroTestSessions(checked) {
    kiteroShowTestSessions = Boolean(checked);
    renderKiteroPwaBi();
}

function escapeKiteroHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatKiteroHuf(num) {
    return `${Number(num || 0).toLocaleString('hu-HU')} Ft`;
}

function formatKiteroDate(iso) {
    if (!iso) return '—';
    try {
        return new Date(iso).toLocaleString('hu-HU', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch (e) {
        return iso;
    }
}

function renderKiteroPwaBi() {
    const container = document.getElementById('kitero-pwa-bi-container');
    if (!container || !kiteroFunnelData) return;

    const pwaBi = kiteroFunnelData.kitero_pwa_bi || { events: [], entitlements: [], schema_ready: true };
    const allEvents = Array.isArray(pwaBi.events) ? pwaBi.events : [];
    const allEntitlements = Array.isArray(pwaBi.entitlements) ? pwaBi.entitlements : [];

    // Filter by is_test (default: only live is_test === false)
    const events = kiteroShowTestSessions
        ? allEvents
        : allEvents.filter(ev => !ev.is_test);

    const entitlements = kiteroShowTestSessions
        ? allEntitlements
        : allEntitlements.filter(ent => !ent.is_test);

    const testEventCount = allEvents.filter(ev => ev.is_test).length;
    const testEntCount = allEntitlements.filter(ent => ent.is_test).length;

    // Count unique sessions (or fallback to event id) per funnel step
    const funnelSteps = [
        { key: 'app_opened', label: '1. App megnyitás (app_opened)', color: '#38bdf8' },
        { key: 'stop_1_audio_played', label: '2. 1. megálló audio indítás (stop_1_audio_played)', color: '#60a5fa' },
        { key: 'stop_1_completed', label: '3. 1. megálló teljesítés (stop_1_completed)', color: '#facc15' },
        { key: 'paywall_viewed', label: '4. Paywall megtekintés (paywall_viewed)', color: '#c084fc' },
        { key: 'checkout_started', label: '5. Checkout indítás – Email+ÁSZF (checkout_started)', color: '#fb923c' },
        { key: 'purchase_completed', label: '6. Sikeres vásárlás (purchase_completed)', color: '#34d399' }
    ];

    const stepCounts = {};
    funnelSteps.forEach(step => {
        const matching = events.filter(e => e.event_type === step.key);
        const uniqueKeys = new Set(matching.map(e => e.session_id || e.email || e.id));
        stepCounts[step.key] = uniqueKeys.size;
    });

    const paidEntitlements = entitlements.filter(e => e.status === 'paid');
    const pendingEntitlements = entitlements.filter(e => e.status !== 'paid');

    const appOpened = stepCounts['app_opened'] || 0;
    const stop1Completed = stepCounts['stop_1_completed'] || 0;
    const paywallViewed = stepCounts['paywall_viewed'] || 0;
    const checkoutStarted = Math.max(stepCounts['checkout_started'] || 0, entitlements.length);
    const purchases = Math.max(stepCounts['purchase_completed'] || 0, paidEntitlements.length);

    const stop1Pct = appOpened > 0 ? Math.round((stop1Completed / appOpened) * 1000) / 10 : 0;
    const convRatePct = appOpened > 0 ? Math.round((purchases / appOpened) * 1000) / 10 : 0;
    const totalRevenueHuf = paidEntitlements.reduce((sum, e) => sum + (Number(e.amount_huf) || 2990), 0);

    // Build Funnel BI Table rows
    let funnelRowsHtml = '';
    let prevCount = null;
    funnelSteps.forEach((step, idx) => {
        const count = step.key === 'purchase_completed' ? purchases : (stepCounts[step.key] || 0);
        const totalPct = appOpened > 0 ? Math.round((count / appOpened) * 1000) / 10 : (idx === 0 && count > 0 ? 100 : 0);
        const stepConvPct = (prevCount !== null && prevCount > 0)
            ? Math.min(100, Math.round((count / prevCount) * 1000) / 10)
            : (idx === 0 ? 100 : 0);
        const dropoffPct = (prevCount !== null && prevCount > 0)
            ? Math.max(0, Math.round((100 - stepConvPct) * 10) / 10)
            : 0;

        funnelRowsHtml += `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 0.83rem;">
                <td style="padding: 0.7rem 0.65rem; font-weight: 700; color: ${step.color};">
                    ${step.label}
                </td>
                <td style="padding: 0.7rem 0.65rem; text-align: right; font-weight: 800; color: #fff;">
                    ${count}
                </td>
                <td style="padding: 0.7rem 0.65rem; text-align: right; color: #cbd5e1;">
                    ${idx === 0 ? '100%' : `${stepConvPct}%`}
                </td>
                <td style="padding: 0.7rem 0.65rem; text-align: right; color: ${dropoffPct > 50 ? '#f87171' : '#94a3b8'};">
                    ${idx === 0 ? '—' : `-${dropoffPct}%`}
                </td>
                <td style="padding: 0.7rem 0.65rem; min-width: 140px;">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <div style="flex: 1; height: 8px; background: rgba(255,255,255,0.07); border-radius: 4px; overflow: hidden;">
                            <div style="height: 100%; width: ${Math.min(100, totalPct)}%; background: ${step.color};"></div>
                        </div>
                        <span style="font-size: 0.75rem; color: #94a3b8; width: 42px; text-align: right;">${totalPct}%</span>
                    </div>
                </td>
            </tr>
        `;
        prevCount = count;
    });

    // Build Entitlements & Cart Abandonment Leads BI Table rows
    let entRowsHtml = '';
    if (entitlements.length === 0) {
        entRowsHtml = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 2rem; color: #94a3b8; font-size: 0.85rem;">
                    ${kiteroShowTestSessions
                        ? 'Még nincs rögzített Kitérő jogosultság vagy kosárelhagyó lead.'
                        : `Még nincs éles Kitérő vásárlás vagy kosárelhagyó lead.${testEntCount > 0 ? ` (${testEntCount} db teszt rekord rejtve)` : ''}`}
                </td>
            </tr>
        `;
    } else {
        entitlements.forEach(ent => {
            const isPaid = ent.status === 'paid';
            const statusBadge = isPaid
                ? `<span style="background: rgba(52, 211, 153, 0.18); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.35); padding: 2px 8px; border-radius: 9999px; font-size: 0.72rem; font-weight: 800;">✅ FIZETVE (paid)</span>`
                : `<span style="background: rgba(251, 146, 60, 0.18); color: #fb923c; border: 1px solid rgba(251, 146, 60, 0.35); padding: 2px 8px; border-radius: 9999px; font-size: 0.72rem; font-weight: 800;">🛒 KOSÁRELHAGYÓ (pending)</span>`;

            const envBadge = ent.is_test
                ? `<span style="background: rgba(250, 204, 21, 0.16); color: #facc15; border: 1px solid rgba(250, 204, 21, 0.35); padding: 2px 7px; border-radius: 4px; font-size: 0.7rem; font-weight: 800;">🧪 TESZT</span>`
                : `<span style="background: rgba(56, 189, 248, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35); padding: 2px 7px; border-radius: 4px; font-size: 0.7rem; font-weight: 800;">🟢 ÉLES</span>`;

            entRowsHtml += `
                <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 0.83rem;">
                    <td style="padding: 0.7rem 0.65rem; font-weight: 600; color: #fff;">
                        ${escapeKiteroHtml(ent.email)}
                    </td>
                    <td style="padding: 0.7rem 0.65rem; color: #cbd5e1;">
                        <code style="background: rgba(0,0,0,0.3); padding: 2px 6px; border-radius: 4px; font-size: 0.75rem; color: #7dd3fc;">${escapeKiteroHtml(ent.tour_id)}</code>
                    </td>
                    <td style="padding: 0.7rem 0.65rem;">
                        ${statusBadge}
                    </td>
                    <td style="padding: 0.7rem 0.65rem; text-align: right; font-weight: 700; color: ${isPaid ? '#34d399' : '#94a3b8'};">
                        ${formatKiteroHuf(ent.amount_huf || 2990)}
                    </td>
                    <td style="padding: 0.7rem 0.65rem; text-align: center;">
                        ${envBadge}
                    </td>
                    <td style="padding: 0.7rem 0.65rem; text-align: right; color: #94a3b8; font-size: 0.76rem;">
                        ${formatKiteroDate(ent.created_at)}
                    </td>
                </tr>
            `;
        });
    }

    container.innerHTML = `
        <div style="background: linear-gradient(135deg, rgba(16, 185, 129, 0.08), rgba(56, 189, 248, 0.06)); border: 1px solid rgba(52, 211, 153, 0.3); border-radius: var(--radius-md); padding: 1.35rem 1.5rem; margin-bottom: 1.75rem;">
            <!-- Header + is_test toggle -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.25rem;">
                <div>
                    <div style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;">
                        <span style="font-size: 1.35rem;">🎧</span>
                        <h2 style="font-size: 1.25rem; font-weight: 800; color: #fff; margin: 0;">
                            Kitérő PWA Paywall &amp; BI Analitika
                        </h2>
                        <span style="background: rgba(52, 211, 153, 0.15); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.35); padding: 2px 9px; border-radius: 9999px; font-size: 0.7rem; font-weight: 800;">
                            ${kiteroShowTestSessions ? '🧪 ÉLES + TESZT' : '🟢 CSAK ÉLES ADATOK'}
                        </span>
                    </div>
                    <div style="font-size: 0.82rem; color: #94a3b8; margin-top: 0.3rem;">
                        Valós idejű PWA esemény-tölcsér, Stripe fizetési konverzió és kosárelhagyó leadek (kitero_events + kitero_entitlements).
                    </div>
                </div>

                <label style="display: inline-flex; align-items: center; gap: 0.5rem; background: rgba(0,0,0,0.28); border: 1px solid var(--border); padding: 0.5rem 0.9rem; border-radius: 8px; cursor: pointer; font-size: 0.82rem; font-weight: 700; color: #e2e8f0; user-select: none;">
                    <input type="checkbox"
                           id="kitero-show-test-toggle"
                           ${kiteroShowTestSessions ? 'checked' : ''}
                           onchange="toggleKiteroTestSessions(this.checked)"
                           style="width: 15px; height: 15px; accent-color: #facc15; cursor: pointer;">
                    <span>Teszt session-ök mutatása</span>
                    <span style="font-size: 0.72rem; color: #94a3b8; font-weight: 500;">(${testEventCount} esemény, ${testEntCount} lead)</span>
                </label>
            </div>

            ${!pwaBi.schema_ready ? `
                <div style="background: rgba(250, 204, 21, 0.12); border: 1px solid rgba(250, 204, 21, 0.35); color: #fde047; padding: 0.75rem 1rem; border-radius: 8px; font-size: 0.8rem; margin-bottom: 1rem;">
                    ⚠️ A <code>kitero_events</code> / <code>kitero_entitlements</code> táblák még nem lettek létrehozva Supabase-ben. Futtasd a <code>supabase_kitero_paywall_schema.sql</code> migrációt!
                </div>
            ` : ''}

            <!-- 7 KPI KÁRTYA -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 0.85rem; margin-bottom: 1.35rem;">
                <div style="background: var(--surface); border: 1px solid var(--border); border-top: 3px solid #38bdf8; border-radius: var(--radius-md); padding: 1rem;">
                    <div style="font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">App megnyitások</div>
                    <div style="font-size: 1.75rem; font-weight: 900; color: #38bdf8; margin-top: 0.25rem;">${appOpened}</div>
                    <div style="font-size: 0.72rem; color: #64748b; margin-top: 0.2rem;">Egyedi session</div>
                </div>

                <div style="background: var(--surface); border: 1px solid var(--border); border-top: 3px solid #facc15; border-radius: var(--radius-md); padding: 1rem;">
                    <div style="font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">1. megálló teljesítés</div>
                    <div style="font-size: 1.75rem; font-weight: 900; color: #facc15; margin-top: 0.25rem;">${stop1Pct}%</div>
                    <div style="font-size: 0.72rem; color: #64748b; margin-top: 0.2rem;">${stop1Completed} teljesített</div>
                </div>

                <div style="background: var(--surface); border: 1px solid var(--border); border-top: 3px solid #c084fc; border-radius: var(--radius-md); padding: 1rem;">
                    <div style="font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Paywall megtekintések</div>
                    <div style="font-size: 1.75rem; font-weight: 900; color: #c084fc; margin-top: 0.25rem;">${paywallViewed}</div>
                    <div style="font-size: 0.72rem; color: #64748b; margin-top: 0.2rem;">Feloldó képernyő</div>
                </div>

                <div style="background: var(--surface); border: 1px solid var(--border); border-top: 3px solid #fb923c; border-radius: var(--radius-md); padding: 1rem;">
                    <div style="font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Checkout indítások</div>
                    <div style="font-size: 1.75rem; font-weight: 900; color: #fb923c; margin-top: 0.25rem;">${checkoutStarted}</div>
                    <div style="font-size: 0.72rem; color: #64748b; margin-top: 0.2rem;">Email + ÁSZF elfogadva</div>
                </div>

                <div style="background: var(--surface); border: 1px solid var(--border); border-top: 3px solid #34d399; border-radius: var(--radius-md); padding: 1rem;">
                    <div style="font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Sikeres vásárlások</div>
                    <div style="font-size: 1.75rem; font-weight: 900; color: #34d399; margin-top: 0.25rem;">${purchases}</div>
                    <div style="font-size: 0.72rem; color: #64748b; margin-top: 0.2rem;">${pendingEntitlements.length} kosárelhagyó</div>
                </div>

                <div style="background: var(--surface); border: 1px solid var(--border); border-top: 3px solid #2dd4bf; border-radius: var(--radius-md); padding: 1rem;">
                    <div style="font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Konverziós ráta</div>
                    <div style="font-size: 1.75rem; font-weight: 900; color: #2dd4bf; margin-top: 0.25rem;">${convRatePct}%</div>
                    <div style="font-size: 0.72rem; color: #64748b; margin-top: 0.2rem;">Vásárlás / Megnyitás</div>
                </div>

                <div style="background: var(--surface); border: 1px solid var(--border); border-top: 3px solid #10b981; border-radius: var(--radius-md); padding: 1rem;">
                    <div style="font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Kitérő bevétel</div>
                    <div style="font-size: 1.55rem; font-weight: 900; color: #10b981; margin-top: 0.25rem;">${formatKiteroHuf(totalRevenueHuf)}</div>
                    <div style="font-size: 0.72rem; color: #64748b; margin-top: 0.2rem;">Bruttó Stripe (HUF)</div>
                </div>
            </div>

            <!-- FUNNEL BI TÁBLA -->
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 1.15rem 1.25rem; margin-bottom: 1.25rem;">
                <h3 style="font-size: 0.95rem; font-weight: 800; color: #fff; margin: 0 0 0.85rem 0;">
                    📊 PWA Funnel BI – Lépésenkénti Konverzió &amp; Lemorzsolódás
                </h3>
                <div style="overflow-x: auto;">
                    <table style="width: 100%; border-collapse: collapse; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border); font-size: 0.72rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">
                                <th style="padding: 0.55rem 0.65rem;">Tölcsér lépés</th>
                                <th style="padding: 0.55rem 0.65rem; text-align: right;">Egyedi Session</th>
                                <th style="padding: 0.55rem 0.65rem; text-align: right;">Lépés konverzió</th>
                                <th style="padding: 0.55rem 0.65rem; text-align: right;">Lemorzsolódás</th>
                                <th style="padding: 0.55rem 0.65rem;">Teljes tölcsér %</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${funnelRowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- JOGOSULTSÁGOK & KOSÁRELHAGYÓ LEADEK BI TÁBLA -->
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 1.15rem 1.25rem;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.85rem;">
                    <h3 style="font-size: 0.95rem; font-weight: 800; color: #fff; margin: 0;">
                        🔑 Jogosultságok &amp; Kosárelhagyó Leadek (${entitlements.length} db)
                    </h3>
                    <div style="font-size: 0.76rem; color: #94a3b8;">
                        Fizetett: <strong style="color: #34d399;">${paidEntitlements.length}</strong> &bull; Kosárelhagyó: <strong style="color: #fb923c;">${pendingEntitlements.length}</strong>
                    </div>
                </div>
                <div style="overflow-x: auto;">
                    <table style="width: 100%; border-collapse: collapse; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border); font-size: 0.72rem; font-weight: 700; color: #94a3b8; text-transform: uppercase;">
                                <th style="padding: 0.55rem 0.65rem;">Email</th>
                                <th style="padding: 0.55rem 0.65rem;">Túra</th>
                                <th style="padding: 0.55rem 0.65rem;">Státusz</th>
                                <th style="padding: 0.55rem 0.65rem; text-align: right;">Összeg</th>
                                <th style="padding: 0.55rem 0.65rem; text-align: center;">Környezet</th>
                                <th style="padding: 0.55rem 0.65rem; text-align: right;">Időpont</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${entRowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    `;
}

async function loadKiteroFunnel() {
    const container = document.getElementById('kitero-content');
    if (container && (!kiteroFunnelData || !kiteroFunnelData.summary)) {
        container.innerHTML = '<div class="empty-state"><span class="loading-spinner"></span><div style="margin-top:0.5rem">Kitérő kampány funnel adatok betöltése Supabase-ből...</div></div>';
    }

    try {
        let data = null;
        const res = await fetch(`/api/admin-data?type=kitero_funnel&secret=${encodeURIComponent(adminSecret)}`);
        if (res.ok) {
            data = await res.json();
        } else {
            // Fallback közvetlenül a kitero api-ra
            const fallbackRes = await fetch('/api/kitero?action=funnel-data');
            if (fallbackRes.ok) {
                data = await fallbackRes.json();
            } else {
                throw new Error('Nem sikerült elérni a szerver funnel végpontját.');
            }
        }

        kiteroFunnelData = data;
        renderKiteroFunnel();
    } catch (err) {
        console.error('Kitero funnel load error:', err);
        if (container) {
            container.innerHTML = `
                <div class="empty-state" style="color: var(--red); padding: 2rem;">
                    <div style="font-size: 1.8rem; margin-bottom: 0.5rem;">⚠️</div>
                    <div style="font-weight: 700;">Hiba a Kitérő funnel adatok betöltésekor</div>
                    <div style="font-size: 0.85rem; color: #94a3b8; margin-top: 0.35rem;">${err.message}</div>
                    <button class="btn btn-primary" onclick="loadKiteroFunnel()" style="margin-top: 1rem; width: auto;">🔄 Újrapróbálás</button>
                </div>
            `;
        }
    }
}

function setKiteroRecipientFilter(filter) {
    kiteroRecipientFilter = filter;
    document.querySelectorAll('#kitero-filter-tabs .mkt-tab').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById(`kitero-tab-${filter}`);
    if (btn) btn.classList.add('active');
    renderKiteroPwaBi();
    renderKiteroRecipientTable();
}

function handleKiteroSearch(e) {
    kiteroSearchQuery = (e.target.value || '').toLowerCase().trim();
    renderKiteroPwaBi();
    renderKiteroRecipientTable();
}

function renderKiteroFunnel() {
    const container = document.getElementById('kitero-content');
    if (!container || !kiteroFunnelData) return;

    const summary = kiteroFunnelData.summary || {};
    const recipients = kiteroFunnelData.recipients || [];

    const totalInCsv = summary.total_recipients || recipients.length || 0;
    const sentCount = summary.sent_count || 0;
    const isLive = summary.is_live_campaign;

    const baseCount = sentCount > 0 ? sentCount : totalInCsv;

    const totalOpens = summary.total_opens || 0;
    const uniqueOpeners = summary.unique_openers || 0;
    const openRate = summary.open_rate_pct || 0;

    const uniqueClickers = summary.unique_clickers || 0;
    const clickRate = summary.click_rate_pct || 0;

    const uniqueScrollers = summary.unique_scrollers_50 || 0;
    const scrollRate = summary.scroll_50_rate_pct || 0;
    const scrollFromOpens = summary.scroll_50_from_opens_pct || 0;

    const uniquePricing = summary.unique_pricing_viewers || 0;
    const pricingRate = summary.pricing_view_rate_pct || 0;
    const pricingFromOpens = summary.pricing_from_opens_pct || 0;

    const uniqueLeads = summary.unique_leads || 0;
    const leadRate = summary.lead_rate_pct || 0;
    const leadFromPricing = summary.lead_from_pricing_pct || 0;

    container.innerHTML = `
        <!-- KITÉRŐ PWA PAYWALL & BI ANALITIKA -->
        <div id="kitero-pwa-bi-container"></div>

        <!-- Fejléc & Vezérlő Sáv -->
        <div style="background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 1.25rem 1.5rem; margin-bottom: 1.5rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem;">
            <div>
                <div style="display: flex; align-items: center; gap: 0.65rem;">
                    <span style="font-size: 1.4rem;">🚶</span>
                    <h2 style="font-size: 1.3rem; font-weight: 800; color: #fff; margin: 0;">
                        VitaSteps Kitérő – NPS=10 Kampány Funnel
                    </h2>
                    <span style="background: ${isLive ? 'rgba(52, 211, 153, 0.15)' : 'rgba(250, 204, 21, 0.15)'}; color: ${isLive ? '#34d399' : '#facc15'}; border: 1px solid ${isLive ? 'rgba(52, 211, 153, 0.35)' : 'rgba(250, 204, 21, 0.35)'}; padding: 3px 10px; border-radius: 9999px; font-size: 0.72rem; font-weight: 700; text-transform: uppercase;">
                        ${isLive ? '🟢 Éles Kampány Aktív' : '🟡 Kiküldés Előtti Mód'}
                    </span>
                </div>
                <div style="font-size: 0.85rem; color: #94a3b8; margin-top: 0.4rem;">
                    A korábbi túraérmes NPS=10 vásárlók teljes viselkedési tölcsére és validációja (Pixel + Analytics Events + Leadek).
                </div>
            </div>

            <div style="display: flex; gap: 0.65rem; align-items: center;">
                <button class="btn btn-grey" onclick="loadKiteroFunnel()" style="padding: 0.55rem 1.1rem; font-size: 0.85rem; display: inline-flex; align-items: center; gap: 0.4rem;">
                    <span>🔄</span> <span>Élő Adatok Frissítése</span>
                </button>
                <a href="/kitero" target="_blank" class="btn btn-primary" style="padding: 0.55rem 1.1rem; font-size: 0.85rem; text-decoration: none; display: inline-flex; align-items: center; gap: 0.4rem; background: #365A45; border-color: #294434;">
                    <span>↗️</span> <span>Landing Megnyitása</span>
                </a>
            </div>
        </div>

        <!-- 5 FŐ TÖLCSÉR KPI KÁRTYA -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 1rem; margin-bottom: 1.5rem;">
            
            <!-- 1. KIKÜLDÖTT EMAILEK -->
            <div style="background: var(--surface); border: 1px solid var(--border); border-top: 4px solid #94a3b8; border-radius: var(--radius-md); padding: 1.2rem;">
                <div style="font-size: 0.75rem; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.35rem;">
                    1. Kiküldött E-mailek
                </div>
                <div style="font-size: 2.1rem; font-weight: 900; color: #fff; line-height: 1.1;">
                    ${sentCount} <span style="font-size: 1.05rem; font-weight: 600; color: #64748b;">/ ${totalInCsv}</span>
                </div>
                <div style="margin-top: 0.55rem; font-size: 0.78rem; color: #94a3b8;">
                    ${isLive ? '✅ Kiküldve a címzetteknek' : '⏳ Még nem indult a kiküldés'}
                </div>
                <div style="margin-top: 0.4rem; height: 4px; background: rgba(255,255,255,0.08); border-radius: 2px; overflow: hidden;">
                    <div style="height: 100%; width: ${totalInCsv > 0 ? (sentCount / totalInCsv * 100) : 0}%; background: #94a3b8;"></div>
                </div>
            </div>

            <!-- 2. MEGNYITÁSOK -->
            <div style="background: var(--surface); border: 1px solid var(--border); border-top: 4px solid #38bdf8; border-radius: var(--radius-md); padding: 1.2rem;">
                <div style="font-size: 0.75rem; font-weight: 700; color: #38bdf8; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.35rem;">
                    2. Megnyitások (Open Rate)
                </div>
                <div style="font-size: 2.1rem; font-weight: 900; color: #38bdf8; line-height: 1.1;">
                    ${uniqueOpeners} <span style="font-size: 1.05rem; font-weight: 700; color: #7dd3fc;">(${openRate}%)</span>
                </div>
                <div style="margin-top: 0.55rem; font-size: 0.78rem; color: #94a3b8;">
                    Összes megnyitás: <strong style="color: #fff;">${totalOpens} db</strong> pixel esemény
                </div>
                <div style="margin-top: 0.4rem; height: 4px; background: rgba(255,255,255,0.08); border-radius: 2px; overflow: hidden;">
                    <div style="height: 100%; width: ${openRate}%; background: #38bdf8;"></div>
                </div>
            </div>

            <!-- 3. 50% GÖRGETŐK -->
            <div style="background: var(--surface); border: 1px solid var(--border); border-top: 4px solid #facc15; border-radius: var(--radius-md); padding: 1.2rem;">
                <div style="font-size: 0.75rem; font-weight: 700; color: #facc15; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.35rem;">
                    3. 50% Fölé Görgetők
                </div>
                <div style="font-size: 2.1rem; font-weight: 900; color: #facc15; line-height: 1.1;">
                    ${uniqueScrollers} <span style="font-size: 1.05rem; font-weight: 700; color: #fde047;">(${scrollRate}%)</span>
                </div>
                <div style="margin-top: 0.55rem; font-size: 0.78rem; color: #94a3b8;">
                    Megnyitók <strong style="color: #fff;">${scrollFromOpens}%</strong>-a görgetett a feléig
                </div>
                <div style="margin-top: 0.4rem; height: 4px; background: rgba(255,255,255,0.08); border-radius: 2px; overflow: hidden;">
                    <div style="height: 100%; width: ${scrollRate}%; background: #facc15;"></div>
                </div>
            </div>

            <!-- 4. ÉRTÉKAJÁNLATIG ELÉRŐK -->
            <div style="background: var(--surface); border: 1px solid var(--border); border-top: 4px solid #c084fc; border-radius: var(--radius-md); padding: 1.2rem;">
                <div style="font-size: 0.75rem; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.35rem;">
                    4. Értékajánlatig Elérők
                </div>
                <div style="font-size: 2.1rem; font-weight: 900; color: #c084fc; line-height: 1.1;">
                    ${uniquePricing} <span style="font-size: 1.05rem; font-weight: 700; color: #e9d5ff;">(${pricingRate}%)</span>
                </div>
                <div style="margin-top: 0.55rem; font-size: 0.78rem; color: #94a3b8;">
                    Látta az árat & értéket (pricing blokk)
                </div>
                <div style="margin-top: 0.4rem; height: 4px; background: rgba(255,255,255,0.08); border-radius: 2px; overflow: hidden;">
                    <div style="height: 100%; width: ${pricingRate}%; background: #c084fc;"></div>
                </div>
            </div>

            <!-- 5. LEADET ADÓK -->
            <div style="background: var(--surface); border: 1px solid var(--border); border-top: 4px solid #34d399; border-radius: var(--radius-md); padding: 1.2rem;">
                <div style="font-size: 0.75rem; font-weight: 700; color: #34d399; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.35rem;">
                    5. Leadet Adók (Konverzió)
                </div>
                <div style="font-size: 2.1rem; font-weight: 900; color: #34d399; line-height: 1.1;">
                    ${uniqueLeads} <span style="font-size: 1.05rem; font-weight: 700; color: #a7f3d0;">(${leadRate}%)</span>
                </div>
                <div style="margin-top: 0.55rem; font-size: 0.78rem; color: #94a3b8;">
                    Ajánlatot látók <strong style="color: #fff;">${leadFromPricing}%</strong>-a adott leadet!
                </div>
                <div style="margin-top: 0.4rem; height: 4px; background: rgba(255,255,255,0.08); border-radius: 2px; overflow: hidden;">
                    <div style="height: 100%; width: ${leadRate}%; background: #34d399;"></div>
                </div>
            </div>

        </div>

        <!-- VIZUÁLIS TÖLCSÉR FOLYAMAT ÁBRÁZOLÁS -->
        <div style="background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 1.25rem 1.5rem; margin-bottom: 1.5rem;">
            <div style="font-size: 0.92rem; font-weight: 800; color: #fff; margin-bottom: 1rem; display: flex; align-items: center; justify-content: space-between;">
                <span>📈 Tölcsér Lépések & Lemorzsolódás</span>
                <span style="font-size: 0.78rem; color: #94a3b8; font-weight: 500;">Bázis: ${baseCount} fő</span>
            </div>

            <div style="display: flex; flex-direction: column; gap: 0.85rem;">
                <!-- Step 1 -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 0.3rem;">
                        <span style="color: #fff; font-weight: 600;">1. Kiküldött e-mailek</span>
                        <span style="color: #94a3b8;">${sentCount} fő (100%)</span>
                    </div>
                    <div style="height: 10px; background: rgba(255,255,255,0.06); border-radius: 5px; overflow: hidden;">
                        <div style="height: 100%; width: 100%; background: #94a3b8;"></div>
                    </div>
                </div>

                <!-- Step 2 -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 0.3rem;">
                        <span style="color: #38bdf8; font-weight: 600;">2. E-mail megnyitása (Open Pixel)</span>
                        <span style="color: #7dd3fc;">${uniqueOpeners} fő (${openRate}%) &bull; ${totalOpens} megnyitás</span>
                    </div>
                    <div style="height: 10px; background: rgba(255,255,255,0.06); border-radius: 5px; overflow: hidden;">
                        <div style="height: 100%; width: ${openRate}%; background: #38bdf8;"></div>
                    </div>
                </div>

                <!-- Step 2.5 -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 0.3rem;">
                        <span style="color: #60a5fa; font-weight: 600;">→ Átkattintás a Kitérő oldalra</span>
                        <span style="color: #93c5fd;">${uniqueClickers} fő (${clickRate}%)</span>
                    </div>
                    <div style="height: 10px; background: rgba(255,255,255,0.06); border-radius: 5px; overflow: hidden;">
                        <div style="height: 100%; width: ${clickRate}%; background: #60a5fa;"></div>
                    </div>
                </div>

                <!-- Step 3 -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 0.3rem;">
                        <span style="color: #facc15; font-weight: 600;">3. Legalább 50%-ig görgetett a bemutatón</span>
                        <span style="color: #fde047;">${uniqueScrollers} fő (${scrollRate}%)</span>
                    </div>
                    <div style="height: 10px; background: rgba(255,255,255,0.06); border-radius: 5px; overflow: hidden;">
                        <div style="height: 100%; width: ${scrollRate}%; background: #facc15;"></div>
                    </div>
                </div>

                <!-- Step 4 -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 0.3rem;">
                        <span style="color: #c084fc; font-weight: 600;">4. Elérte az értékajánlatot (Ár & Csomag szekció)</span>
                        <span style="color: #e9d5ff;">${uniquePricing} fő (${pricingRate}%)</span>
                    </div>
                    <div style="height: 10px; background: rgba(255,255,255,0.06); border-radius: 5px; overflow: hidden;">
                        <div style="height: 100%; width: ${pricingRate}%; background: #c084fc;"></div>
                    </div>
                </div>

                <!-- Step 5 -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 0.3rem;">
                        <span style="color: #34d399; font-weight: 700;">5. Korai hozzáférés lead beküldése (Név + Email)</span>
                        <span style="color: #a7f3d0; font-weight: 700;">${uniqueLeads} fő (${leadRate}%)</span>
                    </div>
                    <div style="height: 10px; background: rgba(255,255,255,0.06); border-radius: 5px; overflow: hidden;">
                        <div style="height: 100%; width: ${leadRate}%; background: #34d399;"></div>
                    </div>
                </div>
            </div>
        </div>

        <!-- CÍMZETTI TÁBLÁZAT FEJLÉC ÉS SZŰRŐK -->
        <div style="background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 1.25rem 1.5rem;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.2rem;">
                <div>
                    <h3 style="font-size: 1.05rem; font-weight: 800; color: #fff; margin: 0;">
                        👥 Egyedi Címzetti Funnel Státuszok
                    </h3>
                    <div style="font-size: 0.8rem; color: #94a3b8; margin-top: 0.25rem;">
                        A CSV-ben szereplő ${recipients.length} vásárló egyedi lépései és pixelaktivitása
                    </div>
                </div>

                <div style="display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap;">
                    <!-- Keresőmező -->
                    <input type="text" 
                           placeholder="🔍 Keresés név, email vagy CID alapján..." 
                           oninput="handleKiteroSearch(event)" 
                           style="background: rgba(0,0,0,0.25); border: 1px solid var(--border); color: #fff; padding: 0.45rem 0.85rem; border-radius: 8px; font-size: 0.82rem; min-width: 250px;">

                    <!-- Szűrőgombok -->
                    <div style="display: flex; gap: 0.35rem;" id="kitero-filter-tabs">
                        <button class="mkt-tab ${kiteroRecipientFilter === 'all' ? 'active' : ''}" onclick="setKiteroRecipientFilter('all')" id="kitero-tab-all">Összes</button>
                        <button class="mkt-tab ${kiteroRecipientFilter === 'opened' ? 'active' : ''}" onclick="setKiteroRecipientFilter('opened')" id="kitero-tab-opened">Megnyitotta</button>
                        <button class="mkt-tab ${kiteroRecipientFilter === 'scrolled' ? 'active' : ''}" onclick="setKiteroRecipientFilter('scrolled')" id="kitero-tab-scrolled">Görgetett 50%</button>
                        <button class="mkt-tab ${kiteroRecipientFilter === 'pricing' ? 'active' : ''}" onclick="setKiteroRecipientFilter('pricing')" id="kitero-tab-pricing">Ajánlatig ért</button>
                        <button class="mkt-tab ${kiteroRecipientFilter === 'leads' ? 'active' : ''}" onclick="setKiteroRecipientFilter('leads')" id="kitero-tab-leads">🎯 Lead</button>
                    </div>
                </div>
            </div>

            <!-- Táblázat Konténer -->
            <div id="kitero-recipients-table-container">
                <!-- Rendered dynamically -->
            </div>
        </div>
    `;

    renderKiteroPwaBi();
    renderKiteroRecipientTable();
}

function renderKiteroRecipientTable() {
    const tableContainer = document.getElementById('kitero-recipients-table-container');
    if (!tableContainer || !kiteroFunnelData) return;

    let recipients = kiteroFunnelData.recipients || [];

    // Szűrés típus alapján
    if (kiteroRecipientFilter === 'opened') {
        recipients = recipients.filter(r => r.opened);
    } else if (kiteroRecipientFilter === 'scrolled') {
        recipients = recipients.filter(r => r.scrolled_50);
    } else if (kiteroRecipientFilter === 'pricing') {
        recipients = recipients.filter(r => r.viewed_pricing);
    } else if (kiteroRecipientFilter === 'leads') {
        recipients = recipients.filter(r => r.is_lead);
    }

    // Szűrés keresőkifejezés alapján
    if (kiteroSearchQuery) {
        recipients = recipients.filter(r => 
            (r.email || '').toLowerCase().includes(kiteroSearchQuery) ||
            (r.name || '').toLowerCase().includes(kiteroSearchQuery) ||
            (r.all_names || '').toLowerCase().includes(kiteroSearchQuery) ||
            (r.cid || '').toLowerCase().includes(kiteroSearchQuery)
        );
    }

    if (recipients.length === 0) {
        tableContainer.innerHTML = `
            <div style="text-align: center; padding: 2.5rem; color: #94a3b8; font-size: 0.88rem;">
                Nincs a szűrésnek megfelelő címzett.
            </div>
        `;
        return;
    }

    let rowsHtml = '';
    recipients.forEach(r => {
        const sentBadge = r.sent 
            ? `<span style="background: rgba(52, 211, 153, 0.15); color: #34d399; padding: 2px 7px; border-radius: 4px; font-size: 0.72rem; font-weight: 700;">✅ Igen</span>`
            : `<span style="background: rgba(148, 163, 184, 0.15); color: #94a3b8; padding: 2px 7px; border-radius: 4px; font-size: 0.72rem;">❌ Nem</span>`;

        const openBadge = r.opened
            ? `<span style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 700;">✅ Igen (${r.open_count}x)</span>`
            : `<span style="color: #64748b; font-size: 0.75rem;">❌ Nem</span>`;

        const scrollBadge = r.scrolled_50
            ? `<span style="background: rgba(250, 204, 21, 0.15); color: #facc15; padding: 2px 7px; border-radius: 4px; font-size: 0.75rem; font-weight: 700;">✅ Igen</span>`
            : `<span style="color: #64748b; font-size: 0.75rem;">❌ Nem</span>`;

        const pricingBadge = r.viewed_pricing
            ? `<span style="background: rgba(192, 132, 252, 0.15); color: #c084fc; padding: 2px 7px; border-radius: 4px; font-size: 0.75rem; font-weight: 700;">✅ Igen</span>`
            : `<span style="color: #64748b; font-size: 0.75rem;">❌ Nem</span>`;

        const leadBadge = r.is_lead
            ? `<span style="background: rgba(52, 211, 153, 0.22); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.4); padding: 3px 9px; border-radius: 4px; font-size: 0.78rem; font-weight: 800;">🎯 LEAD!</span>`
            : `<span style="color: #64748b; font-size: 0.75rem;">❌ Nem</span>`;

        rowsHtml += `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 0.83rem; transition: background 0.15s ease;" onmouseover="this.style.background='rgba(255,255,255,0.02)'" onmouseout="this.style.background='transparent'">
                <td style="padding: 0.75rem 0.6rem;">
                    <div style="font-weight: 700; color: #fff;">${r.name}</div>
                    <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 0.15rem;">${r.email}</div>
                    ${r.all_names && r.all_names !== r.name ? `<div style="font-size: 0.68rem; color: #64748b;">${r.all_names}</div>` : ''}
                </td>
                <td style="padding: 0.75rem 0.6rem;">
                    <code style="background: rgba(0,0,0,0.3); padding: 2px 5px; border-radius: 4px; color: #7dd3fc; font-size: 0.72rem;">${r.cid}</code>
                </td>
                <td style="padding: 0.75rem 0.6rem; text-align: center;">
                    ${sentBadge}
                </td>
                <td style="padding: 0.75rem 0.6rem; text-align: center;">
                    ${openBadge}
                </td>
                <td style="padding: 0.75rem 0.6rem; text-align: center;">
                    ${scrollBadge}
                </td>
                <td style="padding: 0.75rem 0.6rem; text-align: center;">
                    ${pricingBadge}
                </td>
                <td style="padding: 0.75rem 0.6rem; text-align: center;">
                    ${leadBadge}
                </td>
            </tr>
        `;
    });

    tableContainer.innerHTML = `
        <div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse; text-align: left;">
                <thead>
                    <tr style="border-bottom: 1px solid var(--border); font-size: 0.74rem; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em;">
                        <th style="padding: 0.65rem 0.6rem;">Címzett (Név & Email)</th>
                        <th style="padding: 0.65rem 0.6rem;">CID</th>
                        <th style="padding: 0.65rem 0.6rem; text-align: center;">Kiküldve?</th>
                        <th style="padding: 0.65rem 0.6rem; text-align: center;">Megnyitotta?</th>
                        <th style="padding: 0.65rem 0.6rem; text-align: center;">Görgetett 50%?</th>
                        <th style="padding: 0.65rem 0.6rem; text-align: center;">Elérte az ajánlatot?</th>
                        <th style="padding: 0.65rem 0.6rem; text-align: center;">Lead?</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>
        </div>
    `;
}
