import { describe, it, expect } from 'vitest'
import { Card, Suit, generateDeck, getCardPower } from '../deck'
import { createBid, isValidNextBid, resolveTrickWinner, validatePlay } from '../rules'
import {
    analyzePlayedHistory,
    chooseBotAnnounce,
    chooseBotBid,
    chooseBotBidByLevel,
    chooseBotCard,
    chooseBotCardByLevel,
    chooseBotDropCards,
    chooseBotTrump,
} from '../bot'
import { TrickCard } from '@/store/gameStore'

const DECK = generateDeck()

function card(id: string): Card {
    const found = DECK.find(c => c.id === id)
    if (!found) throw new Error(`Unknown card id: ${id}`)
    return found
}

function cards(ids: string[]): Card[] {
    return ids.map(card)
}

describe('AI Bot Engine', () => {
    describe('chooseBotDropCards', () => {
        it('returns 2 distinct card IDs present in the hand', () => {
            const hand = cards([
                'piros_asz', 'piros_x', 'piros_kiraly', 'piros_felso', 'piros_also', 'piros_vii',
                'tok_asz', 'tok_x', 'tok_ix',
                'zold_kiraly', 'zold_viii',
                'makk_vii',
            ])
            const [d1, d2] = chooseBotDropCards(hand)
            expect(d1).not.toBe(d2)
            const handIds = new Set(hand.map(c => c.id))
            expect(handIds.has(d1)).toBe(true)
            expect(handIds.has(d2)).toBe(true)
        })

        it('prefers dropping low-value cards from shorter suits and avoids Aces, Tens, and pairs', () => {
            const hand = cards([
                'piros_asz', 'piros_x', 'piros_kiraly', 'piros_felso', 'piros_ix', 'piros_vii',
                'tok_asz', 'tok_x',
                'zold_kiraly', 'zold_felso',
                'makk_viii', 'zold_vii',
            ])
            const dropped = chooseBotDropCards(hand)
            // makk_viii (singleton low) and zold_vii (low) should be dropped instead of Aces/Tens/Pairs
            expect(dropped).toContain('makk_viii')
            expect(dropped).not.toContain('piros_asz')
            expect(dropped).not.toContain('piros_x')
            expect(dropped).not.toContain('tok_asz')
            expect(dropped).not.toContain('tok_x')
            expect(dropped).not.toContain('piros_kiraly')
            expect(dropped).not.toContain('piros_felso')
            expect(dropped).not.toContain('zold_kiraly')
            expect(dropped).not.toContain('zold_felso')
        })
    })

    describe('chooseBotBid', () => {
        it('never passes as first bidder on 12 cards and returns 2 valid dropped cards', () => {
            const weakHand = cards([
                'piros_ix', 'piros_viii', 'piros_vii',
                'tok_also', 'tok_ix', 'tok_viii',
                'zold_also', 'zold_ix', 'zold_vii',
                'makk_also', 'makk_viii', 'makk_vii',
            ])
            const res = chooseBotBid({
                playerId: 'bot1',
                hand: weakHand,
                currentHighestBid: null,
                isFirstBidder: true,
            })
            expect(res.action).toBe('place_bid')
            expect(res.bid).toBeDefined()
            expect(res.bid?.baseContract).not.toBe('pass')
            expect(res.droppedCards).toHaveLength(2)
            expect(res.droppedCards![0]).not.toBe(res.droppedCards![1])
            const handIds = new Set(weakHand.map(c => c.id))
            expect(handIds.has(res.droppedCards![0])).toBe(true)
            expect(handIds.has(res.droppedCards![1])).toBe(true)
        })

        it('bids betli with a clean low Betli hand', () => {
            const betliHand = cards([
                'piros_vii', 'piros_viii', 'piros_ix',
                'tok_vii', 'tok_viii', 'tok_x',
                'zold_vii', 'zold_viii',
                'makk_vii', 'makk_ix',
                'piros_asz', 'tok_asz', // will be dropped? Wait: Aces have high keep score, so let's give 2 singletons or low cards
            ])
            // Replace Aces with low cards so kept 10 cards are pure Betli
            const pureBetliHand = cards([
                'piros_vii', 'piros_viii', 'piros_ix',
                'tok_vii', 'tok_viii', 'tok_x',
                'zold_vii', 'zold_viii', 'zold_x',
                'makk_vii', 'makk_viii', 'makk_ix',
            ])
            void betliHand
            const res = chooseBotBid({
                playerId: 'bot1',
                hand: pureBetliHand,
                currentHighestBid: null,
                isFirstBidder: true,
            })
            expect(res.action).toBe('place_bid')
            expect(res.bid?.baseContract).toBe('betli')
        })

        it('takes talon and raises with a valid next bid when strong enough', () => {
            const hand10 = cards([
                'piros_asz', 'piros_x', 'piros_kiraly', 'piros_felso', 'piros_vii',
                'tok_asz', 'tok_x',
                'zold_asz',
                'makk_viii', 'makk_vii',
            ])
            const talon = cards(['piros_ix', 'tok_vii'])
            const currentHighestBid = createBid({ baseContract: 'parti', player_id: 'p1' })

            const res = chooseBotBid({
                playerId: 'bot2',
                hand: hand10,
                talon,
                currentHighestBid,
                isFirstBidder: false,
            })

            expect(res.action).toBe('take_talon')
            expect(res.bid).toBeDefined()
            expect(res.droppedCards).toHaveLength(2)
            expect(isValidNextBid(currentHighestBid, res.bid!)).toBe(true)
            expect(res.bid!.baseValue).toBeGreaterThan(currentHighestBid.baseValue)
        })

        it('passes when 10-card hand + talon cannot beat currentHighestBid', () => {
            const weak10 = cards([
                'piros_asz', 'piros_viii',
                'tok_felso', 'tok_ix', 'tok_viii',
                'zold_kiraly', 'zold_ix', 'zold_vii',
                'makk_x', 'makk_viii',
            ])
            const talon = cards(['makk_vii', 'tok_vii'])
            const highBid = createBid({ baseContract: '40-100', player_id: 'p1' })

            const res = chooseBotBid({
                playerId: 'bot2',
                hand: weak10,
                talon,
                currentHighestBid: highBid,
                isFirstBidder: false,
            })

            expect(res.action).toBe('pass')
        })
    })

    describe('chooseBotTrump', () => {
        it('returns piros when currentBid.isPiros is true', () => {
            const hand = cards([
                'makk_asz', 'makk_x', 'makk_kiraly', 'makk_felso', 'makk_vii',
                'piros_viii', 'tok_ix', 'zold_ix', 'tok_vii', 'zold_vii',
            ])
            const pirosBid = createBid({ baseContract: 'parti', isPiros: true, player_id: 'bot1' })
            expect(chooseBotTrump(hand, pirosBid)).toBe('piros')
        })

        it('picks the strongest/longest suit with pair and honor bonuses', () => {
            const hand = cards([
                'zold_asz', 'zold_x', 'zold_kiraly', 'zold_felso', 'zold_vii',
                'piros_ix', 'piros_viii',
                'tok_ix', 'tok_viii',
                'makk_vii',
            ])
            const partiBid = createBid({ baseContract: 'parti', player_id: 'bot1' })
            const chosen: Suit = chooseBotTrump(hand, partiBid)
            expect(chosen).toBe('zold')
        })
    })

    describe('chooseBotAnnounce', () => {
        it('announces 40 for trump kiraly+felso and 20 for non-trump kiraly+felso in Parti', () => {
            const hand = cards([
                'piros_kiraly', 'piros_felso', 'piros_asz',
                'tok_kiraly', 'tok_felso',
                'zold_ix', 'zold_viii', 'zold_vii', 'makk_viii', 'makk_vii',
            ])
            const partiBid = createBid({ baseContract: 'parti', player_id: 'bot1' })

            const first = chooseBotAnnounce({
                playerId: 'bot1',
                hand,
                trumpSuit: 'piros',
                currentBid: partiBid,
                existingAnnouncements: [],
                doubles: [],
                isBidder: true,
            })
            expect(first).toEqual({ action: 'announce_20_40', suit: 'piros', type: '40' })

            const second = chooseBotAnnounce({
                playerId: 'bot1',
                hand,
                trumpSuit: 'piros',
                currentBid: partiBid,
                existingAnnouncements: [{ player_id: 'bot1', suit: 'piros', type: '40' }],
                doubles: [],
                isBidder: true,
            })
            expect(second).toEqual({ action: 'announce_20_40', suit: 'tok', type: '20' })

            const third = chooseBotAnnounce({
                playerId: 'bot1',
                hand,
                trumpSuit: 'piros',
                currentBid: partiBid,
                existingAnnouncements: [
                    { player_id: 'bot1', suit: 'piros', type: '40' },
                    { player_id: 'bot1', suit: 'tok', type: '20' },
                ],
                doubles: [],
                isBidder: true,
            })
            expect(third.action).toBe('pass')
        })

        it('does not announce 20/40 in Betli', () => {
            const hand = cards([
                'piros_kiraly', 'piros_felso', 'piros_vii',
                'tok_vii', 'tok_viii', 'tok_ix',
                'zold_vii', 'zold_viii', 'makk_vii', 'makk_viii',
            ])
            const betliBid = createBid({ baseContract: 'betli', player_id: 'bot1' })
            const res = chooseBotAnnounce({
                playerId: 'bot1',
                hand,
                trumpSuit: null,
                currentBid: betliBid,
                existingAnnouncements: [],
                doubles: [],
                isBidder: true,
            })
            expect(res.action).toBe('pass')
        })

        it('doubles as defender with a very strong hand when doubles.length === 0', () => {
            const strongDefenderHand = cards([
                'piros_asz', 'piros_x', 'piros_also',
                'tok_asz', 'zold_asz',
                'makk_ix', 'makk_viii', 'makk_vii', 'zold_vii', 'tok_vii',
            ])
            const partiBid = createBid({ baseContract: 'parti', player_id: 'p1' })
            const res = chooseBotAnnounce({
                playerId: 'bot2',
                hand: strongDefenderHand,
                trumpSuit: 'piros',
                currentBid: partiBid,
                existingAnnouncements: [],
                doubles: [],
                isBidder: false,
            })
            expect(res).toEqual({ action: 'double', component: 'parti' })
        })

        it('doubles only ulti as defender when holding trump VII in Parti + Ulti', () => {
            const ultiDefenderHand = cards([
                'piros_vii', 'piros_viii',
                'tok_ix', 'tok_viii', 'tok_vii',
                'zold_ix', 'zold_viii', 'zold_vii',
                'makk_viii', 'makk_vii',
            ])
            const partiUltiBid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'p1' })
            const res = chooseBotAnnounce({
                playerId: 'bot2',
                hand: ultiDefenderHand,
                trumpSuit: 'piros',
                currentBid: partiUltiBid,
                existingAnnouncements: [],
                doubles: [],
                isBidder: false,
            })
            expect(res).toEqual({ action: 'double', component: 'ulti' })
        })

        it('doubles all components when defender is strong for both Parti and Ulti', () => {
            const strongBothHand = cards([
                'piros_asz', 'piros_x', 'piros_ix',
                'tok_asz', 'zold_asz',
                'makk_ix', 'makk_viii', 'makk_vii', 'zold_vii', 'tok_vii',
            ])
            const partiUltiBid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'p1' })
            const res = chooseBotAnnounce({
                playerId: 'bot2',
                hand: strongBothHand,
                trumpSuit: 'piros',
                currentBid: partiUltiBid,
                existingAnnouncements: [],
                doubles: [],
                isBidder: false,
            })
            expect(res).toEqual({ action: 'double', component: 'all' })
        })

        it('does not re-double an already doubled component and targets remaining component', () => {
            const strongBothHand = cards([
                'piros_asz', 'piros_x', 'piros_ix',
                'tok_asz', 'zold_asz',
                'makk_ix', 'makk_viii', 'makk_vii', 'zold_vii', 'tok_vii',
            ])
            const partiUltiBid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'p1' })
            const res = chooseBotAnnounce({
                playerId: 'bot2',
                hand: strongBothHand,
                trumpSuit: 'piros',
                currentBid: partiUltiBid,
                existingAnnouncements: [],
                doubles: [{ player_id: 'bot3', type: 'kontra', component: 'ulti' }],
                isBidder: false,
            })
            expect(res).toEqual({ action: 'double', component: 'parti' })
        })

        it('redoubles ulti as bidder with trump VII protection and strong trumps', () => {
            const strongUltiBidderHand = cards([
                'piros_asz', 'piros_x', 'piros_ix', 'piros_vii',
                'tok_ix', 'tok_viii', 'zold_ix', 'zold_viii', 'makk_ix', 'makk_vii',
            ])
            const partiUltiBid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'bot1' })
            const res = chooseBotAnnounce({
                playerId: 'bot1',
                hand: strongUltiBidderHand,
                trumpSuit: 'piros',
                currentBid: partiUltiBid,
                existingAnnouncements: [],
                doubles: [{ player_id: 'bot2', type: 'kontra', component: 'ulti' }],
                isBidder: true,
            })
            expect(res).toEqual({ action: 'double', component: 'ulti' })
        })
    })

    describe('chooseBotCard', () => {
        it('picks the lowest-power legal card in Betli as bidder', () => {
            const hand = cards(['piros_ix', 'piros_x', 'piros_vii', 'tok_kiraly', 'zold_viii'])
            const betliBid = createBid({ baseContract: 'betli', player_id: 'bot1' })
            const leadCard = card('piros_also')
            const trickCards: TrickCard[] = [{ player_id: 'p2', card: leadCard }]

            const chosen = chooseBotCard({
                hand,
                leadCard,
                trickCards,
                trumpSuit: null,
                currentBid: betliBid,
                isBidder: true,
            })

            // Must follow piros; in Betli (isNoTrump=true), x(4), ix(3), vii(1) are all below also(5), so vii is lowest
            expect(chosen.suit).toBe('piros')
            expect(chosen.id).toBe('piros_vii')
            expect(
                validatePlay(chosen, hand, leadCard, trickCards.map(t => t.card), null, true).isValid
            ).toBe(true)
        })

        it('always respects overtrick (ibereles) and trump obligation in Adujatek', () => {
            const hand = cards(['piros_asz', 'piros_ix', 'tok_vii'])
            const partiBid = createBid({ baseContract: 'parti', player_id: 'p1' })
            const leadCard = card('piros_x')
            const trickCards: TrickCard[] = [{ player_id: 'p1', card: leadCard }]

            const chosen = chooseBotCard({
                hand,
                leadCard,
                trickCards,
                trumpSuit: 'tok',
                currentBid: partiBid,
                isBidder: false,
            })

            expect(chosen.id).toBe('piros_asz')
            expect(
                validatePlay(chosen, hand, leadCard, trickCards.map(t => t.card), 'tok', false).isValid
            ).toBe(true)
        })

        it('saves trump 7 in Ulti contract when other legal plays exist', () => {
            const hand = cards(['piros_vii', 'piros_ix', 'tok_asz', 'zold_vii'])
            const ultiBid = createBid({ baseContract: 'parti', hasUlti: true, player_id: 'bot1' })

            const chosen = chooseBotCard({
                hand,
                leadCard: null,
                trickCards: [],
                trumpSuit: 'piros',
                currentBid: ultiBid,
                isBidder: true,
            })

            expect(chosen.id).not.toBe('piros_vii')
            expect(chosen.id).toBe('tok_asz')
        })

        it('plays only legal cards across a full 10-trick simulated Adujatek game', () => {
            const partiBid = createBid({ baseContract: 'parti', player_id: 'p1' })
            const trumpSuit: Suit = 'piros'
            const hands: Record<string, Card[]> = {
                p1: DECK.slice(0, 10),
                p2: DECK.slice(10, 20),
                p3: DECK.slice(20, 30),
            }
            const order = ['p1', 'p2', 'p3']
            let leaderIdx = 0

            for (let trick = 0; trick < 10; trick++) {
                const trickCards: TrickCard[] = []
                let leadCard: Card | null = null

                for (let step = 0; step < 3; step++) {
                    const pid = order[(leaderIdx + step) % 3]
                    const hand = hands[pid]
                    const chosen = chooseBotCard({
                        hand,
                        leadCard,
                        trickCards,
                        trumpSuit,
                        currentBid: partiBid,
                        isBidder: pid === 'p1',
                    })

                    const validation = validatePlay(
                        chosen,
                        hand,
                        leadCard,
                        trickCards.map(tc => tc.card),
                        trumpSuit,
                        false
                    )
                    expect(validation.isValid).toBe(true)
                    expect(hand.some(c => c.id === chosen.id)).toBe(true)

                    if (!leadCard) leadCard = chosen
                    trickCards.push({ player_id: pid, card: chosen })
                    hands[pid] = hand.filter(c => c.id !== chosen.id)
                }

                const winner = resolveTrickWinner(trickCards, trumpSuit, false)!
                leaderIdx = order.indexOf(winner.player_id)
            }

            expect(hands.p1).toHaveLength(0)
            expect(hands.p2).toHaveLength(0)
            expect(hands.p3).toHaveLength(0)
        })

        it('always plays legal cards in Betli when forced to follow with higher card', () => {
            const hand = cards(['makk_asz', 'makk_kiraly', 'tok_vii'])
            const betliBid = createBid({ baseContract: 'betli', player_id: 'bot1' })
            const leadCard = card('makk_x')
            const trickCards: TrickCard[] = [{ player_id: 'p2', card: leadCard }]

            const chosen = chooseBotCard({
                hand,
                leadCard,
                trickCards,
                trumpSuit: null,
                currentBid: betliBid,
                isBidder: true,
            })

            // In Betli (isNoTrump=true), makk_kiraly (power 7) < makk_asz (power 8), both > makk_x (power 4)
            expect(chosen.id).toBe('makk_kiraly')
            expect(getCardPower(chosen, true)).toBe(7)
            expect(
                validatePlay(chosen, hand, leadCard, trickCards.map(t => t.card), null, true).isValid
            ).toBe(true)
        })
    })

    describe('v02 bot models (L1, L2, L3)', () => {
        it('chooseBotBidByLevel returns valid bids and 2 dropped cards for L1, L2, and L3', () => {
            const strongPirosHand = cards([
                'piros_asz', 'piros_x', 'piros_kiraly', 'piros_felso', 'piros_vii',
                'tok_asz', 'tok_kiraly', 'tok_felso',
                'zold_asz', 'zold_viii',
                'makk_ix', 'makk_vii',
            ])

            for (const level of ['L1', 'L2', 'L3'] as const) {
                const res = chooseBotBidByLevel(level, {
                    playerId: 'bot1',
                    hand: strongPirosHand,
                    currentHighestBid: null,
                    isFirstBidder: true,
                })
                expect(res.action).toBe('place_bid')
                expect(res.bid).toBeDefined()
                expect(res.bid?.baseContract).not.toBe('pass')
                expect(res.droppedCards).toHaveLength(2)
                expect(res.droppedCards![0]).not.toBe(res.droppedCards![1])
            }

            // L3 recognizes Piros / 20-100 / 40-100+Ulti on strong piros hand
            const l3Res = chooseBotBidByLevel('L3', {
                playerId: 'bot1',
                hand: strongPirosHand,
                currentHighestBid: null,
                isFirstBidder: true,
            })
            expect(l3Res.bid?.isPiros).toBe(true)
        })

        it('analyzePlayedHistory tracks played cards, boss cards, and suit/trump voids', () => {
            const tricksWon = [
                {
                    winner: 'p1',
                    cards: [
                        { player_id: 'p1', card: card('piros_asz') },
                        { player_id: 'p2', card: card('zold_viii') }, // p2 failed to follow piros AND didn't ruff with makk -> void in piros and makk
                        { player_id: 'p3', card: card('piros_vii') },
                    ],
                },
            ]
            const myHand = cards(['piros_x', 'tok_asz', 'tok_kiraly'])
            const history = analyzePlayedHistory(tricksWon, [], myHand, [], 'makk', false)

            expect(history.playedCardIds.has('piros_asz')).toBe(true)
            // piros_asz was played, so piros_x is now boss
            expect(history.isBossCard(card('piros_x'), 'makk', false)).toBe(true)
            // tok_asz is in myHand, tok_x is unplayed -> tok_kiraly is NOT boss
            expect(history.isBossCard(card('tok_kiraly'), 'makk', false)).toBe(false)
            // p2 is void in piros and trump (makk)
            expect(history.voidPlayersBySuit.get('piros')?.has('p2')).toBe(true)
            expect(history.voidPlayersBySuit.get('makk')?.has('p2')).toBe(true)
        })

        it('defender smears ("kenés") x or asz in L2 when partner defender is winning trick', () => {
            const hand = cards(['tok_x', 'tok_ix', 'zold_viii', 'zold_vii', 'makk_ix', 'makk_viii', 'makk_vii'])
            const partiBid = createBid({ baseContract: 'parti', player_id: 'p1' })
            const trickCards: TrickCard[] = [
                { player_id: 'p2', card: card('tok_asz') }, // partner defender leads tok_asz
                { player_id: 'p1', card: card('tok_vii') }, // declarer plays tok_vii
            ]

            const chosen = chooseBotCardByLevel('L2', {
                hand,
                leadCard: card('tok_asz'),
                trickCards,
                trumpSuit: 'piros',
                currentBid: partiBid,
                isBidder: false,
            })

            // Since tok_ix < tok_asz, bot is not forced to overtrick and should smear tok_x (10 pts) to partner
            expect(chosen.id).toBe('tok_x')
        })

        it('does not waste Ace when Ten is already boss in L2', () => {
            const hand = cards(['tok_asz', 'tok_x', 'zold_vii', 'makk_viii', 'makk_vii', 'piros_ix', 'piros_viii'])
            const partiBid = createBid({ baseContract: 'parti', player_id: 'p1' })
            const trickCards: TrickCard[] = [
                { player_id: 'p2', card: card('tok_kiraly') },
            ]

            const chosen = chooseBotCardByLevel('L2', {
                hand,
                leadCard: card('tok_kiraly'),
                trickCards,
                trumpSuit: 'piros',
                currentBid: partiBid,
                isBidder: true,
            })

            // Both tok_x and tok_asz beat tok_kiraly; tok_x is boss because bot holds tok_asz
            expect(chosen.id).toBe('tok_x')
        })
    })

    describe('chooseBotTrump', () => {
        it('always returns piros for Piros contracts even when another suit is longer/stronger', () => {
            const zoldHeavyHand = cards([
                'zold_asz', 'zold_x', 'zold_kiraly', 'zold_felso', 'zold_also', 'zold_ix', 'zold_viii',
                'tok_vii', 'makk_vii', 'piros_vii',
            ])
            const pirosUlti = createBid({ baseContract: 'parti', hasUlti: true, isPiros: true, player_id: 'p1' })
            expect(chooseBotTrump(zoldHeavyHand, pirosUlti)).toBe('piros')

            const nonPirosUlti = createBid({ baseContract: 'parti', hasUlti: true, isPiros: false, player_id: 'p1' })
            expect(chooseBotTrump(zoldHeavyHand, nonPirosUlti)).toBe('zold')
        })
    })
})
