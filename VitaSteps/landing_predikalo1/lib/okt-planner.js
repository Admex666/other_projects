/**
 * OKT (Országos Kéktúra) Multi-Day Etap Optimizer & Fixed-Home Logistics Planner
 * Reuses live Menetrendek.hu transit helpers from companion-service.js and menetrendek-client.js
 */

const fs = require('fs');
const path = require('path');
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

    // Strict primary Energy KM window: avoid short 13:25 finish days when valid options exist
    const minStrictEk = Math.max(10, targetDailyEnergyKm * 0.80);
    let activePool = evaluated.filter(e => e.seg.energyKm >= minStrictEk && e.seg.energyKm <= maxDailyEnergyKm);

    if (activePool.length === 0) {
        const minRelaxedEk = Math.max(8, targetDailyEnergyKm * 0.65);
        activePool = evaluated.filter(e => e.seg.energyKm >= minRelaxedEk && e.seg.energyKm <= maxDailyEnergyKm * 1.15);
    }

    if (activePool.length === 0) {
        activePool = evaluated;
    }

    let best = null;
    let bestScore = Infinity;

    for (const item of activePool) {
        const { cand, seg } = item;
        const ekPenalty = Math.abs(seg.energyKm - targetDailyEnergyKm) * 1.2;
        const detourPenalty = cand.distToTrailKm * 0.8;
        const overPenalty = seg.energyKm > maxDailyEnergyKm ? (seg.energyKm - maxDailyEnergyKm) * 2.5 : 0;
        const typePenalty = needAccommodation
            ? (ACCOMMODATION_SCORE_WEIGHT[cand.type] ?? 1.0) + (cand.name.startsWith('Névtelen') ? 3.5 : 0)
            : (cand.type === 'railway' ? -0.5 : 0);

        const score = ekPenalty + detourPenalty + overPenalty + typePenalty;
        if (score < bestScore) {
            bestScore = score;
            best = item;
        }
    }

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

module.exports = {
    getOktStagesSummary,
    planOktMultiDayTrip,
    computeSegmentSlice,
    selectOptimalCut
};
