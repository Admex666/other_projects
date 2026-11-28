# WORK-006: Szilveszteri Tervező & Event Itinerary Roadmap

> **Fókusz:** Szilveszter 2026/2027 utazástervezés és megvalósíthatóság  
> **Státusz:** IN_PROGRESS  
> **Kapcsolódó ADR:** `[[ADR-011-event-intelligence-engine]]`, `[[ADR-013-dynamic-destination-discovery-and-anywhere-search]]`

---

## Fázisok és Feladatok Állapota:

### ✅ 1. Fázis: Repülőjegy-keresés & Úti cél Skálázás (LEZÁRVA)
- [x] A rögzített 40 város korlátjának feloldása, alapadatbázis bővítése 95 európai kulcsvárosra (`destinations.json`).
- [x] Determinisztikus Numbeo fogyasztói kosár és biztonsági indexek hozzáadása az új célpontokhoz (`numbeo_service.py`).
- [x] Kiwi `anywhere` szabadkeresési képesség beépítése és tesztelése.
- [x] Dinamikus célállomás-regisztráló függvény (`resolve_or_create_destination`) megvalósítása.
- [x] Repülőjegy-árak és PROMETHEE II rangsorolási súlyok kalibrálása (túlárazás megelőzése).
- [x] ADR-013 és kapcsolódó tanulságok dokumentálása a `knowledge/` struktúrában.

---

### ⏳ 2. Fázis: Programtervező & Szilveszteri Specialitások (KÖVETKEZŐ LÉPÉS)
- [ ] **Event Intelligence összekötése az Útitervvel:** Az `EventIntelligenceService` élő eseményeinek (bulik, koncertek, rendezvények) közvetlen beemelése a napi programok közé (`itinerary_service.py`).
- [ ] **Szilveszter Éjszakai Flow:**
  - December 31. este: Ünnepi vacsora / gasztronómia $\rightarrow$ éjféli központi helyszín / tűzijáték $\rightarrow$ party/klub.
  - Éjszakai hazajutás és logisztika modellezése (éjszakai járatok, távolság a szállástól).
- [ ] **Ünnepi nyitvatartások és Január 1. pihenőnap:**
  - Dec. 31. délutáni zárások és Jan. 1. zárvatartások kezelése (helyettük parkok, panorámapontok, fürdők javaslata).

---

### ⏳ 3. Fázis: Konkrét Szilveszter Keresés & Validáció
- [ ] Éles szilveszteri keresés futtatása Budapestről a top úticélokra.
- [ ] Végleges ajánlatcsomag generálása (járat + szállás + tételes szilveszteri programterv).
