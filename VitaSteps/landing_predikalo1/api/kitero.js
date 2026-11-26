const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config();
const Stripe = require('stripe');
const { createClient } = require('@supabase/supabase-js');
const nodemailer = require('nodemailer');

const supabase = createClient(
    process.env.SUPABASE_URL || 'https://ncsathcqpvlrygkphced.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY
);

function getStripeClient(req, isTestFlag) {
    // Szigorú szabály: a teszt sandbox Stripe (STRIPE_TEST_KEY) KIZÁRÓLAG akkor aktiválódik,
    // ha a fizetés kifejezetten teszt oldalról / teszt üzemmódban (isTestFlag === true) indul!
    // Minden más esetben, beleértve az éles felhasználókat, a STRIPE_SECRET_KEY (éles Stripe) lép működésbe.
    const useTestKey = Boolean(isTestFlag);
    const stripeKey = useTestKey
        ? (process.env.STRIPE_TEST_KEY || process.env.STRIPE_SECRET_KEY)
        : process.env.STRIPE_SECRET_KEY;

    if (!stripeKey) {
        throw new Error(
            useTestKey
                ? 'A STRIPE_TEST_KEY nincs beállítva a szerveren.'
                : 'A STRIPE_SECRET_KEY nincs beállítva a szerveren.'
        );
    }

    return { stripe: Stripe(stripeKey), useTestKey };
}

function getRequestOrigin(req) {
    if (req.headers?.origin) return req.headers.origin;
    const host = req.headers?.host;
    if (host) {
        const proto = (host.includes('localhost') || host.includes('127.0.0.1')) ? 'http' : 'https';
        return `${proto}://${host}`;
    }
    return 'https://vitastepsss.vercel.app';
}

function getAuthSecret() {
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.STRIPE_SECRET_KEY;
    if (!secret) {
        throw new Error('Auth titkos kulcs (SUPABASE_SERVICE_ROLE_KEY / STRIPE_SECRET_KEY) nincs beállítva.');
    }
    return secret;
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
        return false;
    }
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) return false;
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derivedBuf.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, keyBuf);
}

function signAuthToken(payload) {
    const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', getAuthSecret()).update(data).digest('base64url');
    return `${data}.${sig}`;
}

function verifyAuthToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [data, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', getAuthSecret()).update(data).digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return null;
    }
    try {
        return JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    } catch (e) {
        return null;
    }
}

async function getUnlockedToursForEmail(cleanEmail) {
    const { data: rows, error } = await supabase
        .from('kitero_entitlements')
        .select('tour_id')
        .eq('email', cleanEmail)
        .eq('status', 'paid');

    if (error || !Array.isArray(rows)) return [];
    return [...new Set(rows.map(r => r.tour_id).filter(Boolean))];
}

// 1x1 transparent GIF (43 bytes standard tracking pixel)
const TRANSPARENT_GIF = Buffer.from(
    'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    'base64'
);

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();

    // GET requests: verify-cid or track-open
    if (req.method === 'GET') {
        let action = req.query?.action;
        let cid = req.query?.cid;

        if (!action && req.url) {
            try {
                const parsedUrl = new URL(req.url, 'http://localhost');
                action = parsedUrl.searchParams.get('action');
                cid = parsedUrl.searchParams.get('cid');
            } catch (e) {}
        }

        // GET /api/kitero?action=track-open&cid=xyz
        if (action === 'track-open') {
            const cleanCid = (cid && typeof cid === 'string') ? cid.trim() : null;

            if (cleanCid) {
                try {
                    await supabase
                        .from('analytics_events')
                        .insert({
                            session_id: `email_open_${cleanCid}_${Date.now()}`,
                            visitor_id: `cid_${cleanCid}`,
                            event_name: 'email_open',
                            event_data: {
                                cid: cleanCid,
                                user_agent: req.headers['user-agent'] || null,
                                ip: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || null
                            },
                            created_at: new Date().toISOString()
                        });
                } catch (err) {
                    console.error('Kitérő open tracking error:', err);
                }
            }

            res.setHeader('Content-Type', 'image/gif');
            res.setHeader('Content-Length', TRANSPARENT_GIF.length);
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            return res.status(200).end(TRANSPARENT_GIF);
        }

        // GET /api/kitero?action=verify-cid&cid=xyz
        if (action === 'verify-cid') {
            if (!cid || typeof cid !== 'string') {
                return res.status(400).json({ valid: false, error: 'Hiányzó kampányazonosító.' });
            }

            try {
                // Find matching recipient session or lead metadata
                const { data: eventMatch } = await supabase
                    .from('analytics_events')
                    .select('visitor_id, session_id, event_data, created_at')
                    .eq('event_name', 'email_click')
                    .filter('event_data->>cid', 'eq', cid)
                    .order('created_at', { ascending: false })
                    .limit(1);

                return res.status(200).json({
                    valid: true,
                    cid: cid,
                    found: !!(eventMatch && eventMatch.length > 0)
                });
            } catch (err) {
                return res.status(200).json({ valid: true, cid: cid });
            }
        }

        // GET /api/kitero?action=funnel-data
        if (action === 'funnel-data' || action === 'funnel-stats') {
            const { getKiteroFunnelData } = require('../lib/admin/kitero-funnel');
            const funnelData = await getKiteroFunnelData();
            return res.status(200).json(funnelData);
        }
        return res.status(400).json({ error: 'Érvénytelen GET művelet.' });
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const postAction = req.body?.action;

    // ── POST action: 'track_event' (Kitérő PWA Tracking with is_test) ────────
    if (postAction === 'track_event') {
        try {
            const {
                session_id,
                tour_id,
                event_type,
                stop_id,
                email,
                is_test,
                metadata
            } = req.body || {};

            if (!event_type || typeof event_type !== 'string') {
                return res.status(400).json({ error: 'Hiányzó event_type mező.' });
            }

            const cleanEmail = (email && typeof email === 'string' && email.includes('@'))
                ? email.trim().toLowerCase()
                : null;
            const parsedStopId = (stop_id !== undefined && stop_id !== null && stop_id !== '')
                ? parseInt(stop_id, 10)
                : null;

            const { error: insertErr } = await supabase
                .from('kitero_events')
                .insert({
                    session_id: session_id ? String(session_id) : null,
                    tour_id: tour_id ? String(tour_id) : null,
                    event_type: event_type.trim(),
                    stop_id: Number.isNaN(parsedStopId) ? null : parsedStopId,
                    email: cleanEmail,
                    is_test: Boolean(is_test),
                    metadata: (metadata && typeof metadata === 'object') ? metadata : {}
                });

            if (insertErr) {
                console.error('kitero_events insert error:', insertErr);
                return res.status(500).json({ error: 'Nem sikerült menteni az eseményt.' });
            }

            return res.status(200).json({ success: true });
        } catch (err) {
            console.error('Kitérő track_event error:', err);
            return res.status(500).json({ error: err.message });
        }
    }

    // ── POST action: 'create_checkout' (Stripe Checkout + Pending Entitlement)
    if (postAction === 'create_checkout') {
        try {
            const {
                email,
                name,
                tour_id,
                tos_accepted,
                session_id,
                is_test,
                tour_title,
                payment_method_intent
            } = req.body || {};

            if (!email || typeof email !== 'string' || !email.includes('@')) {
                return res.status(400).json({ error: 'Kérjük adj meg egy érvényes e-mail címet!' });
            }
            if (!tour_id || typeof tour_id !== 'string' || !tour_id.trim()) {
                return res.status(400).json({ error: 'Hiányzó túra azonosító (tour_id).' });
            }
            if (tos_accepted !== true) {
                return res.status(400).json({ error: 'A folytatáshoz el kell fogadnod az ÁSZF-et és az Adatkezelési tájékoztatót!' });
            }

            const cleanEmail = email.trim().toLowerCase();
            const cleanName = (name && typeof name === 'string') ? name.trim() : '';
            const cleanTourId = tour_id.trim();

            // ── DUPLA VÁSÁRLÁS VÉDELEM: Csak éles (nem teszt) tranzakcióknál blokkoljuk a duplikált fizetést,
            // hogy teszteléskor (is_test) szabadon lehessen új teszt sessiont indítani a Stripe felé! ──
            if (!is_test) {
                const { data: existingPaid, error: checkErr } = await supabase
                    .from('kitero_entitlements')
                    .select('id, access_token, tour_id, status')
                    .eq('email', cleanEmail)
                    .eq('tour_id', cleanTourId)
                    .eq('status', 'paid')
                    .eq('is_test', false)
                    .order('created_at', { ascending: false })
                    .limit(1)
                    .maybeSingle();

                if (existingPaid && existingPaid.access_token) {
                    console.log(`[Kitérő create_checkout] Dupla vásárlás megakadályozva: ${cleanEmail} már megvásárolta a(z) ${cleanTourId} sétát.`);
                    const authToken = signAuthToken({ email: cleanEmail, iat: Date.now() });
                    return res.status(200).json({
                        alreadyPurchased: true,
                        unlocked: true,
                        tour_id: cleanTourId,
                        token: existingPaid.access_token,
                        user: { email: cleanEmail, name: cleanName },
                        auth_token: authToken,
                        message: 'Ezzel az e-mail címmel már korábban megvásároltad ezt a sétát! A hozzáférésedet most automatikusan feloldottuk, újabb fizetésre nincs szükség.'
                    });
                }
            }

            const amountHuf = 3990;
            const accessToken = `kt_${crypto.randomBytes(24).toString('hex')}`;
            const { stripe, useTestKey } = getStripeClient(req, is_test);
            const isTestMode = Boolean(is_test) || useTestKey;
            const origin = getRequestOrigin(req);

            const successUrl = `${origin}/app/?tour=${encodeURIComponent(cleanTourId)}&stripe_session_id={CHECKOUT_SESSION_ID}`;
            const cancelUrl = `${origin}/app/?tour=${encodeURIComponent(cleanTourId)}&checkout_cancelled=1`;

            const productName = tour_title
                ? `VitaSteps Kitérő – ${tour_title}`
                : `VitaSteps Kitérő – Teljes Túra (${cleanTourId})`;

            const stripeSession = await stripe.checkout.sessions.create({
                payment_method_types: ['card'],
                customer_email: cleanEmail,
                billing_address_collection: 'auto',
                line_items: [
                    {
                        price_data: {
                            currency: 'huf',
                            product_data: {
                                name: productName,
                                description: 'Azonnali, korlátlan digitális hozzáférés a teljes audio sétához és minden megállóhoz.'
                            },
                            unit_amount: amountHuf * 100
                        },
                        quantity: 1
                    }
                ],
                mode: 'payment',
                success_url: successUrl,
                cancel_url: cancelUrl,
                allow_promotion_codes: true,
                metadata: {
                    email: cleanEmail,
                    name: cleanName,
                    tour_id: cleanTourId,
                    access_token: accessToken,
                    session_id: session_id ? String(session_id) : '',
                    payment_method_intent: payment_method_intent ? String(payment_method_intent) : 'standard',
                    is_test: isTestMode ? 'true' : 'false'
                }
            });

            const nowIso = new Date().toISOString();

            const { error: entErr } = await supabase
                .from('kitero_entitlements')
                .insert({
                    email: cleanEmail,
                    tour_id: cleanTourId,
                    access_token: accessToken,
                    stripe_session_id: stripeSession.id,
                    amount_huf: amountHuf,
                    status: 'pending',
                    is_test: isTestMode,
                    tos_accepted_at: nowIso
                });

            if (entErr) {
                console.error('kitero_entitlements insert error:', entErr);
            }

            const { error: evErr } = await supabase
                .from('kitero_events')
                .insert({
                    session_id: session_id ? String(session_id) : null,
                    tour_id: cleanTourId,
                    event_type: 'checkout_started',
                    email: cleanEmail,
                    is_test: isTestMode,
                    metadata: {
                        stripe_session_id: stripeSession.id,
                        amount_huf: amountHuf,
                        tos_accepted: true
                    }
                });

            if (evErr) {
                console.error('kitero_events checkout_started insert error:', evErr);
            }

            return res.status(200).json({
                checkoutUrl: stripeSession.url,
                sessionId: stripeSession.id
            });
        } catch (err) {
            console.error('Kitérő create_checkout error:', err);
            return res.status(500).json({ error: err.message || 'Hiba a fizetés indításakor.' });
        }
    }

    // ── POST action: 'verify_payment' (ADR-002 Client-Triggered Verification) ─
    if (postAction === 'verify_payment') {
        try {
            const { stripe_session_id, session_id, is_test } = req.body || {};

            if (!stripe_session_id || typeof stripe_session_id !== 'string') {
                return res.status(400).json({ unlocked: false, error: 'Hiányzó stripe_session_id.' });
            }

            const cleanStripeSessionId = stripe_session_id.trim();
            const isTestSession = cleanStripeSessionId.startsWith('cs_test_') || Boolean(is_test);
            const { stripe } = getStripeClient(req, isTestSession);

            const stripeSession = await stripe.checkout.sessions.retrieve(cleanStripeSessionId);

            if (!stripeSession || stripeSession.payment_status !== 'paid') {
                return res.status(200).json({
                    unlocked: false,
                    payment_status: stripeSession?.payment_status || 'unpaid'
                });
            }

            const meta = stripeSession.metadata || {};
            const resolvedEmail = (stripeSession.customer_details?.email || stripeSession.customer_email || meta.email || '').trim().toLowerCase();
            const resolvedTourId = (meta.tour_id || '').trim();
            const resolvedIsTest = isTestSession || meta.is_test === 'true';
            const resolvedAmountHuf = stripeSession.amount_total ? Math.round(stripeSession.amount_total / 100) : 3990;

            // Find existing entitlement by stripe_session_id
            const { data: existingEnt } = await supabase
                .from('kitero_entitlements')
                .select('*')
                .eq('stripe_session_id', cleanStripeSessionId)
                .maybeSingle();

            let finalAccessToken = existingEnt?.access_token || meta.access_token || `kt_${crypto.randomBytes(24).toString('hex')}`;
            let finalTourId = existingEnt?.tour_id || resolvedTourId;
            let finalEmail = existingEnt?.email || resolvedEmail;
            let wasAlreadyPaid = existingEnt?.status === 'paid';

            if (existingEnt) {
                if (!wasAlreadyPaid) {
                    await supabase
                        .from('kitero_entitlements')
                        .update({
                            status: 'paid',
                            amount_huf: resolvedAmountHuf
                        })
                        .eq('id', existingEnt.id);
                }
            } else {
                await supabase
                    .from('kitero_entitlements')
                    .insert({
                        email: finalEmail,
                        tour_id: finalTourId,
                        access_token: finalAccessToken,
                        stripe_session_id: cleanStripeSessionId,
                        amount_huf: resolvedAmountHuf,
                        status: 'paid',
                        is_test: resolvedIsTest,
                        tos_accepted_at: new Date().toISOString()
                    });
            }

            // Record purchase_completed once per Stripe session
            if (!wasAlreadyPaid) {
                await supabase
                    .from('kitero_events')
                    .insert({
                        session_id: (session_id || meta.session_id || null),
                        tour_id: finalTourId || null,
                        event_type: 'purchase_completed',
                        email: finalEmail || null,
                        is_test: resolvedIsTest,
                        metadata: {
                            stripe_session_id: cleanStripeSessionId,
                            amount_huf: resolvedAmountHuf
                        }
                    });
            }

            const finalAuthToken = finalEmail ? signAuthToken({ email: finalEmail, iat: Date.now() }) : null;

            return res.status(200).json({
                unlocked: true,
                access_token: finalAccessToken,
                tour_id: finalTourId,
                email: finalEmail,
                user: finalEmail ? { email: finalEmail, name: meta.name || null } : null,
                auth_token: finalAuthToken
            });
        } catch (err) {
            console.error('Kitérő verify_payment error:', err);
            return res.status(500).json({ unlocked: false, error: err.message });
        }
    }

    // ── POST action: 'check_access' (Entitlement lookup by token or email+tour)
    if (postAction === 'check_access') {
        try {
            const { token, access_token, email, tour_id } = req.body || {};
            const lookupToken = (token || access_token || '').trim();
            const cleanEmail = (email && typeof email === 'string') ? email.trim().toLowerCase() : '';
            const cleanTourId = (tour_id && typeof tour_id === 'string') ? tour_id.trim() : '';

            if (!lookupToken && (!cleanEmail || !cleanTourId)) {
                return res.status(400).json({ unlocked: false, error: 'Adj meg tokent vagy email + tour_id párost!' });
            }

            let query = supabase
                .from('kitero_entitlements')
                .select('access_token, tour_id, email, status, created_at')
                .eq('status', 'paid');

            if (lookupToken) {
                query = query.eq('access_token', lookupToken);
                if (cleanTourId) {
                    query = query.eq('tour_id', cleanTourId);
                }
            } else {
                query = query.eq('email', cleanEmail).eq('tour_id', cleanTourId);
            }

            const { data: match, error: checkErr } = await query
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (checkErr) {
                console.error('kitero_entitlements check_access error:', checkErr);
                return res.status(500).json({ unlocked: false, error: 'Adatbázis hiba a jogosultság ellenőrzésekor.' });
            }

            if (match) {
                const matchedEmail = match.email ? String(match.email).trim().toLowerCase() : cleanEmail;
                const authToken = matchedEmail ? signAuthToken({ email: matchedEmail, iat: Date.now() }) : null;

                // Ha e-mail alapján kérték a visszaállítást, küldjünk ki egy valódi Magic Link hozzáférési e-mailt is!
                if (!lookupToken && cleanEmail) {
                    try {
                        const smtpPassword = process.env.SMTP_PASSWORD;
                        if (smtpPassword) {
                            const transporter = nodemailer.createTransport({
                                host: 'smtp.gmail.com',
                                port: 465,
                                secure: true,
                                auth: {
                                    user: 'vitasteps.team@gmail.com',
                                    pass: smtpPassword
                                }
                            });
                            const origin = getRequestOrigin(req);
                            const accessUrl = `${origin}/app/?tour=${encodeURIComponent(match.tour_id)}&token=${encodeURIComponent(match.access_token)}`;

                            let tplHtmlPath = path.resolve(__dirname, '../kitero/email_templates/access_granted.html');
                            if (!fs.existsSync(tplHtmlPath)) {
                                tplHtmlPath = path.resolve(__dirname, '../email_templates/access_granted.html');
                            }
                            let htmlBody = fs.existsSync(tplHtmlPath) ? fs.readFileSync(tplHtmlPath, 'utf8') : '';
                            htmlBody = htmlBody
                                .replace(/\{\{first_name\}\}/g, 'Felfedező')
                                .replace(/\{\{tour_name\}\}/g, 'A Kisföldalatti Nyomában')
                                .replace(/\{\{access_url\}\}/g, accessUrl)
                                .replace(/\{\{email\}\}/g, matchedEmail);

                            await transporter.sendMail({
                                from: '"VitaSteps Kitérő" <vitasteps.team@gmail.com>',
                                to: matchedEmail,
                                subject: 'A korábbi sétád hozzáférési linkje – VitaSteps Kitérő',
                                html: htmlBody || `<p>Kedves Felfedező!</p><p>Itt van a korábban megvásárolt sétád azonnali hozzáférési linkje:</p><p><a href="${accessUrl}">${accessUrl}</a></p>`
                            });
                            console.log(`[Kitérő check_access] Magic link email kiküldve: ${matchedEmail}`);
                        }
                    } catch (mailErr) {
                        console.error('[Kitérő check_access] E-mail küldési hiba:', mailErr);
                    }
                }

                return res.status(200).json({
                    unlocked: true,
                    hasAccess: true,
                    access_token: match.access_token,
                    tour_id: match.tour_id,
                    email: match.email,
                    user: matchedEmail ? { email: matchedEmail, name: null } : null,
                    auth_token: authToken,
                    emailSent: Boolean(!lookupToken && cleanEmail)
                });
            }

            return res.status(200).json({ unlocked: false });
        } catch (err) {
            console.error('Kitérő check_access error:', err);
            return res.status(500).json({ unlocked: false, error: err.message });
        }
    }

    // ── POST action: 'auth_register' (Fiók regisztráció) ────────────────────
    if (postAction === 'auth_register') {
        try {
            const { email, password, name, tos_accepted, is_test } = req.body || {};

            if (!email || typeof email !== 'string' || !email.includes('@')) {
                return res.status(400).json({ ok: false, error: 'Kérjük adj meg egy érvényes e-mail címet!' });
            }
            if (!password || typeof password !== 'string' || password.length < 6) {
                return res.status(400).json({ ok: false, error: 'A jelszónak legalább 6 karakter hosszúnak kell lennie!' });
            }
            if (tos_accepted !== true) {
                return res.status(400).json({ ok: false, error: 'A regisztrációhoz el kell fogadnod az ÁSZF-et és az Adatkezelési tájékoztatót!' });
            }

            const cleanEmail = email.trim().toLowerCase();
            const cleanName = (name && typeof name === 'string' && name.trim()) ? name.trim() : null;

            const { data: existingUser, error: lookupErr } = await supabase
                .from('kitero_users')
                .select('id')
                .eq('email', cleanEmail)
                .maybeSingle();

            if (lookupErr) {
                console.error('kitero_users lookup error:', lookupErr);
                return res.status(500).json({ ok: false, error: 'Adatbázis hiba a regisztráció során.' });
            }

            if (existingUser) {
                return res.status(409).json({ ok: false, error: 'Ez az e-mail cím már regisztrálva van. Jelentkezz be!' });
            }

            const passwordHash = hashPassword(password);
            const nowIso = new Date().toISOString();

            const { error: insertErr } = await supabase
                .from('kitero_users')
                .insert({
                    email: cleanEmail,
                    name: cleanName,
                    password_hash: passwordHash,
                    tos_accepted_at: nowIso,
                    is_test: Boolean(is_test)
                });

            if (insertErr) {
                console.error('kitero_users insert error:', insertErr);
                if (insertErr.code === '23505') {
                    return res.status(409).json({ ok: false, error: 'Ez az e-mail cím már regisztrálva van. Jelentkezz be!' });
                }
                return res.status(500).json({ ok: false, error: 'Nem sikerült létrehozni a fiókot.' });
            }

            const unlockedTours = await getUnlockedToursForEmail(cleanEmail);
            const authToken = signAuthToken({ email: cleanEmail, iat: Date.now() });

            return res.status(200).json({
                ok: true,
                user: { email: cleanEmail, name: cleanName },
                auth_token: authToken,
                unlocked_tours: unlockedTours
            });
        } catch (err) {
            console.error('Kitérő auth_register error:', err);
            return res.status(500).json({ ok: false, error: err.message || 'Szerverhiba a regisztráció során.' });
        }
    }

    // ── POST action: 'auth_login' (Fiók bejelentkezés) ──────────────────────
    if (postAction === 'auth_login') {
        try {
            const { email, password } = req.body || {};

            if (!email || typeof email !== 'string' || !email.includes('@')) {
                return res.status(400).json({ ok: false, error: 'Kérjük adj meg egy érvényes e-mail címet!' });
            }
            if (!password || typeof password !== 'string') {
                return res.status(400).json({ ok: false, error: 'Kérjük add meg a jelszavad!' });
            }

            const cleanEmail = email.trim().toLowerCase();

            const { data: user, error: lookupErr } = await supabase
                .from('kitero_users')
                .select('email, name, password_hash')
                .eq('email', cleanEmail)
                .maybeSingle();

            if (lookupErr) {
                console.error('kitero_users login lookup error:', lookupErr);
                return res.status(500).json({ ok: false, error: 'Adatbázis hiba a bejelentkezés során.' });
            }

            if (!user || !verifyPassword(password, user.password_hash)) {
                return res.status(401).json({ ok: false, error: 'Hibás e-mail cím vagy jelszó.' });
            }

            const unlockedTours = await getUnlockedToursForEmail(user.email);
            const authToken = signAuthToken({ email: user.email, iat: Date.now() });

            return res.status(200).json({
                ok: true,
                user: { email: user.email, name: user.name },
                auth_token: authToken,
                unlocked_tours: unlockedTours
            });
        } catch (err) {
            console.error('Kitérő auth_login error:', err);
            return res.status(500).json({ ok: false, error: err.message || 'Szerverhiba a bejelentkezés során.' });
        }
    }

    // ── POST action: 'auth_me' (Munkamenet ellenőrzés) ──────────────────────
    if (postAction === 'auth_me') {
        try {
            const { auth_token } = req.body || {};
            const payload = verifyAuthToken(auth_token);

            if (!payload || !payload.email) {
                return res.status(401).json({ ok: false, error: 'Érvénytelen vagy lejárt munkamenet.' });
            }

            const cleanEmail = String(payload.email).trim().toLowerCase();

            const { data: user, error: lookupErr } = await supabase
                .from('kitero_users')
                .select('email, name')
                .eq('email', cleanEmail)
                .maybeSingle();

            if (lookupErr) {
                console.error('kitero_users auth_me lookup error:', lookupErr);
                return res.status(500).json({ ok: false, error: 'Adatbázis hiba a munkamenet ellenőrzésekor.' });
            }

            if (!user) {
                return res.status(401).json({ ok: false, error: 'A felhasználói fiók nem található.' });
            }

            const unlockedTours = await getUnlockedToursForEmail(user.email);

            return res.status(200).json({
                ok: true,
                user: { email: user.email, name: user.name },
                unlocked_tours: unlockedTours
            });
        } catch (err) {
            console.error('Kitérő auth_me error:', err);
            return res.status(500).json({ ok: false, error: err.message || 'Szerverhiba a munkamenet ellenőrzésekor.' });
        }
    }

    // POST /api/kitero: Handle Early Access / Waitlist Lead Submission
    try {
        const {
            name,
            email,
            cid,
            price_variant,
            hero_variant,
            cta_variant,
            visitor_id,
            session_id,
            feedback
        } = req.body || {};

        if (!email || typeof email !== 'string' || !email.includes('@')) {
            return res.status(400).json({ error: 'Kérjük adj meg egy érvényes e-mail címet!' });
        }

        const cleanEmail = email.trim().toLowerCase();
        const rawName = (name && typeof name === 'string' && name.trim().length > 0) ? name.trim() : 'Érdeklődő';
        const cleanName = (rawName.includes('@') || /^\+?\d[\d\s\-]{5,}$/.test(rawName)) ? 'Érdeklődő' : rawName;
        const cleanCid = (cid && typeof cid === 'string') ? cid.trim() : null;

        // 1. Check if user already converted in core VitaSteps
        let isConverted = false;
        try {
            const { data: existingRunner } = await supabase
                .from('runners')
                .select('id, runs(id)')
                .ilike('email', cleanEmail)
                .maybeSingle();

            if (existingRunner && existingRunner.runs && existingRunner.runs.length > 0) {
                isConverted = true;
            }
        } catch (e) {}

        // 2. Upsert runner for identity stitching
        await supabase
            .from('runners')
            .upsert(
                { email: cleanEmail, name: cleanName },
                { onConflict: 'email', ignoreDuplicates: false }
            );

        // 3. Insert or update lead in 'leads' table
        const leadPayload = {
            email: cleanEmail,
            name: cleanName,
            campaign: 'kitero_val_1',
            source: cleanCid ? `email_cid_${cleanCid}` : 'kitero_landing',
            converted: isConverted,
            converted_at: isConverted ? new Date().toISOString() : null,
            created_at: new Date().toISOString()
        };

        const { data: insertedLead } = await supabase
            .from('leads')
            .insert(leadPayload)
            .select('id')
            .maybeSingle();

        // 4. Log conversion event to analytics_events
        const effectiveVisitorId = visitor_id || (cleanCid ? `cid_${cleanCid}` : `v_${Date.now()}`);
        const effectiveSessionId = session_id || `s_kitero_${Date.now()}`;

        await supabase
            .from('analytics_events')
            .insert({
                session_id: effectiveSessionId,
                visitor_id: effectiveVisitorId,
                event_name: 'lead_submit',
                event_data: {
                    cid: cleanCid,
                    price_variant: price_variant || '3490',
                    hero_variant: hero_variant || 'A',
                    cta_variant: cta_variant || 'A',
                    feedback: feedback || null
                },
                created_at: new Date().toISOString()
            });

        // Update session flags if session_id was provided
        if (session_id) {
            await supabase
                .from('analytics_sessions')
                .update({
                    cta_clicked: true,
                    checkout_started: true,
                    lead_email: cleanEmail
                })
                .eq('session_id', session_id);
        }

        // 5. Send automated confirmation email
        try {
            const firstName = cleanName.split(/\s+/)[0] || 'Túrázó';
            await sendLeadConfirmationEmail(cleanEmail, firstName);
        } catch (mailErr) {
            console.error('Kitérő confirmation email error:', mailErr);
        }

        return res.status(200).json({
            success: true,
            message: 'Köszönjük! Sikeresen rögzítettük az érdeklődésedet a VitaSteps Kitérőre.'
        });

    } catch (err) {
        console.error('Kitérő API error:', err);
        return res.status(500).json({ error: 'Szerverhiba az adatok mentésekor. Kérjük próbáld újra!' });
    }
};

async function sendLeadConfirmationEmail(toEmail, firstName) {
    if (!process.env.SMTP_PASSWORD) {
        console.warn('SMTP_PASSWORD missing, skipping confirmation email');
        return;
    }

    const tplHtmlPath = path.resolve(__dirname, '../kitero/email_templates/lead_confirmation.html');
    const tplTxtPath = path.resolve(__dirname, '../kitero/email_templates/lead_confirmation.txt');

    let htmlBody = fs.existsSync(tplHtmlPath) ? fs.readFileSync(tplHtmlPath, 'utf8') : '';
    let txtBody = fs.existsSync(tplTxtPath) ? fs.readFileSync(tplTxtPath, 'utf8') : '';

    htmlBody = htmlBody.replace(/\{\{first_name\}\}/g, firstName);
    txtBody = txtBody.replace(/\{\{first_name\}\}/g, firstName);

    const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: {
            user: 'vitasteps.team@gmail.com',
            pass: process.env.SMTP_PASSWORD
        }
    });

    await transporter.sendMail({
        from: '"VitaSteps" <vitasteps.team@gmail.com>',
        to: toEmail,
        subject: 'Köszönjük az érdeklődésedet! – VitaSteps Kitérő',
        text: txtBody,
        html: htmlBody
    });
    console.log(`Confirmation email sent to ${toEmail}`);
}
