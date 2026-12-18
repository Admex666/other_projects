import { describe, it, expect } from 'vitest'
import { Card, Suit, Rank, generateDeck, dealCards, getCardPower } from '../deck'
import {
    validatePlay,
    resolveTrickWinner,
    createBid,
    isValidBidCombination,
    isValidNextBid,
    resolveAutoTrumpSelection,
    AVAILABLE_BIDS,
} from '../rules'
import { calculateGameScore } from '../scoring'
import { GameStateData, TrickCard } from '@/store/gameStore'

function card(suit: Suit, rank: Rank): Card {
    const value = rank === 'asz' || rank === 'x' ? 10 : 0
    const basePowers: Record<Rank, number> = {
        vii: 1, viii: 2, ix: 3, also: 4, felso: 5, kiraly: 6, x: 7, asz: 8,
    }
    return {
        id: `${suit}_${rank}`,
        suit,
        rank,
        value,
        basePowerLevel: basePowers[rank],
    }
}

function makeTrick(winner: string, c1: TrickCard, c2: TrickCard, c3: TrickCard) {
    return { winner, cards: [c1, c2, c3] }
}

function makeDummyTricks(
    count: number,
    winnerForAll: string,
    overrideLast?: { winner: string; cards: TrickCard[] }
) {
    const tricks = []
    for (let i = 0; i < count; i++) {
        if (overrideLast && i === count - 1) {
            tricks.push(overrideLast)
        } else {
            tricks.push(
                makeTrick(
                    winnerForAll,
                    { player_id: 'p1', card: card('tok', 'vii') },
                    { player_id: 'p2', card: card('tok', 'viii') },
                    { player_id: 'p3', card: card('tok', 'ix') }
                )
            )
        }
    }
    return tricks
}

describe('deck.ts', () => {
    it('generates a 32-card deck and deals 12-10-10', () => {
        const deck = generateDeck()
        expect(deck).toHaveLength(32)
        const dealt = dealCards(deck)
        expect(dealt.player1).toHaveLength(12)
        expect(dealt.player2).toHaveLength(10)
        expect(dealt.player3).toHaveLength(10)
    })

    it('computes getCardPower differently for Adujáték vs Színnélküli', () => {
        const x = card('piros', 'x')
        const kiraly = card('piros', 'kiraly')
        const also = card('piros', 'also')
        const ix = card('piros', 'ix')

        // Adujáték: X(7) > Király(6) > Felső(5) > Alsó(4) > IX(3)
        expect(getCardPower(x, false)).toBe(7)
        expect(getCardPower(kiraly, false)).toBe(6)
        expect(getCardPower(x, false)).toBeGreaterThan(getCardPower(kiraly, false))

        // Színnélküli: Király(7) > Felső(6) > Alsó(5) > X(4) > IX(3)
        expect(getCardPower(kiraly, true)).toBe(7)
        expect(getCardPower(also, true)).toBe(5)
        expect(getCardPower(x, true)).toBe(4)
        expect(getCardPower(ix, true)).toBe(3)
        expect(getCardPower(also, true)).toBeGreaterThan(getCardPower(x, true))
        expect(getCardPower(x, true)).toBeGreaterThan(getCardPower(ix, true))
    })
})

describe('rules.ts — trick resolution & play validation', () => {
    it('resolves trick winner in Adujáték (trump beats led Ace, X beats Király)', () => {
        const t1 = [
            { player_id: 'p1', card: card('tok', 'kiraly') },
            { player_id: 'p2', card: card('tok', 'x') },
            { player_id: 'p3', card: card('tok', 'vii') },
        ]
        expect(resolveTrickWinner(t1, 'piros', false)?.player_id).toBe('p2')

        const t2 = [
            { player_id: 'p1', card: card('tok', 'asz') },
            { player_id: 'p2', card: card('piros', 'vii') },
            { player_id: 'p3', card: card('tok', 'x') },
        ]
        expect(resolveTrickWinner(t2, 'piros', false)?.player_id).toBe('p2')
    })

    it('resolves trick winner in Színnélküli (Alsó beats X, no trumps)', () => {
        const t = [
            { player_id: 'p1', card: card('tok', 'x') },
            { player_id: 'p2', card: card('tok', 'also') },
            { player_id: 'p3', card: card('piros', 'asz') },
        ]
        expect(resolveTrickWinner(t, null, true)?.player_id).toBe('p2')
    })

    it('enforces overtrick (íberelés) according to Színnélküli card power', () => {
        const lead = card('tok', 'x')
        const hand = [card('tok', 'vii'), card('tok', 'also')]

        // In Színnélküli, Alsó > X, so playing VII when holding Alsó violates overtrick
        const resInvalid = validatePlay(card('tok', 'vii'), hand, lead, [lead], null, true)
        expect(resInvalid.isValid).toBe(false)

        const resValid = validatePlay(card('tok', 'also'), hand, lead, [lead], null, true)
        expect(resValid.isValid).toBe(true)

        // In Adujáték, X > Alsó, so Alsó cannot overtrick X -> VII is allowed
        const resAdu = validatePlay(card('tok', 'vii'), hand, lead, [lead], 'piros', false)
        expect(resAdu.isValid).toBe(true)
    })

    it('enforces following suit and playing trump when void', () => {
        const lead = card('tok', 'kiraly')
        const handWithTrump = [card('piros', 'vii'), card('zold', 'asz')]
        expect(validatePlay(card('zold', 'asz'), handWithTrump, lead, [lead], 'piros', false).isValid).toBe(false)
        expect(validatePlay(card('piros', 'vii'), handWithTrump, lead, [lead], 'piros', false).isValid).toBe(true)
    })
})

describe('rules.ts — structured Bid & bidding rules', () => {
    it('calculates combined bid values and Piros doubling', () => {
        const partiUlti = createBid({ baseContract: 'parti', hasUlti: true })
        expect(partiUlti.baseValue).toBe(5)
        expect(partiUlti.includesTrump).toBe(true)

        const partiUltiNegyAsz = createBid({ baseContract: 'parti', hasUlti: true, hasNegyAsz: true })
        expect(partiUltiNegyAsz.baseValue).toBe(9)

        const pirosPartiUlti = createBid({ baseContract: 'parti', hasUlti: true, isPiros: true })
        expect(pirosPartiUlti.baseValue).toBe(10)

        const fortyUlti = createBid({ baseContract: '40-100', hasUlti: true })
        expect(fortyUlti.baseValue).toBe(8)
    })

    it('rejects invalid bid combinations', () => {
        // Négy Ász cannot combine with Durchmars / Terített Durchmars
        expect(isValidBidCombination({ baseContract: 'durchmars', hasNegyAsz: true })).toBe(false)
        expect(isValidBidCombination({ baseContract: 'teritett_durchmars', hasNegyAsz: true })).toBe(false)
        expect(() => createBid({ baseContract: 'durchmars', hasNegyAsz: true })).toThrow()

        // Színnélküli cannot combine with anything and cannot be Piros
        expect(isValidBidCombination({ baseContract: 'betli', isPiros: true })).toBe(false)
        expect(isValidBidCombination({ baseContract: 'betli', hasUlti: true })).toBe(false)
        expect(isValidBidCombination({ baseContract: 'szinnelkuli_durchmars', isPiros: true })).toBe(false)
        expect(isValidBidCombination({ baseContract: 'redurchmars', hasNegyAsz: true })).toBe(false)

        // Pass cannot have modifiers
        expect(isValidBidCombination({ baseContract: 'pass', hasUlti: true })).toBe(false)
    })

    it('validates next bid ordering and prevents equal-rank Ulti / Négy Ász overbidding', () => {
        const partiUlti = createBid({ baseContract: 'parti', hasUlti: true })
        const partiNegyAsz = createBid({ baseContract: 'parti', hasNegyAsz: true })
        const durchmars = createBid({ baseContract: 'durchmars' })
        const pass = AVAILABLE_BIDS.find(b => b.id === 'pass')!

        expect(isValidNextBid(partiUlti, pass)).toBe(true)
        expect(isValidNextBid(partiUlti, partiNegyAsz)).toBe(false)
        expect(isValidNextBid(partiNegyAsz, partiUlti)).toBe(false)
        expect(isValidNextBid(partiUlti, durchmars)).toBe(true)
    })
})

describe('scoring.ts — canonical Ulti scoring', () => {
    it('adds +10 points for the 10th (last) trick to cardPoints', () => {
        const tricks = makeDummyTricks(10, 'p1')
        // Add 50 pts of Aces/Tens to p1, plus 10 for last trick = 60
        tricks[0] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('piros', 'asz') },
            { player_id: 'p2', card: card('piros', 'x') },
            { player_id: 'p3', card: card('piros', 'vii') }
        )
        const state: GameStateData = { tricksWon: tricks }
        const bid = createBid({ baseContract: 'parti', player_id: 'p1' })
        const result = calculateGameScore(state, bid, 'piros', 'p1', 'p2', 'p3')

        expect(result.scores.p1.wonLastTrick).toBe(true)
        expect(result.scores.p1.cardPoints).toBe(30) // 20 + 10 last trick
        expect(result.bidSuccessful).toBe(true)
    })

    it('caps doubles multiplier at 4x (Kontra = 2x, Rekontra = 4x)', () => {
        const tricks = makeDummyTricks(10, 'p1')
        const state: GameStateData = {
            tricksWon: tricks,
            doubles: [
                { player_id: 'p2', type: 'kontra' },
                { player_id: 'p1', type: 'rekontra' },
                { player_id: 'p2', type: 'szubkontra' },
            ],
        }
        const bid = createBid({ baseContract: 'durchmars', player_id: 'p1' })
        const result = calculateGameScore(state, bid, 'piros', 'p1', 'p2', 'p3')

        expect(result.multiplier).toBe(4)
        expect(result.scores.p1.moneyDelta).toBe(6 * 4 * 2) // +48
    })

    it('checks 40-100 / 20-100 hand qualification and cardPoints threshold', () => {
        // 60 card points + 40 in announcements -> 40-100 succeeds
        const tricksWin = makeDummyTricks(10, 'p2')
        tricksWin[0] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('piros', 'asz') },
            { player_id: 'p2', card: card('piros', 'x') },
            { player_id: 'p3', card: card('tok', 'asz') }
        )
        tricksWin[1] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('tok', 'x') },
            { player_id: 'p2', card: card('zold', 'asz') },
            { player_id: 'p3', card: card('zold', 'x') }
        ) // p1 has 60 cardPoints
        const bid40 = createBid({ baseContract: '40-100', player_id: 'p1' })

        const resSuccess = calculateGameScore(
            { tricksWon: tricksWin, announcements: [{ player_id: 'p1', type: '40', suit: 'piros' }] },
            bid40,
            'piros',
            'p1', 'p2', 'p3'
        )
        expect(resSuccess.bidSuccessful).toBe(true)

        // Without 40 in hand or announcements, 40-100 fails even with 60+ cardPoints
        const resFail = calculateGameScore(
            { tricksWon: tricksWin, announcements: [{ player_id: 'p1', type: '20', suit: 'tok' }] },
            bid40,
            'piros',
            'p1', 'p2', 'p3'
        )
        expect(resFail.bidSuccessful).toBe(false)
    })

    it('evaluates multi-component Parti + Ulti and applies unmultiplied ultimóbuktatási különdíj', () => {
        // p1 wins Parti (gets >= 50 pts) but loses Ulti (p2 wins 10th trick) under Kontra (2x)
        const tricks = makeDummyTricks(10, 'p1', {
            winner: 'p2',
            cards: [
                { player_id: 'p1', card: card('piros', 'vii') },
                { player_id: 'p2', card: card('piros', 'asz') },
                { player_id: 'p3', card: card('tok', 'vii') },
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
            { player_id: 'p3', card: card('makk', 'vii') }
        ) // +20 = 50 pts

        const bid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'p1' })
        const result = calculateGameScore(
            { tricksWon: tricks, doubles: [{ player_id: 'p2', type: 'kontra' }] },
            bid,
            'piros',
            'p1', 'p2', 'p3'
        )

        expect(result.bidSuccessful).toBe(false)
        expect(result.ultiBuktatasPenalty).toBe(4)
        // Parti won: +1 * 2 = +2 per defender
        // Ulti lost: -4 * 2 = -8 per defender
        // Ultimóbuktatási különdíj: -4 unmultiplied per defender
        // Net per defender = +2 - 8 - 4 = -10 -> p1 = -20, p2 = +10, p3 = +10
        expect(result.scores.p1.moneyDelta).toBe(-20)
        expect(result.scores.p2.moneyDelta).toBe(10)
        expect(result.scores.p3.moneyDelta).toBe(10)
    })

    it('scores Csendes 100 in Parti (2 / 4 Kontra / 6 Rekontra)', () => {
        const tricks = makeDummyTricks(10, 'p1')
        tricks[1].winner = 'p2' // avoid Csendes Durchmars
        tricks[0] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('tok', 'asz') },
            { player_id: 'p2', card: card('tok', 'x') },
            { player_id: 'p3', card: card('zold', 'asz') }
        ) // 30 + 10 last trick = 40 cardPoints
        const baseState: GameStateData = {
            tricksWon: tricks,
            announcements: [
                { player_id: 'p1', type: '40', suit: 'piros' },
                { player_id: 'p1', type: '20', suit: 'tok' },
            ], // 40 + 20 + 40 = 100 totalPoints
        }
        const bid = createBid({ baseContract: 'parti', player_id: 'p1' })

        const resNoKontra = calculateGameScore(baseState, bid, 'piros', 'p1', 'p2', 'p3')
        expect(resNoKontra.silent100Winner).toBe('bidder')
        expect(resNoKontra.scores.p2.moneyDelta).toBe(-2)

        const resKontra = calculateGameScore(
            { ...baseState, doubles: [{ player_id: 'p2', type: 'kontra' }] },
            bid, 'piros', 'p1', 'p2', 'p3'
        )
        expect(resKontra.scores.p2.moneyDelta).toBe(-4)

        const resRekontra = calculateGameScore(
            { ...baseState, doubles: [{ player_id: 'p2', type: 'kontra' }, { player_id: 'p1', type: 'rekontra' }] },
            bid, 'piros', 'p1', 'p2', 'p3'
        )
        expect(resRekontra.scores.p2.moneyDelta).toBe(-6)
    })

    it('scores Csendes Ulti (+2 / -2) with joint defender payout', () => {
        const bid = createBid({ baseContract: 'parti', player_id: 'p1' })
        // p1 wins Parti and wins Csendes Ulti (+1 + 2 = +3 per defender)
        const tricksBidderWins = makeDummyTricks(10, 'p1', {
            winner: 'p1',
            cards: [
                { player_id: 'p1', card: card('piros', 'vii') },
                { player_id: 'p2', card: card('tok', 'vii') },
                { player_id: 'p3', card: card('zold', 'vii') },
            ],
        })
        const res1 = calculateGameScore({ tricksWon: tricksBidderWins }, bid, 'piros', 'p1', 'p2', 'p3')
        expect(res1.silentUltiWinner).toBe('p1')
        // Note: p1 also won all 10 tricks -> Csendes Durchmars (+3)! So +1 + 2 + 3 = +6 per defender
        expect(res1.silentDurchmarsWinner).toBe('bidder')
        expect(res1.scores.p1.moneyDelta).toBe(12)

        // Defender p2 plays trump 7 in last trick and loses it to p1 (joint defender loss: +2 from each defender)
        const tricksDefLoses = makeDummyTricks(10, 'p1', {
            winner: 'p1',
            cards: [
                { player_id: 'p1', card: card('piros', 'asz') },
                { player_id: 'p2', card: card('piros', 'vii') },
                { player_id: 'p3', card: card('tok', 'vii') },
            ],
        })
        tricksDefLoses[0].winner = 'p2' // avoid Csendes Durchmars
        const res2 = calculateGameScore({ tricksWon: tricksDefLoses }, bid, 'piros', 'p1', 'p2', 'p3')
        expect(res2.silentUltiLoser).toBe('p2')
        expect(res2.scores.p2.moneyDelta).toBe(-3) // -1 Parti - 2 Csendes Ulti
        expect(res2.scores.p3.moneyDelta).toBe(-3)
    })

    it('scores Csendes Négy Ász excluding talon Aces and disabled in Durchmars', () => {
        const bidParti = createBid({ baseContract: 'parti', player_id: 'p1' })
        // Defenders win 3 Aces in tricks, 4th Ace is in talon -> NO Csendes Négy Ász!
        const tricksWithTalonAce = makeDummyTricks(10, 'p2')
        tricksWithTalonAce[0] = makeTrick(
            'p2',
            { player_id: 'p1', card: card('piros', 'asz') },
            { player_id: 'p2', card: card('tok', 'asz') },
            { player_id: 'p3', card: card('zold', 'asz') }
        )
        tricksWithTalonAce[1].winner = 'p1' // avoid Csendes Durchmars
        const resTalon = calculateGameScore(
            { tricksWon: tricksWithTalonAce, talon: [card('makk', 'asz')] },
            bidParti,
            'piros',
            'p1', 'p2', 'p3'
        )
        expect(resTalon.silentNegyAszWinner).toBeUndefined()

        // Defenders win all 4 Aces in tricks -> Csendes Négy Ász (+2 per defender)
        tricksWithTalonAce[2] = makeTrick(
            'p3',
            { player_id: 'p1', card: card('tok', 'vii') },
            { player_id: 'p2', card: card('zold', 'vii') },
            { player_id: 'p3', card: card('makk', 'asz') }
        )
        const res4Aces = calculateGameScore({ tricksWon: tricksWithTalonAce }, bidParti, 'piros', 'p1', 'p2', 'p3')
        expect(res4Aces.silentNegyAszWinner).toBe('defenders')
        expect(res4Aces.scores.p2.moneyDelta).toBe(3) // +1 Parti + 2 Csendes Négy Ász

        // Disabled in Durchmars
        const bidDurchmars = createBid({ baseContract: 'durchmars', player_id: 'p1' })
        const tricksDurchmars = makeDummyTricks(10, 'p1')
        tricksDurchmars[0] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('piros', 'asz') },
            { player_id: 'p2', card: card('tok', 'asz') },
            { player_id: 'p3', card: card('zold', 'asz') }
        )
        tricksDurchmars[1] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('makk', 'asz') },
            { player_id: 'p2', card: card('tok', 'vii') },
            { player_id: 'p3', card: card('zold', 'vii') }
        )
        const resDurchmars = calculateGameScore({ tricksWon: tricksDurchmars }, bidDurchmars, 'piros', 'p1', 'p2', 'p3')
        expect(resDurchmars.silentNegyAszWinner).toBeUndefined()
        expect(resDurchmars.scores.p1.moneyDelta).toBe(12) // Only Durchmars (6 * 2)
    })

    it('scores Csendes Durchmars (+3) for bidder and joint defenders', () => {
        const bidParti = createBid({ baseContract: 'parti', player_id: 'p1' })
        const tricksDefSweep = makeDummyTricks(10, 'p2')
        tricksDefSweep[0].winner = 'p3' // split among defenders, still 10/10 defender tricks

        const res = calculateGameScore({ tricksWon: tricksDefSweep }, bidParti, 'piros', 'p1', 'p2', 'p3')
        expect(res.silentDurchmarsWinner).toBe('defenders')
        expect(res.scores.p2.moneyDelta).toBe(4) // +1 Parti + 3 Csendes Durchmars
        expect(res.scores.p3.moneyDelta).toBe(4)
        expect(res.scores.p1.moneyDelta).toBe(-8)
    })

    it('doubles Csendes Ulti (4 per defender) in Piros Parti when defender wins piros_vii in trick 10', () => {
        const bidPirosParti = createBid({ baseContract: 'parti', isPiros: true, player_id: 'p1' })
        // p1 wins Parti (tricks 0-8, including points so bidderTotal > defendersTotal),
        // defender p2 wins trick 10 with piros_vii -> Csendes Ulti (+4 per defender)
        const tricks = makeDummyTricks(10, 'p1', {
            winner: 'p2',
            cards: [
                { player_id: 'p1', card: card('tok', 'vii') },
                { player_id: 'p2', card: card('piros', 'vii') },
                { player_id: 'p3', card: card('zold', 'vii') },
            ],
        })
        tricks[0] = makeTrick(
            'p1',
            { player_id: 'p1', card: card('tok', 'asz') },
            { player_id: 'p2', card: card('tok', 'x') },
            { player_id: 'p3', card: card('zold', 'asz') }
        ) // 30 pts for p1 vs 10 pts (last trick) for p2

        const res = calculateGameScore({ tricksWon: tricks }, bidPirosParti, 'piros', 'p1', 'p2', 'p3')
        expect(res.silentUltiWinner).toBe('p2')
        // Piros Parti won by p1: +2 per defender; Defender Csendes Ulti in Piros: -4 per defender
        // Net per defender: +2 - 4 = -2 -> p2 = +2, p3 = +2, p1 = -4
        expect(res.scores.p2.moneyDelta).toBe(2)
        expect(res.scores.p3.moneyDelta).toBe(2)
        expect(res.scores.p1.moneyDelta).toBe(-4)
        expect(res.breakdown).toEqual([
            {
                key: 'base_parti',
                label: 'Nyert Piros Parti',
                perDefenderDelta: 2,
                formula: '+1 × 2 (Piros) = +2',
            },
            {
                key: 'silent_ulti',
                label: 'Csendes Ulti',
                playerId: 'p2',
                perDefenderDelta: -4,
                formula: '-2 × 2 (Piros) = -4',
            },
        ])
    })

    it('populates itemized breakdown whose sum matches per-defender delta across contracts and penalties', () => {
        // Failed Ulti + Kontra + Ultimóbuktatási különdíj
        const bidUlti = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'p1' })
        const tricks = makeDummyTricks(10, 'p2') // p2 wins all tricks -> p1 loses Parti, Ulti, and suffers Csendes Durchmars
        const res = calculateGameScore(
            {
                tricksWon: tricks,
                doubles: [{ player_id: 'p2', type: 'kontra', component: 'all' }],
            },
            bidUlti,
            'tok',
            'p1', 'p2', 'p3'
        )
        expect(res.breakdown).toBeDefined()
        const sum = res.breakdown!.reduce((acc, item) => acc + item.perDefenderDelta, 0)
        expect(sum * 2).toBe(res.scores.p1.moneyDelta)
        expect(-sum).toBe(res.scores.p2.moneyDelta)
        expect(res.breakdown!.some(i => i.key === 'ulti_buktatas' && i.perDefenderDelta === -4 && i.formula === '-4 = -4')).toBe(true)
        expect(res.breakdown!.some(i => i.key === 'silent_durchmars' && i.perDefenderDelta === -3)).toBe(true)
    })
})

describe('resolveAutoTrumpSelection', () => {
    it('skips trump_selection and sets autoTrumpSuit to piros for Piros contracts', () => {
        const pirosContracts = [
            createBid({ baseContract: 'parti', isPiros: true, player_id: 'p1' }),
            createBid({ baseContract: 'parti', hasUlti: true, isPiros: true, player_id: 'p1' }),
            createBid({ baseContract: '40-100', isPiros: true, player_id: 'p1' }),
            createBid({ baseContract: '20-100', hasUlti: true, isPiros: true, player_id: 'p1' }),
            createBid({ baseContract: 'parti', hasNegyAsz: true, isPiros: true, player_id: 'p1' }),
            createBid({ baseContract: 'durchmars', isPiros: true, player_id: 'p1' }),
        ]

        for (const bid of pirosContracts) {
            expect(resolveAutoTrumpSelection(bid)).toEqual({
                needsTrumpSelection: false,
                autoTrumpSuit: 'piros',
            })
        }
    })

    it('requires trump_selection for non-Piros trump contracts', () => {
        const nonPirosContracts = [
            createBid({ baseContract: 'parti', player_id: 'p1' }),
            createBid({ baseContract: 'parti', hasUlti: true, player_id: 'p1' }),
            createBid({ baseContract: '40-100', player_id: 'p1' }),
            createBid({ baseContract: 'durchmars', player_id: 'p1' }),
        ]

        for (const bid of nonPirosContracts) {
            expect(resolveAutoTrumpSelection(bid)).toEqual({
                needsTrumpSelection: true,
                autoTrumpSuit: null,
            })
        }
    })

    it('skips trump_selection with null autoTrumpSuit for no-trump and pass contracts', () => {
        const noTrumpContracts = [
            createBid({ baseContract: 'pass', player_id: 'p1' }),
            createBid({ baseContract: 'betli', player_id: 'p1' }),
            createBid({ baseContract: 'rebetli', player_id: 'p1' }),
            createBid({ baseContract: 'szinnelkuli_durchmars', player_id: 'p1' }),
            createBid({ baseContract: 'szinnelkuli_teritett_durchmars', player_id: 'p1' }),
        ]

        for (const bid of noTrumpContracts) {
            expect(resolveAutoTrumpSelection(bid)).toEqual({
                needsTrumpSelection: false,
                autoTrumpSuit: null,
            })
        }
    })
})
