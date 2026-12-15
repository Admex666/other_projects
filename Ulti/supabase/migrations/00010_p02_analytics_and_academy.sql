-- Supabase Migration: 00010_p02_analytics_and_academy.sql
-- Description: P0.2 foundation tables for analytics, game event log, academy progress, and matchmaking queue

-- 1. Analytics Events
CREATE TABLE IF NOT EXISTS public.analytics_events (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    event_name TEXT NOT NULL,
    properties JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_event_name_created_at
    ON public.analytics_events (event_name, created_at DESC);

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can insert their own analytics events"
    ON public.analytics_events
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id OR user_id IS NULL);

CREATE POLICY "Service role can select analytics events"
    ON public.analytics_events
    FOR SELECT
    USING (auth.role() = 'service_role');

-- 2. Game Events (append-only log per game)
CREATE TABLE IF NOT EXISTS public.game_events (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    game_id UUID REFERENCES public.games(id) ON DELETE CASCADE NOT NULL,
    seq INT NOT NULL,
    event_type TEXT NOT NULL,
    payload JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_game_events_game_id_seq
    ON public.game_events (game_id, seq);

ALTER TABLE public.game_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Players in room can select game events"
    ON public.game_events
    FOR SELECT
    TO authenticated
    USING (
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

-- 3. Academy Progress
CREATE TABLE IF NOT EXISTS public.academy_progress (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    lesson_id TEXT NOT NULL,
    completed_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    UNIQUE (user_id, lesson_id)
);

ALTER TABLE public.academy_progress ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can select their own academy progress"
    ON public.academy_progress
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own academy progress"
    ON public.academy_progress
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

-- 4. Matchmaking Queue
CREATE TABLE IF NOT EXISTS public.matchmaking_queue (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    matched_room_code TEXT
);

ALTER TABLE public.matchmaking_queue ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can select their own matchmaking row"
    ON public.matchmaking_queue
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Authenticated users can insert their own matchmaking row"
    ON public.matchmaking_queue
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Authenticated users can delete their own matchmaking row"
    ON public.matchmaking_queue
    FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);
