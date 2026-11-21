---
type: venture_question_graph
venture: PersonalBeauty
status: mapped_prompt_01
date: 2026-11-21
opportunity_doc: "[[02-Ventures/PersonalBeauty/00-Opportunity]]"
assumptions_doc: "[[02-Ventures/PersonalBeauty/02-Assumptions]]"
master_graph: "[[00-System/Question-Graph]]"
---

# PersonalBeauty — Alkalmazott Hierarchikus Kérdésgráf (Q-001 – Q-035)

Ez a kérdésgráf a Prompt 01 elemzéséből született, 8 fő ágra és 35 konkrét kutatási kérdésre bontva.

---

## 1. Vizuális Struktúra (Mermaid)

```mermaid
graph TD
    Q001["Q-001: Érdemes a PersonalBeauty-ből skálázható venture-t építeni?"]

    B1["1. Ügyfél & Probléma<br/>(Q-002 – Q-007)"]
    B2["2. Piac & Méret<br/>(Q-008 – Q-011)"]
    B3["3. Verseny & Moat<br/>(Q-012 – Q-014)"]
    B4["4. Termék & Adat<br/>(Q-015 – Q-019)"]
    B5["5. Üzleti Modell & Unit Econ<br/>(Q-020 – Q-024)"]
    B6["6. GTM, CAC & Retention<br/>(Q-025 – Q-028)"]
    B7["7. Partnerek & Marketplace<br/>(Q-029 – Q-031)"]
    B8["8. Jogi, GDPR & Execution<br/>(Q-032 – Q-035)"]

    Q001 --> B1
    Q001 --> B2
    Q001 --> B3
    Q001 --> B4
    Q001 --> B5
    Q001 --> B6
    Q001 --> B7
    Q001 --> B8

    %% Fő függőségek
    B1 --> B5
    B2 --> B5
    B3 --> B6
    B4 --> B6
    B6 --> B5
    B7 --> B5
    B4 --> B8

    %% Kritikus döntési kapuk
    B1 -.->|Ha nincs 30/90 napos retention vagy WTP| GATE1["STOP / PIVOT (Nincs visszatérő igény)"]
    B5 -.->|Ha CAC > LTV a 10% jutalék és 5% sub mellett| GATE2["STOP / PIVOT (Fenntarthatatlan gazdaság)"]
    B8 -.->|Ha GDPR/MDR túl költséges a fotó/klinikához| GATE3["PIVOT (Fotó & klinika elhagyása MVP-ből)"]
```

---

## 2. A 8 Kutatási Ág és Kérdéskatalógus

### 1. Customer & Problem Validation → [[02-Ventures/PersonalBeauty/Research/Customer]]
* **Q-002:** Van-e elég súlyos, valós skincare döntési probléma? *(Kritikus)*
* **Q-003:** Melyik szegmensnél a legerősebb a fájdalom és a havi költés (ICP)?
* **Q-004:** Hogyan oldják meg jelenleg a problémát (Krémmánia, TikTok, barátok, webshopok)?
* **Q-005:** Visszatérnek-e a felhasználók rendszeresen (30/90 nap)? *(Kritikus)*
* **Q-006:** Hajlandóak-e fizetni a prémium funkciókért? *(Kritikus)*
* **Q-007:** Elfogadható-e a 2 990 Ft/hó ár?

### 2. Market Attractiveness → [[02-Ventures/PersonalBeauty/Research/Market]]
* **Q-008:** Mekkora a magyar címezhető piac (TAM/SAM/SOM)?
* **Q-009:** Mennyire vonzó a magyar online skincare e-commerce piac?
* **Q-010:** Skálázható-e a modell a CEE régióba?
* **Q-011:** Növekszik-e és strukturálisan vonzó-e a piac?

### 3. Competition & Differentiation → [[02-Ventures/PersonalBeauty/Research/Competition]]
* **Q-012:** Milyen alternatívák oldják meg ma ugyanezt (hazai és globális)?
* **Q-013:** Valóban érdemben megkülönböztethető-e a PersonalBeauty? *(Kritikus)*
* **Q-014:** Megvédhető-e a differenciáció (Moat) a nagy retailerekkel szemben?

### 4. Product, Technology & Data → [[02-Ventures/PersonalBeauty/Research/Execution]]
* **Q-015:** Generálható-e hasznos bőrprofil alacsony súrlódással?
* **Q-016:** Felépíthető-e megbízható termék- és összetevő-adatbázis? *(Kritikus)*
* **Q-017:** Ad-e a fotóelemzés akkora többletértéket, ami megéri a technikai/jogi kockázatot?
* **Q-018:** Javítja-e a rutinoptimalizálás a tényleges kitartást/eredményt?
* **Q-019:** Mi a legkisebb életképes termék (MVP)? *(Kritikus)*

### 5. Business Model & Unit Economics → [[02-Ventures/PersonalBeauty/Research/Business-Model]] & [[02-Ventures/PersonalBeauty/Research/Financial]]
* **Q-020:** Mely bevételi források életképesek valójában? *(Kritikus)*
* **Q-021:** Eltartja-e a ~10%-os jutalék a változó költségeket és a CAC-ot? *(Kritikus)*
* **Q-022:** Megfér-e egymás mellett a független tanácsadás és a jutalékos eladás? *(Kritikus)*
* **Q-023:** Milyen LTV/CAC arány érhető el reálisan? *(Kritikus)*
* **Q-024:** Fizetnek-e a klinikák minősített leadekért / foglalásokért?

### 6. Go-to-Market & Growth → [[02-Ventures/PersonalBeauty/Research/Business-Model]]
* **Q-025:** Megszerezhetők-e a felhasználók megfizethető CAC mellett? *(Kritikus)*
* **Q-026:** Mely akvizíciós csatornák a leghatékonyabbak?
* **Q-027:** Elérhető-e egészséges 30/90 napos kohorsz retention? *(Kritikus)*
* **Q-028:** Csökkenti-e a közösségi megosztás / referral érdemben a CAC-ot?

### 7. Partnerships & Marketplace → [[02-Ventures/PersonalBeauty/Research/Business-Model]]
* **Q-029:** Csatlakoznak-e a partner webshopok és klinikák?
* **Q-030:** Biztosítható-e versenyképes közös kosár, szállítás és visszáru élmény?
* **Q-031:** Elérhető-e elegendő marketplace likviditás?

### 8. Regulation & Execution → [[02-Ventures/PersonalBeauty/Research/Execution]]
* **Q-032:** Működtethető-e az adat- és AI-kezelés jogszerűen (GDPR, EU AI Act)? *(Kritikus)*
* **Q-033:** Hoz-e a klinikai funkció aránytalan jogi/felelősségi kockázatot?
* **Q-034:** Rendelkezik-e az alapítói csapat a szükséges képességekkel és iparági kapcsolatokkal?
* **Q-035:** Megvalósítható-e a fejlesztés a rendelkezésre álló tőkéből? *(Kritikus)*
