/**
 * OKT (Országos Kéktúra) Multi-Day Etap Optimizer & Fixed-Home Logistics Planner
 * Reuses live Menetrendek.hu transit helpers from companion-service.js and menetrendek-client.js
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { getLiveRoutes } = require('./menetrendek-client');
const {
    parseTimeToMinutes,
    minutesToTimeStr,
    buildAddressCandidates,
    findBestUpcomingRoute,
    resolveDirectNearbyStop,
    resolveStopCoordinate
} = require('./companion-service');

const DATA_DIR = path.resolve(__dirname, '../companion/data');
const OKT_DATASET_PATH = path.join(DATA_DIR, 'okt_dataset.json');
const OKT_POIS_PATH = path.join(DATA_DIR, 'okt_pois.json');

let cachedDataset = null;
let cachedPois = null;
let cachedFlatPoints = null;

function loadOktData() {
    if (!cachedDataset) {
        if (!fs.existsSync(OKT_DATASET_PATH)) {
            throw new Error('OKT dataset missing. Run scripts/build_okt_dataset.js first.');
        }
        cachedDataset = JSON.parse(fs.readFileSync(OKT_DATASET_PATH, 'utf8'));
        cachedFlatPoints = [];
        for (const st of cachedDataset.stages || []) {
            for (const pt of st.points || []) {
                cachedFlatPoints.push({
                    ...pt,
                    stageNumber: st.stageNumber,
                    stageName: st.name
                });
            }
        }
    }
    if (!cachedPois) {
        if (!fs.existsSync(OKT_POIS_PATH)) {
            throw new Error('OKT POIs missing. Run scripts/extract_okt_pois.py first.');
        }
        cachedPois = JSON.parse(fs.readFileSync(OKT_POIS_PATH, 'utf8'));
    }
    return { dataset: cachedDataset, pois: cachedPois, flatPoints: cachedFlatPoints };
}

function getOktStagesSummary() {
    const { dataset, pois } = loadOktData();
    return {
        totalDistanceKm: dataset.totalDistanceKm,
        totalAscentM: dataset.totalAscentM,
        totalStages: dataset.totalStages,
        poiCounts: pois.counts,
        stages: dataset.stages.map(s => ({
            stageNumber: s.stageNumber,
            name: s.name,
            startKm: s.startKm,
            endKm: s.endKm,
            distanceKm: s.distanceKm,
            ascentM: s.ascentM,
            descentM: s.descentM,
            energyKm: s.energyKm,
            startCoord: s.startCoord,
            endCoord: s.endCoord
        }))
    };
}

function addDaysToDateStr(dateStr, offsetDays) {
    const d = new Date(dateStr + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + offsetDays);
    return d.toISOString().split('T')[0];
}

function computeSegmentSlice(flatPoints, startKm, endKm) {
    const slice = flatPoints.filter(p => p.globalKm >= startKm - 0.05 && p.globalKm <= endKm + 0.05);
    if (slice.length === 0) {
        return {
            distanceKm: 0,
            ascentM: 0,
            descentM: 0,
            energyKm: 0,
            startCoord: [47.35, 16.43],
            endCoord: [47.35, 16.43],
            coordinates: []
        };
    }
    let ascentM = 0;
    let descentM = 0;
    for (let i = 1; i < slice.length; i++) {
        const diff = (slice[i].ele || 0) - (slice[i - 1].ele || 0);
        if (diff >= 3) ascentM += diff;
        else if (diff <= -3) descentM += Math.abs(diff);
    }
    const distanceKm = parseFloat(Math.max(0.1, slice[slice.length - 1].globalKm - slice[0].globalKm).toFixed(2));
    const energyKm = parseFloat((distanceKm + ascentM / 95).toFixed(2));
    return {
        distanceKm,
        ascentM: Math.round(ascentM),
        descentM: Math.round(descentM),
        energyKm,
        startCoord: [slice[0].lat, slice[0].lon],
        endCoord: [slice[slice.length - 1].lat, slice[slice.length - 1].lon],
        coordinates: slice.map(p => [p.lat, p.lon])
    };
}

function findNearestStopOnTrail(transitStops, targetKm, maxWindowKm = 3.0) {
    const cands = transitStops.filter(t => Math.abs(t.oktKm - targetKm) <= maxWindowKm);
    if (cands.length === 0) {
        // Fallback to absolute nearest stop on OKT
        let best = null;
        let minDelta = Infinity;
        for (const t of transitStops) {
            const d = Math.abs(t.oktKm - targetKm) + t.distToTrailKm;
            if (d < minDelta) {
                minDelta = d;
                best = t;
            }
        }
        return best;
    }
    cands.sort((a, b) => {
        const railBonusA = a.type === 'railway' ? -0.4 : 0;
        const railBonusB = b.type === 'railway' ? -0.4 : 0;
        return (Math.abs(a.oktKm - targetKm) + a.distToTrailKm + railBonusA) -
               (Math.abs(b.oktKm - targetKm) + b.distToTrailKm + railBonusB);
    });
    return cands[0];
}

const ACCOMMODATION_SCORE_WEIGHT = {
    hotel: 0,
    guest_house: 0.2,
    alpine_hut: 0.3,
    hostel: 0.4,
    chalet: 0.5,
    motel: 0.6,
    apartment: 0.7,
    camp_site: 1.5,
    shelter: 4.0
};

function pickBestEvaluatedCandidate(evaluated, {
    targetDailyEnergyKm,
    maxDailyEnergyKm,
    needAccommodation,
    useMajorHubBonus = false
}) {
    const minStrictEk = Math.max(10, targetDailyEnergyKm * 0.80);
    const inEkStrict = evaluated.filter(e => e.seg.energyKm >= minStrictEk && e.seg.energyKm <= maxDailyEnergyKm);
    const inEkRelaxed = inEkStrict.length > 0
        ? inEkStrict
        : evaluated.filter(e => e.seg.energyKm >= Math.max(8, targetDailyEnergyKm * 0.65) && e.seg.energyKm <= maxDailyEnergyKm * 1.15);

    const ekPool = inEkRelaxed.length > 0 ? inEkRelaxed : evaluated;

    // Strictly prefer trailside stops/accommodations so hikes never end in random woods far from transit
    const maxPreferredDetour = needAccommodation ? 1.2 : 0.6;
    const nearPool = ekPool.filter(e => e.cand.distToTrailKm <= maxPreferredDetour);
    const midPool = nearPool.length > 0 ? nearPool : ekPool.filter(e => e.cand.distToTrailKm <= 1.5);
    const activePool = midPool.length > 0 ? midPool : ekPool;

    let best = activePool[0];
    let bestScore = Infinity;

    for (const item of activePool) {
        const { cand, seg } = item;
        const ekPenalty = Math.abs(seg.energyKm - targetDailyEnergyKm) * 1.1;
        const detourPenalty = cand.distToTrailKm * 3.5;
        const overPenalty = seg.energyKm > maxDailyEnergyKm ? (seg.energyKm - maxDailyEnergyKm) * 2.5 : 0;
        const typePenalty = needAccommodation
            ? (ACCOMMODATION_SCORE_WEIGHT[cand.type] ?? 1.0) + (cand.name.startsWith('Névtelen') ? 3.5 : 0)
            : (useMajorHubBonus ? getMajorHubBonus(cand) : (cand.type === 'railway' ? -0.5 : 0));

        const score = ekPenalty + detourPenalty + overPenalty + typePenalty;
        if (score < bestScore) {
            bestScore = score;
            best = item;
        }
    }
    return best;
}

function selectOptimalCut({
    flatPoints,
    pois,
    curKm,
    totalKm,
    targetDailyEnergyKm,
    maxDailyEnergyKm,
    needAccommodation
}) {
    const remainingSeg = computeSegmentSlice(flatPoints, curKm, totalKm);
    if (remainingSeg.energyKm <= maxDailyEnergyKm * 1.05 && totalKm - curKm <= maxDailyEnergyKm * 1.1) {
        return {
            cutKm: totalKm,
            cutReason: 'OKT végpont (Hollóháza) elérve',
            accommodation: null,
            endStop: findNearestStopOnTrail(pois.transitStops, totalKm, 5.0),
            overstretchWarning: false
        };
    }

    const pool = needAccommodation ? pois.accommodations : pois.transitStops;
    // Broad physical km pre-filter: on flat terrain 1 km = 1 EK, on steep terrain ~0.45x
    const preMinKm = curKm + Math.max(5, targetDailyEnergyKm * 0.35);
    const preMaxKm = Math.min(totalKm, curKm + maxDailyEnergyKm * 1.15);

    const rawCandidates = pool.filter(p => p.oktKm >= preMinKm && p.oktKm <= preMaxKm);

    if (rawCandidates.length === 0) {
        const fallbackKm = Math.min(totalKm, parseFloat((curKm + targetDailyEnergyKm * 0.85).toFixed(2)));
        return {
            cutKm: fallbackKm,
            cutReason: 'Fix távvágás (nincs közeli POI)',
            accommodation: null,
            endStop: findNearestStopOnTrail(pois.transitStops, fallbackKm, 5.0),
            overstretchWarning: false
        };
    }

    const evaluated = rawCandidates.map(cand => ({
        cand,
        seg: computeSegmentSlice(flatPoints, curKm, cand.oktKm)
    }));

    const best = pickBestEvaluatedCandidate(evaluated, {
        targetDailyEnergyKm,
        maxDailyEnergyKm,
        needAccommodation,
        useMajorHubBonus: false
    });

    return {
        cutKm: best.cand.oktKm,
        cutReason: needAccommodation
            ? `Szállás-érzékeny etapzárás: ${best.cand.name} (${best.cand.distToTrailKm} km letérés)`
            : `Tömegközlekedési csomópont: ${best.cand.name}`,
        accommodation: needAccommodation ? best.cand : null,
        endStop: needAccommodation ? findNearestStopOnTrail(pois.transitStops, best.cand.oktKm, 4.0) : best.cand,
        overstretchWarning: best.seg.energyKm > maxDailyEnergyKm
    };
}

function cleanStopForMenetrendek(stopName) {
    if (!stopName) return null;
    return stopName
        .replace(/\s+(vá\.|vmh\.|mh\.|autóbusz-váróterem|autóbusz-forduló)$/i, '')
        .trim();
}

async function queryLiveTransitLeg({
    fromQueries,
    toQueries,
    dateStr,
    depTimeStr,
    fallbackFromCoord,
    fallbackToCoord,
    directionLabel
}) {
    for (const toQ of toQueries.filter(Boolean)) {
        for (const fromQ of fromQueries.filter(Boolean)) {
            try {
                const res = await getLiveRoutes(fromQ, toQ, dateStr, depTimeStr);
                if (res && res.routes && res.routes.length > 0) {
                    const best = findBestUpcomingRoute(res.routes, depTimeStr) || res.routes[0];
                    if (best) {
                        const legs = best.legs.map((l, idx) => ({
                            legIndex: idx + 1,
                            legType: directionLabel,
                            badgeType: l.badgeType,
                            badgeColor: l.badgeColor,
                            lineName: l.lineName,
                            fromStop: l.fromStop,
                            toStop: l.toStop,
                            depTime: l.depTime,
                            arrTime: l.arrTime,
                            durationMin: l.durationMin,
                            fromCoord: resolveStopCoordinate(l.fromStop, fallbackFromCoord[0], fallbackFromCoord[1]),
                            toCoord: resolveStopCoordinate(l.toStop, fallbackToCoord[0], fallbackToCoord[1]),
                            note: l.note || 'Menetrendek.hu élő járat'
                        }));
                        return { found: true, route: best, legs };
                    }
                }
            } catch (e) {}
        }
    }
    return { found: false, route: null, legs: [] };
}

/**
 * Plan multi-day OKT itinerary with accommodations and fixed-home return
 */
async function planOktMultiDayTrip({
    homeLat = 47.4979,
    homeLon = 19.0402,
    homeAddress = 'Budapest, Deák Ferenc tér',
    startKm = 0,
    daysCount = 3,
    selectedStages = [], // Optional array of stageNumbers e.g. [13, 14]
    mode = 'wanderer', // 'wanderer' | 'commuter'
    targetDailyEnergyKm = 25,
    maxDailyEnergyKm = 32,
    targetDailyKm = null,
    maxDailyKm = null,
    paceKmh = 4.0,
    breaksCount = 2,
    breakDurationMin = 15,
    homeDeparture = '07:30',
    startDate = null
}) {
    const resolvedTargetEk = parseFloat(targetDailyEnergyKm || targetDailyKm || 25);
    const resolvedMaxEk = Math.max(resolvedTargetEk, parseFloat(maxDailyEnergyKm || maxDailyKm || 32));
    const { dataset, pois, flatPoints } = loadOktData();
    const totalKm = dataset.totalDistanceKm;
    const baseDate = startDate || new Date().toISOString().split('T')[0];

    let originCandidates = buildAddressCandidates(homeAddress, homeLat, homeLon);
    const directStop = await resolveDirectNearbyStop(homeLat, homeLon, homeAddress);
    if (directStop?.name) {
        originCandidates = [directStop.name, ...originCandidates];
    }
    originCandidates = [...new Set(originCandidates)].slice(0, 4);

    // Build target blocks: either contiguous ranges from selectedStages or single open-ended range from startKm
    const blocks = [];
    const cleanStageNums = Array.isArray(selectedStages)
        ? [...new Set(selectedStages.map(n => parseInt(n, 10)).filter(n => n >= 1 && n <= dataset.stages.length))].sort((a, b) => a - b)
        : [];

    if (cleanStageNums.length > 0) {
        let blockStartStage = cleanStageNums[0];
        let prevStage = cleanStageNums[0];
        for (let i = 1; i < cleanStageNums.length; i++) {
            if (cleanStageNums[i] === prevStage + 1) {
                prevStage = cleanStageNums[i];
            } else {
                const s1 = dataset.stages[blockStartStage - 1];
                const s2 = dataset.stages[prevStage - 1];
                blocks.push({ startKm: s1.startKm, endKm: s2.endKm, maxDays: 14 });
                blockStartStage = cleanStageNums[i];
                prevStage = cleanStageNums[i];
            }
        }
        const s1 = dataset.stages[blockStartStage - 1];
        const s2 = dataset.stages[prevStage - 1];
        blocks.push({ startKm: s1.startKm, endKm: s2.endKm, maxDays: 14 });
    } else {
        const sKm = Math.max(0, Math.min(totalKm - 1, parseFloat(startKm) || 0));
        blocks.push({ startKm: sKm, endKm: totalKm, maxDays: daysCount });
    }

    const days = [];
    let globalDayIdx = 0;

    for (const block of blocks) {
        let curKm = block.startKm;
        const blockEndKm = block.endKm;
        let prevAccommodation = null;

        for (let bDay = 0; bDay < block.maxDays && curKm < blockEndKm - 0.2; bDay++) {
            const dayNum = globalDayIdx + 1;
            const dayDate = addDaysToDateStr(baseDate, globalDayIdx);
            const isFirstDayOfBlock = bDay === 0;
            const remainingBlockSeg = computeSegmentSlice(flatPoints, curKm, blockEndKm);
            const isLastDayOfBlock = (bDay === block.maxDays - 1) || (remainingBlockSeg.energyKm <= resolvedMaxEk * 1.05);
            const needAccommodation = mode === 'wanderer' && !isLastDayOfBlock;

            // Fatigue factor: day 2-3 (-5%), day 4+ (-10%)
            const fatigueFactor = dayNum === 1 ? 1.0 : (dayNum <= 3 ? 0.95 : 0.90);
            const effectivePace = parseFloat((paceKmh * fatigueFactor).toFixed(2));

            let cut;
            if (isLastDayOfBlock && cleanStageNums.length > 0 && remainingBlockSeg.energyKm <= resolvedMaxEk * 1.15) {
                cut = {
                    cutKm: blockEndKm,
                    cutReason: 'Kijelölt szakasz(ok) célpontja elérve',
                    accommodation: null,
                    endStop: findNearestStopOnTrail(pois.transitStops, blockEndKm, 5.0),
                    overstretchWarning: remainingBlockSeg.energyKm > resolvedMaxEk
                };
            } else {
                cut = selectOptimalCut({
                    flatPoints,
                    pois,
                    curKm,
                    totalKm: blockEndKm,
                    targetDailyEnergyKm: resolvedTargetEk,
                    maxDailyEnergyKm: resolvedMaxEk,
                    needAccommodation
                });
            }

            const seg = computeSegmentSlice(flatPoints, curKm, cut.cutKm);
            const startStop = findNearestStopOnTrail(pois.transitStops, curKm, 4.0);

            const outboundLegs = [];
            let hikeStartMins = parseTimeToMinutes(homeDeparture);

            // Outbound transit from fixed home if first day of block or commuter mode
            if (isFirstDayOfBlock || mode === 'commuter') {
            const targetStopNames = [
                startStop?.name,
                cleanStopForMenetrendek(startStop?.name)
            ];
            const liveOut = await queryLiveTransitLeg({
                fromQueries: originCandidates,
                toQueries: targetStopNames,
                dateStr: dayDate,
                depTimeStr: homeDeparture,
                fallbackFromCoord: [homeLat, homeLon],
                fallbackToCoord: seg.startCoord,
                directionLabel: 'transit'
            });

            if (liveOut.found) {
                outboundLegs.push(...liveOut.legs);
                hikeStartMins = parseTimeToMinutes(liveOut.route.arrivalTime);
                if (startStop && startStop.distToTrailKm >= 0.2) {
                    const walkMins = Math.max(3, Math.round((startStop.distToTrailKm / 4.0) * 60));
                    outboundLegs.push({
                        legType: 'walk_to_trail',
                        badgeType: 'SÉTA',
                        badgeColor: '#0ea5e9',
                        lineName: `Séta az OKT nyomvonalig (~${Math.round(startStop.distToTrailKm * 1000)}m)`,
                        fromStop: startStop.name,
                        toStop: `OKT ${curKm.toFixed(1)} km`,
                        depTime: minutesToTimeStr(hikeStartMins),
                        arrTime: minutesToTimeStr(hikeStartMins + walkMins),
                        durationMin: walkMins,
                        fromCoord: [startStop.lat, startStop.lon],
                        toCoord: seg.startCoord
                    });
                    hikeStartMins += walkMins;
                }
            } else {
                outboundLegs.push({
                    legType: 'direct_local_transit',
                    badgeType: 'UTAZÁS',
                    badgeColor: '#0284c7',
                    lineName: `Eljutás innen: ${homeAddress}`,
                    fromStop: homeAddress,
                    toStop: startStop?.name || `OKT ${curKm.toFixed(1)} km`,
                    depTime: homeDeparture,
                    arrTime: minutesToTimeStr(hikeStartMins + 60),
                    durationMin: 60,
                    fromCoord: [homeLat, homeLon],
                    toCoord: seg.startCoord,
                    note: 'Becsült csatlakozás (nincs közvetlen élő találat)'
                });
                hikeStartMins += 60;
            }
        } else if (prevAccommodation) {
            // Start from previous night's accommodation at 08:00
            hikeStartMins = parseTimeToMinutes('08:00');
            if (prevAccommodation.distToTrailKm >= 0.2) {
                const walkMins = Math.max(3, Math.round((prevAccommodation.distToTrailKm / 4.0) * 60));
                outboundLegs.push({
                    legType: 'walk_from_accommodation',
                    badgeType: 'SÉTA',
                    badgeColor: '#0ea5e9',
                    lineName: `Séta a szállástól a Kéktúrára (~${Math.round(prevAccommodation.distToTrailKm * 1000)}m)`,
                    fromStop: prevAccommodation.name,
                    toStop: `OKT ${curKm.toFixed(1)} km`,
                    depTime: minutesToTimeStr(hikeStartMins),
                    arrTime: minutesToTimeStr(hikeStartMins + walkMins),
                    durationMin: walkMins,
                    fromCoord: [prevAccommodation.lat, prevAccommodation.lon],
                    toCoord: seg.startCoord
                });
                hikeStartMins += walkMins;
            }
        }

        const totalBreakMins = breaksCount * breakDurationMin;
        const walkMins = (seg.energyKm / effectivePace) * 60;
        const totalHikeMins = Math.round(walkMins + totalBreakMins);
        const hikeEndMins = hikeStartMins + totalHikeMins;

        const hikeLeg = {
            legType: 'hiking_trail',
            badgeType: 'KÉKTÚRA',
            badgeColor: '#2563eb',
            lineName: `OKT ${curKm.toFixed(1)} → ${cut.cutKm.toFixed(1)} km`,
            directionText: `${seg.distanceKm} km • +${seg.ascentM} m szint (${seg.energyKm} EKM)`,
            energyKm: seg.energyKm,
            fromStop: `OKT ${curKm.toFixed(1)} km`,
            toStop: `OKT ${cut.cutKm.toFixed(1)} km`,
            depTime: minutesToTimeStr(hikeStartMins),
            arrTime: minutesToTimeStr(hikeEndMins),
            durationMin: totalHikeMins,
            note: `Tempó: ${effectivePace} km/h (fáradási szorzó: ${Math.round(fatigueFactor * 100)}%) • ${cut.cutReason}`
        };

        const returnLegs = [];
        let dayEndMins = hikeEndMins;

        if (needAccommodation && cut.accommodation) {
            const acc = cut.accommodation;
            const walkToAccMins = acc.distToTrailKm >= 0.15 ? Math.max(2, Math.round((acc.distToTrailKm / 4.0) * 60)) : 2;
            dayEndMins = hikeEndMins + walkToAccMins;
            returnLegs.push({
                legType: 'walk_to_accommodation',
                badgeType: 'SZÁLLÁS',
                badgeColor: '#8b5cf6',
                lineName: `${acc.name} (${acc.type})`,
                fromStop: `OKT ${cut.cutKm.toFixed(1)} km`,
                toStop: acc.name,
                depTime: minutesToTimeStr(hikeEndMins),
                arrTime: minutesToTimeStr(dayEndMins),
                durationMin: walkToAccMins,
                fromCoord: seg.endCoord,
                toCoord: [acc.lat, acc.lon],
                note: `${acc.distToTrailKm} km letérés a Kéktúráról`
            });
        } else {
            // Return to fixed home address!
            let transitDepMins = hikeEndMins;
            if (cut.endStop && cut.endStop.distToTrailKm >= 0.2) {
                const walkToStopMins = Math.max(3, Math.round((cut.endStop.distToTrailKm / 4.0) * 60));
                returnLegs.push({
                    legType: 'walk_from_trail',
                    badgeType: 'SÉTA',
                    badgeColor: '#0ea5e9',
                    lineName: `Séta a hazainduló megállóhoz (~${Math.round(cut.endStop.distToTrailKm * 1000)}m)`,
                    fromStop: `OKT ${cut.cutKm.toFixed(1)} km`,
                    toStop: cut.endStop.name,
                    depTime: minutesToTimeStr(hikeEndMins),
                    arrTime: minutesToTimeStr(hikeEndMins + walkToStopMins),
                    durationMin: walkToStopMins,
                    fromCoord: seg.endCoord,
                    toCoord: [cut.endStop.lat, cut.endStop.lon]
                });
                transitDepMins += walkToStopMins;
            }

            const endStopQueries = [
                cut.endStop?.name,
                cleanStopForMenetrendek(cut.endStop?.name),
                cut.endStop?.name?.split(',')[0]?.trim()
            ];
            const liveRet = await queryLiveTransitLeg({
                fromQueries: endStopQueries,
                toQueries: originCandidates,
                dateStr: dayDate,
                depTimeStr: minutesToTimeStr(transitDepMins),
                fallbackFromCoord: seg.endCoord,
                fallbackToCoord: [homeLat, homeLon],
                directionLabel: 'transit_return'
            });

            if (liveRet.found) {
                returnLegs.push(...liveRet.legs);
                dayEndMins = parseTimeToMinutes(liveRet.route.arrivalTime);
            } else {
                dayEndMins = transitDepMins + 75;
                returnLegs.push({
                    legType: 'direct_local_transit_return',
                    badgeType: 'HAZAÚT',
                    badgeColor: '#0284c7',
                    lineName: `Hazautazás ide: ${homeAddress}`,
                    fromStop: cut.endStop?.name || `OKT ${cut.cutKm.toFixed(1)} km`,
                    toStop: homeAddress,
                    depTime: minutesToTimeStr(transitDepMins),
                    arrTime: minutesToTimeStr(dayEndMins),
                    durationMin: 75,
                    fromCoord: seg.endCoord,
                    toCoord: [homeLat, homeLon],
                    note: 'Becsült hazautazási idő'
                });
            }
        }

        const waterAlongDay = pois.water.filter(w => w.oktKm >= curKm && w.oktKm <= cut.cutKm);
        const shopsAlongDay = pois.shops.filter(s => s.oktKm >= curKm && s.oktKm <= cut.cutKm);

        days.push({
            dayNumber: dayNum,
            date: dayDate,
            startKm: parseFloat(curKm.toFixed(2)),
            endKm: parseFloat(cut.cutKm.toFixed(2)),
            distanceKm: seg.distanceKm,
            ascentM: seg.ascentM,
            descentM: seg.descentM,
            energyKm: seg.energyKm,
            effectivePaceKmh: effectivePace,
            overstretchWarning: cut.overstretchWarning,
            accommodation: cut.accommodation,
            returnHomeEnd: !needAccommodation,
            waterCount: waterAlongDay.length,
            shopCount: shopsAlongDay.length,
            waterPoints: waterAlongDay,
            shopPoints: shopsAlongDay,
            coordinates: seg.coordinates,
            legs: [...outboundLegs, hikeLeg, ...returnLegs]
        });

        prevAccommodation = cut.accommodation;
        curKm = cut.cutKm;
        globalDayIdx++;
        }
    }

    const totalPlannedKm = parseFloat(days.reduce((s, d) => s + d.distanceKm, 0).toFixed(2));
    const totalPlannedEnergyKm = parseFloat(days.reduce((s, d) => s + d.energyKm, 0).toFixed(2));
    const totalPlannedAscent = days.reduce((s, d) => s + d.ascentM, 0);

    return {
        mode,
        selectedStages: cleanStageNums,
        home: { address: homeAddress, lat: homeLat, lon: homeLon },
        startKm: days[0]?.startKm ?? (parseFloat(startKm) || 0),
        endKm: days[days.length - 1]?.endKm ?? (parseFloat(startKm) || 0),
        totalPlannedKm,
        totalPlannedEnergyKm,
        totalPlannedAscent,
        daysCount: days.length,
        days
    };
}

/**
 * Bonus score for major transit hubs (train stations, central bus terminals)
 */
function getMajorHubBonus(stop) {
    if (!stop) return 0;
    const name = (stop.name || '').toLowerCase();
    if (stop.type === 'railway' || name.includes('vá.') || name.includes('vasútállomás')) return -2.8;
    if (name.includes('autóbusz-állomás') || name.includes('autóbusz-forduló') || name.includes('autóbusz-váróterem') || name.includes('központ') || name.includes('hév')) return -1.4;
    if (name.startsWith('névtelen')) return 3.0;
    return 0;
}

/**
 * Advance dateStr to the next Saturday or Sunday (inclusive)
 */
function getWeekendDatesGenerator(startDateStr) {
    const start = new Date((startDateStr || '2027-01-01') + 'T12:00:00Z');
    let cursor = new Date(start.getTime());

    return function nextWeekendDay() {
        while (true) {
            const dow = cursor.getUTCDay(); // 0 = Sun, 6 = Sat
            if (dow === 6 || dow === 0) {
                const dateStr = cursor.toISOString().split('T')[0];
                const dayName = dow === 6 ? 'Szombat' : 'Vasárnap';
                const isSaturday = dow === 6;
                cursor.setUTCDate(cursor.getUTCDate() + 1);
                return { date: dateStr, dayName, isSaturday };
            }
            cursor.setUTCDate(cursor.getUTCDate() + 1);
        }
    };
}

function buildElevationProfile(flatPoints, startKm, endKm, samples = 24) {
    const slice = flatPoints.filter(p => p.globalKm >= startKm - 0.05 && p.globalKm <= endKm + 0.05);
    if (slice.length === 0) return [];
    if (slice.length <= samples) {
        return slice.map(p => ({ km: parseFloat((p.globalKm - startKm).toFixed(2)), ele: p.ele || 200 }));
    }
    const out = [];
    for (let i = 0; i < samples; i++) {
        const idx = Math.min(slice.length - 1, Math.round((i / (samples - 1)) * (slice.length - 1)));
        const p = slice[idx];
        out.push({ km: parseFloat((p.globalKm - startKm).toFixed(2)), ele: p.ele || 200 });
    }
    return out;
}

const footRouteCache = new Map();
const returnTransitCache = new Map();

async function checkReturnTransitAvailable(stopName, originCandidates, dateStr, isSaturday) {
    if (!stopName || !originCandidates || originCandidates.length === 0) return { found: false };
    const cacheKey = `${stopName}|${originCandidates[0]}|${isSaturday ? 'sat' : 'sun'}`;
    if (returnTransitCache.has(cacheKey)) return returnTransitCache.get(cacheKey);

    const refDate = getReferenceWeekendDate(dateStr);
    const stopQueries = [stopName, cleanStopForMenetrendek(stopName), stopName.split(',')[0]?.trim()].filter(Boolean);

    // Query reference weekend date directly (reliable for 2027 planning) at 15:30
    const res = await queryLiveTransitLeg({
        fromQueries: [...new Set(stopQueries)].slice(0, 2),
        toQueries: originCandidates.slice(0, 2),
        dateStr: refDate,
        depTimeStr: '15:30',
        fallbackFromCoord: [47.5, 19.0],
        fallbackToCoord: [47.5, 19.0],
        directionLabel: 'transit_return'
    });

    const out = res.found
        ? { found: true, sampleTime: `${res.route.departureTime} → ${res.route.arrivalTime}` }
        : { found: false, sampleTime: null };

    returnTransitCache.set(cacheKey, out);
    return out;
}

/**
 * Verify via OSRM foot routing whether a real walkable path/road exists from trail endpoint to stop/accommodation
 */
async function validateFootPathOSRM(fromCoord, toCoord) {
    if (!fromCoord || !toCoord) return { reachable: true, distKm: null, coords: null };
    const key = `${fromCoord[0].toFixed(4)},${fromCoord[1].toFixed(4)}->${toCoord[0].toFixed(4)},${toCoord[1].toFixed(4)}`;
    if (footRouteCache.has(key)) return footRouteCache.get(key);

    const url = `https://router.project-osrm.org/route/v1/foot/${fromCoord[1]},${fromCoord[0]};${toCoord[1]},${toCoord[0]}?overview=simplified&geometries=geojson`;
    const result = await new Promise((resolve) => {
        const req = https.get(url, { headers: { 'User-Agent': 'VitaSteps-OKT-Planner/1.0' } }, (res) => {
            let d = '';
            res.on('data', c => d += c);
            res.on('end', () => {
                try {
                    const j = JSON.parse(d);
                    if (j.code === 'Ok' && j.routes && j.routes[0]) {
                        const r = j.routes[0];
                        const distKm = parseFloat((r.distance / 1000).toFixed(2));
                        const coords = r.geometry?.coordinates
                            ? r.geometry.coordinates.map(pt => [parseFloat(pt[1].toFixed(5)), parseFloat(pt[0].toFixed(5))])
                            : null;
                        resolve({ reachable: true, distKm, coords });
                        return;
                    }
                    resolve({ reachable: false, distKm: null, coords: null });
                } catch (e) {
                    resolve({ reachable: true, distKm: null, coords: null }); // fallback on parse error
                }
            });
        });
        req.on('error', () => resolve({ reachable: true, distKm: null, coords: null }));
        req.setTimeout(2200, () => {
            req.destroy();
            resolve({ reachable: true, distKm: null, coords: null });
        });
    });

    footRouteCache.set(key, result);
    return result;
}

/**
 * Select optimal cut prioritizing major stations/hubs or accommodations + real foot-path validation
 */
async function selectWeekendCut({
    flatPoints,
    pois,
    curKm,
    totalKm,
    targetDailyEnergyKm,
    maxDailyEnergyKm,
    needAccommodation,
    verifyReturnTransit = false,
    originCandidates = [],
    dateStr = '2027-01-03',
    isSaturday = false
}) {
    const remainingSeg = computeSegmentSlice(flatPoints, curKm, totalKm);
    if (remainingSeg.energyKm <= maxDailyEnergyKm * 1.08 && totalKm - curKm <= maxDailyEnergyKm * 1.15) {
        return {
            cutKm: totalKm,
            cutReason: 'Teljes OKT célpont (Hollóháza) elérve',
            accommodation: null,
            endStop: findNearestStopOnTrail(pois.transitStops, totalKm, 5.0),
            overstretchWarning: false
        };
    }

    const pool = needAccommodation ? pois.accommodations : pois.transitStops;
    const preMinKm = curKm + Math.max(5, targetDailyEnergyKm * 0.35);
    const preMaxKm = Math.min(totalKm, curKm + maxDailyEnergyKm * 1.15);
    const rawCandidates = pool.filter(p => p.oktKm >= preMinKm && p.oktKm <= preMaxKm);

    if (rawCandidates.length === 0) {
        const fallbackKm = Math.min(totalKm, parseFloat((curKm + targetDailyEnergyKm * 0.85).toFixed(2)));
        return {
            cutKm: fallbackKm,
            cutReason: 'Fix távvágás',
            accommodation: null,
            endStop: findNearestStopOnTrail(pois.transitStops, fallbackKm, 5.0),
            overstretchWarning: false
        };
    }

    const evaluated = rawCandidates.map(cand => ({
        cand,
        seg: computeSegmentSlice(flatPoints, curKm, cand.oktKm)
    }));

    // Score and get top candidates, then validate real walkable path via OSRM for detours > 0.25 km
    const minStrictEk = Math.max(10, targetDailyEnergyKm * 0.80);
    const inEkStrict = evaluated.filter(e => e.seg.energyKm >= minStrictEk && e.seg.energyKm <= maxDailyEnergyKm);
    const inEkRelaxed = inEkStrict.length > 0
        ? inEkStrict
        : evaluated.filter(e => e.seg.energyKm >= Math.max(8, targetDailyEnergyKm * 0.65) && e.seg.energyKm <= maxDailyEnergyKm * 1.15);
    const ekPool = inEkRelaxed.length > 0 ? inEkRelaxed : evaluated;

    const maxPreferredDetour = needAccommodation ? 1.2 : 0.6;
    const nearPool = ekPool.filter(e => e.cand.distToTrailKm <= maxPreferredDetour);
    const midPool = nearPool.length > 0 ? nearPool : ekPool.filter(e => e.cand.distToTrailKm <= 1.5);
    const activePool = midPool.length > 0 ? midPool : ekPool;

    const ranked = activePool.map(item => {
        const { cand, seg } = item;
        const ekPenalty = Math.abs(seg.energyKm - targetDailyEnergyKm) * 1.1;
        const detourPenalty = cand.distToTrailKm * 3.5;
        const overPenalty = seg.energyKm > maxDailyEnergyKm ? (seg.energyKm - maxDailyEnergyKm) * 2.5 : 0;
        const typePenalty = needAccommodation
            ? (ACCOMMODATION_SCORE_WEIGHT[cand.type] ?? 1.0) + (cand.name.startsWith('Névtelen') ? 3.5 : 0)
            : getMajorHubBonus(cand);
        return { item, baseScore: ekPenalty + detourPenalty + overPenalty + typePenalty };
    }).sort((a, b) => a.baseScore - b.baseScore);

    // Validate top 8 candidates via OSRM foot routing if detour > 0.25 km
    const topCands = ranked.slice(0, 8);
    const walkResults = await Promise.all(topCands.map(async (entry) => {
        const c = entry.item.cand;
        if (c.distToTrailKm <= 0.25) {
            return { entry, walk: { reachable: true, distKm: c.distToTrailKm, coords: null } };
        }
        const walk = await validateFootPathOSRM(entry.item.seg.endCoord, [c.lat, c.lon]);
        return { entry, walk };
    }));

    const scoredWalked = [];
    for (const { entry, walk } of walkResults) {
        if (!walk.reachable) continue;
        const realDetour = walk.distKm !== null ? walk.distKm : entry.item.cand.distToTrailKm;
        // Hard cap: reject absurd OSRM highway detours (e.g. 40 km around a mountain)
        if (realDetour > 3.5 || (walk.distKm !== null && entry.item.cand.distToTrailKm > 0.2 && walk.distKm > Math.max(2.5, entry.item.cand.distToTrailKm * 3.5))) {
            continue;
        }
        const detourRatioPenalty = (walk.distKm !== null && entry.item.cand.distToTrailKm > 0.2 && walk.distKm > entry.item.cand.distToTrailKm * 2.2) ? 8.0 : 0;
        const finalScore = entry.baseScore + (realDetour - entry.item.cand.distToTrailKm) * 2.5 + detourRatioPenalty;
        scoredWalked.push({ entry, walk, finalScore });
    }
    scoredWalked.sort((a, b) => a.finalScore - b.finalScore);

    let best = (scoredWalked[0] && scoredWalked[0].entry.item) || ranked[0].item;
    let bestWalkInfo = (scoredWalked[0] && scoredWalked[0].walk) || { reachable: true, distKm: best.cand.distToTrailKm, coords: null };
    let returnVerified = false;
    let returnSampleTime = null;

    if (!needAccommodation && verifyReturnTransit && originCandidates.length > 0 && scoredWalked.length > 0) {
        for (const candWrap of scoredWalked) {
            const stopName = candWrap.entry.item.cand.name;
            const check = await checkReturnTransitAvailable(stopName, originCandidates, dateStr, isSaturday);
            if (check.found) {
                best = candWrap.entry.item;
                bestWalkInfo = candWrap.walk;
                returnVerified = true;
                returnSampleTime = check.sampleTime;
                break;
            }
        }
    }

    return {
        cutKm: best.cand.oktKm,
        cutReason: needAccommodation
            ? `Szállás: ${best.cand.name} (${bestWalkInfo.distKm ?? best.cand.distToTrailKm} km gyalogút)`
            : `Nagyobb csomópont: ${best.cand.name}`,
        accommodation: needAccommodation ? best.cand : null,
        endStop: needAccommodation ? findNearestStopOnTrail(pois.transitStops, best.cand.oktKm, 4.0) : best.cand,
        walkDistKm: bestWalkInfo.distKm ?? best.cand.distToTrailKm,
        walkCoords: bestWalkInfo.coords,
        returnVerified,
        returnSampleTime,
        overstretchWarning: best.seg.energyKm > maxDailyEnergyKm
    };
}

/**
 * Fast full OKT Weekend Itinerary Scheduler (2027.01.01+ Saturdays & Sundays only)
 */
async function planOktFullWeekendItinerary({
    homeLat = 47.4979,
    homeLon = 19.0402,
    homeAddress = 'Budapest, Deák Ferenc tér',
    startKm = 0,
    endKm = null,
    startDate = '2027-01-01',
    weekendMode = 'weekend_wanderer', // 'weekend_wanderer' | 'weekend_commuter'
    targetDailyEnergyKm = 25,
    maxDailyEnergyKm = 32,
    paceKmh = 4.0,
    breaksCount = 2,
    breakDurationMin = 15,
    verifyReturnTransit = true
}) {
    const { dataset, pois, flatPoints } = loadOktData();
    const totalKm = endKm ? Math.min(dataset.totalDistanceKm, parseFloat(endKm)) : dataset.totalDistanceKm;
    const resolvedTargetEk = parseFloat(targetDailyEnergyKm || 25);
    const resolvedMaxEk = Math.max(resolvedTargetEk, parseFloat(maxDailyEnergyKm || 32));
    const nextWeekendDay = getWeekendDatesGenerator(startDate);

    let originCandidates = [];
    if (verifyReturnTransit) {
        originCandidates = buildAddressCandidates(homeAddress, homeLat, homeLon);
        const directStop = await resolveDirectNearbyStop(homeLat, homeLon, homeAddress);
        if (directStop?.name) originCandidates = [directStop.name, ...originCandidates];
        originCandidates = [...new Set(originCandidates)].slice(0, 3);
    }

    let curKm = Math.max(0, Math.min(totalKm - 1, parseFloat(startKm) || 0));
    const days = [];
    let dayNum = 0;

    // Guard max 160 weekend days (~80 weekends = 1.5 years)
    while (curKm < totalKm - 0.3 && dayNum < 160) {
        dayNum++;
        const { date, dayName, isSaturday } = nextWeekendDay();
        const isSunday = !isSaturday;
        const needAccommodation = (weekendMode === 'weekend_wanderer') && isSaturday;

        // Sunday fatigue factor in wanderer mode (-5%)
        const fatigueFactor = (weekendMode === 'weekend_wanderer' && isSunday) ? 0.95 : 1.0;
        const effectivePace = parseFloat((paceKmh * fatigueFactor).toFixed(2));

        const cut = await selectWeekendCut({
            flatPoints,
            pois,
            curKm,
            totalKm,
            targetDailyEnergyKm: resolvedTargetEk,
            maxDailyEnergyKm: resolvedMaxEk,
            needAccommodation,
            verifyReturnTransit,
            originCandidates,
            dateStr: date,
            isSaturday
        });

        const seg = computeSegmentSlice(flatPoints, curKm, cut.cutKm);
        const startStop = findNearestStopOnTrail(pois.transitStops, curKm, 4.0);
        const totalBreakMins = breaksCount * breakDurationMin;
        const walkMins = (seg.energyKm / effectivePace) * 60;
        const estimatedHikeMins = Math.round(walkMins + totalBreakMins);

        const waterCount = pois.water.filter(w => w.oktKm >= curKm && w.oktKm <= cut.cutKm).length;
        const shopCount = pois.shops.filter(s => s.oktKm >= curKm && s.oktKm <= cut.cutKm).length;

        days.push({
            dayNumber: dayNum,
            weekendNumber: Math.ceil(dayNum / 2),
            date,
            dayName,
            isSaturday,
            startKm: parseFloat(curKm.toFixed(2)),
            endKm: parseFloat(cut.cutKm.toFixed(2)),
            distanceKm: seg.distanceKm,
            ascentM: seg.ascentM,
            descentM: seg.descentM,
            energyKm: seg.energyKm,
            effectivePaceKmh: effectivePace,
            estimatedHikeMins,
            overstretchWarning: cut.overstretchWarning,
            cutReason: cut.cutReason,
            startStop,
            endStop: cut.endStop,
            accommodation: cut.accommodation,
            endWalkDistKm: cut.walkDistKm,
            endWalkCoords: cut.walkCoords,
            returnVerified: cut.returnVerified || false,
            returnSampleTime: cut.returnSampleTime || null,
            waterCount,
            shopCount,
            elevProfile: buildElevationProfile(flatPoints, curKm, cut.cutKm, 22),
            coordinates: seg.coordinates
        });

        curKm = cut.cutKm;
    }

    // Group into weekends
    const weekendsMap = new Map();
    for (const d of days) {
        if (!weekendsMap.has(d.weekendNumber)) {
            weekendsMap.set(d.weekendNumber, {
                weekendNumber: d.weekendNumber,
                startDate: d.date,
                endDate: d.date,
                startKm: d.startKm,
                endKm: d.endKm,
                totalKm: 0,
                totalAscentM: 0,
                totalEnergyKm: 0,
                days: []
            });
        }
        const wk = weekendsMap.get(d.weekendNumber);
        wk.endDate = d.date;
        wk.endKm = d.endKm;
        wk.totalKm = parseFloat((wk.totalKm + d.distanceKm).toFixed(2));
        wk.totalAscentM += d.ascentM;
        wk.totalEnergyKm = parseFloat((wk.totalEnergyKm + d.energyKm).toFixed(2));
        wk.days.push(d);
    }

    const weekends = Array.from(weekendsMap.values());
    const totalPlannedKm = parseFloat(days.reduce((s, d) => s + d.distanceKm, 0).toFixed(2));
    const totalPlannedEnergyKm = parseFloat(days.reduce((s, d) => s + d.energyKm, 0).toFixed(2));
    const totalPlannedAscent = days.reduce((s, d) => s + d.ascentM, 0);

    return {
        weekendMode,
        home: { address: homeAddress, lat: homeLat, lon: homeLon },
        startDate,
        finishDate: days[days.length - 1]?.date || startDate,
        startKm: parseFloat(startKm) || 0,
        endKm: parseFloat(curKm.toFixed(2)),
        totalPlannedKm,
        totalPlannedEnergyKm,
        totalPlannedAscent,
        weekendsCount: weekends.length,
        daysCount: days.length,
        weekends
    };
}

function getReferenceWeekendDate(targetDateStr) {
    const target = new Date((targetDateStr || '2027-01-02') + 'T12:00:00Z');
    const targetDow = target.getUTCDay(); // 0=Sun, 6=Sat
    const now = new Date();
    now.setUTCHours(12, 0, 0, 0);
    now.setUTCDate(now.getUTCDate() + 1);
    while (now.getUTCDay() !== targetDow) {
        now.setUTCDate(now.getUTCDate() + 1);
    }
    return now.toISOString().split('T')[0];
}

/**
 * On-demand live Menetrendek query for a specific weekend day's start/end stop
 */
async function queryWeekendDayTransit({
    homeLat = 47.4979,
    homeLon = 19.0402,
    homeAddress = 'Budapest, Deák Ferenc tér',
    startStopName,
    endStopName,
    dateStr,
    homeDeparture = '07:00',
    returnDeparture = '16:30'
}) {
    let originCandidates = buildAddressCandidates(homeAddress, homeLat, homeLon);
    const directStop = await resolveDirectNearbyStop(homeLat, homeLon, homeAddress);
    if (directStop?.name) originCandidates = [directStop.name, ...originCandidates];
    originCandidates = [...new Set(originCandidates)].slice(0, 4);

    async function runQueryForDate(qDate) {
        let outbound = null;
        if (startStopName) {
            const res = await queryLiveTransitLeg({
                fromQueries: originCandidates,
                toQueries: [startStopName, cleanStopForMenetrendek(startStopName), startStopName.split(',')[0]?.trim()],
                dateStr: qDate,
                depTimeStr: homeDeparture,
                fallbackFromCoord: [homeLat, homeLon],
                fallbackToCoord: [homeLat, homeLon],
                directionLabel: 'transit'
            });
            if (res.found) outbound = res;
        }

        let inbound = null;
        if (endStopName) {
            const res = await queryLiveTransitLeg({
                fromQueries: [endStopName, cleanStopForMenetrendek(endStopName), endStopName.split(',')[0]?.trim()],
                toQueries: originCandidates,
                dateStr: qDate,
                depTimeStr: returnDeparture,
                fallbackFromCoord: [homeLat, homeLon],
                fallbackToCoord: [homeLat, homeLon],
                directionLabel: 'transit_return'
            });
            if (res.found) inbound = res;
        }
        return { outbound, inbound };
    }

    let result = await runQueryForDate(dateStr);
    let usedReferenceDate = null;

    if ((!result.outbound && startStopName) || (!result.inbound && endStopName)) {
        const refDate = getReferenceWeekendDate(dateStr);
        if (refDate !== dateStr) {
            const refRes = await runQueryForDate(refDate);
            if (!result.outbound && refRes.outbound) {
                result.outbound = refRes.outbound;
                usedReferenceDate = refDate;
            }
            if (!result.inbound && refRes.inbound) {
                result.inbound = refRes.inbound;
                usedReferenceDate = refDate;
            }
        }
    }

    return { dateStr, usedReferenceDate, outbound: result.outbound, inbound: result.inbound };
}

module.exports = {
    getOktStagesSummary,
    planOktMultiDayTrip,
    planOktFullWeekendItinerary,
    queryWeekendDayTransit,
    computeSegmentSlice,
    selectOptimalCut
};
