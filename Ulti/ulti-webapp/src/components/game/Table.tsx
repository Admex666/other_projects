'use client'

import React from 'react'
import { Card } from '@/lib/game/deck'
import { PlayingCard } from './Card'
import { cn } from '@/lib/utils'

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
    announcements?: { player_id: string, type: string, suit: string }[]
    doubles?: { player_id: string, type: string }[]
    leftPlayer?: TableSeat
    rightPlayer?: TableSeat
    bidWinnerId?: string | null
    activePlayerId?: string | null
    isBidding?: boolean
    biddingHistory?: { player_id: string, bid: { name?: string } | 'pass' }[]
    playerNames?: Record<string, string>
    myId?: string
    trickWinnerId?: string | null
    isCollectingTrick?: boolean
}

function SeatCard({
    seat,
    side,
    isActive,
    role,
    isBidding,
    latestBidLabel,
    seatAnnouncements,
    seatDoubles,
}: {
    seat: TableSeat
    side: 'left' | 'right'
    isActive: boolean
    role: 'bidder' | 'defender' | null
    isBidding?: boolean
    latestBidLabel?: string | null
    seatAnnouncements?: { player_id: string, type: string, suit: string }[]
    seatDoubles?: { player_id: string, type: string }[]
}) {
    const directionHint = side === 'left' ? '← Balra (előtted lép)' : 'Jobbra (utánad lép) →'

    return (
        <div
            className={cn(
                "bg-black/65 backdrop-blur-md text-white rounded-2xl p-2.5 sm:p-3 border shadow-xl w-36 sm:w-44 transition-all",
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
                <div className="relative w-7 h-11 sm:w-8 sm:h-12 shrink-0 rounded-md overflow-hidden border border-white/25 bg-amber-950 shadow">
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
                            {d.type}!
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
}: TableProps) {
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
        <div className="relative w-full h-[50vh] sm:h-[60vh] bg-green-800 rounded-3xl shadow-inner border-8 border-amber-900 border-opacity-50 overflow-hidden flex items-center justify-center">

            {/* Table Felt Texture & Inner Ring */}
            <div className="absolute inset-4 rounded-full border border-green-700 opacity-30"></div>

            {/* Game Info (Trump, Talon) & Announcements */}
            <div className="absolute top-3 left-3 sm:top-4 sm:left-4 flex flex-col gap-2 z-20">
                <div className="bg-black/60 text-white px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg text-xs sm:text-base font-bold shadow-md">
                    Adu: {trumpSuit ? trumpSuit.toUpperCase() : 'NINCS (Színnélküli)'}
                    <br />
                    Talon: {talonCount > 0 ? `${talonCount} lap` : 'Felvéve / Üres'}
                </div>

                {/* Fallback Announcements List only when seat layout is not used */}
                {!leftPlayer && !rightPlayer && ((announcements && announcements.length > 0) || (doubles && doubles.length > 0)) && (
                    <div className="bg-black/40 text-white px-3 py-2 rounded-lg text-xs sm:text-sm shadow-md border border-white/20">
                        <div className="font-bold text-slate-300 border-b border-white/20 mb-1 pb-1">Jelentések:</div>
                        <ul className="space-y-1">
                            {announcements?.map((a, i) => (
                                <li key={`a-${i}`}>
                                    <span className="text-blue-300">{a.type}</span> ({a.suit})
                                </li>
                            ))}
                            {doubles?.map((d, i) => (
                                <li key={`d-${i}`} className="text-red-400 font-bold uppercase">
                                    {d.type}!
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>

            {/* Left Opponent (acts before us in counter-clockwise order) */}
            {leftPlayer && (
                <div className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-20">
                    <SeatCard
                        seat={leftPlayer}
                        side="left"
                        isActive={activePlayerId === leftPlayer.id}
                        role={getRole(leftPlayer.id)}
                        isBidding={isBidding}
                        latestBidLabel={getLatestBidLabel(leftPlayer.id)}
                        seatAnnouncements={announcements?.filter(a => a.player_id === leftPlayer.id)}
                        seatDoubles={doubles?.filter(d => d.player_id === leftPlayer.id)}
                    />
                </div>
            )}

            {/* Right Opponent (acts after us in counter-clockwise order) */}
            {rightPlayer && (
                <div className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-20">
                    <SeatCard
                        seat={rightPlayer}
                        side="right"
                        isActive={activePlayerId === rightPlayer.id}
                        role={getRole(rightPlayer.id)}
                        isBidding={isBidding}
                        latestBidLabel={getLatestBidLabel(rightPlayer.id)}
                        seatAnnouncements={announcements?.filter(a => a.player_id === rightPlayer.id)}
                        seatDoubles={doubles?.filter(d => d.player_id === rightPlayer.id)}
                    />
                </div>
            )}

            {/* The Trick (Cards played in the current round) */}
            <div
                className={cn(
                    "relative w-48 h-48 sm:w-64 sm:h-64 flex items-center justify-center transition-all duration-500 ease-in",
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
                    <div className="text-green-900/40 font-black text-2xl sm:text-4xl text-center">
                        VÁRAKOZÁS...
                    </div>
                )}
            </div>

            {trickWinnerId && (
                <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-30 bg-amber-400 text-slate-950 font-black text-xs sm:text-sm px-4 py-1.5 rounded-full shadow-xl">
                    Ütés: {playerNames?.[trickWinnerId] || 'Játékos'}!
                </div>
            )}

        </div>
    )
}
