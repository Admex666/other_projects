---
id: optivoya-v3-engineering-blueprint
type: system
name: "Optivoya V3 Moduláris Engineering Blueprint (Nulláról Összerakható Tervrajz)"
status: approved_draft
created_at: 2026-12-10
updated_at: 2026-12-10
related:
  - "[[master-planner-blueprint]]"
  - "[[shared-intelligence-layer]]"
  - "[[unified-trip-model]]"
  - "[[ADR-004-honest-scraping-mode]]"
  - "[[ADR-011-event-intelligence-engine]]"
  - "[[event-intelligence-engine]]"
  - "[[experience-intelligence-engine]]"
  - "[[numbeo-cost-model]]"
  - "[[promethee-ranking]]"
  - "[[ahp-weighting]]"
  - "[[DESIGN_SYSTEM]]"
  - "[[DESIGN_PRINCIPLES]]"
---

# Optivoya V3 Moduláris Engineering Blueprint

Ez a dokumentum az Optivoya új generációs, **ajtótól-ajtóig (felszállástól hazatérésig)** tervező utazási döntési motorjának 6 rétegű mérnöki tervrajza.

> **Alapelvek:**
> 1. **Nincs vakvágány változó** — minden bekért mezőnek pontos helye és képlete van.
> 2. **Teljes levezethetőség & ADR-004** — minden becsült érték (taxi, reptéri busz = `vonaljegy × 3`, étkezések, poggyász, ártrend) egzakt képlettel van levezetve és `[Valós ár]` / `[Becsült]` címkével jelenik meg.
> 3. **Shared Intelligence Layer** — nincs párhuzamos V3 API-sziget; az új motorok az `app/services/` alá kerülnek a meglévő `/api/v2/` és `/planner` végpontok alá, hogy a B2B Advisor és a Master Planner közösen használja őket.

---

## 1. Réteg: Bounded Contexts & C4 Architektúra (Felelősségi Határok)

A rendszert **5 független, egyirányú adatfolyamot alkotó Domain Modul** alkotja a `Shared Intelligence Layer` (`app/services/`) részeként:

1. **Preference Domain (`PreferenceProfile`)**: Szabad súlyok ($s_i \ge 0 \to 100\%$), aszimmetrikus klímakomfort, lépcsős átszállás-küszöb, WTP küszöb-kalibráció (`WTP_óra`, `WTP_km`), és hard constraintek.
2. **Supply / Connector Domain (`SupplyAdapters`)**: Külső források (`Kiwi curl_cffi`, `Cozycozy`, `Open-Meteo`, `Numbeo`, `Eventbrite`, `Resident Advisor`, `GetYourGuide 24h cache`, `GoogleMapsConnector 2-tier Playwright + 7d cache`, `Airports/OSM`) egységes adapterek mögött, `ADR-004` őszinteségi szabállyal. A `GoogleMapsConnector` a `/api/destinations/{id}/activities` végponton (`include_google_maps=True` fallback ha `< 12` POI) és a `DeepPool DayPlanner`-ben is biztosítja a valós `category`, `address`, `hours_status` és opcionális Top-N heti `opening_hours` adatokat (`data/google_maps_poi_cache.json`, 7 napos TTL).
3. **Scoring & Ranking Domain (`DecisionEngine` — Tiszta PROMETHEE II)**: Kétlépcsős előszűréssel (Two-Stage Pruning: először olcsó/gyors szűrés a Top 8–10 városra, majd mély szállás + élő esemény lekérdezés). A nyers fizikai értékek versenyeznek a normalizált súlyokkal, a WTP *kizárólag* a PROMETHEE `p` küszöböket kalibrálja (nincs kettős büntetés!).
4. **Door-to-Door Logistics & DayPlanner (`LogisticsEngine`)**: Valós reptér-koordinátás transzfer (időpont-függő `Taxi` vs. `vonaljegy × 3` tömegközlekedés), opcionális poggyászkalkuláció (külön figyelve a kombinált légitársaságokra), zárolt szállás-éjszakák, és mély poolból (`Evergreen POI` + `Live Events`) felépített, napokra bontott ütemterv étkezésekkel.
5. **Ledger & Dependency Cascade (`TripLedger`)**: Tételes, levezetett költségkönyvelés (`[Valós ár]` vs. `[Becsült]`) és automatikus kaszkád-érvénytelenítés (járatcsere $\implies$ transzfer + szállás éjszakák + napi terv automatikus újraszámolása).

```mermaid
flowchart TB
    UI["Frontend Workspace\n(3-Step Progressive UI + URL State)"] --> API["Meglévő FastAPI Routerek\n(/api/v2/ & /api/planner/)"]

    subgraph CORE["Shared Intelligence Layer (app/services/)"]
        PREF["1. PreferenceProfile\n(Szabad súlyok, Komfortzónák, WTP->p)"]
        PRUNE["2a. Stage 1 Fast Pruning\n(40+ város -> Top 8-10 jelölt)"]
        RANK["2b. Stage 2 PROMETHEE II\n(Deep Enrichment + WinterAdj)"]
        LOGI["3. DoorToDoorLogistics\n(Reptér Transzfer + Éjszakai Taxi + Poggyász)"]
        DAYP["4. DeepPool DayPlanner\n(Evergreen POI + Live Events + Numbeo Étkezés)"]
        LEDG["5. TripLedger & Cascade\n(Levezetett Árak + Függőségi Kaszkád)"]
    end

    API --> PREF
    PREF --> PRUNE
    PRUNE --> RANK
    RANK --> LOGI
    LOGI --> DAYP
    DAYP --> LEDG

    subgraph ADAPTERS["Supply Adapters & Multi-Tier Cache"]
        KIWI["Kiwi GraphQL curl_cffi\n(30m Cache)"]
        STAY["Cozycozy Scraper\n(Top 10 / 30m Cache)"]
        CLIM["Open-Meteo API\n(Historical Climate)"]
        NUMB["Numbeo Service\n(Étel, Jegy, Taxi, Biztonság)"]
        EVNT["EventIntelligence\n(Eventbrite, RA, GYG 24h Cache)"]
        GEO["Geo & Airport DB\n(OSM / Repterek lat-lon)"]
    end

    PRUNE <--> CLIM
    PRUNE <--> NUMB
    PRUNE <--> KIWI
    RANK <--> STAY
    RANK <--> EVNT
    LOGI <--> GEO
    LOGI <--> NUMB
    DAYP <--> EVNT
    DAYP <--> GEO
```

---

## 2. Réteg: Schema-First Kanonikus Adat-szerződések

Minden modul ugyanazt a két központi Pydantic v2 szerződést használja (és a frontend JS tükre ugyanazokat a mezőneveket kapja):

### A) Bemeneti Szerződés (`TripSpecification`)
```json
{
  "origin": "Budapest (BUD)",
  "date_window": { "mode": "interval", "out_from": "2026-12-28", "out_to": "2026-12-29", "in_from": "2027-01-02", "in_to": "2027-01-03", "min_stay": 4, "max_stay": 6 },
  "travelers": { "adults": 2, "children": 0, "cabin_bags": 2 },
  "weights_raw": { "cost": 100, "weather": 60, "experience": 80, "comfort": 40 },
  "comfort_curves": {
    "target_temp_c": 18.0,
    "sigma_cold": 4.5,
    "sigma_hot": 7.5,
    "max_stops": 1,
    "layover_penalty_equiv_huf": 20000
  },
  "wtp_thresholds": {
    "huf_per_hour_saved": 8000,
    "huf_per_km_center_night": 4000
  },
  "hard_constraints": {
    "direct_only": false,
    "max_budget_per_person_huf": 220000,
    "out_time_min": "06:00",
    "out_time_max": "14:00",
    "in_time_min": "12:00",
    "in_time_max": "23:59",
    "hotel_min_rating": 7.5,
    "hotel_min_stars": 3
  },
  "logistics_preferences": {
    "day_start": "09:00",
    "day_end": "20:30",
    "lunch_window": "13:00-14:00",
    "dinner_window": "19:30-21:00",
    "max_walking_minutes": 30,
    "prefer_public_transit": true
  },
  "vibe_focus": ["warm_winter", "gastronomy", "nightlife"]
}
```

### B) Kimeneti Szerződés (`DoorToDoorTripPlan`)
- **`destination`**: `city`, `country`, `match_pct`, `winter_appeal`, `winter_badge`, `reasons[]`.
- **`flight`**: `out_leg` (`airline`, `dep_airport`, `arr_airport`, `dep_time`, `arr_time`, `stops`), `in_leg`, `base_price_huf`, `estimated_baggage_huf` (levezetéssel!), `price_prediction` (`is_estimated=true`).
- **`transfers`**: `outbound_transfer` és `inbound_transfer` (`airport_code`, `distance_km`, `mode` = `transit | forced_night_taxi | taxi`, `transit_time_min`, `cost_huf`, `formula_explanation`, `is_estimated=true`).
- **`accommodation`**: `name`, `nights`, `total_price_huf`, `distance_to_center_km`, `rating`.
- **`itinerary_days[]`**: 1. naptól (felszállás $\to$ reptéri transzfer $\to$ check-in $\to$ vacsora) az utolsó napig (check-out $\to$ transzfer $\to$ hazarepülés), minden POI-nál explicit `opening_hours_status` (`verified` vs `[Ellenőrizetlen nyitvatartás]`) és minden étkezésnél explicit Numbeo levezetés (`[Becsült]`).
- **`ledger`**: tételes költségkönyvelés `[Valós ár]` / `[Becsült]` jelöléssel (`total_huf`, `per_person_huf`).

---

## 3. Réteg: Input → Transform → Output Nyomkövetési Mátrix (Zero Dead-Ends)

| Bemeneti Változó | Hol adjuk meg? | Melyik Modul Dolgozza Fel? | Pontos Képlet / Szabály | Kimeneti Hatás |
| :--- | :--- | :--- | :--- | :--- |
| `weights_raw.*` | Step 1 | `PreferenceProfile` | $w_i = s_i / \sum s_j$ (szabad arányos normalizálás) | Minden PROMETHEE II súlyvektor |
| `target_temp_c`, `sigma_*` | Step 1 | `DecisionEngine` | Aszimmetrikus Gaussian + `ColdPenalty(T)` | `s_weather` és téli büntetés |
| `wtp_thresholds.*` | Step 1 (fiók) | `DecisionEngine` (PROMETHEE II) | Csak a `p` dominancia-küszöböt kalibrálja (nincs ár-módosítás!) | Tiszta PROMETHEE II kényelem vs ár |
| `out_arr_airport`, `dep_time` | Kiwi Adapter | `DoorToDoorLogistics` | `dist(airport, hotel)` + időpont-függő `Taxi` vagy `jegy×3` | Ajtótól-ajtóig idő & transzfer Ft |
| `cabin_bags`, `is_mixed_airline` | Step 1 + Kiwi | `DoorToDoorLogistics` | `cabin_bags × legs_with_separate_carrier × bag_fee_est` | Poggyász felár (`[Becsült]`) |
| `direct_only`, `max_budget` | Step 1 | `Stage 1 & Stage 2` | Szigorú szűrés már a városlistánál | Kizárja a nem megfelelő városokat |
| `out_time_min/max`, `in_time_min/max` | Step 1/3 (fiók) | `FlightFilter` | `dep_hour in [min, max]` (nincs fallback) | Hard constraint járatlista |
| `hotel_min_stars`, `rating`, `breakfast` | Step 1/3 | `StayService` | Szálláslista szűrése és zárolt éjszakák | `selectedStay` |
| `logistics_preferences.*` | Step 1 (fiók) | `DeepPool DayPlanner` | `day_start/end`, `lunch/dinner_window`, `max_walking_minutes` | Napi időbeosztás & étkezési slotok |

---

## 4. Réteg: Eseménysorrend & Dependency Cascade (Sequence Diagram)

```mermaid
sequenceDiagram
    autonumber
    actor U as Felhasználó
    participant UI as Workspace UI (URL State)
    participant API as FastAPI (/api/v2/ & /planner)
    participant S1 as Stage 1 Fast Pruning
    participant S2 as Stage 2 Deep + PROMETHEE II
    participant LOG as DoorToDoor & DayPlanner

    U->>UI: TripSpecification megadása (Szabad súlyok + Komfort + Korlátok)
    UI->>API: POST /api/planner/init-destinations
    API->>S1: 40+ város gyors előszűrése (Open-Meteo + Numbeo + Kiwi alapár + Téli profil)
    S1-->>API: Top 8-10 jelölt város (< 2 mp)
    API->>S2: Mély lekérdezés CSAK a Top 8-10 városra (Cozycozy + Eventbrite/RA/GYG 24h cache)
    alt Külső forrás HTTP 403 / Timeout (ADR-004)
        S2-->>API: Üres lista [] + figyelmeztetés (0 kamu adat!)
    end
    API-->>UI: Top városok ("Miért pont ez?" + Téli jelvény + Szezonális ár)

    U->>UI: Város kiválasztása -> Járat + Szállás összerakó
    UI->>API: POST /api/planner/search-flights + Logistics
    API->>LOG: Járatok + Valós reptér-hotel transzfer + Éjszakai taxi szabály + Poggyász becslés
    LOG-->>UI: Top 3 Járat (PROMETHEE II) + Transzfer bontás + Ártrend [Becsült]

    Note over UI,LOG: Dependency Cascade: Ha a felhasználó járatot cserél -> Transzfer + Hotel éjszakák + DayPlanner + Ledger automatikusan újraszámolódik!

    U->>UI: Járat + Szállás + Programok véglegesítése
    UI->>API: POST /api/destinations/{id}/itinerary
    API->>LOG: DeepPool (Evergreen POI + Live Events + Numbeo étkezés)
    LOG-->>UI: Napi útiterv (Felszállástól Hazatérésig) + TripLedger + URL snapshot
```

---

## 5. Réteg: Nemlineáris Matematika & Explicit Képlet-levezetések (Minden Becsült Tételhez)

### 1. Aszimmetrikus Klíma Komfort-görbe + `ColdPenalty(T)`
A melegebb idő ($\sigma_{\text{hot}} = 7.5$) lassabban veszít hasznosságot, mint a hidegebb ($\sigma_{\text{cold}} = 4.5$):
$$\sigma(T) = \begin{cases} 4.5 & \text{ha } T < T_{\text{cél}} \\ 7.5 & \text{ha } T \ge T_{\text{cél}} \end{cases}, \qquad \text{ColdPenalty}(T) = \begin{cases} 1.0 & \text{ha } T \ge 8^\circ\text{C} \\ \max(0.35,\; 1.0 - 0.065 \cdot (8 - T)) & \text{ha } T < 8^\circ\text{C} \end{cases}$$
$$s_{\text{weather}}(T) = \exp\left(-\frac{(T - T_{\text{cél}})^2}{2 \cdot \sigma(T)^2}\right) \times \text{ColdPenalty}(T)$$

### 2. Tiszta PROMETHEE II (Kettős Büntetés Nélkül)
- A járatoknál és szállásoknál **a nyers fizikai kritériumok** (`total_price_huf`, `total_duration_huf`, `stops`, `stay_diff`, `dep_diff`, `center_dist_km`) versenyeznek a `weights_raw`-ból normalizált súlyokkal ($w_i = s_i / \sum s_j$).
- A `wtp_thresholds` **NEM adódik hozzá az árhoz**, hanem a PROMETHEE II Type 5 dominancia-küszöbét (`p`) állítja be: pl. ha egy járat 1 órával gyorsabb, de drágább, akkor a megtakarítási küszöb `p_price` arányosan igazodik a `wtp.huf_per_hour_saved` értékhez.

### 3. Reptéri Transzfer — Időpont-függő Levezetés (`[Becsült]`)
Minden reptér (`WAW`, `WMI`, `BGY`, `MXP`, `PFO`, `BCN` stb.) valós `lat/lon` koordinátájából és a hotel/központ távolságából ($d_{\text{km}}$):
- **Éjszakai / Kora reggeli szabály:** Ha az érkezés `> 22:30` vagy a hazaindulás `< 07:00`, a tömegközlekedés korlátozott/nincs $\implies$ a rendszer automatikusan **`forced_night_taxi`** módot választ és jelzi a felhasználónak!
- **Tömegközlekedés (`[Becsült]`):**
  - Idő: `transit_time_min = 12 + (d_km / 35.0) * 60` *(várakozás + gyorsvasút/expressz busz átlagsebesség)*
  - Ár levezetése: `transit_cost_huf = (Numbeo.transport_ticket_eur * 3.0) * eur_huf_rate` *(a reptéri zónajegy / expressz busz jellemzően ~3× a városi sima vonaljegynek)*
- **Taxi (`[Becsült]`):**
  - Idő: `taxi_time_min = 8 + (d_km / 42.0) * 60`
  - Ár levezetése: `taxi_cost_huf = (Numbeo.taxi_start_eur + d_km * Numbeo.taxi_per_km_eur) * eur_huf_rate` *(ha város-specifikus Numbeo taxi díj hiányzik, régiós fallback + `[Becsült: régiós taxi tarifa]` címke)*

### 4. Poggyász & Étkezési Költségek Levezetése (`[Becsült]`)
- **Kabinbőrönd / Poggyász (`nights >= 3`):** Ha a felhasználó `cabin_bags > 0`-t kér, fapados járatonként becsült irányár (`~8 500 Ft / irány / táska`, kombinált légitársaságnál pl. `Wizz + Ryanair` külön-külön számolva, `[Becsült]`).
- **Napi étkezések a DayPlannerben (Numbeo-ból levezetve):**
  - Reggeli: `0 Ft` ha `breakfast == true` a hotelben, különben `Numbeo.coffee * 2.5 * eur_huf_rate` (`[Becsült]`).
  - Ebéd slot: `Numbeo.meal_inexpensive * eur_huf_rate` (`[Becsült]`).
  - Vacsora slot: `Numbeo.meal_midrange * eur_huf_rate` (`[Becsült]`).
- **POI Nyitvatartás (`ADR-004` + 2-Tier `GoogleMapsConnector`):** A `GoogleMapsConnector` kétlépcsős Playwright kinyeréssel dolgozik (Tier 1: feed-szintű `category`, `address`, `hours_status` pl. `Open · Closes 8 pm`; Tier 2: opcionális Top-N részletes kattintás a heti `opening_hours` táblázathoz; 7 napos memória + lemez cache `data/google_maps_poi_cache.json`). A `DeepPoolDayPlannerService` a `/api/destinations/{id}/activities` végponton keresztül érkező POI-knál explicit `[<hours_status>]` (ha van `hours_status`) vagy `[Nyitva / Ellenőrzött]` (ha van `opening_hours`) címkét ad; ha mindkettő hiányzik, tilos tippelni $\implies$ **`[Ellenőrizetlen nyitvatartás]`** címke jelenik meg.

---

## 6. Réteg: „Walking Skeleton” — Összerakási Fázisok (4 Fázis)

A fejlesztést **4 tiszta, önállóan tesztelhető fázisra** bontjuk (minden fázis végén `pytest` + `qa-validator` kapuval):

1. **Fázis 1 — Kanonikus Sémák, Szabad Súlyok & Nemlineáris Matek**
   - `TripSpecification` + `DoorToDoorTripPlan` sémák (`app/models/trip_v3.py`), szabad súly normalizáció ($s_i / \sum s_j$), aszimmetrikus klímagörbe + `ColdPenalty(T)`, WTP $\to$ PROMETHEE `p` kalibráció, és **Two-Stage Pruning** a `destination_matching_service.py`-ban.
2. **Fázis 2 — `DoorToDoorLogistics` (Valós Repterek + Numbeo Taxi/Jegy×3 + Poggyász)**
   - Fő európai repterek `lat/lon` táblája (`data/airports.json`), `numbeo_service.py` bővítése `taxi_start` és `taxi_per_km` adatokkal, éjszakai/kora reggeli taxi szabály (`<07:00` / `>22:30`), `vonaljegy × 3` tömegközlekedés és kombinált poggyász-becslés.
3. **Fázis 3 — `DeepPool DayPlanner` & `TripLedger` („Felszállástól Hazatérésig”)**
   - Az `Evergreen POI` + `EventIntelligence` + `logistics_preferences` (`day_start`, `lunch_window`, `max_walking_minutes`) + `Numbeo` étkezések összefűzése napokra bontott ütemtervbe, `[Ellenőrizetlen nyitvatartás]` / `[Becsült]` / `[Valós ár]` jelölésekkel és Dependency Cascade-dal.
4. **Fázis 4 — Progresszív UI Élesítése (`/planner-v3`)**
   - A 3-lépéses progresszív UI (`templates/planner/planner_v3.html` + `static/js/planner/planner_v3.js`) bekötése a meglévő `/api/v2/` és `/api/planner/` végpontokra (szabad súlyokkal, nemlineáris komforttal, transzfer bontással, napi túra idővonallal és URL állapottal).

### Design System & Dark Mode
- A V3 Progresszív UI (`templates/planner/planner_v3.html`) szigorúan örökli a központi `static/css/theme.css` szemantikus változóit (`Deep Nordic Forest Pine` `#003710` / `#9dd49d` + `Chartreuse` `#a7f540`), a 3-szintű tipográfiát (`Plus Jakarta Sans` headline, `Inter` body, `JetBrains Mono` árak és időpontok), valamint a `static/js/theme.js` (`window.toggleTheme()`) által vezérelt `[data-theme="light" | "dark"]` témaváltást a `.theme-toggle-btn` gombon keresztül.
- Tilos hardkódolt kék vagy világos háttérszínek használata; minden kártya, input, badge és a sticky `TripLedger` a `theme.css` felület-hierarchiájára (`--bg-base`, `--bg-surface`, `--bg-surface-subtle`, `--bg-surface-elevated`) támaszkodik (lásd `[[DESIGN_SYSTEM]]`, `[[DESIGN_PRINCIPLES]]`).
