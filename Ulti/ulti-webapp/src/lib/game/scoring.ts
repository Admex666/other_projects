import { Card, Suit } from './deck'
import { Bid, BASE_CONTRACT_NAMES, isNoTrumpContract, normalizeBid } from './rules'
import { GameStateData } from '@/store/gameStore'

export interface PlayerScore {
    playerId: string
    isBidWinner: boolean
    cardPoints: number // 10k, Ászok + utolsó ütés (+10), max 90
    announcePoints: number // bemondott 20-ak, 40-ek értéke
    totalPoints: number // cardPoints + announcePoints
    wonTricksCount: number
    wonLastTrick: boolean
    moneyDelta: number // The final calculation of win/loss in units (points/money)
}

export interface ScoreBreakdownItem {
    key: string
    label: string
    playerId?: string
    perDefenderDelta: number
    formula: string
}

export interface GameResult {
    bid: Bid
    trumpSuit: string | null
    bidWinnerId: string
    defendersIds: string[]
    scores: Record<string, PlayerScore>
    baseBidValue: number
    multiplier: number // Kontrák miatt (1, 2, 4)
    bidSuccessful: boolean
    silentUltiWinner?: string // Különdíjas csendes ulti nyertes (ha van)
    silentUltiLoser?: string  // Ha valaki elbukta az adu hetest az utolsó ütésben
    silent100Winner?: 'bidder' | 'defenders'
    silentNegyAszWinner?: 'bidder' | 'defenders'
    silentDurchmarsWinner?: 'bidder' | 'defenders'
    ultiBuktatasPenalty?: number // Kontrától független +4 pont védőnként, ha a vállalt Ulti elbukik
    breakdown?: ScoreBreakdownItem[]
}

function formatSigned(val: number): string {
    return val > 0 ? `+${val}` : `${val}`
}

function formatFormula(
    signedBase: number,
    pirosMult: number,
    effectiveDoubles: number,
    finalDelta: number
): string {
    const parts: string[] = [formatSigned(signedBase)]
    if (pirosMult === 2) parts.push('2 (Piros)')
    if (effectiveDoubles === 1) parts.push('2 (Kontra)')
    else if (effectiveDoubles === 2) parts.push('4 (Rekontra)')
    return `${parts.join(' × ')} = ${formatSigned(finalDelta)}`
}

const SUITS: Suit[] = ['piros', 'tok', 'zold', 'makk']

function getCardPointValue(card: Card): number {
    if (card.rank === 'asz' || card.rank === 'x') return 10
    return 0
}

export function calculateGameScore(
    state: GameStateData,
    currentBid: Bid,
    trumpSuit: string | null,
    p1: string, p2: string, p3: string
): GameResult {
    const players = [p1, p2, p3]
    const bidWinnerId = currentBid.player_id
    const defendersIds = players.filter(p => p !== bidWinnerId)

    // 1. Initialize Scores
    const scores: Record<string, PlayerScore> = {}
    players.forEach(p => {
        scores[p] = {
            playerId: p, isBidWinner: p === bidWinnerId,
            cardPoints: 0, announcePoints: 0, totalPoints: 0,
            wonTricksCount: 0, wonLastTrick: false, moneyDelta: 0
        }
    })

    // 2. Tally Trick Points (Ász, Tízes, Utolsó ütés +10) & Trick Counts
    const tricks = state.tricksWon || []
    const isFullGame = tricks.length === 10
    tricks.forEach((trick, index) => {
        const winner = trick.winner
        scores[winner].wonTricksCount += 1

        trick.cards.forEach(tc => {
            scores[winner].cardPoints += getCardPointValue(tc.card)
        })

        if (isFullGame && index === 9) {
            scores[winner].wonLastTrick = true
            scores[winner].cardPoints += 10
        }
    })

    // Talon pontok a Védőké (ha van benne Ász vagy Tízes)
    if (state.talon && state.talon.length > 0) {
        let talonPts = 0
        state.talon.forEach(c => talonPts += getCardPointValue(c))
        scores[defendersIds[0]].cardPoints += talonPts
    }

    // 3. Tally Announcements (20, 40)
    const announcements = state.announcements || []
    announcements.forEach(ann => {
        const pts = ann.type === '40' ? 40 : 20
        scores[ann.player_id].announcePoints += pts
    })

    // Sum up totals
    players.forEach(p => {
        scores[p].totalPoints = scores[p].cardPoints + scores[p].announcePoints
    })

    // 4. Calculate Multipliers from Doubles (max 2 doubles: Kontra = 2x, Rekontra = 4x)
    const doubles = state.doubles || []
    const multiplier = Math.pow(2, Math.min(doubles.length, 2))
    const getComponentMultiplier = (componentKey: string) => {
        const matching = doubles.filter(d => !d.component || d.component === 'all' || d.component === componentKey)
        const count = Math.min(matching.length, 2)
        return { effectiveDoubles: count, multiplier: Math.pow(2, count) }
    }

    // Normalize structured bid
    const normalized = normalizeBid(currentBid)
    const { baseContract, hasUlti, hasNegyAsz, isPiros } = normalized
    const isNoTrump = baseContract === 'pass' || isNoTrumpContract(baseContract)
    const pirosMult = isPiros && !isNoTrump ? 2 : 1

    const bidderTotal = scores[bidWinnerId].totalPoints
    const defendersTotal = scores[defendersIds[0]].totalPoints + scores[defendersIds[1]].totalPoints

    // Collect cards held/played by bidder for 40-100 / 20-100 qualification check
    const bidderPlayedCards: Card[] = []
    tricks.forEach(trick => {
        trick.cards.forEach(tc => {
            if (tc.player_id === bidWinnerId) bidderPlayedCards.push(tc.card)
        })
    })
    if (state.hands?.[bidWinnerId]) {
        bidderPlayedCards.push(...state.hands[bidWinnerId])
    }

    // Count Aces won in tricks by bidder and by defenders (talon Aces excluded)
    const countAcesInTricks = (ownerIds: string[]): number => {
        let count = 0
        tricks.forEach(trick => {
            if (ownerIds.includes(trick.winner)) {
                trick.cards.forEach(tc => {
                    if (tc.card.rank === 'asz') count += 1
                })
            }
        })
        return count
    }
    const bidderAcesWon = countAcesInTricks([bidWinnerId])
    const defendersAcesWon = countAcesInTricks(defendersIds)

    // 5. Evaluate Contract Components
    const baseBidValue = currentBid.baseValue
    let baseContractSuccess = true
    let perDefenderDelta = 0

    let silent100Winner: 'bidder' | 'defenders' | undefined
    let silentUltiWinner: string | undefined
    let silentUltiLoser: string | undefined
    let silentNegyAszWinner: 'bidder' | 'defenders' | undefined
    let silentDurchmarsWinner: 'bidder' | 'defenders' | undefined
    let ultiBuktatasPenalty: number | undefined

    const breakdown: ScoreBreakdownItem[] = []

    const evaluateBaseContract = (): { success: boolean; unitValue: number; baseUnit: number; effectiveDoubles: number } => {
        const { effectiveDoubles, multiplier } = getComponentMultiplier(baseContract)
        switch (baseContract) {
            case 'pass':
                return { success: true, unitValue: 0, baseUnit: 0, effectiveDoubles }
            case 'parti': {
                const won = bidderTotal > defendersTotal
                if (won && bidderTotal >= 100) {
                    silent100Winner = 'bidder'
                    return { success: true, unitValue: (2 + effectiveDoubles * 2) * pirosMult, baseUnit: 2, effectiveDoubles }
                }
                if (!won && defendersTotal >= 100) {
                    silent100Winner = 'defenders'
                    return { success: false, unitValue: (2 + effectiveDoubles * 2) * pirosMult, baseUnit: 2, effectiveDoubles }
                }
                return { success: won, unitValue: 1 * pirosMult * multiplier, baseUnit: 1, effectiveDoubles }
            }
            case '40-100': {
                const has40InAnnouncements = announcements.some(a => a.player_id === bidWinnerId && a.type === '40')
                const has40InCards = trumpSuit !== null &&
                    bidderPlayedCards.some(c => c.suit === trumpSuit && c.rank === 'felso') &&
                    bidderPlayedCards.some(c => c.suit === trumpSuit && c.rank === 'kiraly')
                const qualified40 = has40InAnnouncements || has40InCards
                const won = qualified40 && scores[bidWinnerId].cardPoints >= 60
                return { success: won, unitValue: 4 * pirosMult * multiplier, baseUnit: 4, effectiveDoubles }
            }
            case '20-100': {
                const has20InAnnouncements = announcements.some(a => a.player_id === bidWinnerId && a.type === '20')
                const has20InCards = SUITS.some(s =>
                    s !== trumpSuit &&
                    bidderPlayedCards.some(c => c.suit === s && c.rank === 'felso') &&
                    bidderPlayedCards.some(c => c.suit === s && c.rank === 'kiraly')
                )
                const qualified20 = has20InAnnouncements || has20InCards
                const won = qualified20 && scores[bidWinnerId].cardPoints >= 80
                return { success: won, unitValue: 8 * pirosMult * multiplier, baseUnit: 8, effectiveDoubles }
            }
            case 'betli':
                return { success: scores[bidWinnerId].wonTricksCount === 0, unitValue: 5 * multiplier, baseUnit: 5, effectiveDoubles }
            case 'rebetli':
                return { success: scores[bidWinnerId].wonTricksCount === 0, unitValue: 10 * multiplier, baseUnit: 10, effectiveDoubles }
            case 'teritett_betli':
                return { success: scores[bidWinnerId].wonTricksCount === 0, unitValue: 20 * multiplier, baseUnit: 20, effectiveDoubles }
            case 'durchmars':
                return { success: scores[bidWinnerId].wonTricksCount === 10, unitValue: 6 * pirosMult * multiplier, baseUnit: 6, effectiveDoubles }
            case 'teritett_durchmars':
                return { success: scores[bidWinnerId].wonTricksCount === 10, unitValue: 12 * pirosMult * multiplier, baseUnit: 12, effectiveDoubles }
            case 'szinnelkuli_durchmars':
                return { success: scores[bidWinnerId].wonTricksCount === 10, unitValue: 6 * multiplier, baseUnit: 6, effectiveDoubles }
            case 'redurchmars':
                return { success: scores[bidWinnerId].wonTricksCount === 10, unitValue: 12 * multiplier, baseUnit: 12, effectiveDoubles }
            case 'szinnelkuli_teritett_durchmars':
                return { success: scores[bidWinnerId].wonTricksCount === 10, unitValue: 24 * multiplier, baseUnit: 24, effectiveDoubles }
        }
    }

    const baseEval = evaluateBaseContract()
    baseContractSuccess = baseEval.success
    const baseDelta = baseEval.success ? baseEval.unitValue : -baseEval.unitValue
    perDefenderDelta += baseDelta

    if (baseContract === 'pass') {
        breakdown.push({
            key: 'base_pass',
            label: 'Passz',
            perDefenderDelta: 0,
            formula: '0 = 0',
        })
    } else if (silent100Winner) {
        const statusLabel = baseEval.success ? 'Nyert' : 'Vesztett'
        const pirosLabel = pirosMult === 2 ? 'Piros ' : ''
        const basePart = baseEval.effectiveDoubles === 0
            ? '2'
            : baseEval.effectiveDoubles === 1
                ? '(2 + 2 (Kontra))'
                : '(2 + 4 (Rekontra))'
        const formulaParts = [`${baseEval.success ? '+' : '-'}${basePart}`]
        if (pirosMult === 2) formulaParts.push('2 (Piros)')
        breakdown.push({
            key: 'base_silent_100',
            label: `${statusLabel} ${pirosLabel}Csendes 100`,
            perDefenderDelta: baseDelta,
            formula: `${formulaParts.join(' × ')} = ${formatSigned(baseDelta)}`,
        })
    } else {
        const statusLabel = baseEval.success ? 'Nyert' : 'Vesztett'
        const pirosLabel = pirosMult === 2 ? 'Piros ' : ''
        const contractName = BASE_CONTRACT_NAMES[baseContract]
        const signedBase = baseEval.success ? baseEval.baseUnit : -baseEval.baseUnit
        breakdown.push({
            key: `base_${baseContract}`,
            label: `${statusLabel} ${pirosLabel}${contractName}`,
            perDefenderDelta: baseDelta,
            formula: formatFormula(signedBase, pirosMult, baseEval.effectiveDoubles, baseDelta),
        })
    }

    let ultiSuccess = true
    if (hasUlti) {
        const lastTrick = tricks[9]
        const lastTrickCards = lastTrick?.cards || []
        const wonLast = scores[bidWinnerId].wonLastTrick
        const playedTrumpSeven = trumpSuit !== null && lastTrickCards.some(
            tc => tc.player_id === bidWinnerId && tc.card.suit === trumpSuit && tc.card.rank === 'vii'
        )
        ultiSuccess = wonLast && playedTrumpSeven
        const { effectiveDoubles: ultiDoubles, multiplier: ultiMultiplier } = getComponentMultiplier('ulti')
        const ultiUnit = 4 * pirosMult * ultiMultiplier
        const ultiDelta = ultiSuccess ? ultiUnit : -ultiUnit
        perDefenderDelta += ultiDelta
        breakdown.push({
            key: 'ulti',
            label: `${ultiSuccess ? 'Nyert' : 'Vesztett'} ${pirosMult === 2 ? 'Piros ' : ''}Ulti`,
            perDefenderDelta: ultiDelta,
            formula: formatFormula(ultiSuccess ? 4 : -4, pirosMult, ultiDoubles, ultiDelta),
        })
        if (!ultiSuccess) {
            ultiBuktatasPenalty = 4 // Unmultiplied special penalty
            perDefenderDelta -= ultiBuktatasPenalty
            breakdown.push({
                key: 'ulti_buktatas',
                label: 'Ultimóbuktatási különdíj',
                perDefenderDelta: -ultiBuktatasPenalty,
                formula: '-4 = -4',
            })
        }
    }

    let negyAszSuccess = true
    if (hasNegyAsz) {
        negyAszSuccess = bidderAcesWon === 4
        const { effectiveDoubles: negyAszDoubles, multiplier: negyAszMultiplier } = getComponentMultiplier('negy_asz')
        const negyAszUnit = 4 * pirosMult * negyAszMultiplier
        const negyAszDelta = negyAszSuccess ? negyAszUnit : -negyAszUnit
        perDefenderDelta += negyAszDelta
        breakdown.push({
            key: 'negy_asz',
            label: `${negyAszSuccess ? 'Nyert' : 'Vesztett'} ${pirosMult === 2 ? 'Piros ' : ''}Négy Ász`,
            perDefenderDelta: negyAszDelta,
            formula: formatFormula(negyAszSuccess ? 4 : -4, pirosMult, negyAszDoubles, negyAszDelta),
        })
    }

    const bidSuccessful = baseContractSuccess && ultiSuccess && negyAszSuccess

    // 6. Silent Bonuses (Csendes teljesítések — only in Adujátékok)
    if (!isNoTrump) {
        // Csendes Ulti (+2 / -2, Pirosban x2)
        if (!hasUlti && isFullGame && trumpSuit !== null) {
            const lastTrick = tricks[9]
            const trumpSevenEntry = lastTrick.cards.find(
                tc => tc.card.suit === trumpSuit && tc.card.rank === 'vii'
            )
            if (trumpSevenEntry) {
                const silentUltiPoints = 2 * pirosMult
                const holderId = trumpSevenEntry.player_id
                if (holderId === bidWinnerId) {
                    if (lastTrick.winner === bidWinnerId) {
                        silentUltiWinner = bidWinnerId
                        perDefenderDelta += silentUltiPoints
                        breakdown.push({
                            key: 'silent_ulti',
                            label: 'Csendes Ulti',
                            playerId: holderId,
                            perDefenderDelta: silentUltiPoints,
                            formula: formatFormula(2, pirosMult, 0, silentUltiPoints),
                        })
                    } else {
                        silentUltiLoser = bidWinnerId
                        perDefenderDelta -= silentUltiPoints
                        breakdown.push({
                            key: 'silent_ulti',
                            label: 'Csendes Ulti (bukás)',
                            playerId: holderId,
                            perDefenderDelta: -silentUltiPoints,
                            formula: formatFormula(-2, pirosMult, 0, -silentUltiPoints),
                        })
                    }
                } else {
                    // Defender played trump 7 in last trick -> joint defender payout
                    if (defendersIds.includes(lastTrick.winner) && lastTrick.winner === holderId) {
                        silentUltiWinner = holderId
                        perDefenderDelta -= silentUltiPoints
                        breakdown.push({
                            key: 'silent_ulti',
                            label: 'Csendes Ulti',
                            playerId: holderId,
                            perDefenderDelta: -silentUltiPoints,
                            formula: formatFormula(-2, pirosMult, 0, -silentUltiPoints),
                        })
                    } else {
                        silentUltiLoser = holderId
                        perDefenderDelta += silentUltiPoints
                        breakdown.push({
                            key: 'silent_ulti',
                            label: 'Csendes Ulti (bukás)',
                            playerId: holderId,
                            perDefenderDelta: silentUltiPoints,
                            formula: formatFormula(2, pirosMult, 0, silentUltiPoints),
                        })
                    }
                }
            }
        }

        // Csendes Négy Ász (+2, Pirosban x2, disabled in Durchmars, excludes talon Aces)
        const isDurchmarsContract = baseContract === 'durchmars' || baseContract === 'teritett_durchmars'
        if (!hasNegyAsz && !isDurchmarsContract) {
            const silentNegyAszPoints = 2 * pirosMult
            if (bidderAcesWon === 4) {
                silentNegyAszWinner = 'bidder'
                perDefenderDelta += silentNegyAszPoints
                breakdown.push({
                    key: 'silent_negy_asz',
                    label: 'Csendes Négy Ász (Felvevő)',
                    perDefenderDelta: silentNegyAszPoints,
                    formula: formatFormula(2, pirosMult, 0, silentNegyAszPoints),
                })
            } else if (defendersAcesWon === 4) {
                silentNegyAszWinner = 'defenders'
                perDefenderDelta -= silentNegyAszPoints
                breakdown.push({
                    key: 'silent_negy_asz',
                    label: 'Csendes Négy Ász (Védők)',
                    perDefenderDelta: -silentNegyAszPoints,
                    formula: formatFormula(-2, pirosMult, 0, -silentNegyAszPoints),
                })
            }
        }

        // Csendes Durchmars (+3, Pirosban x2, only if not already a Durchmars contract)
        if (!isDurchmarsContract && isFullGame) {
            const silentDurchmarsPoints = 3 * pirosMult
            const defendersTricksCount = scores[defendersIds[0]].wonTricksCount + scores[defendersIds[1]].wonTricksCount
            if (scores[bidWinnerId].wonTricksCount === 10) {
                silentDurchmarsWinner = 'bidder'
                perDefenderDelta += silentDurchmarsPoints
                breakdown.push({
                    key: 'silent_durchmars',
                    label: 'Csendes Durchmars (Felvevő)',
                    perDefenderDelta: silentDurchmarsPoints,
                    formula: formatFormula(3, pirosMult, 0, silentDurchmarsPoints),
                })
            } else if (defendersTricksCount === 10) {
                silentDurchmarsWinner = 'defenders'
                perDefenderDelta -= silentDurchmarsPoints
                breakdown.push({
                    key: 'silent_durchmars',
                    label: 'Csendes Durchmars (Védők)',
                    perDefenderDelta: -silentDurchmarsPoints,
                    formula: formatFormula(-3, pirosMult, 0, -silentDurchmarsPoints),
                })
            }
        }
    }

    // 7. Apply Financial/Point Deltas (bidder vs two defenders)
    scores[bidWinnerId].moneyDelta = perDefenderDelta * 2
    scores[defendersIds[0]].moneyDelta = -perDefenderDelta
    scores[defendersIds[1]].moneyDelta = -perDefenderDelta

    return {
        bid: currentBid,
        trumpSuit,
        bidWinnerId,
        defendersIds,
        scores,
        baseBidValue,
        multiplier,
        bidSuccessful,
        silentUltiWinner,
        silentUltiLoser,
        silent100Winner,
        silentNegyAszWinner,
        silentDurchmarsWinner,
        ultiBuktatasPenalty,
        breakdown,
    }
}
