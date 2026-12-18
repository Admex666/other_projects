/**
 * Build OKT (Országos Kéktúra) 27-Stage Dataset from OpenStreetMap + Open-Meteo Elevation
 * Output: landing_predikalo1/companion/data/okt_dataset.json
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const OUTPUT_PATH = path.resolve(__dirname, '../companion/data/okt_dataset.json');
const SUPERROUTE_ID = 6007494;

function fetchJson(url, retries = 3) {
    return new Promise((resolve, reject) => {
        const attempt = (n) => {
            const req = https.get(url, { headers: { 'User-Agent': 'VitaSteps-OKT-Builder/1.0' } }, (res) => {
                let d = '';
                res.on('data', c => d += c);
                res.on('end', () => {
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        try {
                            resolve(JSON.parse(d));
                        } catch (e) {
                            if (n > 0) setTimeout(() => attempt(n - 1), 1000);
                            else reject(new Error(`JSON parse error on ${url}`));
                        }
                    } else if (n > 0) {
                        setTimeout(() => attempt(n - 1), 1500);
                    } else {
                        reject(new Error(`HTTP ${res.statusCode} for ${url}`));
                    }
                });
            });
            req.on('error', (err) => {
                if (n > 0) setTimeout(() => attempt(n - 1), 1500);
                else reject(err);
            });
            req.setTimeout(25000, () => {
                req.destroy();
                if (n > 0) setTimeout(() => attempt(n - 1), 1500);
                else reject(new Error(`Timeout on ${url}`));
            });
        };
        attempt(retries);
    });
}

function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Stitch unordered/ordered OSM ways of a stage relation into a continuous polyline
 */
function stitchStageWays(relation, elements) {
    const nodeMap = new Map();
    const wayMap = new Map();

    for (const el of elements) {
        if (el.type === 'node') {
            nodeMap.set(el.id, [el.lat, el.lon]);
        } else if (el.type === 'way') {
            wayMap.set(el.id, el.nodes || []);
        }
    }

    const wayMembers = (relation.members || [])
        .filter(m => m.type === 'way' && (!m.role || m.role === '' || m.role === 'forward' || m.role === 'backward'))
        .map(m => wayMap.get(m.ref))
        .filter(nodes => nodes && nodes.length >= 2);

    if (wayMembers.length === 0) return [];

    // Greedy chain stitching from first way
    const used = new Array(wayMembers.length).fill(false);
    const chains = [];

    for (let startIdx = 0; startIdx < wayMembers.length; startIdx++) {
        if (used[startIdx]) continue;
        used[startIdx] = true;
        let chain = [...wayMembers[startIdx]];

        let extended = true;
        while (extended) {
            extended = false;
            const headId = chain[0];
            const tailId = chain[chain.length - 1];

            for (let i = 0; i < wayMembers.length; i++) {
                if (used[i]) continue;
                const w = wayMembers[i];
                const wStart = w[0];
                const wEnd = w[w.length - 1];

                if (tailId === wStart) {
                    chain.push(...w.slice(1));
                    used[i] = true;
                    extended = true;
                    break;
                } else if (tailId === wEnd) {
                    chain.push(...[...w].reverse().slice(1));
                    used[i] = true;
                    extended = true;
                    break;
                } else if (headId === wEnd) {
                    chain = [...w.slice(0, -1), ...chain];
                    used[i] = true;
                    extended = true;
                    break;
                } else if (headId === wStart) {
                    chain = [...[...w].reverse().slice(0, -1), ...chain];
                    used[i] = true;
                    extended = true;
                    break;
                }
            }
        }
        chains.push(chain);
    }

    // Pick longest chain (or merge close chains in order)
    chains.sort((a, b) => b.length - a.length);
    const mainChain = chains[0] || [];

    const coords = [];
    for (const nid of mainChain) {
        const c = nodeMap.get(nid);
        if (c) coords.push(c);
    }
    return coords;
}

/**
 * Downsample coordinates every ~150m to keep dataset compact while preserving accuracy
 */
function samplePolyline(coords, stepKm = 0.15) {
    if (!coords || coords.length === 0) return [];
    const sampled = [{ lat: coords[0][0], lon: coords[0][1], distFromStageStartKm: 0 }];
    let accKm = 0;
    let lastKeptKm = 0;

    for (let i = 1; i < coords.length; i++) {
        const segKm = haversineKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
        accKm += segKm;
        if (accKm - lastKeptKm >= stepKm || i === coords.length - 1) {
            sampled.push({
                lat: parseFloat(coords[i][0].toFixed(5)),
                lon: parseFloat(coords[i][1].toFixed(5)),
                distFromStageStartKm: parseFloat(accKm.toFixed(3))
            });
            lastKeptKm = accKm;
        }
    }
    return sampled;
}

/**
 * Fetch elevation in batches of 50 points from Open-Meteo Elevation API
 */
async function enrichElevations(points) {
    const batchSize = 50;
    for (let i = 0; i < points.length; i += batchSize) {
        const batch = points.slice(i, i + batchSize);
        const lats = batch.map(p => p.lat).join(',');
        const lons = batch.map(p => p.lon).join(',');
        const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
        let ok = false;
        for (let attempt = 0; attempt < 4 && !ok; attempt++) {
            try {
                const res = await fetchJson(url, 1);
                if (res && Array.isArray(res.elevation)) {
                    res.elevation.forEach((ele, idx) => {
                        batch[idx].ele = Math.round(ele);
                    });
                    ok = true;
                }
            } catch (e) {
                await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
            }
        }
        if (!ok) {
            console.warn(`Elevation batch ${i} failed after retries`);
            batch.forEach(p => { if (p.ele === undefined) p.ele = 200; });
        }
        await new Promise(r => setTimeout(r, 250));
    }
}

async function main() {
    console.log('1. Fetching OKT Superroute (6007494) from OSM...');
    const sup = await fetchJson(`https://api.openstreetmap.org/api/0.6/relation/${SUPERROUTE_ID}.json`);
    const stageRefs = sup.elements[0].members.filter(m => m.type === 'relation').map(m => m.ref);
    console.log(`Found ${stageRefs.length} OKT stage relations.`);

    const stages = [];
    let cumulativeKm = 0;

    for (let i = 0; i < stageRefs.length; i++) {
        const relId = stageRefs[i];
        console.log(`[${i + 1}/${stageRefs.length}] Downloading relation ${relId}...`);
        const full = await fetchJson(`https://api.openstreetmap.org/api/0.6/relation/${relId}/full.json`);
        const relEl = full.elements.find(e => e.type === 'relation' && e.id === relId);
        const name = relEl?.tags?.name || `OKT ${i + 1}. szakasz`;

        const rawCoords = stitchStageWays(relEl, full.elements);
        const sampled = samplePolyline(rawCoords, 0.2); // 200m resolution -> ~6000 pts total

        await enrichElevations(sampled);

        // Compute stage distance, ascent, descent, energyKm
        const stageDistKm = sampled.length > 0 ? sampled[sampled.length - 1].distFromStageStartKm : 0;
        let ascentM = 0;
        let descentM = 0;
        for (let k = 0; k < sampled.length; k++) {
            sampled[k].globalKm = parseFloat((cumulativeKm + sampled[k].distFromStageStartKm).toFixed(3));
            if (k > 0) {
                const diff = (sampled[k].ele || 0) - (sampled[k - 1].ele || 0);
                // Smooth minor DEM noise (threshold 3m)
                if (diff >= 3) ascentM += diff;
                else if (diff <= -3) descentM += Math.abs(diff);
            }
        }

        const energyKm = parseFloat((stageDistKm + ascentM / 95).toFixed(2));
        const startPt = sampled[0] || { lat: 0, lon: 0, ele: 0 };
        const endPt = sampled[sampled.length - 1] || { lat: 0, lon: 0, ele: 0 };

        stages.push({
            stageNumber: i + 1,
            osmRelationId: relId,
            name,
            startKm: parseFloat(cumulativeKm.toFixed(2)),
            endKm: parseFloat((cumulativeKm + stageDistKm).toFixed(2)),
            distanceKm: parseFloat(stageDistKm.toFixed(2)),
            ascentM: Math.round(ascentM),
            descentM: Math.round(descentM),
            energyKm,
            startCoord: [startPt.lat, startPt.lon],
            endCoord: [endPt.lat, endPt.lon],
            points: sampled
        });

        cumulativeKm += stageDistKm;
        console.log(`   -> ${name}: ${stageDistKm.toFixed(1)} km | +${Math.round(ascentM)}m | ${sampled.length} pts | cum: ${cumulativeKm.toFixed(1)} km`);
    }

    const outDir = path.dirname(OUTPUT_PATH);
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

    const dataset = {
        generatedAt: new Date().toISOString(),
        source: 'OpenStreetMap (relation/6007494) + Open-Meteo Elevation',
        totalStages: stages.length,
        totalDistanceKm: parseFloat(cumulativeKm.toFixed(2)),
        totalAscentM: stages.reduce((s, st) => s + st.ascentM, 0),
        stages
    };

    fs.writeFileSync(OUTPUT_PATH, JSON.stringify(dataset, null, 2), 'utf8');
    console.log(`\nDONE! Saved ${OUTPUT_PATH} (${(fs.statSync(OUTPUT_PATH).size / (1024 * 1024)).toFixed(2)} MB)`);
    console.log(`Total OKT distance: ${dataset.totalDistanceKm} km | Total ascent: +${dataset.totalAscentM} m`);
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
