-- Combined Supabase Migrations (00001 - 00012)
-- Generated for one-shot execution in Supabase SQL Editor

-- =============================================================================
-- FILE: 00001_init_schema.sql
-- =============================================================================
-- Supabase Migration: 00001_init_schema.sql
-- Description: Initialize the database schema for the Ulti Webapp

-- 1. Profiles Table (Users)
CREATE TABLE public.profiles (
    id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    avatar_url TEXT,
    games_played INT DEFAULT 0,
    games_won INT DEFAULT 0,
    total_score INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Row Level Security (RLS) for profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public profiles are viewable by everyone." ON public.profiles FOR SELECT USING (true);
CREATE POLICY "Users can insert their own profile." ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "Users can update own profile." ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- 2. Rooms Table
-- Stores active game rooms and their configuration/state
CREATE TYPE room_status AS ENUM ('waiting', 'playing', 'finished');

CREATE TABLE public.rooms (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    host_id UUID REFERENCES public.profiles(id) NOT NULL,
    name TEXT NOT NULL,
    is_private BOOLEAN DEFAULT false,
    password_hash TEXT, -- Null if public
    status room_status DEFAULT 'waiting' NOT NULL,
    player1_id UUID REFERENCES public.profiles(id) NOT NULL, -- The host
    player2_id UUID REFERENCES public.profiles(id),
    player3_id UUID REFERENCES public.profiles(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Row Level Security (RLS) for rooms
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rooms are viewable by everyone." ON public.rooms FOR SELECT USING (true);
-- Anyone authenticated can create a room
CREATE POLICY "Authenticated users can create rooms." ON public.rooms FOR INSERT WITH CHECK (auth.role() = 'authenticated');
-- Only host or players in the room can update it
CREATE POLICY "Players in the room can update it." ON public.rooms FOR UPDATE USING (
    auth.uid() = player1_id OR auth.uid() = player2_id OR auth.uid() = player3_id
);

-- 3. Games Table
-- Represents a single play (osztĂˇs) within a room
CREATE TYPE game_status AS ENUM ('dealing', 'bidding', 'playing', 'finished');

CREATE TABLE public.games (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    dealer_id UUID REFERENCES public.profiles(id) NOT NULL,
    active_player_id UUID REFERENCES public.profiles(id) NOT NULL,
    status game_status DEFAULT 'dealing' NOT NULL,
    
    -- Game State (JSONB for flexibility, since it updates frequently and contains array of cards)
    -- E.g. { "hands": { "player1_id": ["piros_asz", ...], ... }, "talon": ["zold_vii", "tok_also"] }
    -- We keep the hands hidden from the client via API, the database stores the truth.
    state JSONB NOT NULL DEFAULT '{}'::jsonb,
    
    -- Current Bid (VĂˇllalĂˇs)
    -- E.g. { "type": "ulti", "value": 4, "player_id": "...", "doubles": [] }
    current_bid JSONB,
    
    -- Trump suit (Adu szĂ­n: TĂ¶k, ZĂ¶ld, Piros, Makk, vagy null ha szĂ­nnĂ©lkĂĽli)
    trump_suit TEXT,
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Row Level Security (RLS) for games
-- Important: Clients shouldn't read the raw state if the hands are there!
-- Usually, we let clients read the game, but the actual hands are NOT in this state column IF we want full security,
-- OR we use a database function to strip other players' hands before returning.
-- For a hobby project, RLS can just allow players in the room to read it.
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players in the room can view the game." ON public.games FOR SELECT USING (
    EXISTS (
        SELECT 1 FROM public.rooms r 
        WHERE r.id = games.room_id AND (auth.uid() = r.player1_id OR auth.uid() = r.player2_id OR auth.uid() = r.player3_id)
    )
);
-- We might not want clients to directly update the game state, only via Edge Functions / API routes.
-- If we use next.js serverless functions (API routes) with a Service Role key, we don't need update policies here for the clients.

-- 4. Tricks Table (ĂśtĂ©sek)
-- Logs every trick played for replay and validation
CREATE TABLE public.tricks (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    game_id UUID REFERENCES public.games(id) ON DELETE CASCADE NOT NULL,
    trick_number INT NOT NULL CHECK (trick_number >= 1 AND trick_number <= 10),
    lead_player_id UUID REFERENCES public.profiles(id) NOT NULL,
    winner_player_id UUID REFERENCES public.profiles(id),
    
    -- The cards played in this trick
    -- E.g. { "player1_id": "piros_asz", "player2_id": "piros_x", ... }
    cards_played JSONB NOT NULL DEFAULT '{}'::jsonb,
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.tricks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players in the room can view tricks." ON public.tricks FOR SELECT USING (
    EXISTS (
         SELECT 1 FROM public.games g
         JOIN public.rooms r ON g.room_id = r.id
         WHERE g.id = tricks.game_id AND (auth.uid() = r.player1_id OR auth.uid() = r.player2_id OR auth.uid() = r.player3_id)
    )
);

-- Enable Realtime for specific tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.games;
ALTER PUBLICATION supabase_realtime ADD TABLE public.tricks;


-- =============================================================================
-- FILE: 00002_user_profile_trigger.sql
-- =============================================================================
-- Supabase Migration: 00002_user_profile_trigger.sql
-- CĂ©l: Automatikusan lĂ©trehozni egy sort a 'public.profiles' tĂˇblĂˇban, amint egy Ăşj felhasznĂˇlĂł regisztrĂˇl az 'auth.users' tĂˇblĂˇba.

-- 1. FĂĽggvĂ©ny lĂ©trehozĂˇsa, ami vĂ©grehajtja az insert-et
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, username)
  VALUES (
     new.id,
     COALESCE(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)) -- Ha nincs username megadva, az email elejĂ©t hasznĂˇljuk
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Trigger beĂˇllĂ­tĂˇsa, ami figyeli az auth.users tĂˇblĂˇt
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- BUGFIX a tesztelĂ©shez: Ha mĂˇr regisztrĂˇltĂˇl jĂˇtĂ©kosokat, de nincsen profiljuk, ezzel visszamenĹ‘leg beszĂşrjuk Ĺ‘ket:
INSERT INTO public.profiles (id, username)
SELECT id, COALESCE(raw_user_meta_data->>'username', split_part(email, '@', 1))
FROM auth.users
WHERE id NOT IN (SELECT id FROM public.profiles)
ON CONFLICT (id) DO NOTHING;


-- =============================================================================
-- FILE: 00003_room_short_code_and_auth_rpc.sql
-- =============================================================================
-- Supabase Migration: 00003_room_short_code_and_auth_rpc.sql
-- 1. Add short_code to rooms
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS short_code TEXT UNIQUE;

-- 2. Create RPC for resolving email by username for login
CREATE OR REPLACE FUNCTION public.get_email_by_username(p_username TEXT)
RETURNS TEXT AS $$
DECLARE
  v_email TEXT;
BEGIN
  SELECT u.email INTO v_email
  FROM auth.users u
  JOIN public.profiles p ON u.id = p.id
  WHERE p.username = p_username
  LIMIT 1;

  RETURN v_email;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- =============================================================================
-- FILE: 00004_fix_room_join_rls.sql
-- =============================================================================
-- Supabase Migration: 00004_fix_room_join_rls.sql
-- CĂ©l: LehetĹ‘vĂ© tenni, hogy a 'waiting' stĂˇtuszĂş szobĂˇkhoz Ăşj jĂˇtĂ©kos is csatlakozhasson (frissĂ­thesse a player2 vagy player3 mezĹ‘t).

-- TĂ¶rĂ¶ljĂĽk a tĂşlsĂˇgosan szigorĂş szabĂˇlyt
DROP POLICY IF EXISTS "Players in the room can update it." ON public.rooms;

-- Ăšj szabĂˇly: A szoba tagjai BĂRMIT mĂłdosĂ­thatnak, VAGY bĂˇrki csatlakozhat (mĂłdosĂ­thatja) a szobĂˇt, ha az mĂ©g 'waiting' Ăˇllapotban van.
CREATE POLICY "Players can update or join rooms" ON public.rooms FOR UPDATE USING (
    auth.uid() = player1_id OR 
    auth.uid() = player2_id OR 
    auth.uid() = player3_id OR 
    status = 'waiting'
);


-- =============================================================================
-- FILE: 00005_fix_game_rls.sql
-- =============================================================================
-- Supabase Migration: 00005_fix_game_rls.sql
-- CĂ©l: LehetĹ‘vĂ© tenni a szobagazdĂˇnak a jĂˇtĂ©k inicializĂˇlĂˇsĂˇt (INSERT) Ă©s a jĂˇtĂ©kosoknak a mĂłdosĂ­tĂˇsokat (UPDATE).

-- 1. EngedĂ©lyezzĂĽk a beszĂşrĂˇst a szobagazdĂˇnak
CREATE POLICY "Host can insert game" ON public.games FOR INSERT WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.rooms r 
        WHERE r.id = room_id AND auth.uid() = r.player1_id
    )
);

-- 2. EngedĂ©lyezzĂĽk a mĂłdosĂ­tĂˇst a jĂˇtĂ©kosoknak
CREATE POLICY "Players can update game" ON public.games FOR UPDATE USING (
    EXISTS (
        SELECT 1 FROM public.rooms r 
        WHERE r.id = games.room_id AND (
            auth.uid() = r.player1_id OR 
            auth.uid() = r.player2_id OR 
            auth.uid() = r.player3_id
        )
    )
);


-- =============================================================================
-- FILE: 00006_fix_game_rls_select.sql
-- =============================================================================
-- Supabase Migration: 00006_fix_game_rls_select.sql
-- CĂ©l: TeljeskĂ¶rĹ± RLS hozzĂˇfĂ©rĂ©s megadĂˇsa az aktĂ­v jĂˇtĂ©kosoknak, Ă©s a SELECT engedĂ©lyezĂ©se az asztal betĂ¶ltĂ©sĂ©hez, mikĂ¶zben mindenki a sajĂˇt kliensĂ©t futtatja.

-- 1. EngedĂ©lyezzĂĽk a jĂˇtĂ©k lekĂ©rdezĂ©sĂ©t (SELECT) az API Ă©s a Kliens szĂˇmĂˇra.
-- Most minden publikus jĂˇtĂ©k Ăˇllapotot megosztunk, mivel az appot elsĹ‘sorban kliens futtatja (Ă©s a hands biztonsĂˇgosan van kezelve egyelĹ‘re az inicializĂˇlĂˇskor).
DROP POLICY IF EXISTS "Players in the room can view the game." ON public.games;

CREATE POLICY "Games are viewable by everyone." ON public.games FOR SELECT USING (true);


-- =============================================================================
-- FILE: 00007_fix_game_rls_update.sql
-- =============================================================================
-- Supabase Migration: 00007_fix_game_rls_update.sql
-- CĂ©l: Az UPDATE mĹ±velet teljeskĂ¶rĹ± feloldĂˇsa a 'games' tĂˇblĂˇn, hogy a Next.js API route-ok garantĂˇltan tudjĂˇk frissĂ­teni a jĂˇtĂ©k ĂˇllapotĂˇt (Bid & Play), mivel a szerver eleve validĂˇlja a kĂ©rĂ©st az autentikĂˇciĂłs token (user.id) Ă©s a jĂˇtĂ©kszabĂˇlyok alapjĂˇn, mielĹ‘tt az adatbĂˇzishoz nyĂşlna.

DROP POLICY IF EXISTS "Players can update game" ON public.games;

-- A Next.js API Route Supabase kliense authentikĂˇltkĂ©nt (Anon + user token) hĂ­vja, adjunk UPDATE jogot az auth usereknek:
CREATE POLICY "Authenticated users can update game" ON public.games FOR UPDATE USING (auth.role() = 'authenticated');


-- =============================================================================
-- FILE: 00008_realtime_replica_identity.sql
-- =============================================================================
-- Migration 00008: Enable REPLICA IDENTITY FULL a Realtime UPDATE esemĂ©nyekhez
-- Supabase postgres_changes Realtime UPDATE-hez szĂĽksĂ©ges, hogy a kliensek megkapjĂˇk a payload.new teljes adatĂˇt.

ALTER TABLE public.games REPLICA IDENTITY FULL;
ALTER TABLE public.rooms REPLICA IDENTITY FULL;
ALTER TABLE public.tricks REPLICA IDENTITY FULL;


-- =============================================================================
-- FILE: 00009_update_game_status.sql
-- =============================================================================
-- Migration 00009: BĹ‘vĂ­tjĂĽk a game_status enumot a 'trump_selection' Ă©s 'announce' Ă©rtĂ©kekkel

ALTER TYPE game_status ADD VALUE IF NOT EXISTS 'trump_selection' AFTER 'bidding';
ALTER TYPE game_status ADD VALUE IF NOT EXISTS 'announce' AFTER 'trump_selection';


-- =============================================================================
-- FILE: 00010_p02_analytics_and_academy.sql
-- =============================================================================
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


-- =============================================================================
-- FILE: 00011_game_events_and_profile_stats.sql
-- =============================================================================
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


-- =============================================================================
-- FILE: 00012_practice_matches.sql
-- =============================================================================
-- Supabase Migration: 00012_practice_matches.sql
-- Description: Record solo practice matches including per-bot level (L1-L3) and version (v01/v02)

CREATE TABLE IF NOT EXISTS public.practice_matches (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    round_number INT DEFAULT 1 NOT NULL,
    arena_deal_id TEXT,
    bot1_name TEXT DEFAULT 'Bot BĂ©la' NOT NULL,
    bot1_level TEXT NOT NULL,
    bot1_version TEXT NOT NULL,
    bot2_name TEXT DEFAULT 'Bot KlĂˇri' NOT NULL,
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


