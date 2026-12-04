import { Card, Rank, Suit, getCardPower } from './deck'
import {
    Bid,
    createBid,
    isNoTrumpContract,
    isValidNextBid,
    normalizeBid,
    resolveTrickWinner,
    validatePlay,
} from './rules'
import { TrickCard } from '@/store/gameStore'

const SUITS: Suit[] = ['piros', 'tok', 'zold', 'makk']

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

function pickSingleDropCard(hand: Card[]): Card {
    const suitCounts = getSuitCounts(hand)
    const pairSuits = new Set<Suit>(SUITS.filter(s => hasKiralyFelsoPair(hand, s)))

    const scored = hand.map(card => {
        let keepScore = DROP_RANK_KEEP_SCORE[card.rank]
        if (pairSuits.has(card.suit) && (card.rank === 'kiraly' || card.rank === 'felso')) {
            keepScore += 90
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
export function chooseBotDropCards(hand: Card[]): [string, string] {
    if (hand.length < 2) {
        throw new Error('Hand must contain at least 2 cards to drop.')
    }

    const first = pickSingleDropCard(hand)
    const remaining = hand.filter(c => c.id !== first.id)
    const second = pickSingleDropCard(remaining)

    return [first.id, second.id]
}

/**
 * Chooses the best trump suit based on suit length and high-card bonuses.
 * Returns 'piros' immediately if the bid is a Piros contract.
 */
export function chooseBotTrump(hand: Card[], currentBid: Bid): Suit {
    if (currentBid.isPiros) return 'piros'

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
    const tens = tenCardHand.filter(c => c.rank === 'x').length
    const otherPairs = SUITS.filter(s => s !== bestSuit && hasKiralyFelsoPair(tenCardHand, s)).length
    const pointsPotential = aces * 10 + tens * 10 + (has40 ? 40 : 0) + otherPairs * 20

    if (trumpCount >= 6 && aces >= 3 && tens >= 2) {
        return createBid({ baseContract: 'durchmars', player_id: playerId })
    }

    if (has40 && hasTrump7 && trumpCount >= 5 && pointsPotential >= 70) {
        return createBid({ baseContract: '40-100', hasUlti: true, player_id: playerId })
    }

    if (aces === 4 && trumpCount >= 3) {
        return createBid({ baseContract: 'parti', hasNegyAsz: true, player_id: playerId })
    }

    if (trumpCount >= 5 && hasTrump7 && (hasTrumpAce || hasTrumpTen)) {
        return createBid({ baseContract: 'parti', hasUlti: true, player_id: playerId })
    }

    if (has40 && pointsPotential >= 70 && trumpCount >= 4) {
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

/**
 * Chooses the bot's bidding action.
 * First bidder (12 cards) never passes and always drops 2 cards + places a valid bid.
 * Subsequent bidders evaluate taking the talon to outbid currentHighestBid.
 */
export function chooseBotBid(params: {
    playerId: string
    hand: Card[]
    talon?: Card[]
    currentHighestBid: Bid | null
    isFirstBidder: boolean
}): {
    action: 'place_bid' | 'take_talon' | 'pass'
    bid?: Bid
    droppedCards?: [string, string]
} {
    const { playerId, hand, talon, currentHighestBid, isFirstBidder } = params

    if (isFirstBidder) {
        const droppedCards = chooseBotDropCards(hand)
        const droppedSet = new Set(droppedCards)
        const keptHand = hand.filter(c => !droppedSet.has(c.id))

        let bid = evaluateBestBidForHand(keptHand, playerId)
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
        const bid = evaluateBestBidForHand(hand, playerId)
        return { action: 'place_bid', bid }
    }

    if (talon && talon.length === 2) {
        const combined = [...hand, ...talon]
        const droppedCards = chooseBotDropCards(combined)
        const droppedSet = new Set(droppedCards)
        const keptHand = combined.filter(c => !droppedSet.has(c.id))
        const candidateBid = evaluateBestBidForHand(keptHand, playerId)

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

    const candidateBid = evaluateBestBidForHand(hand, playerId)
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

/**
 * Chooses an announcement (20/40), a double (Kontra/Rekontra), or pass.
 */
export function chooseBotAnnounce(params: {
    playerId: string
    hand: Card[]
    trumpSuit: Suit | null
    currentBid: Bid
    existingAnnouncements: { player_id: string; suit: Suit; type: '20' | '40' }[]
    doubles: { player_id: string; type: string }[]
    isBidder: boolean
}):
    | { action: 'announce_20_40'; suit: Suit; type: '20' | '40' }
    | { action: 'double' }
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

    if (!isBidder && doubles.length === 0 && isVeryStrongDefenderHand(hand, trumpSuit, isNoTrump)) {
        return { action: 'double' }
    }

    if (isBidder && doubles.length === 1 && isVeryStrongBidderHand(hand, trumpSuit, isNoTrump)) {
        return { action: 'double' }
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

/**
 * Chooses a guaranteed-legal Card from hand using Ulti heuristics.
 */
export function chooseBotCard(params: {
    hand: Card[]
    leadCard: Card | null
    trickCards: TrickCard[]
    trumpSuit: Suit | null
    currentBid: Bid
    isBidder: boolean
}): Card {
    const { hand, leadCard, trickCards, trumpSuit, currentBid, isBidder } = params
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
        // Leading: prefer non-trump Aces first
        const nonTrumpAces = pool.filter(c => c.rank === 'asz' && c.suit !== trumpSuit)
        if (nonTrumpAces.length > 0) {
            return nonTrumpAces[0]
        }

        // If bidder has strong trumps (Ace or Ten), draw trumps
        if (isBidder && trumpSuit) {
            const strongTrumps = pool.filter(
                c => c.suit === trumpSuit && (c.rank === 'asz' || c.rank === 'x')
            )
            if (strongTrumps.length > 0) {
                return sortCardsByPowerDesc(strongTrumps, isNoTrump)[0]
            }
        }

        // Otherwise lead lowest-value non-trump card if available, or lowest overall
        const nonTrumpLow = sortCardsByPowerAsc(
            pool.filter(c => c.suit !== trumpSuit),
            isNoTrump
        )
        if (nonTrumpLow.length > 0) {
            return nonTrumpLow[0]
        }

        return sortCardsByPowerAsc(pool, isNoTrump)[0]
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
