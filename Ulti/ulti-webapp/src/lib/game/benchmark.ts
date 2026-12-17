import { Card, Suit, dealCards, generateDeck } from './deck'
import {
    Bid,
    isNoTrumpContract,
    normalizeBid,
    resolveTrickWinner,
} from './rules'
import {
    BotLevel,
    BotVersion,
    chooseBotAnnounce,
    chooseBotBidByVersion,
    chooseBotCardByVersion,
    chooseBotTrump,
} from './bot'
import { calculateGameScore } from './scoring'
import type { GameStateData, TrickCard } from '@/store/gameStore'

export type SeatIndex = 0 | 1 | 2

export interface BenchmarkDeal {
    dealId: string
    seed: number
    hands: Record<SeatIndex, Card[]>
}

export interface BidHistoryEntry {
    seat: SeatIndex
    playerId: string
    action: 'place_bid' | 'take_talon' | 'pass'
    bid?: Bid
    droppedCards?: [string, string]
}

export interface AnnouncementEntry {
    seat: SeatIndex
    playerId: string
    suit: Suit
    type: '20' | '40'
}

export type DoubleEntryReplay = {
    seat: SeatIndex
    playerId: string
    type: 'kontra' | 'rekontra'
    component?: string
}

export interface TrickCardReplay {
    seat: SeatIndex
    playerId: string
    card: Card
}

export interface TrickReplay {
    trickIndex: number
    leadSeat: SeatIndex
    cards: TrickCardReplay[]
    winnerSeat: SeatIndex
    points: number
}

export interface HandReplay {
    dealId: string
    seed: number
    initialHands: Record<SeatIndex, Card[]>
    talon: Card[]
    bidHistory: BidHistoryEntry[]
    finalContract: {
        bidderSeat: SeatIndex
        bidderId: string
        bid: Bid
        trumpSuit: Suit | null
    }
    announcements: AnnouncementEntry[]
    doubles: DoubleEntryReplay[]
    tricks: TrickReplay[]
    finalScores: Record<SeatIndex, number>
    bidderWon: boolean
}

const SEAT_IDS: Record<SeatIndex, string> = {
    0: 'seat-0',
    1: 'seat-1',
    2: 'seat-2',
}

function seatFromPlayerId(playerId: string): SeatIndex {
    if (playerId === 'seat-0') return 0
    if (playerId === 'seat-1') return 1
    return 2
}

/**
 * Deterministic Mulberry32 PRNG for reproducible benchmark deals.
 */
function createSeededRng(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let t = Math.imul(state ^ (state >>> 15), 1 | state)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

export function shuffleDeckSeeded(deck: Card[], seed: number): Card[] {
    const rng = createSeededRng(seed)
    const shuffled = [...deck]
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    return shuffled
}

export function createSeededDeal(dealId: string, seed: number): BenchmarkDeal {
    const deck = shuffleDeckSeeded(generateDeck(), seed)
    const dealt = dealCards(deck)
    return {
        dealId,
        seed,
        hands: {
            0: dealt.player1,
            1: dealt.player2,
            2: dealt.player3,
        },
    }
}

export const BENCHMARK_SEEDS: readonly { dealId: string; seed: number }[] = [
    { dealId: 'bench-1', seed: 101 },
    { dealId: 'bench-2', seed: 202 },
    { dealId: 'bench-3', seed: 303 },
    { dealId: 'bench-4', seed: 404 },
    { dealId: 'bench-5', seed: 505 },
]

export const BENCHMARK_DEALS: BenchmarkDeal[] = BENCHMARK_SEEDS.map(({ dealId, seed }) =>
    createSeededDeal(dealId, seed)
)

/**
 * Simulates a complete Ulti hand with bots in all 3 seats from bidding through scoring.
 */
export function simulateBotHand(
    deal: BenchmarkDeal,
    level: BotLevel = 'L1',
    version: BotVersion = 'v02'
): HandReplay {
    const initialHands: Record<SeatIndex, Card[]> = {
        0: [...deal.hands[0]],
        1: [...deal.hands[1]],
        2: [...deal.hands[2]],
    }
    const hands: Record<SeatIndex, Card[]> = {
        0: [...deal.hands[0]],
        1: [...deal.hands[1]],
        2: [...deal.hands[2]],
    }

    // 1. Bidding phase (Seat 0 starts with 12 cards)
    const bidHistory: BidHistoryEntry[] = []
    let talon: Card[] = []
    let currentHighestBid: Bid | null = null

    const firstDecision = chooseBotBidByVersion(version, level, {
        playerId: SEAT_IDS[0],
        hand: hands[0],
        currentHighestBid: null,
        isFirstBidder: true,
    })

    if (!firstDecision.bid || !firstDecision.droppedCards) {
        throw new Error('First bidder must place a bid and drop 2 cards.')
    }

    const firstDropSet = new Set(firstDecision.droppedCards)
    talon = hands[0].filter(c => firstDropSet.has(c.id))
    hands[0] = hands[0].filter(c => !firstDropSet.has(c.id))
    currentHighestBid = firstDecision.bid
    bidHistory.push({
        seat: 0,
        playerId: SEAT_IDS[0],
        action: firstDecision.action,
        bid: firstDecision.bid,
        droppedCards: firstDecision.droppedCards,
    })

    let consecutivePasses = 0
    let turnSeat: SeatIndex = 1
    let biddingSteps = 0

    while (consecutivePasses < 2 && biddingSteps < 30) {
        biddingSteps++
        const playerId = SEAT_IDS[turnSeat]

        if (currentHighestBid.player_id === playerId) {
            consecutivePasses++
            turnSeat = ((turnSeat + 1) % 3) as SeatIndex
            continue
        }

        const decision = chooseBotBidByVersion(version, level, {
            playerId,
            hand: hands[turnSeat],
            talon,
            currentHighestBid,
            isFirstBidder: false,
        })

        if (decision.action === 'take_talon' && decision.bid && decision.droppedCards) {
            const combined = [...hands[turnSeat], ...talon]
            const dropSet = new Set(decision.droppedCards)
            talon = combined.filter(c => dropSet.has(c.id))
            hands[turnSeat] = combined.filter(c => !dropSet.has(c.id))
            currentHighestBid = decision.bid
            consecutivePasses = 0
            bidHistory.push({
                seat: turnSeat,
                playerId,
                action: 'take_talon',
                bid: decision.bid,
                droppedCards: decision.droppedCards,
            })
        } else {
            consecutivePasses++
            bidHistory.push({
                seat: turnSeat,
                playerId,
                action: 'pass',
            })
        }

        turnSeat = ((turnSeat + 1) % 3) as SeatIndex
    }

    const bidderId = currentHighestBid.player_id
    const bidderSeat = seatFromPlayerId(bidderId)

    // 2. Trump selection
    const normalized = normalizeBid(currentHighestBid)
    const isNoTrump =
        normalized.baseContract === 'pass' || isNoTrumpContract(normalized.baseContract)
    const trumpSuit: Suit | null = isNoTrump
        ? null
        : chooseBotTrump(hands[bidderSeat], currentHighestBid)

    // 3. Announcements & doubles phase
    const announcements: AnnouncementEntry[] = []
    const doubles: DoubleEntryReplay[] = []
    let announcePasses = 0
    let announceSeat: SeatIndex = bidderSeat
    let announceSteps = 0

    while (announcePasses < 3 && announceSteps < 20) {
        announceSteps++
        const playerId = SEAT_IDS[announceSeat]
        const decision = chooseBotAnnounce({
            playerId,
            hand: hands[announceSeat],
            trumpSuit,
            currentBid: currentHighestBid,
            existingAnnouncements: announcements.map(a => ({
                player_id: a.playerId,
                suit: a.suit,
                type: a.type,
            })),
            doubles: doubles.map(d => ({
                player_id: d.playerId,
                type: d.type,
            })),
            isBidder: announceSeat === bidderSeat,
        })

        if (decision.action === 'announce_20_40') {
            announcements.push({
                seat: announceSeat,
                playerId,
                suit: decision.suit,
                type: decision.type,
            })
            announcePasses = 0
        } else if (
            decision.action === 'double' &&
            !doubles.some(d => d.playerId === playerId)
        ) {
            const doubleType: 'kontra' | 'rekontra' =
                doubles.length === 0 ? 'kontra' : 'rekontra'
            doubles.push({
                seat: announceSeat,
                playerId,
                type: doubleType,
            })
            announcePasses = 0
        } else {
            announcePasses++
        }

        announceSeat = ((announceSeat + 1) % 3) as SeatIndex
    }

    // 4. Trick-taking phase (10 tricks)
    const tricks: TrickReplay[] = []
    const tricksWonSoFar: { winner: string; cards: TrickCard[] }[] = []
    const playedCards: Card[] = []
    let leadSeat: SeatIndex = bidderSeat

    for (let trickIndex = 0; trickIndex < 10; trickIndex++) {
        const trickCards: TrickCardReplay[] = []
        let leadCard: Card | null = null

        for (let offset = 0; offset < 3; offset++) {
            const seat = ((leadSeat + offset) % 3) as SeatIndex
            const playerId = SEAT_IDS[seat]
            const botTrickCards: TrickCard[] = trickCards.map(tc => ({
                player_id: tc.playerId,
                card: tc.card,
            }))

            const chosenCard = chooseBotCardByVersion(version, level, {
                hand: hands[seat],
                leadCard,
                trickCards: botTrickCards,
                trumpSuit,
                currentBid: currentHighestBid,
                isBidder: seat === bidderSeat,
                playedCards,
                tricksWon: tricksWonSoFar,
            })

            if (!leadCard) leadCard = chosenCard
            hands[seat] = hands[seat].filter(c => c.id !== chosenCard.id)
            playedCards.push(chosenCard)
            trickCards.push({ seat, playerId, card: chosenCard })
        }

        const winnerEntry = resolveTrickWinner(trickCards, trumpSuit, isNoTrump)
        if (!winnerEntry) {
            throw new Error(`Failed to resolve winner for trick ${trickIndex}`)
        }

        const cardPoints = trickCards.reduce(
            (sum, tc) => sum + (tc.card.rank === 'asz' || tc.card.rank === 'x' ? 10 : 0),
            0
        )
        const points = cardPoints + (trickIndex === 9 ? 10 : 0)

        tricks.push({
            trickIndex,
            leadSeat,
            cards: trickCards,
            winnerSeat: winnerEntry.seat,
            points,
        })
        tricksWonSoFar.push({
            winner: SEAT_IDS[winnerEntry.seat],
            cards: trickCards.map(c => ({ player_id: c.playerId, card: c.card })),
        })

        leadSeat = winnerEntry.seat
    }

    // 5. Scoring
    const gameState: GameStateData = {
        hands: {
            [SEAT_IDS[0]]: hands[0],
            [SEAT_IDS[1]]: hands[1],
            [SEAT_IDS[2]]: hands[2],
        },
        talon,
        currentTrick: [],
        tricksWon: tricks.map(t => ({
            winner: SEAT_IDS[t.winnerSeat],
            cards: t.cards.map(c => ({ player_id: c.playerId, card: c.card })),
        })),
        announcements: announcements.map(a => ({
            player_id: a.playerId,
            suit: a.suit,
            type: a.type,
        })),
        doubles: doubles.map(d => ({
            player_id: d.playerId,
            type: d.type,
            ...(d.component ? { component: d.component } : {}),
        })) as GameStateData['doubles'],
    }

    const result = calculateGameScore(
        gameState,
        currentHighestBid,
        trumpSuit,
        SEAT_IDS[0],
        SEAT_IDS[1],
        SEAT_IDS[2]
    )

    return {
        dealId: deal.dealId,
        seed: deal.seed,
        initialHands,
        talon,
        bidHistory,
        finalContract: {
            bidderSeat,
            bidderId,
            bid: currentHighestBid,
            trumpSuit,
        },
        announcements,
        doubles,
        tricks,
        finalScores: {
            0: result.scores[SEAT_IDS[0]].moneyDelta,
            1: result.scores[SEAT_IDS[1]].moneyDelta,
            2: result.scores[SEAT_IDS[2]].moneyDelta,
        },
        bidderWon: result.bidSuccessful,
    }
}

export function runBenchmarkSuite(
    level: BotLevel = 'L1',
    version: BotVersion = 'v02'
): HandReplay[] {
    return BENCHMARK_DEALS.map(deal => simulateBotHand(deal, level, version))
}
