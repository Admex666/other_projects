import { Card, Rank, Suit, generateDeck, getCardPower } from './deck'
import {
    BASE_CONTRACT_NAMES,
    Bid,
    calculateBidBaseValue,
    isNoTrumpContract,
    normalizeBid,
    resolveTrickWinner,
    validatePlay,
} from './rules'
import {
    chooseBotBidByLevel,
    chooseBotDropCards,
    chooseBotTrump,
    countSureTricks,
} from './bot'
import type { HandReplay, SeatIndex } from './benchmark'
import type { TrickCard } from '@/store/gameStore'

export type MoveQuality = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'

export interface BiddingEvResult {
    playedEv: number
    bestEv: number
    evLoss: number
    bestActionText: string
    reason: string
}

export interface LegalCardEv {
    card: Card
    ev: number
    evLoss: number
    gtoPct: number
    reason: string
}

export interface EvaluatedMove {
    index: number
    num: string
    trickLabel: string
    seat: SeatIndex
    playerName: string
    card: Card | null
    cardText: string
    evBefore: number
    evAfter: number
    evDelta: number
    evLoss: number
    quality: MoveQuality
    bestAltText: string
    reason: string
    tableCards: { seat: SeatIndex; playerName: string; card: Card }[]
}

export interface PlayerAccuracy {
    seat: SeatIndex
    name: string
    accuracyPct: number
    bestCount: number
    inaccuracyCount: number
    blunderCount: number
    avgEvLoss: number
}

export interface MatchEvReview {
    dealId: string
    contractName: string
    trumpSuit: Suit | null
    bidderSeat: SeatIndex
    finalScores: Record<SeatIndex, number>
    moves: EvaluatedMove[]
    accuracy: PlayerAccuracy[]
}

const FULL_DECK: Card[] = generateDeck()
const SUIT_CARDS: Record<Suit, Card[]> = {
    piros: FULL_DECK.filter(c => c.suit === 'piros'),
    tok: FULL_DECK.filter(c => c.suit === 'tok'),
    zold: FULL_DECK.filter(c => c.suit === 'zold'),
    makk: FULL_DECK.filter(c => c.suit === 'makk'),
}

const SUIT_LABELS: Record<Suit, string> = {
    piros: 'Piros',
    tok: 'Tök',
    zold: 'Zöld',
    makk: 'Makk',
}

const RANK_LABELS: Record<Rank, string> = {
    vii: 'VII',
    viii: 'VIII',
    ix: 'IX',
    x: 'X',
    also: 'Alsó',
    felso: 'Felső',
    kiraly: 'Király',
    asz: 'Ász',
}

const DEFAULT_SEAT_NAMES: Record<SeatIndex, string> = {
    0: 'Játékos 1',
    1: 'Játékos 2',
    2: 'Játékos 3',
}

export function formatCardLabel(card: Card): string {
    return `${SUIT_LABELS[card.suit]} ${RANK_LABELS[card.rank]}`
}

export function classifyMoveQuality(evLoss: number): MoveQuality {
    if (evLoss <= 0.25) return 'best'
    if (evLoss <= 0.9) return 'good'
    if (evLoss <= 2.0) return 'inaccuracy'
    if (evLoss <= 4.0) return 'mistake'
    return 'blunder'
}

function roundTo(value: number, decimals: number): number {
    const factor = 10 ** decimals
    return Math.round(value * factor) / factor
}

function buildPlayedSet(
    hand: Card[],
    trickCards: TrickCard[],
    tricksWon: { winner: string; cards: TrickCard[] }[]
): { playedIds: Set<string>; handIds: Set<string> } {
    const playedIds = new Set<string>()
    for (const t of tricksWon) {
        for (const tc of t.cards) playedIds.add(tc.card.id)
    }
    for (const tc of trickCards) playedIds.add(tc.card.id)
    const handIds = new Set<string>(hand.map(c => c.id))
    return { playedIds, handIds }
}

function isBossCard(
    card: Card,
    trumpSuit: Suit | null,
    isNoTrump: boolean,
    playedIds: Set<string>,
    handIds: Set<string>
): boolean {
    const effNoTrump = isNoTrump || trumpSuit === null
    const power = getCardPower(card, effNoTrump)
    for (const other of SUIT_CARDS[card.suit]) {
        if (
            getCardPower(other, effNoTrump) > power &&
            !playedIds.has(other.id) &&
            !handIds.has(other.id)
        ) {
            return false
        }
    }
    return true
}

function computeGtoPercentages(evLosses: number[], temperature: number = 0.75): number[] {
    if (evLosses.length === 0) return []
    if (evLosses.length === 1) return [100]

    const weights = evLosses.map(loss => Math.exp(-Math.max(0, loss) / temperature))
    const total = weights.reduce((acc, w) => acc + w, 0)
    if (total <= 0) {
        const even = roundTo(100 / evLosses.length, 1)
        return evLosses.map(() => even)
    }

    const raw = weights.map(w => (w / total) * 100)
    const rounded = raw.map(p => roundTo(p, 1))
    const diff = roundTo(100 - rounded.reduce((a, b) => a + b, 0), 1)
    if (rounded.length > 0) {
        rounded[0] = roundTo(rounded[0] + diff, 1)
    }
    return rounded
}

interface SpotContext {
    hand: Card[]
    leadCard: Card | null
    trickCards: TrickCard[]
    trumpSuit: Suit | null
    currentBid: Bid
    isBidder: boolean
    isNoTrump: boolean
    isBetli: boolean
    isDurchmars: boolean
    hasUlti: boolean
    doubleMultipliers: { parti: number; ulti: number }
    playedIds: Set<string>
    handIds: Set<string>
}

function scoreBetliCard(card: Card, ctx: SpotContext): { ev: number; reason: string } {
    const power = getCardPower(card, true)
    const afterTrick: TrickCard[] = [...ctx.trickCards, { player_id: '__me__', card }]
    const winner = resolveTrickWinner(afterTrick, null, true)
    const wouldWin = winner?.player_id === '__me__'

    if (ctx.isBidder) {
        if (!ctx.leadCard) {
            const ev = 2.0 - power * 0.55
            return {
                ev,
                reason:
                    power <= 3
                        ? 'Alacsony lap hívása Betliben az ütés elkerülésére'
                        : 'Kockázatos magas lap hívása Betliben',
            }
        }
        if (wouldWin && ctx.trickCards.length === 2) {
            return { ev: -4.5 - power * 0.2, reason: 'Ütés elvitele Betliben (bukásveszély)' }
        }
        if (wouldWin) {
            return { ev: -2.8 - power * 0.25, reason: 'Veszélyes magas lap Betliben' }
        }
        return {
            ev: 1.5 - power * 0.25,
            reason:
                power <= 3
                    ? 'Legkisebb lap kijátszása Betliben'
                    : 'Biztonságos alacsonyabb lap eldobása Betliben',
        }
    }

    // Defender in Betli: try to force bidder to win, or dump dangerous high cards safely
    const bidderWinning = winner?.player_id === ctx.currentBid.player_id
    if (bidderWinning && !wouldWin) {
        return {
            ev: 1.5 + power * 0.25,
            reason: 'Magas lap kiszórása, miközben a felvevő viszi az ütést',
        }
    }
    return {
        ev: 1.2 - power * 0.15,
        reason: 'Kontrollált védőjáték Betliben',
    }
}

function scoreDurchmarsCard(card: Card, ctx: SpotContext): { ev: number; reason: string } {
    const power = getCardPower(card, ctx.isNoTrump)
    const boss = isBossCard(card, ctx.trumpSuit, ctx.isNoTrump, ctx.playedIds, ctx.handIds)
    const isTrump = !ctx.isNoTrump && ctx.trumpSuit !== null && card.suit === ctx.trumpSuit

    if (!ctx.leadCard) {
        if (ctx.isBidder) {
            const ev = (boss ? 2.4 : 0.4) + (isTrump ? 0.6 : 0) + power * 0.12
            return {
                ev,
                reason: boss ? 'Biztos hívás (boss lap) Durchmarsban' : 'Hívás erősebb lappal Durchmarsban',
            }
        }
        const ev = (boss ? 1.8 : 0.5) + power * 0.1
        return {
            ev,
            reason: boss ? 'Fogó lap hívása Durchmars ellen' : 'Szín indítása Durchmars ellen',
        }
    }

    const afterTrick: TrickCard[] = [...ctx.trickCards, { player_id: '__me__', card }]
    const winner = resolveTrickWinner(afterTrick, ctx.trumpSuit, ctx.isNoTrump)
    const wouldWin = winner?.player_id === '__me__'

    if (ctx.isBidder) {
        if (wouldWin) {
            return {
                ev: 2.5 + (boss ? 0.4 : 0) - power * 0.05,
                reason: 'Ütés biztosítása Durchmarsban',
            }
        }
        return {
            ev: -3.5,
            reason: 'Ütés elvesztése Durchmarsban',
        }
    }

    if (wouldWin) {
        return {
            ev: 3.2 - power * 0.05,
            reason: 'Durchmars megfogása ütéssel',
        }
    }
    return {
        ev: boss ? -1.2 : 0.4 - power * 0.08,
        reason: boss ? 'Fogó lap eldobása ütés nélkül' : 'Alacsony lap eldobása',
    }
}

function scoreTrumpGameCard(card: Card, ctx: SpotContext): { ev: number; reason: string } {
    const power = getCardPower(card, ctx.isNoTrump)
    const boss = isBossCard(card, ctx.trumpSuit, ctx.isNoTrump, ctx.playedIds, ctx.handIds)
    const isTrump = !ctx.isNoTrump && ctx.trumpSuit !== null && card.suit === ctx.trumpSuit
    const isUltiSeven =
        ctx.isBidder && ctx.hasUlti && isTrump && card.rank === 'vii' && ctx.hand.length > 1
    const isLastTrick = ctx.hand.length === 1
    const ultiMult = ctx.doubleMultipliers.ulti
    const partiMult = ctx.doubleMultipliers.parti

    if (isUltiSeven) {
        return {
            ev: -4.2 * ultiMult,
            reason:
                ultiMult > 1
                    ? 'Kontrázott Ulti VII-es korai kijátszása (súlyos EV-veszteség)'
                    : 'Ulti VII-es korai kijátszása (elveszíti az Ulti esélyt)',
        }
    }

    // Leading a trick
    if (!ctx.leadCard) {
        if (boss) {
            const ultiBonus = ctx.hasUlti && isTrump && ctx.isBidder ? 0.25 * (ultiMult - 1) : 0
            const ev =
                1.9 +
                (card.value > 0 ? 0.5 * partiMult : 0) +
                (isTrump && ctx.isBidder ? 0.3 : 0) +
                ultiBonus
            return {
                ev,
                reason: isTrump ? 'Adu aduzás biztos boss lappal' : 'Biztos hívás (boss lap)',
            }
        }

        if (isTrump && ctx.isBidder) {
            const ultiBonus = ctx.hasUlti ? 0.25 * (ultiMult - 1) : 0
            return {
                ev: 1.2 + power * 0.08 + ultiBonus,
                reason: 'Adu hívása az ellenfelek aduinak kiszedésére',
            }
        }

        // Leading naked X when Asz is still out
        if (card.rank === 'x') {
            return {
                ev: -1.8 * partiMult,
                reason: 'Fedezetlen X-es hívása (Ász még kint lehet)',
            }
        }

        if (card.value === 0) {
            const suitLen = ctx.hand.filter(c => c.suit === card.suit).length
            const huntUltiBonus =
                !ctx.isBidder && ctx.hasUlti && isTrump ? 0.3 * (ultiMult - 1) : 0
            return {
                ev: 0.5 + (suitLen >= 3 ? 0.3 : 0) - power * 0.05 + huntUltiBonus,
                reason: 'Biztonságos kis lap hívása',
            }
        }

        return {
            ev: -0.6 * partiMult,
            reason: 'Értékes lap kockázatos hívása',
        }
    }

    // Following to an existing trick
    const existingWinner = resolveTrickWinner(ctx.trickCards, ctx.trumpSuit, ctx.isNoTrump)
    const afterTrick: TrickCard[] = [...ctx.trickCards, { player_id: '__me__', card }]
    const newWinner = resolveTrickWinner(afterTrick, ctx.trumpSuit, ctx.isNoTrump)
    const wouldWin = newWinner?.player_id === '__me__'

    const tablePoints = ctx.trickCards.reduce((sum, tc) => sum + tc.card.value, 0)
    const totalTrickPoints = tablePoints + card.value + (isLastTrick ? 10 : 0)
    const partnerWinning =
        !ctx.isBidder &&
        existingWinner !== null &&
        existingWinner.player_id !== ctx.currentBid.player_id

    if (wouldWin) {
        let ev = 0.8 + totalTrickPoints * 0.11 * partiMult
        if (boss) ev += 0.35
        if (isTrump && tablePoints === 0 && !ctx.isBidder) {
            ev -= 0.45
        }
        if (!ctx.isBidder && ctx.hasUlti && isTrump) {
            ev += 0.25 * (ultiMult - 1)
        }
        // Prefer winning with cheaper card if not adding unnecessary points
        ev -= power * 0.04
        return {
            ev,
            reason:
                totalTrickPoints >= 10
                    ? `Ütés elvitele értékes pontokkal (${totalTrickPoints} pont)`
                    : 'Ütés megnyerése',
        }
    }

    // Not winning the trick
    if (partnerWinning) {
        if (card.value > 0) {
            const isThirdSeat = ctx.trickCards.length === 2
            return {
                ev: ((isThirdSeat ? 2.1 : 1.5) + (card.rank === 'x' ? 0.2 : 0)) * partiMult,
                reason: 'Kenés a partner ütésébe (+10 pont)',
            }
        }
        return {
            ev: 0.4 - power * 0.05,
            reason: 'Partner ütésének meghagyása kis lappal',
        }
    }

    // Opponent/bidder is winning and we cannot beat them
    if (card.value > 0) {
        return {
            ev: (-2.6 - (card.rank === 'asz' ? 0.4 : 0)) * partiMult,
            reason: 'Értékes 10 pontos lap eldobása az ellenfélnek',
        }
    }

    return {
        ev: 0.35 - power * 0.05,
        reason: 'Értékmentés / kis lap dobása',
    }
}

/**
 * Evaluates all legal cards in a spot deterministically in < 5ms.
 */
export function evaluateSpotLegalCards(params: {
    hand: Card[]
    leadCard: Card | null
    trickCards: TrickCard[]
    trumpSuit: Suit | null
    currentBid: Bid
    isBidder: boolean
    tricksWon?: { winner: string; cards: TrickCard[] }[]
    doubleMultipliers?: { parti?: number; ulti?: number }
}): LegalCardEv[] {
    const {
        hand,
        leadCard,
        trickCards,
        trumpSuit,
        currentBid,
        isBidder,
        tricksWon = [],
        doubleMultipliers,
    } = params

    if (hand.length === 0) return []

    const normalized = normalizeBid(currentBid)
    const isNoTrump = isNoTrumpContract(normalized.baseContract) || trumpSuit === null
    const rawTrickCards = trickCards.map(tc => tc.card)

    const legalCards = hand.filter(
        card => validatePlay(card, hand, leadCard, rawTrickCards, trumpSuit, isNoTrump).isValid
    )
    const candidates = legalCards.length > 0 ? legalCards : hand

    const isBetli =
        normalized.baseContract === 'betli' ||
        normalized.baseContract === 'rebetli' ||
        normalized.baseContract === 'teritett_betli'

    const isDurchmars =
        normalized.baseContract === 'durchmars' ||
        normalized.baseContract === 'teritett_durchmars' ||
        normalized.baseContract === 'szinnelkuli_durchmars' ||
        normalized.baseContract === 'redurchmars' ||
        normalized.baseContract === 'szinnelkuli_teritett_durchmars'

    const { playedIds, handIds } = buildPlayedSet(hand, trickCards, tricksWon)

    const ctx: SpotContext = {
        hand,
        leadCard,
        trickCards,
        trumpSuit,
        currentBid,
        isBidder,
        isNoTrump,
        isBetli,
        isDurchmars,
        hasUlti: normalized.hasUlti,
        doubleMultipliers: {
            parti: doubleMultipliers?.parti ?? 1,
            ulti: doubleMultipliers?.ulti ?? 1,
        },
        playedIds,
        handIds,
    }

    const scored = candidates.map(card => {
        const res = isBetli
            ? scoreBetliCard(card, ctx)
            : isDurchmars
              ? scoreDurchmarsCard(card, ctx)
              : scoreTrumpGameCard(card, ctx)

        return {
            card,
            ev: roundTo(res.ev, 3),
            reason: res.reason,
        }
    })

    scored.sort((a, b) => {
        if (b.ev !== a.ev) return b.ev - a.ev
        return a.card.id.localeCompare(b.card.id)
    })

    const bestEv = scored[0].ev
    const evLosses = scored.map(s => roundTo(Math.max(0, bestEv - s.ev), 3))
    const gtoPcts = computeGtoPercentages(evLosses)

    return scored.map((item, idx) => ({
        card: item.card,
        ev: item.ev,
        evLoss: evLosses[idx],
        gtoPct: gtoPcts[idx],
        reason: item.reason,
    }))
}

const ALL_SUITS: Suit[] = ['piros', 'tok', 'zold', 'makk']

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value))
}

function formatBidLabel(bid: Bid | undefined): string {
    if (!bid || bid.baseContract === 'pass' || bid.baseValue === 0) {
        return 'Passz'
    }
    return `${bid.name} (${bid.baseValue}p)`
}

function hasPair(hand: Card[], suit: Suit): boolean {
    const hasK = hand.some(c => c.suit === suit && c.rank === 'kiraly')
    const hasF = hand.some(c => c.suit === suit && c.rank === 'felso')
    return hasK && hasF
}

function getTenCardHandForBid(
    hand: Card[],
    talon: Card[] | undefined,
    isFirstBidder: boolean,
    action: 'place_bid' | 'take_talon' | 'pass',
    bid: Bid | undefined,
    explicitDrops?: [string, string]
): Card[] {
    const pool =
        !isFirstBidder && action === 'take_talon' && talon && talon.length > 0
            ? [...hand, ...talon]
            : hand

    if (pool.length <= 10) return pool

    if (explicitDrops) {
        const dropSet = new Set(explicitDrops)
        const kept = pool.filter(c => !dropSet.has(c.id))
        if (kept.length === 10) return kept
    }

    const norm = bid ? normalizeBid(bid) : null
    const plannedTrump =
        norm && !isNoTrumpContract(norm.baseContract)
            ? norm.isPiros
                ? 'piros'
                : chooseBotTrump(pool, bid!)
            : undefined
    const drops = chooseBotDropCards(pool, plannedTrump)
    const dropSet = new Set(drops)
    return pool.filter(c => !dropSet.has(c.id))
}

function estimateContractEv(tenCardHand: Card[], bid: Bid): number {
    const norm = normalizeBid(bid)
    if (norm.baseContract === 'pass' || bid.baseValue === 0) {
        return 0
    }

    // Betli family
    if (
        norm.baseContract === 'betli' ||
        norm.baseContract === 'rebetli' ||
        norm.baseContract === 'teritett_betli'
    ) {
        const aces = tenCardHand.filter(c => c.rank === 'asz').length
        const highHonors = tenCardHand.filter(c => getCardPower(c, true) >= 6).length
        const lowCards = tenCardHand.filter(c => getCardPower(c, true) <= 3).length
        let uncoveredHigh = 0
        for (const suit of ALL_SUITS) {
            const sc = tenCardHand.filter(c => c.suit === suit)
            if (sc.length === 0) continue
            const hasDangerousHigh = sc.some(c => getCardPower(c, true) >= 5)
            const hasLowCover = sc.some(c => getCardPower(c, true) <= 2)
            if (hasDangerousHigh && !hasLowCover) uncoveredHigh += 1
        }
        const pWin = clamp(
            0.78 -
                aces * 0.42 -
                Math.max(0, highHonors - 1) * 0.2 -
                uncoveredHigh * 0.28 +
                Math.max(0, lowCards - 6) * 0.04,
            0.05,
            0.92
        )
        return (2 * pWin - 1) * bid.baseValue
    }

    const aces = tenCardHand.filter(c => c.rank === 'asz').length
    const tens = tenCardHand.filter(c => c.rank === 'x').length

    // Durchmars family
    if (
        norm.baseContract === 'durchmars' ||
        norm.baseContract === 'teritett_durchmars' ||
        norm.baseContract === 'szinnelkuli_durchmars' ||
        norm.baseContract === 'redurchmars' ||
        norm.baseContract === 'szinnelkuli_teritett_durchmars'
    ) {
        const isNoTrump = isNoTrumpContract(norm.baseContract)
        const trumpSuit: Suit | null = isNoTrump
            ? null
            : norm.isPiros
              ? 'piros'
              : chooseBotTrump(tenCardHand, bid)
        const trumpCount = trumpSuit
            ? tenCardHand.filter(c => c.suit === trumpSuit).length
            : 0
        let sureTricks = 0
        if (trumpSuit) {
            sureTricks = countSureTricks(tenCardHand, trumpSuit)
        } else {
            for (const suit of ALL_SUITS) {
                const sc = tenCardHand.filter(c => c.suit === suit)
                const hasAsz = sc.some(c => c.rank === 'asz')
                const hasX = sc.some(c => c.rank === 'x')
                if (hasAsz) sureTricks += 1
                if (hasX && hasAsz) sureTricks += 1
                if (sc.length >= 4 && hasAsz) sureTricks += (sc.length - 3) * 0.6
            }
        }
        let pWin =
            0.5 +
            (sureTricks - 8.0) * 0.16 +
            (aces >= 3 ? 0.08 : 0) +
            (trumpCount >= 5 ? 0.06 : 0)
        if (norm.isPiros && trumpSuit === 'piros' && trumpCount < 5) {
            pWin -= 0.25
        }
        pWin = clamp(pWin, 0.05, 0.9)
        return (2 * pWin - 1) * bid.baseValue
    }

    // Trump / Point contracts (parti, 40-100, 20-100, +Ulti, +4asz, +Piros)
    const trumpSuit = norm.isPiros ? 'piros' : chooseBotTrump(tenCardHand, bid)
    const trumpCards = tenCardHand.filter(c => c.suit === trumpSuit)
    const trumpCount = trumpCards.length
    const hasTrumpAce = trumpCards.some(c => c.rank === 'asz')
    const hasTrumpTen = trumpCards.some(c => c.rank === 'x')
    const hasTrump7 = trumpCards.some(c => c.rank === 'vii')
    const has40 = hasPair(tenCardHand, trumpSuit)
    const otherPairs = ALL_SUITS.filter(s => s !== trumpSuit && hasPair(tenCardHand, s)).length
    const sureTricks = countSureTricks(tenCardHand, trumpSuit)
    const pointsPotential = aces * 10 + tens * 10 + (has40 ? 40 : 0) + otherPairs * 20

    const pParti = clamp(
        0.42 +
            (sureTricks - 3.5) * 0.09 +
            (trumpCount - 3) * 0.05 +
            (aces - 1) * 0.04 +
            (has40 ? 0.08 : 0),
        0.15,
        0.92
    )

    let pWin = pParti

    if (norm.baseContract === '40-100') {
        const p100 = clamp(
            (has40 ? 0.55 : 0.12) +
                (pointsPotential - 60) * 0.008 +
                (sureTricks - 5) * 0.07 +
                (hasTrumpAce ? 0.08 : -0.05),
            0.05,
            0.9
        )
        pWin = Math.min(pParti, p100)
    } else if (norm.baseContract === '20-100') {
        const p20_100 = clamp(
            (otherPairs >= 1 ? 0.52 : 0.1) +
                (pointsPotential - 70) * 0.008 +
                (sureTricks - 6) * 0.08 +
                (hasTrumpAce ? 0.08 : -0.05),
            0.05,
            0.9
        )
        pWin = Math.min(pParti, p20_100)
    }

    if (norm.hasUlti) {
        const pUlti = clamp(
            (hasTrump7 ? 0.58 : 0.05) +
                (trumpCount - 4) * 0.09 +
                (hasTrumpAce ? 0.08 : 0) +
                (hasTrumpTen ? 0.05 : 0),
            0.05,
            0.9
        )
        pWin = norm.baseContract === 'parti' ? 0.35 * pParti + 0.65 * pUlti : 0.5 * pWin + 0.5 * pUlti
    }

    if (norm.hasNegyAsz) {
        const pNegyAsz = aces === 4 ? 0.85 : 0.05
        pWin = Math.min(pWin, pNegyAsz)
    }

    if (norm.isPiros && (trumpCount < 4 || (!hasTrumpAce && trumpCount < 5))) {
        pWin = clamp(pWin - 0.18, 0.05, 0.9)
    }

    return (2 * pWin - 1) * bid.baseValue
}

function isSameNormalizedBid(a: Bid | undefined, b: Bid | undefined): boolean {
    if (!a || !b) return false
    const na = normalizeBid(a)
    const nb = normalizeBid(b)
    return (
        na.baseContract === nb.baseContract &&
        na.hasUlti === nb.hasUlti &&
        na.hasNegyAsz === nb.hasNegyAsz &&
        na.isPiros === nb.isPiros
    )
}

/**
 * Evaluates a bidding decision against the L3 GTO reference decision.
 */
export function evaluateBiddingDecision(params: {
    playerId: string
    hand: Card[]
    talon?: Card[]
    currentHighestBid: Bid | null
    isFirstBidder: boolean
    action: 'place_bid' | 'take_talon' | 'pass'
    bid?: Bid
}): BiddingEvResult {
    const { playerId, hand, talon, currentHighestBid, isFirstBidder, action, bid } = params

    const gtoDecision = chooseBotBidByLevel('L3', {
        playerId,
        hand,
        talon,
        currentHighestBid,
        isFirstBidder,
    })

    const bestActionText =
        gtoDecision.action === 'pass' ? 'Passz' : formatBidLabel(gtoDecision.bid)

    const rawBestEv =
        gtoDecision.action === 'pass' || !gtoDecision.bid
            ? 0
            : estimateContractEv(
                  getTenCardHandForBid(
                      hand,
                      talon,
                      isFirstBidder,
                      gtoDecision.action,
                      gtoDecision.bid,
                      gtoDecision.droppedCards
                  ),
                  gtoDecision.bid
              )

    const isPlayedPass = action === 'pass' || !bid || bid.baseContract === 'pass'
    const isGtoPass = gtoDecision.action === 'pass' || !gtoDecision.bid

    const matchesGto =
        (isPlayedPass && isGtoPass) ||
        (!isPlayedPass && !isGtoPass && isSameNormalizedBid(bid, gtoDecision.bid))

    const rawPlayedEv = matchesGto
        ? rawBestEv
        : isPlayedPass
          ? 0
          : estimateContractEv(
                getTenCardHandForBid(hand, talon, isFirstBidder, action, bid),
                bid!
            )

    const bestEv = roundTo(rawBestEv, 2)
    const playedEv = roundTo(rawPlayedEv, 2)
    const evLoss = roundTo(Math.max(0, bestEv - playedEv), 2)

    let reason: string
    if (evLoss <= 0.25) {
        if (isPlayedPass) {
            reason = 'Helyes passz: a kéz nem elég erős a biztonságos túllicitáláshoz.'
        } else if (bid && normalizeBid(bid).baseContract === 'betli') {
            reason = 'Optimális Betli licit: alacsony lapok és hiányzó ászok támogatják.'
        } else if (
            bid &&
            (normalizeBid(bid).baseContract === 'durchmars' ||
                normalizeBid(bid).baseContract === 'teritett_durchmars' ||
                normalizeBid(bid).baseContract === 'szinnelkuli_durchmars')
        ) {
            reason = 'Optimális Durchmars licit: domináns ütőerő van a kézben.'
        } else {
            reason = `Optimális licit (${formatBidLabel(bid)}): erős adu- és pontszerkezettel.`
        }
    } else if (isPlayedPass && !isGtoPass) {
        reason = `Túl óvatos passz: a kézzel ${bestActionText} licitálása ajánlott.`
    } else if (!isPlayedPass && isGtoPass) {
        reason = `Túl agresszív licit: a ${formatBidLabel(bid)} kockázatos, passz lett volna az optimális.`
    } else {
        reason = `Szuboptimális licit (${formatBidLabel(bid)}): ${bestActionText} jobb várható értéket ad.`
    }

    return {
        playedEv,
        bestEv,
        evLoss,
        bestActionText,
        reason,
    }
}

function formatDoubleComponentLabel(component?: string): string {
    if (!component || component === 'all') return ''
    if (component === 'ulti') return 'Ulti'
    if (component === 'negy_asz') return 'Négy Ász'
    if (component in BASE_CONTRACT_NAMES) {
        return BASE_CONTRACT_NAMES[component as keyof typeof BASE_CONTRACT_NAMES]
    }
    return component
}

function formatDoubleCardText(type: 'kontra' | 'rekontra', component?: string): string {
    const prefix = type === 'rekontra' ? 'REKONTRA' : 'KONTRA'
    const label = formatDoubleComponentLabel(component)
    return label ? `${prefix} (${label})!` : `${prefix}!`
}

function buildContractComponentShares(bid: Bid): Record<string, number> {
    const norm = normalizeBid(bid)
    const shares: Record<string, number> = {}
    const baseVal = calculateBidBaseValue({
        baseContract: norm.baseContract,
        hasUlti: false,
        hasNegyAsz: false,
        isPiros: norm.isPiros,
    })
    if (baseVal > 0) shares[norm.baseContract] = baseVal
    const pirosMult = norm.isPiros && !isNoTrumpContract(norm.baseContract) ? 2 : 1
    if (norm.hasUlti) shares['ulti'] = 4 * pirosMult
    if (norm.hasNegyAsz) shares['negy_asz'] = 4 * pirosMult
    return shares
}

function evaluateDoubleDecision(params: {
    seat: SeatIndex
    bidderSeat: SeatIndex
    hand: Card[]
    bid: Bid
    trumpSuit: Suit | null
    type: 'kontra' | 'rekontra'
    component?: string
    cardText: string
}): { evLoss: number; bestAltText: string; reason: string } {
    const { seat, bidderSeat, hand, bid, trumpSuit, type, component, cardText } = params
    const norm = normalizeBid(bid)
    const comp = component ?? 'all'
    const compLabel = formatDoubleComponentLabel(comp) || 'teljes játék'
    const doubleLabel = type === 'rekontra' ? 'Rekontra' : 'Kontra'
    const isBidderDoubling = seat === bidderSeat

    const trumpCards = trumpSuit ? hand.filter(c => c.suit === trumpSuit) : []
    const aces = hand.filter(c => c.rank === 'asz').length
    const tens = hand.filter(c => c.rank === 'x').length
    const hasTrump7 = trumpCards.some(c => c.rank === 'vii')
    const hasTrumpAce = trumpCards.some(c => c.rank === 'asz')
    const hasTrumpTen = trumpCards.some(c => c.rank === 'x')

    let edge = 0
    if (comp === 'ulti') {
        if (isBidderDoubling) {
            edge =
                (hasTrump7 ? 0.45 : -0.8) +
                (trumpCards.length - 3) * 0.15 +
                (hasTrumpAce ? 0.15 : 0) +
                (hasTrumpTen ? 0.1 : 0)
        } else {
            edge = hasTrump7
                ? 1.0
                : (trumpCards.length >= 3 ? 0.45 : trumpCards.length === 2 ? 0.1 : -0.35) +
                  (hasTrumpAce ? 0.2 : 0) +
                  (hasTrumpTen ? 0.1 : 0)
        }
    } else if (comp === 'negy_asz') {
        edge = isBidderDoubling ? (aces === 4 ? 0.8 : -0.9) : aces >= 1 ? 0.9 : -0.5
    } else if (isBidderDoubling) {
        const targetBid: Bid =
            comp === 'all'
                ? bid
                : {
                      ...bid,
                      hasUlti: false,
                      hasNegyAsz: false,
                      baseValue: calculateBidBaseValue({
                          baseContract: norm.baseContract,
                          hasUlti: false,
                          hasNegyAsz: false,
                          isPiros: norm.isPiros,
                      }),
                  }
        edge = estimateContractEv(hand, targetBid) / Math.max(1, targetBid.baseValue)
    } else {
        const isBetli =
            norm.baseContract === 'betli' ||
            norm.baseContract === 'rebetli' ||
            norm.baseContract === 'teritett_betli'
        const isDurchmars =
            norm.baseContract === 'durchmars' ||
            norm.baseContract === 'teritett_durchmars' ||
            norm.baseContract === 'szinnelkuli_durchmars' ||
            norm.baseContract === 'redurchmars' ||
            norm.baseContract === 'szinnelkuli_teritett_durchmars'

        if (isBetli) {
            const lowCards = hand.filter(c => getCardPower(c, true) <= 3).length
            edge = (lowCards - 3) * 0.2
        } else if (isDurchmars) {
            edge = (aces >= 1 ? 0.35 : -0.3) + (trumpCards.length >= 3 ? 0.25 : 0)
        } else {
            const sureTricks = trumpSuit ? countSureTricks(hand, trumpSuit) : 0
            edge =
                (sureTricks - 2.2) * 0.25 +
                (aces - 1) * 0.2 +
                (tens - 1) * 0.1 +
                (trumpCards.length >= 3 ? 0.15 : 0)
        }
    }

    const evLoss = edge >= 0 ? 0 : roundTo(Math.min(4.0, Math.abs(edge) * 2.0), 2)
    const bestAltText = evLoss <= 0.25 ? cardText : 'Passz (nincs kontra)'
    const reason =
        evLoss <= 0.25
            ? isBidderDoubling
                ? `GTO-indokolt ${doubleLabel} (${compLabel}): a felvevő kézereje stabil előnyt mutat.`
                : `GTO-indokolt ${doubleLabel} (${compLabel}): erős védőstruktúra a komponens megfogására.`
            : isBidderDoubling
              ? `Kockázatos ${doubleLabel} (${compLabel}): a kézerő nem indokolja a tét duplázását.`
              : `Kockázatos ${doubleLabel} (${compLabel}): nincs elég védelem a komponens megbuktatásához.`

    return { evLoss, bestAltText, reason }
}

export interface StateExpectedPointsParams {
    tricksWonSoFar: { winner: string; cards: TrickCard[] }[]
    announcements: { seat: SeatIndex; type: '20' | '40' }[]
    talon: Card[]
    hands: Record<SeatIndex, Card[]>
    bid: Bid
    trumpSuit: Suit | null
    bidderSeat: SeatIndex
    componentMultipliers: Record<string, number>
}

function getCardPointValue(card: Card): number {
    return card.rank === 'asz' || card.rank === 'x' ? 10 : 0
}

function countBossCardsAgainst(
    ownCards: Card[],
    oppCards: Card[],
    trumpSuit: Suit | null,
    isNoTrump: boolean,
    excludeTrumpSuit: boolean
): number {
    const effNoTrump = isNoTrump || trumpSuit === null
    let count = 0
    for (const c of ownCards) {
        if (excludeTrumpSuit && !effNoTrump && c.suit === trumpSuit) continue
        const power = getCardPower(c, effNoTrump)
        const beaten = oppCards.some(
            o => o.suit === c.suit && getCardPower(o, effNoTrump) > power
        )
        if (!beaten) count += 1
    }
    return count
}

/**
 * Estimates Seat 0's expected points from the current mid-hand game state.
 */
export function estimateStateExpectedPointsSeat0(params: StateExpectedPointsParams): number {
    const {
        tricksWonSoFar,
        announcements,
        talon,
        hands,
        bid,
        trumpSuit,
        bidderSeat,
        componentMultipliers,
    } = params

    const norm = normalizeBid(bid)
    const { baseContract, hasUlti, hasNegyAsz, isPiros } = norm
    if (baseContract === 'pass' || bid.baseValue === 0) return 0

    const isNoTrump = isNoTrumpContract(baseContract)
    const effNoTrump = isNoTrump || trumpSuit === null
    const pirosMult = isPiros && !isNoTrump ? 2 : 1

    const baseMult = componentMultipliers[baseContract] ?? 1
    const ultiMult = componentMultipliers['ulti'] ?? 1
    const negyAszMult = componentMultipliers['negy_asz'] ?? 1

    const baseUnit =
        calculateBidBaseValue({
            baseContract,
            hasUlti: false,
            hasNegyAsz: false,
            isPiros,
        }) * baseMult

    const bidderId = `seat-${bidderSeat}`
    const defenderSeats = ([0, 1, 2] as SeatIndex[]).filter(s => s !== bidderSeat)
    const tricksPlayed = tricksWonSoFar.length
    const tricksRemaining = Math.max(0, 10 - tricksPlayed)

    let bidderTricksWon = 0
    let defendersTricksWon = 0
    let bidderCardPoints = 0
    let defendersCardPoints = 0
    let bidderAcesWon = 0
    let defendersAcesWon = 0

    for (let i = 0; i < tricksPlayed; i++) {
        const t = tricksWonSoFar[i]
        const isBidderWin = t.winner === bidderId
        const trickPts =
            t.cards.reduce((sum, tc) => sum + getCardPointValue(tc.card), 0) + (i === 9 ? 10 : 0)
        const trickAces = t.cards.filter(tc => tc.card.rank === 'asz').length

        if (isBidderWin) {
            bidderTricksWon += 1
            bidderCardPoints += trickPts
            bidderAcesWon += trickAces
        } else {
            defendersTricksWon += 1
            defendersCardPoints += trickPts
            defendersAcesWon += trickAces
        }
    }

    const talonPoints = talon.reduce((sum, c) => sum + getCardPointValue(c), 0)
    defendersCardPoints += talonPoints

    let bidderAnnouncePoints = 0
    let defendersAnnouncePoints = 0
    for (const ann of announcements) {
        const pts = ann.type === '40' ? 40 : 20
        if (ann.seat === bidderSeat) bidderAnnouncePoints += pts
        else defendersAnnouncePoints += pts
    }

    const bidderTotalSoFar = bidderCardPoints + bidderAnnouncePoints
    const defendersTotalSoFar = defendersCardPoints + defendersAnnouncePoints

    const bidderHand = hands[bidderSeat]
    const defenderCards = [...hands[defenderSeats[0]], ...hands[defenderSeats[1]]]

    const bidderTrumps =
        !effNoTrump && trumpSuit !== null
            ? bidderHand.filter(c => c.suit === trumpSuit)
            : []
    const defenderTrumps =
        !effNoTrump && trumpSuit !== null
            ? defenderCards.filter(c => c.suit === trumpSuit)
            : []
    const bidderTrumpCount = bidderTrumps.length
    const defenderTrumpCount = defenderTrumps.length

    let expectedBasePerDefender = 0

    const isBetli =
        baseContract === 'betli' ||
        baseContract === 'rebetli' ||
        baseContract === 'teritett_betli'

    const isDurchmars =
        baseContract === 'durchmars' ||
        baseContract === 'teritett_durchmars' ||
        baseContract === 'szinnelkuli_durchmars' ||
        baseContract === 'redurchmars' ||
        baseContract === 'szinnelkuli_teritett_durchmars'

    if (isBetli) {
        let pBetli: number
        if (bidderTricksWon > 0) {
            pBetli = 0
        } else if (tricksRemaining === 0) {
            pBetli = 1
        } else {
            const aces = bidderHand.filter(c => c.rank === 'asz').length
            const highHonors = bidderHand.filter(c => getCardPower(c, true) >= 6).length
            let uncoveredHigh = 0
            for (const suit of ALL_SUITS) {
                const sc = bidderHand.filter(c => c.suit === suit)
                if (sc.length === 0) continue
                const defSuit = defenderCards.filter(c => c.suit === suit)
                if (defSuit.length === 0) continue
                const hasDangerousHigh = sc.some(c => getCardPower(c, true) >= 5)
                const hasLowCover = sc.some(c => getCardPower(c, true) <= 2)
                if (hasDangerousHigh && !hasLowCover) uncoveredHigh += 1
            }
            pBetli = clamp(
                0.82 -
                    aces * 0.45 -
                    Math.max(0, highHonors - 1) * 0.16 -
                    uncoveredHigh * 0.25 +
                    tricksPlayed * 0.02,
                0.02,
                0.96
            )
        }
        expectedBasePerDefender = (2 * pBetli - 1) * baseUnit
    } else if (isDurchmars) {
        let pDurchmars: number
        if (defendersTricksWon > 0) {
            pDurchmars = 0
        } else if (tricksRemaining === 0) {
            pDurchmars = 1
        } else {
            const bossNonTrump = countBossCardsAgainst(
                bidderHand,
                defenderCards,
                trumpSuit,
                isNoTrump,
                !effNoTrump
            )
            const bossTrumps = countBossCardsAgainst(
                bidderTrumps,
                defenderTrumps,
                trumpSuit,
                false,
                false
            )
            const safeWinners =
                bossNonTrump + bossTrumps + Math.max(0, bidderTrumpCount - defenderTrumpCount)
            const potentialLosers = Math.max(0, tricksRemaining - safeWinners)
            pDurchmars = clamp(
                0.88 - potentialLosers * 0.22 + tricksPlayed * 0.015,
                0.02,
                0.96
            )
        }
        expectedBasePerDefender = (2 * pDurchmars - 1) * baseUnit
    } else {
        // Trump / Point contracts (parti, 40-100, 20-100)
        const bidderHandPts = bidderHand.reduce((sum, c) => sum + getCardPointValue(c), 0)
        const defenderHandPts = defenderCards.reduce((sum, c) => sum + getCardPointValue(c), 0)
        const lastTrickPts = tricksRemaining > 0 ? 10 : 0
        const totalRemainingPts = bidderHandPts + defenderHandPts + lastTrickPts

        let expectedBidderFinal = bidderTotalSoFar
        let expectedDefendersFinal = defendersTotalSoFar
        let expectedBidderCardPts = bidderCardPoints

        if (tricksRemaining > 0) {
            const bidderBossNonTrump = countBossCardsAgainst(
                bidderHand,
                defenderCards,
                trumpSuit,
                isNoTrump,
                !effNoTrump
            )
            const defenderBossNonTrump = countBossCardsAgainst(
                defenderCards,
                bidderHand,
                trumpSuit,
                isNoTrump,
                !effNoTrump
            )
            const trumpDiff = bidderTrumpCount - defenderTrumpCount
            const bidderTrickShare = clamp(
                0.35 +
                    (bidderBossNonTrump - defenderBossNonTrump) * 0.06 +
                    trumpDiff * 0.07,
                0.1,
                0.9
            )

            const expectedBidderRemainingPts = clamp(
                bidderHandPts * (0.45 + 0.45 * bidderTrickShare) +
                    defenderHandPts * (0.35 * bidderTrickShare) +
                    lastTrickPts * bidderTrickShare,
                0,
                totalRemainingPts
            )
            const expectedDefendersRemainingPts = totalRemainingPts - expectedBidderRemainingPts

            expectedBidderFinal = bidderTotalSoFar + expectedBidderRemainingPts
            expectedDefendersFinal = defendersTotalSoFar + expectedDefendersRemainingPts
            expectedBidderCardPts = bidderCardPoints + expectedBidderRemainingPts
        }

        const sigma = Math.max(3, 4 + tricksRemaining * 1.8)
        const pointDiff = expectedBidderFinal - expectedDefendersFinal

        const pParti =
            tricksRemaining === 0
                ? bidderTotalSoFar > defendersTotalSoFar
                    ? 1
                    : 0
                : clamp(1 / (1 + Math.exp(-pointDiff / sigma)), 0.02, 0.98)

        let pBase = pParti
        if (baseContract === '40-100') {
            const has40 =
                bidderAnnouncePoints >= 40 ||
                (trumpSuit !== null && hasPair(bidderHand, trumpSuit))
            if (!has40) {
                pBase = 0
            } else if (tricksRemaining === 0) {
                pBase = bidderCardPoints >= 60 ? 1 : 0
            } else {
                const p100 = clamp(
                    1 / (1 + Math.exp(-(expectedBidderCardPts - 60) / sigma)),
                    0.02,
                    0.98
                )
                pBase = Math.min(pParti, p100)
            }
        } else if (baseContract === '20-100') {
            const has20 =
                bidderAnnouncePoints >= 20 ||
                ALL_SUITS.some(s => s !== trumpSuit && hasPair(bidderHand, s))
            if (!has20) {
                pBase = 0
            } else if (tricksRemaining === 0) {
                pBase = bidderCardPoints >= 80 ? 1 : 0
            } else {
                const p20_100 = clamp(
                    1 / (1 + Math.exp(-(expectedBidderCardPts - 80) / sigma)),
                    0.02,
                    0.98
                )
                pBase = Math.min(pParti, p20_100)
            }
        }

        expectedBasePerDefender = (2 * pBase - 1) * baseUnit
    }

    let expectedUltiPerDefender = 0
    if (hasUlti) {
        const ultiUnit = 4 * pirosMult * ultiMult
        const ultiBuktatasPenalty = 4
        let pUlti = 0

        if (trumpSuit !== null) {
            if (tricksRemaining === 0) {
                const lastTrick = tricksWonSoFar[9]
                const wonLast = lastTrick?.winner === bidderId
                const playedTrump7 =
                    lastTrick?.cards.some(
                        tc =>
                            tc.player_id === bidderId &&
                            tc.card.suit === trumpSuit &&
                            tc.card.rank === 'vii'
                    ) ?? false
                pUlti = wonLast && playedTrump7 ? 1 : 0
            } else {
                const bidderHasTrump7 = bidderHand.some(
                    c => c.suit === trumpSuit && c.rank === 'vii'
                )
                if (!bidderHasTrump7) {
                    // Trump VII was already burned before trick 10 (or dropped)
                    pUlti = 0
                } else if (defenderTrumpCount === 0) {
                    pUlti = clamp(0.82 + Math.min(0.14, bidderTrumpCount * 0.03), 0.7, 0.96)
                } else {
                    const trumpAdv = bidderTrumpCount - defenderTrumpCount
                    const hasHighestTrump = bidderTrumps.some(bt =>
                        defenderTrumps.every(
                            dt => getCardPower(bt, false) > getCardPower(dt, false)
                        )
                    )
                    pUlti = clamp(
                        0.45 +
                            trumpAdv * 0.14 +
                            (hasHighestTrump ? 0.15 : -0.1) +
                            tricksPlayed * 0.02,
                        0.08,
                        0.92
                    )
                }
            }
        }

        expectedUltiPerDefender =
            pUlti * ultiUnit - (1 - pUlti) * (ultiUnit + ultiBuktatasPenalty)
    }

    let expectedNegyAszPerDefender = 0
    if (hasNegyAsz) {
        const negyAszUnit = 4 * pirosMult * negyAszMult
        const talonHasAce = talon.some(c => c.rank === 'asz')
        let pNegyAsz = 0

        if (defendersAcesWon > 0 || talonHasAce) {
            pNegyAsz = 0
        } else if (tricksRemaining === 0) {
            pNegyAsz = bidderAcesWon === 4 ? 1 : 0
        } else {
            const acesInBidderHand = bidderHand.filter(c => c.rank === 'asz').length
            const acesInDefenderHands = defenderCards.filter(c => c.rank === 'asz').length
            if (bidderAcesWon + acesInBidderHand === 4) {
                pNegyAsz = clamp(0.75 + bidderAcesWon * 0.05, 0.75, 0.96)
            } else {
                pNegyAsz = clamp(
                    0.35 -
                        acesInDefenderHands * 0.12 +
                        (bidderTrumpCount - defenderTrumpCount) * 0.08,
                    0.05,
                    0.75
                )
            }
        }

        expectedNegyAszPerDefender = (2 * pNegyAsz - 1) * negyAszUnit
    }

    const perDefender =
        expectedBasePerDefender + expectedUltiPerDefender + expectedNegyAszPerDefender
    const seat0Ev = bidderSeat === 0 ? perDefender * 2 : -perDefender
    return roundTo(seat0Ev, 2)
}

/**
 * Analyzes a complete HandReplay move-by-move and computes per-seat accuracy metrics.
 */
export function analyzeHandReplay(
    replay: HandReplay,
    seatNames?: Record<SeatIndex, string>
): MatchEvReview {
    const names = seatNames ?? DEFAULT_SEAT_NAMES
    const hands: Record<SeatIndex, Card[]> = {
        0: [...replay.initialHands[0]],
        1: [...replay.initialHands[1]],
        2: [...replay.initialHands[2]],
    }
    const { bidderSeat, bid, trumpSuit } = replay.finalContract

    const tricksWonSoFar: { winner: string; cards: TrickCard[] }[] = []
    const moves: EvaluatedMove[] = []
    const initialSeat0Gto = chooseBotBidByLevel('L3', {
        playerId: 'seat-0',
        hand: hands[0],
        currentHighestBid: null,
        isFirstBidder: hands[0].length === 12,
    })
    let runningEvSeat0 =
        initialSeat0Gto.bid && initialSeat0Gto.action !== 'pass'
            ? roundTo(
                  estimateContractEv(
                      getTenCardHandForBid(
                          hands[0],
                          undefined,
                          hands[0].length === 12,
                          initialSeat0Gto.action,
                          initialSeat0Gto.bid,
                          initialSeat0Gto.droppedCards
                      ),
                      initialSeat0Gto.bid
                  ),
                  2
              )
            : roundTo(estimateContractEv(hands[0], bid), 2)
    let moveCounter = 0

    // 1. Bidding phase
    let talon: Card[] = [...replay.talon]
    let currentHighestBid: Bid | null = null

    for (let i = 0; i < replay.bidHistory.length; i++) {
        const entry = replay.bidHistory[i]
        const isFirstBidder = i === 0
        moveCounter += 1

        const bidEval = evaluateBiddingDecision({
            playerId: entry.playerId,
            hand: hands[entry.seat],
            talon: !isFirstBidder && talon.length === 2 ? talon : undefined,
            currentHighestBid,
            isFirstBidder,
            action: entry.action,
            bid: entry.bid,
        })

        const evLoss = roundTo(bidEval.evLoss, 2)
        const quality = classifyMoveQuality(evLoss)
        const evDelta = roundTo(entry.seat === 0 ? -evLoss : evLoss * 0.5, 2)
        const evBefore = roundTo(runningEvSeat0, 2)
        const evAfter = roundTo(evBefore + evDelta, 2)
        runningEvSeat0 = evAfter

        const cardText =
            entry.action === 'pass' || !entry.bid ? 'Passz' : formatBidLabel(entry.bid)

        moves.push({
            index: moveCounter,
            num: `L${i + 1}`,
            trickLabel: 'Licitálás',
            seat: entry.seat,
            playerName: names[entry.seat],
            card: null,
            cardText,
            evBefore,
            evAfter,
            evDelta,
            evLoss,
            quality,
            bestAltText: bidEval.bestActionText,
            reason: bidEval.reason,
            tableCards: [],
        })

        if (entry.action === 'place_bid' && entry.droppedCards) {
            const dropSet = new Set(entry.droppedCards)
            talon = hands[entry.seat].filter(c => dropSet.has(c.id))
            hands[entry.seat] = hands[entry.seat].filter(c => !dropSet.has(c.id))
            if (entry.bid) currentHighestBid = entry.bid
        } else if (entry.action === 'take_talon' && entry.droppedCards) {
            const combined = [...hands[entry.seat], ...talon]
            const dropSet = new Set(entry.droppedCards)
            talon = combined.filter(c => dropSet.has(c.id))
            hands[entry.seat] = combined.filter(c => !dropSet.has(c.id))
            if (entry.bid) currentHighestBid = entry.bid
        } else if (entry.action === 'place_bid' && entry.bid) {
            currentHighestBid = entry.bid
        }
    }

    // 1b. Doubles / Kontra phase
    const componentShares = buildContractComponentShares(bid)
    const componentMultipliers: Record<string, number> = {}
    for (const key of Object.keys(componentShares)) {
        componentMultipliers[key] = 1
    }

    for (let i = 0; i < replay.doubles.length; i++) {
        const d = replay.doubles[i]
        moveCounter += 1
        const cardText = formatDoubleCardText(d.type, d.component)

        const totalWeightedBefore = Object.entries(componentShares).reduce(
            (sum, [key, val]) => sum + val * (componentMultipliers[key] ?? 1),
            0
        )

        const targetComp = d.component ?? 'all'
        if (targetComp === 'all') {
            for (const key of Object.keys(componentMultipliers)) {
                componentMultipliers[key] = Math.min(4, componentMultipliers[key] * 2)
            }
        } else if (targetComp in componentMultipliers) {
            componentMultipliers[targetComp] = Math.min(4, componentMultipliers[targetComp] * 2)
        }

        const totalWeightedAfter = Object.entries(componentShares).reduce(
            (sum, [key, val]) => sum + val * (componentMultipliers[key] ?? 1),
            0
        )

        const evBefore = roundTo(runningEvSeat0, 2)
        const scaleFactor =
            totalWeightedBefore > 0 ? totalWeightedAfter / totalWeightedBefore : 1
        const evAfter = roundTo(evBefore * scaleFactor, 2)
        const evDelta = roundTo(evAfter - evBefore, 2)
        runningEvSeat0 = evAfter

        const doubleEval = evaluateDoubleDecision({
            seat: d.seat,
            bidderSeat,
            hand: hands[d.seat],
            bid,
            trumpSuit,
            type: d.type,
            component: d.component,
            cardText,
        })

        moves.push({
            index: moveCounter,
            num: `K${i + 1}`,
            trickLabel: 'Jelentés / Kontra',
            seat: d.seat,
            playerName: names[d.seat],
            card: null,
            cardText,
            evBefore,
            evAfter,
            evDelta,
            evLoss: doubleEval.evLoss,
            quality: classifyMoveQuality(doubleEval.evLoss),
            bestAltText: doubleEval.bestAltText,
            reason: doubleEval.reason,
            tableCards: [],
        })
    }

    const normBid = normalizeBid(bid)
    const doubleMultipliers = {
        parti: componentMultipliers[normBid.baseContract] ?? 1,
        ulti: componentMultipliers['ulti'] ?? 1,
    }

    // 2. Trick play phase (30 moves)
    runningEvSeat0 = estimateStateExpectedPointsSeat0({
        tricksWonSoFar,
        announcements: replay.announcements,
        talon,
        hands,
        bid,
        trumpSuit,
        bidderSeat,
        componentMultipliers,
    })

    for (const trick of replay.tricks) {
        const trickCardsSoFar: TrickCard[] = []
        const tableCardsSnapshot: { seat: SeatIndex; playerName: string; card: Card }[] = []
        let leadCard: Card | null = null

        for (let offset = 0; offset < trick.cards.length; offset++) {
            const tc = trick.cards[offset]
            moveCounter += 1

            const evaluated = evaluateSpotLegalCards({
                hand: hands[tc.seat],
                leadCard,
                trickCards: trickCardsSoFar,
                trumpSuit,
                currentBid: bid,
                isBidder: tc.seat === bidderSeat,
                tricksWon: tricksWonSoFar,
                doubleMultipliers,
            })

            const matched = evaluated.find(e => e.card.id === tc.card.id) ?? evaluated[0]
            const best = evaluated[0]
            const evLoss = matched ? matched.evLoss : 0
            const quality = classifyMoveQuality(evLoss)

            const nextTableCards = [
                ...tableCardsSnapshot,
                {
                    seat: tc.seat,
                    playerName: names[tc.seat],
                    card: tc.card,
                },
            ]

            if (!leadCard) leadCard = tc.card
            hands[tc.seat] = hands[tc.seat].filter(c => c.id !== tc.card.id)
            trickCardsSoFar.push({ player_id: tc.playerId, card: tc.card })
            tableCardsSnapshot.push({
                seat: tc.seat,
                playerName: names[tc.seat],
                card: tc.card,
            })

            const evBefore = roundTo(runningEvSeat0, 2)
            let evAfter: number
            let evDelta: number

            if (offset === 2) {
                tricksWonSoFar.push({
                    winner: `seat-${trick.winnerSeat}`,
                    cards: trick.cards.map(c => ({ player_id: c.playerId, card: c.card })),
                })
                if (tricksWonSoFar.length === 10) {
                    evAfter = roundTo(replay.finalScores[0] ?? 0, 2)
                } else {
                    evAfter = estimateStateExpectedPointsSeat0({
                        tricksWonSoFar,
                        announcements: replay.announcements,
                        talon,
                        hands,
                        bid,
                        trumpSuit,
                        bidderSeat,
                        componentMultipliers,
                    })
                }
                evDelta = roundTo(evAfter - evBefore, 2)
            } else {
                let rawDelta = 0
                if (tc.seat === 0) {
                    rawDelta = -evLoss
                } else if (bidderSeat === 0) {
                    rawDelta = evLoss * 0.5
                } else if (tc.seat === bidderSeat) {
                    rawDelta = evLoss * 0.5
                } else {
                    rawDelta = -evLoss * 0.5
                }
                evDelta = roundTo(rawDelta * 0.15, 2)
                evAfter = roundTo(evBefore + evDelta, 2)
            }
            runningEvSeat0 = evAfter

            moves.push({
                index: moveCounter,
                num: `${trick.trickIndex + 1}.${offset + 1}`,
                trickLabel: `${trick.trickIndex + 1}. ütés`,
                seat: tc.seat,
                playerName: names[tc.seat],
                card: tc.card,
                cardText: formatCardLabel(tc.card),
                evBefore,
                evAfter,
                evDelta,
                evLoss,
                quality,
                bestAltText: best ? formatCardLabel(best.card) : '',
                reason: matched ? matched.reason : '',
                tableCards: nextTableCards,
            })
        }
    }

    if (moves.length > 0) {
        const lastMove = moves[moves.length - 1]
        const targetFinalScore = roundTo(replay.finalScores[0] ?? 0, 2)
        lastMove.evAfter = targetFinalScore
        lastMove.evDelta = roundTo(targetFinalScore - lastMove.evBefore, 2)
    }

    const seats: SeatIndex[] = [0, 1, 2]
    const accuracy: PlayerAccuracy[] = seats.map(seat => {
        const seatMoves = moves.filter(m => m.seat === seat)
        const count = seatMoves.length
        const bestCount = seatMoves.filter(m => m.quality === 'best').length
        const inaccuracyCount = seatMoves.filter(m => m.quality === 'inaccuracy').length
        const blunderCount = seatMoves.filter(m => m.quality === 'blunder').length
        const avgEvLoss =
            count > 0
                ? roundTo(seatMoves.reduce((sum, m) => sum + m.evLoss, 0) / count, 2)
                : 0
        const accuracyPct = roundTo(
            Math.max(0, Math.min(100, 100 * Math.exp(-0.25 * avgEvLoss))),
            1
        )

        return {
            seat,
            name: names[seat],
            accuracyPct,
            bestCount,
            inaccuracyCount,
            blunderCount,
            avgEvLoss,
        }
    })

    return {
        dealId: replay.dealId,
        contractName: bid.name,
        trumpSuit,
        bidderSeat,
        finalScores: replay.finalScores,
        moves,
        accuracy,
    }
}
