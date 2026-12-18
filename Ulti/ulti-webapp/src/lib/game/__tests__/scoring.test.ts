import { describe, expect, it } from 'vitest'
import { Card, Rank, Suit } from '../deck'
import {
    applyDoubleToState,
    createBid,
    getComponentEffectiveDoubles,
    getContractComponents,
} from '../rules'
import { calculateGameScore } from '../scoring'
import { GameStateData, TrickCard } from '@/store/gameStore'

function card(suit: Suit, rank: Rank): Card {
    const value = rank === 'asz' || rank === 'x' ? 10 : 0
    return { id: `${suit}_${rank}`, suit, rank, value, basePowerLevel: 0 }
}

function makeTrick(
    winner: string,
    c1: { player_id: string; card: Card },
    c2: { player_id: string; card: Card },
    c3: { player_id: string; card: Card }
): { winner: string; cards: TrickCard[] } {
    return { winner, cards: [c1, c2, c3] }
}

function makeDummyTricks(
    count: number,
    winner: string,
    lastTrickOverride?: { winner: string; cards: TrickCard[] }
) {
    const tricks = []
    for (let i = 0; i < count; i++) {
        if (i === count - 1 && lastTrickOverride) {
            tricks.push(lastTrickOverride)
        } else {
            tricks.push(
                makeTrick(
                    winner,
                    { player_id: 'p1', card: card('makk', 'vii') },
                    { player_id: 'p2', card: card('makk', 'viii') },
                    { player_id: 'p3', card: card('makk', 'ix') }
                )
            )
        }
    }
    return tricks
}

describe('Per-component doubling & scoring', () => {
    it('extracts contract components accurately', () => {
        expect(getContractComponents(createBid({ baseContract: 'parti' }))).toEqual(['parti'])
        expect(getContractComponents(createBid({ baseContract: 'parti', hasUlti: true }))).toEqual(['parti', 'ulti'])
        expect(getContractComponents(createBid({ baseContract: '40-100', hasUlti: true, hasNegyAsz: true }))).toEqual([
            '40-100',
            'ulti',
            'negy_asz',
        ])
        expect(getContractComponents(createBid({ baseContract: 'pass' }))).toEqual([])
    })

    it('scores independent Kontra/Rekontra on parti and ulti separately', () => {
        // p1 wins Parti (>=50 pts) AND wins Ulti (plays piros_vii and wins trick 10)
        // parti has Kontra + Rekontra (4x -> +4 per defender)
        // ulti has Kontra only (2x -> +8 per defender)
        // Total = +12 per defender -> p1 = +24, p2 = -12, p3 = -12
        const tricks = makeDummyTricks(10, 'p1', {
            winner: 'p1',
            cards: [
                { player_id: 'p1', card: card('piros', 'vii') },
                { player_id: 'p2', card: card('tok', 'vii') },
                { player_id: 'p3', card: card('zold', 'vii') },
            ],
        })
        tricks[0] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('tok', 'asz') },
            { player_id: 'p2', card: card('tok', 'x') },
            { player_id: 'p3', card: card('zold', 'asz') }
        ) // 30 pts
        tricks[1] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('zold', 'x') },
            { player_id: 'p2', card: card('makk', 'asz') },
            { player_id: 'p3', card: card('makk', 'x') }
        ) // +30 = 60 pts (avoid Csendes 100, avoid Csendes Durchmars by giving p2 trick 2)
        tricks[2].winner = 'p2'

        const bid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'p1' })
        const state: GameStateData = {
            tricksWon: tricks,
            doubles: [
                { player_id: 'p2', type: 'kontra', component: 'parti' },
                { player_id: 'p1', type: 'rekontra', component: 'parti' },
                { player_id: 'p3', type: 'kontra', component: 'ulti' },
            ],
        }

        const result = calculateGameScore(state, bid, 'piros', 'p1', 'p2', 'p3')
        expect(result.bidSuccessful).toBe(true)
        expect(result.scores.p1.moneyDelta).toBe(24)
        expect(result.scores.p2.moneyDelta).toBe(-12)
        expect(result.scores.p3.moneyDelta).toBe(-12)
    })

    it('caps component effective doubles at 2 even if all + specific overlap', () => {
        const doubles = [
            { player_id: 'p2', type: 'kontra', component: 'parti' },
            { player_id: 'p3', type: 'kontra', component: 'all' },
        ]
        expect(getComponentEffectiveDoubles(doubles, 'parti')).toBe(1)
        expect(getComponentEffectiveDoubles(doubles, 'ulti')).toBe(1)
    })

    it('validates per-component doubling transitions in applyDoubleToState', () => {
        const bid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'p1' })

        // Defender cannot double invalid component
        const invalidComp = applyDoubleToState({
            doubles: [],
            playerId: 'p2',
            isBidWinner: false,
            currentBid: bid,
            requestedType: 'kontra',
            requestedComponent: 'negy_asz',
        })
        expect(invalidComp.ok).toBe(false)

        // Bidder cannot kontra
        const bidderKontra = applyDoubleToState({
            doubles: [],
            playerId: 'p1',
            isBidWinner: true,
            currentBid: bid,
            requestedType: 'kontra',
            requestedComponent: 'parti',
        })
        expect(bidderKontra.ok).toBe(false)

        // Defender kontras parti
        const step1 = applyDoubleToState({
            doubles: [],
            playerId: 'p2',
            isBidWinner: false,
            currentBid: bid,
            requestedType: 'kontra',
            requestedComponent: 'parti',
        })
        expect(step1.ok).toBe(true)
        if (!step1.ok) return

        // Defender cannot kontra parti again
        const dupParti = applyDoubleToState({
            doubles: step1.nextDoubles,
            playerId: 'p3',
            isBidWinner: false,
            currentBid: bid,
            requestedType: 'kontra',
            requestedComponent: 'parti',
        })
        expect(dupParti.ok).toBe(false)

        // Defender can still kontra remaining 'ulti' via 'all' (expands to 'ulti')
        const step2 = applyDoubleToState({
            doubles: step1.nextDoubles,
            playerId: 'p3',
            isBidWinner: false,
            currentBid: bid,
            requestedType: 'kontra',
            requestedComponent: 'all',
        })
        expect(step2.ok).toBe(true)
        if (!step2.ok) return
        expect(step2.addedEntries).toEqual([{ player_id: 'p3', type: 'kontra', component: 'ulti' }])

        // Bidder can rekontra both parti and ulti independently (total 4 entries in doubles)
        const step3 = applyDoubleToState({
            doubles: step2.nextDoubles,
            playerId: 'p1',
            isBidWinner: true,
            currentBid: bid,
            requestedType: 'rekontra',
            requestedComponent: 'parti',
        })
        expect(step3.ok).toBe(true)
        if (!step3.ok) return

        const step4 = applyDoubleToState({
            doubles: step3.nextDoubles,
            playerId: 'p1',
            isBidWinner: true,
            currentBid: bid,
            requestedType: 'rekontra',
            requestedComponent: 'ulti',
        })
        expect(step4.ok).toBe(true)
        if (!step4.ok) return
        expect(step4.nextDoubles).toHaveLength(4)
        expect(getComponentEffectiveDoubles(step4.nextDoubles, 'parti')).toBe(2)
        expect(getComponentEffectiveDoubles(step4.nextDoubles, 'ulti')).toBe(2)
    })
})
