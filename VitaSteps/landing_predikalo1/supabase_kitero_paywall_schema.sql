-- ============================================================================
-- VitaSteps Kitérő – Paywall, Tracking & Entitlements Schema (Idempotent)
-- Security: ADR-005 Strict Row-Level Security (service_role only)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. KITERO_EVENTS (PWA Funnel & Telemetry with is_test filtering)
CREATE TABLE IF NOT EXISTS public.kitero_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id text,
    tour_id text,
    event_type text NOT NULL,
    stop_id int,
    email text,
    is_test boolean NOT NULL DEFAULT false,
    metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kitero_events_tour_test
    ON public.kitero_events (tour_id, is_test);

CREATE INDEX IF NOT EXISTS idx_kitero_events_type
    ON public.kitero_events (event_type);

CREATE INDEX IF NOT EXISTS idx_kitero_events_session
    ON public.kitero_events (session_id);

CREATE INDEX IF NOT EXISTS idx_kitero_events_created_at
    ON public.kitero_events (created_at DESC);

-- 2. KITERO_ENTITLEMENTS (Stripe Checkout & Tour Unlock Tokens)
CREATE TABLE IF NOT EXISTS public.kitero_entitlements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL,
    tour_id text NOT NULL,
    access_token text UNIQUE,
    stripe_session_id text,
    amount_huf int NOT NULL DEFAULT 3990,
    status text NOT NULL DEFAULT 'pending',
    is_test boolean NOT NULL DEFAULT false,
    tos_accepted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kitero_entitlements_email_tour
    ON public.kitero_entitlements (email, tour_id);

CREATE INDEX IF NOT EXISTS idx_kitero_entitlements_stripe_session
    ON public.kitero_entitlements (stripe_session_id);

CREATE INDEX IF NOT EXISTS idx_kitero_entitlements_status_test
    ON public.kitero_entitlements (status, is_test);

CREATE INDEX IF NOT EXISTS idx_kitero_entitlements_created_at
    ON public.kitero_entitlements (created_at DESC);

-- 3. KITERO_USERS (PWA Accounts & Auth)
CREATE TABLE IF NOT EXISTS public.kitero_users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE NOT NULL,
    name text,
    password_hash text NOT NULL,
    tos_accepted_at timestamptz,
    is_test boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kitero_users_created_at
    ON public.kitero_users (created_at DESC);

-- ============================================================================
-- ADR-005: STRICT ROW-LEVEL SECURITY (RLS)
-- Block all direct anon/authenticated access; allow backend service_role only.
-- ============================================================================
ALTER TABLE public.kitero_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitero_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitero_users ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.kitero_events FROM anon, authenticated;
REVOKE ALL ON public.kitero_entitlements FROM anon, authenticated;
REVOKE ALL ON public.kitero_users FROM anon, authenticated;

DROP POLICY IF EXISTS "service_role_full_access_kitero_events" ON public.kitero_events;
CREATE POLICY "service_role_full_access_kitero_events"
    ON public.kitero_events
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_full_access_kitero_entitlements" ON public.kitero_entitlements;
CREATE POLICY "service_role_full_access_kitero_entitlements"
    ON public.kitero_entitlements
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_full_access_kitero_users" ON public.kitero_users;
CREATE POLICY "service_role_full_access_kitero_users"
    ON public.kitero_users
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);
