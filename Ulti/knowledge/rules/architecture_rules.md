---
type: rule
status: active
governed_by: "[[AGENTS]]"
related:
  - "[[INDEX]]"
  - "[[GUIDELINES]]"
  - "[[PROJECT_PLAN]]"
---

# Architektúrális Szabályok (Architecture Rules)

Ezek a határok nem sérthetők meg a fejlesztés során:

1. **Szerveroldali autoritás (Server-Authoritative Game State):**
   - A kliens (`ulti-webapp/src/components/`, `src/store/`) kizárólag megjelenítésért és felhasználói interakcióért felel.
   - Minden licit, aduválasztás, bemondás, lapkijátszás és pontszámítás kizárólag szerveroldalon (API route-okban) validálható a determinisztikus játékmotor segítségével.
2. **Determinisztikus Játékmotor vs. LLM:**
   - A játékszabályok, a legális lépések és a pontszámítás forrása mindig a determinisztikus TypeScript játékmotor.
   - LLM (pl. Gemini) **soha** nem hoz szabály- vagy pontozási döntést; kizárólag a motor által számolt tények emberi nyelvű magyarázatára és riportolásra használható.
3. **Kliens-oldali kézvisszatartás (Anti-Cheat):**
   - A játékosok csak a saját kezükben lévő lapokat kaphatják meg a szervertől; más játékosok lapjai és a fel nem vett talon nem szivároghat ki a kliens válaszában.
4. **Szerencsejáték-jogi korlát:**
   - P0–P2 fázisokban tilos bármilyen pénztét, pénzdíj vagy pénzre váltható token bevezetése.
5. **Single Source of Truth:**
   - A kártyák erősorrendje, licitértékek és szabálykonstansok nem duplikálhatók külön a UI-ban és a backendben; mindkettő a közös `src/lib/game/` modulból importál.
