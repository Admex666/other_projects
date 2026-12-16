'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Suit } from '@/lib/game/deck'
import { BotLevel, BotVersion } from '@/lib/game/bot'
import { HandReplay, SeatIndex, runBenchmarkSuite } from '@/lib/game/benchmark'
import { PlayingCard } from '@/components/game/Card'
import { ReplayViewer } from '@/components/game/ReplayViewer'

const STORAGE_KEY = 'ulti_bot_arena_results'

interface HumanArenaResult {
    dealId: string
    contractName: string
    trumpSuit: string | null
    bidderIsHuman: boolean
    bidSuccessful: boolean
    humanWon: boolean
    humanScore: number
    playedAt: string
}

const SEAT_LABELS: Record<SeatIndex, string> = {
    0: '0. hely (Kezdő / Te)',
    1: '1. hely (Bot Béla)',
    2: '2. hely (Bot Klári)',
}

const SHORT_SEAT_LABELS: Record<SeatIndex, string> = {
    0: '0. hely (Te)',
    1: '1. hely',
    2: '2. hely',
}

const SUIT_LABELS: Record<Suit, string> = {
    piros: 'Piros',
    tok: 'Tök',
    zold: 'Zöld',
    makk: 'Makk',
}

function formatSuit(suit: Suit | string | null | undefined): string {
    if (!suit) return 'Színnélküli'
    return SUIT_LABELS[suit as Suit] || suit
}

function formatScore(score: number): string {
    return score > 0 ? `+${score}` : `${score}`
}

const BOT_LEVEL_OPTIONS: Record<BotVersion, { level: BotLevel; label: string }[]> = {
    v02: [
        { level: 'L1', label: 'L1 (v02): Konzervatív' },
        { level: 'L2', label: 'L2 (v02): Taktikus' },
        { level: 'L3', label: 'L3 (v02): Mester (PIMC)' },
    ],
    v01: [
        { level: 'L1', label: 'L1 (v01): Alap' },
        { level: 'L2', label: 'L2 (v01): Monte Carlo' },
        { level: 'L3', label: 'L3 (v01): Végjáték' },
    ],
}

export default function BotArenaPage() {
    const router = useRouter()
    const [botLevel, setBotLevel] = useState<BotLevel>('L1')
    const [botVersion, setBotVersion] = useState<BotVersion>('v02')
    const replays = useMemo<HandReplay[]>(
        () => runBenchmarkSuite(botLevel, botVersion),
        [botLevel, botVersion]
    )
    const [selectedDealId, setSelectedDealId] = useState<string>(replays[0]?.dealId || 'hand-1')
    const [replayViewerDealId, setReplayViewerDealId] = useState<string | null>(null)
    const [humanResults, setHumanResults] = useState<Record<string, HumanArenaResult>>({})
    const [showAllHands, setShowAllHands] = useState(false)

    useEffect(() => {
        try {
            const raw = localStorage.getItem(STORAGE_KEY)
            if (raw) {
                setHumanResults(JSON.parse(raw))
            }
        } catch {
            // ignore storage errors
        }
    }, [])

    const selectedReplay = replays.find(r => r.dealId === selectedDealId) || replays[0]
    const activeReplayViewer = replays.find(r => r.dealId === replayViewerDealId) || null

    const totalBotSeat0 = replays.reduce((sum, r) => sum + r.finalScores[0], 0)
    const playedCount = replays.filter(r => humanResults[r.dealId]).length
    const totalHumanSeat0 = replays.reduce(
        (sum, r) => sum + (humanResults[r.dealId]?.humanScore ?? 0),
        0
    )
    const botPlayedSubsetSum = replays.reduce(
        (sum, r) => sum + (humanResults[r.dealId] ? r.finalScores[0] : 0),
        0
    )

    const handleClearResults = () => {
        try {
            localStorage.removeItem(STORAGE_KEY)
        } catch {
            // ignore
        }
        setHumanResults({})
    }

    const handleExportJson = () => {
        const payload = {
            exportedAt: new Date().toISOString(),
            botVersion,
            botLevel,
            botReplays: replays,
            humanResults,
        }
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'bot-arena-export.json'
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
    }

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-6 sm:px-8">
            <div className="max-w-6xl mx-auto space-y-8">
                {/* Header */}
                <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-5">
                    <div>
                        <div className="flex items-center gap-3">
                            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-amber-400">
                                🤖 Bot Aréna & Benchmark
                            </h1>
                            <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                5 fix leosztás
                            </span>
                        </div>
                        <p className="text-sm text-slate-400 mt-1">
                            Nézd meg a botok teljes lejátszását ütésről ütésre, majd játszd le te is ugyanazokat a leosztásokat a 0. helyről!
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={handleExportJson}
                            className="px-3.5 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-sm font-semibold text-amber-300 transition cursor-pointer"
                        >
                            💾 Eredmények letöltése (JSON)
                        </button>
                        <Link
                            href="/practice"
                            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-semibold text-slate-200 transition"
                        >
                            Szabad gyakorlás
                        </Link>
                        <Link
                            href="/"
                            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sm font-semibold text-slate-300 transition"
                        >
                            Főoldal
                        </Link>
                    </div>
                </header>

                {/* Bot Level & Version Selector Bar */}
                <section className="flex flex-wrap items-center justify-between gap-4 bg-slate-900/80 border border-slate-800 rounded-2xl px-5 py-3.5 shadow-xl">
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="text-sm font-semibold text-slate-300">
                            Verzió:
                        </span>
                        <div className="flex items-center gap-1.5">
                            {(
                                [
                                    { version: 'v01', label: 'v01 (Alap)' },
                                    { version: 'v02', label: 'v02 (Fejlesztett)' },
                                ] as { version: BotVersion; label: string }[]
                            ).map(({ version, label }) => {
                                const active = botVersion === version
                                return (
                                    <button
                                        key={version}
                                        type="button"
                                        onClick={() => setBotVersion(version)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer border ${
                                            active
                                                ? 'bg-sky-500/20 text-sky-300 border-sky-500/50 shadow-sm'
                                                : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800 hover:text-white'
                                        }`}
                                    >
                                        {label}
                                    </button>
                                )
                            })}
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <span className="text-sm font-semibold text-slate-300">
                            Bot szint kiválasztása:
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                            {BOT_LEVEL_OPTIONS[botVersion].map(({ level, label }) => {
                                const active = botLevel === level
                                return (
                                    <button
                                        key={level}
                                        type="button"
                                        onClick={() => setBotLevel(level)}
                                        className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer border ${
                                            active
                                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm'
                                                : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800 hover:text-white'
                                        }`}
                                    >
                                        {label}
                                    </button>
                                )
                            })}
                        </div>
                    </div>
                </section>

                {/* Comparison Table: Human vs Bot */}
                <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-xl">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                        <div>
                            <h2 className="text-lg font-bold text-white">
                                Összehasonlító Táblázat (Te vs Bot 0. hely)
                            </h2>
                            <p className="text-xs text-slate-400">
                                {playedCount}/5 leosztás lejátszva emberként. A pontszámok a 0. helyezett egyenlegét mutatják.
                            </p>
                        </div>
                        {playedCount > 0 && (
                            <button
                                onClick={handleClearResults}
                                className="self-start sm:self-auto text-xs px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 transition"
                            >
                                Saját eredmények törlése
                            </button>
                        )}
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left border-collapse">
                            <thead>
                                <tr className="border-b border-slate-800 text-slate-400 text-xs uppercase tracking-wider">
                                    <th className="py-2.5 px-3">Leosztás</th>
                                    <th className="py-2.5 px-3">Bot vállalás</th>
                                    <th className="py-2.5 px-3">Bot eredmény</th>
                                    <th className="py-2.5 px-3 text-right">Bot (0. hely)</th>
                                    <th className="py-2.5 px-3">Te vállalásod</th>
                                    <th className="py-2.5 px-3 text-right">Te pontod</th>
                                    <th className="py-2.5 px-3 text-right">Különbség</th>
                                    <th className="py-2.5 px-3 text-right">Művelet</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                                {replays.map((replay, idx) => {
                                    const human = humanResults[replay.dealId]
                                    const botScore = replay.finalScores[0]
                                    const delta = human ? human.humanScore - botScore : null
                                    const isSelected = replay.dealId === selectedDealId

                                    return (
                                        <tr
                                            key={replay.dealId}
                                            onClick={() => setSelectedDealId(replay.dealId)}
                                            className={`cursor-pointer transition ${
                                                isSelected
                                                    ? 'bg-amber-500/10'
                                                    : 'hover:bg-slate-800/50'
                                            }`}
                                        >
                                            <td className="py-3 px-3 font-bold text-white">
                                                #{idx + 1} ({replay.dealId})
                                            </td>
                                            <td className="py-3 px-3">
                                                <span className="font-semibold text-amber-300">
                                                    {replay.finalContract.bid.name}
                                                </span>{' '}
                                                <span className="text-xs text-slate-400">
                                                    ({formatSuit(replay.finalContract.trumpSuit)}, {SHORT_SEAT_LABELS[replay.finalContract.bidderSeat]})
                                                </span>
                                            </td>
                                            <td className="py-3 px-3">
                                                {botScore >= 0 ? (
                                                    <span className="text-emerald-400 font-semibold">
                                                        {replay.finalContract.bidderSeat === 0 ? 'Felvevőként: Nyert' : 'Védőként: Nyert'}{' '}
                                                        <span className="text-xs text-slate-400 font-normal">
                                                            ({replay.bidderWon ? 'felvevő teljesített' : 'felvevő bukott'})
                                                        </span>
                                                    </span>
                                                ) : (
                                                    <span className="text-rose-400 font-semibold">
                                                        {replay.finalContract.bidderSeat === 0 ? 'Felvevőként: Vesztett' : 'Védőként: Vesztett'}{' '}
                                                        <span className="text-xs text-slate-400 font-normal">
                                                            ({replay.bidderWon ? 'felvevő teljesített' : 'felvevő bukott'})
                                                        </span>
                                                    </span>
                                                )}
                                            </td>
                                            <td className={`py-3 px-3 text-right font-mono font-bold ${
                                                botScore >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                            }`}>
                                                {formatScore(botScore)}
                                            </td>
                                            <td className="py-3 px-3">
                                                {human ? (
                                                    <span>
                                                        <span className="font-semibold text-sky-300">{human.contractName}</span>{' '}
                                                        <span className={`text-xs ${human.humanScore >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                                            ({human.humanScore >= 0 ? 'Nyert' : 'Vesztett'})
                                                        </span>
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-500 italic">Még nincs lejátszva</span>
                                                )}
                                            </td>
                                            <td className={`py-3 px-3 text-right font-mono font-bold ${
                                                !human
                                                    ? 'text-slate-600'
                                                    : human.humanScore >= 0
                                                    ? 'text-emerald-400'
                                                    : 'text-rose-400'
                                            }`}>
                                                {human ? formatScore(human.humanScore) : '—'}
                                            </td>
                                            <td className={`py-3 px-3 text-right font-mono font-bold ${
                                                delta === null
                                                    ? 'text-slate-600'
                                                    : delta >= 0
                                                    ? 'text-emerald-400'
                                                    : 'text-rose-400'
                                            }`}>
                                                {delta === null ? '—' : formatScore(delta)}
                                            </td>
                                            <td className="py-3 px-3 text-right">
                                                <div className="inline-flex items-center gap-2 justify-end">
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation()
                                                            setSelectedDealId(replay.dealId)
                                                            setReplayViewerDealId(replay.dealId)
                                                        }}
                                                        className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition"
                                                    >
                                                        🎬 Visszajátszó (Lépésről lépésre)
                                                    </button>
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation()
                                                            router.push(`/practice?arenaDealId=${replay.dealId}`)
                                                        }}
                                                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition"
                                                    >
                                                        Játék #{idx + 1}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                            <tfoot>
                                <tr className="border-t-2 border-slate-700 bg-slate-950/50 font-bold">
                                    <td className="py-3 px-3 text-slate-300" colSpan={3}>
                                        Összesen (5/5 leosztás)
                                    </td>
                                    <td className={`py-3 px-3 text-right font-mono ${
                                        totalBotSeat0 >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                    }`}>
                                        {formatScore(totalBotSeat0)}
                                    </td>
                                    <td className="py-3 px-3 text-slate-400 text-xs">
                                        {playedCount > 0 && playedCount < replays.length ? (
                                            <span>
                                                Lejátszott ({playedCount}/5): Bot{' '}
                                                <span className={botPlayedSubsetSum >= 0 ? 'text-emerald-400 font-mono' : 'text-rose-400 font-mono'}>
                                                    {formatScore(botPlayedSubsetSum)}
                                                </span>{' '}
                                                vs Te{' '}
                                                <span className={totalHumanSeat0 >= 0 ? 'text-emerald-400 font-mono' : 'text-rose-400 font-mono'}>
                                                    {formatScore(totalHumanSeat0)}
                                                </span>
                                            </span>
                                        ) : playedCount === replays.length ? (
                                            <span className="text-slate-400">Mind az 5 leosztás lejátszva</span>
                                        ) : (
                                            ''
                                        )}
                                    </td>
                                    <td className={`py-3 px-3 text-right font-mono ${
                                        playedCount === 0
                                            ? 'text-slate-500'
                                            : totalHumanSeat0 >= 0
                                            ? 'text-emerald-400'
                                            : 'text-rose-400'
                                    }`}>
                                        {playedCount > 0 ? formatScore(totalHumanSeat0) : '—'}
                                    </td>
                                    <td className={`py-3 px-3 text-right font-mono ${
                                        playedCount === 0
                                            ? 'text-slate-500'
                                            : totalHumanSeat0 - botPlayedSubsetSum >= 0
                                            ? 'text-emerald-400'
                                            : 'text-rose-400'
                                    }`}>
                                        {playedCount > 0 ? formatScore(totalHumanSeat0 - botPlayedSubsetSum) : '—'}
                                    </td>
                                    <td />
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </section>

                {/* Hand Selector Tabs */}
                <div className="flex flex-wrap gap-2">
                    {replays.map((replay, idx) => (
                        <button
                            key={replay.dealId}
                            onClick={() => setSelectedDealId(replay.dealId)}
                            className={`px-4 py-2 rounded-xl text-sm font-bold transition border ${
                                replay.dealId === selectedDealId
                                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-lg shadow-amber-500/20'
                                    : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                            }`}
                        >
                            #{idx + 1} Leosztás — {replay.finalContract.bid.name}
                        </button>
                    ))}
                </div>

                {/* Step-by-step Replay Viewer Modal */}
                {activeReplayViewer && (
                    <div
                        className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-start justify-center p-4 sm:p-6 overflow-y-auto"
                        onClick={() => setReplayViewerDealId(null)}
                    >
                        <div
                            className="w-full max-w-6xl my-auto"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <ReplayViewer
                                replay={activeReplayViewer}
                                onClose={() => setReplayViewerDealId(null)}
                            />
                        </div>
                    </div>
                )}

                {/* Selected Hand Detailed Replay */}
                {selectedReplay && (
                    <section className="space-y-6 bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-4">
                            <div>
                                <h2 className="text-xl font-black text-white">
                                    Leosztás részletei: {selectedReplay.dealId} (Seed: {selectedReplay.seed})
                                </h2>
                                <p className="text-sm text-slate-400 mt-0.5">
                                    Végső vállalás:{' '}
                                    <span className="text-amber-300 font-bold">{selectedReplay.finalContract.bid.name}</span>{' '}
                                    • Adu: <span className="text-white font-semibold">{formatSuit(selectedReplay.finalContract.trumpSuit)}</span>{' '}
                                    • Felvevő: <span className="text-white font-semibold">{SEAT_LABELS[selectedReplay.finalContract.bidderSeat]}</span>{' '}
                                    • Eredmény:{' '}
                                    <span className={selectedReplay.bidderWon ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                                        {selectedReplay.bidderWon ? 'Felvevő nyert' : 'Felvevő bukott'}
                                    </span>
                                </p>
                            </div>
                            <button
                                onClick={() => router.push(`/practice?arenaDealId=${selectedReplay.dealId}`)}
                                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm shadow-lg transition"
                            >
                                ▶ Játék ugyanazzal a kézzel (Te vs Botok)
                            </button>
                        </div>

                        {/* Final Scores */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {([0, 1, 2] as SeatIndex[]).map(seat => {
                                const score = selectedReplay.finalScores[seat]
                                const isBidder = selectedReplay.finalContract.bidderSeat === seat
                                return (
                                    <div
                                        key={seat}
                                        className={`p-3.5 rounded-xl border ${
                                            isBidder
                                                ? 'bg-amber-500/10 border-amber-500/40'
                                                : 'bg-slate-950/60 border-slate-800'
                                        }`}
                                    >
                                        <div className="text-xs text-slate-400 flex items-center justify-between">
                                            <span>{SEAT_LABELS[seat]}</span>
                                            {isBidder && (
                                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                                                    Felvevő
                                                </span>
                                            )}
                                        </div>
                                        <div className={`text-xl font-black font-mono mt-1 ${
                                            score >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                        }`}>
                                            {formatScore(score)}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>

                        {/* Initial Hands */}
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                                    Kezdő lapok
                                </h3>
                                <button
                                    onClick={() => setShowAllHands(v => !v)}
                                    className="text-xs text-amber-400 hover:text-amber-300 font-semibold"
                                >
                                    {showAllHands ? 'Csak 0. hely mutatása' : 'Mindhárom kéz mutatása'}
                                </button>
                            </div>

                            {([0, 1, 2] as SeatIndex[])
                                .filter(seat => showAllHands || seat === 0)
                                .map(seat => (
                                    <div key={seat} className="bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                                        <div className="text-xs font-semibold text-slate-400 mb-2">
                                            {SEAT_LABELS[seat]} ({selectedReplay.initialHands[seat].length} lap)
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {selectedReplay.initialHands[seat].map(card => (
                                                <PlayingCard key={card.id} card={card} disabled className="!w-14 !h-20" />
                                            ))}
                                        </div>
                                    </div>
                                ))}
                        </div>

                        {/* Bidding History, Talon & Announcements */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2">
                                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                                    Licitmenet
                                </h3>
                                <ul className="space-y-1.5 text-xs">
                                    {selectedReplay.bidHistory.map((entry, i) => (
                                        <li key={i} className="flex items-center justify-between text-slate-300 border-b border-slate-800/60 pb-1 last:border-0">
                                            <span className="font-semibold">{SHORT_SEAT_LABELS[entry.seat]}</span>
                                            <span>
                                                {entry.action === 'place_bid' && (
                                                    <span className="text-amber-300 font-bold">
                                                        Bemondás: {entry.bid?.name}
                                                    </span>
                                                )}
                                                {entry.action === 'take_talon' && (
                                                    <span className="text-sky-300">
                                                        Talon felvéve → {entry.bid?.name}
                                                    </span>
                                                )}
                                                {entry.action === 'pass' && (
                                                    <span className="text-slate-500">Passz</span>
                                                )}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
                                <div>
                                    <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300 mb-2">
                                        Talon (eldobott 2 lap)
                                    </h3>
                                    <div className="flex gap-2">
                                        {selectedReplay.talon.map(card => (
                                            <PlayingCard key={card.id} card={card} disabled className="!w-14 !h-20" />
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                                        Bemondások (20 / 40)
                                    </h3>
                                    {selectedReplay.announcements.length === 0 ? (
                                        <p className="text-xs text-slate-500">Nem volt 20/40 bemondás.</p>
                                    ) : (
                                        <div className="flex flex-wrap gap-2">
                                            {selectedReplay.announcements.map((a, i) => (
                                                <span
                                                    key={i}
                                                    className="text-xs px-2.5 py-1 rounded-lg bg-blue-500/20 border border-blue-500/40 text-blue-200 font-semibold"
                                                >
                                                    {SHORT_SEAT_LABELS[a.seat]}: {a.type} ({formatSuit(a.suit)})
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Trick-by-trick Replay */}
                        <div className="space-y-3">
                            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                                Ütésről ütésre lejátszás (10 ütés)
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {selectedReplay.tricks.map(trick => (
                                    <div
                                        key={trick.trickIndex}
                                        className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5"
                                    >
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-slate-200">
                                                {trick.trickIndex + 1}. ütés • Hívott: {SHORT_SEAT_LABELS[trick.leadSeat]}
                                            </span>
                                            <span className="font-semibold text-emerald-400">
                                                Vitte: {SHORT_SEAT_LABELS[trick.winnerSeat]} ({trick.points} pont)
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2">
                                            {trick.cards.map(tc => {
                                                const isWinner = tc.seat === trick.winnerSeat
                                                return (
                                                    <div
                                                        key={tc.card.id}
                                                        className={`flex flex-col items-center p-2 rounded-lg border ${
                                                            isWinner
                                                                ? 'bg-emerald-500/10 border-emerald-500/40'
                                                                : 'bg-slate-900/60 border-slate-800'
                                                        }`}
                                                    >
                                                        <span className="text-[11px] text-slate-400 mb-1">
                                                            {SHORT_SEAT_LABELS[tc.seat]}
                                                        </span>
                                                        <PlayingCard card={tc.card} disabled className="!w-14 !h-20" />
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </section>
                )}
            </div>
        </div>
    )
}
