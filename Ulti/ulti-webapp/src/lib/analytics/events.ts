import { createClient } from '@/utils/supabase/client'

export type AnalyticsEventName =
    | 'game_started'
    | 'bid_placed'
    | 'card_played'
    | 'game_finished'
    | 'academy_step_completed'
    | 'practice_started'
    | 'matchmaking_joined'

export async function trackEvent(
    eventName: AnalyticsEventName,
    properties: Record<string, unknown> = {}
): Promise<void> {
    try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()

        await supabase.from('analytics_events').insert({
            user_id: user?.id ?? null,
            event_name: eventName,
            properties,
        })
    } catch {
        // Never throw or block gameplay on analytics failure
    }
}
