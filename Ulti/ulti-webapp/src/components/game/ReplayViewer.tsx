'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Card, Suit } from '@/lib/game/deck'
import {
    HandReplay,
    SeatIndex,
    TrickCardReplay,
} from '@/lib/game/benchmark'
import { PlayingCard } from '@/components/game/Card'
import { Table } from '@/components/game/Table'

interface ReplayViewerProps {
    replay: HandReplay
    onClose?: () => void
}

type ReplayPhase =
    | 'deal'
    | 'bidding'
    | 'talon'
    | 'announcement'
    | 'play'
    | 'final'

interface TableAnnouncement {
    player_id: string
    type: string
    suit: string
}

interface TableDouble {
    player_id: string
    type: string
}

interface TableBiddingHistoryEntry {
    player_id: string
    bid: { name?: string } | 'pass'
}

interface ReplayStep {
    index: number
    phase: ReplayPhase
    description: string
    hands: Record<SeatIndex, Card[]>
    tableCards: TrickCardReplay[]
    droppedTalon: Card[]
    highestBidLabel: string | null
    biddingHistory: TableBiddingHistoryEntry[]
    announcements: TableAnnouncement[]
    doubles: TableDouble[]
    trickInfo?: {
        trickNumber: number
        leadSeat: SeatIndex
        winnerSeat?: SeatIndex
        points?: number
    }
    activeSeat?: SeatIndex
}

const PLAYER_NAMES: Record<string, string> = {
    'seat-0': 'Bot 0',
    'seat-1': 'Bot Béla',
    'seat-2': 'Bot Klári',
}

const SEAT_NAMES: Record<SeatIndex, string> = {
    0: '0. hely (Bot 0)',
    1: '1. hely (Bot Béla)',
    2: '2. hely (Bot Klári)',
}

const SUIT_LABELS: Record<Suit, string> = {
    piros: 'Piros',
    tok: 'Tök',
    zold: 'Zöld',
    makk: 'Makk',
}

function formatSuit(suit: Suit | null | undefined): string {
    if (!suit) return 'Színnélküli'
    return SUIT_LABELS[suit]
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

function getSideFanTransform(idx: number, total: number): string {
    const t = idx - (total - 1) / 2
    const angle = t * 3.8
    const yOffset = Math.round(t * t * 1.1)
    return `rotate(${angle}deg) translateY(${yOffset}px)`
}

function cloneHands(hands: Record<SeatIndex, Card[]>): Record<SeatIndex, Card[]> {
    return {
        0: [...hands[0]],
        1: [...hands[1]],
        2: [...hands[2]],
    }
}

function buildReplaySteps(replay: HandReplay): ReplayStep[] {
    const steps: ReplayStep[] = []
    let currentHands = cloneHands(replay.initialHands)
    let highestBidLabel: string | null = null
    const cumulativeBiddingHistory: TableBiddingHistoryEntry[] = []

    // Step 0: Initial deal
    steps.push({
        index: 0,
        phase: 'deal',
        description: 'Kezdő leosztás (0. hely: 12 lap, 1. hely: 10 lap, 2. hely: 10 lap).',
        hands: cloneHands(currentHands),
        tableCards: [],
        droppedTalon: [],
        highestBidLabel: null,
        biddingHistory: [],
        announcements: [],
        doubles: [],
    })

    // Bidding steps
    for (const entry of replay.bidHistory) {
        let desc = ''
        if (entry.action === 'place_bid' && entry.bid) {
            highestBidLabel = entry.bid.name
            desc = `${SEAT_NAMES[entry.seat]} licitált: ${entry.bid.name}`
            cumulativeBiddingHistory.push({
                player_id: entry.playerId,
                bid: { name: entry.bid.name },
            })
        } else if (entry.action === 'take_talon') {
            desc = `${SEAT_NAMES[entry.seat]} felvette a talont`
            if (entry.bid) {
                highestBidLabel = entry.bid.name
                cumulativeBiddingHistory.push({
                    player_id: entry.playerId,
                    bid: { name: entry.bid.name },
                })
            }
        } else {
            desc = `${SEAT_NAMES[entry.seat]} passzolt`
            cumulativeBiddingHistory.push({
                player_id: entry.playerId,
                bid: 'pass',
            })
        }

        steps.push({
            index: steps.length,
            phase: 'bidding',
            description: desc,
            hands: cloneHands(currentHands),
            tableCards: [],
            droppedTalon: [],
            highestBidLabel,
            biddingHistory: [...cumulativeBiddingHistory],
            announcements: [],
            doubles: [],
            activeSeat: entry.seat,
        })
    }

    // Talon drop step: derive each seat's exact 10-card post-talon hand from the cards they play in tricks
    const bidderSeat = replay.finalContract.bidderSeat
    const postTalonHands: Record<SeatIndex, Card[]> = { 0: [], 1: [], 2: [] }
    for (const trick of replay.tricks) {
        for (const play of trick.cards) {
            postTalonHands[play.seat].push(play.card)
        }
    }
    currentHands = {
        0: postTalonHands[0],
        1: postTalonHands[1],
        2: postTalonHands[2],
    }

    steps.push({
        index: steps.length,
        phase: 'talon',
        description: `${SEAT_NAMES[bidderSeat]} letette a 2 talon lapot. Végső vállalás: ${replay.finalContract.bid.name} (${formatSuit(replay.finalContract.trumpSuit)}).`,
        hands: cloneHands(currentHands),
        tableCards: [],
        droppedTalon: [...replay.talon],
        highestBidLabel: replay.finalContract.bid.name,
        biddingHistory: [...cumulativeBiddingHistory],
        announcements: [],
        doubles: [],
        activeSeat: bidderSeat,
    })

    // Announcement steps (20 / 40) + Doubles (kontra / rekontra)
    const cumulativeAnnouncements: TableAnnouncement[] = []
    const cumulativeDoubles: TableDouble[] = []

    for (const ann of replay.announcements) {
        cumulativeAnnouncements.push({
            player_id: ann.playerId,
            suit: ann.suit,
            type: ann.type,
        })
        steps.push({
            index: steps.length,
            phase: 'announcement',
            description: `${SEAT_NAMES[ann.seat]} bemondta: ${ann.type} (${formatSuit(ann.suit)})`,
            hands: cloneHands(currentHands),
            tableCards: [],
            droppedTalon: [...replay.talon],
            highestBidLabel: replay.finalContract.bid.name,
            biddingHistory: [...cumulativeBiddingHistory],
            announcements: [...cumulativeAnnouncements],
            doubles: [...cumulativeDoubles],
            activeSeat: ann.seat,
        })
    }

    for (const dbl of replay.doubles ?? []) {
        cumulativeDoubles.push({
            player_id: dbl.playerId,
            type: dbl.type,
        })
        steps.push({
            index: steps.length,
            phase: 'announcement',
            description: `${SEAT_NAMES[dbl.seat]} bemondta: ${dbl.type.toUpperCase()}!`,
            hands: cloneHands(currentHands),
            tableCards: [],
            droppedTalon: [...replay.talon],
            highestBidLabel: replay.finalContract.bid.name,
            biddingHistory: [...cumulativeBiddingHistory],
            announcements: [...cumulativeAnnouncements],
            doubles: [...cumulativeDoubles],
            activeSeat: dbl.seat,
        })
    }

    // Card play steps (1 card per step)
    for (const trick of replay.tricks) {
        const tableCards: TrickCardReplay[] = []
        for (let i = 0; i < trick.cards.length; i++) {
            const play = trick.cards[i]
            currentHands = {
                ...currentHands,
                [play.seat]: currentHands[play.seat].filter(c => c.id !== play.card.id),
            }
            tableCards.push(play)

            const isThirdCard = i === trick.cards.length - 1
            const desc = isThirdCard
                ? `${trick.trickIndex + 1}. ütés: ${SEAT_NAMES[play.seat]} hívása/lapja • Ütést vitte: ${SEAT_NAMES[trick.winnerSeat]} (+${trick.points} pont)`
                : `${trick.trickIndex + 1}. ütés: ${SEAT_NAMES[play.seat]} kijátszotta a lapját`

            steps.push({
                index: steps.length,
                phase: 'play',
                description: desc,
                hands: cloneHands(currentHands),
                tableCards: [...tableCards],
                droppedTalon: [...replay.talon],
                highestBidLabel: replay.finalContract.bid.name,
                biddingHistory: [...cumulativeBiddingHistory],
                announcements: [...cumulativeAnnouncements],
                doubles: [...cumulativeDoubles],
                activeSeat: play.seat,
                trickInfo: {
                    trickNumber: trick.trickIndex + 1,
                    leadSeat: trick.leadSeat,
                    winnerSeat: isThirdCard ? trick.winnerSeat : undefined,
                    points: isThirdCard ? trick.points : undefined,
                },
            })
        }
    }

    // Final step
    steps.push({
        index: steps.length,
        phase: 'final',
        description: `Játék vége! ${replay.bidderWon ? 'A felvevő nyert' : 'A felvevő bukott'} (${replay.finalContract.bid.name}).`,
        hands: cloneHands(currentHands),
        tableCards: [],
        droppedTalon: [...replay.talon],
        highestBidLabel: replay.finalContract.bid.name,
        biddingHistory: [...cumulativeBiddingHistory],
        announcements: [...cumulativeAnnouncements],
        doubles: [...cumulativeDoubles],
    })

    return steps
}

export function ReplayViewer({ replay, onClose }: ReplayViewerProps) {
    return <ReplayViewerContent key={replay.dealId} replay={replay} onClose={onClose} />
}

function ReplayViewerContent({ replay, onClose }: ReplayViewerProps) {
    const steps = useMemo(() => buildReplaySteps(replay), [replay])
    const [stepIndex, setStepIndex] = useState(0)
    const [isPlaying, setIsPlaying] = useState(false)
    const [playbackSpeedMs, setPlaybackSpeedMs] = useState(1000)
    const [showAllHands, setShowAllHands] = useState(true)
    const [showWonTricks, setShowWonTricks] = useState(false)

    const effectiveIsPlaying = isPlaying && stepIndex < steps.length - 1

    useEffect(() => {
        if (!effectiveIsPlaying) return
        const timer = setTimeout(() => {
            setStepIndex(prev => {
                const next = Math.min(steps.length - 1, prev + 1)
                if (next >= steps.length - 1) {
                    setIsPlaying(false)
                }
                return next
            })
        }, playbackSpeedMs)
        return () => clearTimeout(timer)
    }, [effectiveIsPlaying, stepIndex, steps.length, playbackSpeedMs])

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'ArrowLeft') {
                e.preventDefault()
                setIsPlaying(false)
                setStepIndex(prev => Math.max(0, prev - 1))
            } else if (e.key === 'ArrowRight') {
                e.preventDefault()
                setIsPlaying(false)
                setStepIndex(prev => Math.min(steps.length - 1, prev + 1))
            } else if (e.key === ' ') {
                e.preventDefault()
                setIsPlaying(prev => !prev)
            } else if (e.key === 'Escape' && onClose) {
                onClose()
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [steps.length, onClose])

    const currentStep = steps[stepIndex] || steps[0]
    const totalSteps = steps.length
    const isBidding = currentStep.phase === 'bidding' || currentStep.phase === 'deal'

    const completedTricks = useMemo(() => {
        const completedCount = steps
            .slice(0, stepIndex + 1)
            .filter(s => s.phase === 'play' && s.trickInfo?.winnerSeat !== undefined).length
        return replay.tricks.slice(0, completedCount)
    }, [steps, stepIndex, replay.tricks])

    const tricksBySeat = useMemo(() => {
        const grouped: Record<SeatIndex, { tricks: typeof completedTricks; points: number }> = {
            0: { tricks: [], points: 0 },
            1: { tricks: [], points: 0 },
            2: { tricks: [], points: 0 },
        }
        for (const trick of completedTricks) {
            grouped[trick.winnerSeat].tricks.push(trick)
            grouped[trick.winnerSeat].points += trick.points
        }
        return grouped
    }, [completedTricks])

    const currentTrickForTable = currentStep.tableCards.map(tc => ({
        player_id: tc.playerId,
        card: tc.card,
    }))

    const trickWinnerId =
        currentStep.phase === 'play' && currentStep.trickInfo?.winnerSeat !== undefined
            ? `seat-${currentStep.trickInfo.winnerSeat}`
            : null

    const seat0Role: 'bidder' | 'defender' | null = replay.finalContract.bidderId
        ? replay.finalContract.bidderId === 'seat-0'
            ? 'bidder'
            : 'defender'
        : null

    const seat0LatestBidLabel = (() => {
        if (!isBidding || currentStep.biddingHistory.length === 0) return null
        for (let i = currentStep.biddingHistory.length - 1; i >= 0; i--) {
            if (currentStep.biddingHistory[i].player_id === 'seat-0') {
                const b = currentStep.biddingHistory[i].bid
                return b === 'pass' ? 'Passz' : b.name || 'Licit'
            }
        }
        return null
    })()

    const seat0Announcements = currentStep.announcements.filter(a => a.player_id === 'seat-0')
    const seat0Doubles = currentStep.doubles.filter(d => d.player_id === 'seat-0')
    const isSeat0Active =
        currentStep.activeSeat === 0 || (isBidding && seat0Role === 'bidder')

    return (
        <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
            {/* Top Bar */}
            <div className="bg-slate-950/80 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-bold">
                        Lépés {stepIndex + 1} / {totalSteps}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold">
                        {replay.finalContract.bid.name} • Adu: {formatSuit(replay.finalContract.trumpSuit)}
                    </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={() => setShowAllHands(prev => !prev)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition border ${
                            showAllHands
                                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                    >
                        👁️ Összes kéz mutatása
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowWonTricks(prev => !prev)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition border ${
                            showWonTricks
                                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                    >
                        🏆 Ütések megtekintése
                    </button>
                    <span className="text-xs text-slate-400 hidden lg:inline">
                        Nyilakkal is léptethető (← / →)
                    </span>
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
                        >
                            ✕ Bezárás
                        </button>
                    )}
                </div>
            </div>

            {/* Action Description Banner */}
            <div className="bg-slate-900/90 border-b border-slate-800 px-4 py-2.5 text-sm font-medium text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>{currentStep.description}</span>
                {currentStep.phase === 'play' && currentStep.trickInfo && (
                    <span className="text-xs text-slate-300">
                        {currentStep.trickInfo.trickNumber}. ütés • Hívó:{' '}
                        {SEAT_NAMES[currentStep.trickInfo.leadSeat]}
                    </span>
                )}
            </div>

            {/* Compact Revealed Opponent Hands (< xl) */}
            {showAllHands && (
                <div className="xl:hidden bg-slate-950/75 border-b border-slate-800 px-3 py-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {([1, 2] as SeatIndex[]).map(seat => (
                        <div
                            key={seat}
                            className="bg-black/50 border border-amber-500/30 rounded-xl p-2 flex items-center gap-2 overflow-x-auto"
                        >
                            <span className="text-xs font-bold text-amber-300 shrink-0">
                                {SEAT_NAMES[seat]} ({currentStep.hands[seat].length}):
                            </span>
                            <div className="flex -space-x-5 pr-2">
                                {sortCards(currentStep.hands[seat]).map(card => (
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

            {/* Main 3-Player 120° Table & Hands Area */}
            <div className="bg-slate-900 flex flex-col items-center justify-between min-h-[540px] px-2 sm:px-4 py-3 gap-3">
                <div className="w-full flex items-center justify-center gap-2 lg:gap-4">
                    {/* Seat 2 (Left / Top-Left, +120° — acts before Seat 0 in 0 -> 1 -> 2 -> 0) */}
                    {showAllHands && (
                        <div className="hidden xl:flex flex-col items-center justify-center w-36 2xl:w-44 shrink-0 min-h-[220px]">
                            <div className="flex -space-x-7 2xl:-space-x-6 items-center justify-center rotate-[120deg]">
                                {sortCards(currentStep.hands[2]).map((card, idx) => (
                                    <div
                                        key={card.id}
                                        className="transition-transform duration-300"
                                        style={{
                                            transform: getSideFanTransform(idx, currentStep.hands[2].length),
                                            zIndex: idx,
                                        }}
                                    >
                                        <PlayingCard
                                            card={card}
                                            className="w-9 2xl:w-11 rounded-lg"
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Center Table */}
                    <div className="flex-1 min-w-0 max-w-4xl relative">
                        {/* Talon Overlay during talon phase */}
                        {currentStep.phase === 'talon' && currentStep.droppedTalon.length > 0 && (
                            <div className="absolute top-4 right-5 z-30 bg-black/75 border border-amber-400/50 rounded-xl px-3 py-2 flex flex-col items-center gap-1.5 shadow-xl">
                                <span className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                                    Letett talon
                                </span>
                                <div className="flex items-center gap-1.5">
                                    {currentStep.droppedTalon.map(card => (
                                        <PlayingCard
                                            key={card.id}
                                            card={card}
                                            className="w-10 sm:w-12 md:w-12 rounded-md pointer-events-none"
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Final Results Overlay */}
                        {currentStep.phase === 'final' && (
                            <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 z-30 max-w-lg mx-auto bg-black/85 backdrop-blur-md border border-amber-400/50 rounded-2xl p-4 shadow-2xl text-center space-y-3">
                                <div className="text-sm font-black text-amber-300">
                                    Végső eredmények ({replay.bidderWon ? 'Felvevő nyert' : 'Felvevő bukott'})
                                </div>
                                <div className="grid grid-cols-3 gap-2">
                                    {([0, 1, 2] as SeatIndex[]).map(seat => {
                                        const score = replay.finalScores[seat]
                                        return (
                                            <div
                                                key={seat}
                                                className="p-2.5 rounded-xl bg-slate-900/90 border border-white/15"
                                            >
                                                <div className="text-[11px] text-slate-300 truncate">
                                                    {SEAT_NAMES[seat]}
                                                </div>
                                                <div
                                                    className={`text-lg font-black ${
                                                        score > 0
                                                            ? 'text-emerald-400'
                                                            : score < 0
                                                              ? 'text-rose-400'
                                                              : 'text-slate-300'
                                                    }`}
                                                >
                                                    {score > 0 ? `+${score}` : score}
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            </div>
                        )}

                        <Table
                            currentTrick={currentTrickForTable}
                            trumpSuit={
                                currentStep.phase === 'deal' || currentStep.phase === 'bidding'
                                    ? null
                                    : replay.finalContract.trumpSuit
                            }
                            talonCount={currentStep.phase === 'deal' ? 0 : replay.talon.length}
                            announcements={currentStep.announcements}
                            doubles={currentStep.doubles}
                            leftPlayer={{
                                id: 'seat-2',
                                name: 'Bot Klári (2. hely)',
                                cardCount: currentStep.hands[2].length,
                            }}
                            rightPlayer={{
                                id: 'seat-1',
                                name: 'Bot Béla (1. hely)',
                                cardCount: currentStep.hands[1].length,
                            }}
                            bidWinnerId={replay.finalContract.bidderId}
                            activePlayerId={
                                currentStep.activeSeat !== undefined
                                    ? `seat-${currentStep.activeSeat}`
                                    : null
                            }
                            isBidding={isBidding}
                            biddingHistory={currentStep.biddingHistory}
                            playerNames={PLAYER_NAMES}
                            myId="seat-0"
                            trickWinnerId={trickWinnerId}
                            gameStatus={
                                currentStep.phase === 'announcement'
                                    ? 'announce'
                                    : currentStep.phase === 'play'
                                      ? 'playing'
                                      : currentStep.phase === 'final'
                                        ? 'finished'
                                        : 'bidding'
                            }
                            tricksCompleted={
                                currentStep.trickInfo
                                    ? currentStep.trickInfo.trickNumber - 1
                                    : currentStep.phase === 'final'
                                      ? 10
                                      : 0
                            }
                        />
                    </div>

                    {/* Seat 1 (Right / Top-Right, -120° — acts after Seat 0 in 0 -> 1 -> 2 -> 0) */}
                    {showAllHands && (
                        <div className="hidden xl:flex flex-col items-center justify-center w-36 2xl:w-44 shrink-0 min-h-[220px]">
                            <div className="flex -space-x-7 2xl:-space-x-6 items-center justify-center -rotate-[120deg]">
                                {sortCards(currentStep.hands[1]).map((card, idx) => (
                                    <div
                                        key={card.id}
                                        className="transition-transform duration-300"
                                        style={{
                                            transform: getSideFanTransform(idx, currentStep.hands[1].length),
                                            zIndex: idx,
                                        }}
                                    >
                                        <PlayingCard
                                            card={card}
                                            className="w-9 2xl:w-11 rounded-lg"
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Seat 0 (Bottom, 0°): Clean Bot-Style Seat Card + Compact Hand */}
                <div className="w-full z-20 flex flex-col items-center gap-2 pb-1">
                    <div
                        className={`bg-black/65 backdrop-blur-md text-white rounded-2xl px-4 py-2 border shadow-xl transition-all flex flex-col items-center gap-1 min-w-[210px] ${
                            currentStep.activeSeat === 0
                                ? 'border-amber-400 ring-2 ring-amber-400 animate-pulse'
                                : isSeat0Active
                                  ? 'border-amber-400/80 ring-2 ring-amber-400/50'
                                  : 'border-white/20'
                        }`}
                    >
                        <div className="flex items-center gap-2">
                            <span className="font-bold text-xs sm:text-sm">
                                🤖 {SEAT_NAMES[0]}
                            </span>
                            <span className="text-[11px] text-slate-300 font-medium">
                                {currentStep.hands[0].length} lap
                            </span>
                        </div>

                        {isBidding && seat0LatestBidLabel && (
                            <span
                                className={`text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                    seat0LatestBidLabel === 'Passz'
                                        ? 'bg-slate-600/80 text-slate-200 border border-slate-400/40'
                                        : 'bg-amber-500/30 text-amber-200 border border-amber-400/60'
                                }`}
                            >
                                {seat0LatestBidLabel === 'Passz'
                                    ? 'Passz'
                                    : `Licit: ${seat0LatestBidLabel}`}
                            </span>
                        )}

                        {seat0Role && (
                            <div
                                className={`text-[10px] sm:text-xs font-extrabold px-3 py-0.5 rounded-full text-center ${
                                    seat0Role === 'bidder'
                                        ? 'bg-amber-400 text-slate-950'
                                        : 'bg-sky-600/90 text-white'
                                }`}
                            >
                                {seat0Role === 'bidder'
                                    ? isBidding
                                        ? '👑 Jelenlegi Játékos'
                                        : '👑 JÁTÉKOS (Felvevő)'
                                    : '🛡️ VÉDŐ'}
                            </div>
                        )}

                        {(seat0Announcements.length > 0 || seat0Doubles.length > 0) && (
                            <div className="flex flex-wrap gap-1 justify-center mt-0.5">
                                {seat0Announcements.map((a, i) => (
                                    <span
                                        key={`ha-${i}`}
                                        className="bg-blue-500/25 border border-blue-400/50 text-blue-200 text-[10px] font-bold px-1.5 py-0.5 rounded-md"
                                    >
                                        {a.type} ({a.suit})
                                    </span>
                                ))}
                                {seat0Doubles.map((d, i) => (
                                    <span
                                        key={`hd-${i}`}
                                        className="bg-red-500/30 border border-red-400/60 text-red-200 text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded-md"
                                    >
                                        {d.type}!
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="flex justify-center -space-x-5 sm:-space-x-6 px-4 pt-3 pb-5 overflow-x-auto max-w-full">
                        {sortCards(currentStep.hands[0]).map((card, idx) => (
                            <div
                                key={card.id}
                                className="transition-transform duration-300"
                                style={{
                                    transform: getSideFanTransform(idx, currentStep.hands[0].length),
                                    zIndex: idx,
                                }}
                            >
                                <PlayingCard
                                    card={card}
                                    className="w-14 sm:w-16 md:w-[68px] rounded-lg"
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Won Tricks Panel */}
            {showWonTricks && (
                <div className="bg-slate-900/95 border-t border-slate-800 px-4 py-4 space-y-3">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-amber-300">
                            🏆 Eddigi ütések ({completedTricks.length} / {replay.tricks.length})
                        </h3>
                        <span className="text-xs text-slate-400">
                            A jelenlegi lépésig lezárt ütések
                        </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {([0, 1, 2] as SeatIndex[]).map(seat => {
                            const seatData = tricksBySeat[seat]
                            return (
                                <div
                                    key={seat}
                                    className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 space-y-2.5"
                                >
                                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                                        <span className="text-xs font-bold text-slate-100 truncate">
                                            🤖 {SEAT_NAMES[seat]}
                                        </span>
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-900/80 border border-emerald-500/40 text-emerald-200 text-[11px] font-bold shrink-0">
                                            {seatData.tricks.length} ütés · {seatData.points} p
                                        </span>
                                    </div>
                                    {seatData.tricks.length === 0 ? (
                                        <div className="text-xs text-slate-500 italic py-2 text-center">
                                            Még nincs vitt ütés
                                        </div>
                                    ) : (
                                        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                            {seatData.tricks.map(trick => (
                                                <div
                                                    key={trick.trickIndex}
                                                    className="rounded-lg bg-slate-900/90 border border-slate-800/80 p-2 space-y-1.5"
                                                >
                                                    <div className="flex items-center justify-between text-[11px]">
                                                        <span className="font-semibold text-slate-200">
                                                            Ütés #{trick.trickIndex + 1}
                                                        </span>
                                                        <span className="font-bold text-amber-300">
                                                            +{trick.points} pont
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center justify-center gap-1.5">
                                                        {trick.cards.map(tc => (
                                                            <PlayingCard
                                                                key={tc.card.id}
                                                                card={tc.card}
                                                                className="w-10 sm:w-11 rounded-md pointer-events-none"
                                                            />
                                                        ))}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </div>
            )}

            {/* Playback Controls */}
            <div className="bg-slate-950/90 border-t border-slate-800 px-4 py-3 space-y-2.5">
                <input
                    type="range"
                    min={0}
                    max={totalSteps - 1}
                    value={stepIndex}
                    onChange={e => {
                        setIsPlaying(false)
                        setStepIndex(Number(e.target.value))
                    }}
                    className="w-full accent-amber-400 cursor-pointer"
                    aria-label="Visszajátszás lépése"
                />
                <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            setIsPlaying(false)
                            setStepIndex(0)
                        }}
                        disabled={stepIndex === 0}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition"
                    >
                        ⏮ Első
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setIsPlaying(false)
                            setStepIndex(prev => Math.max(0, prev - 1))
                        }}
                        disabled={stepIndex === 0}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition"
                    >
                        ◀ Előző
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            if (stepIndex >= totalSteps - 1) {
                                setStepIndex(0)
                                setIsPlaying(true)
                            } else {
                                setIsPlaying(prev => !prev)
                            }
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition"
                    >
                        {effectiveIsPlaying ? '⏸ Szünet' : '▶ Lejátszás'}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setIsPlaying(false)
                            setStepIndex(prev => Math.min(totalSteps - 1, prev + 1))
                        }}
                        disabled={stepIndex >= totalSteps - 1}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-black transition"
                    >
                        Következő ▶
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setIsPlaying(false)
                            setStepIndex(totalSteps - 1)
                        }}
                        disabled={stepIndex >= totalSteps - 1}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition"
                    >
                        Végső ⏭
                    </button>
                    <select
                        value={playbackSpeedMs}
                        onChange={e => setPlaybackSpeedMs(Number(e.target.value))}
                        aria-label="Lejátszási sebesség"
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold"
                    >
                        <option value={1800}>0.5x</option>
                        <option value={1000}>1x</option>
                        <option value={600}>1.5x</option>
                        <option value={300}>3x</option>
                    </select>
                </div>
            </div>
        </div>
    )
}
