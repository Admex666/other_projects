---
type: decision
status: accepted
date: 2026-12-17
related:
  - "[[INDEX]]"
  - "[[PROJECT_PLAN]]"
  - "[[architecture_rules]]"
  - "[[ULTI_szabalyzat]]"
---

# ADR-001: Determinisztikus Játékmotor, v01/v02 Botok, EV Elemző és RLS-biztos Adatmentés

## Kontextus
A [[PLAN_v2]] és [[PROJECT_PLAN]] megvalósítása során szükségessé vált:
1. Egy teljesen determinisztikus, szerver- és kliensoldalon is azonos Ulti játékmotor (kombinált licitek, önrablás, Piros `2×`, csendes teljesítések).
2. Gyakorláshoz és benchmarkhoz több szintű (`L1`–`L3`) és verziózott (`v01` / `v02`) AI-bot, LLM-hívás nélkül a játék közben.
3. Chess.com-stílusú meccs-értékelés és Spot EV gyakorló.
4. Biztonságos adatmentés RLS mellett (összes játékos profilstatisztikájának frissítése és gyakorló meccsek rögzítése).

## Döntések
1. **Determinisztikus motor + Vitest (`src/lib/game/`):**
   - `deck.ts`, `rules.ts`, `scoring.ts` hordozza a teljes [[ULTI_szabalyzat]] logikát (beleértve a `breakdown` tételes képletes elszámolást és az önrablós végső kört).
2. **Heurisztikus + PIMC Bot (`bot.ts`, `BotVersion = 'v01' | 'v02'`):**
   - `v01`: klasszikus alaplicit és alap heurisztika.
   - `v02`: szintfüggő licitálás (`chooseBotBidByLevel`), kártyakövetés (`analyzePlayedHistory`, `isBossCard`, `voidPlayersBySuit`), védői összjáték („kenés”, Ulti-védekezés) és `L3`-on 16-utas PIMC + `alphaBetaEndgame`.
3. **EV / GTO Elemző (`evAnalyzer.ts` + `/ev-review`):**
   - Minden lejátszott lépés értékelhető várható pontérték (EV) alapján, gyors determinisztikus/heurisztikus kiértékeléssel, így az EV grafikon és a lépéslista azonnal működik a böngészőben.
4. **Supabase RLS-biztos mentés (`00011`, `00012`):**
   - `record_game_stats(p_game_id, p_player_deltas)` `SECURITY DEFINER` RPC frissíti atomikusan mindhárom játékos `profiles` statisztikáját.
   - `practice_matches` tábla rögzíti az egyjátékos gyakorló meccsek bot-konfigurációját (`bot1_level`, `bot1_version`, `bot2_level`, `bot2_version`) és eredményét.
5. **Admin védelem (`SUPABASE_EMAIL`):**
   - `/bot-arena` és `/admin` kizárólag a szerveroldali `SUPABASE_EMAIL` környezeti változóban szereplő admin felhasználók számára érhető el (`/api/auth/is-admin`, `bot-arena/layout.tsx`).
