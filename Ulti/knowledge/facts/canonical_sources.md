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
| **Adatbázis séma** | `supabase/migrations/*.sql` | PostgreSQL táblák (`profiles`, `rooms`, `games`, `tricks`), RLS, Realtime |
| **Webapp függőségek** | `ulti-webapp/package.json` | Next.js 16.2.6, React 19, Zustand 5, Supabase SSR/JS, Tailwind CSS v4 |
| **Játéklogika (kód)** | `ulti-webapp/src/lib/game/` | `deck.ts`, `rules.ts`, `scoring.ts` (szerveroldali validáció API route-okból) |
| **Környezeti változók** | `ulti-webapp/.env.local`, `ulti-webapp/doppler.yaml` | Soha nem kommitolandó titkos kulcsok |
