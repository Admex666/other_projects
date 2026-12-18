import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { Card } from '@/lib/game/deck'
import {
    Bid,
    AVAILABLE_BIDS,
    createBid,
    normalizeBid,
    isValidNextBid,
    resolveAutoTrumpSelection,
    getNextCounterClockwisePlayer,
} from '@/lib/game/rules'
import { appendGameEvent } from '@/lib/game/persistence'

export async function POST(request: Request) {
    try {
        const supabase = await createClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const { gameId, bidId, droppedCards, baseContract, hasUlti, hasNegyAsz, isPiros } = await request.json()
        // droppedCards: Card[] (the 2 cards the player puts into the talon if they bid and took it)

        const { data: game, error: gameError } = await supabase.from('games').select('*, rooms(*)').eq('id', gameId).single()
        if (gameError || !game) return NextResponse.json({ error: 'Játék nem található' }, { status: 404 })

        if (game.status !== 'bidding') return NextResponse.json({ error: 'Nem licitálási fázis van!' }, { status: 400 })
        if (game.active_player_id !== user.id) return NextResponse.json({ error: 'Nem te jössz!' }, { status: 403 })

        const nextState = { ...game.state }
        let nextStatus = game.status
        let nextActivePlayerId = game.active_player_id
        let nextTrumpSuit = game.trump_suit ?? null

        const room = Array.isArray(game.rooms) ? game.rooms[0] : game.rooms
        const p1 = room?.player1_id
        const p2 = room?.player2_id
        const p3 = room?.player3_id

        if (!p1 || !p2 || !p3) return NextResponse.json({ error: 'Hibás szoba adatok!' }, { status: 500 })

        const playerHand = (nextState.hands?.[user.id] || []) as Card[]
        const currentHighestBid: Bid | null = game.current_bid as Bid | null

        // Special action: Take Talon
        if (bidId === 'take_talon') {
            if (playerHand.length !== 10) {
                return NextResponse.json({ error: 'Csak 10 lappal lehet felvenni a talont!' }, { status: 400 })
            }
            if (!nextState.talon || nextState.talon.length !== 2) {
                return NextResponse.json({ error: 'Nincs elérhető talon az asztalon!' }, { status: 400 })
            }
            // Add talon cards to player's hand and clear the current talon
            nextState.hands[user.id] = [...playerHand, ...nextState.talon]
            nextState.talon = []

            // The active player stays the SAME because they now have 12 cards and must drop 2 to bid.
            const { error: updateError } = await supabase
                .from('games')
                .update({ state: nextState })
                .eq('id', gameId)

            if (updateError) throw updateError

            await appendGameEvent(supabase, gameId, 'bid_placed', {
                player_id: user.id,
                action: 'take_talon',
                bid: null,
                next_status: nextStatus,
            })

            return NextResponse.json({ success: true, status: nextStatus, active_player_id: nextActivePlayerId, tookTalon: true }, { status: 200 })
        }

        // Build and validate the bid object (supports both legacy bidId and structured createBid payload)
        let newBidObj: Bid
        const isPassRequest = bidId === 'pass' || baseContract === 'pass'

        if (isPassRequest) {
            if (playerHand.length === 12) {
                return NextResponse.json({ error: '12 lappal nem passzolhatsz, licitálnod kell!' }, { status: 400 })
            }
            newBidObj = createBid({ id: 'pass', baseContract: 'pass', player_id: user.id })
        } else if (baseContract) {
            try {
                newBidObj = createBid({
                    id: bidId,
                    baseContract,
                    hasUlti: Boolean(hasUlti),
                    hasNegyAsz: Boolean(hasNegyAsz),
                    isPiros: Boolean(isPiros),
                    player_id: user.id,
                })
            } catch (e: unknown) {
                const message = e instanceof Error ? e.message : 'Érvénytelen licit kombináció!'
                return NextResponse.json({ error: message }, { status: 400 })
            }
        } else {
            const matchedBid = AVAILABLE_BIDS.find(b => b.id === bidId)
            if (!matchedBid) return NextResponse.json({ error: 'Érvénytelen licitálási kód' }, { status: 400 })

            if (typeof isPiros === 'boolean' && isPiros !== Boolean(matchedBid.isPiros)) {
                try {
                    const normalized = normalizeBid(matchedBid)
                    newBidObj = createBid({
                        ...normalized,
                        isPiros,
                        player_id: user.id,
                    })
                } catch (e: unknown) {
                    const message = e instanceof Error ? e.message : 'Érvénytelen licit kombináció!'
                    return NextResponse.json({ error: message }, { status: 400 })
                }
            } else {
                newBidObj = { ...matchedBid, player_id: user.id }
            }
        }

        if (!isValidNextBid(currentHighestBid, newBidObj)) {
            return NextResponse.json({ error: 'A licitnek nagyobbnak kell lennie az eddiginél!' }, { status: 400 })
        }

        // If player has 12 cards (first bidder or just grabbed the talon), they MUST drop 2 distinct cards from their hand.
        if (playerHand.length === 12) {
            if (!Array.isArray(droppedCards) || droppedCards.length !== 2) {
                return NextResponse.json({ error: 'Le kell tenned 2 lapot a talonba!' }, { status: 400 })
            }
            const droppedIds = droppedCards
                .map((c: Card) => c?.id)
                .filter((id: unknown): id is string => typeof id === 'string')

            if (droppedIds.length !== 2 || droppedIds[0] === droppedIds[1]) {
                return NextResponse.json({ error: '2 különböző lapot kell letenned a talonba!' }, { status: 400 })
            }

            const handCardIds = new Set(playerHand.map(c => c.id))
            if (!droppedIds.every(id => handCardIds.has(id))) {
                return NextResponse.json({ error: 'A talonba tett lapoknak a kezedben kell lenniük!' }, { status: 400 })
            }

            const droppedCardObjects = playerHand.filter(c => droppedIds.includes(c.id))
            nextState.hands[user.id] = playerHand.filter(c => !droppedIds.includes(c.id))
            nextState.talon = droppedCardObjects
        }

        if (!nextState.biddingHistory) nextState.biddingHistory = []

        if (newBidObj.baseContract === 'pass' || newBidObj.id === 'pass') {
            nextState.biddingHistory.push({ player_id: user.id, bid: 'pass' })

            const consecutivePasses = nextState.biddingHistory
                .slice(-3)
                .filter((h: { bid: Bid | 'pass' }) => h.bid === 'pass')
                .length

            if (currentHighestBid && (user.id === currentHighestBid.player_id || consecutivePasses >= 3)) {
                nextActivePlayerId = currentHighestBid.player_id
                const { needsTrumpSelection, autoTrumpSuit } = resolveAutoTrumpSelection(currentHighestBid)

                if (needsTrumpSelection) {
                    nextStatus = 'trump_selection'
                } else {
                    nextStatus = 'announce'
                    nextTrumpSuit = autoTrumpSuit
                }
            } else {
                nextActivePlayerId = getNextCounterClockwisePlayer(user.id, p1, p2, p3)
            }
        } else {
            nextState.biddingHistory.push({ player_id: user.id, bid: newBidObj })
            nextActivePlayerId = getNextCounterClockwisePlayer(user.id, p1, p2, p3)
        }

        const isPass = newBidObj.baseContract === 'pass' || newBidObj.id === 'pass'
        const { error: updateError } = await supabase
            .from('games')
            .update({
                state: nextState,
                current_bid: !isPass ? newBidObj : game.current_bid,
                status: nextStatus,
                active_player_id: nextActivePlayerId,
                trump_suit: nextTrumpSuit,
            })
            .eq('id', gameId)

        if (updateError) {
            console.error("Game update error during bid:", updateError)
            throw updateError
        }

        await appendGameEvent(supabase, gameId, 'bid_placed', {
            player_id: user.id,
            action: isPass ? 'pass' : 'bid',
            bid: newBidObj,
            next_status: nextStatus,
        })

        return NextResponse.json({ success: true, status: nextStatus, active_player_id: nextActivePlayerId }, { status: 200 })

    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Unknown error'
        return NextResponse.json({ error: message }, { status: 500 })
    }
}
