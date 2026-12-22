/**
 * BKK Futár / BudapestGO OTP API Client
 * Provides Budapest stop search, trip planning, and first/last-mile hub routing.
 *
 * IMPORTANT: In BKK OTP `plan-trip.json`:
 * - `itinerary.duration` is in SECONDS (/ 60 for minutes)
 * - `leg.duration` is in MILLISECONDS (/ 60000 for minutes)
 */

const BKK_BASE_URL = 'https://go.bkk.hu/api/query/v1/ws/otp/api/where';
const MENETRENDEK_API_URL = 'https://menetrendek.hu/menetrend/newinterface/index.php';
const MENETRENDEK_NETWORKS = [1, 2, 3, 10, 11, 12, 13, 14, 24, 25, 26];

const bkkCache = new Map();

function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function eovToWgs84(eovX, eovY) {
    if (!Number.isFinite(eovX) || !Number.isFinite(eovY)) return null;
    return {
        lat: 47.143 + ((eovY - 200000) / 111180),
        lon: 19.048 + ((eovX - 650000) / 75500)
    };
}

function getApiKey() {
    if (!process.env.BKK_API_KEY) {
        try {
            const path = require('path');
            const dotenv = require('dotenv');
            dotenv.config({ path: path.resolve(__dirname, '../.env') });
            dotenv.config({ path: path.resolve(__dirname, '../../.env') });
        } catch (e) {}
    }
    return process.env.BKK_API_KEY || null;
}

/**
 * Check if coordinates fall within Budapest bounding box
 */
function isWithinBudapest(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    return lat >= 47.35 && lat <= 47.62 && lon >= 18.92 && lon <= 19.34;
}

/**
 * Find a reference date within the next 7 days matching the target date's day-of-week.
 * BKK OTP rejects dates far in the future (e.g. 2027) with BOGUS_PARAMETER.
 */
function getReferenceBkkDate(dateStr) {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    if (!dateStr) return todayStr;

    const target = new Date(`${dateStr}T12:00:00Z`);
    if (Number.isNaN(target.getTime())) return todayStr;

    const diffDays = (target.getTime() - now.getTime()) / 86400000;
    if (diffDays >= 0 && diffDays <= 14) {
        return dateStr;
    }

    const targetDow = target.getUTCDay();
    const cursor = new Date(now.getTime());
    cursor.setUTCHours(12, 0, 0, 0);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    while (cursor.getUTCDay() !== targetDow) {
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return cursor.toISOString().split('T')[0];
}

function formatEpochMsToTime(epochMs) {
    if (!Number.isFinite(epochMs)) return null;
    try {
        return new Intl.DateTimeFormat('hu-HU', {
            timeZone: 'Europe/Budapest',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        }).format(new Date(epochMs));
    } catch (e) {
        const d = new Date(epochMs);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
}

function mapBkkLegMode(mode, routeName) {
    const upperMode = String(mode || '').toUpperCase();
    const route = String(routeName || '');
    if (upperMode === 'WALK') return { badgeType: 'SÉTA', badgeColor: '#64748b' };
    if (upperMode === 'SUBWAY') return { badgeType: 'METRÓ', badgeColor: '#dc2626' };
    if (upperMode === 'TRAM') return { badgeType: 'VILLAMOS', badgeColor: '#eab308' };
    if (upperMode === 'SUBURBAN_RAILWAY' || route.startsWith('H')) return { badgeType: 'HÉV', badgeColor: '#059669' };
    if (upperMode === 'RAIL') return { badgeType: 'VONAT', badgeColor: '#2563eb' };
    if (upperMode === 'FERRY') return { badgeType: 'HAJÓ', badgeColor: '#0284c7' };
    return { badgeType: 'BUSZ', badgeColor: '#f59e0b' };
}

/**
 * Search BKK stops by name
 * @param {string} query
 */
async function searchBkkStop(query) {
    const apiKey = getApiKey();
    if (!apiKey) return { available: false, stops: [] };
    if (!query) return { available: true, stops: [] };

    const cacheKey = `search:${query.trim().toLowerCase()}`;
    if (bkkCache.has(cacheKey)) return bkkCache.get(cacheKey);

    try {
        const url = `${BKK_BASE_URL}/search.json?key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(query)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) {
            return { available: true, stops: [], error: `HTTP ${res.status}` };
        }
        const data = await res.json();
        const stopIds = data?.data?.entry?.stopIds || [];
        const stopsRef = data?.data?.references?.stops || {};

        const stops = stopIds
            .map(id => stopsRef[id])
            .filter(Boolean)
            .map(s => ({
                id: s.id,
                name: s.name,
                lat: s.lat,
                lon: s.lon
            }));

        const result = { available: true, stops };
        bkkCache.set(cacheKey, result);
        return result;
    } catch (err) {
        return { available: true, stops: [], error: err.message };
    }
}

/**
 * Find nearby BKK stops around a coordinate using stops-for-location.json
 * @param {number} lat
 * @param {number} lon
 * @param {number} radiusM
 */
async function findNearbyBkkStops(lat, lon, radiusM = 800) {
    const apiKey = getApiKey();
    if (!apiKey) return { available: false, stops: [] };
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { available: true, stops: [] };

    const cacheKey = `nearby:${Number(lat).toFixed(4)},${Number(lon).toFixed(4)}:${radiusM}`;
    if (bkkCache.has(cacheKey)) return bkkCache.get(cacheKey);

    try {
        const url = `${BKK_BASE_URL}/stops-for-location.json?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radius=${encodeURIComponent(radiusM)}&key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) {
            return { available: true, stops: [], error: `HTTP ${res.status}` };
        }
        const data = await res.json();
        const rawList = Array.isArray(data?.data?.list) ? data.data.list : [];
        const stopIds = data?.data?.entry?.stopIds || [];
        const stopsRef = data?.data?.references?.stops || {};
        const rawStops = rawList.length > 0 ? rawList : stopIds.map(id => stopsRef[id]).filter(Boolean);

        const seenNames = new Set();
        const stops = rawStops
            .filter(s => s && Number.isFinite(s.lat) && Number.isFinite(s.lon))
            .map(s => ({
                id: s.id,
                name: s.name,
                lat: s.lat,
                lon: s.lon,
                distanceKm: haversineKm(lat, lon, s.lat, s.lon)
            }))
            .sort((a, b) => a.distanceKm - b.distanceKm)
            .filter(s => {
                const key = String(s.name || '').trim().toLowerCase();
                if (!key || seenNames.has(key)) return false;
                seenNames.add(key);
                return true;
            });

        const result = { available: true, stops };
        bkkCache.set(cacheKey, result);
        return result;
    } catch (err) {
        return { available: true, stops: [], error: err.message };
    }
}

async function queryMenetrendekStationsRaw(inputText, dateStr, maxResults = 15) {
    try {
        const payload = {
            func: 'getStationOrAddrByText',
            params: {
                inputText,
                searchIn: ['stations'],
                searchDate: dateStr,
                maxResults,
                networks: MENETRENDEK_NETWORKS
            }
        };
        const res = await fetch(MENETRENDEK_API_URL, {
            method: 'POST',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Content-Type': 'application/json',
                'Accept': 'application/json, text/javascript, */*; q=0.01',
                'Referer': 'https://menetrendek.hu/',
                'Origin': 'https://menetrendek.hu',
                'X-Requested-With': 'XMLHttpRequest'
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(6000)
        });
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.results) ? data.results : [];
    } catch (err) {
        return [];
    }
}

function normalizeHubKey(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/\b(budapest|pályaudvar|pu\.|vasútállomás|vá\.|autóbusz-állomás|autóbuszállomás|hév|állomás|m\+h|m)\b/g, ' ')
        .replace(/[,\-()./]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function isMajorBudapestHubCandidate(name, networkId = null) {
    const raw = String(name || '').trim();
    if (!raw) return false;
    const lower = raw.toLowerCase();
    // Exclude non-Budapest towns and non-passenger depots/garages
    if (lower.includes('garázs') || lower.includes('telephely') || lower.includes('kocsiszín')) {
        return false;
    }
    if (lower.includes('szentendre') || lower.includes('gödöllő') || lower.includes('ráckeve') || lower.includes('váci') || lower.includes('szeged') || lower.includes('győr') || lower.includes('debrecen')) {
        return false;
    }
    const isRailOrHev = [2, 13, 24].includes(Number(networkId));
    const hasMajorKeyword = /(pályaudvar|pu\.|autóbusz-állomás|autóbuszállomás|vasútállomás|hév|keleti|nyugati|déli|kelenföld|népliget|városkapu|kőbánya-kispest|örs vezér|közvágóhíd|stadion|batthyány)/i.test(raw);
    if (isRailOrHev && (lower.startsWith('budapest') || hasMajorKeyword)) return true;
    return hasMajorKeyword;
}

/**
 * Dynamically discover major Budapest intercity/suburban transit hubs
 * using Menetrendek getStationOrAddrByText + BKK search.json, sorted by distance to home.
 * @param {number} homeLat
 * @param {number} homeLon
 */
async function discoverDynamicBudapestHubs(homeLat, homeLon) {
    const baseCacheKey = 'dynamicBudapestHubs:base';
    let baseHubs = bkkCache.get(baseCacheKey);

    if (!baseHubs) {
        const todayStr = new Date().toISOString().split('T')[0];
        const mrQueries = ['Budapest-', 'Budapest, autóbusz', 'Budapest, Örs', 'Kőbánya-Kispest', 'Újpest-Városkapu'];
        const bkkQueries = ['pályaudvar', 'autóbusz-állomás', 'HÉV', 'vezér tere'];

        const [mrResultsList, bkkResultsList] = await Promise.all([
            Promise.all(mrQueries.map(q => queryMenetrendekStationsRaw(q, todayStr, 15))),
            getApiKey()
                ? Promise.all(bkkQueries.map(q => searchBkkStop(q)))
                : Promise.resolve([])
        ]);

        const rawCandidates = [];

        for (const list of mrResultsList) {
            for (const st of list) {
                const name = String(st?.lsname || '').trim();
                if (!isMajorBudapestHubCandidate(name, st?.network_id)) continue;
                let coord = null;
                if (Array.isArray(st?.geomEov?.coordinates) && st.geomEov.coordinates.length >= 2) {
                    const wgs = eovToWgs84(st.geomEov.coordinates[0], st.geomEov.coordinates[1]);
                    if (wgs && isWithinBudapest(wgs.lat, wgs.lon)) {
                        coord = wgs;
                    }
                }
                rawCandidates.push({
                    name,
                    lat: coord ? coord.lat : null,
                    lon: coord ? coord.lon : null,
                    source: 'menetrendek',
                    networkId: st?.network_id || null
                });
            }
        }

        for (const res of bkkResultsList) {
            const stops = Array.isArray(res?.stops) ? res.stops : [];
            for (const st of stops) {
                const name = String(st?.name || '').trim();
                if (!isWithinBudapest(st.lat, st.lon)) continue;
                if (!isMajorBudapestHubCandidate(name, null)) continue;
                rawCandidates.push({
                    name,
                    lat: st.lat,
                    lon: st.lon,
                    source: 'bkk',
                    networkId: null
                });
            }
        }

        // Deduplicate by normalized key (preferring Menetrendek names for intercity routing)
        const dedupedMap = new Map();
        for (const cand of rawCandidates) {
            const key = normalizeHubKey(cand.name);
            if (!key) continue;
            const existing = dedupedMap.get(key);
            if (!existing) {
                dedupedMap.set(key, cand);
            } else {
                // Prefer Menetrendek name if existing was BKK, and keep valid coordinates
                if (existing.source !== 'menetrendek' && cand.source === 'menetrendek') {
                    dedupedMap.set(key, {
                        ...cand,
                        lat: cand.lat ?? existing.lat,
                        lon: cand.lon ?? existing.lon
                    });
                } else if ((!Number.isFinite(existing.lat) || !Number.isFinite(existing.lon)) && Number.isFinite(cand.lat)) {
                    existing.lat = cand.lat;
                    existing.lon = cand.lon;
                }
            }
        }

        // Resolve missing coordinates via searchBkkStop(name)
        const resolvedHubs = [];
        for (const hub of dedupedMap.values()) {
            let { lat, lon } = hub;
            if ((!Number.isFinite(lat) || !Number.isFinite(lon)) || hub.source === 'menetrendek') {
                if (getApiKey()) {
                    const cleanQ = hub.name.replace(/^Budapest,\s*/i, '');
                    const bkkRes = await searchBkkStop(hub.name);
                    let match = bkkRes?.stops?.find(s => isWithinBudapest(s.lat, s.lon));
                    if (!match && cleanQ !== hub.name) {
                        const fallbackRes = await searchBkkStop(cleanQ);
                        match = fallbackRes?.stops?.find(s => isWithinBudapest(s.lat, s.lon));
                    }
                    if (match) {
                        lat = match.lat;
                        lon = match.lon;
                    }
                }
            }
            if (Number.isFinite(lat) && Number.isFinite(lon) && isWithinBudapest(lat, lon)) {
                resolvedHubs.push({
                    name: hub.name,
                    lat,
                    lon,
                    source: hub.source
                });
            }
        }

        // Spatial deduplication (within 300m with overlapping normalized tokens)
        const finalHubs = [];
        for (const hub of resolvedHubs) {
            const tooClose = finalHubs.find(f =>
                haversineKm(f.lat, f.lon, hub.lat, hub.lon) < 0.3 &&
                (normalizeHubKey(f.name) === normalizeHubKey(hub.name) ||
                 normalizeHubKey(f.name).includes(normalizeHubKey(hub.name)) ||
                 normalizeHubKey(hub.name).includes(normalizeHubKey(f.name)))
            );
            if (!tooClose) {
                finalHubs.push(hub);
            }
        }

        baseHubs = finalHubs;
        if (baseHubs.length > 0) {
            bkkCache.set(baseCacheKey, baseHubs);
        }
    }

    if (!Array.isArray(baseHubs) || baseHubs.length === 0) return [];

    if (Number.isFinite(homeLat) && Number.isFinite(homeLon)) {
        return baseHubs
            .map(h => ({
                ...h,
                distanceKm: haversineKm(homeLat, homeLon, h.lat, h.lon)
            }))
            .sort((a, b) => a.distanceKm - b.distanceKm);
    }

    return [...baseHubs];
}

/**
 * Plan a BKK trip between two coordinates
 */
async function planBkkTrip(fromLat, fromLon, toLat, toLon, dateStr, timeStr = '07:00', arriveBy = false) {
    const apiKey = getApiKey();
    if (!apiKey) return { available: false, found: false, itineraries: [] };

    const queryDate = getReferenceBkkDate(dateStr);
    const cacheKey = `plan:${Number(fromLat).toFixed(4)},${Number(fromLon).toFixed(4)}->${Number(toLat).toFixed(4)},${Number(toLon).toFixed(4)}@${queryDate}T${timeStr}:${arriveBy ? 'arr' : 'dep'}`;
    if (bkkCache.has(cacheKey)) return bkkCache.get(cacheKey);

    async function executePlan(dStr) {
        const params = new URLSearchParams({
            key: apiKey,
            fromPlace: `${fromLat},${fromLon}`,
            toPlace: `${toLat},${toLon}`,
            date: dStr,
            time: timeStr,
            mode: 'TRANSIT,WALK'
        });
        if (arriveBy) {
            params.set('arriveBy', 'true');
        }
        const url = `${BKK_BASE_URL}/plan-trip.json?${params.toString()}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) {
            return { ok: false, status: `HTTP_${res.status}`, itineraries: [] };
        }
        const data = await res.json();
        const rawItins = data?.data?.entry?.plan?.itineraries || [];
        return { ok: data.status === 'OK', status: data.status, itineraries: rawItins };
    }

    try {
        let resp = await executePlan(queryDate);
        let usedDate = queryDate;

        // Fallback to today if reference date still failed GTFS window
        if ((!resp.ok || resp.itineraries.length === 0) && queryDate !== new Date().toISOString().split('T')[0]) {
            const todayStr = new Date().toISOString().split('T')[0];
            const retry = await executePlan(todayStr);
            if (retry.ok && retry.itineraries.length > 0) {
                resp = retry;
                usedDate = todayStr;
            }
        }

        const itineraries = resp.itineraries.map(itin => {
            // CRITICAL: itinerary.duration is in SECONDS
            const durationMin = Math.max(1, Math.round((itin.duration || 0) / 60));
            const rawLegs = Array.isArray(itin.legs) ? itin.legs : [];
            const legs = rawLegs.map((leg, idx) => {
                // CRITICAL: leg.duration is in MILLISECONDS
                const legDurMin = Math.max(1, Math.round((leg.duration || 0) / 60000));
                const routeName = leg.routeShortName || leg.route || (leg.mode === 'WALK' ? 'Séta' : leg.mode);
                const { badgeType, badgeColor } = mapBkkLegMode(leg.mode, routeName);
                return {
                    legIndex: idx + 1,
                    mode: leg.mode,
                    badgeType,
                    badgeColor,
                    lineName: String(routeName),
                    fromStop: leg.from?.name || 'Indulás',
                    toStop: leg.to?.name || 'Érkezés',
                    depTime: formatEpochMsToTime(leg.startTime),
                    arrTime: formatEpochMsToTime(leg.endTime),
                    durationMin: legDurMin,
                    fromCoord: leg.from?.lat && leg.from?.lon ? [leg.from.lat, leg.from.lon] : null,
                    toCoord: leg.to?.lat && leg.to?.lon ? [leg.to.lat, leg.to.lon] : null
                };
            });

            const transitLegs = legs.filter(l => l.mode !== 'WALK');
            const transfersCount = Math.max(0, transitLegs.length - 1);

            return {
                durationMin,
                transfersCount,
                depTime: formatEpochMsToTime(itin.startTime) || legs[0]?.depTime || timeStr,
                arrTime: formatEpochMsToTime(itin.endTime) || legs[legs.length - 1]?.arrTime || null,
                legs
            };
        });

        // Sort by durationMin ascending, then fewer transfers
        itineraries.sort((a, b) => (a.durationMin + a.transfersCount * 5) - (b.durationMin + b.transfersCount * 5));

        const result = {
            available: true,
            found: itineraries.length > 0,
            usedDate,
            best: itineraries[0] || null,
            itineraries
        };
        bkkCache.set(cacheKey, result);
        return result;
    } catch (err) {
        return { available: true, found: false, itineraries: [], error: err.message };
    }
}

/**
 * Get first-mile (outbound) or last-mile (inbound) BKK transit leg between home and a Budapest hub
 * @param {number} homeLat
 * @param {number} homeLon
 * @param {[number, number]} hubCoord
 * @param {string} hubName
 * @param {string} dateStr
 * @param {string} timeStr
 * @param {'outbound'|'inbound'} direction
 */
async function getBudapestHubLeg(homeLat, homeLon, hubCoord, hubName, dateStr, timeStr = '07:00', direction = 'outbound', arriveBy = false) {
    const apiKey = getApiKey();
    if (!apiKey) return { available: false, found: false, hubName, legs: [] };

    let resolvedCoord = Array.isArray(hubCoord) && hubCoord.length >= 2 &&
        Number.isFinite(hubCoord[0]) && Number.isFinite(hubCoord[1])
        ? hubCoord
        : null;

    if (!resolvedCoord && hubName) {
        const searchRes = await searchBkkStop(hubName);
        let match = searchRes?.stops?.find(s => Number.isFinite(s.lat) && Number.isFinite(s.lon) && isWithinBudapest(s.lat, s.lon));
        if (!match) {
            const cleaned = String(hubName).replace(/^Budapest[-,]\s*/i, '').trim();
            if (cleaned && cleaned !== hubName) {
                const fallbackRes = await searchBkkStop(cleaned);
                match = fallbackRes?.stops?.find(s => Number.isFinite(s.lat) && Number.isFinite(s.lon) && isWithinBudapest(s.lat, s.lon));
            }
        }
        if (match) {
            resolvedCoord = [match.lat, match.lon];
        }
    }

    if (!resolvedCoord) {
        return { available: true, found: false, hubName, legs: [] };
    }

    const fromLat = direction === 'inbound' ? resolvedCoord[0] : homeLat;
    const fromLon = direction === 'inbound' ? resolvedCoord[1] : homeLon;
    const toLat = direction === 'inbound' ? homeLat : resolvedCoord[0];
    const toLon = direction === 'inbound' ? homeLon : resolvedCoord[1];

    const plan = await planBkkTrip(fromLat, fromLon, toLat, toLon, dateStr, timeStr, arriveBy);
    if (!plan.available) return { available: false, found: false, hubName, legs: [] };
    if (!plan.found || !plan.best) return { available: true, found: false, hubName, legs: [] };

    return {
        available: true,
        found: true,
        direction,
        hubName,
        usedDate: plan.usedDate,
        durationMin: plan.best.durationMin,
        transfersCount: plan.best.transfersCount,
        depTime: plan.best.depTime,
        arrTime: plan.best.arrTime,
        legs: plan.best.legs
    };
}

module.exports = {
    findNearbyBkkStops,
    discoverDynamicBudapestHubs,
    isWithinBudapest,
    searchBkkStop,
    planBkkTrip,
    getBudapestHubLeg
};
