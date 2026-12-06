const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { handleApproveActions } = require('../lib/admin/approve');
const { handleFoxpostCreation } = require('../lib/admin/foxpost');
const { handleGetLeadsData, handleSendLeadsEmail } = require('../lib/admin/leads-email');
const { handleFinanceData, handleRevolutUpload, getCreativeCsvData } = require('../lib/admin/finance');
const { handleAiAssistant } = require('../lib/admin/ai-assistant');
const { fetchFacebookOrganicPosts, CACHE_FILE_PATH } = require('../lib/admin/fetch_facebook_organic');
const { getKiteroFunnelData } = require('../lib/admin/kitero-funnel');
const { handleKpiDigest } = require('../lib/admin/kpi-digest');
const { handleKiteroDailyReport } = require('../lib/admin/kitero-daily-report');

const supabase = createClient(
    process.env.SUPABASE_URL || 'https://ncsathcqpvlrygkphced.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function getKiteroPwaBiData() {
    let events = [];
    let entitlements = [];
    let schemaReady = true;

    try {
        const { data: evData, error: evErr } = await supabase
            .from('kitero_events')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(2000);
        if (!evErr && evData) {
            events = evData;
        } else if (evErr) {
            schemaReady = false;
        }
    } catch (e) {
        schemaReady = false;
    }

    try {
        const { data: entData, error: entErr } = await supabase
            .from('kitero_entitlements')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(1000);
        if (!entErr && entData) {
            entitlements = entData;
        } else if (entErr) {
            schemaReady = false;
        }
    } catch (e) {
        schemaReady = false;
    }

    return {
        events,
        entitlements,
        schema_ready: schemaReady
    };
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const admin_secret = req.body?.admin_secret || req.query?.secret || req.query?.admin_secret;
    const type = req.body?.type || req.query?.type;
    const action = req.body?.action || req.query?.action;

    // Validate admin secret
    if (!admin_secret || admin_secret !== process.env.ADMIN_SECRET) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    try {
        // ── 0. AI ASSISTANT (GEMINI) ─────────────────────────────────────────
        if (type === 'ai_chat' || action === 'ai_chat' || type === 'ai_status' || action === 'ai_status') {
            return await handleAiAssistant(req, res);
        }

        // ── 0.5. KPI MONITORING & BUSINESS DIGEST ────────────────────────────
        if (type === 'kpi_digest' || action === 'kpi_digest' || action === 'send_kpi_push' || action === 'send_push') {
            return await handleKpiDigest(req, res);
        }

        // ── 0.6. KITÉRŐ NAPI CRON RIPORT (META + SUPABASE + GEMINI + PUSHBULLET)
        if (type === 'kitero_daily_push' || action === 'kitero_daily_push') {
            return await handleKiteroDailyReport(req, res, supabase);
        }

        // ── 1. LEADS EMAIL ACTIONS ───────────────────────────────────────────
        if (type === 'leads_email' || action === 'leads_email') {
            if (req.method === 'GET') {
                return await handleGetLeadsData(req, res);
            }
            if (req.method === 'POST') {
                return await handleSendLeadsEmail(req, res);
            }
        }

        // ── 2. REVOLUT CSV UPLOAD ────────────────────────────────────────────
        if (type === 'upload_revolut' || action === 'upload_revolut') {
            return await handleRevolutUpload(req, res);
        }

        // ── 3. FINANCE DATA ──────────────────────────────────────────────────
        if (type === 'finance') {
            return await handleFinanceData(req, res);
        }

        // ── 4. FEEDBACKS DATA ────────────────────────────────────────────────
        if (type === 'feedbacks') {
            const { data: feedbacks, error: fErr } = await supabase
                .from('feedbacks')
                .select('*, runs(id, name, serial_number, campaign, shipped, created_at, runners(name, email, phone))')
                .order('created_at', { ascending: false });

            if (fErr) throw fErr;

            return res.status(200).json({
                success: true,
                feedbacks: feedbacks || []
            });
        }

        // ── 4.5. FACEBOOK ORGANIC DATA ────────────────────────────────────────
        if (type === 'facebook_organic' || action === 'facebook_organic') {
            const force = req.body?.force_refresh === true || req.query?.force_refresh === 'true' || action === 'refresh_facebook_organic';
            let result = null;
            if (!force && fs.existsSync(CACHE_FILE_PATH)) {
                try {
                    result = JSON.parse(fs.readFileSync(CACHE_FILE_PATH, 'utf8'));
                    result.from_cache = true;
                } catch (e) {}
            }
            if (!result) {
                result = await fetchFacebookOrganicPosts({ forceRefresh: force });
            }
            return res.status(200).json(result);
        }

        // ── 4.6. VITASTEPS KITÉRŐ FUNNEL & PWA BI TRACKING DATA ──────────────
        if (type === 'kitero_funnel' || action === 'kitero_funnel') {
            const [funnelData, pwaBi] = await Promise.all([
                getKiteroFunnelData(),
                getKiteroPwaBiData()
            ]);
            return res.status(200).json({
                ...funnelData,
                kitero_pwa_bi: pwaBi
            });
        }

        if (type === 'kitero_pwa_bi' || action === 'kitero_pwa_bi') {
            const pwaBi = await getKiteroPwaBiData();
            return res.status(200).json({
                success: true,
                kitero_pwa_bi: pwaBi
            });
        }

        // ── 5. MARKETING & ANALYTICS DATA ────────────────────────────────────
        if (type === 'marketing' || type === 'analytics') {
            const creativeRows = getCreativeCsvData();
            const { data: dbMetrics, error: mErr } = await supabase
                .from('meta_daily_metrics')
                .select('*')
                .order('date', { ascending: false });

            if (mErr) console.error('Error fetching meta metrics:', mErr);

            const { data: orders, error: oErr } = await supabase
                .from('orders')
                .select('*')
                .eq('stripe_payment_status', 'paid')
                .order('created_at', { ascending: false });

            if (oErr) console.error('Error fetching orders:', oErr);

            const mergedMetrics = creativeRows.length > 0 ? creativeRows : (dbMetrics || []);
            const lastUpdated = mergedMetrics.length > 0 ? mergedMetrics[0].date : null;

            let analyticsSessions = [];
            let analyticsVisitors = [];
            let analyticsEvents = [];
            try {
                const { data: sData, error: sErr } = await supabase
                    .from('analytics_sessions')
                    .select('*')
                    .order('created_at', { ascending: false })
                    .limit(1000);
                if (sData && !sErr) analyticsSessions = sData;

                const { data: vData, error: vErr } = await supabase
                    .from('analytics_visitors')
                    .select('*')
                    .order('created_at', { ascending: false })
                    .limit(500);
                if (vData && !vErr) analyticsVisitors = vData;

                const { data: eData, error: eErr } = await supabase
                    .from('analytics_events')
                    .select('*')
                    .order('created_at', { ascending: false })
                    .limit(1500);
                if (eData && !eErr) analyticsEvents = eData;
            } catch (e) {
                // Table might not exist yet before SQL migration
            }

            return res.status(200).json({
                success: true,
                metrics: mergedMetrics,
                orders: orders || [],
                sessions: analyticsSessions,
                visitors: analyticsVisitors,
                events: analyticsEvents,
                lastUpdated
            });
        }

        // ── 6. FOXPOST PARCEL CREATION (POST) ────────────────────────────────
        if (action === 'foxpost_create' || action === 'create_foxpost') {
            return await handleFoxpostCreation(req, res);
        }

        // ── 7. RUN APPROVAL / REJECTION / SHIPPING ACTIONS (POST) ─────────────
        if (action && ['approve', 'reject', 'ship', 'update_shipment', 'ping'].includes(action)) {
            return await handleApproveActions(req, res);
        }

        // ── 8. DEFAULT: RUNS LIST & CAMPAIGNS CONFIG (GET) ───────────────────
        const { data: runs, error: rErr } = await supabase
            .from('runs')
            .select('*, runners(name, email, phone, billing_name, billing_address), shipments(*)')
            .order('created_at', { ascending: false });

        if (rErr) throw rErr;

        let campaignsConfig = null;
        try {
            const configPath = path.join(__dirname, '..', 'config', 'campaigns.json');
            if (fs.existsSync(configPath)) {
                campaignsConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
            }
        } catch (cErr) {
            console.warn('Could not read campaigns.json:', cErr);
        }

        return res.status(200).json({
            success: true,
            runs: runs || [],
            campaigns: campaignsConfig
        });

    } catch (err) {
        console.error('Admin API error:', err);
        return res.status(500).json({ error: err.message });
    }
};
