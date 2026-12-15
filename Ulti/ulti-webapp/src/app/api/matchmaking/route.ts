import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

function generateShortCode(): string {
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    let shortCode = ''
    for (let i = 0; i < 4; i++) {
        shortCode += characters.charAt(Math.floor(Math.random() * characters.length))
    }
    return shortCode
}

export async function GET() {
    try {
        const supabase = await createClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()

        if (authError || !user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const { data: myEntry } = await supabase
            .from('matchmaking_queue')
            .select('user_id, matched_room_code')
            .eq('user_id', user.id)
            .maybeSingle()

        const { count: waitingCount } = await supabase
            .from('matchmaking_queue')
            .select('user_id', { count: 'exact', head: true })
            .is('matched_room_code', null)

        return NextResponse.json({
            inQueue: Boolean(myEntry),
            waitingCount: waitingCount ?? 0,
            matchedRoomCode: myEntry?.matched_room_code ?? null,
        })
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Internal server error'
        return NextResponse.json({ error: message }, { status: 500 })
    }
}

export async function POST(request: Request) {
    try {
        const supabase = await createClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()

        if (authError || !user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const body = (await request.json()) as { action?: 'join' | 'leave' }
        const action = body.action

        if (action === 'leave') {
            const { error: deleteError } = await supabase
                .from('matchmaking_queue')
                .delete()
                .eq('user_id', user.id)

            if (deleteError) {
                return NextResponse.json({ error: deleteError.message }, { status: 500 })
            }

            return NextResponse.json({ inQueue: false, matchedRoomCode: null })
        }

        if (action === 'join') {
            const { error: upsertError } = await supabase
                .from('matchmaking_queue')
                .upsert(
                    {
                        user_id: user.id,
                        matched_room_code: null,
                    },
                    { onConflict: 'user_id' }
                )

            if (upsertError) {
                return NextResponse.json({ error: upsertError.message }, { status: 500 })
            }

            const { data: waitingUsers, error: queueError } = await supabase
                .from('matchmaking_queue')
                .select('user_id')
                .is('matched_room_code', null)
                .order('created_at', { ascending: true })
                .limit(3)

            if (queueError) {
                return NextResponse.json({ error: queueError.message }, { status: 500 })
            }

            if (waitingUsers && waitingUsers.length >= 3) {
                const matchedIds = waitingUsers.slice(0, 3).map((u) => u.user_id as string)
                const shortCode = generateShortCode()

                const { data: room, error: roomError } = await supabase
                    .from('rooms')
                    .insert({
                        host_id: matchedIds[0],
                        name: `Gyors Játék #${shortCode}`,
                        short_code: shortCode,
                        is_private: false,
                        password_hash: null,
                        status: 'waiting',
                        player1_id: matchedIds[0],
                        player2_id: matchedIds[1],
                        player3_id: matchedIds[2],
                    })
                    .select('short_code')
                    .single()

                if (roomError) {
                    return NextResponse.json({ error: roomError.message }, { status: 500 })
                }

                await supabase
                    .from('matchmaking_queue')
                    .update({ matched_room_code: room.short_code })
                    .in('user_id', matchedIds)

                const isCurrentUserMatched = matchedIds.includes(user.id)
                return NextResponse.json({
                    inQueue: true,
                    waitingCount: 0,
                    matchedRoomCode: isCurrentUserMatched ? room.short_code : null,
                })
            }

            return NextResponse.json({
                inQueue: true,
                waitingCount: waitingUsers?.length ?? 1,
                matchedRoomCode: null,
            })
        }

        return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Internal server error'
        return NextResponse.json({ error: message }, { status: 500 })
    }
}
