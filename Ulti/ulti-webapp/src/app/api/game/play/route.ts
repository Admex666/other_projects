import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { Card } from '@/lib/game/deck'
import { TrickCard } from '@/store/gameStore'
import {
    Bid,
    validatePlay,
    resolveTrickWinner,
    normalizeBid,
    isNoTrumpContract,
    isTeritettContract,
    getNextCounterClockwisePlayer,
} from '@/lib/game/rules'
import { calculateGameScore } from '@/lib/game/scoring'
import { appendGameEvent, recordFinishedGameStats } from '@/lib/game/persistence'

const BETLI_CONTRACTS = new Set(['betli', 'rebetli', 'teritett_betli'])
const DURCHMARS_CONTRACTS = new Set([
    'durchmars',
    'teritett_durchmars',
    'szinnelkuli_durchmars',
    'redurchmars',
    'szinnelkuli_teritett_durchmars',
])

export async function POST(request: Request) {
    try {
        const supabase = await createClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const { gameId, card } = await request.json()
        // card: Card object the player wants to play

        const { data: game, error: gameError } = await supabase.from('games').select('*, rooms(*)').eq('id', gameId).single()
        if (gameError || !game) return NextResponse.json({ error: 'Játék nem található' }, { status: 404 })

        if (game.status !== 'playing') return NextResponse.json({ error: 'Nem játék fázisban vagyunk!' }, { status: 400 })
        if (game.active_player_id !== user.id) return NextResponse.json({ error: 'Nem te jössz!' }, { status: 403 })

        const nextState = { ...game.state }
        const playerHand = (nextState.hands?.[user.id] || []) as Card[]

        // Validate that the player actually has this card
        const cardInHand = playerHand.find(c => c.id === card?.id)
        if (!cardInHand) {
            return NextResponse.json({ error: 'Nincs is nálad ez a lap!' }, { status: 400 })
        }

        // Determine the current trick cards and the lead card
        const currentTrick = (nextState.currentTrick || []) as TrickCard[]
        const trickCards = currentTrick.map(t => t.card)
        const leadCard = trickCards.length > 0 ? trickCards[0] : null

        const currentBid = game.current_bid as Bid | null
        const normalizedBid = currentBid ? normalizeBid(currentBid) : null
        const isNoTrump = normalizedBid
            ? isNoTrumpContract(normalizedBid.baseContract)
            : game.trump_suit === null
        const trumpSuit = isNoTrump ? null : game.trump_suit

        // Validate the play according to Hungarian Ulti Rules (színre szín, íberelés, aduzás)
        const validation = validatePlay(cardInHand, playerHand, leadCard, trickCards, trumpSuit, isNoTrump)
        if (!validation.isValid) {
            return NextResponse.json({ error: validation.error }, { status: 400 })
        }

        // Play is valid. Remove card from hand and add to trick table.
        nextState.hands[user.id] = playerHand.filter(c => c.id !== cardInHand.id)
        const updatedTrick: TrickCard[] = [...currentTrick, { player_id: user.id, card: cardInHand }]
        nextState.currentTrick = updatedTrick

        const room = Array.isArray(game.rooms) ? game.rooms[0] : game.rooms
        const p1 = room?.player1_id
        const p2 = room?.player2_id
        const p3 = room?.player3_id
        if (!p1 || !p2 || !p3) return NextResponse.json({ error: 'Hibás szoba adatok!' }, { status: 500 })

        let nextActivePlayerId = getNextCounterClockwisePlayer(user.id, p1, p2, p3)
        let nextStatus = game.status
        let trickWinner: string | null = null

        // Check if the trick is complete (3 cards played)
        if (updatedTrick.length === 3) {
            const trickWinnerEntry = resolveTrickWinner(updatedTrick, trumpSuit, isNoTrump)
            const winnerPlayerId = trickWinnerEntry!.player_id
            trickWinner = winnerPlayerId

            // Save the trick to the trick log
            await supabase.from('tricks').insert({
                game_id: gameId,
                trick_number: (nextState.tricksWon || []).length + 1,
                lead_player_id: nextState.currentTrick[0].player_id,
                winner_player_id: winnerPlayerId,
                cards_played: nextState.currentTrick
            })

            // Give the trick to the winner
            if (!nextState.tricksWon) nextState.tricksWon = []
            nextState.tricksWon.push({ winner: winnerPlayerId, cards: nextState.currentTrick })

            // Winner leads the next trick
            nextActivePlayerId = winnerPlayerId

            // Reset current trick on table
            nextState.currentTrick = []

            // Check early termination for Betli / Durchmars or normal end of 10 tricks
            const baseContract = normalizedBid?.baseContract
            const bidWinnerId = currentBid?.player_id
            const earlyBetliLoss = Boolean(
                baseContract && bidWinnerId && BETLI_CONTRACTS.has(baseContract) && winnerPlayerId === bidWinnerId
            )
            const earlyDurchmarsLoss = Boolean(
                baseContract && bidWinnerId && DURCHMARS_CONTRACTS.has(baseContract) && winnerPlayerId !== bidWinnerId
            )
            const allHandsEmpty =
                nextState.hands[p1].length === 0 &&
                nextState.hands[p2].length === 0 &&
                nextState.hands[p3].length === 0

            if (earlyBetliLoss || earlyDurchmarsLoss || allHandsEmpty) {
                nextStatus = 'finished'
                if (currentBid) {
                    nextState.finalResult = calculateGameScore(
                        nextState,
                        currentBid,
                        game.trump_suit,
                        p1, p2, p3
                    )
                }
            }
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

        await appendGameEvent(supabase, gameId, 'card_played', {
            player_id: user.id,
            card_id: cardInHand.id,
            trick_winner: trickWinner,
            next_status: nextStatus,
        })

        if (nextStatus === 'finished' && nextState.finalResult) {
            await recordFinishedGameStats(supabase, gameId, nextState.finalResult)
        }

        const isTeritett = Boolean(
            (currentBid as (Bid & { isTeritett?: boolean }) | null)?.isTeritett ||
            (normalizedBid && isTeritettContract(normalizedBid.baseContract))
        )
        const shouldRevealHands = isTeritett && (nextState.tricksWon?.length || 0) >= 1

        return NextResponse.json(
            {
                success: true,
                status: nextStatus,
                active_player_id: nextActivePlayerId,
                ...(shouldRevealHands ? { revealedHands: nextState.hands } : {}),
            },
            { status: 200 }
        )

    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Unknown error'
        return NextResponse.json({ error: message }, { status: 500 })
    }
}
