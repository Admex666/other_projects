'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Card, Suit, generateDeck } from '@/lib/game/deck'
import { Bid, createBid } from '@/lib/game/rules'
import { HandReplay, SeatIndex, runBenchmarkSuite } from '@/lib/game/benchmark'
import {
    EvaluatedMove,
    LegalCardEv,
    MoveQuality,
    analyzeHandReplay,
    evaluateSpotLegalCards,
    formatCardLabel,
} from '@/lib/game/evAnalyzer'
import { Table } from '@/components/game/Table'
import { Hand } from '@/components/game/Hand'
import { PlayingCard } from '@/components/game/Card'
import { TrickCard } from '@/store/gameStore'

const PRACTICE_REPLAYS_STORAGE_KEY = 'ulti_practice_replays'

const QUALITY_META: Record<
    MoveQuality,
    { label: string; badgeClass: string; dotColor: string }
> = {
    best: {
        label: 'Remek',
        badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
        dotColor: '#10b981',
    },
    good: {
        label: 'Jó',
        badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
        dotColor: '#38bdf8',
    },
    inaccuracy: {
        label: 'Pontatlanság',
        badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
        dotColor: '#f59e0b',
    },
    mistake: {
        label: 'Hiba',
        badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
        dotColor: '#f97316',
    },
    blunder: {
        label: 'Baki',
        badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
        dotColor: '#f43f5e',
    },
}

const SUIT_LABELS: Record<Suit, string> = {
    piros: 'Piros',
    tok: 'Tök',
    zold: 'Zöld',
    makk: 'Makk',
}

const SUIT_ORDER: Record<Suit, number> = {
    piros: 0,
    tok: 1,
    zold: 2,
    makk: 3,
}

const RANK_ORDER: Record<string, number> = {
    vii: 0,
    viii: 1,
    ix: 2,
    x: 3,
    also: 4,
    felso: 5,
    kiraly: 6,
    asz: 7,
}

function sortCards(cards: Card[]): Card[] {
    return [...cards].sort((a, b) => {
        if (a.suit !== b.suit) {
            return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]
        }
        return (RANK_ORDER[a.rank] ?? 0) - (RANK_ORDER[b.rank] ?? 0)
    })
}

function detectTurnOrder(replay: HandReplay): {
    rightSeat: SeatIndex
    leftSeat: SeatIndex
} {
    let rightSeat: SeatIndex | null = null

    if (replay.bidHistory && replay.bidHistory.length > 1) {
        for (let i = 0; i < replay.bidHistory.length - 1; i++) {
            const curr = replay.bidHistory[i]
            const next = replay.bidHistory[i + 1]
            if (curr.seat === 0 && next.seat !== 0) {
                rightSeat = next.seat
                break
            }
        }
    }

    if (rightSeat === null && replay.tricks && replay.tricks.length > 0) {
        const firstTrickCards = replay.tricks[0]?.cards ?? []
        if (firstTrickCards.length >= 2) {
            const seat0Idx = firstTrickCards.findIndex(c => c.seat === 0)
            if (seat0Idx !== -1) {
                const candidate = firstTrickCards[(seat0Idx + 1) % firstTrickCards.length].seat
                if (candidate !== 0) {
                    rightSeat = candidate
                }
            }
        }
    }

    const resolvedRight: SeatIndex = rightSeat ?? 1
    const resolvedLeft: SeatIndex = resolvedRight === 1 ? 2 : 1
    return { rightSeat: resolvedRight, leftSeat: resolvedLeft }
}

interface ReplayOption {
    id: string
    source: 'practice' | 'benchmark'
    label: string
    replay: HandReplay
    seatNames: Record<SeatIndex, string>
}

function formatEvDeltaDirection(delta: number): string {
    if (delta > 0.05) return 'közeledtél a győzelemhez'
    if (delta < -0.05) return 'távolodtál a győzelemtől'
    return 'tartottad az állást'
}

function formatSignedEv(value: number): string {
    return value > 0 ? `+${value.toFixed(2)}` : value.toFixed(2)
}

function isMistakeQuality(q: MoveQuality): boolean {
    return q === 'inaccuracy' || q === 'mistake' || q === 'blunder'
}

function reconstructHandsUpToMove(
    replay: HandReplay,
    moveIndex: number
): Record<SeatIndex, Card[]> {
    const hasInitial =
        replay.initialHands &&
        (replay.initialHands[0]?.length > 0 ||
            replay.initialHands[1]?.length > 0 ||
            replay.initialHands[2]?.length > 0)

    if (hasInitial && replay.bidHistory && replay.bidHistory.length > 0) {
        const hands: Record<SeatIndex, Card[]> = {
            0: [...(replay.initialHands[0] || [])],
            1: [...(replay.initialHands[1] || [])],
            2: [...(replay.initialHands[2] || [])],
        }
        let talon: Card[] = []
        const bidSliceEnd = Math.min(moveIndex + 1, replay.bidHistory.length)
        for (let i = 0; i < bidSliceEnd; i++) {
            const entry = replay.bidHistory[i]
            if (entry.action === 'place_bid' && entry.droppedCards) {
                const dropSet = new Set(entry.droppedCards)
                talon = hands[entry.seat].filter(c => dropSet.has(c.id))
                hands[entry.seat] = hands[entry.seat].filter(c => !dropSet.has(c.id))
            } else if (entry.action === 'take_talon' && entry.droppedCards) {
                const combined = [...hands[entry.seat], ...talon]
                const dropSet = new Set(entry.droppedCards)
                talon = combined.filter(c => dropSet.has(c.id))
                hands[entry.seat] = combined.filter(c => !dropSet.has(c.id))
            }
        }
        return hands
    }

    const fallback: Record<SeatIndex, Card[]> = { 0: [], 1: [], 2: [] }
    for (const trick of replay.tricks) {
        for (const play of trick.cards) {
            fallback[play.seat].push(play.card)
        }
    }
    return fallback
}

function computeHandsAtMove(
    replay: HandReplay,
    moves: EvaluatedMove[],
    moveIndex: number
): Record<SeatIndex, Card[]> {
    const hands = reconstructHandsUpToMove(replay, moveIndex)
    for (let i = 0; i <= moveIndex && i < moves.length; i++) {
        const move = moves[i]
        if (move.card) {
            const cardId = move.card.id
            hands[move.seat] = hands[move.seat].filter(c => c.id !== cardId)
        }
    }
    return hands
}

// Curated Spot Gyakorló scenarios
interface CuratedSpot {
    id: string
    title: string
    subtitle: string
    contractLabel: string
    trumpSuit: Suit | null
    currentBid: Bid
    isBidder: boolean
    bidWinnerId: string
    hand: Card[]
    leadCard: Card | null
    trickCards: TrickCard[]
    tricksWon: { winner: string; cards: TrickCard[] }[]
    leftPlayerName: string
    leftCardCount: number
    rightPlayerName: string
    rightCardCount: number
    tricksCompleted: number
}

const DECK_BY_ID: Record<string, Card> = Object.fromEntries(
    generateDeck().map(c => [c.id, c])
)

function pickCard(id: string): Card {
    const card = DECK_BY_ID[id]
    if (!card) {
        throw new Error(`Unknown card id in curated spot: ${id}`)
    }
    return card
}

const CURATED_SPOTS: CuratedSpot[] = [
    {
        id: 'spot-ulti-seven',
        title: '1. Ulti VII-es védelem',
        subtitle: 'Felvevőként hívsz a 6. ütésben. Vigyázz az Ulti VII-esedre!',
        contractLabel: 'Ulti (Piros adu)',
        trumpSuit: 'piros',
        currentBid: createBid({ baseContract: 'parti', hasUlti: true, player_id: 'seat-0' }),
        isBidder: true,
        bidWinnerId: 'seat-0',
        hand: [
            pickCard('piros_vii'),
            pickCard('piros_asz'),
            pickCard('tok_x'),
            pickCard('zold_kiraly'),
            pickCard('makk_ix'),
        ],
        leadCard: null,
        trickCards: [],
        tricksWon: [],
        leftPlayerName: 'Bot Klári',
        leftCardCount: 5,
        rightPlayerName: 'Bot Béla',
        rightCardCount: 5,
        tricksCompleted: 5,
    },
    {
        id: 'spot-partner-kenes',
        title: '2. Kenés a partner ütésébe',
        subtitle: 'Védő vagy. Bot Béla (felvevő) hívott, Bot Klári (védőtársad) Ásszal viszi az ütést. Mit teszel?',
        contractLabel: 'Parti (Tök adu)',
        trumpSuit: 'tok',
        currentBid: createBid({ baseContract: 'parti', player_id: 'seat-1' }),
        isBidder: false,
        bidWinnerId: 'seat-1',
        hand: [
            pickCard('piros_x'),
            pickCard('piros_viii'),
            pickCard('makk_also'),
            pickCard('zold_ix'),
        ],
        leadCard: pickCard('piros_kiraly'),
        trickCards: [
            { player_id: 'seat-1', card: pickCard('piros_kiraly') },
            { player_id: 'seat-2', card: pickCard('piros_asz') },
        ],
        tricksWon: [],
        leftPlayerName: 'Bot Klári (Társ)',
        leftCardCount: 3,
        rightPlayerName: 'Bot Béla (Felvevő)',
        rightCardCount: 3,
        tricksCompleted: 6,
    },
    {
        id: 'spot-betli-duck',
        title: '3. Betli — Ütés elkerülése',
        subtitle: 'Betli felvevőként kötelező színt vallanod Zöldre. Vigyázz, nehogy megvidd az ütést!',
        contractLabel: 'Betli (Színnélküli)',
        trumpSuit: null,
        currentBid: createBid({ baseContract: 'betli', player_id: 'seat-0' }),
        isBidder: true,
        bidWinnerId: 'seat-0',
        hand: [
            pickCard('zold_asz'),
            pickCard('zold_ix'),
            pickCard('piros_vii'),
            pickCard('makk_viii'),
        ],
        leadCard: pickCard('zold_kiraly'),
        trickCards: [
            { player_id: 'seat-2', card: pickCard('zold_kiraly') },
            { player_id: 'seat-1', card: pickCard('zold_felso') },
        ],
        tricksWon: [],
        leftPlayerName: 'Bot Klári',
        leftCardCount: 3,
        rightPlayerName: 'Bot Béla',
        rightCardCount: 3,
        tricksCompleted: 6,
    },
]

export default function EvReviewPage() {
    const [activeTab, setActiveTab] = useState<'match' | 'spots'>('match')
    const [practiceReplays, setPracticeReplays] = useState<HandReplay[]>([])
    const [selectedReplayId, setSelectedReplayId] = useState<string>('')
    const [moveIndex, setMoveIndex] = useState<number>(0)
    const [showAllHands, setShowAllHands] = useState(true)

    // Spot Gyakorló state
    const [spotIndex, setSpotIndex] = useState<number>(0)
    const [selectedSpotCardId, setSelectedSpotCardId] = useState<string | undefined>(undefined)

    // Load saved practice replays from localStorage on mount
    useEffect(() => {
        if (typeof window === 'undefined') return
        try {
            const raw = window.localStorage.getItem(PRACTICE_REPLAYS_STORAGE_KEY)
            if (raw) {
                const parsed = JSON.parse(raw)
                if (Array.isArray(parsed)) {
                    const valid = parsed.filter(
                        (r): r is HandReplay =>
                            Boolean(r && typeof r.dealId === 'string' && Array.isArray(r.tricks))
                    )
                    queueMicrotask(() => {
                        setPracticeReplays(valid)
                    })
                }
            }
        } catch {
            // Ignore malformed localStorage data
        }
    }, [])

    const benchmarkReplays = useMemo(() => runBenchmarkSuite('L2', 'v02'), [])

    const replayOptions: ReplayOption[] = useMemo(() => {
        const practiceOpts: ReplayOption[] = practiceReplays.map((replay, idx) => ({
            id: `practice:${replay.dealId}:${idx}`,
            source: 'practice',
            label: `🎮 Gyakorlás #${idx + 1} — ${replay.finalContract.bid.name} (${replay.bidderWon ? 'Nyert' : 'Bukott'})`,
            replay,
            seatNames: { 0: 'Te', 1: 'Bot Béla', 2: 'Bot Klári' },
        }))

        const benchOpts: ReplayOption[] = benchmarkReplays.map(replay => ({
            id: `bench:${replay.dealId}`,
            source: 'benchmark',
            label: `🤖 Benchmark ${replay.dealId} — ${replay.finalContract.bid.name} (${replay.bidderWon ? 'Felvevő nyert' : 'Védők nyertek'})`,
            replay,
            seatNames: { 0: 'Bot 0 (L2)', 1: 'Bot Béla (L2)', 2: 'Bot Klári (L2)' },
        }))

        return [...practiceOpts, ...benchOpts]
    }, [practiceReplays, benchmarkReplays])

    const activeOption = useMemo(() => {
        if (replayOptions.length === 0) return null
        return replayOptions.find(opt => opt.id === selectedReplayId) ?? replayOptions[0]
    }, [replayOptions, selectedReplayId])

    const review = useMemo(() => {
        if (!activeOption) return null
        return analyzeHandReplay(activeOption.replay, activeOption.seatNames)
    }, [activeOption])

    const safeMoveIndex = useMemo(() => {
        if (!review || review.moves.length === 0) return 0
        return Math.max(0, Math.min(moveIndex, review.moves.length - 1))
    }, [review, moveIndex])

    const activeMove: EvaluatedMove | null = useMemo(() => {
        if (!review || review.moves.length === 0) return null
        return review.moves[safeMoveIndex] ?? null
    }, [review, safeMoveIndex])

    const handsAtMove = useMemo(() => {
        if (!activeOption || !review) return { 0: [], 1: [], 2: [] } as Record<SeatIndex, Card[]>
        return computeHandsAtMove(activeOption.replay, review.moves, safeMoveIndex)
    }, [activeOption, review, safeMoveIndex])

    const { rightSeat, leftSeat } = useMemo(() => {
        if (!activeOption) return { rightSeat: 1 as SeatIndex, leftSeat: 2 as SeatIndex }
        return detectTurnOrder(activeOption.replay)
    }, [activeOption])

    // Keyboard navigation: ArrowLeft / ArrowRight
    useEffect(() => {
        if (activeTab !== 'match' || !review || review.moves.length === 0) return

        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null
            if (target) {
                const tag = target.tagName
                if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
                    return
                }
            }
            if (e.key === 'ArrowLeft') {
                e.preventDefault()
                setMoveIndex(prev => Math.max(0, prev - 1))
            } else if (e.key === 'ArrowRight') {
                e.preventDefault()
                setMoveIndex(prev => Math.min(review.moves.length - 1, prev + 1))
            }
        }

        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [activeTab, review])

    const handleJumpNextMistake = () => {
        if (!review || review.moves.length === 0) return
        const nextAfter = review.moves.findIndex(
            (m, idx) => idx > safeMoveIndex && isMistakeQuality(m.quality)
        )
        if (nextAfter !== -1) {
            setMoveIndex(nextAfter)
            return
        }
        const firstMistake = review.moves.findIndex(m => isMistakeQuality(m.quality))
        if (firstMistake !== -1) {
            setMoveIndex(firstMistake)
        }
    }

    const hasAnyMistake = useMemo(
        () => Boolean(review?.moves.some(m => isMistakeQuality(m.quality))),
        [review]
    )

    // SVG chart geometry
    const chartData = useMemo(() => {
        if (!review || review.moves.length === 0) return null
        const width = 640
        const height = 160
        const padLeft = 40
        const padRight = 14
        const padY = 18

        const finalScore = review.finalScores[0] ?? 0
        const maxAbs = Math.max(
            8,
            ...review.moves.map(m => Math.abs(m.evAfter)),
            Math.abs(finalScore)
        )
        const minVal = -maxAbs
        const maxVal = maxAbs
        const span = maxVal - minVal

        const toX = (idx: number) => {
            if (review.moves.length <= 1) return (padLeft + width - padRight) / 2
            return padLeft + (idx / (review.moves.length - 1)) * (width - padLeft - padRight)
        }
        const toY = (val: number) => {
            return height - padY - ((val - minVal) / span) * (height - padY * 2)
        }

        const zeroY = toY(0)
        const topY = toY(maxVal)
        const bottomY = toY(minVal)
        const maxLabel = Number.isInteger(maxAbs) ? String(maxAbs) : maxAbs.toFixed(1)

        const points = review.moves.map((m, idx) => ({
            idx,
            x: toX(idx),
            y: toY(m.evAfter),
            move: m,
        }))

        const polylinePoints = points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')

        return {
            width,
            height,
            padLeft,
            padRight,
            zeroY,
            topY,
            bottomY,
            maxLabel,
            finalScore,
            points,
            polylinePoints,
        }
    }, [review])

    // Spot Gyakorló derived values
    const activeSpot = CURATED_SPOTS[spotIndex] ?? CURATED_SPOTS[0]
    const spotEvaluations: LegalCardEv[] = useMemo(() => {
        return evaluateSpotLegalCards({
            hand: activeSpot.hand,
            leadCard: activeSpot.leadCard,
            trickCards: activeSpot.trickCards,
            trumpSuit: activeSpot.trumpSuit,
            currentBid: activeSpot.currentBid,
            isBidder: activeSpot.isBidder,
            tricksWon: activeSpot.tricksWon,
        })
    }, [activeSpot])

    const playableSpotCardIds = useMemo(
        () => spotEvaluations.map(e => e.card.id),
        [spotEvaluations]
    )

    const clickedSpotEval = useMemo(
        () => spotEvaluations.find(e => e.card.id === selectedSpotCardId) ?? null,
        [spotEvaluations, selectedSpotCardId]
    )

    const bestSpotEval = spotEvaluations[0] ?? null

    // Table props for Tab 1
    const tableCurrentTrick: TrickCard[] = useMemo(() => {
        if (!activeMove) return []
        return activeMove.tableCards.map(tc => ({
            player_id: `seat-${tc.seat}`,
            card: tc.card,
        }))
    }, [activeMove])

    const bidMovesCount = useMemo(
        () => review?.moves.filter(m => m.trickLabel === 'Licitálás').length ?? 0,
        [review]
    )
    const bidAndDoubleMovesCount = useMemo(
        () =>
            review?.moves.filter(
                m => m.trickLabel === 'Licitálás' || m.trickLabel === 'Jelentés / Kontra'
            ).length ?? 0,
        [review]
    )
    const isBiddingStep = activeMove?.trickLabel === 'Licitálás'
    const isDoubleStep = activeMove?.trickLabel === 'Jelentés / Kontra'

    const biddingHistoryAtMove = useMemo(() => {
        if (!activeOption) return []
        const sliceEnd = isBiddingStep
            ? safeMoveIndex + 1
            : activeOption.replay.bidHistory.length
        return activeOption.replay.bidHistory.slice(0, sliceEnd).map(entry => ({
            player_id: entry.playerId,
            bid:
                entry.action === 'pass' || !entry.bid
                    ? ('pass' as const)
                    : { name: entry.bid.name, baseValue: entry.bid.baseValue },
        }))
    }, [activeOption, isBiddingStep, safeMoveIndex])

    const { currentBidAtMove, bidWinnerIdAtMove } = useMemo(() => {
        if (!activeOption || !review) {
            return { currentBidAtMove: null as Bid | null, bidWinnerIdAtMove: null as string | null }
        }
        if (isBiddingStep) {
            const slice = activeOption.replay.bidHistory.slice(0, safeMoveIndex + 1)
            for (let i = slice.length - 1; i >= 0; i--) {
                const entry = slice[i]
                if ((entry.action === 'place_bid' || entry.action === 'take_talon') && entry.bid) {
                    return {
                        currentBidAtMove: entry.bid,
                        bidWinnerIdAtMove: entry.playerId,
                    }
                }
            }
            return { currentBidAtMove: null, bidWinnerIdAtMove: null }
        }
        return {
            currentBidAtMove: activeOption.replay.finalContract.bid,
            bidWinnerIdAtMove: `seat-${review.bidderSeat}`,
        }
    }, [activeOption, review, isBiddingStep, safeMoveIndex])

    const trumpSuitAtMove = isBiddingStep || !review ? null : review.trumpSuit

    const doublesAtMove = useMemo(() => {
        if (!activeOption || isBiddingStep) return []
        const source = isDoubleStep
            ? activeOption.replay.doubles.slice(0, Math.max(0, safeMoveIndex - bidMovesCount + 1))
            : activeOption.replay.doubles
        return source.map(d => ({
            player_id: d.playerId,
            type: d.type,
            ...(d.component ? { component: d.component } : {}),
        }))
    }, [activeOption, isBiddingStep, isDoubleStep, safeMoveIndex, bidMovesCount])

    const announcementsAtMove = useMemo(() => {
        if (!activeOption || isBiddingStep) return []
        return activeOption.replay.announcements.map(a => ({
            player_id: a.playerId,
            type: a.type,
            suit: a.suit,
        }))
    }, [activeOption, isBiddingStep])

    const talonCountAtMove = activeOption ? activeOption.replay.talon.length : 2

    const activeTrickObj = useMemo(() => {
        if (!activeOption || !activeMove || isBiddingStep || isDoubleStep) return null
        const trickIdx = Math.floor((safeMoveIndex - bidAndDoubleMovesCount) / 3)
        return activeOption.replay.tricks[trickIdx] ?? null
    }, [activeOption, activeMove, isBiddingStep, isDoubleStep, safeMoveIndex, bidAndDoubleMovesCount])

    const tableTrickWinnerId =
        activeMove && activeMove.tableCards.length === 3 && activeTrickObj
            ? `seat-${activeTrickObj.winnerSeat}`
            : null

    const tablePlayerNames: Record<string, string> = activeOption
        ? {
              'seat-0': activeOption.seatNames[0],
              'seat-1': activeOption.seatNames[1],
              'seat-2': activeOption.seatNames[2],
          }
        : { 'seat-0': 'Te', 'seat-1': 'Bot Béla', 'seat-2': 'Bot Klári' }

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100">
            {/* Top Bar */}
            <header className="border-b border-white/10 bg-slate-900/90 backdrop-blur-md sticky top-0 z-30">
                <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <Link
                            href="/dashboard"
                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-bold transition"
                        >
                            ← Főoldal
                        </Link>
                        <Link
                            href="/practice"
                            className="px-3 py-1.5 rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold transition"
                        >
                            🤖 Gyakorlás
                        </Link>
                        <div>
                            <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                                🧠 GTO / EV Értékelő
                            </h1>
                            <p className="text-[11px] text-slate-400 hidden sm:block">
                                Chess.com stílusú meccselemzés és Ulti spot gyakorló
                            </p>
                        </div>
                    </div>

                    {/* Tab Switcher */}
                    <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-white/10">
                        <button
                            type="button"
                            onClick={() => setActiveTab('match')}
                            className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition cursor-pointer ${
                                activeTab === 'match'
                                    ? 'bg-indigo-600 text-white shadow'
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                            }`}
                        >
                            📊 Teljes Meccs Értékelés
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('spots')}
                            className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition cursor-pointer ${
                                activeTab === 'spots'
                                    ? 'bg-indigo-600 text-white shadow'
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                            }`}
                        >
                            🎯 Spot Gyakorló
                        </button>
                    </div>
                </div>
            </header>

            <main className="max-w-7xl mx-auto px-4 py-6">
                {activeTab === 'match' && activeOption && review && (
                    <div className="space-y-6">
                        {/* Match Selector + Contract Summary */}
                        <div className="bg-slate-900 border border-white/10 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div className="flex-1 min-w-0">
                                <label
                                    htmlFor="replay-selector"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5"
                                >
                                    Elemzendő leosztás ({practiceReplays.length} saját gyakorlás + {benchmarkReplays.length} benchmark)
                                </label>
                                <select
                                    id="replay-selector"
                                    value={activeOption.id}
                                    onChange={e => {
                                        setSelectedReplayId(e.target.value)
                                        setMoveIndex(0)
                                    }}
                                    className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2.5 text-sm font-semibold text-white outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                    {replayOptions.map(opt => (
                                        <option key={opt.id} value={opt.id}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-xs">
                                <div className="bg-slate-950 border border-white/10 rounded-xl px-3 py-2">
                                    <span className="text-slate-400 block">Vállalás</span>
                                    <strong className="text-amber-300 text-sm">
                                        {review.contractName}
                                    </strong>
                                </div>
                                <div className="bg-slate-950 border border-white/10 rounded-xl px-3 py-2">
                                    <span className="text-slate-400 block">Adu</span>
                                    <strong className="text-white text-sm">
                                        {review.trumpSuit ? SUIT_LABELS[review.trumpSuit] : 'Színnélküli'}
                                    </strong>
                                </div>
                                <div className="bg-slate-950 border border-white/10 rounded-xl px-3 py-2">
                                    <span className="text-slate-400 block">Felvevő</span>
                                    <strong className="text-emerald-300 text-sm">
                                        {activeOption.seatNames[review.bidderSeat]}
                                    </strong>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowAllHands(prev => !prev)}
                                    className={`px-3 py-2 rounded-xl text-xs font-semibold transition border ${
                                        showAllHands
                                            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                                    }`}
                                >
                                    👁️ Összes kéz mutatása
                                </button>
                            </div>
                        </div>

                        {/* 3-Player Accuracy Cards */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {review.accuracy.map(acc => {
                                const finalScore = review.finalScores[acc.seat] ?? 0
                                const isBidder = acc.seat === review.bidderSeat
                                return (
                                    <div
                                        key={acc.seat}
                                        className="bg-slate-900 border border-white/10 rounded-2xl p-4 flex items-center justify-between gap-4"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-bold text-sm text-white truncate">
                                                    {acc.name}
                                                </span>
                                                {isBidder && (
                                                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-400 text-slate-950">
                                                        Felvevő
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-xs text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                                                <span className="text-emerald-400 font-semibold">
                                                    Remek: {acc.bestCount}
                                                </span>
                                                <span className="text-amber-400 font-semibold">
                                                    Pontatlanság: {acc.inaccuracyCount}
                                                </span>
                                                <span className="text-rose-400 font-semibold">
                                                    Baki: {acc.blunderCount}
                                                </span>
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-1">
                                                Átl. pontveszteség / lépés: {acc.avgEvLoss.toFixed(2)} pont • Végeredmény:{' '}
                                                <span
                                                    className={
                                                        finalScore >= 0
                                                            ? 'text-emerald-400 font-bold'
                                                            : 'text-rose-400 font-bold'
                                                    }
                                                >
                                                    {finalScore > 0 ? `+${finalScore}` : finalScore}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="shrink-0 text-right">
                                            <div className="text-2xl font-black text-indigo-400">
                                                {acc.accuracyPct.toFixed(1)}%
                                            </div>
                                            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                                                Pontosság
                                            </div>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>

                        {/* Main Split: Table + Hand on Left, EV Graph + Move Eval + Move List on Right */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                            {/* Left: Existing <Table /> + <Hand /> */}
                            <div className="lg:col-span-7 min-w-0 overflow-hidden bg-slate-900 border border-white/10 rounded-2xl p-4 flex flex-col items-center gap-3">
                                {/* Compact Revealed Opponent Hands (above Table so <Table /> keeps full width in split view) */}
                                {showAllHands && (
                                    <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {([leftSeat, rightSeat] as SeatIndex[]).map(seat => (
                                            <div
                                                key={seat}
                                                className="bg-black/50 border border-amber-500/30 rounded-xl p-2 flex items-center gap-2 overflow-x-auto"
                                            >
                                                <span className="text-xs font-bold text-amber-300 shrink-0">
                                                    {activeOption.seatNames[seat]} ({handsAtMove[seat].length}):
                                                </span>
                                                <div className="flex -space-x-5 pr-2">
                                                    {sortCards(handsAtMove[seat]).map(card => (
                                                        <PlayingCard
                                                            key={card.id}
                                                            card={card}
                                                            className="w-10 sm:w-11 md:w-11 rounded-lg"
                                                        />
                                                    ))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <div className="w-full">
                                    <div className="w-full min-w-0">
                                        <Table
                                            currentTrick={tableCurrentTrick}
                                            trumpSuit={trumpSuitAtMove}
                                            talonCount={talonCountAtMove}
                                            currentBid={currentBidAtMove}
                                            announcements={announcementsAtMove}
                                            doubles={doublesAtMove}
                                            leftPlayer={{
                                                id: `seat-${leftSeat}`,
                                                name: activeOption.seatNames[leftSeat],
                                                cardCount: handsAtMove[leftSeat].length,
                                            }}
                                            rightPlayer={{
                                                id: `seat-${rightSeat}`,
                                                name: activeOption.seatNames[rightSeat],
                                                cardCount: handsAtMove[rightSeat].length,
                                            }}
                                            bidWinnerId={bidWinnerIdAtMove}
                                            activePlayerId={activeMove ? `seat-${activeMove.seat}` : null}
                                            isBidding={isBiddingStep}
                                            biddingHistory={biddingHistoryAtMove}
                                            playerNames={tablePlayerNames}
                                            myId="seat-0"
                                            trickWinnerId={tableTrickWinnerId}
                                            gameStatus={
                                                isBiddingStep
                                                    ? 'bidding'
                                                    : isDoubleStep
                                                        ? 'announce'
                                                        : safeMoveIndex >= review.moves.length - 1
                                                            ? 'finished'
                                                            : 'playing'
                                            }
                                            tricksCompleted={
                                                isBiddingStep || isDoubleStep
                                                    ? 0
                                                    : Math.max(
                                                          0,
                                                          Math.floor(
                                                              (safeMoveIndex - bidAndDoubleMovesCount) / 3
                                                          )
                                                      )
                                            }
                                        />
                                    </div>
                                </div>

                                <div className="w-full max-w-full overflow-hidden mt-2 pt-2 border-t border-white/10">
                                    <div className="text-center text-xs font-bold text-slate-400">
                                        {activeOption.seatNames[0]} megmaradt lapjai ({handsAtMove[0].length} db)
                                    </div>
                                    <Hand
                                        cards={handsAtMove[0]}
                                        disabled
                                        dimWhenDisabled={false}
                                        compact
                                    />
                                </div>
                            </div>

                            {/* Right: EV Graph, Controls, Move Evaluation, All Moves */}
                            <div className="lg:col-span-5 space-y-4">
                                {/* Várható pontszám SVG Graph + Navigation */}
                                <div className="bg-slate-900 border border-white/10 rounded-2xl p-4 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h2 className="text-sm font-black tracking-wide text-slate-200">
                                            📈 Várható pontszámod alakulása a meccs során
                                        </h2>
                                        <span className="text-xs text-slate-400">
                                            Lépés: {safeMoveIndex + 1} / {review.moves.length} (← / →)
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-950/70 border border-white/10 rounded-xl px-3 py-2">
                                        <span className="text-slate-300">
                                            Aktuális várható pont:{' '}
                                            <strong
                                                className={
                                                    (activeMove?.evAfter ?? 0) >= 0
                                                        ? 'text-emerald-400'
                                                        : 'text-rose-400'
                                                }
                                            >
                                                {formatSignedEv(activeMove?.evAfter ?? 0)} pont
                                            </strong>
                                        </span>
                                        <span className="text-slate-300">
                                            Végeredmény:{' '}
                                            <strong
                                                className={
                                                    (review.finalScores[0] ?? 0) >= 0
                                                        ? 'text-emerald-400'
                                                        : 'text-rose-400'
                                                }
                                            >
                                                {(review.finalScores[0] ?? 0) > 0
                                                    ? `+${review.finalScores[0]}`
                                                    : (review.finalScores[0] ?? 0)}{' '}
                                                pont
                                            </strong>
                                        </span>
                                    </div>

                                    {chartData && (
                                        <div className="w-full bg-slate-950 rounded-xl border border-white/10 p-2">
                                            <svg
                                                viewBox={`0 0 ${chartData.width} ${chartData.height}`}
                                                className="w-full h-36 overflow-visible"
                                                role="img"
                                                aria-label="Várható pontszám grafikon"
                                            >
                                                {/* Y-axis labels */}
                                                <text
                                                    x={chartData.padLeft - 6}
                                                    y={chartData.topY + 4}
                                                    textAnchor="end"
                                                    fill="#94a3b8"
                                                    fontSize="11"
                                                    fontFamily="monospace"
                                                >
                                                    +{chartData.maxLabel}
                                                </text>
                                                <text
                                                    x={chartData.padLeft - 6}
                                                    y={chartData.zeroY + 4}
                                                    textAnchor="end"
                                                    fill="#94a3b8"
                                                    fontSize="11"
                                                    fontFamily="monospace"
                                                >
                                                    0
                                                </text>
                                                <text
                                                    x={chartData.padLeft - 6}
                                                    y={chartData.bottomY + 4}
                                                    textAnchor="end"
                                                    fill="#94a3b8"
                                                    fontSize="11"
                                                    fontFamily="monospace"
                                                >
                                                    -{chartData.maxLabel}
                                                </text>

                                                {/* Top & bottom subtle bounds */}
                                                <line
                                                    x1={chartData.padLeft}
                                                    y1={chartData.topY}
                                                    x2={chartData.width - chartData.padRight}
                                                    y2={chartData.topY}
                                                    stroke="#1e293b"
                                                    strokeDasharray="2 4"
                                                    strokeWidth={1}
                                                />
                                                <line
                                                    x1={chartData.padLeft}
                                                    y1={chartData.bottomY}
                                                    x2={chartData.width - chartData.padRight}
                                                    y2={chartData.bottomY}
                                                    stroke="#1e293b"
                                                    strokeDasharray="2 4"
                                                    strokeWidth={1}
                                                />

                                                {/* Zero reference line */}
                                                <line
                                                    x1={chartData.padLeft}
                                                    y1={chartData.zeroY}
                                                    x2={chartData.width - chartData.padRight}
                                                    y2={chartData.zeroY}
                                                    stroke="#475569"
                                                    strokeDasharray="4 4"
                                                    strokeWidth={1.2}
                                                />

                                                {/* Active vertical guide */}
                                                {chartData.points[safeMoveIndex] && (
                                                    <line
                                                        x1={chartData.points[safeMoveIndex].x}
                                                        y1={10}
                                                        x2={chartData.points[safeMoveIndex].x}
                                                        y2={chartData.height - 10}
                                                        stroke="#818cf8"
                                                        strokeWidth={1.5}
                                                        strokeDasharray="3 3"
                                                    />
                                                )}

                                                {/* Point trajectory */}
                                                <polyline
                                                    fill="none"
                                                    stroke="#818cf8"
                                                    strokeWidth={2.5}
                                                    points={chartData.polylinePoints}
                                                />

                                                {/* Clickable move dots */}
                                                {chartData.points.map(pt => {
                                                    const isCurrent = pt.idx === safeMoveIndex
                                                    const color = QUALITY_META[pt.move.quality].dotColor
                                                    return (
                                                        <circle
                                                            key={pt.move.index}
                                                            cx={pt.x}
                                                            cy={pt.y}
                                                            r={isCurrent ? 6.5 : 4}
                                                            fill={color}
                                                            stroke={isCurrent ? '#ffffff' : '#0f172a'}
                                                            strokeWidth={isCurrent ? 2.5 : 1.5}
                                                            className="cursor-pointer transition-all"
                                                            onClick={() => setMoveIndex(pt.idx)}
                                                        >
                                                            <title>
                                                                {`${pt.move.num} ${pt.move.playerName}: ${pt.move.cardText} (Várható pont: ${formatSignedEv(pt.move.evAfter)} pont)`}
                                                            </title>
                                                        </circle>
                                                    )
                                                })}
                                            </svg>
                                        </div>
                                    )}

                                    {/* Navigation buttons */}
                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setMoveIndex(prev => Math.max(0, prev - 1))}
                                            disabled={safeMoveIndex === 0}
                                            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-bold text-white transition cursor-pointer"
                                        >
                                            ◀ Előző
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setMoveIndex(prev =>
                                                    Math.min(review.moves.length - 1, prev + 1)
                                                )
                                            }
                                            disabled={safeMoveIndex >= review.moves.length - 1}
                                            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-bold text-white transition cursor-pointer"
                                        >
                                            Következő ▶
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleJumpNextMistake}
                                            disabled={!hasAnyMistake}
                                            className="ml-auto px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 disabled:opacity-40 text-xs font-bold text-amber-200 transition cursor-pointer"
                                        >
                                            ⚠️ Következő hiba
                                        </button>
                                    </div>
                                </div>

                                {/* Current Move Evaluation */}
                                {activeMove && (
                                    <div className="bg-slate-900 border border-white/10 rounded-2xl p-4 space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <div>
                                                <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                                    Lépés Értékelése • {activeMove.trickLabel} ({activeMove.num})
                                                </div>
                                                <div className="text-base font-black text-white mt-0.5">
                                                    {activeMove.playerName}: {activeMove.cardText}
                                                </div>
                                            </div>
                                            <span
                                                className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                                                    QUALITY_META[activeMove.quality].badgeClass
                                                }`}
                                            >
                                                {QUALITY_META[activeMove.quality].label}
                                            </span>
                                        </div>

                                        <div className="bg-slate-950 border border-white/10 rounded-xl p-3 text-xs space-y-1.5">
                                            <div className="flex flex-wrap items-center justify-between gap-1">
                                                <span className="text-slate-400">Várható pont:</span>
                                                <span className="font-bold text-white">
                                                    {formatSignedEv(activeMove.evBefore)} →{' '}
                                                    {formatSignedEv(activeMove.evAfter)} (
                                                    {formatSignedEv(activeMove.evDelta)} pont •{' '}
                                                    {formatEvDeltaDirection(activeMove.evDelta)})
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span className="text-slate-400">Optimális lépéshez képest:</span>
                                                <span
                                                    className={`font-bold ${
                                                        activeMove.evLoss > 0
                                                            ? 'text-rose-300'
                                                            : 'text-emerald-300'
                                                    }`}
                                                >
                                                    {activeMove.evLoss > 0
                                                        ? `-${activeMove.evLoss.toFixed(2)} pont`
                                                        : '0.00 pont'}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span className="text-slate-400">GTO ajánlott lépés:</span>
                                                <span className="font-bold text-emerald-300">
                                                    {activeMove.bestAltText}
                                                </span>
                                            </div>
                                            {activeMove.reason && (
                                                <div className="text-slate-300 pt-1 border-t border-white/10">
                                                    {activeMove.reason}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Scrollable All Moves List */}
                                <div className="bg-slate-900 border border-white/10 rounded-2xl p-4">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                                        Összes Lépés ({review.moves.length})
                                    </h3>
                                    <div className="max-h-64 overflow-y-auto space-y-1 pr-1">
                                        {review.moves.map((m, idx) => {
                                            const isSelected = idx === safeMoveIndex
                                            const qMeta = QUALITY_META[m.quality]
                                            return (
                                                <button
                                                    key={m.index}
                                                    type="button"
                                                    onClick={() => setMoveIndex(idx)}
                                                    className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                                                        isSelected
                                                            ? 'bg-indigo-600/30 border border-indigo-400/60 text-white'
                                                            : 'bg-slate-950/70 hover:bg-slate-800 border border-transparent text-slate-300'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <span className="text-slate-500 font-mono w-8 shrink-0">
                                                            {m.num}
                                                        </span>
                                                        <span className="font-semibold truncate">
                                                            {m.playerName}: {m.cardText}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${qMeta.badgeClass}`}
                                                        >
                                                            {qMeta.label}
                                                        </span>
                                                        <span className="font-mono text-[11px] text-slate-400 w-12 text-right">
                                                            {formatSignedEv(m.evAfter)}
                                                        </span>
                                                    </div>
                                                </button>
                                            )
                                        })}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'spots' && (
                    <div className="space-y-6">
                        {/* Spot Selector */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {CURATED_SPOTS.map((spot, idx) => {
                                const isActive = idx === spotIndex
                                return (
                                    <button
                                        key={spot.id}
                                        type="button"
                                        onClick={() => {
                                            setSpotIndex(idx)
                                            setSelectedSpotCardId(undefined)
                                        }}
                                        className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
                                            isActive
                                                ? 'bg-indigo-600/25 border-indigo-400 text-white shadow-lg'
                                                : 'bg-slate-900 border-white/10 text-slate-300 hover:bg-slate-800'
                                        }`}
                                    >
                                        <div className="text-xs font-bold text-indigo-300 mb-1">
                                            {spot.contractLabel}
                                        </div>
                                        <div className="font-black text-sm">{spot.title}</div>
                                        <div className="text-xs text-slate-400 mt-1 line-clamp-2">
                                            {spot.subtitle}
                                        </div>
                                    </button>
                                )
                            })}
                        </div>

                        {/* Spot Board + Interactive Hand + EV Table */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                            <div className="lg:col-span-7 bg-slate-900 border border-white/10 rounded-2xl p-4 flex flex-col items-center">
                                <div className="w-full mb-3 text-center">
                                    <h2 className="text-lg font-black text-white">{activeSpot.title}</h2>
                                    <p className="text-xs text-slate-300 mt-1">{activeSpot.subtitle}</p>
                                </div>

                                <Table
                                    currentTrick={activeSpot.trickCards}
                                    trumpSuit={activeSpot.trumpSuit}
                                    talonCount={2}
                                    currentBid={activeSpot.currentBid}
                                    leftPlayer={{
                                        id: 'seat-2',
                                        name: activeSpot.leftPlayerName,
                                        cardCount: activeSpot.leftCardCount,
                                    }}
                                    rightPlayer={{
                                        id: 'seat-1',
                                        name: activeSpot.rightPlayerName,
                                        cardCount: activeSpot.rightCardCount,
                                    }}
                                    bidWinnerId={activeSpot.bidWinnerId}
                                    activePlayerId="seat-0"
                                    playerNames={{
                                        'seat-0': 'Te',
                                        'seat-1': activeSpot.rightPlayerName,
                                        'seat-2': activeSpot.leftPlayerName,
                                    }}
                                    myId="seat-0"
                                    gameStatus="playing"
                                    tricksCompleted={activeSpot.tricksCompleted}
                                />

                                <div className="w-full max-w-full overflow-hidden mt-2 pt-2 border-t border-white/10">
                                    <div className="text-center text-xs font-bold text-emerald-300">
                                        Kattints egy szabályos lapra a kezedben a várható pontszám kiértékeléséhez!
                                    </div>
                                    <Hand
                                        cards={activeSpot.hand}
                                        onPlayCard={card => setSelectedSpotCardId(card.id)}
                                        playableCardIds={playableSpotCardIds}
                                        selectedCardId={selectedSpotCardId}
                                        compact
                                    />
                                </div>
                            </div>

                            {/* Spot Pontszám Table */}
                            <div className="lg:col-span-5 bg-slate-900 border border-white/10 rounded-2xl p-4 space-y-4">
                                <h3 className="text-sm font-black uppercase tracking-wider text-slate-300">
                                    Spot Pontszám Elemzés
                                </h3>

                                {!clickedSpotEval ? (
                                    <div className="bg-slate-950 border border-white/10 rounded-xl p-6 text-center text-sm text-slate-400">
                                        Válassz egy játszható lapot a bal oldali kezedből a GTO / várható pont táblázat megjelenítéséhez.
                                    </div>
                                ) : (
                                    <>
                                        <div
                                            className={`p-3.5 rounded-xl border text-xs ${
                                                clickedSpotEval.evLoss <= 0.25
                                                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                                                    : clickedSpotEval.evLoss <= 1.5
                                                      ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                                                      : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                                            }`}
                                        >
                                            <div className="font-black text-sm mb-1">
                                                Választott lap: {formatCardLabel(clickedSpotEval.card)}
                                            </div>
                                            <div>
                                                Várható pont: <strong>{formatSignedEv(clickedSpotEval.ev)} pont</strong> • Pontveszteség:{' '}
                                                <strong>-{clickedSpotEval.evLoss.toFixed(2)} pont</strong> • GTO:{' '}
                                                <strong>{clickedSpotEval.gtoPct.toFixed(1)}%</strong>
                                            </div>
                                            {bestSpotEval && clickedSpotEval.card.id !== bestSpotEval.card.id && (
                                                <div className="mt-1 text-white/90">
                                                    Legjobb GTO lépés: <strong>{formatCardLabel(bestSpotEval.card)}</strong>
                                                </div>
                                            )}
                                        </div>

                                        <div className="overflow-x-auto">
                                            <table className="w-full text-xs text-left border-collapse">
                                                <thead>
                                                    <tr className="border-b border-white/10 text-slate-400">
                                                        <th className="py-2 pr-2 font-bold">Lap</th>
                                                        <th className="py-2 px-2 font-bold text-right">Várható pont</th>
                                                        <th className="py-2 px-2 font-bold text-right">Pontveszteség</th>
                                                        <th className="py-2 px-2 font-bold text-right">GTO %</th>
                                                        <th className="py-2 pl-2 font-bold">Indoklás</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-white/5">
                                                    {spotEvaluations.map((evRow, idx) => {
                                                        const isClicked = evRow.card.id === selectedSpotCardId
                                                        const isBest = idx === 0
                                                        return (
                                                            <tr
                                                                key={evRow.card.id}
                                                                className={
                                                                    isClicked
                                                                        ? 'bg-indigo-600/25 text-white'
                                                                        : isBest
                                                                          ? 'bg-emerald-500/10 text-emerald-100'
                                                                          : 'text-slate-300'
                                                                }
                                                            >
                                                                <td className="py-2.5 pr-2 font-bold whitespace-nowrap">
                                                                    {formatCardLabel(evRow.card)}
                                                                    {isBest && (
                                                                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300">
                                                                            GTO
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="py-2.5 px-2 text-right font-mono">
                                                                    {formatSignedEv(evRow.ev)}
                                                                </td>
                                                                <td className="py-2.5 px-2 text-right font-mono text-rose-300">
                                                                    {evRow.evLoss > 0 ? `-${evRow.evLoss.toFixed(2)}` : '0.00'}
                                                                </td>
                                                                <td className="py-2.5 px-2 text-right font-mono text-indigo-300">
                                                                    {evRow.gtoPct.toFixed(1)}%
                                                                </td>
                                                                <td className="py-2.5 pl-2 text-slate-300">
                                                                    {evRow.reason}
                                                                </td>
                                                            </tr>
                                                        )
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </main>
        </div>
    )
}
