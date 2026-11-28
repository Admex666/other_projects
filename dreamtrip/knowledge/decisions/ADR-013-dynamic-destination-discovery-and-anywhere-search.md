---
id: ADR-013-dynamic-destination-discovery-and-anywhere-search
type: decision
name: "ADR-013: Dynamic Destination Discovery, Kiwi Anywhere Search, and Open-Network Scaling"
status: active
date: 2026-11-28

supersedes: null

related:
  - "[[ADR-001-unified-trip-architecture]]"
  - "[[ADR-002-deterministic-numbeo-food-pricing]]"
  - "[[ADR-003-promethee-ii-outranking]]"
  - "[[ADR-004-honest-scraping-mode]]"
  - "[[destination-matching]]"
  - "[[flight-intelligence-workflow]]"
---

# ADR-013: Dinamikus Célállomás-Felfedezés és Kiwi Anywhere Szabadkeresés

## 1. Context & Problémafelvetés
A Dreamtrip (Optivoya) eredeti Master Planner és Advisor architektúrája egy rögzített, 40 várost tartalmazó statikus JSON fájlra (`data/destinations.json`) támaszkodott.
Ez súlyos szűk keresztmetszeteket okozott:
1. **Mesterséges korlát:** Számtalan kiváló európai úti cél, ahová közvetlen, olcsó fapados járatok indulnak (pl. Nápoly, Bologna, Pisa, Gdańsk, Palermo, Katowice, Sevilla, stb.), teljesen láthatatlan maradt.
2. **Túlárazottság érzete:** A szilveszteri és ünnepi időszakokban az előre definiált néhány népszerű világváros jegyárai csillagászatiak voltak, miközben a teljes élő légihálózatban léteztek 8.000–35.000 Ft-os alternatívák.
3. **Merev célállomás-kezelés:** Nem volt olyan mechanizmus, amely a repülőjegy-kereső élő hálózatából (`Anywhere` keresés) automatikusan feloldja a célállomások koordinátáit, Numbeo fogyasztói kosarát és biztonsági mutatóit.

## 2. Decision (Meghozott Döntések)

### 2.1. Alapadatbázis skálázása (95 városra bővítés)
* A [data/destinations.json](file:///C:/Users/Adam/Data/other_projects/dreamtrip/data/destinations.json) törzsadatbázisát 40-ről **95 célállomásra** bővítettük, lefedve Olaszország, Spanyolország, Portugália, Lengyelország, Közép- és Észak-Európa, valamint a Balkán legfontosabb fapados repülőtereit.
* A [app/services/numbeo_service.py](file:///C:/Users/Adam/Data/other_projects/dreamtrip/app/services/numbeo_service.py)-t kibővítettük ezen városok determinisztikus Numbeo étkezési, tömegközlekedési és biztonsági mutatóival (összesen 140+ városadat).

### 2.2. Kiwi Anywhere Szabadkeresés (`search_one_way_flights(destination='anywhere')`)
* Bevezetésre került a nyílt végű célállomás-felfedezés: ha a felhasználó szabadkeresést kér (pl. Szilveszter), a Kiwi GraphQL motorja közvetlenül a kiindulási városból elérhető legolcsóbb, legjobb járatokat adja vissza (`anywhere`).

### 2.3. Dinamikus entitás-feloldás (`resolve_or_create_destination`)
* A [destination_service.py](file:///C:/Users/Adam/Data/other_projects/dreamtrip/app/services/destination_service.py)-ben megvalósítottuk a `resolve_or_create_destination()` modellt:
  * Ha a repülési ajánlatok között olyan város tűnik fel, ami még nem szerepelt az adatbázisban, a rendszer a Skypicker Locations API segítségével dinamikusan felépíti a város entitást (GPS koordináták, ország, kép, Numbeo fallback).
  * Ezzel a célállomások köre elméletileg végtelen és teljesen nyílt lett.

### 2.4. PROMETHEE II ár-súlyozási egyensúly
* Rugalmas intervallum és szabadkeresés esetén a PROMETHEE II multikritériumos döntési motor garantálja az ár priorizálását ($w_{price} \ge 0.35 - 0.40$), és a gyors előszűrő (`quick_score`) megakadályozza a túlárazott járatok előre kerülését.

## 3. Következmények & Érintett Rétegek
* **Keresési sebesség & skálázhatóság:** A szimulációs és éles járatmotor egyaránt képes az összes ismert és felfedezett desztináció párhuzamos rangsorolására (< 1 másodperc szimulált és gyorsított API futás mellett).
* **Adatkonzisztencia:** A dinamikusan feloldott városok is megkapják a Numbeo költségindexet és az Open-Meteo éghajlati pontszámot.
