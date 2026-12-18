'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Card } from '@/lib/game/deck'
import { Bid } from '@/lib/game/rules'
import { PlayingCard } from './Card'
import { cn } from '@/lib/utils'
import {
    playBidPop,
    playCardSlide,
    playKontra,
    playPass,
    playTrickCollect,
    playTrumpReveal,
} from '@/lib/audio/soundEffects'

interface TrickCard {
    player_id: string
    card: Card
}

export interface TableSeat {
    id: string
    name: string
    cardCount: number
}

interface TableProps {
    currentTrick: TrickCard[]
    trumpSuit: string | null
    talonCount: number
    currentBid?: Bid | null
    announcements?: { player_id: string, type: string, suit: string }[]
    doubles?: { player_id: string, type: string, component?: string }[]
    leftPlayer?: TableSeat
    rightPlayer?: TableSeat
    bidWinnerId?: string | null
    activePlayerId?: string | null
    isBidding?: boolean
    biddingHistory?: { player_id: string, bid: { name?: string; baseValue?: number } | 'pass' }[]
    playerNames?: Record<string, string>
    myId?: string
    trickWinnerId?: string | null
    isCollectingTrick?: boolean
    gameStatus?: string
    tricksCompleted?: number
}

function getGameProgress(
    gameStatus?: string,
    tricksCompleted?: number
): { statusLabel: string; progressPercent: number } | null {
    if (!gameStatus) return null
    const completed = tricksCompleted ?? 0
    switch (gameStatus) {
        case 'bidding':
            return { statusLabel: 'Licit', progressPercent: 12 }
        case 'trump_selection':
            return { statusLabel: 'Aduválasztás', progressPercent: 20 }
        case 'announce':
            return { statusLabel: 'Jelentések / Kontra', progressPercent: 28 }
        case 'playing':
            return {
                statusLabel: `${Math.min(10, completed + 1)}/10. ütés`,
                progressPercent: Math.min(95, 30 + completed * 7),
            }
        case 'finished':
            return { statusLabel: 'Végeredmény', progressPercent: 100 }
        default:
            return null
    }
}

interface SuitMeta {
    label: string
    img: string | null
    borderClass: string
    textClass: string
    heroColor: string
}

const SUIT_META: Record<string, SuitMeta> = {
    piros: {
        label: 'Piros',
        img: '/cards/suits/heart.png',
        borderClass: 'border-red-400/70',
        textClass: 'text-red-300',
        heroColor: '#fca5a5',
    },
    tok: {
        label: 'Tök',
        img: '/cards/suits/bell.png',
        borderClass: 'border-amber-400/75',
        textClass: 'text-amber-200',
        heroColor: '#fde68a',
    },
    zold: {
        label: 'Zöld',
        img: '/cards/suits/leaf.png',
        borderClass: 'border-green-400/70',
        textClass: 'text-green-300',
        heroColor: '#86efac',
    },
    makk: {
        label: 'Makk',
        img: '/cards/suits/acorn.png',
        borderClass: 'border-amber-600/75',
        textClass: 'text-orange-300',
        heroColor: '#fdba74',
    },
    none: {
        label: 'Színnélküli',
        img: null,
        borderClass: 'border-slate-400/65',
        textClass: 'text-slate-200',
        heroColor: '#e2e8f0',
    },
}

function getSuitMeta(suit: string | null | undefined): SuitMeta {
    if (!suit) return SUIT_META.none
    return SUIT_META[suit] || SUIT_META.none
}

const DOUBLE_COMPONENT_LABELS: Record<string, string> = {
    parti: 'Parti',
    ulti: 'Ulti',
    negy_asz: 'Négy Ász',
    '40-100': '40-100',
    '20-100': '20-100',
    betli: 'Betli',
    rebetli: 'ReBetli',
    teritett_betli: 'Terített Betli',
    durchmars: 'Durchmars',
    teritett_durchmars: 'Terített Durchmars',
    szinnelkuli_durchmars: 'Színnélküli Durchmars',
    redurchmars: 'ReDurchmars',
    szinnelkuli_teritett_durchmars: 'Színnélküli Terített Durchmars',
}

export function formatDoubleLabel(
    d: { type: string; component?: string },
    currentBid?: Bid | null
): string {
    const compLabel =
        d.component && d.component !== 'all'
            ? (DOUBLE_COMPONENT_LABELS[d.component] || d.component)
            : currentBid?.name
    const prefix = d.type.toUpperCase()
    return compLabel ? `${prefix} (${compLabel})!` : `${prefix}!`
}

function SeatCard({
    seat,
    side,
    isActive,
    isPulsing,
    role,
    isBidding,
    latestBidLabel,
    seatAnnouncements,
    seatDoubles,
    currentBid,
}: {
    seat: TableSeat
    side: 'left' | 'right'
    isActive: boolean
    isPulsing?: boolean
    role: 'bidder' | 'defender' | null
    isBidding?: boolean
    latestBidLabel?: string | null
    seatAnnouncements?: { player_id: string, type: string, suit: string }[]
    seatDoubles?: { player_id: string, type: string, component?: string }[]
    currentBid?: Bid | null
}) {
    const directionHint = side === 'left' ? '← Balra (előtted lép)' : 'Jobbra (utánad lép) →'

    return (
        <div
            className={cn(
                "bg-black/65 backdrop-blur-md text-white rounded-xl sm:rounded-2xl p-1.5 sm:p-3 border shadow-xl w-[110px] sm:w-44 transition-all",
                isPulsing && "animate-seat-pulse",
                isActive
                    ? "border-amber-400 ring-2 ring-amber-400 animate-pulse"
                    : (isBidding && role === 'bidder')
                        ? "border-amber-400/80 ring-2 ring-amber-400/50"
                        : "border-white/20"
            )}
        >
            <div className="text-[10px] sm:text-[11px] font-semibold text-emerald-300/90 mb-1 truncate">
                {directionHint}
            </div>

            <div className="flex items-center gap-2">
                <div className="relative w-6 h-9 sm:w-8 sm:h-12 shrink-0 rounded-md overflow-hidden border border-white/25 bg-amber-950 shadow">
                    <img
                        src="/cards/back.png"
                        alt="Kártya hátlap"
                        draggable={false}
                        className="w-full h-full object-contain"
                    />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="font-bold text-xs sm:text-sm truncate">🤖 {seat.name}</div>
                    <div className="text-[11px] text-slate-300 font-medium">{seat.cardCount} lap</div>
                </div>
            </div>

            {isBidding && latestBidLabel && (
                <div className="mt-1.5 flex justify-center">
                    <span
                        className={cn(
                            "text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-full truncate max-w-full",
                            latestBidLabel === 'Passz'
                                ? "bg-slate-600/80 text-slate-200 border border-slate-400/40"
                                : "bg-amber-500/30 text-amber-200 border border-amber-400/60"
                        )}
                    >
                        {latestBidLabel === 'Passz' ? 'Passz' : `Licit: ${latestBidLabel}`}
                    </span>
                </div>
            )}

            {role && (
                <div
                    className={cn(
                        "mt-2 text-[10px] sm:text-xs font-extrabold px-2 py-0.5 rounded-full text-center truncate",
                        role === 'bidder'
                            ? "bg-amber-400 text-slate-950"
                            : "bg-sky-600/90 text-white"
                    )}
                >
                    {role === 'bidder'
                        ? (isBidding ? '👑 Jelenlegi Játékos' : '👑 JÁTÉKOS (Felvevő)')
                        : '🛡️ VÉDŐ'}
                </div>
            )}

            {((seatAnnouncements && seatAnnouncements.length > 0) || (seatDoubles && seatDoubles.length > 0)) && (
                <div className="mt-1.5 flex flex-wrap gap-1 justify-center">
                    {seatAnnouncements?.map((a, i) => (
                        <span key={`sa-${i}`} className="bg-blue-500/25 border border-blue-400/50 text-blue-200 text-[10px] font-bold px-1.5 py-0.5 rounded-md">
                            {a.type} ({a.suit})
                        </span>
                    ))}
                    {seatDoubles?.map((d, i) => (
                        <span key={`sd-${i}`} className="bg-red-500/30 border border-red-400/60 text-red-200 text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded-md">
                            {formatDoubleLabel(d, currentBid)}
                        </span>
                    ))}
                </div>
            )}
        </div>
    )
}

export function Table({
    currentTrick,
    trumpSuit,
    talonCount,
    currentBid,
    announcements,
    doubles,
    leftPlayer,
    rightPlayer,
    bidWinnerId,
    activePlayerId,
    isBidding,
    biddingHistory,
    playerNames,
    myId,
    trickWinnerId,
    isCollectingTrick,
    gameStatus,
    tricksCompleted,
}: TableProps) {
    const gameProgress = getGameProgress(gameStatus, tricksCompleted)
    // Trump reveal -> glide to dock animation state
    const prevTrumpRef = useRef<string | null>(trumpSuit)
    const trumpTimersRef = useRef<ReturnType<typeof setTimeout>[]>([])
    const [heroReveal, setHeroReveal] = useState<{ suit: string; phase: 'init' | 'pop' | 'glide' } | null>(null)
    const [dockLanded, setDockLanded] = useState(false)

    // Action callout (Passz / Bemondás / Kontra) -> glide to seat animation state
    const prevBidLenRef = useRef<number>(biddingHistory?.length ?? 0)
    const prevDoublesLenRef = useRef<number>(doubles?.length ?? 0)
    const prevAnnounceLenRef = useRef<number>(announcements?.length ?? 0)
    const actionTimersRef = useRef<ReturnType<typeof setTimeout>[]>([])
    const [actionCallout, setActionCallout] = useState<{
        playerName: string
        text: string
        kind: 'pass' | 'bid' | 'kontra'
        target: 'left' | 'right' | 'bottom'
        phase: 'init' | 'pop' | 'glide'
    } | null>(null)
    const [pulsingSeat, setPulsingSeat] = useState<'left' | 'right' | 'bottom' | null>(null)

    useEffect(() => {
        if (trumpSuit && trumpSuit !== prevTrumpRef.current) {
            prevTrumpRef.current = trumpSuit
            playTrumpReveal()
            trumpTimersRef.current.forEach(clearTimeout)
            trumpTimersRef.current = []

            const startTimer = setTimeout(() => {
                setDockLanded(false)
                setHeroReveal({ suit: trumpSuit, phase: 'init' })
                const popTimer = setTimeout(() => {
                    setHeroReveal(prev => prev ? { ...prev, phase: 'pop' } : null)
                }, 20)
                const glideTimer = setTimeout(() => {
                    setHeroReveal(prev => prev ? { ...prev, phase: 'glide' } : null)
                }, 900)
                const landTimer = setTimeout(() => {
                    setHeroReveal(null)
                    setDockLanded(true)
                }, 1450)
                const clearLandTimer = setTimeout(() => {
                    setDockLanded(false)
                }, 2050)
                trumpTimersRef.current.push(popTimer, glideTimer, landTimer, clearLandTimer)
            }, 0)
            trumpTimersRef.current.push(startTimer)
        } else {
            prevTrumpRef.current = trumpSuit
        }
    }, [trumpSuit])

    useEffect(() => {
        const triggerCallout = (playerId: string, text: string, kind: 'pass' | 'bid' | 'kontra') => {
            if (kind === 'kontra') playKontra()
            else if (kind === 'bid') playBidPop()
            else playPass()

            actionTimersRef.current.forEach(clearTimeout)
            actionTimersRef.current = []

            const target: 'left' | 'right' | 'bottom' =
                leftPlayer && playerId === leftPlayer.id
                    ? 'left'
                    : rightPlayer && playerId === rightPlayer.id
                        ? 'right'
                        : 'bottom'
            const playerName =
                playerNames?.[playerId] ||
                (leftPlayer?.id === playerId ? leftPlayer.name : rightPlayer?.id === playerId ? rightPlayer.name : 'Te')

            const startTimer = setTimeout(() => {
                setPulsingSeat(null)
                setActionCallout({ playerName, text, kind, target, phase: 'init' })
                const popTimer = setTimeout(() => {
                    setActionCallout(prev => prev ? { ...prev, phase: 'pop' } : null)
                }, 20)
                const glideTimer = setTimeout(() => {
                    setActionCallout(prev => prev ? { ...prev, phase: 'glide' } : null)
                }, 750)
                const pulseTimer = setTimeout(() => {
                    setActionCallout(null)
                    setPulsingSeat(target)
                }, 1300)
                const clearPulseTimer = setTimeout(() => {
                    setPulsingSeat(null)
                }, 1850)
                actionTimersRef.current.push(popTimer, glideTimer, pulseTimer, clearPulseTimer)
            }, 0)
            actionTimersRef.current.push(startTimer)
        }

        const bidLen = biddingHistory?.length ?? 0
        const doublesLen = doubles?.length ?? 0
        const announceLen = announcements?.length ?? 0

        let triggered = false
        if (doublesLen > prevDoublesLenRef.current && doubles) {
            const latest = doubles[doublesLen - 1]
            triggerCallout(latest.player_id, formatDoubleLabel(latest, currentBid), 'kontra')
            triggered = true
        } else if (announceLen > prevAnnounceLenRef.current && announcements) {
            const latest = announcements[announceLen - 1]
            const suitLabel = getSuitMeta(latest.suit).label
            triggerCallout(latest.player_id, `${latest.type} (${suitLabel})`, 'bid')
            triggered = true
        } else if (bidLen > prevBidLenRef.current && biddingHistory) {
            const latest = biddingHistory[bidLen - 1]
            const bid = latest.bid
            if (bid === 'pass') {
                triggerCallout(latest.player_id, 'Passz', 'pass')
            } else {
                const text = bid.baseValue !== undefined
                    ? `${bid.name || 'Licit'} (${bid.baseValue}p)`
                    : (bid.name || 'Licit')
                triggerCallout(latest.player_id, text, 'bid')
            }
            triggered = true
        }

        prevBidLenRef.current = bidLen
        prevDoublesLenRef.current = doublesLen
        prevAnnounceLenRef.current = announceLen
        void triggered
    }, [biddingHistory, doubles, announcements, leftPlayer, rightPlayer, playerNames, currentBid])

    const prevTrickLenRef = useRef<number>(currentTrick.length)
    useEffect(() => {
        if (currentTrick.length > prevTrickLenRef.current) {
            playCardSlide()
        }
        prevTrickLenRef.current = currentTrick.length
    }, [currentTrick.length])

    const prevCollectingRef = useRef<boolean>(Boolean(isCollectingTrick))
    useEffect(() => {
        const collecting = Boolean(isCollectingTrick)
        if (collecting && !prevCollectingRef.current) {
            playTrickCollect()
        }
        prevCollectingRef.current = collecting
    }, [isCollectingTrick])

    useEffect(() => {
        return () => {
            trumpTimersRef.current.forEach(clearTimeout)
            actionTimersRef.current.forEach(clearTimeout)
        }
    }, [])

    const suitMeta = getSuitMeta(trumpSuit)
    const heroMeta = heroReveal ? getSuitMeta(heroReveal.suit) : null

    const getRole = (playerId: string): 'bidder' | 'defender' | null => {
        if (!bidWinnerId) return null
        return playerId === bidWinnerId ? 'bidder' : 'defender'
    }

    const getLatestBidLabel = (playerId: string): string | null => {
        if (!isBidding || !biddingHistory || biddingHistory.length === 0) return null
        for (let i = biddingHistory.length - 1; i >= 0; i--) {
            if (biddingHistory[i].player_id === playerId) {
                const b = biddingHistory[i].bid
                return b === 'pass' ? 'Passz' : (b.name || 'Licit')
            }
        }
        return null
    }

    const collectClass = (() => {
        if (!isCollectingTrick || !trickWinnerId) return ''
        if (leftPlayer && trickWinnerId === leftPlayer.id) return '-translate-x-44 opacity-0 scale-75'
        if (rightPlayer && trickWinnerId === rightPlayer.id) return 'translate-x-44 opacity-0 scale-75'
        if (myId && trickWinnerId === myId) return 'translate-y-40 opacity-0 scale-75'
        return 'opacity-0 scale-75'
    })()

    return (
        <div className="relative w-full min-h-[360px] sm:min-h-[430px] flex-1 bg-green-800 rounded-2xl sm:rounded-3xl shadow-inner border-4 sm:border-8 border-amber-900/50 overflow-hidden flex flex-col justify-between p-2 sm:p-4">

            {/* Table Felt Texture & Inner Ring */}
            <div className="pointer-events-none absolute inset-4 rounded-full border border-green-700 opacity-30"></div>

            {/* Prominent Top-Center Trump + Contract HUD */}
            <div
                className={cn(
                    "hud-dock relative z-25 mx-auto shrink-0 mb-2 flex items-center gap-2 sm:gap-3 px-3 py-1.5 sm:px-4.5 sm:py-2.5 rounded-2xl bg-slate-950/90 backdrop-blur-md border-2 shadow-2xl max-w-[98%] sm:max-w-[92%]",
                    suitMeta.borderClass,
                    dockLanded && "animate-dock-pulse"
                )}
            >
                <div
                    className={cn(
                        "w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center shrink-0 p-1.5 shadow-md",
                        suitMeta.img ? "bg-white/95" : "bg-slate-800 text-slate-200 text-xl sm:text-2xl font-black"
                    )}
                >
                    {suitMeta.img ? (
                        <img src={suitMeta.img} alt={suitMeta.label} draggable={false} className="w-full h-full object-contain" />
                    ) : (
                        <span>🚫</span>
                    )}
                </div>

                <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] sm:text-[11px] uppercase tracking-wider text-slate-400 font-bold">Adu:</span>
                        <span className={cn("text-sm sm:text-lg font-black tracking-wide", suitMeta.textClass)}>
                            {suitMeta.label}
                        </span>
                        <span className="text-[11px] sm:text-xs text-slate-300 font-semibold pl-2 border-l border-white/15">
                            Talon: {talonCount > 0 ? `${talonCount} lap` : 'Felvéve'}
                        </span>
                    </div>
                    {currentBid && (
                        <div>
                            <span className="inline-block text-[11px] sm:text-xs font-extrabold text-amber-100 bg-amber-500/20 border border-amber-400/45 px-2.5 py-0.5 rounded-full truncate max-w-full">
                                {currentBid.name} • {currentBid.baseValue} pont
                            </span>
                        </div>
                    )}
                    {gameProgress && (
                        <div className="border-t border-white/15 pt-1.5 mt-1 flex flex-col gap-1">
                            <span className="text-[11px] sm:text-xs font-bold text-slate-200 tracking-wide">
                                {gameProgress.statusLabel}
                            </span>
                            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                                <div
                                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
                                    style={{ width: `${gameProgress.progressPercent}%` }}
                                />
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Center Hero Reveal -> Glide to Top-Center HUD */}
            {heroReveal && heroMeta && (
                <div
                    className={cn(
                        "hero-reveal flex flex-col items-center gap-2.5 px-8 py-5 rounded-3xl bg-slate-950/95 backdrop-blur-xl border-2 border-amber-400/75 shadow-2xl",
                        heroReveal.phase === 'pop' && "phase-pop",
                        heroReveal.phase === 'glide' && "phase-glide"
                    )}
                >
                    <div
                        className={cn(
                            "w-16 h-16 sm:w-20 sm:h-20 rounded-2xl p-2.5 flex items-center justify-center shadow-lg",
                            heroMeta.img ? "bg-white/95" : "bg-slate-800 text-3xl font-black text-slate-200"
                        )}
                    >
                        {heroMeta.img ? (
                            <img src={heroMeta.img} alt={heroMeta.label} draggable={false} className="w-full h-full object-contain" />
                        ) : (
                            <span>🚫</span>
                        )}
                    </div>
                    <div className="text-[11px] uppercase tracking-widest text-slate-400 font-extrabold">
                        Kiválasztott Adu
                    </div>
                    <div className="text-2xl sm:text-3xl font-black" style={{ color: heroMeta.heroColor }}>
                        {heroMeta.label}
                    </div>
                    {currentBid && (
                        <div className="text-xs sm:text-sm font-extrabold text-amber-100 bg-amber-500/20 border border-amber-400/50 px-3.5 py-1 rounded-full">
                            {currentBid.name} • {currentBid.baseValue} pont
                        </div>
                    )}
                </div>
            )}

            {/* Center Action Callout -> Glide to Player Seat */}
            {actionCallout && (
                <div
                    className={cn(
                        "action-callout px-6 py-3.5 rounded-2xl bg-slate-950/95 border-2 shadow-2xl text-center",
                        actionCallout.kind === 'pass'
                            ? "border-slate-400/70"
                            : actionCallout.kind === 'kontra'
                                ? "border-red-400/90"
                                : "border-amber-400/85",
                        actionCallout.phase === 'pop' && "phase-pop",
                        actionCallout.phase === 'glide' && `glide-${actionCallout.target}`
                    )}
                >
                    <div className="text-[11px] uppercase tracking-widest text-slate-400 font-extrabold">
                        {actionCallout.playerName}
                    </div>
                    <div
                        className={cn(
                            "text-xl sm:text-2xl font-black mt-0.5",
                            actionCallout.kind === 'kontra'
                                ? "text-red-300"
                                : actionCallout.kind === 'bid'
                                    ? "text-amber-200"
                                    : "text-slate-200"
                        )}
                    >
                        {actionCallout.text}
                    </div>
                </div>
            )}

            {/* Fallback Announcements List only when seat layout is not used */}
            {!leftPlayer && !rightPlayer && ((announcements && announcements.length > 0) || (doubles && doubles.length > 0)) && (
                <div className="absolute top-3 left-3 sm:top-4 sm:left-4 z-20 bg-black/40 text-white px-3 py-2 rounded-lg text-xs sm:text-sm shadow-md border border-white/20">
                    <div className="font-bold text-slate-300 border-b border-white/20 mb-1 pb-1">Jelentések:</div>
                    <ul className="space-y-1">
                        {announcements?.map((a, i) => (
                            <li key={`a-${i}`}>
                                <span className="text-blue-300">{a.type}</span> ({a.suit})
                            </li>
                        ))}
                        {doubles?.map((d, i) => (
                            <li key={`d-${i}`} className="text-red-400 font-bold uppercase">
                                {formatDoubleLabel(d, currentBid)}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {/* Middle Play Area (Opponents + Center Trick) */}
            <div className="relative flex-1 w-full flex items-center justify-center min-h-[210px] sm:min-h-[260px]">
                {/* Left Opponent (acts before us in counter-clockwise order) */}
                {leftPlayer && (
                    <div className="absolute left-1 sm:left-3 top-0 sm:top-1/2 sm:-translate-y-1/2 z-20">
                        <SeatCard
                            seat={leftPlayer}
                            side="left"
                            isActive={activePlayerId === leftPlayer.id}
                            isPulsing={pulsingSeat === 'left'}
                            role={getRole(leftPlayer.id)}
                            isBidding={isBidding}
                            latestBidLabel={getLatestBidLabel(leftPlayer.id)}
                            seatAnnouncements={announcements?.filter(a => a.player_id === leftPlayer.id)}
                            seatDoubles={doubles?.filter(d => d.player_id === leftPlayer.id)}
                            currentBid={currentBid}
                        />
                    </div>
                )}

                {/* Right Opponent (acts after us in counter-clockwise order) */}
                {rightPlayer && (
                    <div className="absolute right-1 sm:right-3 top-0 sm:top-1/2 sm:-translate-y-1/2 z-20">
                        <SeatCard
                            seat={rightPlayer}
                            side="right"
                            isActive={activePlayerId === rightPlayer.id}
                            isPulsing={pulsingSeat === 'right'}
                            role={getRole(rightPlayer.id)}
                            isBidding={isBidding}
                            latestBidLabel={getLatestBidLabel(rightPlayer.id)}
                            seatAnnouncements={announcements?.filter(a => a.player_id === rightPlayer.id)}
                            seatDoubles={doubles?.filter(d => d.player_id === rightPlayer.id)}
                            currentBid={currentBid}
                        />
                    </div>
                )}

                {/* The Trick (Cards played in the current round) */}
                <div
                    className={cn(
                        "relative w-36 h-36 sm:w-60 sm:h-60 mt-14 sm:mt-0 flex items-center justify-center transition-all duration-500 ease-in",
                        collectClass
                    )}
                >
                {currentTrick.map((tc, idx) => {
                    let xOffset = idx === 0 ? -20 : idx === 1 ? 20 : 0
                    let yOffset = idx === 0 ? 10 : idx === 1 ? -10 : 20
                    let rotation = idx === 0 ? -10 : idx === 1 ? 5 : 15
                    let entryAnimClass = 'animate-card-enter-bottom'

                    if (leftPlayer && tc.player_id === leftPlayer.id) {
                        xOffset = -52
                        yOffset = -10
                        rotation = -9
                        entryAnimClass = 'animate-card-enter-left'
                    } else if (rightPlayer && tc.player_id === rightPlayer.id) {
                        xOffset = 52
                        yOffset = -10
                        rotation = 9
                        entryAnimClass = 'animate-card-enter-right'
                    } else if (myId && tc.player_id === myId) {
                        xOffset = 0
                        yOffset = 36
                        rotation = 2
                        entryAnimClass = 'animate-card-enter-bottom'
                    }

                    const displayName = playerNames?.[tc.player_id] || 'Játékos'
                    const roleTag = bidWinnerId
                        ? (tc.player_id === bidWinnerId ? 'Játékos' : 'Védő')
                        : null

                    return (
                        <div
                            key={`${tc.player_id}-${tc.card.id}`}
                            className="absolute drop-shadow-xl"
                            style={{
                                transform: `translate(${xOffset}px, ${yOffset}px) rotate(${rotation}deg)`,
                                zIndex: 10 + idx
                            }}
                        >
                            <div className={entryAnimClass}>
                                <PlayingCard card={tc.card} />
                                <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap text-center text-[11px] font-bold text-white bg-black/75 rounded-full py-0.5 px-2.5 shadow">
                                    {displayName}
                                    {roleTag && (
                                        <span className={cn("ml-1 text-[10px]", tc.player_id === bidWinnerId ? "text-amber-300" : "text-sky-300")}>
                                            ({roleTag})
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    )
                })}

                {currentTrick.length === 0 && (
                    <div className="text-green-900/40 font-black text-xl sm:text-4xl text-center">
                        VÁRAKOZÁS...
                    </div>
                )}
                </div>
            </div>

            {trickWinnerId && (
                <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-30 bg-amber-400 text-slate-950 font-black text-xs sm:text-sm px-4 py-1.5 rounded-full shadow-xl">
                    Ütés: {playerNames?.[trickWinnerId] || 'Játékos'}!
                </div>
            )}

        </div>
    )
}
