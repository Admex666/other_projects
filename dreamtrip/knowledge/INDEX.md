# Optivoya Knowledge Graph Index (v2.0)

Ez a fájl az Optivoya (DreamTrip) projekt navigációs térképe. Minden lényeges stratégiai irány, jelenlegi fókusz, governance szabály, aktív munkaelem, domain-fogalom, entitás, folyamat, rendszer, mérőszám, döntés, tapasztalat és operáció kis, összekapcsolt node-ként van dokumentálva.

---

## 🧭 Strategic Context (Stratégiai Réteg)
* [[PURPOSE]] — Miért létezik a projekt? Alapvető küldetés és indoklás.
* [[NORTH_STAR]] — Stratégiai (Travel Decision Engine) és Üzleti North Star (Lifestyle Business, ≥600k Ft MRR, ≤10h/hét).
* [[MISSION]] — A projekt hivatalos küldetése (természetes nyelvű igényből optimalizált, végrehajtható ajánlat).
* [[VISION]] — Hosszú távú jövőkép (End-to-End Travel Decision Engine, nem flight+hotel kereső).
* [[THESIS]] — Terméktézis, advisor human-in-the-loop workflow és validációs sorrend.
* [[TARGET_CUSTOMER]] — Célközönség és Beachhead meghatározás (B2B Travel Advisor mint belépési pont).
* [[VALUE_PROPOSITION]] — Egyedi értékajánlat (Total Time Saved / Client a teljes munkafolyamatban).
* [[BUSINESS_MODEL]] — Üzleti és monetizációs modell (Lifestyle SaaS, ≥600k Ft MRR, ≤10h/hét).
* [[PRINCIPLES]] — Alapvető stratégiai döntési elvek (Decisions over Data Dumps, Human-in-the-Loop).
* [[optivoya-strategy]] — Kanonikus összefoglaló stratégiai dokumentum (Blueprint).

---

## 📍 Current Direction (Jelenlegi Fókusz & Állapot)
* [[CURRENT_STATE]] — Jelenlegi éles állapot (M1 B2B Beta Validation fázis).
* [[OBJECTIVES]] — Aktuális célkitűzések, H1-H6 validációs hipotézisek és M1-M5 roadmap.
* [[PRIORITIES]] — Prioritási fókusz (Az Egyetlen Stratégiai Kérdés és a 8 kötelező feladat).
* [[CONSTRAINTS]] — Technikai és üzleti korlátok, non-goalok és szigorú beta scope szabály.

---

## 🏛️ Governance (Szabályrendszer & Minőségvédelem)
* [[GOVERNANCE_INDEX]] — A governance szabályok navigációs gyökere.
* [[PRODUCT_PRINCIPLES]] — Döntéstámogatási és termékelvek.
* [[DEFINITION_OF_DONE]] — A feladatok lezárásának kötelező feltételei.
* [[UX_PRINCIPLES]] — Felhasználói élmény és kognitív terhelés minimalizálása.
* [[UX_PATTERNS]] — Varázsló, lebegő kosár és döntési kártyák szabványai.
* [[DESIGN_PRINCIPLES]] — Vizuális hierarchia, prémium megjelenés és konzisztencia.
* [[DESIGN_SYSTEM]] — CSS változók, színek, tipográfia és tokenek.
* [[ANTI_AI_SLOP_POLICY]] — Anti AI Slop és autentikus dizájn/szövegezési szabályok.
* [[ENGINEERING_PRINCIPLES]] — Felelősségi körök és kódminőség.
* [[ARCHITECTURE_RULES]] — Réteghatárok és függőségi szabályok.
* [[PROJECT_GRAPH]] — AI-Native multi-gráf architektúra és navigációs modell.
* [[PERFORMANCE_STANDARDS]] — Iparági sebességi, válaszidő és skálázási sztenderdek.
* [[CODE_QUALITY]] — Modularitás és refaktorálási szabványok.
* [[TESTING]] — Integrációs, Playwright és egységtesztelési követelmények.
* [[QUALITY_GATES]] — Minőségi ellenőrzőkapuk minden módosítás előtt.
* [[REVIEW_PROTOCOL]] — Többszempontú áttekintési protokoll.

---

## 🔨 Work Items (Munkaszervezés)
* [[WORK-003-advisor-workspace-v1]] — Optivoya Advisor Workspace v1 fázisonkénti feladatlista és ellenőrző négyzetei.
* [[WORK-004-advisor-workspace-v2]] — Optivoya Advisor Workspace v2 implementációs roadmap, ResearchState és 5-fázisú UX folyamat feladatlistája.
* [[WORK-005-event-intelligence-mvp]] — Event Intelligence Engine MVP: időfüggő eseményfelderítő, hitelesítő és AHP-integrációs munkaterv.

---

## 🏛️ Entities (Entitások)
* [[trip-case]] — A B2B Advisor Workspace elsődleges ügy- és döntéstámogató aggregátuma.
* [[trip]] — Az utazás központi aggregált entitása (UnifiedTrip).
* [[destination]] — Úti cél város, éghajlati és költségadatokkal.
* [[flight]] — Retúr vagy egyirányú repülőjárat ajánlat.
* [[accommodation]] — Szálláslehetőség és ár-érték attribútumai.
* [[poi]] — Látványosság, étterem vagy programpont (Point of Interest).
* [[experience-entity]] — Kanonikus, több forrásból szintetizált és deduplikált élmény- és látványosság-modell.
* [[event]] — Dátum- és időponthoz kötött esemény entitás (koncert, fesztivál, buli, gasztro- és városi rendezvény) forráshitelesítéssel és megbízhatósági pontszámmal.

---

## 💡 Concepts (Koncepciók)
* [[unified-trip-model]] — A modulokat összefogó közös utazási adatmodell és kézfogási elv.
* [[ahp-weighting]] — Analytic Hierarchy Process (AHP) páros összehasonlító döntési mátrix (4 pillér & Level 2 koszinusz hasonlóság).
* [[promethee-ranking]] — PROMETHEE II többkritériumos preferenciarangsorolási algoritmus.
* [[guided-progressive-decision-flow]] — Vezérelt progresszív döntési folyamat és Zero Analysis-Paralysis alapelv.
* [[numbeo-cost-model]] — Hivatalos Numbeo étkezési és helyi közlekedési fogyasztói kosár modell.
* [[honest-scraping-policy]] — Transzparens hibakezelés mesterséges dummy adatok helyett.
* [[progressive-async-prefetching]] — Progresszív aszinkron előtöltés és multi-tier gyorsítótárazás.
* [[experience-graph-modeling]] — Többforrásos (OSM, Wikidata, Wiki, Google) élménygráf szintézis és modellezés.
* [[experience-vector-and-vibe-profiling]] — Bayes-i simított és robusztus Z-score Vibe Profiling célállomásokra.


---

## 🔄 Processes (Folyamatok)
* [[master-planner-wizard]] — Master Travel Planner: integrált 5-lépéses end-to-end utazástervező varázsló.
* [[destination-matching]] — Úticél-keresési és 4-pilléres (költség, klíma, biztonság, élmény) optimalizálási folyamat.
* [[flight-intelligence-workflow]] — Élő repülőjegy gyűjtés, AHP súlyozás, PROMETHEE rangsorolás és hasznos nyaralási idő.
* [[accommodation-search-workflow]] — Zárolt dátumú szálláskeresés és kényelmi szűrés.
* [[proposal-generation]] — B2B ügyfélajánlat exportálása tételes képletekkel, TripScore-ral és napi útitervvel.
* [[itinerary-optimization]] — Időkorlátos és távolságoptimalizált napi útiterv készítés tranzit javaslatokkal.
* [[experience-ingestion-pipeline]] — Célállomások élmény- és programkínálatának 6 fázisú begyűjtési és profilozási munkafolyamata.

---

## ⚙️ Systems (Rendszerek)
* [[shared-intelligence-layer]] — Az Optivoya közös, leválasztott döntési motor rétege (AHP, PROMETHEE, Kiwi, Cozycozy, TripScore, Proposal).
* [[advisor-workspace-blueprint-v2]] — Optivoya Advisor Workspace v2 Teljes Logikai Modell és Rendszerspecifikáció (Alapértelmezett).
* [[advisor-workspace-blueprint]] — Optivoya Advisor Workspace v1 Teljes Rendszer Blueprint és Műszaki Architektúra (Admin/Legacy).
* [[advisor-workspace-ux-specification]] — Advisor Workspace UX interakciós specifikáció, információsűrű felület és progresszív döntéstámogatás.
* [[advisor-budget-and-constraints]] — Hard/Soft/Avoid korlátok, komponens-költségkeretek és tanácsadói felülbírálás (Override).
* [[advisor-option-generation]] — MultiOptionEngine, 3 normalizált célprofil (Best Overall, Value, Experience) és diverzitási szabályok.
* [[advisor-research-pipeline]] — 9 tanácsadói kutatási stratégia, kombinálható ResearchScope és hibatűrő aggregáció.
* [[advisor-provenance-and-verification]] — Forrás-hitelesítés, ProviderProvenance, deep linkek és frissességi időbélyegek.
* [[advisor-security-and-multitenancy]] — Multi-tenant biztonság, RLS izoláció, szerveroldali jogosultságkezelés és Proposal megosztási tokenek.
* [[advisor-research-run-lifecycle]] — Aszinkron ResearchRun életciklus (Queued, Running, Partial, Completed) és feladattörlés.
* [[advisor-api-contract]] — REST API szerződések, Pydantic sémák, idempotencia és lapozási szabványok.
* [[advisor-proposal-versioning]] — Multi-Option ajánlatok verziózása, immutable snapshotok és kliens-biztonságos megosztás.
* [[master-planner-blueprint]] — Master Planner Teljes Rendszer Blueprint és Műszaki/Üzleti Architektúra.
* [[optivoya-v3-engineering-blueprint]] — Optivoya V3 Moduláris Engineering Blueprint (6 rétegű tervrajz, kanonikus sémák, 0 vakvágány változó-mátrix, Mermaid ábrák).
* [[fastapi-backend]] — Python FastAPI aszinkron backend szerver és REST végpontok.
* [[supabase-database]] — Supabase Cloud PostgreSQL & PostgREST telemetria és béta felhasználói adatbázis.
* [[kiwi-scraper]] — Kiwi.com GraphQL és REST járatkereső modul.
* [[cozycozy-scraper]] — Cozycozy szállásaggregációs modul.
* [[open-meteo-api]] — Open-Meteo éghajlati és időjárási adatforrás.
* [[numbeo-database]] — Helyi Numbeo megélhetési és biztonsági adatbázis.
* [[google-places-service]] — Google Places POI és értékelés szolgáltatás.
* [[trip-cart-engine]] — Kliensoldali JavaScript állapotkezelő és lebegő sáv/fiók UI.
* [[experience-intelligence-engine]] — Többforrásos élmény- és aktivitás-intelligencia alrendszer és többszintű gyorsítótár.
* [[event-intelligence-engine]] — Időfüggő esemény-intelligencia alrendszer, deduplikáció, dátumhitelesítés és AHP élményintegráció.
* [[app-hub-and-workspace-switcher]] — Alkalmazásválasztó Hub és Munkaterület-Gyorsváltó Rendszer.

---

## 📊 Metrics (Mérőszámok)
* [[flight-price]] — Teljes és egy főre jutó repülőjegy árak (HUF).
* [[daily-food-cost]] — Numbeo-alapú napi étkezési költségkeret.
* [[daily-transit-cost]] — Numbeo-alapú napi helyi közlekedési költség.
* [[accommodation-nightly-rate]] — Éjszakánkénti és teljes szállásköltség.
* [[safety-index]] — Numbeo Közbiztonsági Index (0–100 skála).
* [[promethee-phi-net]] — PROMETHEE II Net Outranking Flow relevanciaérték.
* [[effective-vacation-time]] — Helyszíni hasznos nyaralási idő (órában), menetrendi idősávok alapján.
* [[unified-trip-score]] — Harmonizált 0–100 minőségi mutató a 4 pillér összhangjára és élménydiverzitására.
* [[response-time-latency]] — Válaszidő és keresési késleltetés (ms), rétegekre és szolgáltatásokra bontva.


---

## 📜 Decisions (Döntések / ADR-ek)
* [[ADR-001-unified-trip-architecture]] — Közös UnifiedTrip architektúra konszolidálása.
* [[ADR-002-deterministic-numbeo-food-pricing]] — Becsült ételköltségek cseréje determinisztikus Numbeo képletekre.
* [[ADR-003-promethee-ii-outranking]] — PROMETHEE II alkalmazása AHP súlyozással kombinálva.
* [[ADR-004-honest-scraping-mode]] — Fiktív mock járatok eltávolítása, hibák transzparens jelzése.
* [[ADR-005-fastapi-modular-structure]] — Moduláris `app/` architektúra és V2 route-ok bevezetése.
* [[ADR-006-master-planner-wizard]] — Master Travel Planner: egybefüggő 4-lépéses folyamat.
* [[ADR-007-fastapi-router-modularization]] — FastAPI Monolit Dekompozíció és Moduláris APIRouter Architektúra.
* [[ADR-008-supabase-cloud-database]] — Supabase Cloud PostgreSQL & Telemetry Adatbázis Bevezetése.
* [[ADR-009-experience-activity-intelligence-engine]] — Az Élmény- és Aktivitás-Intelligencia Rendszer 6 fázisú architektúrája.
* [[ADR-010-dual-auth-and-app-switcher]] — Kettős Bejelentkezés, Alkalmazásválasztó Hub és Szerepkör-alapú Hozzáféréskezelés.
* [[ADR-011-event-intelligence-engine]] — Event Intelligence Engine Architektúra és Időfüggő Élményintegráció.
* [[ADR-013-dynamic-destination-discovery-and-anywhere-search]] — Dinamikus Célállomás-Felfedezés, Kiwi Anywhere Szabadkeresés és Hálózati Skálázás.



---

## 🧠 Learnings (Megfigyelések & Tanulságok)
* [[LEARNING-003-stitch-ui-design-principles]] — Stitch UI Benchmark: AI-slop tünetek felszámolása és prémium dizájn.
* [[dynamic-destination-discovery]] — Dinamikus repüléshálózati felfedezés, determinisztikus Numbeo-illesztés és koordináta-feloldás.
* [[destination-search-stability-and-cache-optimization]] — Célállomás-keresés és 4-pilléres döntési mátrix stabilizálás, rekurziómentes POI fallback és L1 negatív gyorsítótárazás.
* [[kiwi-pagination-and-tokens]] — Kiwi GraphQL keresési tokenek és lapozás sajátosságai.
* [[jinja-template-block-inheritance]] — Jinja2 szkript blokkok öröklődése a lebegő kosár rendereléséhez.
* [[mobile-viewport-overflow-fixed-bars]] — Keskeny mobilképernyők (440px) és lebegő elemek illesztése.
* [[numbeo-hungarian-city-mapping]] — Magyar ékezetes városnevek leképezése Numbeo indexekhez.


---

## 🛠️ Operations (Üzemeltetési & Használati Útmutatók)
* [[run-local-development]] — Lokális fejlesztői környezet és szerver indítása.
* [[refresh-numbeo-data]] — Numbeo megélhetési indexek frissítése.
* [[enrich-destinations]] — Úti célok éghajlati és repülési adatainak dúsítása.
* [[run-validation-tests]] — Automatizált tesztek és folyamat-ellenőrzések futtatása.
* [[export-client-proposal]] — Ügyfélajánlat generálása és PDF mentése.
* [[run-experience-pipeline]] — Többforrásos élmény-ingestion és profilozó pipeline futtatása.
