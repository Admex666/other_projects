import { Card, Rank, Suit, generateDeck, getCardPower } from './deck'
import {
    Bid,
    createBid,
    getContractComponents,
    hasComponentKontra,
    hasComponentRekontra,
    isNoTrumpContract,
    isValidNextBid,
    normalizeBid,
    resolveTrickWinner,
    validatePlay,
} from './rules'
import { TrickCard } from '@/store/gameStore'

export type BotLevel = 'L1' | 'L2' | 'L3'
export type BotVersion = 'v01' | 'v02'

const SUITS: Suit[] = ['piros', 'tok', 'zold', 'makk']
const FULL_DECK: Card[] = generateDeck()
const SUIT_CARDS: Record<Suit, Card[]> = {
    piros: FULL_DECK.filter(c => c.suit === 'piros'),
    tok: FULL_DECK.filter(c => c.suit === 'tok'),
    zold: FULL_DECK.filter(c => c.suit === 'zold'),
    makk: FULL_DECK.filter(c => c.suit === 'makk'),
}

const DROP_RANK_KEEP_SCORE: Record<Rank, number> = {
    vii: 2,
    viii: 5,
    ix: 10,
    also: 20,
    felso: 30,
    kiraly: 40,
    x: 80,
    asz: 100,
}

function getSuitCounts(hand: Card[]): Record<Suit, number> {
    const counts: Record<Suit, number> = {
        piros: 0,
        tok: 0,
        zold: 0,
        makk: 0,
    }
    for (const card of hand) {
        counts[card.suit] += 1
    }
    return counts
}

function hasKiralyFelsoPair(hand: Card[], suit: Suit): boolean {
    let hasKiraly = false
    let hasFelso = false
    for (const card of hand) {
        if (card.suit !== suit) continue
        if (card.rank === 'kiraly') hasKiraly = true
        if (card.rank === 'felso') hasFelso = true
    }
    return hasKiraly && hasFelso
}

function pickSingleDropCard(hand: Card[], plannedTrumpSuit?: Suit): Card {
    const suitCounts = getSuitCounts(hand)
    const pairSuits = new Set<Suit>(SUITS.filter(s => hasKiralyFelsoPair(hand, s)))

    const scored = hand.map(card => {
        let keepScore = DROP_RANK_KEEP_SCORE[card.rank]
        if (pairSuits.has(card.suit) && (card.rank === 'kiraly' || card.rank === 'felso')) {
            keepScore += 90
        }
        if (plannedTrumpSuit && card.suit === plannedTrumpSuit) {
            keepScore += 120
            if (card.rank === 'vii') {
                keepScore += 150
            }
        }
        keepScore += suitCounts[card.suit] * 8
        return { card, keepScore }
    })

    scored.sort((a, b) => {
        if (a.keepScore !== b.keepScore) return a.keepScore - b.keepScore
        if (a.card.basePowerLevel !== b.card.basePowerLevel) {
            return a.card.basePowerLevel - b.card.basePowerLevel
        }
        return a.card.id.localeCompare(b.card.id)
    })

    return scored[0].card
}

/**
 * Chooses 2 distinct card IDs from a 12-card hand to drop into the talon.
 * Prefers dropping low-value (vii, viii, ix), non-pair cards from shorter suits,
 * while avoiding Aces, Tens, and breaking kiraly + felso pairs.
 */
export function chooseBotDropCards(hand: Card[], plannedTrumpSuit?: Suit): [string, string] {
    if (hand.length < 2) {
        throw new Error('Hand must contain at least 2 cards to drop.')
    }

    const first = pickSingleDropCard(hand, plannedTrumpSuit)
    const remaining = hand.filter(c => c.id !== first.id)
    const second = pickSingleDropCard(remaining, plannedTrumpSuit)

    return [first.id, second.id]
}

/**
 * Chooses the best trump suit based on suit length and high-card bonuses.
 * Returns 'piros' immediately if the bid is a Piros contract.
 */
export function chooseBotTrump(hand: Card[], currentBid: Bid): Suit {
    if (normalizeBid(currentBid).isPiros) return 'piros'

    let bestSuit: Suit = 'piros'
    let bestScore = -1

    for (const suit of SUITS) {
        const suitCards = hand.filter(c => c.suit === suit)
        let score = suitCards.length * 10
        if (hasKiralyFelsoPair(hand, suit)) score += 15
        if (suitCards.some(c => c.rank === 'asz')) score += 8
        if (suitCards.some(c => c.rank === 'x')) score += 6
        if (suitCards.some(c => c.rank === 'vii')) score += 3

        if (score > bestScore) {
            bestScore = score
            bestSuit = suit
        }
    }

    return bestSuit
}

function isBetliViable(tenCardHand: Card[]): boolean {
    const aces = tenCardHand.filter(c => c.rank === 'asz').length
    if (aces > 0) return false

    const highHonors = tenCardHand.filter(c => getCardPower(c, true) >= 6).length
    if (highHonors > 1) return false

    for (const suit of SUITS) {
        const suitCards = tenCardHand.filter(c => c.suit === suit)
        if (suitCards.length === 0) continue
        const hasDangerousHigh = suitCards.some(c => getCardPower(c, true) >= 5)
        const hasLowCover = suitCards.some(c => getCardPower(c, true) <= 3)
        if (hasDangerousHigh && !hasLowCover) return false
    }

    return true
}

function evaluateBestBidForHand(tenCardHand: Card[], playerId: string): Bid {
    if (isBetliViable(tenCardHand)) {
        return createBid({ baseContract: 'betli', player_id: playerId })
    }

    const placeholderParti = createBid({ baseContract: 'parti', player_id: playerId })
    const bestSuit = chooseBotTrump(tenCardHand, placeholderParti)
    const trumpCards = tenCardHand.filter(c => c.suit === bestSuit)
    const trumpCount = trumpCards.length
    const hasTrumpAce = trumpCards.some(c => c.rank === 'asz')
    const hasTrumpTen = trumpCards.some(c => c.rank === 'x')
    const hasTrump7 = trumpCards.some(c => c.rank === 'vii')
    const has40 = hasKiralyFelsoPair(tenCardHand, bestSuit)

    const aces = tenCardHand.filter(c => c.rank === 'asz').length
    const sideAces = aces - (hasTrumpAce ? 1 : 0)
    const hasStrongTrumpControlFor100 = hasTrumpAce || (sideAces >= 2 && (hasTrumpTen || trumpCount >= 5))
    const tens = tenCardHand.filter(c => c.rank === 'x').length
    const otherPairs = SUITS.filter(s => s !== bestSuit && hasKiralyFelsoPair(tenCardHand, s)).length
    const pointsPotential = aces * 10 + tens * 10 + (has40 ? 40 : 0) + otherPairs * 20

    if (trumpCount >= 6 && aces >= 3 && tens >= 2) {
        return createBid({ baseContract: 'durchmars', player_id: playerId })
    }

    if (has40 && hasTrump7 && trumpCount >= 5 && pointsPotential >= 70 && hasStrongTrumpControlFor100) {
        return createBid({ baseContract: '40-100', hasUlti: true, player_id: playerId })
    }

    if (aces === 4 && trumpCount >= 3) {
        return createBid({ baseContract: 'parti', hasNegyAsz: true, player_id: playerId })
    }

    if (trumpCount >= 5 && hasTrump7 && (hasTrumpAce || hasTrumpTen)) {
        return createBid({ baseContract: 'parti', hasUlti: true, player_id: playerId })
    }

    if (has40 && pointsPotential >= 70 && trumpCount >= 4 && hasStrongTrumpControlFor100) {
        return createBid({ baseContract: '40-100', player_id: playerId })
    }

    return placeholderParti
}

function findLowestValidOverbid(currentHighestBid: Bid, playerId: string): Bid | null {
    const candidates: Bid[] = [
        createBid({ baseContract: 'parti', player_id: playerId }),
        createBid({ baseContract: '40-100', player_id: playerId }),
        createBid({ baseContract: 'parti', hasUlti: true, player_id: playerId }),
        createBid({ baseContract: 'parti', hasNegyAsz: true, player_id: playerId }),
        createBid({ baseContract: 'betli', player_id: playerId }),
        createBid({ baseContract: 'durchmars', player_id: playerId }),
        createBid({ baseContract: '20-100', player_id: playerId }),
        createBid({ baseContract: 'rebetli', player_id: playerId }),
        createBid({ baseContract: 'teritett_durchmars', player_id: playerId }),
        createBid({ baseContract: 'teritett_betli', player_id: playerId }),
        createBid({ baseContract: 'szinnelkuli_teritett_durchmars', player_id: playerId }),
    ]

    candidates.sort((a, b) => a.baseValue - b.baseValue)
    return candidates.find(b => isValidNextBid(currentHighestBid, b)) ?? null
}

export interface ChooseBotBidParams {
    playerId: string
    hand: Card[]
    talon?: Card[]
    currentHighestBid: Bid | null
    isFirstBidder: boolean
}

export interface ChooseBotBidResult {
    action: 'place_bid' | 'take_talon' | 'pass'
    bid?: Bid
    droppedCards?: [string, string]
}

function isBetliViableL2(tenCardHand: Card[]): boolean {
    const aces = tenCardHand.filter(c => c.rank === 'asz').length
    if (aces > 0) return false

    const highHonors = tenCardHand.filter(c => getCardPower(c, true) >= 6).length
    if (highHonors > 1) return false

    for (const suit of SUITS) {
        const suitCards = tenCardHand.filter(c => c.suit === suit)
        if (suitCards.length === 0) continue
        const hasDangerousHigh = suitCards.some(c => getCardPower(c, true) >= 5)
        const lowCovers = suitCards.filter(c => getCardPower(c, true) <= 2).length
        const hasAnyLowCover = suitCards.some(c => getCardPower(c, true) <= 3)
        if (hasDangerousHigh && !hasAnyLowCover) return false
        if (suitCards.some(c => getCardPower(c, true) >= 6) && lowCovers === 0) return false
    }

    return true
}

export function countSureTricks(tenCardHand: Card[], trumpSuit: Suit): number {
    let tricks = 0
    for (const suit of SUITS) {
        const sc = tenCardHand.filter(c => c.suit === suit)
        if (sc.length === 0) continue
        const hasAsz = sc.some(c => c.rank === 'asz')
        const hasX = sc.some(c => c.rank === 'x')
        const hasKiraly = sc.some(c => c.rank === 'kiraly')
        if (suit === trumpSuit) {
            if (hasAsz) tricks += 1
            if (hasX && (hasAsz || sc.length >= 3)) tricks += 1
            if (hasKiraly && ((hasAsz && hasX) || sc.length >= 4)) tricks += 0.8
            if (sc.length > 3) tricks += (sc.length - 3) * 0.7
        } else {
            if (hasAsz) tricks += 1
            if (hasX && (hasAsz || sc.length >= 2)) tricks += 0.7
        }
    }
    return tricks
}

function chooseBotDropCardsL2(hand: Card[], plannedTrumpSuit?: Suit): [string, string] {
    if (hand.length < 2) {
        throw new Error('Hand must contain at least 2 cards to drop.')
    }

    // Check if dropping the 2 highest cards yields a clean Betli hand
    const byPowerDesc = sortCardsByPowerDesc(hand, true)
    const betliKeep = hand.filter(c => c.id !== byPowerDesc[0].id && c.id !== byPowerDesc[1].id)
    if (isBetliViableL2(betliKeep)) {
        return [byPowerDesc[0].id, byPowerDesc[1].id]
    }

    const suitCounts = getSuitCounts(hand)
    const pairSuits = new Set<Suit>(SUITS.filter(s => hasKiralyFelsoPair(hand, s)))

    // Void-creation: prefer emptying a clean 2-card non-trump suit (no asz, no x, no pair)
    const voidableDoubletons = SUITS.filter(suit => {
        if (plannedTrumpSuit && suit === plannedTrumpSuit) return false
        if (suitCounts[suit] !== 2 || pairSuits.has(suit)) return false
        const sc = hand.filter(c => c.suit === suit)
        return sc.every(c => c.rank !== 'asz' && c.rank !== 'x')
    })

    if (voidableDoubletons.length > 0) {
        voidableDoubletons.sort((a, b) => {
            const sumA = hand.filter(c => c.suit === a).reduce((s, c) => s + DROP_RANK_KEEP_SCORE[c.rank], 0)
            const sumB = hand.filter(c => c.suit === b).reduce((s, c) => s + DROP_RANK_KEEP_SCORE[c.rank], 0)
            return sumA - sumB
        })
        const chosenCards = hand.filter(c => c.suit === voidableDoubletons[0])
        return [chosenCards[0].id, chosenCards[1].id]
    }

    // Otherwise prefer singletons (non-trump, non-asz) to create voids, then standard drop
    const pickVoidAware = (pool: Card[]): Card => {
        const counts = getSuitCounts(pool)
        const pairs = new Set<Suit>(SUITS.filter(s => hasKiralyFelsoPair(pool, s)))
        const scored = pool.map(card => {
            let keepScore = DROP_RANK_KEEP_SCORE[card.rank]
            if (pairs.has(card.suit) && (card.rank === 'kiraly' || card.rank === 'felso')) {
                keepScore += 90
            }
            if (plannedTrumpSuit && card.suit === plannedTrumpSuit) {
                keepScore += 120
                if (card.rank === 'vii') keepScore += 150
            }
            if ((!plannedTrumpSuit || card.suit !== plannedTrumpSuit) && counts[card.suit] === 1 && card.rank !== 'asz') {
                keepScore -= 45
            }
            keepScore += counts[card.suit] * 8
            return { card, keepScore }
        })
        scored.sort((a, b) => a.keepScore - b.keepScore || a.card.id.localeCompare(b.card.id))
        return scored[0].card
    }

    const first = pickVoidAware(hand)
    const second = pickVoidAware(hand.filter(c => c.id !== first.id))
    return [first.id, second.id]
}

function evaluateBestBidL2(tenCardHand: Card[], playerId: string): Bid {
    if (isBetliViableL2(tenCardHand)) {
        return createBid({ baseContract: 'betli', player_id: playerId })
    }

    const placeholderParti = createBid({ baseContract: 'parti', player_id: playerId })
    const bestSuit = chooseBotTrump(tenCardHand, placeholderParti)
    const trumpCards = tenCardHand.filter(c => c.suit === bestSuit)
    const trumpCount = trumpCards.length
    const hasTrumpAce = trumpCards.some(c => c.rank === 'asz')
    const hasTrumpTen = trumpCards.some(c => c.rank === 'x')
    const hasTrump7 = trumpCards.some(c => c.rank === 'vii')
    const has40 = hasKiralyFelsoPair(tenCardHand, bestSuit)

    const aces = tenCardHand.filter(c => c.rank === 'asz').length
    const sideAces = aces - (hasTrumpAce ? 1 : 0)
    const hasStrongTrumpControlFor100 = hasTrumpAce || (sideAces >= 2 && (hasTrumpTen || trumpCount >= 5))
    const tens = tenCardHand.filter(c => c.rank === 'x').length
    const otherPairs = SUITS.filter(s => s !== bestSuit && hasKiralyFelsoPair(tenCardHand, s)).length
    const pointsPotential = aces * 10 + tens * 10 + (has40 ? 40 : 0) + otherPairs * 20
    const sureTricks = countSureTricks(tenCardHand, bestSuit)

    if (trumpCount >= 6 && aces >= 3 && tens >= 2) {
        return createBid({ baseContract: 'durchmars', player_id: playerId })
    }

    if (has40 && hasTrump7 && trumpCount >= 5 && pointsPotential >= 70 && hasStrongTrumpControlFor100 && sureTricks >= 5.5) {
        return createBid({ baseContract: '40-100', hasUlti: true, player_id: playerId })
    }

    if (aces === 4 && trumpCount >= 3) {
        return createBid({ baseContract: 'parti', hasNegyAsz: true, player_id: playerId })
    }

    if (hasTrump7 && trumpCount >= 4 && (hasTrumpAce || hasTrumpTen) && sureTricks >= 4.5) {
        return createBid({ baseContract: 'parti', hasUlti: true, player_id: playerId })
    }

    if (has40 && pointsPotential >= 60 && trumpCount >= 4 && hasStrongTrumpControlFor100 && sureTricks >= 5) {
        return createBid({ baseContract: '40-100', player_id: playerId })
    }

    return placeholderParti
}

function evaluateBestBidL3(tenCardHand: Card[], playerId: string): Bid {
    if (isBetliViableL2(tenCardHand)) {
        return createBid({ baseContract: 'betli', player_id: playerId })
    }

    const placeholderParti = createBid({ baseContract: 'parti', player_id: playerId })
    const bestSuit = chooseBotTrump(tenCardHand, placeholderParti)
    const trumpCards = tenCardHand.filter(c => c.suit === bestSuit)
    const trumpCount = trumpCards.length
    const hasTrumpAce = trumpCards.some(c => c.rank === 'asz')
    const hasTrumpTen = trumpCards.some(c => c.rank === 'x')
    const hasTrump7 = trumpCards.some(c => c.rank === 'vii')
    const has40 = hasKiralyFelsoPair(tenCardHand, bestSuit)

    const aces = tenCardHand.filter(c => c.rank === 'asz').length
    const sideAces = aces - (hasTrumpAce ? 1 : 0)
    const hasStrongTrumpControlFor100 = hasTrumpAce || (sideAces >= 2 && (hasTrumpTen || trumpCount >= 5))
    const tens = tenCardHand.filter(c => c.rank === 'x').length
    const otherPairs = SUITS.filter(s => s !== bestSuit && hasKiralyFelsoPair(tenCardHand, s)).length
    const pointsPotential = aces * 10 + tens * 10 + (has40 ? 40 : 0) + otherPairs * 20
    const sureTricks = countSureTricks(tenCardHand, bestSuit)
    const canBePiros = bestSuit === 'piros' && trumpCount >= 5 && hasTrumpAce && (has40 || hasTrump7 || sideAces >= 2)

    if (sureTricks >= 8.5 || (trumpCount >= 5 && aces >= 3 && tens >= 2 && hasTrumpAce)) {
        return createBid({ baseContract: 'durchmars', isPiros: canBePiros, player_id: playerId })
    }

    if (otherPairs >= 1 && trumpCount >= 4 && hasStrongTrumpControlFor100 && pointsPotential >= 70 && sureTricks >= 6) {
        return createBid({ baseContract: '20-100', isPiros: canBePiros, player_id: playerId })
    }

    if (has40 && hasTrump7 && trumpCount >= 4 && hasStrongTrumpControlFor100 && pointsPotential >= 70 && sureTricks >= 5.5) {
        return createBid({ baseContract: '40-100', hasUlti: true, isPiros: canBePiros, player_id: playerId })
    }

    if (aces === 4 && trumpCount >= 3) {
        return createBid({ baseContract: 'parti', hasNegyAsz: true, isPiros: canBePiros, player_id: playerId })
    }

    if (hasTrump7 && trumpCount >= 4 && (hasTrumpAce || hasTrumpTen) && sureTricks >= 4.5) {
        return createBid({ baseContract: 'parti', hasUlti: true, isPiros: canBePiros, player_id: playerId })
    }

    if (has40 && pointsPotential >= 60 && trumpCount >= 4 && hasStrongTrumpControlFor100 && sureTricks >= 5) {
        return createBid({ baseContract: '40-100', isPiros: canBePiros, player_id: playerId })
    }

    if (canBePiros) {
        return createBid({ baseContract: 'parti', isPiros: true, player_id: playerId })
    }

    return placeholderParti
}

function scoreKeptHandL3(keptHand: Card[], dropped: Card[], bid: Bid): number {
    const norm = normalizeBid(bid)
    if (norm.baseContract === 'betli' || norm.baseContract === 'rebetli' || norm.baseContract === 'teritett_betli') {
        const lowCards = keptHand.filter(c => getCardPower(c, true) <= 3).length
        const counts = getSuitCounts(keptHand)
        const voids = SUITS.filter(s => counts[s] === 0).length
        return bid.baseValue * 20 + lowCards * 12 + voids * 10
    }

    const trumpSuit = chooseBotTrump(keptHand, bid)
    const counts = getSuitCounts(keptHand)
    const trumpCount = counts[trumpSuit]
    const voids = SUITS.filter(s => s !== trumpSuit && counts[s] === 0).length
    const singletons = SUITS.filter(s => s !== trumpSuit && counts[s] === 1).length
    const sureTricks = countSureTricks(keptHand, trumpSuit)
    const talonPenalty = dropped.reduce((sum, c) => sum + (c.rank === 'asz' ? 25 : c.rank === 'x' ? 16 : 0), 0)
    const ultiBonus = norm.hasUlti ? trumpCount * 5 : 0

    return (
        bid.baseValue * 12 +
        sureTricks * 14 +
        trumpCount * 8 +
        voids * 18 +
        singletons * 6 +
        ultiBonus -
        talonPenalty
    )
}

function chooseBestDropAndBidL3(
    twelveCardHand: Card[],
    playerId: string,
    minBidToBeat: Bid | null
): { droppedCards: [string, string]; bid: Bid | null } {
    let bestDrop: [string, string] = [twelveCardHand[0].id, twelveCardHand[1].id]
    let bestBid: Bid | null = null
    let bestScore = -Infinity

    for (let i = 0; i < twelveCardHand.length; i++) {
        for (let j = i + 1; j < twelveCardHand.length; j++) {
            const d1 = twelveCardHand[i]
            const d2 = twelveCardHand[j]
            const kept = twelveCardHand.filter((_, idx) => idx !== i && idx !== j)
            const candidateBid = evaluateBestBidL3(kept, playerId)

            if (minBidToBeat && (!isValidNextBid(minBidToBeat, candidateBid) || candidateBid.baseValue <= minBidToBeat.baseValue)) {
                continue
            }

            const score = scoreKeptHandL3(kept, [d1, d2], candidateBid)
            if (score > bestScore) {
                bestScore = score
                bestDrop = [d1.id, d2.id]
                bestBid = candidateBid
            }
        }
    }

    return { droppedCards: bestDrop, bid: bestBid }
}

/**
 * Chooses the bot's bidding action for a given BotLevel (L1, L2, L3).
 */
export function chooseBotBidByLevel(level: BotLevel, params: ChooseBotBidParams): ChooseBotBidResult {
    const { playerId, hand, talon, currentHighestBid, isFirstBidder } = params

    if (level === 'L3') {
        if (isFirstBidder) {
            const { droppedCards, bid } = chooseBestDropAndBidL3(hand, playerId, null)
            let finalBid = bid ?? evaluateBestBidL3(hand.slice(0, 10), playerId)
            if (currentHighestBid && !isValidNextBid(currentHighestBid, finalBid)) {
                const fallback = findLowestValidOverbid(currentHighestBid, playerId)
                if (fallback) finalBid = fallback
            }
            return { action: 'place_bid', bid: finalBid, droppedCards }
        }

        if (!currentHighestBid) {
            return { action: 'place_bid', bid: evaluateBestBidL3(hand, playerId) }
        }

        if (talon && talon.length === 2) {
            const combined = [...hand, ...talon]
            const { droppedCards, bid } = chooseBestDropAndBidL3(combined, playerId, currentHighestBid)
            if (bid) {
                return { action: 'take_talon', bid, droppedCards }
            }
            return { action: 'pass' }
        }

        const candidateBid = evaluateBestBidL3(hand, playerId)
        if (candidateBid.baseValue > currentHighestBid.baseValue && isValidNextBid(currentHighestBid, candidateBid)) {
            return { action: 'take_talon', bid: candidateBid }
        }
        return { action: 'pass' }
    }

    const dropFn = level === 'L2' ? chooseBotDropCardsL2 : chooseBotDropCards
    const evalFn = level === 'L2' ? evaluateBestBidL2 : evaluateBestBidForHand

    if (isFirstBidder) {
        const plannedTrump = level === 'L2' ? chooseBotTrump(hand, createBid({ baseContract: 'parti', player_id: playerId })) : undefined
        const droppedCards = dropFn(hand, plannedTrump)
        const droppedSet = new Set(droppedCards)
        const keptHand = hand.filter(c => !droppedSet.has(c.id))

        let bid = evalFn(keptHand, playerId)
        if (currentHighestBid && !isValidNextBid(currentHighestBid, bid)) {
            const fallback = findLowestValidOverbid(currentHighestBid, playerId)
            if (fallback) bid = fallback
        }

        return {
            action: 'place_bid',
            bid,
            droppedCards,
        }
    }

    if (!currentHighestBid) {
        const bid = evalFn(hand, playerId)
        return { action: 'place_bid', bid }
    }

    if (talon && talon.length === 2) {
        const combined = [...hand, ...talon]
        const plannedTrump = level === 'L2' ? chooseBotTrump(combined, createBid({ baseContract: 'parti', player_id: playerId })) : undefined
        const droppedCards = dropFn(combined, plannedTrump)
        const droppedSet = new Set(droppedCards)
        const keptHand = combined.filter(c => !droppedSet.has(c.id))
        const candidateBid = evalFn(keptHand, playerId)

        if (
            candidateBid.baseValue > currentHighestBid.baseValue &&
            isValidNextBid(currentHighestBid, candidateBid)
        ) {
            return {
                action: 'take_talon',
                bid: candidateBid,
                droppedCards,
            }
        }
        return { action: 'pass' }
    }

    const candidateBid = evalFn(hand, playerId)
    if (
        candidateBid.baseValue > currentHighestBid.baseValue &&
        isValidNextBid(currentHighestBid, candidateBid)
    ) {
        return {
            action: 'take_talon',
            bid: candidateBid,
        }
    }

    return { action: 'pass' }
}

/**
 * Chooses the bot's bidding action (defaults to L1 for backward compatibility).
 * First bidder (12 cards) never passes and always drops 2 cards + places a valid bid.
 * Subsequent bidders evaluate taking the talon to outbid currentHighestBid.
 */
export function chooseBotBid(params: ChooseBotBidParams): ChooseBotBidResult {
    return chooseBotBidByLevel('L1', params)
}

/**
 * Chooses the bot's bidding action for a given BotVersion ('v01' | 'v02') and BotLevel.
 * - v01: Uses original conservative L1-style bidding for all levels.
 * - v02: Uses level-specific bidding (L1, L2, L3).
 */
export function chooseBotBidByVersion(
    version: BotVersion,
    level: BotLevel,
    params: ChooseBotBidParams
): ChooseBotBidResult {
    if (version === 'v01') {
        return chooseBotBid(params)
    }
    return chooseBotBidByLevel(level, params)
}

function isVeryStrongDefenderHand(hand: Card[], trumpSuit: Suit | null, isNoTrump: boolean): boolean {
    if (isNoTrump) {
        const highCards = hand.filter(c => getCardPower(c, true) >= 7).length
        return highCards >= 3
    }

    const trumps = trumpSuit ? hand.filter(c => c.suit === trumpSuit) : []
    const hasHighTrump = trumps.some(c => c.rank === 'asz' || c.rank === 'x')
    const acesAndTens = hand.filter(c => c.rank === 'asz' || c.rank === 'x').length
    return (trumps.length >= 3 && hasHighTrump && acesAndTens >= 2) || acesAndTens >= 4
}

function isVeryStrongBidderHand(hand: Card[], trumpSuit: Suit | null, isNoTrump: boolean): boolean {
    if (isNoTrump) {
        return isBetliViable(hand)
    }

    const trumps = trumpSuit ? hand.filter(c => c.suit === trumpSuit) : []
    const aces = hand.filter(c => c.rank === 'asz').length
    return trumps.length >= 4 && aces >= 2
}

function shouldDefenderDoubleComponent(
    component: string,
    hand: Card[],
    trumpSuit: Suit | null,
    isNoTrump: boolean,
    normalized: ReturnType<typeof normalizeBid>
): boolean {
    if (component === 'ulti') {
        if (isNoTrump || !normalized.hasUlti || !trumpSuit) return false
        const trumps = hand.filter(c => c.suit === trumpSuit)
        const hasTrumpSeven = trumps.some(c => c.rank === 'vii')
        const hasTrumpAceOrTen = trumps.some(c => c.rank === 'asz' || c.rank === 'x')
        return hasTrumpSeven || trumps.length >= 4 || (trumps.length >= 3 && hasTrumpAceOrTen)
    }

    if (component === 'negy_asz') {
        const aces = hand.filter(c => c.rank === 'asz').length
        return aces >= 1
    }

    if (component === '40-100') {
        if (trumpSuit) {
            const holdsFortyBlocker = hand.some(
                c => c.suit === trumpSuit && (c.rank === 'kiraly' || c.rank === 'felso')
            )
            if (holdsFortyBlocker) return true
        }
        return isVeryStrongDefenderHand(hand, trumpSuit, isNoTrump)
    }

    if (
        component === 'durchmars' ||
        component === 'teritett_durchmars' ||
        component === 'szinnelkuli_durchmars' ||
        component === 'redurchmars' ||
        component === 'szinnelkuli_teritett_durchmars'
    ) {
        const hasTrumpAce = !isNoTrump && trumpSuit !== null && hand.some(c => c.suit === trumpSuit && c.rank === 'asz')
        const hasAnyAce = isNoTrump && hand.some(c => c.rank === 'asz')
        return hasTrumpAce || hasAnyAce || isVeryStrongDefenderHand(hand, trumpSuit, isNoTrump)
    }

    return isVeryStrongDefenderHand(hand, trumpSuit, isNoTrump)
}

function shouldBidderRedoubleComponent(
    component: string,
    hand: Card[],
    trumpSuit: Suit | null,
    isNoTrump: boolean,
    normalized: ReturnType<typeof normalizeBid>
): boolean {
    if (component === 'ulti') {
        if (isNoTrump || !normalized.hasUlti || !trumpSuit) return false
        const trumps = hand.filter(c => c.suit === trumpSuit)
        const hasTrumpSeven = trumps.some(c => c.rank === 'vii')
        const topTrumps = trumps.filter(c => c.rank === 'asz' || c.rank === 'x' || c.rank === 'kiraly').length
        return hasTrumpSeven && trumps.length >= 4 && topTrumps >= 2
    }

    if (component === 'negy_asz') {
        return hand.filter(c => c.rank === 'asz').length === 4
    }

    return isVeryStrongBidderHand(hand, trumpSuit, isNoTrump)
}

/**
 * Chooses an announcement (20/40), a per-component double (Kontra/Rekontra), or pass.
 */
export function chooseBotAnnounce(params: {
    playerId: string
    hand: Card[]
    trumpSuit: Suit | null
    currentBid: Bid
    existingAnnouncements: { player_id: string; suit: Suit; type: '20' | '40' }[]
    doubles: { player_id: string; type: string; component?: string }[]
    isBidder: boolean
}):
    | { action: 'announce_20_40'; suit: Suit; type: '20' | '40' }
    | { action: 'double'; component: string }
    | { action: 'pass' } {
    const { hand, trumpSuit, currentBid, existingAnnouncements, doubles, isBidder } = params
    const normalized = normalizeBid(currentBid)
    const isNoTrump = normalized.baseContract === 'pass' || isNoTrumpContract(normalized.baseContract)

    if (!isNoTrump) {
        const unannouncedPairs: { suit: Suit; type: '20' | '40' }[] = []
        for (const suit of SUITS) {
            if (!hasKiralyFelsoPair(hand, suit)) continue
            const alreadyAnnounced = existingAnnouncements.some(a => a.suit === suit)
            if (alreadyAnnounced) continue
            unannouncedPairs.push({
                suit,
                type: suit === trumpSuit ? '40' : '20',
            })
        }

        if (unannouncedPairs.length > 0) {
            const forty = unannouncedPairs.find(p => p.type === '40')
            const chosen = forty ?? unannouncedPairs[0]
            return {
                action: 'announce_20_40',
                suit: chosen.suit,
                type: chosen.type,
            }
        }
    }

    const components = getContractComponents(currentBid)
    if (components.length === 0) {
        return { action: 'pass' }
    }

    if (!isBidder) {
        const eligible = components.filter(c => !hasComponentKontra(doubles, c))
        const targets = eligible.filter(c =>
            shouldDefenderDoubleComponent(c, hand, trumpSuit, isNoTrump, normalized)
        )
        if (targets.length > 0) {
            if (targets.length === eligible.length && eligible.length > 1) {
                return { action: 'double', component: 'all' }
            }
            return { action: 'double', component: targets[0] }
        }
    } else {
        const eligible = components.filter(
            c => hasComponentKontra(doubles, c) && !hasComponentRekontra(doubles, c)
        )
        const targets = eligible.filter(c =>
            shouldBidderRedoubleComponent(c, hand, trumpSuit, isNoTrump, normalized)
        )
        if (targets.length > 0) {
            if (targets.length === eligible.length && eligible.length > 1) {
                return { action: 'double', component: 'all' }
            }
            return { action: 'double', component: targets[0] }
        }
    }

    return { action: 'pass' }
}

function sortCardsByPowerAsc(cards: Card[], isNoTrump: boolean): Card[] {
    return [...cards].sort((a, b) => {
        if (a.value !== b.value) return a.value - b.value
        const powerDiff = getCardPower(a, isNoTrump) - getCardPower(b, isNoTrump)
        if (powerDiff !== 0) return powerDiff
        return a.id.localeCompare(b.id)
    })
}

function sortCardsByPowerDesc(cards: Card[], isNoTrump: boolean): Card[] {
    return [...cards].sort((a, b) => {
        const powerDiff = getCardPower(b, isNoTrump) - getCardPower(a, isNoTrump)
        if (powerDiff !== 0) return powerDiff
        if (b.value !== a.value) return b.value - a.value
        return a.id.localeCompare(b.id)
    })
}

function filterOutSavedTrumpSeven(
    cards: Card[],
    trumpSuit: Suit | null,
    saveTrumpSeven: boolean
): Card[] {
    if (!saveTrumpSeven || !trumpSuit || cards.length <= 1) return cards
    const filtered = cards.filter(c => !(c.suit === trumpSuit && c.rank === 'vii'))
    return filtered.length > 0 ? filtered : cards
}

export interface PlayedHistoryAnalysis {
    playedCardIds: Set<string>
    voidPlayersBySuit: Map<Suit, Set<string>>
    isBossCard: (card: Card, trumpSuit: Suit | null, isNoTrump: boolean) => boolean
}

/**
 * Analyzes completed tricks, current trick cards, and the bot's hand to track:
 * - all played card IDs
 * - players known to be void in each suit (including trump voids when discarding non-trump)
 * - whether a card is currently a boss card in its suit
 */
export function analyzePlayedHistory(
    tricksWon: { winner: string; cards: TrickCard[] }[] = [],
    trickCards: TrickCard[] = [],
    myHand: Card[] = [],
    playedCards: Card[] = [],
    trumpSuit: Suit | null = null,
    isNoTrump: boolean = trumpSuit === null
): PlayedHistoryAnalysis {
    const playedCardIds = new Set<string>()
    for (const c of playedCards) playedCardIds.add(c.id)
    for (const trick of tricksWon) {
        for (const tc of trick.cards) playedCardIds.add(tc.card.id)
    }
    for (const tc of trickCards) playedCardIds.add(tc.card.id)

    const myHandIds = new Set<string>(myHand.map(c => c.id))
    const voidPlayersBySuit = new Map<Suit, Set<string>>()
    for (const suit of SUITS) {
        voidPlayersBySuit.set(suit, new Set<string>())
    }

    const effectiveNoTrump = isNoTrump || trumpSuit === null
    const recordVoids = (cards: TrickCard[]) => {
        if (cards.length < 2) return
        const leadSuit = cards[0].card.suit
        for (let i = 1; i < cards.length; i++) {
            const tc = cards[i]
            if (tc.card.suit !== leadSuit) {
                voidPlayersBySuit.get(leadSuit)!.add(tc.player_id)
                if (!effectiveNoTrump && trumpSuit && leadSuit !== trumpSuit && tc.card.suit !== trumpSuit) {
                    voidPlayersBySuit.get(trumpSuit)!.add(tc.player_id)
                }
            }
        }
    }

    for (const trick of tricksWon) {
        recordVoids(trick.cards)
    }
    recordVoids(trickCards)

    const isBossCard = (card: Card, tSuit: Suit | null, noTrump: boolean): boolean => {
        const effNoTrump = noTrump || tSuit === null
        const power = getCardPower(card, effNoTrump)
        for (const other of SUIT_CARDS[card.suit]) {
            if (
                getCardPower(other, effNoTrump) > power &&
                !playedCardIds.has(other.id) &&
                !myHandIds.has(other.id)
            ) {
                return false
            }
        }
        return true
    }

    return { playedCardIds, voidPlayersBySuit, isBossCard }
}

export interface ChooseBotCardParams {
    hand: Card[]
    leadCard: Card | null
    trickCards: TrickCard[]
    trumpSuit: Suit | null
    currentBid: Bid
    isBidder: boolean
    playedCards?: Card[]
    tricksWon?: { winner: string; cards: TrickCard[] }[]
}

/**
 * Chooses a guaranteed-legal Card from hand using Ulti heuristics (L1).
 */
export function chooseBotCard(params: ChooseBotCardParams): Card {
    const { hand, leadCard, trickCards, trumpSuit, currentBid, isBidder, playedCards = [] } = params
    if (hand.length === 0) {
        throw new Error('Bot hand is empty.')
    }

    const normalized = normalizeBid(currentBid)
    const isNoTrump = isNoTrumpContract(normalized.baseContract) || trumpSuit === null
    const rawTrickCards = trickCards.map(tc => tc.card)

    const legalCards = hand.filter(
        card => validatePlay(card, hand, leadCard, rawTrickCards, trumpSuit, isNoTrump).isValid
    )
    const candidates = legalCards.length > 0 ? legalCards : hand

    if (candidates.length === 1) {
        return candidates[0]
    }

    const isBetli =
        normalized.baseContract === 'betli' ||
        normalized.baseContract === 'rebetli' ||
        normalized.baseContract === 'teritett_betli'

    if (isBetli) {
        return sortCardsByPowerAsc(candidates, true)[0]
    }

    const isDurchmars =
        normalized.baseContract === 'durchmars' ||
        normalized.baseContract === 'teritett_durchmars' ||
        normalized.baseContract === 'szinnelkuli_durchmars' ||
        normalized.baseContract === 'redurchmars' ||
        normalized.baseContract === 'szinnelkuli_teritett_durchmars'

    const saveTrumpSeven = Boolean(isBidder && normalized.hasUlti && hand.length > 1)
    const pool = filterOutSavedTrumpSeven(candidates, trumpSuit, saveTrumpSeven)

    if (isDurchmars && isBidder) {
        if (!leadCard) {
            const trumpHigh = trumpSuit
                ? sortCardsByPowerDesc(pool.filter(c => c.suit === trumpSuit), isNoTrump)
                : []
            if (trumpHigh.length > 0) return trumpHigh[0]
        }
        return sortCardsByPowerDesc(pool, isNoTrump)[0]
    }

    // Adujáték / general play
    if (!leadCard) {
        const trumpAcePlayed = trumpSuit
            ? playedCards.some(c => c.suit === trumpSuit && c.rank === 'asz')
            : false
        const hasTrumpAceInHand = trumpSuit
            ? hand.some(c => c.suit === trumpSuit && c.rank === 'asz')
            : false
        const canLeadTrumpTen = trumpAcePlayed || hasTrumpAceInHand

        const safeLeadPool =
            !canLeadTrumpTen && trumpSuit
                ? (() => {
                      const withoutTrumpTen = pool.filter(
                          c => !(c.suit === trumpSuit && c.rank === 'x')
                      )
                      return withoutTrumpTen.length > 0 ? withoutTrumpTen : pool
                  })()
                : pool

        // Defend against Parti + Ulti: lead high trumps or attack short suits
        if (!isBidder && normalized.hasUlti && trumpSuit) {
            const highTrumps = safeLeadPool.filter(
                c =>
                    c.suit === trumpSuit &&
                    (c.rank === 'asz' ||
                        (c.rank === 'x' && canLeadTrumpTen) ||
                        c.rank === 'kiraly' ||
                        c.rank === 'felso')
            )
            if (highTrumps.length > 0) {
                return sortCardsByPowerDesc(highTrumps, isNoTrump)[0]
            }

            const suitCounts = getSuitCounts(safeLeadPool)
            const shortNonTrumpCards = safeLeadPool.filter(
                c => c.suit !== trumpSuit && suitCounts[c.suit] <= 2
            )
            if (shortNonTrumpCards.length > 0) {
                return sortCardsByPowerAsc(shortNonTrumpCards, isNoTrump)[0]
            }
        }

        // Leading: prefer non-trump Aces first
        const nonTrumpAces = safeLeadPool.filter(c => c.rank === 'asz' && c.suit !== trumpSuit)
        if (nonTrumpAces.length > 0) {
            return nonTrumpAces[0]
        }

        // If bidder has strong trumps (Ace, or Ten when Ace is accounted for), draw trumps
        if (isBidder && trumpSuit) {
            const strongTrumps = safeLeadPool.filter(
                c => c.suit === trumpSuit && (c.rank === 'asz' || (c.rank === 'x' && canLeadTrumpTen))
            )
            if (strongTrumps.length > 0) {
                return sortCardsByPowerDesc(strongTrumps, isNoTrump)[0]
            }
        }

        // Otherwise lead lowest-value non-trump card if available, or lowest overall
        const nonTrumpLow = sortCardsByPowerAsc(
            safeLeadPool.filter(c => c.suit !== trumpSuit),
            isNoTrump
        )
        if (nonTrumpLow.length > 0) {
            return nonTrumpLow[0]
        }

        return sortCardsByPowerAsc(safeLeadPool, isNoTrump)[0]
    }

    // Following: check which legal cards currently win the trick
    const winningCards = candidates.filter(card => {
        const simulated: TrickCard[] = [...trickCards, { player_id: 'bot_eval', card }]
        const winner = resolveTrickWinner(simulated, trumpSuit, isNoTrump)
        return winner?.player_id === 'bot_eval'
    })

    const losingCards = candidates.filter(c => !winningCards.some(w => w.id === c.id))
    const trickPoints = trickCards.reduce((sum, tc) => sum + tc.card.value, 0)

    if (winningCards.length > 0) {
        const winPool = filterOutSavedTrumpSeven(winningCards, trumpSuit, saveTrumpSeven)
        if (trickPoints >= 10 || trickCards.length === 2 || losingCards.length === 0) {
            if (trickCards.length === 1 && trickPoints >= 10) {
                return sortCardsByPowerDesc(winPool, isNoTrump)[0]
            }
            return sortCardsByPowerAsc(winPool, isNoTrump)[0]
        }
    }

    const dumpPool = filterOutSavedTrumpSeven(
        losingCards.length > 0 ? losingCards : candidates,
        trumpSuit,
        saveTrumpSeven
    )
    return sortCardsByPowerAsc(dumpPool, isNoTrump)[0]
}

function getLegalCardsForState(
    hand: Card[],
    leadCard: Card | null,
    rawTrickCards: Card[],
    trumpSuit: Suit | null,
    isNoTrump: boolean
): Card[] {
    const legal = hand.filter(
        card => validatePlay(card, hand, leadCard, rawTrickCards, trumpSuit, isNoTrump).isValid
    )
    return legal.length > 0 ? legal : hand
}

function createBotRng(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let t = Math.imul(state ^ (state >>> 15), 1 | state)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

function hashStateSeed(hand: Card[], trickCards: TrickCard[], playedCards: Card[]): number {
    let h = 2166136261
    for (const c of hand) {
        for (let i = 0; i < c.id.length; i++) {
            h = Math.imul(h ^ c.id.charCodeAt(i), 16777619)
        }
    }
    for (const tc of trickCards) {
        h = Math.imul(h ^ tc.card.id.charCodeAt(0), 16777619)
    }
    h = Math.imul(h ^ playedCards.length, 16777619)
    return h >>> 0
}

function chooseBotCardHeuristicV2(
    params: ChooseBotCardParams,
    analysis?: PlayedHistoryAnalysis
): Card {
    const {
        hand,
        leadCard,
        trickCards,
        trumpSuit,
        currentBid,
        isBidder,
        playedCards = [],
        tricksWon = [],
    } = params
    if (hand.length === 0) {
        throw new Error('Bot hand is empty.')
    }

    const normalized = normalizeBid(currentBid)
    const isNoTrump = isNoTrumpContract(normalized.baseContract) || trumpSuit === null
    const rawTrickCards = trickCards.map(tc => tc.card)

    const candidates = getLegalCardsForState(hand, leadCard, rawTrickCards, trumpSuit, isNoTrump)
    if (candidates.length === 1) {
        return candidates[0]
    }

    const isBetli =
        normalized.baseContract === 'betli' ||
        normalized.baseContract === 'rebetli' ||
        normalized.baseContract === 'teritett_betli'

    if (isBetli) {
        return sortCardsByPowerAsc(candidates, true)[0]
    }

    const history =
        analysis ?? analyzePlayedHistory(tricksWon, trickCards, hand, playedCards, trumpSuit, isNoTrump)

    const isDurchmars =
        normalized.baseContract === 'durchmars' ||
        normalized.baseContract === 'teritett_durchmars' ||
        normalized.baseContract === 'szinnelkuli_durchmars' ||
        normalized.baseContract === 'redurchmars' ||
        normalized.baseContract === 'szinnelkuli_teritett_durchmars'

    const saveTrumpSeven = Boolean(isBidder && normalized.hasUlti && hand.length > 1)
    const pool = filterOutSavedTrumpSeven(candidates, trumpSuit, saveTrumpSeven)

    // Ulti defense: preserve a higher trump (> vii) for trick 10 if defender has <= 2 trumps
    const preserveHighTrumpForUlti = (cards: Card[]): Card[] => {
        if (isBidder || !normalized.hasUlti || !trumpSuit || hand.length <= 1 || cards.length <= 1) {
            return cards
        }
        const highTrumpsInHand = hand.filter(c => c.suit === trumpSuit && getCardPower(c, isNoTrump) > 1)
        if (highTrumpsInHand.length === 0) return cards
        const highestTrump = sortCardsByPowerDesc(highTrumpsInHand, isNoTrump)[0]
        const withoutHighest = cards.filter(c => c.id !== highestTrump.id)
        return withoutHighest.length > 0 ? withoutHighest : cards
    }

    if (isDurchmars && isBidder) {
        if (!leadCard) {
            const trumpHigh = trumpSuit
                ? sortCardsByPowerDesc(pool.filter(c => c.suit === trumpSuit), isNoTrump)
                : []
            if (trumpHigh.length > 0) return trumpHigh[0]
        }
        return sortCardsByPowerDesc(pool, isNoTrump)[0]
    }

    // Leading
    if (!leadCard) {
        const trumpVoids = trumpSuit ? history.voidPlayersBySuit.get(trumpSuit) : undefined
        const opponentTrumpVoidCount = trumpVoids
            ? Array.from(trumpVoids).filter(pid => !isBidder || pid !== currentBid.player_id).length
            : 0
        const allOpponentsTrumpVoid = !isNoTrump && trumpSuit !== null && opponentTrumpVoidCount >= 2

        const leadPool = preserveHighTrumpForUlti(pool)

        // Check if leading a non-trump boss card is safe (no opponent known void in that suit, or all void in trump)
        const nonTrumpBosses = leadPool.filter(c => {
            if (c.suit === trumpSuit) return false
            if (!history.isBossCard(c, trumpSuit, isNoTrump)) return false
            const suitVoids = history.voidPlayersBySuit.get(c.suit)
            const hasSuitVoid = suitVoids ? suitVoids.size > 0 : false
            return !hasSuitVoid || allOpponentsTrumpVoid
        })

        if (nonTrumpBosses.length > 0) {
            // Prefer Ten if Ten is already boss (so we don't waste an Ace unnecessarily)
            const bossTens = nonTrumpBosses.filter(c => c.rank === 'x')
            if (bossTens.length > 0) return bossTens[0]
            return sortCardsByPowerDesc(nonTrumpBosses, isNoTrump)[0]
        }

        // Defend against Parti + Ulti: attack short suits or draw trumps if holding multiple high trumps
        if (!isBidder && normalized.hasUlti && trumpSuit) {
            const highTrumps = leadPool.filter(
                c => c.suit === trumpSuit && history.isBossCard(c, trumpSuit, isNoTrump)
            )
            if (highTrumps.length > 0) {
                return highTrumps[0]
            }
            const suitCounts = getSuitCounts(leadPool)
            const shortNonTrump = leadPool.filter(c => c.suit !== trumpSuit && suitCounts[c.suit] <= 2 && c.value === 0)
            if (shortNonTrump.length > 0) {
                return sortCardsByPowerAsc(shortNonTrump, isNoTrump)[0]
            }
        }

        // Bidder draws trumps with boss trumps
        if (isBidder && trumpSuit) {
            const bossTrumps = leadPool.filter(
                c => c.suit === trumpSuit && history.isBossCard(c, trumpSuit, isNoTrump)
            )
            if (bossTrumps.length > 0) {
                return sortCardsByPowerAsc(bossTrumps, isNoTrump)[0]
            }
        }

        // Avoid leading high non-trump (asz/x/kiraly) into a suit where someone is void (unless trump-void)
        const safeNonTrumpLow = sortCardsByPowerAsc(
            leadPool.filter(c => {
                if (c.suit === trumpSuit) return false
                const suitVoids = history.voidPlayersBySuit.get(c.suit)
                if (suitVoids && suitVoids.size > 0 && !allOpponentsTrumpVoid && c.value >= 10) {
                    return false
                }
                return true
            }),
            isNoTrump
        )
        if (safeNonTrumpLow.length > 0) {
            return safeNonTrumpLow[0]
        }

        return sortCardsByPowerAsc(leadPool, isNoTrump)[0]
    }

    // Following
    const currentWinner = resolveTrickWinner(trickCards, trumpSuit, isNoTrump)
    const trickPoints = trickCards.reduce((sum, tc) => sum + tc.card.value, 0)

    // Defender Cooperation ("Kenés"): smear asz or x when partner defender is winning and declarer cannot beat it
    if (!isBidder && !isDurchmars && currentWinner && currentBid.player_id) {
        const partnerWinning = currentWinner.player_id !== currentBid.player_id
        const declarerCannotBeat =
            trickCards.length === 2 ||
            history.isBossCard(currentWinner.card, trumpSuit, isNoTrump)

        if (partnerWinning && declarerCannotBeat) {
            const smearCandidates = candidates.filter(
                c => (c.rank === 'x' || c.rank === 'asz') && !(c.suit === trumpSuit && normalized.hasUlti && hand.length > 1)
            )
            if (smearCandidates.length > 0) {
                // Prefer non-trump X, then non-trump Asz, then trump X/Asz
                smearCandidates.sort((a, b) => {
                    const aTrump = a.suit === trumpSuit ? 1 : 0
                    const bTrump = b.suit === trumpSuit ? 1 : 0
                    if (aTrump !== bTrump) return aTrump - bTrump
                    const aRank = a.rank === 'x' ? 0 : 1
                    const bRank = b.rank === 'x' ? 0 : 1
                    return aRank - bRank || a.id.localeCompare(b.id)
                })
                return smearCandidates[0]
            }
        }
    }

    const winningCards = candidates.filter(card => {
        const simulated: TrickCard[] = [...trickCards, { player_id: 'bot_eval', card }]
        const winner = resolveTrickWinner(simulated, trumpSuit, isNoTrump)
        return winner?.player_id === 'bot_eval'
    })
    const losingCards = candidates.filter(c => !winningCards.some(w => w.id === c.id))

    if (winningCards.length > 0) {
        const winPool = filterOutSavedTrumpSeven(winningCards, trumpSuit, saveTrumpSeven)
        if (trickPoints >= 10 || trickCards.length === 2 || losingCards.length === 0) {
            if (trickCards.length === 1 && trickPoints >= 10) {
                // Don't waste an Ace if a lower card is already boss!
                const bossWinners = winPool.filter(c => history.isBossCard(c, trumpSuit, isNoTrump))
                if (bossWinners.length > 0) {
                    return sortCardsByPowerAsc(bossWinners, isNoTrump)[0]
                }
                return sortCardsByPowerDesc(winPool, isNoTrump)[0]
            }
            return sortCardsByPowerAsc(winPool, isNoTrump)[0]
        }
    }

    const dumpPool = preserveHighTrumpForUlti(
        filterOutSavedTrumpSeven(
            losingCards.length > 0 ? losingCards : candidates,
            trumpSuit,
            saveTrumpSeven
        )
    )
    return sortCardsByPowerAsc(dumpPool, isNoTrump)[0]
}

function determinizeOtherHands(
    hand: Card[],
    trickCards: TrickCard[],
    playedCards: Card[],
    rng: () => number,
    voidPlayersBySuit?: Map<Suit, Set<string>>,
    seat1Id?: string,
    seat2Id?: string
): [Card[], Card[]] {
    const knownIds = new Set<string>()
    for (const c of hand) knownIds.add(c.id)
    for (const c of playedCards) knownIds.add(c.id)
    for (const tc of trickCards) knownIds.add(tc.card.id)

    const unknown = FULL_DECK.filter(c => !knownIds.has(c.id))
    for (let i = unknown.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        ;[unknown[i], unknown[j]] = [unknown[j], unknown[i]]
    }

    const h = hand.length
    const t = trickCards.length
    const seat1Count = t === 2 ? Math.max(0, h - 1) : h
    const seat2Count = t >= 1 ? Math.max(0, h - 1) : h

    if (!voidPlayersBySuit || (!seat1Id && !seat2Id)) {
        return [
            unknown.slice(0, seat1Count),
            unknown.slice(seat1Count, seat1Count + seat2Count),
        ]
    }

    const seat1Hand: Card[] = []
    const seat2Hand: Card[] = []
    const leftover: Card[] = []

    for (const card of unknown) {
        const s1Void = seat1Id ? Boolean(voidPlayersBySuit.get(card.suit)?.has(seat1Id)) : false
        const s2Void = seat2Id ? Boolean(voidPlayersBySuit.get(card.suit)?.has(seat2Id)) : false
        const s1Needs = seat1Hand.length < seat1Count
        const s2Needs = seat2Hand.length < seat2Count

        if (s1Needs && !s1Void && (s2Void || !s2Needs || rng() < 0.5)) {
            seat1Hand.push(card)
        } else if (s2Needs && !s2Void) {
            seat2Hand.push(card)
        } else {
            leftover.push(card)
        }
    }

    for (const card of leftover) {
        if (seat1Hand.length < seat1Count) {
            seat1Hand.push(card)
        } else if (seat2Hand.length < seat2Count) {
            seat2Hand.push(card)
        }
    }

    return [seat1Hand, seat2Hand]
}

function getCardPoints(card: Card): number {
    return card.rank === 'asz' || card.rank === 'x' ? 10 : 0
}

function simulateRestOfHand(
    candidate: Card,
    hands: [Card[], Card[], Card[]],
    trickCards: TrickCard[],
    playedCards: Card[],
    trumpSuit: Suit | null,
    currentBid: Bid,
    isBidder: boolean,
    isNoTrump: boolean
): number {
    const normalized = normalizeBid(currentBid)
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

    const simHands: [Card[], Card[], Card[]] = [
        hands[0].filter(c => c.id !== candidate.id),
        [...hands[1]],
        [...hands[2]],
    ]
    const simPlayed = [...playedCards, candidate]
    const currentTrick: TrickCard[] = [...trickCards, { player_id: 's0', card: candidate }]
    const bidderSeat = isBidder ? 0 : 1
    let botSidePoints = 0
    let bidderTricksWon = 0
    let defendersTricksWon = 0
    let lastTrickWinnerSeat = 0
    let lastTrickBidderPlayedTrump7 = false

    const isBotSide = (seat: number) => (isBidder ? seat === 0 : seat !== 1)

    // Finish current trick
    let nextSeat = 1
    while (currentTrick.length < 3) {
        const seatHand = simHands[nextSeat]
        if (seatHand.length === 0) break
        const leadCard = currentTrick[0]?.card ?? null
        const chosen = chooseBotCard({
            hand: seatHand,
            leadCard,
            trickCards: currentTrick,
            trumpSuit,
            currentBid,
            isBidder: nextSeat === bidderSeat,
            playedCards: simPlayed,
        })
        simHands[nextSeat] = seatHand.filter(c => c.id !== chosen.id)
        simPlayed.push(chosen)
        currentTrick.push({ player_id: `s${nextSeat}`, card: chosen })
        nextSeat = (nextSeat + 1) % 3
    }

    const firstWinner = resolveTrickWinner(currentTrick, trumpSuit, isNoTrump)
    let leadSeat = firstWinner ? Number(firstWinner.player_id.slice(1)) : 0
    if (leadSeat === bidderSeat) bidderTricksWon++
    else defendersTricksWon++

    const isLastTrickNow = simHands[0].length === 0
    if (isLastTrickNow) {
        lastTrickWinnerSeat = leadSeat
        lastTrickBidderPlayedTrump7 = Boolean(
            trumpSuit && currentTrick.some(tc => Number(tc.player_id.slice(1)) === bidderSeat && tc.card.suit === trumpSuit && tc.card.rank === 'vii')
        )
    }
    const firstTrickPts =
        currentTrick.reduce((sum, tc) => sum + getCardPoints(tc.card), 0) + (isLastTrickNow ? 10 : 0)
    if (isBotSide(leadSeat)) botSidePoints += firstTrickPts

    // Play remaining tricks
    while (simHands[0].length > 0) {
        const trick: TrickCard[] = []
        let leadCard: Card | null = null
        for (let offset = 0; offset < 3; offset++) {
            const seat = (leadSeat + offset) % 3
            const seatHand = simHands[seat]
            if (seatHand.length === 0) continue
            const chosen = chooseBotCard({
                hand: seatHand,
                leadCard,
                trickCards: trick,
                trumpSuit,
                currentBid,
                isBidder: seat === bidderSeat,
                playedCards: simPlayed,
            })
            if (!leadCard) leadCard = chosen
            simHands[seat] = seatHand.filter(c => c.id !== chosen.id)
            simPlayed.push(chosen)
            trick.push({ player_id: `s${seat}`, card: chosen })
        }
        const winner = resolveTrickWinner(trick, trumpSuit, isNoTrump)
        leadSeat = winner ? Number(winner.player_id.slice(1)) : leadSeat
        if (leadSeat === bidderSeat) bidderTricksWon++
        else defendersTricksWon++

        const isLast = simHands[0].length === 0
        if (isLast) {
            lastTrickWinnerSeat = leadSeat
            lastTrickBidderPlayedTrump7 = Boolean(
                trumpSuit && trick.some(tc => Number(tc.player_id.slice(1)) === bidderSeat && tc.card.suit === trumpSuit && tc.card.rank === 'vii')
            )
        }
        const pts = trick.reduce((sum, tc) => sum + getCardPoints(tc.card), 0) + (isLast ? 10 : 0)
        if (isBotSide(leadSeat)) botSidePoints += pts
    }

    if (isBetli) {
        if (isBidder) return bidderTricksWon === 0 ? 100 : -100 * bidderTricksWon
        return bidderTricksWon > 0 ? 100 : -100
    }

    if (isDurchmars) {
        if (isBidder) return bidderTricksWon * 15 + (defendersTricksWon === 0 ? 80 : -80)
        return defendersTricksWon > 0 ? 100 : -100
    }

    let score = botSidePoints
    if (normalized.hasUlti && trumpSuit) {
        const bidderWonUlti = lastTrickWinnerSeat === bidderSeat && lastTrickBidderPlayedTrump7
        score += isBidder ? (bidderWonUlti ? 60 : -60) : (bidderWonUlti ? -60 : 60)
    }
    return score
}

function alphaBetaEndgame(
    hands: [Card[], Card[], Card[]],
    trickCards: TrickCard[],
    turnSeat: number,
    trumpSuit: Suit | null,
    isBidder: boolean,
    isNoTrump: boolean,
    alpha: number,
    beta: number
): number {
    if (hands[0].length === 0 && hands[1].length === 0 && hands[2].length === 0 && trickCards.length === 0) {
        return 0
    }

    const isBotSide = (seat: number) => (isBidder ? seat === 0 : seat !== 1)

    if (trickCards.length === 3) {
        const winner = resolveTrickWinner(trickCards, trumpSuit, isNoTrump)
        const winnerSeat = winner ? Number(winner.player_id.slice(1)) : 0
        const isLast = hands[0].length === 0 && hands[1].length === 0 && hands[2].length === 0
        const pts = trickCards.reduce((sum, tc) => sum + getCardPoints(tc.card), 0) + (isLast ? 10 : 0)
        const delta = isBotSide(winnerSeat) ? pts : 0
        return (
            delta +
            alphaBetaEndgame(hands, [], winnerSeat, trumpSuit, isBidder, isNoTrump, alpha - delta, beta - delta)
        )
    }

    const seatHand = hands[turnSeat]
    const leadCard = trickCards[0]?.card ?? null
    const rawTrick = trickCards.map(tc => tc.card)
    const legal = getLegalCardsForState(seatHand, leadCard, rawTrick, trumpSuit, isNoTrump)
    const maximizing = isBotSide(turnSeat)

    if (maximizing) {
        let best = -Infinity
        for (const card of legal) {
            const nextHands: [Card[], Card[], Card[]] = [hands[0], hands[1], hands[2]]
            nextHands[turnSeat] = seatHand.filter(c => c.id !== card.id)
            const nextTrick = [...trickCards, { player_id: `s${turnSeat}`, card }]
            const val = alphaBetaEndgame(
                nextHands,
                nextTrick,
                (turnSeat + 1) % 3,
                trumpSuit,
                isBidder,
                isNoTrump,
                alpha,
                beta
            )
            if (val > best) best = val
            if (best > alpha) alpha = best
            if (beta <= alpha) break
        }
        return best
    } else {
        let best = Infinity
        for (const card of legal) {
            const nextHands: [Card[], Card[], Card[]] = [hands[0], hands[1], hands[2]]
            nextHands[turnSeat] = seatHand.filter(c => c.id !== card.id)
            const nextTrick = [...trickCards, { player_id: `s${turnSeat}`, card }]
            const val = alphaBetaEndgame(
                nextHands,
                nextTrick,
                (turnSeat + 1) % 3,
                trumpSuit,
                isBidder,
                isNoTrump,
                alpha,
                beta
            )
            if (val < best) best = val
            if (best < beta) beta = best
            if (beta <= alpha) break
        }
        return best
    }
}

function chooseBotCardMonteCarlo(params: ChooseBotCardParams, useEndgameSolver: boolean): Card {
    const {
        hand,
        leadCard,
        trickCards,
        trumpSuit,
        currentBid,
        isBidder,
        playedCards = [],
        tricksWon = [],
    } = params
    if (hand.length === 0) {
        throw new Error('Bot hand is empty.')
    }

    const normalized = normalizeBid(currentBid)
    const isNoTrump = isNoTrumpContract(normalized.baseContract) || trumpSuit === null
    const rawTrickCards = trickCards.map(tc => tc.card)
    const rawCandidates = getLegalCardsForState(hand, leadCard, rawTrickCards, trumpSuit, isNoTrump)
    const candidates = filterOutSavedTrumpSeven(
        rawCandidates,
        trumpSuit,
        isBidder && normalized.hasUlti && hand.length > 1
    )

    if (candidates.length === 1) {
        return candidates[0]
    }

    const history = analyzePlayedHistory(tricksWon, trickCards, hand, playedCards, trumpSuit, isNoTrump)

    // For L2, use v02 heuristic when hand is large (>= 8) or combine with light MC
    if (!useEndgameSolver && hand.length >= 7) {
        return chooseBotCardHeuristicV2(params, history)
    }

    const seat1Id = trickCards.length === 2 ? trickCards[0].player_id : undefined
    const seat2Id = trickCards.length >= 1 ? trickCards[trickCards.length - 1].player_id : undefined

    const rng = createBotRng(hashStateSeed(hand, trickCards, playedCards))
    const normalizedTrickCards: TrickCard[] = trickCards.map((tc, idx) => ({
        player_id: `s${(3 - trickCards.length + idx) % 3}`,
        card: tc.card,
    }))
    const numDeterminizations = useEndgameSolver ? 16 : 12
    const totals = new Map<string, number>()
    for (const c of candidates) totals.set(c.id, 0)

    const isStandardPointsContract =
        !normalized.hasUlti &&
        normalized.baseContract !== 'betli' &&
        normalized.baseContract !== 'rebetli' &&
        normalized.baseContract !== 'teritett_betli' &&
        normalized.baseContract !== 'durchmars' &&
        normalized.baseContract !== 'teritett_durchmars' &&
        normalized.baseContract !== 'szinnelkuli_durchmars' &&
        normalized.baseContract !== 'redurchmars' &&
        normalized.baseContract !== 'szinnelkuli_teritett_durchmars'

    const useAlphaBeta = useEndgameSolver && hand.length <= 4 && isStandardPointsContract

    for (let d = 0; d < numDeterminizations; d++) {
        const [seat1Hand, seat2Hand] = determinizeOtherHands(
            hand,
            normalizedTrickCards,
            Array.from(history.playedCardIds).map(id => FULL_DECK.find(c => c.id === id)!).filter(Boolean),
            rng,
            history.voidPlayersBySuit,
            seat1Id,
            seat2Id
        )
        const hands: [Card[], Card[], Card[]] = [hand, seat1Hand, seat2Hand]

        for (const candidate of candidates) {
            let score: number
            if (useAlphaBeta) {
                const nextHands: [Card[], Card[], Card[]] = [
                    hand.filter(c => c.id !== candidate.id),
                    seat1Hand,
                    seat2Hand,
                ]
                const nextTrick: TrickCard[] = [...normalizedTrickCards, { player_id: 's0', card: candidate }]
                score = alphaBetaEndgame(
                    nextHands,
                    nextTrick,
                    1,
                    trumpSuit,
                    isBidder,
                    isNoTrump,
                    -Infinity,
                    Infinity
                )
            } else {
                score = simulateRestOfHand(
                    candidate,
                    hands,
                    normalizedTrickCards,
                    playedCards,
                    trumpSuit,
                    currentBid,
                    isBidder,
                    isNoTrump
                )
            }
            totals.set(candidate.id, (totals.get(candidate.id) ?? 0) + score)
        }
    }

    let bestCard = candidates[0]
    let bestScore = -Infinity
    for (const candidate of candidates) {
        const avg = (totals.get(candidate.id) ?? 0) / numDeterminizations
        if (avg > bestScore) {
            bestScore = avg
            bestCard = candidate
        }
    }
    return bestCard
}

/**
 * Chooses a guaranteed-legal Card from hand using the specified bot level:
 * - L1: Rule-based heuristics
 * - L2: v02 heuristics (boss/void/kenés/Ulti defense) + Monte Carlo rollout
 * - L3: PIMC determinized rollout (16 rollouts, void-aware, objective-aware) + endgame alpha-beta solver
 */
export function chooseBotCardByLevel(level: BotLevel, params: ChooseBotCardParams): Card {
    if (level === 'L1') {
        return chooseBotCard(params)
    }
    if (level === 'L2') {
        return chooseBotCardMonteCarlo(params, false)
    }
    return chooseBotCardMonteCarlo(params, true)
}

/**
 * Chooses a guaranteed-legal Card from hand for a given BotVersion ('v01' | 'v02') and BotLevel.
 * - v01: Omits tricksWon (no v02 card-counting/kenés) when calling chooseBotCardByLevel.
 * - v02: Uses full v02 features via chooseBotCardByLevel.
 */
export function chooseBotCardByVersion(
    version: BotVersion,
    level: BotLevel,
    params: ChooseBotCardParams
): Card {
    if (version === 'v01') {
        return chooseBotCardByLevel(level, { ...params, tricksWon: undefined })
    }
    return chooseBotCardByLevel(level, params)
}
