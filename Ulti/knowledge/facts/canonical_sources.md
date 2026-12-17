---
type: fact
status: canonical
related:
  - "[[INDEX]]"
  - "[[PROJECT_PLAN]]"
  - "[[ULTI_szabalyzat]]"
---

# Kanonikus Adatforrások (Canonical Sources)

Ez a dokumentum rögzíti a projekt egyetlen hiteles igazságforrásait (Single Source of Truth).

| Tartomány | Kanonikus forrás | Megjegyzés |
| :--- | :--- | :--- |
| **Játékszabályok (Ulti)** | `knowledge/facts/ULTI_szabalyzat.md` | Magyar Ulti Szövetség ajánlása + házi szabályok |
| **Stratégiai irány** | `knowledge/strategy/PLAN_v2.md` | Üzleti, gamification és agent-architektúra vízió |
| **Megvalósítási ütemterv** | `knowledge/strategy/PROJECT_PLAN.md` | Fázisok (P0.1–P3), függőségek és mérföldkövek |
| **Fejlesztési szabályok** | `knowledge/rules/GUIDELINES.md`, `AGENTS.md` | Kódminőség, biztonság és AI Ops munkafolyamat |
| **Adatbázis séma** | `supabase/migrations/*.sql`, `supabase/all_migrations.sql` | PostgreSQL táblák (`profiles`, `rooms`, `games`, `tricks`, `analytics_events`, `game_events`, `academy_progress`, `matchmaking_queue`, `practice_matches`), RLS, Realtime, `record_game_stats` RPC |
| **Webapp függőségek** | `ulti-webapp/package.json` | Next.js 16.2.6, React 19, Zustand 5, Supabase SSR/JS, Tailwind CSS v4, Vitest |
| **Játéklogika & AI (kód)** | `ulti-webapp/src/lib/game/` | `deck.ts`, `rules.ts`, `scoring.ts`, `bot.ts` (`L1–L3`, `v01/v02`), `benchmark.ts`, `evAnalyzer.ts`, `persistence.ts` |
| **Oktatás & Analitika** | `ulti-webapp/src/lib/academy/`, `src/lib/analytics/` | `lessons.ts` (8 interaktív lecke), `events.ts` (`trackEvent`) |
| **Admin & Auth** | `ulti-webapp/src/lib/auth/admin.ts` | `SUPABASE_EMAIL` alapú szerveroldali admin-ellenőrzés (`/bot-arena`, `/admin`) |
| **Környezeti változók** | `ulti-webapp/.env.local`, `ulti-webapp/doppler.yaml` | Doppler (`ulti / dev`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_EMAIL` |
