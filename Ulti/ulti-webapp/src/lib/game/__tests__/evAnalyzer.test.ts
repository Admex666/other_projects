import { describe, expect, it } from 'vitest'
import { generateDeck, type Card, type Rank, type Suit } from '../deck'
import { createBid } from '../rules'
import { runBenchmarkSuite, type HandReplay } from '../benchmark'
import {
    analyzeHandReplay,
    classifyMoveQuality,
    estimateStateExpectedPointsSeat0,
    evaluateBiddingDecision,
    evaluateSpotLegalCards,
} from '../evAnalyzer'

const DECK = generateDeck()

function getCard(suit: Suit, rank: Rank): Card {
    const found = DECK.find(c => c.suit === suit && c.rank === rank)
    if (!found) throw new Error(`Card not found: ${suit}_${rank}`)
    return found
}

describe('evAnalyzer', () => {
    describe('classifyMoveQuality', () => {
        it('classifies evLoss thresholds accurately', () => {
            expect(classifyMoveQuality(0)).toBe('best')
            expect(classifyMoveQuality(0.25)).toBe('best')
            expect(classifyMoveQuality(0.26)).toBe('good')
            expect(classifyMoveQuality(0.9)).toBe('good')
            expect(classifyMoveQuality(0.91)).toBe('inaccuracy')
            expect(classifyMoveQuality(2.0)).toBe('inaccuracy')
            expect(classifyMoveQuality(2.01)).toBe('mistake')
            expect(classifyMoveQuality(4.0)).toBe('mistake')
            expect(classifyMoveQuality(4.01)).toBe('blunder')
            expect(classifyMoveQuality(8.5)).toBe('blunder')
        })
    })

    describe('evaluateSpotLegalCards', () => {
        it('filters to legal cards, sorts descending by ev, has evLoss >= 0 and gtoPct summing to ~100', () => {
            const hand = [
                getCard('piros', 'vii'),
                getCard('piros', 'asz'),
                getCard('tok', 'x'),
                getCard('zold', 'kiraly'),
            ]
            const leadCard = getCard('piros', 'ix')
            const bid = createBid({ baseContract: 'parti', player_id: 'seat-0' })

            const results = evaluateSpotLegalCards({
                hand,
                leadCard,
                trickCards: [{ player_id: 'seat-0', card: leadCard }],
                trumpSuit: 'makk',
                currentBid: bid,
                isBidder: false,
            })

            // Must follow suit (piros) and overtrick (piros_asz > piros_ix), so only piros_asz is legal
            expect(results).toHaveLength(1)
            expect(results[0].card.id).toBe('piros_asz')
            expect(results[0].evLoss).toBe(0)
            expect(results[0].gtoPct).toBeCloseTo(100, 1)
        })

        it('returns multiple legal cards sorted descending by ev with gtoPct summing to ~100', () => {
            const hand = [
                getCard('piros', 'vii'),
                getCard('tok', 'x'),
                getCard('tok', 'viii'),
                getCard('zold', 'kiraly'),
            ]
            const bid = createBid({ baseContract: 'parti', player_id: 'seat-0' })

            const results = evaluateSpotLegalCards({
                hand,
                leadCard: null,
                trickCards: [],
                trumpSuit: 'piros',
                currentBid: bid,
                isBidder: true,
            })

            expect(results).toHaveLength(4)
            for (let i = 0; i < results.length - 1; i++) {
                expect(results[i].ev).toBeGreaterThanOrEqual(results[i + 1].ev)
            }
            for (const item of results) {
                expect(item.evLoss).toBeGreaterThanOrEqual(0)
                expect(item.reason.length).toBeGreaterThan(0)
            }
            const totalPct = results.reduce((sum, r) => sum + r.gtoPct, 0)
            expect(totalPct).toBeCloseTo(100, 0)
        })

        it('preserves trump VII in Ulti contracts and prefers kenés when partner is winning', () => {
            const ultiBid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'seat-0' })
            const bidderHand = [
                getCard('piros', 'vii'),
                getCard('piros', 'felso'),
                getCard('zold', 'ix'),
            ]
            const ultiEval = evaluateSpotLegalCards({
                hand: bidderHand,
                leadCard: null,
                trickCards: [],
                trumpSuit: 'piros',
                currentBid: ultiBid,
                isBidder: true,
            })
            const sevenEval = ultiEval.find(e => e.card.id === 'piros_vii')
            expect(sevenEval).toBeDefined()
            expect(sevenEval!.evLoss).toBeGreaterThan(2.0)

            // Defender kenés when partner is winning
            const defenderHand = [getCard('makk', 'x'), getCard('makk', 'vii')]
            const leadCard = getCard('zold', 'ix')
            const kenesEval = evaluateSpotLegalCards({
                hand: defenderHand,
                leadCard,
                trickCards: [
                    { player_id: 'seat-0', card: leadCard },
                    { player_id: 'seat-2', card: getCard('zold', 'asz') },
                ],
                trumpSuit: 'piros',
                currentBid: ultiBid,
                isBidder: false,
            })
            expect(kenesEval[0].card.id).toBe('makk_x')
        })

        it('prefers lowest card in Betli contracts', () => {
            const betliBid = createBid({ baseContract: 'betli', player_id: 'seat-0' })
            const hand = [
                getCard('piros', 'vii'),
                getCard('piros', 'kiraly'),
                getCard('tok', 'asz'),
            ]
            const results = evaluateSpotLegalCards({
                hand,
                leadCard: null,
                trickCards: [],
                trumpSuit: null,
                currentBid: betliBid,
                isBidder: true,
            })
            expect(results[0].card.id).toBe('piros_vii')
        })
    })

    describe('evaluateBiddingDecision', () => {
        it('evaluates a bidding decision with evLoss >= 0 and non-empty bestActionText and reason', () => {
            const strongUltiHand: Card[] = [
                getCard('piros', 'vii'),
                getCard('piros', 'viii'),
                getCard('piros', 'felso'),
                getCard('piros', 'kiraly'),
                getCard('piros', 'x'),
                getCard('piros', 'asz'),
                getCard('tok', 'asz'),
                getCard('zold', 'asz'),
                getCard('makk', 'vii'),
                getCard('makk', 'viii'),
                getCard('tok', 'vii'),
                getCard('zold', 'vii'),
            ]

            const weakBid = createBid({ baseContract: 'parti', player_id: 'seat-0' })
            const res = evaluateBiddingDecision({
                playerId: 'seat-0',
                hand: strongUltiHand,
                currentHighestBid: null,
                isFirstBidder: true,
                action: 'place_bid',
                bid: weakBid,
            })

            expect(res.evLoss).toBeGreaterThanOrEqual(0)
            expect(res.bestActionText.length).toBeGreaterThan(0)
            expect(res.reason.length).toBeGreaterThan(0)
            expect(res.bestEv).toBeGreaterThanOrEqual(res.playedEv)

            // Also verify passing with a weak hand against a high bid
            const weakPassHand: Card[] = [
                getCard('piros', 'viii'),
                getCard('piros', 'ix'),
                getCard('tok', 'viii'),
                getCard('tok', 'ix'),
                getCard('zold', 'viii'),
                getCard('zold', 'also'),
                getCard('makk', 'viii'),
                getCard('makk', 'also'),
                getCard('makk', 'felso'),
                getCard('zold', 'felso'),
            ]
            const highBid = createBid({ baseContract: '40-100', hasUlti: true, player_id: 'seat-0' })
            const passRes = evaluateBiddingDecision({
                playerId: 'seat-1',
                hand: weakPassHand,
                talon: [getCard('tok', 'also'), getCard('piros', 'also')],
                currentHighestBid: highBid,
                isFirstBidder: false,
                action: 'pass',
            })

            expect(passRes.evLoss).toBeGreaterThanOrEqual(0)
            expect(passRes.bestActionText).toBe('Passz')
            expect(passRes.reason.length).toBeGreaterThan(0)
        })
    })

    describe('analyzeHandReplay', () => {
        it('analyzes runBenchmarkSuite(L2, v02)[0] with bidding moves + 30 trick moves and valid accuracy for all 3 seats', () => {
            const replay = runBenchmarkSuite('L2', 'v02')[0]
            const review = analyzeHandReplay(replay, {
                0: 'Te',
                1: 'Bot 1',
                2: 'Bot 2',
            })

            expect(review.dealId).toBe(replay.dealId)
            expect(review.contractName).toBe(replay.finalContract.bid.name)
            expect(review.trumpSuit).toBe(replay.finalContract.trumpSuit)
            expect(review.bidderSeat).toBe(replay.finalContract.bidderSeat)
            expect(review.moves).toHaveLength(
                replay.bidHistory.length + replay.doubles.length + 30
            )

            const biddingMoves = review.moves.slice(0, replay.bidHistory.length)
            const doubleMoves = review.moves.slice(
                replay.bidHistory.length,
                replay.bidHistory.length + replay.doubles.length
            )
            const trickMoves = review.moves.slice(
                replay.bidHistory.length + replay.doubles.length
            )

            for (let i = 0; i < biddingMoves.length; i++) {
                const move = biddingMoves[i]
                expect(move.trickLabel).toBe('Licitálás')
                expect(move.num).toBe(`L${i + 1}`)
                expect(move.card).toBeNull()
                expect(move.tableCards).toHaveLength(0)
                expect(move.evLoss).toBeGreaterThanOrEqual(0)
                expect(move.evAfter).toBeCloseTo(move.evBefore + move.evDelta, 2)
            }

            for (let i = 0; i < doubleMoves.length; i++) {
                const move = doubleMoves[i]
                expect(move.trickLabel).toBe('Jelentés / Kontra')
                expect(move.num).toBe(`K${i + 1}`)
                expect(move.card).toBeNull()
                expect(move.tableCards).toHaveLength(0)
                expect(move.evLoss).toBeGreaterThanOrEqual(0)
                expect(move.evAfter).toBeCloseTo(move.evBefore + move.evDelta, 2)
            }

            expect(trickMoves).toHaveLength(30)
            for (const move of trickMoves) {
                expect(move.card).not.toBeNull()
                expect(move.evLoss).toBeGreaterThanOrEqual(0)
                expect(move.tableCards.length).toBeGreaterThanOrEqual(1)
                expect(move.tableCards.length).toBeLessThanOrEqual(3)
                expect(move.evAfter).toBeCloseTo(move.evBefore + move.evDelta, 2)
            }

            expect(review.accuracy).toHaveLength(3)
            for (const acc of review.accuracy) {
                expect([0, 1, 2]).toContain(acc.seat)
                expect(acc.accuracyPct).toBeGreaterThanOrEqual(0)
                expect(acc.accuracyPct).toBeLessThanOrEqual(100)
                expect(acc.avgEvLoss).toBeGreaterThanOrEqual(0)
                expect(acc.bestCount).toBeGreaterThanOrEqual(0)
                expect(acc.inaccuracyCount).toBeGreaterThanOrEqual(0)
                expect(acc.blunderCount).toBeGreaterThanOrEqual(0)
            }
        })

        it('scales EV proportionally for component-specific Ulti vs Parti kontra in Parti + Ulti', () => {
            const partiUltiBid = createBid({
                baseContract: 'parti',
                hasUlti: true,
                player_id: 'seat-0',
            })

            const seat0Cards: Card[] = [
                getCard('piros', 'vii'),
                getCard('piros', 'viii'),
                getCard('piros', 'felso'),
                getCard('piros', 'kiraly'),
                getCard('piros', 'x'),
                getCard('piros', 'asz'),
                getCard('tok', 'asz'),
                getCard('zold', 'asz'),
                getCard('makk', 'asz'),
                getCard('makk', 'x'),
                getCard('tok', 'vii'),
                getCard('zold', 'vii'),
            ]
            const seat1Cards: Card[] = [
                getCard('piros', 'ix'),
                getCard('piros', 'also'),
                getCard('tok', 'kiraly'),
                getCard('tok', 'felso'),
                getCard('tok', 'x'),
                getCard('tok', 'ix'),
                getCard('zold', 'kiraly'),
                getCard('zold', 'felso'),
                getCard('makk', 'kiraly'),
                getCard('makk', 'felso'),
            ]
            const seat2Cards: Card[] = [
                getCard('tok', 'viii'),
                getCard('tok', 'also'),
                getCard('zold', 'x'),
                getCard('zold', 'ix'),
                getCard('zold', 'viii'),
                getCard('zold', 'also'),
                getCard('makk', 'ix'),
                getCard('makk', 'viii'),
                getCard('makk', 'vii'),
                getCard('makk', 'also'),
            ]

            const baseReplay: Omit<HandReplay, 'doubles'> = {
                dealId: 'test-component-double',
                seed: 1,
                initialHands: {
                    0: seat0Cards,
                    1: seat1Cards,
                    2: seat2Cards,
                },
                talon: [getCard('tok', 'vii'), getCard('zold', 'vii')],
                bidHistory: [
                    {
                        seat: 0,
                        playerId: 'seat-0',
                        action: 'place_bid',
                        bid: partiUltiBid,
                        droppedCards: ['tok_vii', 'zold_vii'],
                    },
                    { seat: 1, playerId: 'seat-1', action: 'pass' },
                    { seat: 2, playerId: 'seat-2', action: 'pass' },
                ],
                finalContract: {
                    bidderSeat: 0,
                    bidderId: 'seat-0',
                    bid: partiUltiBid,
                    trumpSuit: 'piros',
                },
                announcements: [],
                tricks: [
                    {
                        trickIndex: 0,
                        leadSeat: 0,
                        cards: [
                            { seat: 0, playerId: 'seat-0', card: getCard('tok', 'asz') },
                            { seat: 1, playerId: 'seat-1', card: getCard('tok', 'x') },
                            { seat: 2, playerId: 'seat-2', card: getCard('tok', 'viii') },
                        ],
                        winnerSeat: 0,
                        points: 20,
                    },
                ],
                finalScores: { 0: 10, 1: -5, 2: -5 },
                bidderWon: true,
            }

            const ultiReview = analyzeHandReplay({
                ...baseReplay,
                doubles: [{ seat: 1, playerId: 'seat-1', type: 'kontra', component: 'ulti' }],
            })
            const partiReview = analyzeHandReplay({
                ...baseReplay,
                doubles: [{ seat: 1, playerId: 'seat-1', type: 'kontra', component: 'parti' }],
            })

            const ultiDoubleMove = ultiReview.moves.find(m => m.trickLabel === 'Jelentés / Kontra')
            const partiDoubleMove = partiReview.moves.find(m => m.trickLabel === 'Jelentés / Kontra')

            expect(ultiDoubleMove).toBeDefined()
            expect(partiDoubleMove).toBeDefined()
            expect(ultiDoubleMove!.cardText).toBe('KONTRA (Ulti)!')
            expect(partiDoubleMove!.cardText).toBe('KONTRA (Parti)!')
            expect(ultiDoubleMove!.evBefore).toBeGreaterThan(0)
            expect(ultiDoubleMove!.evBefore).toBeCloseTo(partiDoubleMove!.evBefore, 2)

            // Ulti (4p) shifts EV substantially more than Parti (1p) under PIMC rollout evaluation
            expect(ultiDoubleMove!.evDelta).toBeGreaterThan(partiDoubleMove!.evDelta)
            expect(ultiDoubleMove!.evDelta / partiDoubleMove!.evDelta).toBeGreaterThan(2)

            // Also verify doubleMultipliers weights Ulti VII preservation proportionally higher
            const hand = [getCard('piros', 'vii'), getCard('piros', 'felso'), getCard('zold', 'ix')]
            const normalEval = evaluateSpotLegalCards({
                hand,
                leadCard: null,
                trickCards: [],
                trumpSuit: 'piros',
                currentBid: partiUltiBid,
                isBidder: true,
            })
            const doubledUltiEval = evaluateSpotLegalCards({
                hand,
                leadCard: null,
                trickCards: [],
                trumpSuit: 'piros',
                currentBid: partiUltiBid,
                isBidder: true,
                doubleMultipliers: { parti: 1, ulti: 2 },
            })
            const normalSeven = normalEval.find(e => e.card.id === 'piros_vii')!
            const doubledSeven = doubledUltiEval.find(e => e.card.id === 'piros_vii')!
            expect(doubledSeven.evLoss).toBeGreaterThan(normalSeven.evLoss)
        })

        it('increases Seat 0 state-based evAfter (positive evDelta) when defenders win a high-point trick mid-game', () => {
            const partiBid = createBid({
                baseContract: 'parti',
                player_id: 'seat-1',
            })

            const seat0Cards: Card[] = [
                getCard('tok', 'x'),
                getCard('tok', 'vii'),
                getCard('zold', 'ix'),
                getCard('zold', 'viii'),
                getCard('zold', 'vii'),
                getCard('makk', 'ix'),
                getCard('makk', 'viii'),
                getCard('makk', 'vii'),
                getCard('piros', 'viii'),
                getCard('piros', 'vii'),
            ]
            const seat1Cards: Card[] = [
                getCard('piros', 'asz'),
                getCard('piros', 'x'),
                getCard('piros', 'kiraly'),
                getCard('piros', 'felso'),
                getCard('piros', 'also'),
                getCard('tok', 'ix'),
                getCard('zold', 'asz'),
                getCard('makk', 'asz'),
                getCard('zold', 'kiraly'),
                getCard('makk', 'kiraly'),
                getCard('zold', 'also'),
                getCard('makk', 'also'),
            ]
            const seat2Cards: Card[] = [
                getCard('tok', 'asz'),
                getCard('tok', 'kiraly'),
                getCard('tok', 'felso'),
                getCard('tok', 'also'),
                getCard('zold', 'x'),
                getCard('zold', 'felso'),
                getCard('makk', 'x'),
                getCard('makk', 'felso'),
                getCard('piros', 'ix'),
                getCard('tok', 'viii'),
            ]

            const replay: HandReplay = {
                dealId: 'test-defender-high-point-trick',
                seed: 2,
                initialHands: {
                    0: seat0Cards,
                    1: seat1Cards,
                    2: seat2Cards,
                },
                talon: [getCard('zold', 'also'), getCard('makk', 'also')],
                bidHistory: [
                    {
                        seat: 1,
                        playerId: 'seat-1',
                        action: 'place_bid',
                        bid: partiBid,
                        droppedCards: ['zold_also', 'makk_also'],
                    },
                    { seat: 2, playerId: 'seat-2', action: 'pass' },
                    { seat: 0, playerId: 'seat-0', action: 'pass' },
                ],
                finalContract: {
                    bidderSeat: 1,
                    bidderId: 'seat-1',
                    bid: partiBid,
                    trumpSuit: 'piros',
                },
                announcements: [],
                doubles: [],
                tricks: [
                    {
                        trickIndex: 0,
                        leadSeat: 2,
                        cards: [
                            { seat: 2, playerId: 'seat-2', card: getCard('tok', 'asz') },
                            { seat: 0, playerId: 'seat-0', card: getCard('tok', 'x') },
                            { seat: 1, playerId: 'seat-1', card: getCard('tok', 'ix') },
                        ],
                        winnerSeat: 2,
                        points: 20,
                    },
                    {
                        trickIndex: 1,
                        leadSeat: 2,
                        cards: [
                            { seat: 2, playerId: 'seat-2', card: getCard('tok', 'viii') },
                            { seat: 0, playerId: 'seat-0', card: getCard('tok', 'vii') },
                            { seat: 1, playerId: 'seat-1', card: getCard('piros', 'also') },
                        ],
                        winnerSeat: 1,
                        points: 0,
                    },
                ],
                finalScores: { 0: 1, 1: -2, 2: 1 },
                bidderWon: false,
            }

            const review = analyzeHandReplay(replay)
            const trick1End = review.moves.find(m => m.num === '1.3')

            expect(trick1End).toBeDefined()
            expect(trick1End!.evDelta).toBeGreaterThan(0)
            expect(trick1End!.evAfter).toBeGreaterThan(trick1End!.evBefore)
        })
    })

    describe('PIMC partial-information EV (no opponent-hand peeking)', () => {
        it('4-4 Makk Ulti: Seat 0 defender EV with 4 Makk trumps is invariant to Seat 1/Seat 2/talon swaps', () => {
            const makkUltiBid = createBid({
                baseContract: 'parti',
                hasUlti: true,
                player_id: 'seat-1',
            })

            // Seat 0 (defender) holds 4 Makk trumps + 6 side cards
            const seat0Hand: Card[] = [
                getCard('makk', 'asz'),
                getCard('makk', 'x'),
                getCard('makk', 'felso'),
                getCard('makk', 'viii'),
                getCard('piros', 'asz'),
                getCard('piros', 'ix'),
                getCard('tok', 'kiraly'),
                getCard('tok', 'viii'),
                getCard('zold', 'x'),
                getCard('zold', 'vii'),
            ]

            // Deal A: 4-4-0 Makk split (Seat 1 bidder has the other 4 Makk cards, Seat 2 has 0)
            const seat1HandA: Card[] = [
                getCard('makk', 'kiraly'),
                getCard('makk', 'also'),
                getCard('makk', 'ix'),
                getCard('makk', 'vii'),
                getCard('piros', 'x'),
                getCard('piros', 'kiraly'),
                getCard('tok', 'asz'),
                getCard('tok', 'x'),
                getCard('zold', 'asz'),
                getCard('zold', 'kiraly'),
            ]
            const seat2HandA: Card[] = [
                getCard('piros', 'felso'),
                getCard('piros', 'also'),
                getCard('piros', 'viii'),
                getCard('piros', 'vii'),
                getCard('tok', 'felso'),
                getCard('tok', 'also'),
                getCard('tok', 'ix'),
                getCard('zold', 'felso'),
                getCard('zold', 'also'),
                getCard('zold', 'ix'),
            ]
            const talonA: Card[] = [getCard('tok', 'vii'), getCard('zold', 'viii')]

            // Deal B: Swap Seat 1 and Seat 2's hidden hands and vary unknown talon
            const seat1HandB: Card[] = [...seat2HandA]
            const seat2HandB: Card[] = [...seat1HandA]
            const talonB: Card[] = [getCard('zold', 'viii'), getCard('tok', 'vii')]

            const evDealA = estimateStateExpectedPointsSeat0({
                tricksWonSoFar: [],
                announcements: [],
                talon: talonA,
                hands: { 0: seat0Hand, 1: seat1HandA, 2: seat2HandA },
                bid: makkUltiBid,
                trumpSuit: 'makk',
                bidderSeat: 1,
                componentMultipliers: { parti: 1, ulti: 1 },
            })

            const evDealB = estimateStateExpectedPointsSeat0({
                tricksWonSoFar: [],
                announcements: [],
                talon: talonB,
                hands: { 0: seat0Hand, 1: seat1HandB, 2: seat2HandB },
                bid: makkUltiBid,
                trumpSuit: 'makk',
                bidderSeat: 1,
                componentMultipliers: { parti: 1, ulti: 1 },
            })

            // Must be bit-for-bit identical: Seat 0 cannot peek at Seat 1, Seat 2, or unknown talon
            expect(evDealA).toBe(evDealB)
            // Holding 4 Makk trumps (including Ász, X, Felső, VIII) against Makk Ulti is strong for defense
            expect(evDealA).toBeGreaterThan(0)
        })

        it('analyzeHandReplay uses PIMC EV immediately in bidding and double phases (no jump at Trick 1 Move 1)', () => {
            const makkUltiBid = createBid({
                baseContract: 'parti',
                hasUlti: true,
                player_id: 'seat-1',
            })

            const seat0Hand: Card[] = [
                getCard('makk', 'asz'),
                getCard('makk', 'x'),
                getCard('makk', 'felso'),
                getCard('makk', 'viii'),
                getCard('piros', 'asz'),
                getCard('piros', 'ix'),
                getCard('tok', 'kiraly'),
                getCard('tok', 'viii'),
                getCard('zold', 'x'),
                getCard('zold', 'vii'),
            ]
            const seat1InitialHand: Card[] = [
                getCard('makk', 'kiraly'),
                getCard('makk', 'also'),
                getCard('makk', 'ix'),
                getCard('makk', 'vii'),
                getCard('piros', 'x'),
                getCard('piros', 'kiraly'),
                getCard('tok', 'asz'),
                getCard('tok', 'x'),
                getCard('zold', 'asz'),
                getCard('zold', 'kiraly'),
                getCard('tok', 'vii'),
                getCard('zold', 'viii'),
            ]
            const seat2Hand: Card[] = [
                getCard('piros', 'felso'),
                getCard('piros', 'also'),
                getCard('piros', 'viii'),
                getCard('piros', 'vii'),
                getCard('tok', 'felso'),
                getCard('tok', 'also'),
                getCard('tok', 'ix'),
                getCard('zold', 'felso'),
                getCard('zold', 'also'),
                getCard('zold', 'ix'),
            ]

            const replay: HandReplay = {
                dealId: 'test-pimc-bidding-and-double-ev',
                seed: 42,
                initialHands: {
                    0: seat0Hand,
                    1: seat1InitialHand,
                    2: seat2Hand,
                },
                talon: [],
                bidHistory: [
                    {
                        seat: 1,
                        playerId: 'seat-1',
                        action: 'place_bid',
                        bid: makkUltiBid,
                        droppedCards: ['tok_vii', 'zold_viii'],
                    },
                    { seat: 2, playerId: 'seat-2', action: 'pass' },
                    { seat: 0, playerId: 'seat-0', action: 'pass' },
                ],
                finalContract: {
                    bidderSeat: 1,
                    bidderId: 'seat-1',
                    bid: makkUltiBid,
                    trumpSuit: 'makk',
                },
                announcements: [],
                doubles: [{ seat: 0, playerId: 'seat-0', type: 'kontra', component: 'ulti' }],
                tricks: [
                    {
                        trickIndex: 0,
                        leadSeat: 1,
                        cards: [
                            { seat: 1, playerId: 'seat-1', card: getCard('piros', 'x') },
                            { seat: 2, playerId: 'seat-2', card: getCard('piros', 'felso') },
                            { seat: 0, playerId: 'seat-0', card: getCard('piros', 'asz') },
                        ],
                        winnerSeat: 0,
                        points: 20,
                    },
                ],
                finalScores: { 0: 5, 1: -10, 2: 5 },
                bidderWon: false,
            }

            const review = analyzeHandReplay(replay)
            const bid1 = review.moves.find(m => m.num === 'L1')
            const finalBid = review.moves.find(m => m.num === 'L3')
            const doubleMove = review.moves.find(m => m.num === 'K1')
            const trick1Move1 = review.moves.find(m => m.num === '1.1')

            expect(bid1).toBeDefined()
            expect(finalBid).toBeDefined()
            expect(doubleMove).toBeDefined()
            expect(trick1Move1).toBeDefined()

            // PIMC EV is already positive in bidding and double phases (not stuck negative until Trick 1)
            expect(bid1!.evAfter).toBeGreaterThan(0)
            expect(finalBid!.evAfter).toBeGreaterThan(0)
            expect(doubleMove!.evBefore).toBe(finalBid!.evAfter)
            expect(doubleMove!.evAfter).toBeGreaterThan(doubleMove!.evBefore)
            // No artificial jump between K1 and Trick 1 Move 1
            expect(trick1Move1!.evBefore).toBe(doubleMove!.evAfter)
        })

        it('scales PIMC EV consistently across 1x, 2x (Kontra), and 4x (Rekontra) via Common Random Numbers', () => {
            const makkUltiBid = createBid({
                baseContract: 'parti',
                hasUlti: true,
                player_id: 'seat-1',
            })

            const seat0Hand: Card[] = [
                getCard('makk', 'asz'),
                getCard('makk', 'x'),
                getCard('makk', 'felso'),
                getCard('makk', 'viii'),
                getCard('piros', 'asz'),
                getCard('piros', 'ix'),
                getCard('tok', 'kiraly'),
                getCard('tok', 'viii'),
                getCard('zold', 'x'),
                getCard('zold', 'vii'),
            ]

            const baseParams = {
                tricksWonSoFar: [],
                announcements: [],
                talon: [],
                hands: { 0: seat0Hand, 1: [], 2: [] },
                bid: makkUltiBid,
                trumpSuit: 'makk' as Suit,
                bidderSeat: 1 as const,
            }

            const ev1x = estimateStateExpectedPointsSeat0({
                ...baseParams,
                componentMultipliers: { parti: 1, ulti: 1 },
            })
            const ev2x = estimateStateExpectedPointsSeat0({
                ...baseParams,
                componentMultipliers: { parti: 2, ulti: 2 },
            })
            const ev4x = estimateStateExpectedPointsSeat0({
                ...baseParams,
                componentMultipliers: { parti: 4, ulti: 4 },
            })

            expect(ev1x).toBeGreaterThan(0)
            expect(ev2x).toBeGreaterThan(ev1x)
            expect(ev4x).toBeGreaterThan(ev2x)
            // Doubled components scale linearly on the exact same 24 determinized deals (any silent bonus stays 1x)
            expect(Math.abs((ev4x - ev2x) - 2 * (ev2x - ev1x))).toBeLessThanOrEqual(0.04)
        })

        it('forces unplayed trump VII into bidder hand before Trick 10 in Parti + Ulti (no talon-drop artifact)', () => {
            const makkUltiBid = createBid({
                baseContract: 'parti',
                hasUlti: true,
                player_id: 'seat-1',
            })

            const tricksWonSoFar = [
                {
                    winner: 'seat-0',
                    cards: [
                        { player_id: 'seat-0', card: getCard('piros', 'asz') },
                        { player_id: 'seat-1', card: getCard('piros', 'x') },
                        { player_id: 'seat-2', card: getCard('piros', 'kiraly') },
                    ],
                },
                {
                    winner: 'seat-0',
                    cards: [
                        { player_id: 'seat-0', card: getCard('piros', 'felso') },
                        { player_id: 'seat-1', card: getCard('piros', 'also') },
                        { player_id: 'seat-2', card: getCard('piros', 'ix') },
                    ],
                },
                {
                    winner: 'seat-0',
                    cards: [
                        { player_id: 'seat-0', card: getCard('tok', 'asz') },
                        { player_id: 'seat-1', card: getCard('tok', 'x') },
                        { player_id: 'seat-2', card: getCard('tok', 'kiraly') },
                    ],
                },
                {
                    winner: 'seat-0',
                    cards: [
                        { player_id: 'seat-0', card: getCard('tok', 'felso') },
                        { player_id: 'seat-1', card: getCard('tok', 'also') },
                        { player_id: 'seat-2', card: getCard('tok', 'ix') },
                    ],
                },
                {
                    winner: 'seat-0',
                    cards: [
                        { player_id: 'seat-0', card: getCard('zold', 'asz') },
                        { player_id: 'seat-1', card: getCard('zold', 'x') },
                        { player_id: 'seat-2', card: getCard('zold', 'kiraly') },
                    ],
                },
                {
                    winner: 'seat-0',
                    cards: [
                        { player_id: 'seat-0', card: getCard('zold', 'felso') },
                        { player_id: 'seat-1', card: getCard('zold', 'also') },
                        { player_id: 'seat-2', card: getCard('zold', 'ix') },
                    ],
                },
                {
                    winner: 'seat-1',
                    cards: [
                        { player_id: 'seat-0', card: getCard('makk', 'kiraly') },
                        { player_id: 'seat-1', card: getCard('makk', 'asz') },
                        { player_id: 'seat-2', card: getCard('makk', 'x') },
                    ],
                },
                {
                    winner: 'seat-1',
                    cards: [
                        { player_id: 'seat-0', card: getCard('makk', 'ix') },
                        { player_id: 'seat-1', card: getCard('makk', 'felso') },
                        { player_id: 'seat-2', card: getCard('makk', 'also') },
                    ],
                },
                {
                    winner: 'seat-1',
                    cards: [
                        { player_id: 'seat-1', card: getCard('makk', 'viii') },
                        { player_id: 'seat-2', card: getCard('tok', 'viii') },
                        { player_id: 'seat-0', card: getCard('piros', 'viii') },
                    ],
                },
            ]

            const seat0Hand = [getCard('zold', 'vii')]
            const seat1Hand = [getCard('makk', 'vii')]
            const seat2Hand = [getCard('tok', 'vii')]
            const talon = [getCard('piros', 'vii'), getCard('zold', 'viii')]

            const ev = estimateStateExpectedPointsSeat0({
                tricksWonSoFar,
                announcements: [],
                talon,
                hands: { 0: seat0Hand, 1: seat1Hand, 2: seat2Hand },
                bid: makkUltiBid,
                trumpSuit: 'makk',
                bidderSeat: 1,
                leadSeat: 1,
                componentMultipliers: { parti: 1, ulti: 1 },
            })

            // Defenders win Parti (+1), but Seat 1 is guaranteed to hold makk_vii and win Ulti (-4) -> -3
            expect(ev).toBe(-3)
        })

        it('does not mark Seat 0 monster hand (4 Aces + 40 + Trump VII) bidding 40-100 + Ulti + 4 Ász as blunder when PIMC EV beats L3', () => {
            // Seat 0 has 12 cards: 7 tok (A, X, K, F, IX, VIII, VII -> 40 + Ulti),
            // plus the other 3 Aces, and 2 weak cards to drop.
            const seat0Initial: Card[] = [
                getCard('tok', 'asz'),
                getCard('tok', 'x'),
                getCard('tok', 'kiraly'),
                getCard('tok', 'felso'),
                getCard('tok', 'ix'),
                getCard('tok', 'viii'),
                getCard('tok', 'vii'),
                getCard('piros', 'asz'),
                getCard('zold', 'asz'),
                getCard('makk', 'asz'),
                getCard('makk', 'vii'),
                getCard('zold', 'vii'),
            ]
            const usedIds = new Set(seat0Initial.map(c => c.id))
            const remaining = DECK.filter(c => !usedIds.has(c.id))
            const seat1Initial = remaining.slice(0, 10)
            const seat2Initial = remaining.slice(10, 20)

            const monsterBid = createBid({
                baseContract: '40-100',
                hasUlti: true,
                hasNegyAsz: true,
                player_id: 'seat-0',
            })

            const replay: HandReplay = {
                dealId: 'test-monster-4asz-40-100-ulti',
                seed: 1,
                initialHands: {
                    0: seat0Initial,
                    1: seat1Initial,
                    2: seat2Initial,
                },
                talon: [],
                bidHistory: [
                    {
                        seat: 0,
                        playerId: 'seat-0',
                        action: 'place_bid',
                        bid: monsterBid,
                        droppedCards: ['makk_vii', 'zold_vii'],
                    },
                    { seat: 1, playerId: 'seat-1', action: 'pass' },
                    { seat: 2, playerId: 'seat-2', action: 'pass' },
                ],
                finalContract: {
                    bidderSeat: 0,
                    bidderId: 'seat-0',
                    bid: monsterBid,
                    trumpSuit: 'tok',
                },
                announcements: [{ seat: 0, playerId: 'seat-0', type: '40', suit: 'tok' }],
                doubles: [],
                tricks: [],
                finalScores: { 0: 12, 1: -6, 2: -6 },
                bidderWon: true,
            }

            const review = analyzeHandReplay(replay)
            const seat0BidMove = review.moves.find(m => m.seat === 0 && m.trickLabel === 'Licitálás')
            expect(seat0BidMove).toBeDefined()
            expect(seat0BidMove!.quality).not.toBe('blunder')
            expect(seat0BidMove!.quality).not.toBe('mistake')
            expect(seat0BidMove!.evLoss).toBeLessThanOrEqual(0.25)
            expect(seat0BidMove!.evLoss).toBe(0)
            expect(seat0BidMove!.quality).toBe('best')
            expect(seat0BidMove!.bestAltText).toBe(seat0BidMove!.cardText)
            expect(seat0BidMove!.evAfter).toBeGreaterThan(0)
        })
    })
})
