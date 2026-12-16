import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { Suit } from '@/lib/game/deck'
import { Bid, createBid, isNoTrumpContract, normalizeBid } from '@/lib/game/rules'
import { appendGameEvent } from '@/lib/game/persistence'

export async function POST(request: Request) {
    try {
        const supabase = await createClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const { gameId, trumpSuit, isPiros } = await request.json()
        // trumpSuit: Suit, isPiros?: boolean

        const { data: game, error: gameError } = await supabase.from('games').select('*').eq('id', gameId).single()
        if (gameError || !game) return NextResponse.json({ error: 'Játék nem található' }, { status: 404 })

        if (game.status !== 'trump_selection') return NextResponse.json({ error: 'Nem aduválasztási fázis van!' }, { status: 400 })
        if (game.active_player_id !== user.id) return NextResponse.json({ error: 'Nem te választasz adut!' }, { status: 403 })

        const currentBid = game.current_bid as Bid | null
        if (currentBid) {
            const normalized = normalizeBid(currentBid)
            if (normalized.baseContract === 'pass' || isNoTrumpContract(normalized.baseContract)) {
                return NextResponse.json({ error: 'Színnélküli játékban nem lehet adut választani!' }, { status: 400 })
            }
        }

        const validSuits: Suit[] = ['piros', 'zold', 'makk', 'tok']
        if (!validSuits.includes(trumpSuit)) {
            return NextResponse.json({ error: 'Érvénytelen szín!' }, { status: 400 })
        }

        let updatedBid = currentBid
        if (currentBid) {
            const normalized = normalizeBid(currentBid)
            if (normalized.isPiros && trumpSuit !== 'piros') {
                return NextResponse.json({ error: 'Piros licitnél csak a Piros lehet az adu!' }, { status: 400 })
            }
            if (isPiros === true && trumpSuit !== 'piros') {
                return NextResponse.json({ error: 'Piros szorzó csak Piros aduval választható!' }, { status: 400 })
            }
            const effectivePiros = normalized.isPiros || trumpSuit === 'piros' || Boolean(isPiros)
            if (effectivePiros !== normalized.isPiros) {
                updatedBid = createBid({
                    ...normalized,
                    isPiros: effectivePiros,
                    player_id: currentBid.player_id,
                })
            }
        }

        // Trump set -> Move to 'announce' phase
        const nextStatus = 'announce'

        // Active player remains the same (the one who won the bid)
        const nextActivePlayerId = game.active_player_id

        const { error: updateError } = await supabase
            .from('games')
            .update({
                trump_suit: trumpSuit,
                current_bid: updatedBid,
                status: nextStatus,
                active_player_id: nextActivePlayerId
            })
            .eq('id', gameId)

        if (updateError) {
            console.error("Game update error during trump selection:", updateError)
            throw updateError
        }

        await appendGameEvent(supabase, gameId, 'trump_selected', {
            player_id: user.id,
            trump_suit: trumpSuit,
        })

        return NextResponse.json({ success: true, status: nextStatus, active_player_id: nextActivePlayerId, current_bid: updatedBid }, { status: 200 })

    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Unknown error'
        return NextResponse.json({ error: message }, { status: 500 })
    }
}
