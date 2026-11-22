---
type: execution_blueprint
venture: PersonalBeauty
title: PersonalBeauty Master One-Pager, Döntési Fa & 14 Napos Kísérleti Checklist
date: 2026-11-22
version: 1.0
status: active_sprint_0
target_market: "Tudatos magyar bőrápolók (25–45 nők, 15 000+ Ft/hó skincare költés)"
decision_ref: "[[02-Ventures/PersonalBeauty/05-Executive-Decision]]"
validation_plan_ref: "[[02-Ventures/PersonalBeauty/06-Validation-Plan]]"
core_principle: "Maximize Decision Confidence per Unit of Time and Money Invested"
experiment_type: "Vibecoded Interactive Value-First Paywall + 4-Pillér Fake Door + A/B/C Árteszt"
---

# 🎯 PersonalBeauty: Master One-Pager, Döntési Fa és 14 Napos Kísérleti Checklist

> **A Rendszer Alapelve:**  
> **1. Zéró Felesleges Kódolás & Tőkeégetés:** Tilos 50–75M Ft-os Pre-Seed kört bevonni, és tilos 6 hónapig komplex 4 pilléres natív mobilappot fejleszteni!  
> **2. Érték-Első Paywall & Fake Door Kísérlet:** Egyetlen 14 napos, interaktív webes mikro-teszttel (Vibecoded Micro-MVP) mérjük a valós fizetési szándékot (A/B/C árteszt), a 4 pillér tényleges vonzerejét és a 7–14 napos visszatérést (Retention).

---

## 1. RÉSZ: STRATÉGIAI MASTER ONE-PAGER (A Létező Alapok)

```text
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   PERSONALBEAUTY STRATÉGIAI ALAPOK                              │
├────────────────────────────────┬────────────────────────────────┬───────────────────────────────┤
│ 🎯 A VALÓS FOGYASZTÓI FÁJDALOM │ 💡 A MEGOLDÁS & POZICIONÁLÁS   │ 💰 MONETIZÁCIÓS HIPOTÉZIS     │
│ Bőrápolási információtúlterhe- │ Kereskedőfüggetlen, objektív   │ • Előfizetés: 1 990 / 2 990   │
│ lés, átláthatatlan INCI-k,     │ rutin- és összetevő-intelli-   │   Ft/hó VAGY 9 990 Ft/év      │
│ egymást semlegesítő hatóanyagok│ gencia ("Your personal skin-   │ • Kereskedelmi jutalék:       │
│ és felesleges tízezres költések│ care intelligence platform").  │   8–12% GMV a piactéren       │
│ a fiókban álló krémekre.       │ Képes azt mondani: "NE VEDD MEG│ • Cél-árrés: >85%             │
├────────────────────────────────┼────────────────────────────────┼───────────────────────────────┤
│ 🏢 CÉLKÖZÖNSÉG (SWEET SPOT)    │ ⚖️ KÖZPONTI FESZÜLTSÉG & TABUK │ ⚠️ 3 LEGNAGYOBB KOCKÁZAT      │
│ 25–45 éves elkötelezett nők,   │ Független tanács vs. Jutalék.  │ 1. Egyszeri használat (0 Churn│
│ akik havi 15 000+ Ft-ot költenek│ JOGI VÉDŐVONAL: Zéró arcfotó   │    ellenállás, alacsony LTV)  │
│ arcápolásra, és aktívak a      │ és zéró betegségdiagnosztika   │ 2. Elutasított fizetési kedv  │
│ tematikus fórumokon (Reddit, FB│ (akne/ekcéma/MDR kizárva!).    │ 3. 4 pillér szétforgácsolódás │
└────────────────────────────────┴────────────────────────────────┴───────────────────────────────┘
```

---

## 2. RÉSZ: RÉSZLETES VALIDÁCIÓS DÖNTÉSI FA (Kísérleti Elágazások)

Ez a döntési fa pontosan meghatározza a következő 14 nap kísérleti lefutását és a kapuátlépési szabályokat:

```mermaid
flowchart TD
    %% START
    Start(["🚀 SPRINT 0 VALIDÁCIÓ START<br/>Vibecoded Micro-MVP Launch (4 nap build)"]) --> Traffic["1. LÉPÉS: 300+ Célzott Látogató Terelése<br/>(Reddit r/szepsegtippek, Skincare FB csoportok, TikTok)"]
    
    %% ONBOARDING MÉRÉS
    Traffic --> OnboardingCheck{"Onboarding Befejezési Arány?<br/>(2 perc alatt végigmegy és megad 3-5 krémet)"}
    
    OnboardingCheck -- "< 20% fejezi be" --> STOP_ONB["🛑 NO-GO / PIVOT:<br/>Túl bonyolult / Nem érdekli őket az elemzés.<br/>Onboarding radikális leegyszerűsítése."]
    OnboardingCheck -- ">= 40% befejezi (Cél!)" --> AhaMoment["2. LÉPÉS: 1 Ingyenes 'Aha!' Találat mutatása<br/>(1 ütköző hatóanyag vagy felesleges duplikáció)"]
    
    %% PAYWALL ÉS ÁRTESZT
    AhaMoment --> PaywallView["3. LÉPÉS: Elmosott Paywall Megjelenése<br/>Véletlenszerű A/B/C Árteszt (100-100 látogató)"]
    
    PaywallView --> PriceTest{"Paywall Gombkattintás?<br/>(paywall_cta_click)"}
    
    PriceTest -- "< 5% (Minden áron bukik)" --> STOP_PRICE["🛑 STOP:<br/>A magyar piac nem hajlandó fizetni skincare szoftverért.<br/>B2C előfizetés elengedése (0 Ft veszteség!)."]
    PriceTest -- ">= 10% kattint a legjobb áron" --> RPV_Calc["4. LÉPÉS: Nyertes Árvariáns Kijelölése<br/>(RPV = Konverzió × Évesített érték)"]
    
    %% FAKE DOOR & RETENTION
    RPV_Calc --> FakeDoor["5. LÉPÉS: 4-Pillér Fake Door & Béta E-mail bekérés<br/>(Kattintások mérése: Vásárlás / Klinika / Közösség)"]
    
    FakeDoor --> RetentionCheck{"D7 - D14 Visszatérési Arány?<br/>(Visszatér-e új terméket ellenőrizni?)"}
    
    RetentionCheck -- "< 10% tér vissza" --> PIVOT_ONE_OFF["🔄 PIVOT: Egyszeri eszköz (Tool) csapda!<br/>Nem előfizetéses app, hanem affiliate piactér fókusz."]
    RetentionCheck -- ">= 20% visszatér (Cél!)" --> PillarEval{"Melyik pillérre kattintottak?"}
    
    PillarEval -- "Csak a Rutin & INCI kellett" --> PIVOT_LEAN["🔄 PIVOT: Scope lecsupaszítás!<br/>Klinikák és Social kukázva; marad a tiszta rutin-motor."]
    PillarEval -- ">= 25% a Vásárlásra és Klinikára is kattintott" --> PROCEED_GATE(["🎉 PROCEED TO PILOT / BUILD:<br/>Minden kritikus hipotézis igazolva (L2/L3)!<br/>Zöld út a valódi fizetős zárt pilotnak és fejlesztésnek!"])
```

---

## 3. RÉSZ: 14 NAPOS OPERATÍV KÍSÉRLETI CHECKLIST

### 🛠️ 1. FÁZIS: A Vibecoded Micro-MVP Felépítése (1–3. nap)
*Cél: Egy gyors, reszponzív weboldal (Next.js/Vite + Supabase/PostHog), nulla natív app kódolás!*
- [ ] **Onboarding & Bőrprofil UI:** 4 egyszerű kérdés (bőrtípus, fő cél, érzékenység) + 3–5 jelenlegi termék beírása/kiválasztása.
- [ ] **Elemző Motor Mock / API:** Egyszerű szabályrendszer vagy LLM prompt, ami azonosít legalább 1 valós hatóanyag-ütközést (pl. C-vitamin + Retinol együtt, vagy hámlasztó túladagolás).
- [ ] **Elmosott Paywall & A/B/C Árteszt Kódolása:**
  - `A variáns (33%):` **1 990 Ft / hó**
  - `B variáns (33%):` **2 990 Ft / hó**
  - `C variáns (33%):` **9 990 Ft / év** (~830 Ft/hó horgony)
- [ ] **Fake Door & Béta E-mail Modal:** A fizetés gombra kattintva felugró ablak: *„Gratulálunk! Te lettél az 50 béta tesztelő egyike. Az első hónap ingyenes – add meg az e-mailed a teljes elemzés feloldásához!”*
- [ ] **Micro-Dashboard a 4 Pillér Fülekkel:**
  - 1. fül: *Rutin & INCI* (Működő teljes lista)
  - 2. fül: *Legjobb Árak & Vásárlás* (Fake door kattintásmérés: partner webshop linkek)
  - 3. fül: *Bőrgyógyász & Klinika Ajánló* (Fake door: *„Hamarosan elérhető a környékeden”*)
  - 4. fül: *Közösségi Rutinok* (Fake door)
- [ ] **Eseménykövetés (Event Tracking) bekötése:** `session_start`, `onboarding_complete`, `aha_viewed`, `paywall_cta_click`, `beta_email_submitted`, `pillar_tab_click`.

---

### 🧪 2. FÁZIS: Belső Teszt & Jogi Védőháló (4. nap)
- [ ] **Jogi ellenőrzés:** Átfutni a szövegeket: **TILOS** betegségneveket használni (akne, ekcéma, rosacea, periorális dermatitisz), és kötelező a láblécben: *„Kozmetikai tájékoztató eszköz, nem minősül orvosi diagnózisnak.”*
- [ ] **Baráti tesztkör:** 5 ismerős végigkattintja mobilon; működik-e a mentés és az eseményrögzítés.

---

### 📢 3. FÁZIS: Forgalomterelés & Mérés (5–12. nap)
*Cél: Legalább 300 egyedi befejezett munkamenet (100 látogató / árvariáns).*
- [ ] **Reddit posztok:** Értéket adó esettanulmány poszt `r/szepsegtippek`-re:  
  *„Csináltunk egy ingyenes webes eszközt, ami 2 perc alatt összeveti a mostani krémeidet és kiszűri, ha két hatóanyag üti egymást. Itt tudjátok kipróbálni: [link]”*
- [ ] **Skincare Facebook csoportok:** Tudatos bőrápoló csoportokban segítségkérés tesztelésre.
- [ ] **TikTok / Reels mikro-videó (Opcionális, 0 Ft):** 30 másodperces képernyővideó: *„Tudtad, hogy ez a két népszerű szérum együtt használva tönkreteheti a bőrbarrierodat? Így tudod ellenőrizni 2 perc alatt...”*
- [ ] **Mikro-hirdetés (Opcionális, max 15 000 Ft):** Célzott Meta hirdetés a pontos CPI/CAC mérésére.

---

### 📬 4. FÁZIS: Visszatérés (Retention) & Döntési Értékelés (13–14. nap)
- [ ] **7 napos automata e-mail:** Az e-mailt megadottaknak emlékeztető kiküldése: *„Megnéznél egy új őszi hidratálót a rutinodhoz?”* $\rightarrow$ Méri a `return_session`-t.
- [ ] **Metrikák kiértékelése:**
  * Látogatók száma: `___` (Cél: $\ge 300$)
  * Onboarding befejezés: `___ %` (Cél: $\ge 40\%$)
  * Paywall kattintás:
    * A variáns (1 990 Ft): `___ %`
    * B variáns (2 990 Ft): `___ %`
    * C variáns (9 990 Ft/év): `___ %`
  * Nyertes RPV (Várható bevétel / látogató): `___ Ft`
  * 4-Pillér kattintások: Vásárlás `___ %`, Klinika `___ %`, Közösség `___ %`
  * D7–D14 visszatérés aránya: `___ %` (Cél: $\ge 20\%$)

---

### ⚖️ 5. FÁZIS: A Végleges Döntés Meghozatala (A Kapunál)

* 🟢 **HA Paywall kattintás $\ge 10\%$ ÉS D14 visszatérés $\ge 20\%$:**  
  $\rightarrow$ **`PROCEED TO PILOT`**: A termék koncepciója és fizetési modellje validálva! Most már érdemes megépíteni az éles fizetést és az MVP-t.
* 🟡 **HA a konverzió jó, de a Klinikákra és Socialre 0% kattintott:**  
  $\rightarrow$ **`PIVOT (Scope Reduction)`**: A 4 pillérből 2-t azonnal törlünk a backlogból. Tiszta B2C Skincare Intelligence szoftver marad.
* 🔴 **HA a paywall kattintás minden áron <5% VAGY a D14 visszatérés <10%:**  
  $\rightarrow$ **`STOP`**: A magyar közönség nem fizet előfizetést, és az első alkalom után nem tér vissza. A projekt lezárva. **Megtakarítás: 50–70 millió Ft és 6 hónap felesleges munka!**
