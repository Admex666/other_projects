import { describe, expect, it } from 'vitest'
import {
    BENCHMARK_DEALS,
    runBenchmarkSuite,
    simulateBotHand,
} from '../benchmark'

describe('benchmark suite', () => {
    it('defines 5 deterministic seeded deals with 12/10/10 card distribution', () => {
        expect(BENCHMARK_DEALS).toHaveLength(5)
        const seeds = new Set(BENCHMARK_DEALS.map(d => d.seed))
        expect(seeds.size).toBe(5)

        for (const deal of BENCHMARK_DEALS) {
            expect(deal.hands[0]).toHaveLength(12)
            expect(deal.hands[1]).toHaveLength(10)
            expect(deal.hands[2]).toHaveLength(10)

            const allIds = [
                ...deal.hands[0],
                ...deal.hands[1],
                ...deal.hands[2],
            ].map(c => c.id)
            expect(new Set(allIds).size).toBe(32)
        }
    })

    it('simulates all 5 deals cleanly to completion with 10 valid tricks and finite scores', () => {
        const replays = runBenchmarkSuite()
        expect(replays).toHaveLength(5)

        for (const replay of replays) {
            expect(replay.talon).toHaveLength(2)
            expect(replay.bidHistory.length).toBeGreaterThanOrEqual(1)
            expect(replay.tricks).toHaveLength(10)

            const playedCardIds = new Set<string>()
            for (const trick of replay.tricks) {
                expect(trick.cards).toHaveLength(3)
                for (const entry of trick.cards) {
                    expect(playedCardIds.has(entry.card.id)).toBe(false)
                    playedCardIds.add(entry.card.id)
                }
            }
            expect(playedCardIds.size).toBe(30)

            for (const talonCard of replay.talon) {
                expect(playedCardIds.has(talonCard.id)).toBe(false)
                playedCardIds.add(talonCard.id)
            }
            expect(playedCardIds.size).toBe(32)

            expect(Number.isFinite(replay.finalScores[0])).toBe(true)
            expect(Number.isFinite(replay.finalScores[1])).toBe(true)
            expect(Number.isFinite(replay.finalScores[2])).toBe(true)
            expect(
                replay.finalScores[0] + replay.finalScores[1] + replay.finalScores[2]
            ).toBe(0)
            expect(typeof replay.bidderWon).toBe('boolean')
        }
    })

    it('is deterministic across repeated runs', () => {
        const firstRun = runBenchmarkSuite()
        const secondRun = BENCHMARK_DEALS.map(deal => simulateBotHand(deal))
        expect(secondRun).toEqual(firstRun)
    })

    it('completes cleanly for L1, L2, and L3 bot levels on a benchmark deal', () => {
        const deal = BENCHMARK_DEALS[0]
        for (const level of ['L1', 'L2', 'L3'] as const) {
            const replay = simulateBotHand(deal, level)
            expect(replay.tricks).toHaveLength(10)
            expect(replay.talon).toHaveLength(2)
            expect(
                replay.finalScores[0] + replay.finalScores[1] + replay.finalScores[2]
            ).toBe(0)
            expect(typeof replay.bidderWon).toBe('boolean')
        }
    })

    it('runs benchmark suite cleanly for L2 on both v01 and v02', () => {
        for (const version of ['v01', 'v02'] as const) {
            const replays = runBenchmarkSuite('L2', version)
            expect(replays).toHaveLength(5)
            for (const replay of replays) {
                expect(replay.tricks).toHaveLength(10)
                expect(replay.talon).toHaveLength(2)
                expect(
                    replay.finalScores[0] + replay.finalScores[1] + replay.finalScores[2]
                ).toBe(0)
                expect(typeof replay.bidderWon).toBe('boolean')
            }
        }
    })
})
