---
id: learning-dynamic-destination-discovery
type: learning
name: Dynamic Flight Network Discovery and Deterministic Numbeo Indexing
status: active
date: 2026-11-28

source:
  type: code
  ref: app.services.planner_service

code:
  - app/services/planner_service.py
  - app/services/destination_service.py
  - app/services/numbeo_service.py
  - app/scrapers/scraper.py

related:
  - "[[ADR-013-dynamic-destination-discovery-and-anywhere-search]]"
  - "[[ADR-002-deterministic-numbeo-food-pricing]]"
  - "[[destination-matching]]"
---

# Tanulság: Dinamikus Repüléshálózati Felfedezés és Numbeo Indexálás

## Fő felfedezések és szabályok:

1. **A statikus városlisták csapdája:**
   * Ha a rendszer csak egy rögzített listát (pl. 40 város) vizsgál, az algoritmus vak marad a légitársaságok aktuális árazási anomáliáira (pl. egy 8.000 Ft-os szilveszteri repülőjegy Palermóba vagy Gdańskba sosem jelenik meg, ha a város nincs a JSON-ben).
   * **Megoldás:** A keresést a légihálózat kínálatából kell indítani (`anywhere` query), és abból szintetizálni az úti célokat.

2. **Dinamikus feloldás és GPS koordináták:**
   * Egy repülőjegy csak egy repülőtérkódot (pl. `PSA`) vagy városnevet (pl. `Pisa`) tartalmaz.
   * A klímapontszámhoz (Open-Meteo) és a távolságszámításhoz elengedhetetlen a pontos szélességi/hosszúsági fok.
   * A `resolve_or_create_destination()` mintával a koordináták valós időben lekérhetők, és a város entitás dinamikusan regisztrálásra kerül.

3. **Numbeo magyar-angol névfeloldás és közigazgatási illesztés:**
   * A Numbeo API/adatbázis és a felhasználói felület (magyar nevek) közötti eltérések (pl. *Nápoly $\leftrightarrow$ Naples*, *Krakkó $\leftrightarrow$ Krakow*, *Bécs $\leftrightarrow$ Vienna*) determinisztikus névfeloldó szótárral hidaltak át a `numbeo_service.py`-ben.
