import type { SupabaseClient } from '@supabase/supabase-js'
import type { createClient } from '@/utils/supabase/server'
import type { GameResult } from './scoring'

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>

export interface RecordPracticeMatchParams {
    user_id: string | null | undefined
    round_number: number
    arena_deal_id: string | null
    bot1_name: string
    bot1_level: string
    bot1_version: string
    bot2_name: string
    bot2_level: string
    bot2_version: string
    bid_name: string | null
    bid_base_value: number | null
    bidder_seat: string | null
    trump_suit: string | null
    bid_successful: boolean
    human_score: number
    bot1_score: number
    bot2_score: number
    final_result: GameResult | Record<string, unknown>
}

/**
 * Appends an event to `game_events` with a monotonically increasing `seq` per game.
 * Non-blocking: logs a warning on failure so gameplay is never interrupted if
 * the migration is missing or an RLS/network error occurs.
 */
export async function appendGameEvent(
    supabase: ServerSupabaseClient,
    gameId: string,
    eventType: string,
    payload: Record<string, unknown>
): Promise<void> {
    try {
        const { data: lastEvent, error: selectError } = await supabase
            .from('game_events')
            .select('seq')
            .eq('game_id', gameId)
            .order('seq', { ascending: false })
            .limit(1)
            .maybeSingle()

        if (selectError) {
            console.warn('[persistence] Failed to query last game_events seq:', selectError.message)
            return
        }

        const nextSeq = (lastEvent?.seq ?? 0) + 1

        const { error: insertError } = await supabase
            .from('game_events')
            .insert({
                game_id: gameId,
                seq: nextSeq,
                event_type: eventType,
                payload,
            })

        if (insertError) {
            console.warn('[persistence] Failed to insert game_event:', insertError.message)
        }
    } catch (err: unknown) {
        console.warn('[persistence] Unexpected error in appendGameEvent:', err)
    }
}

/**
 * Records finished game stats for all 3 players via the `record_game_stats` RPC.
 * Non-blocking: logs a warning on failure so gameplay is never interrupted.
 */
export async function recordFinishedGameStats(
    supabase: ServerSupabaseClient,
    gameId: string,
    finalResult: GameResult
): Promise<void> {
    try {
        const deltas: Record<string, number> = {}
        for (const [playerId, score] of Object.entries(finalResult.scores)) {
            deltas[playerId] = score.moneyDelta
        }

        const { error: rpcError } = await supabase.rpc('record_game_stats', {
            p_game_id: gameId,
            p_player_deltas: deltas,
        })

        if (rpcError) {
            console.warn('[persistence] Failed to record_game_stats:', rpcError.message)
        }
    } catch (err: unknown) {
        console.warn('[persistence] Unexpected error in recordFinishedGameStats:', err)
    }
}

/**
 * Records a finished `/practice` match into `public.practice_matches` when a user is logged in.
 * Non-blocking: logs a warning on failure so gameplay is never interrupted.
 */
export async function recordPracticeMatch(
    supabase: SupabaseClient,
    params: RecordPracticeMatchParams
): Promise<void> {
    if (!params.user_id) return

    try {
        const { error } = await supabase.from('practice_matches').insert({
            user_id: params.user_id,
            round_number: params.round_number,
            arena_deal_id: params.arena_deal_id,
            bot1_name: params.bot1_name,
            bot1_level: params.bot1_level,
            bot1_version: params.bot1_version,
            bot2_name: params.bot2_name,
            bot2_level: params.bot2_level,
            bot2_version: params.bot2_version,
            bid_name: params.bid_name,
            bid_base_value: params.bid_base_value,
            bidder_seat: params.bidder_seat,
            trump_suit: params.trump_suit,
            bid_successful: params.bid_successful,
            human_score: params.human_score,
            bot1_score: params.bot1_score,
            bot2_score: params.bot2_score,
            final_result: params.final_result,
        })

        if (error) {
            console.warn('[persistence] Failed to insert practice_match:', error.message)
        }
    } catch (err: unknown) {
        console.warn('[persistence] Unexpected error in recordPracticeMatch:', err)
    }
}
