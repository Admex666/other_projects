const Stripe = require('stripe');
const { createClient } = require('@supabase/supabase-js');
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config();
const campaigns = require('../config/campaigns.json');

function parseDistanceKm(dist) {
    if (dist == null) return null;
    if (typeof dist === 'number') return dist;
    const s = String(dist).toLowerCase().trim();
    const slugMap = {
        'csaladi': 5,
        'családi': 5,
        'klasszikus': 10,
        'extra': 13,
        'felmaraton': 21,
        'félmaraton': 21,
        'ultra': 25
    };
    if (slugMap[s]) return slugMap[s];
    const match = s.match(/(\d+(?:[.,]\d+)?)/);
    return match ? parseFloat(match[1].replace(',', '.')) : null;
}

module.exports = async (req, res) => {
    if (req.method !== 'POST') {
        return res.status(405).send('Method Not Allowed');
    }

    const sig = req.headers['stripe-signature'];
    let event;

    try {
        let rawBody = req.body;
        if (rawBody === undefined || rawBody === null) {
            const chunks = [];
            for await (const chunk of req) {
                chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
            }
            rawBody = Buffer.concat(chunks);
        } else if (typeof rawBody !== 'string' && !Buffer.isBuffer(rawBody)) {
            rawBody = Buffer.from(JSON.stringify(rawBody));
        }

        // Detect test mode by peeking at raw body before signature verification
        // (livemode:false appears in the event JSON for test events)
        const rawBodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
        const isTestEvent = rawBodyStr.includes('"livemode":false') || rawBodyStr.includes('IsTest":"true');

        const stripeKey = isTestEvent
            ? process.env.STRIPE_TEST_KEY || process.env.STRIPE_SECRET_KEY
            : process.env.STRIPE_SECRET_KEY;
        const stripe = Stripe(stripeKey);

        // Select the correct webhook signing secret based on mode
        const webhookSecret = isTestEvent
            ? (process.env.STRIPE_TEST_WEBHOOK_SECRET || process.env.STRIPE_WEBHOOK_SECRET)
            : process.env.STRIPE_WEBHOOK_SECRET;

        if (webhookSecret && sig) {
            event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
        } else {
            event = JSON.parse(rawBodyStr);
        }
    } catch (err) {
        console.error('Webhook signature verification failed:', err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    console.log('Received Stripe Event Type:', event.type);

    if (event.type === 'checkout.session.completed') {
        const session = event.data.object;
        const metadata = session.metadata || {};
        console.log('Session metadata:', metadata);

        const isKiteroCheckout = Boolean(
            metadata.tour_id ||
            metadata.access_token ||
            (metadata.campaign && String(metadata.campaign).toLowerCase().includes('kitero')) ||
            (metadata.product_type === 'kitero')
        );

        if (isKiteroCheckout) {
            console.log('Detected VitaSteps Kitérő checkout. Processing entitlement, access email & invoice...');
            const kiteroEmail = (
                session.customer_details?.email ||
                session.customer_email ||
                metadata.email ||
                metadata.Email ||
                ''
            ).trim().toLowerCase();

            const tourId = (metadata.tour_id || 'm1').trim();
            const tourTitle = metadata.tour_title || (tourId === 'm1' ? 'A Kisföldalatti Nyomában' : tourId);
            const isTestTx = (metadata.is_test === 'true' || metadata.IsTest === 'true' || session.livemode === false);
            const totalPaidHuf = session.amount_total ? Math.round(session.amount_total / 100) : 3990;
            const customerName = (session.customer_details?.name || metadata.name || metadata.Name || 'Túrázó').trim();
            const firstName = customerName.split(/\s+/)[0] || 'Túrázó';
            const billingAddress = metadata.Szamlazasi_cim || metadata.Számlázási_cím || metadata.billing_address || '';

            try {
                const supabase = createClient(
                    process.env.SUPABASE_URL || 'https://ncsathcqpvlrygkphced.supabase.co',
                    process.env.SUPABASE_SERVICE_ROLE_KEY
                );

                // 1. SUPABASE ENTITLEMENT CHECK & UPSERT
                const { data: existingEnt } = await supabase
                    .from('kitero_entitlements')
                    .select('*')
                    .eq('stripe_session_id', session.id)
                    .maybeSingle();

                let accessToken = existingEnt?.access_token || metadata.access_token || `kt_${crypto.randomBytes(24).toString('hex')}`;
                let wasAlreadyPaid = existingEnt?.status === 'paid';

                if (existingEnt) {
                    if (!wasAlreadyPaid) {
                        await supabase
                            .from('kitero_entitlements')
                            .update({
                                status: 'paid',
                                amount_huf: totalPaidHuf
                            })
                            .eq('id', existingEnt.id);
                    }
                } else {
                    const { error: insErr } = await supabase
                        .from('kitero_entitlements')
                        .insert({
                            email: kiteroEmail,
                            tour_id: tourId,
                            access_token: accessToken,
                            stripe_session_id: session.id,
                            amount_huf: totalPaidHuf,
                            status: 'paid',
                            is_test: isTestTx,
                            tos_accepted_at: new Date().toISOString()
                        });
                    if (insErr) {
                        console.error('Supabase kitero_entitlements insert error:', insErr);
                    }
                }

                // 1b. Log purchase_completed event if not yet paid
                if (!wasAlreadyPaid) {
                    const sessionIdParam = metadata.session_id || session.id;
                    await supabase
                        .from('kitero_events')
                        .insert({
                            session_id: sessionIdParam ? String(sessionIdParam) : null,
                            tour_id: tourId,
                            event_type: 'purchase_completed',
                            email: kiteroEmail || null,
                            is_test: isTestTx,
                            metadata: {
                                stripe_session_id: session.id,
                                amount_huf: totalPaidHuf,
                                source: 'stripe_webhook'
                            }
                        });
                }

                // 2. SZÁMLÁZZ.HU INVOICE FOR KITÉRŐ
                console.log('Generating Számlázz.hu invoice for Kitérő...');
                const rawSzamlaKey = isTestTx
                    ? process.env.SZAMLAZZ_TEST_KEY
                    : (process.env.SZAMLAZZ_PROD_KEY || process.env.SZAMLAZZ_AGENT_KEY);
                const szamlaKey = rawSzamlaKey ? rawSzamlaKey.toString().trim() : '';

                if (szamlaKey) {
                    let zip = '1000';
                    let city = 'Budapest';
                    let street = billingAddress || 'Külföld';

                    const addrMatch = (billingAddress || '').match(/^(\d{4})[,\s]+([A-Za-záéíóöőúüűÁÉÍÓÖŐÚÜŰ\s\-]+?)[,\s]+(.*)$/);
                    if (addrMatch) {
                        zip = addrMatch[1];
                        city = addrMatch[2].trim ? addrMatch[2].trim() : addrMatch[2];
                        street = addrMatch[3];
                    }

                    const today = new Date().toISOString().split('T')[0];
                    const itemMegnevezes = `VitaSteps Kitérő – ${tourTitle}`;

                    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<xmlszamla xmlns="http://www.szamlazz.hu/xmlszamla" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.szamlazz.hu/xmlszamla https://www.szamlazz.hu/szamla/docs/xmlszamla.xsd">
  <beallitasok>
    <szamlaagentkulcs>${szamlaKey}</szamlaagentkulcs>
    <eszamla>true</eszamla>
    <szamlaLetoltes>false</szamlaLetoltes>
    <valaszVerzio>2</valaszVerzio>
  </beallitasok>
  <fejlec>
    <keltDatum>${today}</keltDatum>
    <teljesitesDatum>${today}</teljesitesDatum>
    <fizetesiHataridoDatum>${today}</fizetesiHataridoDatum>
    <fizmod>Bankkártya</fizmod>
    <penznem>HUF</penznem>
    <szamlaNyelve>hu</szamlaNyelve>
    <megjegyzes>Biztonságos Stripe kártyás fizetés (VitaSteps Kitérő).</megjegyzes>
    <arfolyamBank>MNB</arfolyamBank>
    <arfolyam>1.0</arfolyam>
    <fizetve>true</fizetve>
  </fejlec>
  <elado>
    <bank>OTP Bank</bank>
    <bankszamlaszam>11773004-00000000-00000000</bankszamlaszam>
  </elado>
  <vevo>
    <nev>${customerName}</nev>
    <irsz>${zip}</irsz>
    <telepules>${city}</telepules>
    <cim>${street}</cim>
    <email>${kiteroEmail}</email>
    <sendEmail>true</sendEmail>
  </vevo>
  <tetelek>
    <tetel>
      <megnevezes>${itemMegnevezes}</megnevezes>
      <mennyiseg>1.0</mennyiseg>
      <mennyisegiEgyseg>db</mennyisegiEgyseg>
      <nettoEgysegar>${totalPaidHuf}</nettoEgysegar>
      <afakulcs>AAM</afakulcs>
      <nettoErtek>${totalPaidHuf}</nettoErtek>
      <afaErtek>0</afaErtek>
      <bruttoErtek>${totalPaidHuf}</bruttoErtek>
    </tetel>
  </tetelek>
</xmlszamla>`;

                    const endpoint = 'https://www.szamlazz.hu/szamla/';
                    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
                    const bodyParts = [
                        `--${boundary}`,
                        'Content-Disposition: form-data; name="action-xmlagentxmlfile"; filename="invoice.xml"',
                        'Content-Type: text/xml',
                        '',
                        xml,
                        `--${boundary}--`,
                        ''
                    ];

                    const szResponse = await fetch(endpoint, {
                        method: 'POST',
                        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
                        body: bodyParts.join('\r\n')
                    });

                    const resText = await szResponse.text();
                    console.log('Kitérő Számlázz.hu response status:', szResponse.status);
                    if (resText.includes('<sikeres>true</sikeres>')) {
                        console.log('Kitérő Számlázz.hu invoice generated successfully.');
                    } else {
                        console.error('Kitérő Számlázz.hu error:', resText);
                    }
                } else {
                    console.warn('Számlázz.hu credentials not set, skipping Kitérő invoice.');
                }

                // 3. SEND ACCESS EMAIL (Kitérő HTML template)
                const smtpPassword = process.env.SMTP_PASSWORD;
                if (smtpPassword && kiteroEmail) {
                    console.log('Sending Kitérő access email to:', kiteroEmail);
                    const transporter = nodemailer.createTransport({
                        host: 'smtp.gmail.com',
                        port: 465,
                        secure: true,
                        auth: {
                            user: 'vitasteps.team@gmail.com',
                            pass: smtpPassword
                        }
                    });

                    const appBaseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'https://vitastepsss.vercel.app';
                    const accessUrl = `${appBaseUrl}/app/?tour=${encodeURIComponent(tourId)}&access_token=${encodeURIComponent(accessToken)}`;

                    let tplHtmlPath = path.resolve(__dirname, '../kitero/email_templates/access_granted.html');
                    if (!fs.existsSync(tplHtmlPath)) {
                        tplHtmlPath = path.resolve(__dirname, '../email_templates/access_granted.html');
                    }
                    let tplTxtPath = path.resolve(__dirname, '../kitero/email_templates/access_granted.txt');
                    if (!fs.existsSync(tplTxtPath)) {
                        tplTxtPath = path.resolve(__dirname, '../email_templates/access_granted.txt');
                    }

                    let htmlBody = fs.existsSync(tplHtmlPath) ? fs.readFileSync(tplHtmlPath, 'utf8') : '';
                    let txtBody = fs.existsSync(tplTxtPath) ? fs.readFileSync(tplTxtPath, 'utf8') : '';

                    htmlBody = htmlBody
                        .replace(/\{\{first_name\}\}/g, firstName)
                        .replace(/\{\{tour_name\}\}/g, tourTitle)
                        .replace(/\{\{access_url\}\}/g, accessUrl)
                        .replace(/\{\{email\}\}/g, kiteroEmail);

                    txtBody = txtBody
                        .replace(/\{\{first_name\}\}/g, firstName)
                        .replace(/\{\{tour_name\}\}/g, tourTitle)
                        .replace(/\{\{access_url\}\}/g, accessUrl)
                        .replace(/\{\{email\}\}/g, kiteroEmail);

                    await transporter.sendMail({
                        from: '"VitaSteps Kitérő" <vitasteps.team@gmail.com>',
                        to: kiteroEmail,
                        subject: `🗝️ Hozzáférés a sétádhoz: ${tourTitle} – VitaSteps Kitérő`,
                        text: txtBody,
                        html: htmlBody
                    });
                    console.log('Kitérő access email sent successfully.');
                } else {
                    console.warn('SMTP_PASSWORD or email missing, skipping Kitérő access email.');
                }

                return res.status(200).json({ received: true, type: 'kitero_processed' });

            } catch (kErr) {
                console.error('Error processing Kitérő webhook session:', kErr);
                return res.status(500).send(`Kitérő Webhook Error: ${kErr.message}`);
            }
        }

        // ── PARSE METADATA (core VitaSteps medals format) ──────────────────
        const email = (metadata.Email || '').trim().toLowerCase();
        const phone = metadata.Telefon || '';
        const billingAddress = metadata.Szamlazasi_cim || metadata.Számlázási_cím || '';
        const deliveryMethod = metadata.Szallitas || 'foxpost';
        const parcelName = metadata.Csomagpont_neve || '';
        const parcelAddress = metadata.Csomagpont_cim || metadata.Csomagpont_cím || '';
        const parcelId = metadata.Csomagpont_id || '';
        const homeAddress = metadata.Hazhoz_cim || '';
        const referredBy = (metadata.Ajanlо_Email || metadata['Ajánló_Email'] || '').trim().toLowerCase();
        const utmCampaign = metadata.Utm_Campaign || metadata.utm_campaign || null;
        const utmContent = metadata.Utm_Content || metadata.utm_content || null;
        const referralsRedeemed = parseInt(metadata.Referrals_Redeemed || metadata.referrals_redeemed || '0', 10);
        // Find campaign robustly matching any variation of 'kampany' or 'campaign' (case-insensitive, handles cyrillic typos)
        let campaign = 'predikaloszek';
        for (const key of Object.keys(metadata)) {
            const lowerKey = key.toLowerCase();
            if (lowerKey.includes('kampany') || lowerKey.includes('campaign') || lowerKey.includes('kampány')) {
                campaign = metadata[key];
                break;
            }
        }
        const isTestTx = (metadata.IsTest === 'true' || session.livemode === false);

        // Parse medals JSON (new) or fall back to old single-medal format
        let medals = [];
        try {
            medals = JSON.parse(metadata.Medaliok || '[]');
        } catch {
            medals = [];
        }

        // Fallback for old single-medal format
        if (medals.length === 0) {
            const legacyName = metadata.Név || '';
            const legacyDist = metadata.Táv || '';
            if (legacyName) {
                medals = [{ name: legacyName, distance: legacyDist }];
            }
        }

        if (!email || medals.length === 0) {
            console.error('Missing email or medals in checkout metadata.');
            return res.status(200).json({ received: true, error: 'Missing metadata' });
        }

        const campaignKey = (campaign === 'predikaloszek' || campaign === 'predikalo') ? 'predikaloszek' : 'pilis';
        const config = campaigns[campaignKey];
        const campaignName = config.name;
        const medalPrice = config.price;
        const totalPaid = session.amount_total
            ? Math.round(session.amount_total / 100) // Stripe no-decimal for HUF = already in HUF
            : medalPrice * medals.length + (deliveryMethod === 'home' ? 1200 : 0);

        // The first medal's contact info is used for the "buyer"
        const primaryName = medals[0].name;
        const firstName = primaryName.trim().split(/\s+/).pop() || primaryName;
        const shippingDisplay = deliveryMethod === 'home'
            ? `Házhozszállítás: ${homeAddress || billingAddress}`
            : `FOXPOST: ${parcelName} – ${parcelAddress}`;

        const submittedAt = new Date().toLocaleString('hu-HU', { timeZone: 'Europe/Budapest' });
        const sessionId = session.id || `stripe_${Date.now()}`;

        try {
            // ── 1. SUPABASE DATABASE TRANSACTION ─────────────────────────────
            console.log('Syncing payment data to Supabase...');
            const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

            // 1a. Upsert runner details
            const { data: runnerData, error: runnerErr } = await supabase
                .from('runners')
                .upsert({
                    email: email.toLowerCase(),
                    name: primaryName,
                    phone: phone || null,
                    billing_address: billingAddress || null,
                    billing_name: primaryName
                }, { onConflict: 'email' })
                .select()
                .single();

            if (runnerErr) {
                console.error('Supabase runner upsert error:', runnerErr);
                throw runnerErr;
            }

            // 1b. Create the order
            const { data: orderData, error: orderErr } = await supabase
                .from('orders')
                .insert({
                    runner_id: runnerData.id,
                    stripe_session_id: sessionId,
                    stripe_payment_status: session.payment_status || 'paid',
                    amount_total: totalPaid,
                    currency: session.currency || 'HUF',
                    campaign: campaign || null,
                    utm_campaign: utmCampaign || null,
                    utm_content: utmContent || null,
                    referrals_redeemed: referralsRedeemed,
                    is_test: isTestTx,
                    billing_name: primaryName,
                    billing_email: email,
                    billing_address: billingAddress || null
                })
                .select()
                .single();

            if (orderErr) {
                console.error('Supabase orders insert error:', orderErr);
                throw orderErr;
            }

            // 1b-2. Log Purchase to Analytics Engine
            try {
                const metaAdId = metadata.Meta_Ad_Id || metadata.meta_ad_id || null;
                const metaAdsetId = metadata.Meta_Adset_Id || metadata.meta_adset_id || null;
                const metaCampaignId = metadata.Meta_Campaign_Id || metadata.meta_campaign_id || null;
                const visitorId = metadata.Visitor_Id || metadata.visitor_id || null;
                const analyticsSessionId = metadata.Analytics_Session_Id || metadata.session_id || null;

                if (visitorId && analyticsSessionId) {
                    const { processAnalyticsEvent } = require('../lib/analytics');
                    await processAnalyticsEvent({
                        visitor_id: visitorId,
                        session_id: analyticsSessionId,
                        event_name: 'purchase',
                        event_data: {
                            order_id: sessionId,
                            amount: totalPaid,
                            medals_count: medals.length,
                            campaign: campaignKey
                        },
                        url_params: {
                            meta_ad_id: metaAdId,
                            meta_adset_id: metaAdsetId,
                            meta_campaign_id: metaCampaignId,
                            utm_content: utmContent,
                            utm_campaign: utmCampaign
                        }
                    });
                }
            } catch (anErr) {
                console.warn('Analytics purchase webhook logging warning:', anErr.message);
            }

            // 1b-3. Mark lead as converted if this customer was a lead
            try {
                const leadId = metadata.Lead_Id || metadata.lead_id || null;
                if (leadId) {
                    await supabase.from('leads').update({
                        converted: true,
                        converted_at: new Date().toISOString()
                    }).eq('id', leadId);
                }
                if (email) {
                    await supabase.from('leads').update({
                        converted: true,
                        converted_at: new Date().toISOString()
                    }).eq('email', email.toLowerCase());
                }
            } catch (leadUpdateErr) {
                console.warn('Optional lead conversion update skipped/warning in webhook:', leadUpdateErr.message);
            }

            // 1c. Create runs and shipments for each medal
            const suffix = config.prefix + (isTestTx ? '-TEST' : '');
            const limit = config.limit;

            const { data: existingRuns, error: fetchErr } = await supabase
                .from('runs')
                .select('serial_number')
                .eq('is_test', isTestTx)
                .ilike('serial_number', `%${suffix}`);

            if (fetchErr) {
                console.error('Supabase fetch error:', fetchErr);
            }

            const existingSerials = (existingRuns || [])
                .map(r => {
                    const match = (r.serial_number || '').match(/#(\d+)\//);
                    return match ? parseInt(match[1]) : 0;
                });
            let nextSerial = existingSerials.length > 0 ? Math.max(...existingSerials) + 1 : 1;

            for (const medal of medals) {
                const paddedRank = nextSerial.toString().padStart(3, '0');
                const serialNumber = `#${paddedRank}/${limit}${suffix}`;

                const runObj = {
                    runner_id: runnerData.id,
                    order_id: orderData.id,
                    name: medal.name,
                    completed: false,
                    completion_date: null,
                    shipped: false,
                    received_date: null,
                    serial_number: serialNumber,
                    distance_km: parseDistanceKm(medal.distance),
                    campaign: campaign || null,
                    is_test: isTestTx,
                    // Keep legacy columns for backward compatibility before database migration
                    stripe_session_id: sessionId,
                    referred_by: referredBy || null
                };

                const { data: runData, error: dbErr } = await supabase
                    .from('runs')
                    .upsert(runObj, { onConflict: 'serial_number' })
                    .select()
                    .single();

                if (dbErr) {
                    console.error(`Supabase runs upsert error for medal ${nextSerial}:`, dbErr);
                    nextSerial++;
                    continue;
                } else {
                    console.log(`Runner synced: ${serialNumber} – ${medal.name}`);
                }

                // 1d. Create shipment entry for this run
                const shipmentObj = {
                    run_id: runData.id,
                    method: deliveryMethod || null,
                    phone: phone || null,
                    parcel_id: parcelId || null,
                    parcel_name: parcelName || null,
                    parcel_address: parcelAddress || null,
                    home_address: homeAddress || null,
                    shipped: false,
                    received: false
                };

                const { error: shipErr } = await supabase
                    .from('shipments')
                    .upsert(shipmentObj, { onConflict: 'run_id' });

                if (shipErr) {
                    console.error(`Supabase shipments upsert error for run ${runData.id}:`, shipErr);
                }

                nextSerial++;
            }

            // ── 3. SZÁMLÁZZ.HU INVOICE ────────────────────────────────────
            console.log('Generating Számlázz.hu invoice...');
            const rawSzamlaKey = isTestTx
                ? process.env.SZAMLAZZ_TEST_KEY
                : (process.env.SZAMLAZZ_PROD_KEY || process.env.SZAMLAZZ_AGENT_KEY);
            const szamlaKey = rawSzamlaKey ? rawSzamlaKey.toString().trim() : '';

            if (szamlaKey) {
                let zip = '1000';
                let city = 'Budapest';
                let street = billingAddress || 'Külföld';

                const addrMatch = (billingAddress || '').match(/^(\d{4})[,\s]+([A-Za-záéíóöőúüűÁÉÍÓÖŐÚÜŰ\s\-]+?)[,\s]+(.*)$/);
                if (addrMatch) {
                    zip = addrMatch[1];
                    city = addrMatch[2].trim ? addrMatch[2].trim() : addrMatch[2];
                    street = addrMatch[3];
                }

                const today = new Date().toISOString().split('T')[0];

                // Build line items for invoice from Stripe line_items (preserves exact discounts and quantities)
                let stripeItems = [];
                try {
                    const lineItemsResp = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100 });
                    stripeItems = lineItemsResp.data || [];
                } catch (liErr) {
                    console.warn('Could not list line items in webhook:', liErr.message);
                }

                let invoiceItems = '';
                if (stripeItems.length > 0) {
                    invoiceItems = stripeItems.map(item => {
                        const rawDesc = (item.description || '').toLowerCase();
                        let itemName = (campaignKey === 'pilis') ? 'Nagy-Kevély csillagai érem' : 'Prédikálószék érem';
                        if (rawDesc.includes('szállítás') || rawDesc.includes('posta') || rawDesc.includes('házhoz')) {
                            itemName = 'Házhozszállítás (Magyar Posta)';
                        }
                        const qty = item.quantity || 1;
                        const totalAmountHuf = Math.round((item.amount_total || 0) / 100);
                        const unitAmountHuf = qty > 0 ? Math.round(totalAmountHuf / qty) : totalAmountHuf;

                        return `    <tetel>
      <megnevezes>${itemName}</megnevezes>
      <mennyiseg>${qty}.0</mennyiseg>
      <mennyisegiEgyseg>db</mennyisegiEgyseg>
      <nettoEgysegar>${unitAmountHuf}</nettoEgysegar>
      <afakulcs>AAM</afakulcs>
      <nettoErtek>${totalAmountHuf}</nettoErtek>
      <afaErtek>0</afaErtek>
      <bruttoErtek>${totalAmountHuf}</bruttoErtek>
    </tetel>`;
                    }).join('\n');
                } else {
                    const singlePrice = medals.length > 0 ? Math.round((totalPaid - (deliveryMethod === 'home' ? 1200 : 0)) / medals.length) : medalPrice;
                    const cleanMedalName = (campaignKey === 'pilis') ? 'Nagy-Kevély csillagai érem' : 'Prédikálószék érem';
                    const medalItems = medals.map(medal =>
                        `    <tetel>
      <megnevezes>${cleanMedalName}</megnevezes>
      <mennyiseg>1.0</mennyiseg>
      <mennyisegiEgyseg>db</mennyisegiEgyseg>
      <nettoEgysegar>${singlePrice}</nettoEgysegar>
      <afakulcs>AAM</afakulcs>
      <nettoErtek>${singlePrice}</nettoErtek>
      <afaErtek>0</afaErtek>
      <bruttoErtek>${singlePrice}</bruttoErtek>
    </tetel>`
                    ).join('\n');

                    const shippingItem = deliveryMethod === 'home' ? `
    <tetel>
      <megnevezes>Házhozszállítás (Magyar Posta)</megnevezes>
      <mennyiseg>1.0</mennyiseg>
      <mennyisegiEgyseg>db</mennyisegiEgyseg>
      <nettoEgysegar>1200</nettoEgysegar>
      <afakulcs>AAM</afakulcs>
      <nettoErtek>1200</nettoErtek>
      <afaErtek>0</afaErtek>
      <bruttoErtek>1200</bruttoErtek>
    </tetel>` : '';

                    invoiceItems = `${medalItems}${shippingItem}`;
                }

                const xml = `<?xml version="1.0" encoding="UTF-8"?>
<xmlszamla xmlns="http://www.szamlazz.hu/xmlszamla" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.szamlazz.hu/xmlszamla https://www.szamlazz.hu/szamla/docs/xmlszamla.xsd">
  <beallitasok>
    <szamlaagentkulcs>${szamlaKey}</szamlaagentkulcs>
    <eszamla>false</eszamla>
    <szamlaLetoltes>false</szamlaLetoltes>
    <valaszVerzio>2</valaszVerzio>
  </beallitasok>
  <fejlec>
    <keltDatum>${today}</keltDatum>
    <teljesitesDatum>${today}</teljesitesDatum>
    <fizetesiHataridoDatum>${today}</fizetesiHataridoDatum>
    <fizmod>Bankkártya</fizmod>
    <penznem>HUF</penznem>
    <szamlaNyelve>hu</szamlaNyelve>
    <megjegyzes>Biztonságos Stripe kártyás fizetés.</megjegyzes>
    <arfolyamBank>MNB</arfolyamBank>
    <arfolyam>1.0</arfolyam>
    <fizetve>true</fizetve>
  </fejlec>
  <elado>
    <bank>OTP Bank</bank>
    <bankszamlaszam>11773004-00000000-00000000</bankszamlaszam>
  </elado>
  <vevo>
    <nev>${primaryName}</nev>
    <irsz>${zip}</irsz>
    <telepules>${city}</telepules>
    <cim>${street}</cim>
    <email>${email}</email>
    <sendEmail>true</sendEmail>
  </vevo>
  <tetelek>
${invoiceItems}
  </tetelek>
</xmlszamla>`;

                const endpoint = 'https://www.szamlazz.hu/szamla/';
                const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
                const bodyParts = [
                    `--${boundary}`,
                    'Content-Disposition: form-data; name="action-xmlagentxmlfile"; filename="invoice.xml"',
                    'Content-Type: text/xml',
                    '',
                    xml,
                    `--${boundary}--`,
                    ''
                ];

                const szResponse = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
                    body: bodyParts.join('\r\n')
                });

                const resText = await szResponse.text();
                console.log('Számlázz.hu response status:', szResponse.status);
                if (resText.includes('<sikeres>true</sikeres>')) {
                    console.log('Számlázz.hu invoice generated successfully.');
                } else {
                    console.error('Számlázz.hu error:', resText);
                }
            } else {
                console.warn('Számlázz.hu credentials not set, skipping invoice.');
            }
            // ── 4. WELCOME EMAIL ──────────────────────────────────────────
            console.log('Sending welcome email...');
            const smtpPassword = process.env.SMTP_PASSWORD;
            if (smtpPassword) {
                const transporter = nodemailer.createTransport({
                    host: 'smtp.gmail.com',
                    port: 587,
                    secure: false,
                    auth: {
                        user: 'vitasteps.team@gmail.com',
                        pass: smtpPassword
                    }
                });

                const portalLink = `https://vitastepsss.vercel.app/portal.html?email=${encodeURIComponent(email)}`;
                const isPilisK = (campaignKey === 'pilis');
                const locationName = isPilisK ? 'Nagy-Kevély' : 'Prédikálószék';
                const challengePeriod = isPilisK ? '2026. október 31-ig (a túra bármikor teljesíthető)' : '2026. május 28. és június 30.';

                const participantNames = medals.map(m => m.name).filter(Boolean);
                let greetingNames = firstName;
                if (participantNames.length > 0) {
                    if (participantNames.length === 1) {
                        greetingNames = participantNames[0];
                    } else {
                        greetingNames = participantNames.slice(0, -1).join(', ') + ' és ' + participantNames[participantNames.length - 1];
                    }
                }

                const isPlural = participantNames.length > 1;
                const introText = isPlural
                    ? `Üdvözlünk a VitaSteps <strong>${campaignName}</strong> kihívásán! Ezzel megtettétek az első lépést afelé, hogy a teljesítményeteket és élményeiteket egyedi emlékekké alakítsátok! 💚`
                    : `Üdvözlünk a VitaSteps <strong>${campaignName}</strong> kihívásán! Ezzel megtetted az első lépést afelé, hogy a teljesítményedet és élményeidet egyedi emlékekké alakítsd! 💚`;

                const challengePeriodText = isPlural
                    ? `A túrát <strong>bármikor, időkorlát nélkül, a saját időbeosztásotok szerint teljesíthetitek</strong>.`
                    : `A túrát <strong>bármikor, időkorlát nélkül, a saját időbeosztásod szerint teljesítheted</strong>.`;

                const proofMethodText = isPlural
                    ? `A teljesítést igazolni GPS-es rögzítéssel (pl. Strava, Garmin GPX nyomvonal feltöltésével) és/vagy csúcsfotóval (szelfivel) tudjátok a személyes portálotokon.`
                    : `A teljesítést igazolni GPS-es rögzítéssel (pl. Strava, Garmin GPX nyomvonal feltöltésével) és/vagy csúcsfotóval (szelfivel) tudod a személyes portálodon.`;

                const deliveryText = `Az érmek postázása a teljesítés igazolását követő 3-5 munkanapon belül történik a választott átvételi pontra.`;

                const medalsHtml = medals.length === 1
                    ? `<p style="margin: 5px 0; color: #ffffff;"><strong>Nevező:</strong> ${medals[0].name} &nbsp;|&nbsp; <strong>Táv:</strong> ${medals[0].distance}</p>`
                    : `<ul style="padding-left:18px; margin:10px 0; color: #ffffff;">${medals.map((m, i) =>
                        `<li>${i + 1}. érem – <strong>${m.name}</strong> (${m.distance})</li>`
                    ).join('')}</ul>`;

                const shippingHtml = deliveryMethod === 'home'
                    ? `<p style="margin: 5px 0; color: #ffffff;"><strong>Szállítás:</strong> Házhozszállítás – ${homeAddress || billingAddress}</p>`
                    : `<p style="margin: 5px 0; color: #ffffff;"><strong>Szállítás:</strong> Foxpost automata – ${parcelName || 'választva'}</p>`;

                let welcomeHtml = '';
                try {
                    let templatePath = path.join(__dirname, '../email_templates/welcome.html');
                    if (!fs.existsSync(templatePath)) {
                        templatePath = path.join(process.cwd(), 'email_templates/welcome.html');
                    }
                    const rawTemplate = fs.readFileSync(templatePath, 'utf8');
                    welcomeHtml = rawTemplate
                        .replace('{{GREETING_NAMES}}', greetingNames)
                        .replace('{{INTRO_TEXT}}', introText)
                        .replace('{{MEDALS_HTML}}', medalsHtml)
                        .replace('{{SHIPPING_HTML}}', shippingHtml)
                        .replace('{{LOCATION_NAME}}', locationName)
                        .replace('{{CHALLENGE_PERIOD_TEXT}}', challengePeriodText)
                        .replace('{{PROOF_METHOD_TEXT}}', proofMethodText)
                        .replace('{{DELIVERY_TEXT}}', deliveryText)
                        .replace('{{PORTAL_LINK}}', portalLink);
                } catch (err) {
                    console.error('Error reading email_templates/welcome.html:', err);
                    welcomeHtml = `<p>Kedves ${greetingNames}! Sikeresen regisztráltál a ${campaignName} kihívásra. Jelentkezz be itt: ${portalLink}</p>`;
                }

                await transporter.sendMail({
                    from: '"VitaSteps" <vitasteps.team@gmail.com>',
                    to: email,
                    subject: `🏔️ Sikeres Nevezés – ${campaignName}`,
                    html: welcomeHtml
                });
                console.log('Welcome email sent.');
            } else {
                console.warn('SMTP_PASSWORD not set, skipping welcome email.');
            }

        } catch (err) {
            console.error('Webhook processing error:', err);
            return res.status(500).send(`Internal Webhook Error: ${err.message}`);
        }
    }

    res.status(200).json({ received: true });
};

module.exports.config = {
    api: {
        bodyParser: false
    }
};
