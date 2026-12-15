import { describe, it, expect } from 'vitest'
import { ACADEMY_LESSONS } from '../lessons'
import { validatePlay } from '../../game/rules'

describe('ACADEMY_LESSONS', () => {
    it('contains 8 structured lessons with unique IDs', () => {
        expect(ACADEMY_LESSONS).toHaveLength(8)
        const ids = ACADEMY_LESSONS.map(l => l.id)
        expect(new Set(ids).size).toBe(8)
    })

    it('every lesson has non-empty title, summary, content, and explanation', () => {
        for (const lesson of ACADEMY_LESSONS) {
            expect(lesson.id.trim().length).toBeGreaterThan(0)
            expect(lesson.title.trim().length).toBeGreaterThan(0)
            expect(lesson.summary.trim().length).toBeGreaterThan(0)
            expect(lesson.content.length).toBeGreaterThan(0)
            expect(lesson.challenge.explanation.trim().length).toBeGreaterThan(0)
        }
    })

    it('all quiz challenges have valid options and correctIndex', () => {
        const quizzes = ACADEMY_LESSONS.filter(l => l.challenge.type === 'quiz')
        expect(quizzes.length).toBeGreaterThan(0)

        for (const lesson of quizzes) {
            if (lesson.challenge.type === 'quiz') {
                expect(lesson.challenge.options.length).toBeGreaterThanOrEqual(2)
                expect(lesson.challenge.correctIndex).toBeGreaterThanOrEqual(0)
                expect(lesson.challenge.correctIndex).toBeLessThan(lesson.challenge.options.length)
            }
        }
    })

    it('every play_challenge has at least 1 legal card and at least 1 illegal card via validatePlay', () => {
        const playChallenges = ACADEMY_LESSONS.filter(l => l.challenge.type === 'play_challenge')
        expect(playChallenges.length).toBe(3)

        for (const lesson of playChallenges) {
            if (lesson.challenge.type === 'play_challenge') {
                const { hand, leadCard, trickCards, trumpSuit, isNoTrump } = lesson.challenge
                const results = hand.map(card =>
                    validatePlay(card, hand, leadCard, trickCards, trumpSuit, isNoTrump)
                )

                const legalCount = results.filter(r => r.isValid).length
                const illegalCount = results.filter(r => !r.isValid).length

                expect(legalCount).toBeGreaterThanOrEqual(1)
                expect(illegalCount).toBeGreaterThanOrEqual(1)
            }
        }
    })
})
