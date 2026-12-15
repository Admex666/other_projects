'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { ACADEMY_LESSONS, AcademyLesson } from '@/lib/academy/lessons'
import { Card } from '@/lib/game/deck'
import { validatePlay } from '@/lib/game/rules'
import { PlayingCard } from '@/components/game/Card'
import { Hand } from '@/components/game/Hand'
import { trackEvent } from '@/lib/analytics/events'
import { createClient } from '@/utils/supabase/client'

interface ChallengeFeedback {
    isCorrect: boolean
    message: string
    explanation: string
}

const SUIT_LABELS: Record<string, string> = {
    piros: 'Piros',
    tok: 'Tök',
    zold: 'Zöld',
    makk: 'Makk',
}

export default function AcademyPage() {
    const supabase = createClient()
    const [userId, setUserId] = useState<string | null>(null)
    const [activeIndex, setActiveIndex] = useState(0)
    const [completedIds, setCompletedIds] = useState<string[]>([])
    const [selectedOption, setSelectedOption] = useState<number | null>(null)
    const [selectedCardId, setSelectedCardId] = useState<string | undefined>(undefined)
    const [feedback, setFeedback] = useState<ChallengeFeedback | null>(null)

    const currentLesson: AcademyLesson = ACADEMY_LESSONS[activeIndex]
    const completedCount = completedIds.length
    const progressPct = Math.round((completedCount / ACADEMY_LESSONS.length) * 100)

    useEffect(() => {
        let mounted = true
        supabase.auth.getUser().then(async ({ data }) => {
            if (!mounted || !data.user) return
            setUserId(data.user.id)
            const { data: rows } = await supabase
                .from('academy_progress')
                .select('lesson_id')
                .eq('user_id', data.user.id)
            if (mounted && rows) {
                setCompletedIds(rows.map((r: { lesson_id: string }) => r.lesson_id))
            }
        })
        return () => {
            mounted = false
        }
    }, [supabase])

    const selectLesson = (index: number) => {
        setActiveIndex(index)
        setSelectedOption(null)
        setSelectedCardId(undefined)
        setFeedback(null)
    }

    const markCompleted = async (lessonId: string) => {
        if (completedIds.includes(lessonId)) return
        setCompletedIds((prev) => [...prev, lessonId])
        void trackEvent('academy_step_completed', { lesson_id: lessonId })

        if (userId) {
            try {
                await supabase
                    .from('academy_progress')
                    .upsert(
                        { user_id: userId, lesson_id: lessonId },
                        { onConflict: 'user_id,lesson_id' }
                    )
            } catch {
                // Non-blocking
            }
        }
    }

    const handleQuizSelect = (optionIndex: number) => {
        if (currentLesson.challenge.type !== 'quiz') return
        setSelectedOption(optionIndex)
        const isCorrect = optionIndex === currentLesson.challenge.correctIndex
        setFeedback({
            isCorrect,
            message: isCorrect ? 'Helyes válasz!' : 'Nem egészen — próbáld újra!',
            explanation: currentLesson.challenge.explanation,
        })
        if (isCorrect) {
            void markCompleted(currentLesson.id)
        }
    }

    const handlePlayCard = (card: Card) => {
        if (currentLesson.challenge.type !== 'play_challenge') return
        const { hand, leadCard, trickCards, trumpSuit, isNoTrump, explanation } = currentLesson.challenge
        setSelectedCardId(card.id)
        const result = validatePlay(card, hand, leadCard, trickCards, trumpSuit, isNoTrump)
        setFeedback({
            isCorrect: result.isValid,
            message: result.isValid
                ? 'Szabályos lap! Szép munka!'
                : result.error || 'Ez a lap most nem szabályos.',
            explanation,
        })
        if (result.isValid) {
            void markCompleted(currentLesson.id)
        }
    }

    return (
        <div className="min-h-screen bg-slate-100 p-4 sm:p-8">
            <div className="max-w-6xl mx-auto space-y-6">
                {/* Header */}
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-3 mb-1">
                            <Link
                                href="/dashboard"
                                className="text-sm font-semibold text-slate-500 hover:text-slate-900 transition-colors"
                            >
                                ← Vissza a vezérlőpultra
                            </Link>
                        </div>
                        <h1 className="text-2xl font-black text-slate-900">🎓 Ulti Akadémia</h1>
                        <p className="text-slate-500 text-sm">
                            Tanuld meg a magyar ulti szabályait 8 interaktív leckében.
                        </p>
                    </div>
                    <div className="w-full sm:w-64">
                        <div className="flex justify-between text-xs font-bold text-slate-600 mb-1.5">
                            <span>Haladás</span>
                            <span>
                                {completedCount} / {ACADEMY_LESSONS.length} ({progressPct}%)
                            </span>
                        </div>
                        <div className="w-full h-3 bg-slate-200 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-emerald-600 transition-all duration-300"
                                style={{ width: `${progressPct}%` }}
                            />
                        </div>
                    </div>
                </div>

                {/* Main Grid */}
                <div className="grid lg:grid-cols-12 gap-6">
                    {/* Sidebar Stepper */}
                    <aside className="lg:col-span-4 bg-white rounded-2xl p-4 shadow-sm border border-slate-200 space-y-2 h-fit">
                        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-2 pb-1">
                            Leckék
                        </h2>
                        {ACADEMY_LESSONS.map((lesson, idx) => {
                            const isActive = idx === activeIndex
                            const isDone = completedIds.includes(lesson.id)
                            return (
                                <button
                                    key={lesson.id}
                                    onClick={() => selectLesson(idx)}
                                    className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 ${
                                        isActive
                                            ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                                            : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                                    }`}
                                >
                                    <span
                                        className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                                            isDone
                                                ? 'bg-emerald-500 text-white'
                                                : isActive
                                                ? 'bg-white/20 text-white'
                                                : 'bg-slate-100 text-slate-600'
                                        }`}
                                    >
                                        {isDone ? '✓' : lesson.order}
                                    </span>
                                    <div className="min-w-0">
                                        <div className="font-bold text-sm truncate">{lesson.title}</div>
                                        <div
                                            className={`text-xs truncate ${
                                                isActive ? 'text-slate-300' : 'text-slate-500'
                                            }`}
                                        >
                                            {lesson.summary}
                                        </div>
                                    </div>
                                </button>
                            )
                        })}
                    </aside>

                    {/* Lesson Content + Challenge */}
                    <main className="lg:col-span-8 bg-white rounded-2xl p-6 sm:p-8 shadow-sm border border-slate-200 space-y-6">
                        <div className="border-b border-slate-100 pb-4">
                            <span className="inline-block text-xs font-bold uppercase tracking-wider text-red-600 bg-red-50 px-2.5 py-1 rounded-full mb-2">
                                {currentLesson.order}. Lecke
                            </span>
                            <h2 className="text-2xl font-black text-slate-900">{currentLesson.title}</h2>
                            <p className="text-slate-500 text-sm mt-1">{currentLesson.summary}</p>
                        </div>

                        <div className="space-y-3 text-slate-700 leading-relaxed">
                            {currentLesson.content.map((paragraph, i) => (
                                <p key={i}>{paragraph}</p>
                            ))}
                        </div>

                        {/* Interactive Challenge */}
                        <div className="bg-slate-50 rounded-2xl p-5 sm:p-6 border border-slate-200 space-y-4">
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                Gyakorló feladat
                            </div>

                            {currentLesson.challenge.type === 'quiz' ? (
                                <div className="space-y-3">
                                    <p className="font-bold text-slate-900">
                                        {currentLesson.challenge.question}
                                    </p>
                                    <div className="space-y-2">
                                        {currentLesson.challenge.options.map((option, idx) => {
                                            const isSelected = selectedOption === idx
                                            return (
                                                <button
                                                    key={idx}
                                                    onClick={() => handleQuizSelect(idx)}
                                                    className={`w-full text-left px-4 py-3 rounded-xl border font-medium text-sm transition-all ${
                                                        isSelected
                                                            ? 'border-slate-900 bg-slate-900 text-white'
                                                            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'
                                                    }`}
                                                >
                                                    {option}
                                                </button>
                                            )
                                        })}
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <p className="font-bold text-slate-900">
                                        {currentLesson.challenge.prompt}
                                    </p>
                                    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-600">
                                        <span className="bg-white px-3 py-1 rounded-lg border border-slate-200">
                                            {currentLesson.challenge.isNoTrump
                                                ? 'Játék: Színnélküli'
                                                : `Adu: ${
                                                      currentLesson.challenge.trumpSuit
                                                          ? SUIT_LABELS[currentLesson.challenge.trumpSuit]
                                                          : 'Nincs'
                                                  }`}
                                        </span>
                                    </div>

                                    {currentLesson.challenge.trickCards.length > 0 && (
                                        <div className="space-y-2">
                                            <div className="text-xs font-bold text-slate-500 uppercase">
                                                Asztalon lévő lap(ok):
                                            </div>
                                            <div className="flex flex-wrap gap-3">
                                                {currentLesson.challenge.trickCards.map((c) => (
                                                    <PlayingCard key={c.id} card={c} disabled />
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    <div className="space-y-1">
                                        <div className="text-xs font-bold text-slate-500 uppercase">
                                            A te kezed (kattints egy lapra):
                                        </div>
                                        <Hand
                                            cards={currentLesson.challenge.hand}
                                            onPlayCard={handlePlayCard}
                                            selectedCardId={selectedCardId}
                                        />
                                    </div>
                                </div>
                            )}

                            {feedback && (
                                <div
                                    className={`rounded-xl p-4 border text-sm ${
                                        feedback.isCorrect
                                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                            : 'bg-rose-50 border-rose-200 text-rose-900'
                                    }`}
                                >
                                    <div className="font-bold mb-1">{feedback.message}</div>
                                    <div>{feedback.explanation}</div>
                                </div>
                            )}
                        </div>

                        {/* Navigation */}
                        <div className="flex justify-between pt-2">
                            <button
                                onClick={() => selectLesson(Math.max(0, activeIndex - 1))}
                                disabled={activeIndex === 0}
                                className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                                ← Előző lecke
                            </button>
                            <button
                                onClick={() =>
                                    selectLesson(Math.min(ACADEMY_LESSONS.length - 1, activeIndex + 1))
                                }
                                disabled={activeIndex === ACADEMY_LESSONS.length - 1}
                                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-black disabled:opacity-40"
                            >
                                Következő lecke →
                            </button>
                        </div>
                    </main>
                </div>
            </div>
        </div>
    )
}
