'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Card, Suit } from '@/lib/game/deck'
import {
    HandReplay,
    SeatIndex,
    TrickCardReplay,
} from '@/lib/game/benchmark'
import { PlayingCard } from '@/components/game/Card'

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

interface ReplayStep {
    index: number
    phase: ReplayPhase
    description: string
    hands: Record<SeatIndex, Card[]>
    tableCards: TrickCardReplay[]
    droppedTalon: Card[]
    highestBidLabel: string | null
    trickInfo?: {
        trickNumber: number
        leadSeat: SeatIndex
        winnerSeat?: SeatIndex
        points?: number
    }
    activeSeat?: SeatIndex
}

const SEAT_NAMES: Record<SeatIndex, string> = {
    0: '0. hely (Kezdő / Te)',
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
    '7': 0,
    '8': 1,
    '9': 2,
    '10': 3,
    'also': 4,
    'felso': 5,
    'kiraly': 6,
    'asz': 7,
}

function sortCards(cards: Card[]): Card[] {
    return [...cards].sort((a, b) => {
        if (a.suit !== b.suit) {
            return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]
        }
        return (RANK_ORDER[a.rank] ?? 0) - (RANK_ORDER[b.rank] ?? 0)
    })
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

    // Step 0: Initial deal
    steps.push({
        index: 0,
        phase: 'deal',
        description: 'Kezdő leosztás (0. hely: 12 lap, 1. hely: 10 lap, 2. hely: 10 lap).',
        hands: cloneHands(currentHands),
        tableCards: [],
        droppedTalon: [],
        highestBidLabel: null,
    })

    // Bidding steps
    for (const entry of replay.bidHistory) {
        let desc = ''
        if (entry.action === 'place_bid' && entry.bid) {
            highestBidLabel = entry.bid.name
            desc = `${SEAT_NAMES[entry.seat]} licitált: ${entry.bid.name}`
        } else if (entry.action === 'take_talon') {
            desc = `${SEAT_NAMES[entry.seat]} felvette a talont`
        } else {
            desc = `${SEAT_NAMES[entry.seat]} passzolt`
        }

        steps.push({
            index: steps.length,
            phase: 'bidding',
            description: desc,
            hands: cloneHands(currentHands),
            tableCards: [],
            droppedTalon: [],
            highestBidLabel,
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
        activeSeat: bidderSeat,
    })

    // Announcement steps (20 / 40)
    for (const ann of replay.announcements) {
        steps.push({
            index: steps.length,
            phase: 'announcement',
            description: `${SEAT_NAMES[ann.seat]} bemondta: ${ann.type} (${formatSuit(ann.suit)})`,
            hands: cloneHands(currentHands),
            tableCards: [],
            droppedTalon: [...replay.talon],
            highestBidLabel: replay.finalContract.bid.name,
            activeSeat: ann.seat,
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
    })

    return steps
}

function ReplaySeatPanel({
    seat,
    cards,
    isBidder,
    isActive,
    wonTricksCount,
    wonPoints,
    compact = false,
}: {
    seat: SeatIndex
    cards: Card[]
    isBidder: boolean
    isActive: boolean
    wonTricksCount: number
    wonPoints: number
    compact?: boolean
}) {
    return (
        <div
            className={`bg-black/60 backdrop-blur-md text-white rounded-2xl p-2.5 sm:p-3 border shadow-xl transition-all ${
                isActive
                    ? 'border-amber-400 ring-2 ring-amber-400/80'
                    : 'border-white/20'
            }`}
        >
            <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-bold text-xs sm:text-sm truncate">
                    {seat === 0 ? '👤' : '🤖'} {SEAT_NAMES[seat]}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                    <span
                        className={`px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-extrabold ${
                            isBidder
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-sky-600/90 text-white'
                        }`}
                    >
                        {isBidder ? '👑 Felvevő' : '🛡️ Védő'}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold bg-emerald-900/90 border border-emerald-500/40 text-emerald-200">
                        🏆 {wonTricksCount} ütés · {wonPoints} p
                    </span>
                    <span className="text-[11px] text-slate-300 font-medium">
                        {cards.length} lap
                    </span>
                </div>
            </div>

            {cards.length === 0 ? (
                <div className="text-xs text-slate-400 italic py-2 text-center">
                    Nincs több lap a kézben
                </div>
            ) : (
                <div className="flex flex-wrap gap-1 justify-center sm:justify-start">
                    {cards.map(card => (
                        <PlayingCard
                            key={card.id}
                            card={card}
                            className={
                                compact
                                    ? 'w-10 sm:w-11 md:w-12 rounded-lg pointer-events-none'
                                    : 'w-12 sm:w-14 md:w-16 rounded-lg pointer-events-none'
                            }
                        />
                    ))}
                </div>
            )}
        </div>
    )
}

export function ReplayViewer({ replay, onClose }: ReplayViewerProps) {
    const steps = useMemo(() => buildReplaySteps(replay), [replay])
    const [stepIndex, setStepIndex] = useState(0)
    const [showWonTricks, setShowWonTricks] = useState(false)

    useEffect(() => {
        setStepIndex(0)
    }, [replay.dealId])

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'ArrowLeft') {
                e.preventDefault()
                setStepIndex(prev => Math.max(0, prev - 1))
            } else if (e.key === 'ArrowRight') {
                e.preventDefault()
                setStepIndex(prev => Math.min(steps.length - 1, prev + 1))
            } else if (e.key === 'Escape' && onClose) {
                onClose()
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [steps.length, onClose])

    const currentStep = steps[stepIndex] || steps[0]
    const totalSteps = steps.length
    const bidderSeat = replay.finalContract.bidderSeat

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

    return (
        <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
            {/* Top Bar */}
            <div className="bg-slate-950/80 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-bold">
                        Lépés {stepIndex + 1} / {totalSteps}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold">
                        {replay.finalContract.bid.name} • Adu: {formatSuit(replay.finalContract.trumpSuit)}
                    </span>
                </div>
                <div className="flex items-center gap-3">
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
                    <span className="text-xs text-slate-400 hidden sm:inline">
                        Nyilakkal is léptethető (← / →)
                    </span>
                    {onClose && (
                        <button
                            onClick={onClose}
                            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
                        >
                            ✕ Bezárás
                        </button>
                    )}
                </div>
            </div>

            {/* Action Description */}
            <div className="bg-slate-900/90 border-b border-slate-800 px-4 py-2.5 text-sm font-medium text-amber-200">
                {currentStep.description}
            </div>

            {/* Green Felt Table Layout matching /practice */}
            <div className="p-3 sm:p-5 bg-emerald-950">
                <div className="relative w-full bg-emerald-900 rounded-3xl shadow-inner border-8 border-amber-900/50 overflow-hidden p-3 sm:p-5 space-y-4">
                    {/* Inner Felt Ring */}
                    <div className="pointer-events-none absolute inset-4 rounded-full border border-emerald-700/40" />

                    {/* Top Row: Trump & Contract HUD + Top-Left (Seat 1) & Top-Right (Seat 2) */}
                    <div className="relative z-10 flex flex-col gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="bg-black/60 text-white px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold shadow-md border border-amber-500/30">
                                Adu: {formatSuit(replay.finalContract.trumpSuit).toUpperCase()} •{' '}
                                <span className="text-amber-300">{replay.finalContract.bid.name}</span>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <ReplaySeatPanel
                                seat={1}
                                cards={sortCards(currentStep.hands[1])}
                                isBidder={bidderSeat === 1}
                                isActive={currentStep.activeSeat === 1}
                                wonTricksCount={tricksBySeat[1].tricks.length}
                                wonPoints={tricksBySeat[1].points}
                                compact
                            />
                            <ReplaySeatPanel
                                seat={2}
                                cards={sortCards(currentStep.hands[2])}
                                isBidder={bidderSeat === 2}
                                isActive={currentStep.activeSeat === 2}
                                wonTricksCount={tricksBySeat[2].tricks.length}
                                wonPoints={tricksBySeat[2].points}
                                compact
                            />
                        </div>
                    </div>

                    {/* Center Table: Active Trick / Bidding / Talon */}
                    <div className="relative z-10 rounded-2xl bg-emerald-950/45 border border-emerald-700/40 p-4 min-h-[175px] flex flex-col items-center justify-center">
                        {currentStep.phase === 'deal' && (
                            <p className="text-sm text-emerald-200/80 text-center">
                                Kezdő leosztás kész. Kattints az Előre gombra a licit megtekintéséhez.
                            </p>
                        )}

                        {currentStep.phase === 'bidding' && (
                            <div className="text-center space-y-1">
                                <div className="text-xs uppercase tracking-wider text-emerald-300/70 font-bold">
                                    Licitálás
                                </div>
                                <div className="text-base font-bold text-white">
                                    Jelenlegi legmagasabb licit:{' '}
                                    <span className="text-amber-300">
                                        {currentStep.highestBidLabel || 'Még nincs'}
                                    </span>
                                </div>
                            </div>
                        )}

                        {currentStep.phase === 'talon' && (
                            <div className="text-center space-y-2">
                                <div className="text-xs uppercase tracking-wider text-emerald-300/70 font-bold">
                                    Letett talon (2 lap)
                                </div>
                                <div className="flex items-center justify-center gap-3">
                                    {currentStep.droppedTalon.map(card => (
                                        <PlayingCard
                                            key={card.id}
                                            card={card}
                                            className="pointer-events-none"
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {currentStep.phase === 'announcement' && (
                            <div className="text-center space-y-1">
                                <div className="text-xs uppercase tracking-wider text-amber-300/80 font-bold">
                                    Bemondás
                                </div>
                                <div className="text-sm font-semibold text-white">
                                    {currentStep.description}
                                </div>
                            </div>
                        )}

                        {currentStep.phase === 'play' && (
                            <div className="w-full space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200/80">
                                    <span>
                                        {currentStep.trickInfo?.trickNumber}. ütés (Hívó:{' '}
                                        {currentStep.trickInfo
                                            ? SEAT_NAMES[currentStep.trickInfo.leadSeat]
                                            : '-'}
                                        )
                                    </span>
                                    {currentStep.trickInfo?.winnerSeat !== undefined && (
                                        <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black">
                                            Ütés: {SEAT_NAMES[currentStep.trickInfo.winnerSeat]} (+
                                            {currentStep.trickInfo.points} pont)
                                        </span>
                                    )}
                                </div>
                                <div className="relative w-full max-w-md mx-auto min-h-[190px] flex flex-col justify-between py-2">
                                    {/* Top row: Seat 1 (left) & Seat 2 (right) */}
                                    <div className="flex items-start justify-between px-4">
                                        {([1, 2] as SeatIndex[]).map(seat => {
                                            const tc = currentStep.tableCards.find(c => c.seat === seat)
                                            if (!tc) return <div key={seat} className="w-20 h-28" />
                                            const isTcBidder = tc.seat === bidderSeat
                                            return (
                                                <div key={tc.card.id} className="flex flex-col items-center gap-1">
                                                    <PlayingCard
                                                        card={tc.card}
                                                        className="pointer-events-none"
                                                    />
                                                    <div className="whitespace-nowrap text-center text-[10px] font-bold text-white bg-black/75 rounded-full py-0.5 px-2 shadow">
                                                        {SEAT_NAMES[tc.seat]}{' '}
                                                        <span className={isTcBidder ? 'text-amber-300' : 'text-sky-300'}>
                                                            ({isTcBidder ? 'Felvevő' : 'Védő'})
                                                        </span>
                                                    </div>
                                                </div>
                                            )
                                        })}
                                    </div>
                                    {/* Bottom row: Seat 0 (center) */}
                                    <div className="flex justify-center mt-2">
                                        {(() => {
                                            const tc = currentStep.tableCards.find(c => c.seat === 0)
                                            if (!tc) return <div className="w-20 h-28" />
                                            const isTcBidder = tc.seat === bidderSeat
                                            return (
                                                <div key={tc.card.id} className="flex flex-col items-center gap-1">
                                                    <PlayingCard
                                                        card={tc.card}
                                                        className="pointer-events-none"
                                                    />
                                                    <div className="whitespace-nowrap text-center text-[10px] font-bold text-white bg-black/75 rounded-full py-0.5 px-2 shadow">
                                                        {SEAT_NAMES[tc.seat]}{' '}
                                                        <span className={isTcBidder ? 'text-amber-300' : 'text-sky-300'}>
                                                            ({isTcBidder ? 'Felvevő' : 'Védő'})
                                                        </span>
                                                    </div>
                                                </div>
                                            )
                                        })()}
                                    </div>
                                </div>
                            </div>
                        )}

                        {currentStep.phase === 'final' && (
                            <div className="w-full max-w-xl space-y-3 text-center">
                                <div className="text-sm font-black text-amber-300">
                                    Végső eredmények ({replay.bidderWon ? 'Felvevő nyert' : 'Felvevő bukott'})
                                </div>
                                <div className="grid grid-cols-3 gap-2">
                                    {([0, 1, 2] as SeatIndex[]).map(seat => {
                                        const score = replay.finalScores[seat]
                                        return (
                                            <div
                                                key={seat}
                                                className="p-2.5 rounded-xl bg-black/60 border border-white/15"
                                            >
                                                <div className="text-[11px] text-slate-300">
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
                    </div>

                    {/* Bottom Seat: Bot 0 (Seat 0) */}
                    <div className="relative z-10">
                        <ReplaySeatPanel
                            seat={0}
                            cards={sortCards(currentStep.hands[0])}
                            isBidder={bidderSeat === 0}
                            isActive={currentStep.activeSeat === 0}
                            wonTricksCount={tricksBySeat[0].tricks.length}
                            wonPoints={tricksBySeat[0].points}
                        />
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
                                            {seat === 0 ? '👤' : '🤖'} {SEAT_NAMES[seat]}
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
                    onChange={e => setStepIndex(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                    aria-label="Visszajátszás lépése"
                />
                <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                        onClick={() => setStepIndex(0)}
                        disabled={stepIndex === 0}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition"
                    >
                        ⏮ Elejére
                    </button>
                    <button
                        onClick={() => setStepIndex(prev => Math.max(0, prev - 1))}
                        disabled={stepIndex === 0}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition"
                    >
                        ◀ Vissza
                    </button>
                    <button
                        onClick={() => setStepIndex(prev => Math.min(totalSteps - 1, prev + 1))}
                        disabled={stepIndex >= totalSteps - 1}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-black transition"
                    >
                        ▶ Előre
                    </button>
                    <button
                        onClick={() => setStepIndex(totalSteps - 1)}
                        disabled={stepIndex >= totalSteps - 1}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition"
                    >
                        ⏭ Végére
                    </button>
                </div>
            </div>
        </div>
    )
}
