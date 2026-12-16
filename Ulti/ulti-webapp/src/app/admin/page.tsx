import React from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { isAdminEmail } from '@/lib/auth/admin'

interface AnalyticsEventRow {
    id: string
    event_name: string
    user_id: string | null
    properties: Record<string, unknown> | null
    created_at: string
}

export default async function AdminPage() {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        redirect('/')
    }

    if (!isAdminEmail(user.email)) {
        redirect('/dashboard')
    }

    const [
        { count: profilesCount },
        { count: roomsCount },
        { count: gamesCount },
        { count: academyCount },
        { data: recentEvents },
    ] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('rooms').select('id', { count: 'exact', head: true }),
        supabase.from('games').select('id', { count: 'exact', head: true }),
        supabase.from('academy_progress').select('id', { count: 'exact', head: true }),
        supabase
            .from('analytics_events')
            .select('id, event_name, user_id, properties, created_at')
            .order('created_at', { ascending: false })
            .limit(20),
    ])

    const stats = [
        { label: 'Regisztrált profilok', value: profilesCount ?? 0 },
        { label: 'Szobák', value: roomsCount ?? 0 },
        { label: 'Lejátszott partik', value: gamesCount ?? 0 },
        { label: 'Akadémia teljesítések', value: academyCount ?? 0 },
    ]

    const events = (recentEvents ?? []) as AnalyticsEventRow[]

    return (
        <div className="min-h-screen bg-slate-100 p-4 sm:p-8">
            <div className="max-w-5xl mx-auto space-y-6">
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-black text-slate-900">Founder Dashboard</h1>
                        <p className="text-slate-500 text-sm">
                            Valós idejű metrikák és analitikai események ({user.email})
                        </p>
                    </div>
                    <Link
                        href="/dashboard"
                        className="px-4 py-2 text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors w-fit"
                    >
                        ← Vissza a vezérlőpultra
                    </Link>
                </div>

                {/* KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    {stats.map((stat) => (
                        <div
                            key={stat.label}
                            className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200"
                        >
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                {stat.label}
                            </div>
                            <div className="text-3xl font-black text-slate-900 mt-2">
                                {stat.value}
                            </div>
                        </div>
                    ))}
                </div>

                {/* Recent Analytics Events */}
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
                    <h2 className="text-lg font-bold text-slate-900 mb-4">
                        Legutóbbi analitikai események
                    </h2>
                    {events.length === 0 ? (
                        <p className="text-sm text-slate-500">Még nincs rögzített esemény.</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead>
                                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                                        <th className="py-2 pr-4">Esemény</th>
                                        <th className="py-2 pr-4">Felhasználó</th>
                                        <th className="py-2 pr-4">Adatok</th>
                                        <th className="py-2">Időpont</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {events.map((ev) => (
                                        <tr key={ev.id}>
                                            <td className="py-2.5 pr-4 font-semibold text-slate-800">
                                                {ev.event_name}
                                            </td>
                                            <td className="py-2.5 pr-4 text-slate-500 font-mono text-xs">
                                                {ev.user_id ? ev.user_id.slice(0, 8) : 'anon'}
                                            </td>
                                            <td className="py-2.5 pr-4 text-slate-600 font-mono text-xs">
                                                {ev.properties ? JSON.stringify(ev.properties) : '{}'}
                                            </td>
                                            <td className="py-2.5 text-slate-500 text-xs whitespace-nowrap">
                                                {new Date(ev.created_at).toLocaleString('hu-HU')}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
