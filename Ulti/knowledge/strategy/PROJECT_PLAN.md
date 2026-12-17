---
type: strategy
status: active
derived_from: "[[PLAN_v2]]"
governed_by:
  - "[[AGENTS]]"
  - "[[GUIDELINES]]"
related:
  - "[[INDEX]]"
  - "[[APP_PLAN]]"
  - "[[ULTI_szabalyzat]]"
---

# Ulti Platform – Projektterv és Megvalósítási Ütemterv

> [!NOTE]
> Ez a dokumentum a [[PLAN_v2]] stratégiai vízióját fordítja le konkrét, a meglévő `ulti-webapp` és `supabase` alapokra épülő mérföldkövekre, technikai függőségekre és végrehajtási ütemtervre. A játékszabályok kanonikus forrása az [[ULTI_szabalyzat]], a fejlesztési szabályokat a [[GUIDELINES]] és az [[AGENTS]] rögzíti.

---

## 1. Kiindulási állapot és célarchitektúra

Jelenleg rendelkezésre áll egy működőképes Next.js 16 + Supabase prototípus (`ulti-webapp/`), amely az alapvető 3 fős játékmenetet (szoba, osztás, egyszerűsített licit, ütésvalidálás, alappontozás) már lefedi. A [[PLAN_v2]] megvalósításához ezt nem kell újraírni, hanem **modulárisan kell továbbfejleszteni** négy fő réteg mentén:

1. **Determinisztikus Játékmotor (`game-engine`):** Teljes körű [[ULTI_szabalyzat]] lefedés + Vitest tesztek + PIMC/heurisztikus AI-bot.
2. **Alkalmazás és UX (`ulti-webapp`):** Mobilbarát asztal, matchmaking, Ulti Academy, Daily Hand, Founder Dashboard (`/admin`).
3. **Adat és Analitika (`supabase`):** Játéknaplózás (`game_events`), eseményalapú analitika (`analytics_events`), ligák és klubok.
4. **AI-Agent & Growth Automatizáció:** Fejlesztői AI Ops csapat ([[AGENTS]]) + későbbi ütemezett háttér-workflow-k (heti riport, tartalomgyártás).

---

## 2. Fázisok és Ütemterv (Roadmap)

Az alábbi ütemterv 4 fő fázisra (P0.1, P0.2, P1, P2–P3) bontja a megvalósítást.

### 2.1. Vizuális ütemterv és kritikus út

```mermaid
flowchart LR
    subgraph P01["P0.1: Stabil Core & Bot (1-3. het)"]
        A1["Kanonikus szabalyok es Adatmodell"] --> A2["Determinisztikus Jatekmotor + Tesztek"]
        A2 --> A3["Heurisztikus / Monte Carlo AI Bot"]
        A2 --> A4["Online 3 fos asztal + Reconnect"]
    end

    subgraph P02["P0.2: Academy & Analitika (4-6. het)"]
        B1["Esemenynaplozas + Analytics sema"]
        B2["Ulti Academy interaktiv leckek"]
        B3["Alap Matchmaking varolista"]
        B4["Founder Dashboard alap (/admin)"]
    end

    subgraph P1["P1: Retention & Fejlodes (7-10. het)"]
        C1["Daily Hand napi feladvany"]
        C2["Parti utani elemzes (Bot + LLM)"]
        C3["Skill Profile es Heti celok"]
        C4["Kezdo liga + Barati tarsasagok"]
    end

    subgraph P23["P2-P3: Growth & Monetizacio (11+ het)"]
        D1["Klubok, Rivalries, Szezonok"]
        D2["Automatikus tartalom es Heti riport"]
        D3["Stripe: Freemium + Klub-elofizetes"]
        D4["Tovabbi kartya-jatekok (Snapszer, 66)"]
    end

    A2 --> B1
    A2 --> B2
    A4 --> B3
    B1 --> B4
    A3 --> C2
    B1 --> C1
    B1 --> C3
    C3 --> C4
    C4 --> D1
    B1 --> D2
    D1 --> D3
    A2 --> D4
```

### 2.2. Mérföldkő táblázat (Gantt-áttekintés)

| Fázis | Időtáv | Fő fókusz | Kimenet / Definition of Done | Felelős AI Ops szerep |
| :--- | :--- | :--- | :--- | :--- |
| **P0.1** | 1–3. hét | ✅ **Kész** | Teljes [[ULTI_szabalyzat]] (kombinált licitek, önrablás, csendesek, kontrák, `breakdown`), Vitest tesztek, `L1–L3` (`v01/v02`) botok, `/practice` & online asztal | `lead-developer`, `qa-validator` |
| **P0.2** | 4–6. hét | ✅ **Kész** | `analytics_events`, `game_events`, `practice_matches`, `record_game_stats` RPC, Ulti Academy (8 lecke), matchmaking, `/admin` Founder Dashboard | `fullstack-engineer`, `data-analyst` |
| **P1** | 7–10. hét | 🚧 **Folyamatban** | **Kész:** `/bot-arena` (v01/v02 + ReplayViewer), `/ev-review` (Chess.com-stílusú EV értékelő + Spot gyakorló). **Hátra:** Daily Hand, Skill Profile, heti célok, kezdő liga | `ai-optimization`, `fullstack-engineer`, `data-analyst` |
| **P2** | 11–14. hét | Growth & Közösség | Privát klubok, Rivalries, egyetemi/klubversenyek, automatikus social tartalom és heti riport | `b2b-growth`, `workflow-architect` |
| **P3** | 15+ hét | Monetizáció & Bővítés | Stripe Freemium + Klub-előfizetés, fizikai/offline esemény támogatás, új játékok (Snapszer, 66) | `decision-architect`, `fullstack-engineer` |

---

## 3. Rendszerfüggőségek és Architektúra

Az alábbi diagram mutatja, hogyan épülnek egymásra a rendszer komponensei, és hogyan válik szét a **determinisztikus játékmotor** az **AI/LLM rétegtől**.

```mermaid
flowchart TD
    UI["Next.js Webapp UI (/game, /academy, /daily, /admin)"]
    API["Next.js API Routes (Server-side validacio)"]
    ENGINE["Determinisztikus Jatekmotor (src/lib/game-engine)"]
    BOT["AI Bot & Elemzo (PIMC / Heurisztika)"]
    LLM["LLM Szovegezo (Gemini - csak magyarazas/riport)"]
    DB[("Supabase PostgreSQL + RLS + Realtime")]
    CRON["Utemezett Jobok (pg_cron / Vercel Cron)"]

    UI -->|"Licit, kijatszas, academy"| API
    UI <-->|"Eloszoba es asztal szinkron"| DB
    API -->|"Szabalyvalidacio, pontozas"| ENGINE
    API -->|"Gyakorlo lepesek"| BOT
    BOT -->|"Legalis allapotok"| ENGINE
    API -->|"Allapot + esemenyek mentese"| DB
    CRON -->|"Heti liga, riport, Daily Hand"| DB
    CRON -->|"Elemzes osszefoglalo"| LLM
    BOT -->|"Matematikai EV kulonbseg"| LLM
    LLM -->|"Magyar nyelvu visszajelzes"| UI
```

> [!IMPORTANT]
> **Kanonikus elv ([[PLAN_v2]] alapján):** A szabályok és a pontszámítás kizárólag a determinisztikus játékmotorból származnak. Az LLM soha nem dönt szabálykérdésben – csak a motor által kiszámolt tényeket magyarázza el közérthetően.

---

## 4. Adatmodell evolúció (Supabase)

A meglévő `profiles`, `rooms`, `games`, `tricks` táblák bővítése a P0.2–P2 igényekhez:

```mermaid
erDiagram
    PROFILES ||--o{ ROOMS : "hosts / joins"
    PROFILES ||--o{ ANALYTICS_EVENTS : "triggers"
    PROFILES ||--o{ SKILL_PROFILES : "has"
    PROFILES ||--o{ CLUB_MEMBERS : "belongs to"
    ROOMS ||--o{ GAMES : "contains"
    GAMES ||--o{ TRICKS : "logs"
    GAMES ||--o{ GAME_EVENTS : "records"
    CLUBS ||--o{ CLUB_MEMBERS : "has"
    DAILY_HANDS ||--o{ DAILY_ATTEMPTS : "receives"
    PROFILES ||--o{ DAILY_ATTEMPTS : "submits"

    PROFILES {
        uuid id PK
        text username
        int games_played
        int games_won
        int total_score
    }
    GAMES {
        uuid id PK
        uuid room_id FK
        text status
        jsonb state
        jsonb current_bid
        text trump_suit
    }
    GAME_EVENTS {
        uuid id PK
        uuid game_id FK
        int seq
        text event_type
        jsonb payload
    }
    ANALYTICS_EVENTS {
        uuid id PK
        uuid user_id FK
        text event_name
        jsonb properties
        timestamptz created_at
    }
    SKILL_PROFILES {
        uuid user_id PK
        int bidding_score
        int card_tracking_score
        int risk_score
        int strategy_score
    }
    DAILY_HANDS {
        uuid id PK
        date active_date
        jsonb situation
        text best_action
        text explanation
    }
```

---

## 5. Kockázatok és Ellenintézkedések

| Kockázat | Hatás | Megelőzés / Kezelés |
| :--- | :--- | :--- |
| **Ulti szabályvariánsok ütközése** | Játékosok vitatják a pontozást vagy licitálást | Az [[ULTI_szabalyzat]] házi szabályai az alapértelmezett kanonikus szabályok; minden eltérés konfigurálható flagként kezelendő. |
| **Túlbonyolított P0 scope** | Hónapokig nincs kiadható új verzió | P0.1 és P0.2 szétválasztása; először csak a tökéletes motor + bot + alap multiplayer készül el. |
| **LLM hallucináció elemzés közben** | Téves stratégiai tanács a játékosnak | A parti elemzésnél a matematikai tényeket (kézben lévő lapok, legális lépések, EV) a bot számolja, az LLM csak fogalmaz. |
| **Szerencsejáték-jogi kockázat** | Jogi akadályok | P0–P2-ben szigorúan tilos a pénztét, pénzdíj vagy pénzre váltható token. |
| **Üres várószoba (Cold Start)** | Új játékos nem talál 2 másik embert | AI-bot elleni azonnali gyakorlás + Ulti Academy + Daily Hand, így 1 játékos is azonnal kap élményt. |

---

## 6. Azonnali következő lépések

1. **Játékmotor audit (`P0.1`):** A jelenlegi `ulti-webapp/src/lib/game/` (`deck.ts`, `rules.ts`, `scoring.ts`) összevetése az [[ULTI_szabalyzat]] összes szabályával, és Vitest tesztkészlet felállítása.
2. **Tudásbázis feltöltése:** A `knowledge/facts/canonical_sources.md` és `knowledge/rules/architecture_rules.md` létrehozása az `INDEX.md` struktúrája szerint.
3. **Környezeti ellenőrzés:** A Supabase projekt kapcsolat és `.env.local` működésének validálása.
