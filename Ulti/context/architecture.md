---
type: context
related:
  - "[[INDEX]]"
  - "[[PROJECT_PLAN]]"
  - "[[architecture_rules]]"
---

# Rendszerarchitektúra (High-Level)

Az Ulti platform a meglévő `ulti-webapp` (Next.js App Router) és `supabase` (PostgreSQL + Auth + Realtime) alapokra épül.

```text
Kliens (Next.js App Router + Zustand)
   │  REST (licit, lapkijátszás, szoba műveletek)
   ▼
Szerver (Next.js API Routes: /api/room/*, /api/game/*)
   │  Validáció és pontozás
   ▼
Determinisztikus Játékmotor (src/lib/game/)
   │  Állapotmentés
   ▼
Supabase (PostgreSQL + RLS + Realtime Broadcast)
```

- **Auth & Profilok:** Supabase Auth + `profiles` tábla.
- **Valós idejű szinkron:** Supabase Realtime a szoba- és asztalállapot frissítéséhez.
- **Tervezett bővítések (P0.1–P1):** PIMC/heurisztikus AI-bot, `game_events` és `analytics_events` naplózás, Ulti Academy és Daily Hand modulok, `/admin` Founder Dashboard.
