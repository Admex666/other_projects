-- Supabase Migration: 00012_practice_matches.sql
-- Description: Record solo practice matches including per-bot level (L1-L3) and version (v01/v02)

CREATE TABLE IF NOT EXISTS public.practice_matches (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    round_number INT DEFAULT 1 NOT NULL,
    arena_deal_id TEXT,
    bot1_name TEXT DEFAULT 'Bot Béla' NOT NULL,
    bot1_level TEXT NOT NULL,
    bot1_version TEXT NOT NULL,
    bot2_name TEXT DEFAULT 'Bot Klári' NOT NULL,
    bot2_level TEXT NOT NULL,
    bot2_version TEXT NOT NULL,
    bid_name TEXT,
    bid_base_value INT,
    bidder_seat TEXT,
    trump_suit TEXT,
    bid_successful BOOLEAN,
    human_score INT NOT NULL,
    bot1_score INT NOT NULL,
    bot2_score INT NOT NULL,
    final_result JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_practice_matches_user_created
    ON public.practice_matches (user_id, created_at DESC);

ALTER TABLE public.practice_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert their own practice matches" ON public.practice_matches;
CREATE POLICY "Users can insert their own practice matches"
    ON public.practice_matches
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can select their own practice matches" ON public.practice_matches;
CREATE POLICY "Users can select their own practice matches"
    ON public.practice_matches
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);
