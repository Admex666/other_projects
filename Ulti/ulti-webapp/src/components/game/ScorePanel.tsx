import React from 'react'
import { useRouter } from 'next/navigation'
import { Game } from '@/store/gameStore'
import { GameResult } from '@/lib/game/scoring'
import { cn } from '@/lib/utils'

interface ScorePanelProps {
    game: Game
    myId: string
    playerNames?: Record<string, string>
    onNextGame?: () => void
    onBack?: () => void
    backLabel?: string
}

export function ScorePanel({ game, myId, playerNames, onNextGame, onBack, backLabel }: ScorePanelProps) {
    const router = useRouter()
    const result: GameResult | undefined = game.state.finalResult

    if (!result) {
        return (
            <div className="bg-slate-900 border-2 border-slate-700 p-8 rounded-3xl text-center text-white">
                <h2 className="text-2xl font-bold mb-4">A játék véget ért!</h2>
                <p className="opacity-70">A pontok kiszámítása folyamatban van...</p>
            </div>
        )
    }

    const myScore = result.scores[myId]
    const isWinner = myScore.moneyDelta > 0
    const getPlayerName = (playerId: string) =>
        playerNames?.[playerId] || (playerId === myId ? 'Te' : playerId)

    const breakdownItems = result.breakdown
    const hasItemizedBreakdown = Boolean(breakdownItems && breakdownItems.length > 0)
    const formatSigned = (val: number) => (val > 0 ? `+${val}` : `${val}`)
    const hasLegacyBreakdown = Boolean(
        !hasItemizedBreakdown && (
            Boolean(result.bid.isPiros || result.trumpSuit === 'piros') ||
            result.silent100Winner ||
            result.silentUltiWinner ||
            result.silentUltiLoser ||
            result.silentNegyAszWinner ||
            result.silentDurchmarsWinner ||
            result.ultiBuktatasPenalty
        )
    )
    const isPiros = Boolean(result.bid.isPiros || result.trumpSuit === 'piros')
    const pirosMult = isPiros ? 2 : 1

    return (
        <div className="bg-slate-900 text-white border border-slate-700 p-6 sm:p-8 rounded-3xl shadow-2xl max-w-lg w-full mx-auto max-h-[90vh] overflow-y-auto">
            <div className="text-center mb-6">
                <h2 className={cn("text-3xl font-black mb-2", isWinner ? "text-green-400" : "text-red-400")}>
                    {isWinner ? "🏅 NYERTÉL!" : "💀 VESZTETTÉL"}
                </h2>
                <p className="text-xl font-bold">
                    Egyenleg: <span className={isWinner ? "text-green-400" : "text-red-400"}>
                        {myScore.moneyDelta > 0 ? '+' : ''}{myScore.moneyDelta} Egység
                    </span>
                </p>
            </div>

            <div className="bg-slate-800 rounded-xl p-4 mb-5 text-sm sm:text-base border border-slate-600">
                <h3 className="font-bold text-amber-400 mb-2 border-b border-slate-600 pb-1">Játék Összesítő</h3>
                <div className="flex justify-between mb-1">
                    <span className="opacity-70">Bemondás:</span>
                    <span className="font-bold">{result.bid.name}</span>
                </div>
                <div className="flex justify-between mb-1">
                    <span className="opacity-70">Adu Szín:</span>
                    <span className="font-bold capitalize">{result.trumpSuit || 'Színnélküli'}</span>
                </div>
                <div className="flex justify-between mb-1">
                    <span className="opacity-70">Teljesítve:</span>
                    <span className={cn("font-bold", result.bidSuccessful ? "text-green-400" : "text-red-400")}>
                        {result.bidSuccessful ? 'Igen' : 'Elbukva'}
                    </span>
                </div>
                <div className="flex justify-between font-bold text-red-300 mt-2 pt-2 border-t border-slate-600">
                    <span>Szorzó (Kontrák):</span>
                    <span>{result.multiplier}x</span>
                </div>
            </div>

            {hasItemizedBreakdown && breakdownItems && (
                <div className="bg-slate-800/80 rounded-xl p-4 mb-5 text-sm border border-slate-600 space-y-2.5">
                    <h3 className="font-bold text-amber-400 border-b border-slate-600 pb-1">
                        Tételes elszámolás
                    </h3>
                    <div className="space-y-2">
                        {breakdownItems.map((item, idx) => {
                            const myImpact = myScore.isBidWinner
                                ? item.perDefenderDelta * 2
                                : -item.perDefenderDelta
                            const itemLabel = item.playerId
                                ? `${item.label} (${getPlayerName(item.playerId)})`
                                : item.label
                            return (
                                <div key={`${item.key}-${idx}`} className="flex justify-between items-start gap-3">
                                    <div className="min-w-0">
                                        <div className="font-medium text-slate-100">{itemLabel}</div>
                                        <div className="text-xs text-slate-400 font-mono">{item.formula}</div>
                                    </div>
                                    <div className="text-right shrink-0">
                                        <span className={cn(
                                            "font-bold",
                                            myImpact > 0 ? "text-green-400" : myImpact < 0 ? "text-red-400" : "text-slate-300"
                                        )}>
                                            {formatSigned(myImpact)}
                                        </span>
                                        {myScore.isBidWinner && (
                                            <span className="block text-[11px] text-slate-400">
                                                2 védő felé
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                    <div className="flex justify-between items-center pt-2 border-t border-slate-600 font-bold">
                        <span>Összesen (Te):</span>
                        <span className={cn(
                            myScore.moneyDelta > 0 ? "text-green-400" : myScore.moneyDelta < 0 ? "text-red-400" : "text-slate-300"
                        )}>
                            {formatSigned(myScore.moneyDelta)} Egység
                        </span>
                    </div>
                </div>
            )}

            {hasLegacyBreakdown && (
                <div className="bg-slate-800/80 rounded-xl p-4 mb-5 text-sm border border-slate-600 space-y-2">
                    <h3 className="font-bold text-amber-400 border-b border-slate-600 pb-1">
                        Részletezés & Csendes teljesítések
                    </h3>
                    {isPiros && (
                        <div className="flex justify-between items-center text-rose-300">
                            <span>Piros játék</span>
                            <span className="font-bold bg-rose-500/20 border border-rose-500/40 px-2 py-0.5 rounded-full text-xs">
                                2x szorzó
                            </span>
                        </div>
                    )}
                    {result.silent100Winner && (
                        <div className="flex justify-between items-center">
                            <span className="opacity-80">Csendes 100</span>
                            <span className="font-semibold text-emerald-300">
                                {result.silent100Winner === 'bidder' ? 'Felvevő' : 'Védők'} (+{2 * pirosMult} / védő)
                            </span>
                        </div>
                    )}
                    {result.silentUltiWinner && (
                        <div className="flex justify-between items-center">
                            <span className="opacity-80">Csendes Ulti</span>
                            <span className="font-semibold text-emerald-300">
                                {getPlayerName(result.silentUltiWinner)} (+{2 * pirosMult} / védő)
                            </span>
                        </div>
                    )}
                    {result.silentUltiLoser && (
                        <div className="flex justify-between items-center">
                            <span className="opacity-80">Csendes Ulti (bukás)</span>
                            <span className="font-semibold text-red-300">
                                {getPlayerName(result.silentUltiLoser)} (-{2 * pirosMult} / védő)
                            </span>
                        </div>
                    )}
                    {result.silentNegyAszWinner && (
                        <div className="flex justify-between items-center">
                            <span className="opacity-80">Csendes Négy Ász</span>
                            <span className="font-semibold text-emerald-300">
                                {result.silentNegyAszWinner === 'bidder' ? 'Felvevő' : 'Védők'} (+{2 * pirosMult} / védő)
                            </span>
                        </div>
                    )}
                    {result.silentDurchmarsWinner && (
                        <div className="flex justify-between items-center">
                            <span className="opacity-80">Csendes Durchmars</span>
                            <span className="font-semibold text-emerald-300">
                                {result.silentDurchmarsWinner === 'bidder' ? 'Felvevő' : 'Védők'} (+{3 * pirosMult} / védő)
                            </span>
                        </div>
                    )}
                    {result.ultiBuktatasPenalty !== undefined && (
                        <div className="flex justify-between items-center">
                            <span className="opacity-80">Ultimóbuktatási különdíj</span>
                            <span className="font-semibold text-red-300">
                                -{result.ultiBuktatasPenalty} / védő
                            </span>
                        </div>
                    )}
                </div>
            )}

            <div className="space-y-3 mb-8">
                <h3 className="font-bold text-amber-400 border-b border-slate-600 pb-1">Játékosok Eredménye</h3>
                {Object.values(result.scores).map(score => {
                    const isMe = score.playerId === myId
                    return (
                        <div key={score.playerId} className={cn("flex justify-between items-center p-2.5 rounded-lg", isMe ? "bg-slate-700 font-bold" : "bg-slate-800/50")}>
                            <div className="flex items-center flex-wrap gap-2">
                                <span>{getPlayerName(score.playerId)}</span>
                                {score.isBidWinner ? (
                                    <span className="text-xs bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full">
                                        👑 Felvevő
                                    </span>
                                ) : (
                                    <span className="text-xs bg-sky-500/20 text-sky-300 border border-sky-500/40 px-2 py-0.5 rounded-full">
                                        🛡️ Védő
                                    </span>
                                )}
                            </div>
                            <div className="text-right shrink-0 ml-2">
                                <span className="opacity-70 text-xs mr-2">{score.totalPoints} Pont</span>
                                <span className={score.moneyDelta > 0 ? "text-green-400" : "text-red-400"}>
                                    {score.moneyDelta > 0 ? '+' : ''}{score.moneyDelta}
                                </span>
                            </div>
                        </div>
                    )
                })}
            </div>

            <div className="flex gap-4">
                <button
                    onClick={() => (onBack ? onBack() : router.push(`/room/${game.room_id}`))}
                    className="flex-1 bg-slate-700 hover:bg-slate-600 text-white font-bold py-3 rounded-xl transition"
                >
                    {backLabel || 'Vissza a Szobába'}
                </button>
                {onNextGame && (
                    <button
                        onClick={onNextGame}
                        className="flex-1 bg-green-600 hover:bg-green-500 text-white font-bold py-3 rounded-xl transition shadow-lg shadow-green-900/50"
                    >
                        Új Osztás
                    </button>
                )}
            </div>
        </div>
    )
}
