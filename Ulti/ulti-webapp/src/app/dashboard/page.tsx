'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import { useAuthStore } from '@/store/authStore'

export default function DashboardPage() {
    const router = useRouter()
    const supabase = createClient()
    const { user, setUser } = useAuthStore()
    const [roomName, setRoomName] = useState('')
    const [joinCode, setJoinCode] = useState('')
    const [loading, setLoading] = useState(false)
    const [inQueue, setInQueue] = useState(false)
    const [waitingCount, setWaitingCount] = useState(0)
    const [queueLoading, setQueueLoading] = useState(false)
    const [isAdmin, setIsAdmin] = useState(false)

    const handleJoinRoom = () => {
        if (joinCode.length === 4) {
            router.push(`/join/${joinCode}`)
        }
    }

    useEffect(() => {
        supabase.auth.getUser().then(({ data }) => {
            if (!data.user) {
                router.push('/')
            } else {
                setUser(data.user)
            }
        })
    }, [supabase.auth, router, setUser])

    useEffect(() => {
        if (!user) return
        let cancelled = false
        fetch('/api/auth/is-admin')
            .then((res) => (res.ok ? res.json() : { isAdmin: false }))
            .then((data) => {
                if (!cancelled) {
                    setIsAdmin(Boolean(data?.isAdmin))
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setIsAdmin(false)
                }
            })
        return () => {
            cancelled = true
        }
    }, [user])

    const handleCreateRoom = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)
        try {
            const res = await fetch('/api/room/create', {
                method: 'POST',
                body: JSON.stringify({ name: roomName || `${user?.email}'s Ulti Room`, isPrivate: false }),
                headers: { 'Content-Type': 'application/json' }
            })
            const result = await res.json()
            if (result.room) {
                router.push(`/room/${result.room.short_code}`)
            } else {
                alert(result.error)
            }
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        if (!inQueue) return
        const interval = setInterval(async () => {
            try {
                const res = await fetch('/api/matchmaking')
                if (!res.ok) return
                const data = await res.json()
                setWaitingCount(data.waitingCount ?? 0)
                if (data.matchedRoomCode) {
                    setInQueue(false)
                    router.push(`/room/${data.matchedRoomCode}`)
                }
            } catch {
                // Ignore transient poll errors
            }
        }, 2500)
        return () => clearInterval(interval)
    }, [inQueue, router])

    const handleToggleMatchmaking = async () => {
        setQueueLoading(true)
        try {
            const action = inQueue ? 'leave' : 'join'
            const res = await fetch('/api/matchmaking', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action }),
            })
            const data = await res.json()
            if (data.matchedRoomCode) {
                setInQueue(false)
                router.push(`/room/${data.matchedRoomCode}`)
                return
            }
            setInQueue(Boolean(data.inQueue))
            setWaitingCount(data.waitingCount ?? 0)
        } finally {
            setQueueLoading(false)
        }
    }

    const handleLogout = async () => {
        await supabase.auth.signOut()
        setIsAdmin(false)
        setUser(null)
        router.push('/')
    }

    if (!user) return null

    return (
        <div className="min-h-screen bg-slate-100 p-4 sm:p-8">
            <div className="max-w-4xl mx-auto space-y-8">

                {/* Header */}
                <div className="bg-white rounded-2xl p-6 shadow-sm flex justify-between items-center border border-slate-200">
                    <div>
                        <h1 className="text-2xl font-black text-slate-800">Üdvözlünk, <span className="text-red-600">{user.email?.split('@')[0]}!</span></h1>
                        <p className="text-slate-500">Itt indíthatsz új játékot vagy kereshetsz szobát.</p>
                    </div>
                    <button onClick={handleLogout} className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-red-600 bg-slate-50 hover:bg-red-50 rounded-lg transition-colors">
                        Kijelentkezés
                    </button>
                </div>

                <div className="grid md:grid-cols-2 gap-8">

                    {/* Create Room */}
                    <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
                        <div className="w-12 h-12 bg-red-100 text-red-600 rounded-xl flex items-center justify-center text-2xl mb-6">🃏</div>
                        <h2 className="text-xl font-bold mb-2">Új Szoba Nyitása</h2>
                        <p className="text-slate-500 mb-6 text-sm">Hozz létre egy új szobát és hívd meg a barátaidat a linkkel.</p>

                        <form onSubmit={handleCreateRoom} className="space-y-4">
                            <input
                                type="text"
                                value={roomName}
                                onChange={(e) => setRoomName(e.target.value)}
                                placeholder="Pl. Péntek esti Ulti"
                                className="w-full px-4 py-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-red-500 outline-none"
                            />
                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full bg-slate-900 hover:bg-black text-white font-bold py-3 rounded-xl transition-all shadow-md shadow-slate-900/20"
                            >
                                {loading ? 'Létrehozás...' : 'Szoba Indítása'}
                            </button>
                        </form>
                    </div>

                    {/* Quick Actions / Stats placeholder */}
                    <div className="bg-gradient-to-br from-red-600 to-rose-700 rounded-2xl p-8 shadow-lg text-white">
                        <h2 className="text-xl font-bold mb-2">Gyors Csatlakozás</h2>
                        <p className="opacity-80 mb-6 text-sm">Van 4 karakteres szobakódod? Írd be ide!</p>
                        <div className="flex space-x-2">
                            <input
                                type="text"
                                placeholder="Pl. ABC4"
                                className="flex-1 px-4 py-3 rounded-xl text-slate-900 outline-none uppercase font-bold tracking-widest"
                                maxLength={4}
                                value={joinCode}
                                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                                onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
                            />
                            <button onClick={handleJoinRoom} disabled={loading || joinCode.length !== 4} className="bg-white text-red-600 font-bold px-6 py-3 rounded-xl hover:bg-slate-50 transition-colors disabled:opacity-50">Hajrá!</button>
                        </div>
                    </div>
                </div>

                {/* Practice vs AI */}
                <div className="bg-gradient-to-r from-emerald-700 to-teal-800 rounded-2xl p-8 shadow-lg text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
                    <div>
                        <div className="inline-flex items-center gap-2 bg-white/15 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-3">
                            🤖 Gyakorló mód
                        </div>
                        <h2 className="text-2xl font-black mb-1">Gyakorlás AI ellen</h2>
                        <p className="text-emerald-100 text-sm">Játssz egyedül 2 okos bot ellen! Teljes magyar ulti szabályrendszerrel, helyben a böngészőben.</p>
                    </div>
                    <button
                        onClick={() => router.push('/practice')}
                        className="shrink-0 bg-white text-emerald-800 font-black px-6 py-3.5 rounded-xl hover:bg-emerald-50 transition-colors shadow-md"
                    >
                        Gyakorlás Indítása →
                    </button>
                </div>

                {/* Matchmaking + Ulti Academy */}
                <div className="grid md:grid-cols-2 gap-8">
                    <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200 flex flex-col justify-between">
                        <div>
                            <div className="w-12 h-12 bg-amber-100 text-amber-700 rounded-xl flex items-center justify-center text-2xl mb-6">⚡</div>
                            <h2 className="text-xl font-bold mb-2">Gyors Játék (Matchmaking)</h2>
                            <p className="text-slate-500 mb-6 text-sm">
                                Csatlakozz a várólistához! Amint 3 játékos összegyűlik, automatikusan elindul az asztal.
                            </p>
                        </div>
                        <div className="space-y-3">
                            {inQueue && (
                                <div className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
                                    Várakozás játékosokra... ({waitingCount}/3 a sorban)
                                </div>
                            )}
                            <button
                                onClick={handleToggleMatchmaking}
                                disabled={queueLoading}
                                className={`w-full font-bold py-3 rounded-xl transition-all shadow-md ${
                                    inQueue
                                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                        : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                                }`}
                            >
                                {queueLoading
                                    ? 'Folyamatban...'
                                    : inQueue
                                    ? 'Kilépés a sorból'
                                    : 'Játékos keresése'}
                            </button>
                        </div>
                    </div>

                    <div className="bg-gradient-to-br from-indigo-700 to-violet-800 rounded-2xl p-8 shadow-lg text-white flex flex-col justify-between">
                        <div>
                            <div className="w-12 h-12 bg-white/15 rounded-xl flex items-center justify-center text-2xl mb-6">🎓</div>
                            <h2 className="text-xl font-bold mb-2">Ulti Academy</h2>
                            <p className="text-indigo-100 mb-6 text-sm">
                                Ismerd meg a magyar ulti szabályait, a licitet és a színre szín játékot 8 interaktív leckében.
                            </p>
                        </div>
                        <button
                            onClick={() => router.push('/academy')}
                            className="w-full bg-white text-indigo-800 font-black py-3 rounded-xl hover:bg-indigo-50 transition-colors shadow-md"
                        >
                            Akadémia Megnyitása →
                        </button>
                    </div>
                </div>

                {/* GTO / EV Review */}
                <div className="bg-gradient-to-r from-slate-800 via-indigo-900 to-slate-900 rounded-2xl p-8 shadow-lg text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 border border-indigo-500/30">
                    <div>
                        <div className="inline-flex items-center gap-2 bg-indigo-500/25 text-indigo-200 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-3">
                            📊 Meccselemzés
                        </div>
                        <h2 className="text-2xl font-black mb-1">🧠 GTO / EV Értékelő</h2>
                        <p className="text-indigo-100/90 text-sm">
                            Nézd vissza lejátszott gyakorló meccseidet lépésről lépésre EV grafikonnal, pontossági statisztikával és spot gyakorlóval.
                        </p>
                    </div>
                    <Link
                        href="/ev-review"
                        className="shrink-0 bg-white text-indigo-900 font-black px-6 py-3.5 rounded-xl hover:bg-indigo-50 transition-colors shadow-md"
                    >
                        EV Értékelő Megnyitása →
                    </Link>
                </div>

                {/* Admin-only Bot Arena & Founder Dashboard */}
                {isAdmin && (
                    <div className="bg-slate-900 rounded-2xl p-8 shadow-lg text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 border border-slate-800">
                        <div>
                            <div className="inline-flex items-center gap-2 bg-amber-500/20 text-amber-300 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-3">
                                Admin
                            </div>
                            <h2 className="text-2xl font-black mb-1">🤖 Bot Aréna &amp; Benchmark</h2>
                            <p className="text-slate-300 text-sm">
                                Bot verziók összehasonlítása, determinisztikus benchmark leosztások és emberi összemérés.
                            </p>
                            <div className="mt-3">
                                <Link
                                    href="/admin"
                                    className="text-xs font-semibold text-slate-400 hover:text-white underline underline-offset-4 transition-colors"
                                >
                                    Founder Dashboard megnyitása →
                                </Link>
                            </div>
                        </div>
                        <Link
                            href="/bot-arena"
                            className="shrink-0 bg-amber-400 text-slate-950 font-black px-6 py-3.5 rounded-xl hover:bg-amber-300 transition-colors shadow-md"
                        >
                            Bot Aréna Megnyitása →
                        </Link>
                    </div>
                )}

            </div>
        </div>
    )
}
