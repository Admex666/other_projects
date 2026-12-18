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
    chooseBotCard,
    chooseBotDropCards,
    chooseBotTrump,
    countSureTricks,
} from './bot'
import { calculateGameScore } from './scoring'
import type { HandReplay, SeatIndex } from './benchmark'
import type { GameStateData, TrickCard } from '@/store/gameStore'

export type MoveQuality = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'

export interface BiddingEvResult {
    playedEv: number
    bestEv: number
    evLoss: number
    bestActionText: string
    reason: string
    matchesGto?: boolean
    gtoDecision?: ReturnType<typeof chooseBotBidByLevel>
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
        matchesGto,
        gtoDecision,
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
    announcements: { seat: SeatIndex; type: '20' | '40'; suit?: Suit }[]
    talon: Card[]
    hands: Record<SeatIndex, Card[]>
    bid: Bid
    trumpSuit: Suit | null
    bidderSeat: SeatIndex
    componentMultipliers: Record<string, number>
    currentTrick?: TrickCard[]
    leadSeat?: SeatIndex
}

const STATE_EV_ROLLOUTS = 200
const MOVE_EVAL_ROLLOUTS = 100

function createSeededRng(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let t = Math.imul(state ^ (state >>> 15), 1 | state)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

function hashStringInto(h: number, str: string): number {
    let out = h >>> 0
    for (let i = 0; i < str.length; i++) {
        out ^= str.charCodeAt(i)
        out = Math.imul(out, 16777619) >>> 0
    }
    return out
}

function parseSeatIndex(playerId: string): SeatIndex | null {
    if (playerId === 'seat-0') return 0
    if (playerId === 'seat-1') return 1
    if (playerId === 'seat-2') return 2
    return null
}

function buildSeat0InfoSetSeed(params: {
    seat0Hand: Card[]
    tricksWonSoFar: { winner: string; cards: TrickCard[] }[]
    currentTrick: TrickCard[]
    bid: Bid
    trumpSuit: Suit | null
    bidderSeat: SeatIndex
    talon: Card[]
    announcements: { seat: SeatIndex; type: '20' | '40'; suit?: Suit }[]
    extraTag?: string
}): number {
    let h = 2166136261
    const sortedHandIds = params.seat0Hand.map(c => c.id).sort()
    for (const id of sortedHandIds) h = hashStringInto(h, id)
    for (const t of params.tricksWonSoFar) {
        h = hashStringInto(h, t.winner)
        for (const tc of t.cards) {
            h = hashStringInto(h, `${tc.player_id}:${tc.card.id}`)
        }
    }
    for (const tc of params.currentTrick) {
        h = hashStringInto(h, `${tc.player_id}:${tc.card.id}`)
    }
    h = hashStringInto(h, `${params.bid.name}|${params.trumpSuit ?? 'none'}|${params.bidderSeat}`)
    // Only include talon in seed if Seat 0 is the bidder (knows the talon)
    if (params.bidderSeat === 0) {
        const sortedTalon = params.talon.map(c => c.id).sort()
        for (const id of sortedTalon) h = hashStringInto(h, id)
    }
    for (const ann of params.announcements) {
        h = hashStringInto(h, `${ann.seat}:${ann.type}:${ann.suit ?? ''}`)
    }
    if (params.extraTag) {
        h = hashStringInto(h, params.extraTag)
    }
    return h >>> 0
}

function buildDoublesFromMultipliers(
    componentMultipliers: Record<string, number>
): NonNullable<GameStateData['doubles']> {
    const doubles: NonNullable<GameStateData['doubles']> = []
    for (const [component, mult] of Object.entries(componentMultipliers)) {
        if (mult >= 2) {
            doubles.push({ player_id: 'seat-1', type: 'kontra', component })
        }
        if (mult >= 4) {
            doubles.push({ player_id: 'seat-0', type: 'rekontra', component })
        }
    }
    return doubles
}

function buildScoreAnnouncements(
    announcements: { seat: SeatIndex; type: '20' | '40'; suit?: Suit }[],
    trumpSuit: Suit | null
): NonNullable<GameStateData['announcements']> {
    const fallback20Suit: Suit = ALL_SUITS.find(s => s !== trumpSuit) ?? 'tok'
    return announcements.map(ann => ({
        player_id: `seat-${ann.seat}`,
        type: ann.type,
        suit: ann.suit ?? (ann.type === '40' ? (trumpSuit ?? 'piros') : fallback20Suit),
    }))
}

interface DeterminizedContext {
    unknownPool: Card[]
    seat1Count: number
    seat2Count: number
    talonCount: number
    voids: Record<1 | 2, Set<Suit>>
    forcedCards: { seat: 1 | 2; card: Card }[]
    remainingUnknown: Card[]
    knownTalon: Card[] | null
}

function prepareDeterminizationContext(params: {
    seat0Hand: Card[]
    tricksWonSoFar: { winner: string; cards: TrickCard[] }[]
    currentTrick: TrickCard[]
    trumpSuit: Suit | null
    isNoTrump: boolean
    hasUlti: boolean
    bidderSeat: SeatIndex
    talon: Card[]
    announcements: { seat: SeatIndex; type: '20' | '40'; suit?: Suit }[]
}): DeterminizedContext {
    const {
        seat0Hand,
        tricksWonSoFar,
        currentTrick,
        trumpSuit,
        isNoTrump,
        hasUlti,
        bidderSeat,
        talon,
        announcements,
    } = params

    const knownIds = new Set<string>()
    for (const c of seat0Hand) knownIds.add(c.id)
    for (const t of tricksWonSoFar) {
        for (const tc of t.cards) knownIds.add(tc.card.id)
    }
    for (const tc of currentTrick) knownIds.add(tc.card.id)

    const knownTalon = bidderSeat === 0 ? [...talon] : null
    if (knownTalon) {
        for (const c of knownTalon) knownIds.add(c.id)
    }

    const unknownPool = FULL_DECK.filter(c => !knownIds.has(c.id))

    const seat0InCurrent = currentTrick.some(tc => tc.player_id === 'seat-0')
    const seat1InCurrent = currentTrick.some(tc => tc.player_id === 'seat-1')
    const seat2InCurrent = currentTrick.some(tc => tc.player_id === 'seat-2')

    const cardsPerSeatBeforeTrick = seat0Hand.length + (seat0InCurrent ? 1 : 0)
    const seat1Count = Math.max(0, cardsPerSeatBeforeTrick - (seat1InCurrent ? 1 : 0))
    const seat2Count = Math.max(0, cardsPerSeatBeforeTrick - (seat2InCurrent ? 1 : 0))
    const talonCount =
        knownTalon !== null
            ? 0
            : Math.max(0, unknownPool.length - seat1Count - seat2Count)

    // Infer public void constraints from completed tricks and current trick
    const voids: Record<1 | 2, Set<Suit>> = {
        1: new Set<Suit>(),
        2: new Set<Suit>(),
    }

    const inspectTrickVoids = (cards: TrickCard[]) => {
        if (cards.length < 2) return
        const leadSuit = cards[0].card.suit
        for (let i = 1; i < cards.length; i++) {
            const tc = cards[i]
            const seat = parseSeatIndex(tc.player_id)
            if (seat !== 1 && seat !== 2) continue
            if (tc.card.suit !== leadSuit) {
                voids[seat].add(leadSuit)
                if (!isNoTrump && trumpSuit !== null && leadSuit !== trumpSuit && tc.card.suit !== trumpSuit) {
                    voids[seat].add(trumpSuit)
                }
            }
        }
    }

    for (const t of tricksWonSoFar) inspectTrickVoids(t.cards)
    inspectTrickVoids(currentTrick)

    // Infer public announcement constraints (20/40 King & Felső still unplayed)
    const forcedCards: { seat: 1 | 2; card: Card }[] = []
    const forcedIds = new Set<string>()
    for (const ann of announcements) {
        if (ann.seat !== 1 && ann.seat !== 2) continue
        const suit = ann.suit ?? (ann.type === '40' ? trumpSuit : undefined)
        if (!suit) continue
        for (const rank of ['kiraly', 'felso'] as const) {
            const found = unknownPool.find(c => c.suit === suit && c.rank === rank)
            if (found && !forcedIds.has(found.id)) {
                forcedIds.add(found.id)
                forcedCards.push({ seat: ann.seat, card: found })
            }
        }
    }

    // Ulti bidder (Seat 1 or Seat 2) must hold the unplayed trump VII
    if (hasUlti && !isNoTrump && trumpSuit !== null && (bidderSeat === 1 || bidderSeat === 2)) {
        const trump7 = unknownPool.find(c => c.suit === trumpSuit && c.rank === 'vii')
        if (trump7 && !forcedIds.has(trump7.id)) {
            forcedIds.add(trump7.id)
            forcedCards.push({ seat: bidderSeat, card: trump7 })
        }
    }

    const remainingUnknown = unknownPool.filter(c => !forcedIds.has(c.id))

    return {
        unknownPool,
        seat1Count,
        seat2Count,
        talonCount,
        voids,
        forcedCards,
        remainingUnknown,
        knownTalon,
    }
}

function sampleDeterminizedDeal(
    ctx: DeterminizedContext,
    rng: () => number
): { seat1Hand: Card[]; seat2Hand: Card[]; talon: Card[] } {
    const seat1Hand: Card[] = []
    const seat2Hand: Card[] = []
    const talon: Card[] = ctx.knownTalon ? [...ctx.knownTalon] : []

    for (const fc of ctx.forcedCards) {
        if (fc.seat === 1 && seat1Hand.length < ctx.seat1Count) {
            seat1Hand.push(fc.card)
        } else if (fc.seat === 2 && seat2Hand.length < ctx.seat2Count) {
            seat2Hand.push(fc.card)
        }
    }

    const pool = [...ctx.remainingUnknown]
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }

    const leftover: Card[] = []
    for (const card of pool) {
        const rem1 = ctx.seat1Count - seat1Hand.length
        const rem2 = ctx.seat2Count - seat2Hand.length
        const remT = ctx.knownTalon ? 0 : ctx.talonCount - talon.length

        const w1 = rem1 > 0 && !ctx.voids[1].has(card.suit) ? rem1 : 0
        const w2 = rem2 > 0 && !ctx.voids[2].has(card.suit) ? rem2 : 0
        const wT = remT > 0 ? remT : 0
        const totalW = w1 + w2 + wT

        if (totalW <= 0) {
            leftover.push(card)
            continue
        }

        let r = rng() * totalW
        if (r < w1) {
            seat1Hand.push(card)
        } else if (r < w1 + w2) {
            seat2Hand.push(card)
        } else {
            talon.push(card)
        }
    }

    for (const card of leftover) {
        if (seat1Hand.length < ctx.seat1Count) {
            seat1Hand.push(card)
        } else if (seat2Hand.length < ctx.seat2Count) {
            seat2Hand.push(card)
        } else if (!ctx.knownTalon && talon.length < ctx.talonCount) {
            talon.push(card)
        }
    }

    return { seat1Hand, seat2Hand, talon }
}

function simulateRolloutSeat0Score(params: {
    seat0Hand: Card[]
    seat1Hand: Card[]
    seat2Hand: Card[]
    talon: Card[]
    tricksWonSoFar: { winner: string; cards: TrickCard[] }[]
    currentTrick: TrickCard[]
    leadSeat?: SeatIndex
    bid: Bid
    trumpSuit: Suit | null
    bidderSeat: SeatIndex
    isNoTrump: boolean
    scoreAnnouncements: NonNullable<GameStateData['announcements']>
    scoreDoubles: NonNullable<GameStateData['doubles']>
    forcedFirstMove?: { seat: SeatIndex; card: Card }
}): number {
    const simHands: Record<SeatIndex, Card[]> = {
        0: [...params.seat0Hand],
        1: [...params.seat1Hand],
        2: [...params.seat2Hand],
    }
    const simTricksWon: { winner: string; cards: TrickCard[] }[] = params.tricksWonSoFar.map(t => ({
        winner: t.winner,
        cards: [...t.cards],
    }))
    let simCurrentTrick: TrickCard[] = [...params.currentTrick]
    const simPlayedCards: Card[] = []
    for (const t of simTricksWon) {
        for (const tc of t.cards) simPlayedCards.push(tc.card)
    }
    for (const tc of simCurrentTrick) simPlayedCards.push(tc.card)

    const simBid: Bid = { ...params.bid, player_id: `seat-${params.bidderSeat}` }

    let currentSeat: SeatIndex
    if (simCurrentTrick.length > 0) {
        const firstSeat =
            params.leadSeat ?? parseSeatIndex(simCurrentTrick[0].player_id) ?? params.bidderSeat
        currentSeat = ((firstSeat + simCurrentTrick.length) % 3) as SeatIndex
    } else if (simTricksWon.length === 0) {
        currentSeat = params.leadSeat ?? params.bidderSeat
    } else {
        const lastWinner = parseSeatIndex(simTricksWon[simTricksWon.length - 1].winner)
        currentSeat = lastWinner ?? params.bidderSeat
    }

    let forcedMove = params.forcedFirstMove

    while (simTricksWon.length < 10) {
        const hand = simHands[currentSeat]
        if (hand.length === 0) break

        let chosenCard: Card
        if (forcedMove && forcedMove.seat === currentSeat) {
            chosenCard = forcedMove.card
            forcedMove = undefined
        } else {
            const leadCard = simCurrentTrick.length > 0 ? simCurrentTrick[0].card : null
            chosenCard = chooseBotCard({
                hand,
                leadCard,
                trickCards: simCurrentTrick,
                trumpSuit: params.trumpSuit,
                currentBid: simBid,
                isBidder: currentSeat === params.bidderSeat,
                playedCards: simPlayedCards,
                tricksWon: simTricksWon,
            })
        }

        const idx = hand.findIndex(c => c.id === chosenCard.id)
        if (idx >= 0) hand.splice(idx, 1)
        simCurrentTrick.push({ player_id: `seat-${currentSeat}`, card: chosenCard })
        simPlayedCards.push(chosenCard)

        if (simCurrentTrick.length === 3) {
            const winnerTc = resolveTrickWinner(simCurrentTrick, params.trumpSuit, params.isNoTrump)
            const winnerId = winnerTc?.player_id ?? simCurrentTrick[0].player_id
            simTricksWon.push({ winner: winnerId, cards: simCurrentTrick })
            simCurrentTrick = []
            currentSeat = parseSeatIndex(winnerId) ?? params.bidderSeat
        } else {
            currentSeat = ((currentSeat + 1) % 3) as SeatIndex
        }
    }

    const simState: GameStateData = {
        hands: {
            'seat-0': simHands[0],
            'seat-1': simHands[1],
            'seat-2': simHands[2],
        },
        talon: params.talon,
        announcements: params.scoreAnnouncements,
        doubles: params.scoreDoubles,
        tricksWon: simTricksWon,
    }

    const result = calculateGameScore(
        simState,
        simBid,
        params.trumpSuit,
        'seat-0',
        'seat-1',
        'seat-2'
    )
    return result.scores['seat-0']?.moneyDelta ?? 0
}

/**
 * Estimates Seat 0's expected points from Seat 0's partial-information state
 * using PIMC determinized rollout simulation (no opponent-hand peeking).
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
        currentTrick = [],
        leadSeat,
    } = params

    const norm = normalizeBid(bid)
    if (norm.baseContract === 'pass' || bid.baseValue === 0) return 0

    const isNoTrump = isNoTrumpContract(norm.baseContract) || trumpSuit === null
    const seat0Hand = hands[0]
    const scoreAnnouncements = buildScoreAnnouncements(announcements, trumpSuit)
    const scoreDoubles = buildDoublesFromMultipliers(componentMultipliers)

    if (tricksWonSoFar.length >= 10) {
        const finalScore = simulateRolloutSeat0Score({
            seat0Hand,
            seat1Hand: [],
            seat2Hand: [],
            talon: bidderSeat === 0 ? talon : [],
            tricksWonSoFar,
            currentTrick: [],
            bid,
            trumpSuit,
            bidderSeat,
            isNoTrump,
            scoreAnnouncements,
            scoreDoubles,
        })
        return roundTo(finalScore, 2)
    }

    const seed = buildSeat0InfoSetSeed({
        seat0Hand,
        tricksWonSoFar,
        currentTrick,
        bid,
        trumpSuit,
        bidderSeat,
        talon,
        announcements,
        extraTag: 'state_ev',
    })
    const rng = createSeededRng(seed)

    const detCtx = prepareDeterminizationContext({
        seat0Hand,
        tricksWonSoFar,
        currentTrick,
        trumpSuit,
        isNoTrump,
        hasUlti: norm.hasUlti,
        bidderSeat,
        talon,
        announcements,
    })

    let totalScore = 0
    for (let i = 0; i < STATE_EV_ROLLOUTS; i++) {
        const deal = sampleDeterminizedDeal(detCtx, rng)
        totalScore += simulateRolloutSeat0Score({
            seat0Hand,
            seat1Hand: deal.seat1Hand,
            seat2Hand: deal.seat2Hand,
            talon: deal.talon,
            tricksWonSoFar,
            currentTrick,
            leadSeat,
            bid,
            trumpSuit,
            bidderSeat,
            isNoTrump,
            scoreAnnouncements,
            scoreDoubles,
        })
    }

    return roundTo(totalScore / STATE_EV_ROLLOUTS, 2)
}

/**
 * Evaluates Seat 0's legal candidate cards at a trick-play decision point
 * using PIMC determinized rollouts with Common Random Numbers (CRN).
 */
export function evaluateSeat0TrickPlayPimc(params: {
    seat0Hand: Card[]
    leadCard: Card | null
    currentTrick: TrickCard[]
    leadSeat?: SeatIndex
    tricksWonSoFar: { winner: string; cards: TrickCard[] }[]
    trumpSuit: Suit | null
    bid: Bid
    bidderSeat: SeatIndex
    talon: Card[]
    announcements: { seat: SeatIndex; type: '20' | '40'; suit?: Suit }[]
    componentMultipliers: Record<string, number>
}): LegalCardEv[] {
    const {
        seat0Hand,
        leadCard,
        currentTrick,
        leadSeat,
        tricksWonSoFar,
        trumpSuit,
        bid,
        bidderSeat,
        talon,
        announcements,
        componentMultipliers,
    } = params

    if (seat0Hand.length === 0) return []

    const norm = normalizeBid(bid)
    const isNoTrump = isNoTrumpContract(norm.baseContract) || trumpSuit === null
    const rawTrickCards = currentTrick.map(tc => tc.card)

    const legalCards = seat0Hand.filter(
        card => validatePlay(card, seat0Hand, leadCard, rawTrickCards, trumpSuit, isNoTrump).isValid
    )
    const candidates = legalCards.length > 0 ? legalCards : seat0Hand

    // Also get tactical reason strings from existing spot scorer
    const doubleMultipliers = {
        parti: componentMultipliers[norm.baseContract] ?? 1,
        ulti: componentMultipliers['ulti'] ?? 1,
    }
    const spotEvals = evaluateSpotLegalCards({
        hand: seat0Hand,
        leadCard,
        trickCards: currentTrick,
        trumpSuit,
        currentBid: bid,
        isBidder: bidderSeat === 0,
        tricksWon: tricksWonSoFar,
        doubleMultipliers,
    })
    const reasonByCardId = new Map<string, string>(
        spotEvals.map(e => [e.card.id, e.reason])
    )

    if (candidates.length === 1) {
        const onlyCard = candidates[0]
        const singleEv = estimateStateExpectedPointsSeat0({
            tricksWonSoFar,
            announcements,
            talon,
            hands: { 0: seat0Hand, 1: [], 2: [] },
            bid,
            trumpSuit,
            bidderSeat,
            componentMultipliers,
            currentTrick,
            leadSeat,
        })
        return [
            {
                card: onlyCard,
                ev: roundTo(singleEv, 3),
                evLoss: 0,
                gtoPct: 100,
                reason: reasonByCardId.get(onlyCard.id) ?? 'Kényszerű lap (egyetlen szabályos választás)',
            },
        ]
    }

    const seed = buildSeat0InfoSetSeed({
        seat0Hand,
        tricksWonSoFar,
        currentTrick,
        bid,
        trumpSuit,
        bidderSeat,
        talon,
        announcements,
        extraTag: 'move_eval',
    })
    const rng = createSeededRng(seed)

    const detCtx = prepareDeterminizationContext({
        seat0Hand,
        tricksWonSoFar,
        currentTrick,
        trumpSuit,
        isNoTrump,
        hasUlti: norm.hasUlti,
        bidderSeat,
        talon,
        announcements,
    })

    // Pre-sample deals once so all candidates are compared on identical worlds (CRN)
    const deals: { seat1Hand: Card[]; seat2Hand: Card[]; talon: Card[] }[] = []
    for (let i = 0; i < MOVE_EVAL_ROLLOUTS; i++) {
        deals.push(sampleDeterminizedDeal(detCtx, rng))
    }

    const scoreAnnouncements = buildScoreAnnouncements(announcements, trumpSuit)
    const scoreDoubles = buildDoublesFromMultipliers(componentMultipliers)

    const scored = candidates.map(card => {
        let total = 0
        for (let i = 0; i < deals.length; i++) {
            const deal = deals[i]
            total += simulateRolloutSeat0Score({
                seat0Hand,
                seat1Hand: deal.seat1Hand,
                seat2Hand: deal.seat2Hand,
                talon: deal.talon,
                tricksWonSoFar,
                currentTrick,
                leadSeat,
                bid,
                trumpSuit,
                bidderSeat,
                isNoTrump,
                scoreAnnouncements,
                scoreDoubles,
                forcedFirstMove: { seat: 0, card },
            })
        }
        return {
            card,
            ev: roundTo(total / deals.length, 3),
            reason: reasonByCardId.get(card.id) ?? 'PIMC szimuláció alapján értékelt lépés',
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

function inferSeat0Announcements(
    hand0: Card[],
    trumpSuit: Suit | null,
    isNoTrump: boolean
): { seat: SeatIndex; type: '20' | '40'; suit?: Suit }[] {
    if (isNoTrump || !trumpSuit) return []
    const anns: { seat: SeatIndex; type: '20' | '40'; suit?: Suit }[] = []
    for (const suit of ALL_SUITS) {
        const hasKing = hand0.some(c => c.suit === suit && c.rank === 'kiraly')
        const hasFelso = hand0.some(c => c.suit === suit && c.rank === 'felso')
        if (hasKing && hasFelso) {
            anns.push({
                seat: 0,
                type: suit === trumpSuit ? '40' : '20',
                suit,
            })
        }
    }
    return anns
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
    let currentBidderSeat: SeatIndex = bidderSeat

    for (let i = 0; i < replay.bidHistory.length; i++) {
        const entry = replay.bidHistory[i]
        const isFirstBidder = i === 0
        moveCounter += 1

        const preActionHand = [...hands[entry.seat]]
        const preActionTalon = [...talon]
        const preHighestBid = currentHighestBid
        const preBidderSeat = currentBidderSeat

        const bidEval = evaluateBiddingDecision({
            playerId: entry.playerId,
            hand: preActionHand,
            talon: !isFirstBidder && preActionTalon.length === 2 ? preActionTalon : undefined,
            currentHighestBid: preHighestBid,
            isFirstBidder,
            action: entry.action,
            bid: entry.bid,
        })

        let evLoss = roundTo(bidEval.evLoss, 2)
        let quality = classifyMoveQuality(evLoss)
        let bestAltText = bidEval.bestActionText
        let reason = bidEval.reason
        const evBefore = roundTo(runningEvSeat0, 2)

        const cardText =
            entry.action === 'pass' || !entry.bid ? 'Passz' : formatBidLabel(entry.bid)

        if (entry.action === 'place_bid' && entry.droppedCards) {
            const dropSet = new Set(entry.droppedCards)
            talon = hands[entry.seat].filter(c => dropSet.has(c.id))
            hands[entry.seat] = hands[entry.seat].filter(c => !dropSet.has(c.id))
            if (entry.bid) {
                currentHighestBid = entry.bid
                currentBidderSeat = entry.seat
            }
        } else if (entry.action === 'take_talon' && entry.droppedCards) {
            const combined = [...hands[entry.seat], ...talon]
            const dropSet = new Set(entry.droppedCards)
            talon = combined.filter(c => dropSet.has(c.id))
            hands[entry.seat] = combined.filter(c => !dropSet.has(c.id))
            if (entry.bid) {
                currentHighestBid = entry.bid
                currentBidderSeat = entry.seat
            }
        } else if (entry.action === 'place_bid' && entry.bid) {
            currentHighestBid = entry.bid
            currentBidderSeat = entry.seat
        }

        let evAfter: number
        let evDelta: number
        const isLastBidEntry = i === replay.bidHistory.length - 1
        const computedPimcEvAfter =
            currentHighestBid &&
            (entry.action === 'place_bid' || entry.action === 'take_talon' || isLastBidEntry)

        if (computedPimcEvAfter && currentHighestBid) {
            const bidSeat = parseSeatIndex(currentHighestBid.player_id) ?? currentBidderSeat
            const normCurrent = normalizeBid(currentHighestBid)
            const isFinalContract =
                isLastBidEntry ||
                (bidSeat === bidderSeat &&
                    currentHighestBid.baseValue === bid.baseValue &&
                    currentHighestBid.baseContract === bid.baseContract)
            const activeTrumpSuit = isNoTrumpContract(normCurrent.baseContract)
                ? null
                : isFinalContract
                  ? trumpSuit
                  : chooseBotTrump(hands[bidSeat], currentHighestBid)

            const bidShares = buildContractComponentShares(currentHighestBid)
            const bidMultipliers: Record<string, number> = {}
            for (const key of Object.keys(bidShares)) {
                bidMultipliers[key] = 1
            }

            evAfter = estimateStateExpectedPointsSeat0({
                tricksWonSoFar,
                announcements: isLastBidEntry
                    ? replay.announcements
                    : inferSeat0Announcements(
                          hands[0],
                          activeTrumpSuit,
                          isNoTrumpContract(normCurrent.baseContract)
                      ),
                talon,
                hands,
                bid: currentHighestBid,
                trumpSuit: activeTrumpSuit,
                bidderSeat: bidSeat,
                componentMultipliers: bidMultipliers,
            })
            evDelta = roundTo(evAfter - evBefore, 2)
        } else {
            evDelta = roundTo(entry.seat === 0 ? -evLoss : evLoss * 0.5, 2)
            evAfter = roundTo(evBefore + evDelta, 2)
        }

        // Align Seat 0 bidding accuracy/quality with PIMC Monte Carlo EV when Seat 0 diverges from L3 GTO
        if (entry.seat === 0 && !bidEval.matchesGto && bidEval.gtoDecision) {
            const isPlayedPass =
                entry.action === 'pass' || !entry.bid || entry.bid.baseContract === 'pass'

            let playedPimcEv: number
            if (!isPlayedPass) {
                playedPimcEv = evAfter
            } else if (preHighestBid) {
                if (computedPimcEvAfter) {
                    playedPimcEv = evAfter
                } else {
                    const defBidSeat = parseSeatIndex(preHighestBid.player_id) ?? preBidderSeat
                    const defNorm = normalizeBid(preHighestBid)
                    const defTrump = isNoTrumpContract(defNorm.baseContract)
                        ? null
                        : defNorm.isPiros
                          ? 'piros'
                          : chooseBotTrump(hands[defBidSeat], preHighestBid)
                    const defShares = buildContractComponentShares(preHighestBid)
                    const defMultipliers: Record<string, number> = {}
                    for (const key of Object.keys(defShares)) defMultipliers[key] = 1
                    playedPimcEv = estimateStateExpectedPointsSeat0({
                        tricksWonSoFar,
                        announcements: inferSeat0Announcements(
                            hands[0],
                            defTrump,
                            isNoTrumpContract(defNorm.baseContract)
                        ),
                        talon: preActionTalon,
                        hands,
                        bid: preHighestBid,
                        trumpSuit: defTrump,
                        bidderSeat: defBidSeat,
                        componentMultipliers: defMultipliers,
                    })
                }
            } else {
                playedPimcEv = 0
            }

            const gtoDec = bidEval.gtoDecision
            const isGtoPass = gtoDec.action === 'pass' || !gtoDec.bid
            let gtoPimcEv: number
            if (isGtoPass) {
                if (preHighestBid) {
                    if (isPlayedPass) {
                        gtoPimcEv = playedPimcEv
                    } else {
                        const defBidSeat =
                            parseSeatIndex(preHighestBid.player_id) ?? preBidderSeat
                        const defNorm = normalizeBid(preHighestBid)
                        const defTrump = isNoTrumpContract(defNorm.baseContract)
                            ? null
                            : defNorm.isPiros
                              ? 'piros'
                              : chooseBotTrump(hands[defBidSeat], preHighestBid)
                        const defShares = buildContractComponentShares(preHighestBid)
                        const defMultipliers: Record<string, number> = {}
                        for (const key of Object.keys(defShares)) defMultipliers[key] = 1
                        gtoPimcEv = estimateStateExpectedPointsSeat0({
                            tricksWonSoFar,
                            announcements: inferSeat0Announcements(
                                preActionHand,
                                defTrump,
                                isNoTrumpContract(defNorm.baseContract)
                            ),
                            talon: preActionTalon,
                            hands: { ...hands, 0: preActionHand },
                            bid: preHighestBid,
                            trumpSuit: defTrump,
                            bidderSeat: defBidSeat,
                            componentMultipliers: defMultipliers,
                        })
                    }
                } else {
                    gtoPimcEv = 0
                }
            } else {
                const gtoBid = gtoDec.bid!
                const gtoNorm = normalizeBid(gtoBid)
                const gtoPool =
                    !isFirstBidder && gtoDec.action === 'take_talon' && preActionTalon.length > 0
                        ? [...preActionHand, ...preActionTalon]
                        : preActionHand
                const gtoTenCardHand = getTenCardHandForBid(
                    preActionHand,
                    !isFirstBidder && preActionTalon.length === 2 ? preActionTalon : undefined,
                    isFirstBidder,
                    gtoDec.action,
                    gtoBid,
                    gtoDec.droppedCards
                )
                const keptIds = new Set(gtoTenCardHand.map(c => c.id))
                const gtoTalon =
                    gtoPool.length > 10
                        ? gtoPool.filter(c => !keptIds.has(c.id))
                        : preActionTalon
                const gtoTrumpSuit = isNoTrumpContract(gtoNorm.baseContract)
                    ? null
                    : gtoNorm.isPiros
                      ? 'piros'
                      : chooseBotTrump(gtoTenCardHand, gtoBid)
                const gtoShares = buildContractComponentShares(gtoBid)
                const gtoMultipliers: Record<string, number> = {}
                for (const key of Object.keys(gtoShares)) gtoMultipliers[key] = 1

                gtoPimcEv = estimateStateExpectedPointsSeat0({
                    tricksWonSoFar,
                    announcements: inferSeat0Announcements(
                        gtoTenCardHand,
                        gtoTrumpSuit,
                        isNoTrumpContract(gtoNorm.baseContract)
                    ),
                    talon: gtoTalon,
                    hands: { ...hands, 0: gtoTenCardHand },
                    bid: gtoBid,
                    trumpSuit: gtoTrumpSuit,
                    bidderSeat: 0,
                    componentMultipliers: gtoMultipliers,
                })
            }

            if (playedPimcEv >= gtoPimcEv - 0.25) {
                evLoss = 0
                quality = classifyMoveQuality(0)
                bestAltText = cardText
                reason = isPlayedPass
                    ? 'Helyes passz: a PIMC szimuláció alapján optimális döntés.'
                    : `Optimális licit (${cardText}): a PIMC szimuláció alapján jobb vagy egyenértékű várható értéket ad.`
            } else {
                evLoss = roundTo(Math.max(0, gtoPimcEv - playedPimcEv), 2)
                quality = classifyMoveQuality(evLoss)
                if (bidEval.evLoss <= 0.25 && evLoss > 0.25) {
                    reason = isPlayedPass
                        ? `Túl óvatos passz: a kézzel ${bestAltText} jobb PIMC várható értéket ad.`
                        : `Szuboptimális licit (${cardText}): ${bestAltText} jobb PIMC várható értéket ad.`
                }
            }

            if (!computedPimcEvAfter) {
                evDelta = roundTo(-evLoss, 2)
                evAfter = roundTo(evBefore + evDelta, 2)
            }
        }

        runningEvSeat0 = evAfter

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
            bestAltText,
            reason,
            tableCards: [],
        })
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

        const targetComp = d.component ?? 'all'
        if (targetComp === 'all') {
            for (const key of Object.keys(componentMultipliers)) {
                componentMultipliers[key] = Math.min(4, componentMultipliers[key] * 2)
            }
        } else if (targetComp in componentMultipliers) {
            componentMultipliers[targetComp] = Math.min(4, componentMultipliers[targetComp] * 2)
        }

        const evBefore = roundTo(runningEvSeat0, 2)
        const evAfter = estimateStateExpectedPointsSeat0({
            tricksWonSoFar,
            announcements: replay.announcements,
            talon,
            hands,
            bid,
            trumpSuit,
            bidderSeat,
            componentMultipliers,
        })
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
    if (!currentHighestBid && replay.doubles.length === 0) {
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
    }

    for (const trick of replay.tricks) {
        const trickCardsSoFar: TrickCard[] = []
        const tableCardsSnapshot: { seat: SeatIndex; playerName: string; card: Card }[] = []
        let leadCard: Card | null = null

        for (let offset = 0; offset < trick.cards.length; offset++) {
            const tc = trick.cards[offset]
            moveCounter += 1

            const evaluated =
                tc.seat === 0
                    ? evaluateSeat0TrickPlayPimc({
                          seat0Hand: hands[0],
                          leadCard,
                          currentTrick: trickCardsSoFar,
                          leadSeat: trick.leadSeat,
                          tricksWonSoFar,
                          trumpSuit,
                          bid,
                          bidderSeat,
                          talon,
                          announcements: replay.announcements,
                          componentMultipliers,
                      })
                    : evaluateSpotLegalCards({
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
