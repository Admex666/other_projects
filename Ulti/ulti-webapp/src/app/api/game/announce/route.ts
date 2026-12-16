import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { Card, Suit } from '@/lib/game/deck'
import { Bid, normalizeBid, getNextCounterClockwisePlayer } from '@/lib/game/rules'
import { calculateGameScore } from '@/lib/game/scoring'
import { appendGameEvent, recordFinishedGameStats } from '@/lib/game/persistence'

const VALID_SUITS: Suit[] = ['piros', 'tok', 'zold', 'makk']

export async function POST(request: Request) {
    try {
        const supabase = await createClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const { gameId, action, payload } = await request.json()
        // action: 'announce_20_40' | 'double' | 'throw_in' | 'pass'

        const { data: game, error: gameError } = await supabase
            .from('games')
            .select('*, rooms(*)')
            .eq('id', gameId)
            .single()
        if (gameError || !game) return NextResponse.json({ error: 'Játék nem található' }, { status: 404 })

        if (game.status !== 'announce') return NextResponse.json({ error: 'Nem jelentés/kontra fázis van!' }, { status: 400 })
        if (game.active_player_id !== user.id) return NextResponse.json({ error: 'Nem te következel!' }, { status: 403 })

        const room = Array.isArray(game.rooms) ? game.rooms[0] : game.rooms
        const p1 = room?.player1_id
        const p2 = room?.player2_id
        const p3 = room?.player3_id
        if (!p1 || !p2 || !p3) return NextResponse.json({ error: 'Hibás szoba adatok!' }, { status: 500 })

        const nextState = { ...game.state }
        if (!nextState.announcements) nextState.announcements = []
        if (!nextState.doubles) nextState.doubles = []
        if (!nextState.announceHistory) nextState.announceHistory = []

        const currentBid = game.current_bid as Bid | null
        let nextStatus = game.status
        let nextActivePlayerId = game.active_player_id

        if (action === 'announce_20_40') {
            if (!currentBid || normalizeBid(currentBid).baseContract !== 'parti') {
                return NextResponse.json({ error: '20 vagy 40 csak Parti alapú játékban jelenthető!' }, { status: 400 })
            }

            const suit = payload?.suit as Suit
            const type = payload?.type as '20' | '40'
            if (!VALID_SUITS.includes(suit) || (type !== '20' && type !== '40')) {
                return NextResponse.json({ error: 'Érvénytelen 20/40 jelentés!' }, { status: 400 })
            }

            if (type === '40' && suit !== game.trump_suit) {
                return NextResponse.json({ error: '40-et csak az adu színből lehet jelenteni!' }, { status: 400 })
            }
            if (type === '20' && suit === game.trump_suit) {
                return NextResponse.json({ error: 'Az adu színből 40-et kell jelenteni, nem 20-at!' }, { status: 400 })
            }

            const playerHand = (nextState.hands?.[user.id] || []) as Card[]
            const hasKiraly = playerHand.some(c => c.suit === suit && c.rank === 'kiraly')
            const hasFelso = playerHand.some(c => c.suit === suit && c.rank === 'felso')
            if (!hasKiraly || !hasFelso) {
                return NextResponse.json({ error: 'Nincs a kezedben a Király és Felső ehhez a jelentéshez!' }, { status: 400 })
            }

            const alreadyAnnounced = nextState.announcements.some((a: { suit: string }) => a.suit === suit)
            if (alreadyAnnounced) {
                return NextResponse.json({ error: 'Ezt a színt már bejelentették!' }, { status: 400 })
            }

            nextState.announcements.push({ player_id: user.id, type, suit })
            nextState.announceHistory.push({ player_id: user.id, action: 'announced' })
        }
        else if (action === 'double') {
            if (!currentBid) {
                return NextResponse.json({ error: 'Nincs aktív licit!' }, { status: 400 })
            }
            if (nextState.doubles.length >= 2) {
                return NextResponse.json({ error: 'Elérte a maximális kontra szintet (Rekontra)!' }, { status: 400 })
            }

            const isBidWinner = currentBid.player_id === user.id
            if (nextState.doubles.length === 0) {
                if (isBidWinner) {
                    return NextResponse.json({ error: 'A felvevő nem kontrázhat!' }, { status: 400 })
                }
                nextState.doubles.push({ player_id: user.id, type: 'kontra' })
            } else {
                if (!isBidWinner) {
                    return NextResponse.json({ error: 'Csak a felvevő rekontrázhat!' }, { status: 400 })
                }
                nextState.doubles.push({ player_id: user.id, type: 'rekontra' })
            }

            nextState.announceHistory.push({ player_id: user.id, action: 'doubled' })
        }
        else if (action === 'throw_in') {
            if (!currentBid) {
                return NextResponse.json({ error: 'Nincs aktív licit!' }, { status: 400 })
            }
            const hasPlayedTricks = (nextState.tricksWon?.length || 0) > 0 || (nextState.currentTrick?.length || 0) > 0
            if (hasPlayedTricks) {
                return NextResponse.json({ error: 'Bedobás csak az első ütés előtt lehetséges!' }, { status: 400 })
            }
            if (nextState.doubles.length === 0) {
                return NextResponse.json({ error: 'Bedobás csak kontra esetén lehetséges!' }, { status: 400 })
            }

            nextState.announceHistory.push({ player_id: user.id, action: 'throw_in' })
            nextStatus = 'finished'
            nextState.finalResult = calculateGameScore(
                nextState,
                currentBid,
                game.trump_suit,
                p1, p2, p3
            )
        }
        else if (action === 'pass') {
            nextState.announceHistory.push({ player_id: user.id, action: 'pass' })

            const passes = nextState.announceHistory.slice(-3).filter((h: { action: string }) => h.action === 'pass').length
            if (passes >= 3) {
                nextStatus = 'playing'
                nextActivePlayerId = currentBid
                    ? currentBid.player_id
                    : getNextCounterClockwisePlayer(game.dealer_id, p1, p2, p3)
            } else {
                nextActivePlayerId = getNextCounterClockwisePlayer(user.id, p1, p2, p3)
            }
        }
        else {
            return NextResponse.json({ error: 'Érvénytelen művelet!' }, { status: 400 })
        }

        const { error: updateError } = await supabase
            .from('games')
            .update({
                state: nextState,
                status: nextStatus,
                active_player_id: nextActivePlayerId
            })
            .eq('id', gameId)

        if (updateError) throw updateError

        await appendGameEvent(supabase, game.id, 'announce_action', {
            player_id: user.id,
            action,
            payload: payload ?? null,
            next_status: nextStatus,
        })

        if (action === 'throw_in' && nextState.finalResult) {
            await recordFinishedGameStats(supabase, game.id, nextState.finalResult)
        }

        return NextResponse.json({ success: true, status: nextStatus, active_player_id: nextActivePlayerId }, { status: 200 })

    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Unknown error'
        return NextResponse.json({ error: message }, { status: 500 })
    }
}
