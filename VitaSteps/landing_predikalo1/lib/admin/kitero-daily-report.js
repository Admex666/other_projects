const PILOT_START_DATE = '2026-12-06';
const PILOT_START_ISO = '2026-12-06T00:00:00+01:00';

const PILOT_PLAN = {
    startDate: PILOT_START_DATE,
    totalBudgetHuf: 5000,
    totalDays: 5,
    dailyBudgetHuf: 1000,
    priceHuf: 3990,
    expectedTotals: {
        impressions: 3300,
        linkClicks: 68,
        appOpened: 54,
        stop1Started: 27,
        audioPlayed: 18,
        paywallViewed: 11,
        checkoutStarted: 3,
        purchases: 1
    },
    historicalMetaBaseline: {
        avgCpmHuf: 1386,
        autumnCpmRange: '1540-2099',
        avgLinkCtrPct: 2.05,
        avgLinkCpcHuf: 68,
        avgLpvPerClickPct: 79.6,
        avgPurchasePerLpvPct: 1.27
    }
};

function pct(num, den) {
    if (!den || den <= 0) return '0.0%';
    return `${((num / den) * 100).toFixed(1)}%`;
}

function ratioVsPlan(actual, target) {
    if (!target || target <= 0) return 'NaN';
    return `${((actual / target) * 100).toFixed(1)}%`;
}

function getActionValue(actions, types) {
    if (!Array.isArray(actions)) return 0;
    for (const t of types) {
        const found = actions.find((a) => a.action_type === t);
        if (found) return Number(found.value || 0);
    }
    return 0;
}

async function fetchKiteroMetaStats() {
    const token = process.env.META_ACCESS_TOKEN;
    const actId = process.env.META_AD_ACCOUNT_ID;

    if (!token || !actId) {
        return { configured: false, error: 'META_ACCESS_TOKEN vagy META_AD_ACCOUNT_ID hiányzik a szerver környezeti változóiból (Vercel)', spend: 0, impressions: 0, linkClicks: 0, lpv: 0, todaySpend: 0, campaigns: [] };
    }

    const fields = 'campaign_name,spend,impressions,inline_link_clicks,actions';
    const untilDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const timeRange = encodeURIComponent(JSON.stringify({ since: PILOT_START_DATE, until: untilDate }));
    const [maxRes, todayRes] = await Promise.all([
        fetch(`https://graph.facebook.com/v20.0/${actId}/insights?time_range=${timeRange}&level=campaign&limit=50&fields=${fields}&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(6000) }),
        fetch(`https://graph.facebook.com/v20.0/${actId}/insights?date_preset=today&level=campaign&limit=50&fields=${fields}&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(6000) })
    ]);

    const maxJson = await maxRes.json();
    const todayJson = await todayRes.json();

    if (maxJson.error) {
        return { configured: true, error: `Meta API hiba: ${maxJson.error.message}`, spend: 0, impressions: 0, linkClicks: 0, lpv: 0, todaySpend: 0, campaigns: [] };
    }

    const isKiteroCampaign = (name) => {
        const n = String(name || '').toLowerCase();
        return n.includes('kitero') || n.includes('kitérő');
    };

    const kiteroMax = (maxJson.data || []).filter((r) => isKiteroCampaign(r.campaign_name));
    const kiteroToday = (todayJson.data || []).filter((r) => isKiteroCampaign(r.campaign_name));

    let spend = 0, impressions = 0, linkClicks = 0, lpv = 0;
    for (const r of kiteroMax) {
        spend += Number(r.spend || 0);
        impressions += Number(r.impressions || 0);
        linkClicks += Number(r.inline_link_clicks || 0);
        lpv += getActionValue(r.actions, ['landing_page_view', 'omni_landing_page_view']);
    }

    let todaySpend = 0;
    for (const r of kiteroToday) {
        todaySpend += Number(r.spend || 0);
    }

    return {
        configured: true,
        spend: Math.round(spend),
        todaySpend: Math.round(todaySpend),
        impressions,
        linkClicks,
        lpv,
        campaigns: kiteroMax.map((c) => c.campaign_name)
    };
}

async function fetchKiteroLiveFunnel(supabase) {
    const [{ data: events }, { data: entitlements }] = await Promise.all([
        supabase
            .from('kitero_events')
            .select('event_type, session_id, created_at')
            .eq('is_test', false)
            .gte('created_at', PILOT_START_ISO)
            .limit(5000),
        supabase
            .from('kitero_entitlements')
            .select('amount_huf, status, created_at')
            .eq('is_test', false)
            .eq('status', 'paid')
            .gte('created_at', PILOT_START_ISO)
    ]);

    const countUniqueOrTotal = (types) => {
        const list = (events || []).filter((e) => types.includes(e.event_type));
        const sessions = new Set(list.map((e) => e.session_id).filter(Boolean));
        return sessions.size > 0 ? sessions.size : list.length;
    };

    const paidList = entitlements || [];
    const revenueHuf = paidList.reduce((acc, row) => acc + Number(row.amount_huf || PILOT_PLAN.priceHuf), 0);

    return {
        appOpened: countUniqueOrTotal(['app_opened']),
        stop1Started: countUniqueOrTotal(['stop_1_started', 'guest_preview_started']),
        audioPlayed: countUniqueOrTotal(['stop_1_audio_played']),
        paywallViewed: countUniqueOrTotal(['paywall_viewed']),
        checkoutStarted: countUniqueOrTotal(['checkout_started']),
        purchases: paidList.length,
        revenueHuf
    };
}

async function generateGeminiOpinion(metricsSummary) {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (!apiKey) {
        return 'GEMINI_API_KEY nincs beállítva, így az AI vélemény most kimaradt.';
    }

    const prompt = [
        'Te a VitaSteps Kitérő (digitális városi audio séta, 3 990 Ft, 1. megálló ingyenes) növekedési és marketing elemzője vagy.',
        'Ismert előfeltevések (5 000 Ft / 5 napos pilot terv = 1 000 Ft/nap):',
        '- Célzott teljes 5 napos tölcsér: 3 300 megjelenés -> 68 link kattintás (2.06% CTR, ~74 Ft CPC) -> 54 app megnyitás (79.4%) -> 27 db 1. megálló indítás (50%) -> 18 hang indítás (66.7%) -> 11 paywall (61.1%) -> 3 checkout (27.3%) -> 1-2 vásárlás.',
        '- STOP szabály: Link CTR < 1.0% vagy Link CPC > 130 Ft; vagy App -> 1. megálló < 25%; vagy 0 checkout és < 5 paywall.',
        '- PIVOT szabály: 20+ 1. megálló, 10+ paywall, 2-3+ checkout, de 0 vásárlás (árérzékenység / retargeting szükséges).',
        '- GO szabály: CTR >= 1.8%, 45+ app megnyitás, 20+ 1. megálló, 3+ checkout és 1-2+ vásárlás (2 vásárlásnál ROAS >= 1.6x).',
        '',
        'Aktuális objektív adatok (kizárólag éles forgalom):',
        JSON.stringify(metricsSummary, null, 2),
        '',
        'Írj egy tömör, 3-4 mondatos magyar nyelvű értékelést Pushbullet üzenetbe (egyszerű szöveg, markdown nélkül):',
        '1) Kezdj egy státusz címkével: [INDULÁS ELŐTT] / [GO] / [PIVOT] / [STOP]',
        '2) Értékeld, hogy a tervhez képest hol tart a tölcsér és mi a fő szűk keresztmetszet.',
        '3) Adj 1 konkrét javaslatot holnapra.'
    ].join('\n');

    const models = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
    for (const model of models) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(7000),
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.4,
                        maxOutputTokens: 2048
                    }
                })
            });
            const data = await res.json();
            const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            if (res.ok && text) return text;
        } catch (err) {
            console.warn(`[kitero-daily-report] Gemini (${model}) hiba:`, err.message);
        }
    }

    return 'A Gemini API átmenetileg nem válaszolt, nézd meg a fenti nyers számokat.';
}

async function sendPushbulletNote(title, body) {
    const token = process.env.PUSHBULLET_ACCESS_TOKEN;
    if (!token) {
        return { sent: false, reason: 'PUSHBULLET_ACCESS_TOKEN hiányzik' };
    }

    const res = await fetch('https://api.pushbullet.com/v2/pushes', {
        method: 'POST',
        headers: {
            'Access-Token': token,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ type: 'note', title, body })
    });

    if (!res.ok) {
        const errText = await res.text();
        return { sent: false, status: res.status, reason: errText };
    }

    return { sent: true };
}

async function handleKiteroDailyReport(req, res, supabase) {
    try {
        const dryRun = req.query?.dry_run === '1' || req.body?.dry_run === true;
        const [meta, funnel] = await Promise.all([
            fetchKiteroMetaStats(),
            fetchKiteroLiveFunnel(supabase)
        ]);

        const spendRatio = meta.spend > 0 ? meta.spend / PILOT_PLAN.totalBudgetHuf : 0;
        const expectedProRated = {
            impressions: Math.round(PILOT_PLAN.expectedTotals.impressions * spendRatio),
            linkClicks: Math.round(PILOT_PLAN.expectedTotals.linkClicks * spendRatio),
            appOpened: Math.round(PILOT_PLAN.expectedTotals.appOpened * spendRatio),
            stop1Started: Math.round(PILOT_PLAN.expectedTotals.stop1Started * spendRatio),
            audioPlayed: Math.round(PILOT_PLAN.expectedTotals.audioPlayed * spendRatio),
            paywallViewed: Math.round(PILOT_PLAN.expectedTotals.paywallViewed * spendRatio),
            checkoutStarted: Math.round(PILOT_PLAN.expectedTotals.checkoutStarted * spendRatio),
            purchases: +(PILOT_PLAN.expectedTotals.purchases * spendRatio).toFixed(1)
        };

        const ctr = pct(meta.linkClicks, meta.impressions);
        const cpc = meta.linkClicks > 0 ? Math.round(meta.spend / meta.linkClicks) : 0;
        const roas = meta.spend > 0 ? (funnel.revenueHuf / meta.spend).toFixed(2) : '0.00';

        const metricsSummary = {
            meta,
            funnel,
            rates: {
                ctr,
                cpcHuf: cpc,
                appPerClick: pct(funnel.appOpened, meta.linkClicks),
                stop1PerApp: pct(funnel.stop1Started, funnel.appOpened),
                audioPerStop1: pct(funnel.audioPlayed, funnel.stop1Started),
                paywallPerAudio: pct(funnel.paywallViewed, funnel.audioPlayed),
                checkoutPerPaywall: pct(funnel.checkoutStarted, funnel.paywallViewed),
                purchasePerApp: pct(funnel.purchases, funnel.appOpened),
                roas
            },
            budgetProgressPct: `${(spendRatio * 100).toFixed(1)}%`,
            expectedAtCurrentSpend: expectedProRated
        };

        const geminiOpinion = await generateGeminiOpinion(metricsSummary);
        const todayStr = new Date().toISOString().slice(0, 10);
        const title = `🧭 Kitérő Napi Riport (${todayStr})`;

        const campaignStatusText = meta.error
            ? `⚠️ ${meta.error}`
            : meta.campaigns.length > 0
                ? meta.campaigns.join(', ')
                : 'Még nincs aktív Kitérő kampány';

        const bodyLines = [
            `📅 Időszak: ${PILOT_START_DATE}-tól | Költés: ${meta.spend} / ${PILOT_PLAN.totalBudgetHuf} Ft (${metricsSummary.budgetProgressPct}) | Ma: ${meta.todaySpend} Ft`,
            `📣 Kampányok: ${campaignStatusText}`,
            '',
            '📊 TÉNY | Arányos terv (%) | Teljes terv (%):',
            `• Megjelenés: ${meta.impressions} | Ar: ${expectedProRated.impressions} (${ratioVsPlan(meta.impressions, expectedProRated.impressions)}) | Össz: ${PILOT_PLAN.expectedTotals.impressions} (${ratioVsPlan(meta.impressions, PILOT_PLAN.expectedTotals.impressions)})`,
            `• Kattintás: ${meta.linkClicks} (CTR ${ctr}, ${cpc} Ft) | Ar: ${expectedProRated.linkClicks} (${ratioVsPlan(meta.linkClicks, expectedProRated.linkClicks)}) | Össz: ${PILOT_PLAN.expectedTotals.linkClicks} (${ratioVsPlan(meta.linkClicks, PILOT_PLAN.expectedTotals.linkClicks)})`,
            `• App megnyitás: ${funnel.appOpened} | Ar: ${expectedProRated.appOpened} (${ratioVsPlan(funnel.appOpened, expectedProRated.appOpened)}) | Össz: ${PILOT_PLAN.expectedTotals.appOpened} (${ratioVsPlan(funnel.appOpened, PILOT_PLAN.expectedTotals.appOpened)})`,
            `• 1. megálló: ${funnel.stop1Started} (${metricsSummary.rates.stop1PerApp}) | Ar: ${expectedProRated.stop1Started} (${ratioVsPlan(funnel.stop1Started, expectedProRated.stop1Started)}) | Össz: ${PILOT_PLAN.expectedTotals.stop1Started} (${ratioVsPlan(funnel.stop1Started, PILOT_PLAN.expectedTotals.stop1Started)})`,
            `• Hang indítva: ${funnel.audioPlayed} (${metricsSummary.rates.audioPerStop1}) | Ar: ${expectedProRated.audioPlayed} (${ratioVsPlan(funnel.audioPlayed, expectedProRated.audioPlayed)}) | Össz: ${PILOT_PLAN.expectedTotals.audioPlayed} (${ratioVsPlan(funnel.audioPlayed, PILOT_PLAN.expectedTotals.audioPlayed)})`,
            `• Paywall: ${funnel.paywallViewed} (${metricsSummary.rates.paywallPerAudio}) | Ar: ${expectedProRated.paywallViewed} (${ratioVsPlan(funnel.paywallViewed, expectedProRated.paywallViewed)}) | Össz: ${PILOT_PLAN.expectedTotals.paywallViewed} (${ratioVsPlan(funnel.paywallViewed, PILOT_PLAN.expectedTotals.paywallViewed)})`,
            `• Checkout: ${funnel.checkoutStarted} (${metricsSummary.rates.checkoutPerPaywall}) | Ar: ${expectedProRated.checkoutStarted} (${ratioVsPlan(funnel.checkoutStarted, expectedProRated.checkoutStarted)}) | Össz: ${PILOT_PLAN.expectedTotals.checkoutStarted} (${ratioVsPlan(funnel.checkoutStarted, PILOT_PLAN.expectedTotals.checkoutStarted)})`,
            `• Vásárlás: ${funnel.purchases} db (${funnel.revenueHuf} Ft, ROAS ${roas}x) | Ar: ${expectedProRated.purchases} (${ratioVsPlan(funnel.purchases, expectedProRated.purchases)}) | Össz: ${PILOT_PLAN.expectedTotals.purchases} (${ratioVsPlan(funnel.purchases, PILOT_PLAN.expectedTotals.purchases)})`,
            '',
            '🤖 GEMINI VÉLEMÉNY:',
            geminiOpinion
        ];

        const body = bodyLines.join('\n');
        const pushResult = dryRun ? { sent: false, dryRun: true } : await sendPushbulletNote(title, body);

        const verbose = req.query?.verbose === '1' || dryRun;
        if (!verbose) {
            return res.status(200).json({
                success: true,
                title,
                pushResult
            });
        }

        return res.status(200).json({
            success: true,
            title,
            body,
            pushResult,
            metricsSummary
        });
    } catch (err) {
        console.error('[kitero-daily-report] Hiba:', err);
        return res.status(500).json({ success: false, error: err.message });
    }
}

module.exports = {
    handleKiteroDailyReport,
    PILOT_PLAN
};
