import { Card, Rank, Suit, generateDeck, getCardPower } from './deck'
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

export type BotLevel = 'L1' | 'L2' | 'L3'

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

export interface ChooseBotCardParams {
    hand: Card[]
    leadCard: Card | null
    trickCards: TrickCard[]
    trumpSuit: Suit | null
    currentBid: Bid
    isBidder: boolean
    playedCards?: Card[]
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

function determinizeOtherHands(
    hand: Card[],
    trickCards: TrickCard[],
    playedCards: Card[],
    rng: () => number
): [Card[], Card[]] {
    const knownIds = new Set<string>()
    for (const c of hand) knownIds.add(c.id)
    for (const c of playedCards) knownIds.add(c.id)
    for (const tc of trickCards) knownIds.add(tc.card.id)

    const unknown = generateDeck().filter(c => !knownIds.has(c.id))
    for (let i = unknown.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        ;[unknown[i], unknown[j]] = [unknown[j], unknown[i]]
    }

    const h = hand.length
    const t = trickCards.length
    const seat1Count = t === 2 ? Math.max(0, h - 1) : h
    const seat2Count = t >= 1 ? Math.max(0, h - 1) : h

    const seat1Hand = unknown.slice(0, seat1Count)
    const seat2Hand = unknown.slice(seat1Count, seat1Count + seat2Count)
    return [seat1Hand, seat2Hand]
}

function getCardPoints(card: Card): number {
    return card.rank === 'asz' || card.rank === 'x' ? 10 : 0
}

function simulateRestOfHandL1(
    candidate: Card,
    hands: [Card[], Card[], Card[]],
    trickCards: TrickCard[],
    playedCards: Card[],
    trumpSuit: Suit | null,
    currentBid: Bid,
    isBidder: boolean,
    isNoTrump: boolean
): number {
    const simHands: [Card[], Card[], Card[]] = [
        hands[0].filter(c => c.id !== candidate.id),
        [...hands[1]],
        [...hands[2]],
    ]
    const simPlayed = [...playedCards, candidate]
    let currentTrick: TrickCard[] = [...trickCards, { player_id: 's0', card: candidate }]
    const bidderSeat = isBidder ? 0 : 1
    let botSidePoints = 0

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
    const isLastTrickNow = simHands[0].length === 0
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
        const isLast = simHands[0].length === 0
        const pts = trick.reduce((sum, tc) => sum + getCardPoints(tc.card), 0) + (isLast ? 10 : 0)
        if (isBotSide(leadSeat)) botSidePoints += pts
    }

    return botSidePoints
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
    const { hand, leadCard, trickCards, trumpSuit, currentBid, isBidder, playedCards = [] } = params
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

    const rng = createBotRng(hashStateSeed(hand, trickCards, playedCards))
    const normalizedTrickCards: TrickCard[] = trickCards.map((tc, idx) => ({
        player_id: `s${(3 - trickCards.length + idx) % 3}`,
        card: tc.card,
    }))
    const numDeterminizations = 14
    const totals = new Map<string, number>()
    for (const c of candidates) totals.set(c.id, 0)

    const useAlphaBeta = useEndgameSolver && hand.length <= 4

    for (let d = 0; d < numDeterminizations; d++) {
        const [seat1Hand, seat2Hand] = determinizeOtherHands(hand, normalizedTrickCards, playedCards, rng)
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
                score = simulateRestOfHandL1(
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
 * - L2: Monte Carlo determinized rollout
 * - L3: Endgame alpha-beta solver (hand.length <= 4) + L2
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
