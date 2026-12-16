-- Supabase Migration: 00011_game_events_and_profile_stats.sql
-- Description: Allow room players to insert game_events and atomically update all 3 players' profile stats at game end.

-- 1. Allow players in the room to INSERT into game_events
DROP POLICY IF EXISTS "Players in room can insert game events" ON public.game_events;
CREATE POLICY "Players in room can insert game events"
    ON public.game_events
    FOR INSERT
    TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.games g
            JOIN public.rooms r ON r.id = g.room_id
            WHERE g.id = game_events.game_id
              AND (
                  auth.uid() = r.player1_id
                  OR auth.uid() = r.player2_id
                  OR auth.uid() = r.player3_id
              )
        )
    );

-- 2. Atomic, RLS-safe RPC to update all 3 players' profile stats when a game finishes
CREATE OR REPLACE FUNCTION public.record_game_stats(
    p_game_id UUID,
    p_player_deltas JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_room RECORD;
    v_player_id UUID;
    v_delta INT;
BEGIN
    -- Verify the game exists and the caller is a participant in its room
    SELECT r.player1_id, r.player2_id, r.player3_id
      INTO v_room
      FROM public.games g
      JOIN public.rooms r ON r.id = g.room_id
     WHERE g.id = p_game_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Game not found: %', p_game_id;
    END IF;

    IF auth.uid() IS NULL OR (
        auth.uid() <> v_room.player1_id
        AND auth.uid() <> v_room.player2_id
        AND auth.uid() <> v_room.player3_id
    ) THEN
        RAISE EXCEPTION 'Not authorized to record stats for game %', p_game_id;
    END IF;

    -- Update each of the 3 players' profiles
    FOREACH v_player_id IN ARRAY ARRAY[v_room.player1_id, v_room.player2_id, v_room.player3_id]
    LOOP
        IF v_player_id IS NOT NULL AND (p_player_deltas ? v_player_id::text) THEN
            v_delta := COALESCE((p_player_deltas ->> v_player_id::text)::INT, 0);

            UPDATE public.profiles
               SET games_played = COALESCE(games_played, 0) + 1,
                   games_won = COALESCE(games_won, 0) + CASE WHEN v_delta > 0 THEN 1 ELSE 0 END,
                   total_score = COALESCE(total_score, 0) + v_delta,
                   updated_at = timezone('utc'::text, now())
             WHERE id = v_player_id;
        END IF;
    END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.record_game_stats(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_game_stats(UUID, JSONB) TO authenticated;
