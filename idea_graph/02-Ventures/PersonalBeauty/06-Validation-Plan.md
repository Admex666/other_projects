---
type: venture_validation_plan
venture: PersonalBeauty
status: ready_to_execute
date: 2026-11-21
decision_ref: "[[02-Ventures/PersonalBeauty/05-Executive-Decision]]"
assumptions_ref: "[[02-Ventures/PersonalBeauty/02-Assumptions]]"
opportunity_ref: "[[02-Ventures/PersonalBeauty/00-Opportunity]]"
prompt_ref: "[[01-Prompt-Library/11-Validation-Design]]"
---

# PersonalBeauty — Validációs Kísérleti Terv (Interactive Paywall & 4-Pillér Teszt)

> **Kísérlet típusa:** Vibecoded Interactive Value-First Paywall + 4-Pillér Fake Door + A/B/C Árteszt  
> **Időtartam:** 14 nap (4 nap vibecoding + 10 nap forgalom & mérés) + 30 napos visszatérés-követés  
> **Cél:** Valós viselkedési és fizetési szándék adatok gyűjtése **teljes app-fejlesztés és tőkebevonás előtt**.

---

## 1. Mely kritikus feltételezéseket validáljuk?

A [02-Assumptions.md](file:///C:/Users/Adam/Data/other_projects/idea_graph/02-Ventures/PersonalBeauty/02-Assumptions.md) és a [05-Executive-Decision.md](file:///C:/Users/Adam/Data/other_projects/idea_graph/02-Ventures/PersonalBeauty/05-Executive-Decision.md) alapján **4 egzisztenciális hipotézist** tesztelünk egyszerre:

1. **H1 — Aktiváció & „Aha!” élmény (`A-014`, `A-016`):** A látogatók legalább **40%-a** végigmegy a 2 perces bőrprofil + 3–5 termék megadáson, és eljut az első személyre szabott ütközés/rutin felismerésig.
2. **H2 — Fizetési hajlandóság & Árrugalmasság (`A-007`, `A-029`):** Az aktivált felhasználók legalább **8–12%-a** kattint a fizetési gombra a paywallnál — és kiderül, hogy az **1 990 Ft/hó**, a **2 990 Ft/hó** vagy a **9 990 Ft/év** hozza-e a legmagasabb *várható bevétel / látogató* (RPV) értéket.
3. **H3 — A 4 pillér iránti valós kereslet (`A-020`, `A-022`):** A Fake Door menüpontok kattintásaiból kiderül, hogy a felhasználókat valóban érdekli-e a **Vásárlás**, a **Közösség** és a **Klinikák** fül, vagy kizárólag a **Rutin & INCI** elemzés miatt jönnek.
4. **H4 — Korai visszatérés (`A-005`, `A-018`):** A feloldott elemzés után az e-mailt megadó felhasználók legalább **20%-a** visszatér 7–14 napon belül egy új termék ellenőrzésére vagy e-mail emlékeztetőre.

---

## 2. A Rendszer & Validációs Funnel Architektúrája

A felhasználó útja a forgalomtól a paywallon és a 4 pillér Fake Door mérésén át a visszatérésig:

```mermaid
flowchart TD
    T["Forgalom (Reddit, FB, TikTok, mikro-hirdetes)"] --> LP["1. Landing es Azonnali Inditas - event: session_start"]
    LP --> ONB["2. Interaktiv Onboarding (2 perc) - event: onboarding_complete"]
    ONB --> AHA["3. Ingyenes Aha Izelito (1 utkozes vagy sporolas) - event: aha_viewed"]
    AHA --> PW{"4. Elmosott Paywall (A/B/C ar-randomizalas)"}

    PW -->|"Varians A (33%)"| PA["1 990 Ft/ho - event: paywall_cta_click"]
    PW -->|"Varians B (33%)"| PB["2 990 Ft/ho - event: paywall_cta_click"]
    PW -->|"Varians C (33%)"| PC["9 990 Ft/ev - event: paywall_cta_click"]

    PA --> FD["5. Korai Beta Feloldas (Fake Door) - event: beta_email_submitted"]
    PB --> FD
    PC --> FD

    FD --> APP["6. Feloldott Micro-MVP + 4 Piller Fulek - event: pillar_tab_click"]
    APP --> RET["7. D7 / D14 Visszateres (Email emlekezteto) - event: return_session"]
```

> [!IMPORTANT]
> **Jogi védőkorlát a tesztben is:** Ne használjunk betegségneveket (akne, rosacea, ekcéma) és ne kérjünk arcfotót — kizárólag kozmetikai bőrtípus + termék/INCI alapú legyen, egyértelmű „AI-támogatott kozmetikai tájékoztató” jelöléssel!

---

## 3. Időbeliség, Session- és Kattintás-Tracking (Sequence Diagram)

Ez az ábra mutatja meg, hogyan követi a rendszer egyetlen `session_id` mentén a felhasználó teljes életciklusát az 1. naptól a 14. napig:

```mermaid
sequenceDiagram
    autonumber
    actor U as Felhasznalo
    participant W as Vibecoded WebApp
    participant A as AI / INCI Motor
    participant DB as Tracking DB (Supabase)

    Note over U,DB: 0. PERC - ERKEZES ES VARIANS KIOSZTAS
    U->>W: Megnyitja a linket (UTM)
    W->>DB: session_start (session_id, utm_source, price_variant)

    Note over U,DB: 1-2. PERC - ONBOARDING ES AHA PILLANAT
    U->>W: Kitolti a borprofilt + beir 3-5 termeket
    W->>DB: onboarding_complete (session_id, product_count)
    W->>A: Termeklista + profil elemzese
    A-->>W: 1 ingyenes talalat + teljes elmosott riport
    W->>U: Megjeleniti az 1 talalatot + elmosott Paywallt
    W->>DB: paywall_viewed (session_id, price_variant)

    Note over U,DB: 3. PERC - FIZETESI SZANDEK (KONVERZIO)
    U->>W: Kattint a Feloldas gombra (1990 / 2990 / 9990)
    W->>DB: paywall_cta_click (session_id, price_variant)
    W->>U: Beta uzenet: 1. honap ingyen - add meg az emailed
    U->>W: Email bekuldese
    W->>DB: beta_email_submitted (session_id, price_variant)

    Note over U,DB: 4-10. PERC - 4 PILLER FAKE DOOR MERES
    U->>W: Bongeszi a rutint + rakattint a fulekre
    W->>DB: pillar_tab_click (session_id, tab: shop/social/clinic)
    W->>DB: external_shop_click (session_id, retailer)

    Note over U,DB: 7. ES 14. NAP - VISSZATERES (RETENTION)
    W->>U: Email emlekezteto uj termek ellenorzeshez
    U->>W: Visszater a linkrol uj termeket ellenorizni
    W->>DB: return_session (session_id, day_since_signup)
```

---

## 4. Kötelező Tracking Séma (Supabase `events` tábla vagy PostHog)

Vibecode-oláskor elég egyetlen `events` tábla (pl. Supabase-ben) + `localStorage`-ban tárolt `session_id` és `price_variant`:

| Event neve | Mikor sül el? | Kötelező mezők (JSON payload) | Mit validál az üzleti modellből? |
| :--- | :--- | :--- | :--- |
| `session_start` | Oldalbetöltéskor | `session_id`, `utm_source`, `price_variant` (`1990_mo` / `2990_mo` / `9990_yr`) | Akvizíciós csatorna & forgalom (CAC) |
| `onboarding_step` | Bőrprofil / termék hozzáadás | `session_id`, `step_num`, `products_entered` | Onboarding súrlódás (`A-014`) |
| `aha_viewed` | Eredményoldal betöltése | `session_id`, `conflicts_found`, `redundant_found` | Értékajánlat aktiváció (`A-016`) |
| `paywall_viewed` | Elmosott paywall megjelenése | `session_id`, `price_variant` | Paywall elérés |
| `paywall_cta_click` | **Kattintás a fizetés gombra** | `session_id`, `price_variant`, `time_sec` | **Valós fizetési szándék & árrugalmasság (`A-007`, `A-029`)** |
| `beta_email_submitted` | E-mail megadása feloldáshoz | `session_id`, `price_variant` | Elköteleződés + retargeting bázis |
| `pillar_tab_click` | Kattintás a 4 pillér fülre | `session_id`, `tab_name` (`routine`, `shop`, `social`, `clinic`) | **Melyik pillér kell valójában (`A-020`)** |
| `external_shop_click` | Kattintás ajánlott bolti linkre | `session_id`, `product_name`, `shop_type` (`niche` / `chain`) | Kereskedelmi / affiliate szándék (`A-010`) |
| `return_session` | Újbóli látogatás >24 óra után | `session_id`, `days_since_first`, `action` | **D7 / D14 retention (`A-005`, `A-018`)** |

---

## 5. Döntési Küszöbök (GO / PIVOT / NO-GO)

Minimum **300 egyedi látogató** (100 fő / árvariáns) összegyűjtése után a következő számok döntenek:

| Metrika | 🟢 GO (Tovább -> Valós fizetős Pilot) | 🟡 PIVOT (Átdolgozás) | 🔴 NO-GO (STOP) |
| :--- | :--- | :--- | :--- |
| **Onboarding befejezés** (`aha_viewed / session_start`) | **≥ 40%** | 20% – 39% | < 20% |
| **Paywall kattintás** (`paywall_cta_click / paywall_viewed`) | **≥ 10%** (a legjobb árvariánson) | 5% – 9% | < 5% (minden áron) |
| **Árvariáns győztes (RPV)** | Legmagasabb `konverzió × évesített nettó érték` | — | Ha az 1 990 Ft/hó is < 5% |
| **4-Pillér kereslet** (`pillar_tab_click`) | ≥ 25% kattint *Vásárlás* vagy *Klinika* fülre | Csak *Rutin & INCI* kell | Senki nem kattint tovább |
| **D7–D14 Visszatérés** (`return_session / beta_email`) | **≥ 20%** visszatér 14 napon belül | 10% – 19% | < 10% (egyszeri használat!) |

---

## 6. 14 Napos Kivitelezési Ütemterv (Vibecoding Sprint)

* **1–2. nap (Build):** Next.js / Vite webes micro-MVP + egyszerű LLM/szabály-alapú INCI & rutin-elemző + elmosott Paywall A/B/C randomizálással + 4 Fake Door fül.
* **3. nap (Tracking & Teszt):** Supabase `events` tábla bekötése, minden kattintás és `session_id` ellenőrzése, mobilos nézet finomhangolása.
* **4. nap (Soft Launch):** 10 ismerősön tesztelés, szövegek/hibák javítása.
* **5–12. nap (Forgalomterelés — cél: 300+ egyedi látogató):**
  * Organikus posztok (`r/szepsegtippek`, magyar skincare FB csoportok, TikTok/IG rövid videó: *"Nézd meg 2 perc alatt, ütköznek-e a krémjeid"*).
  * Opcionálisan 15–20 000 Ft mikro-teszt Meta/TikTok hirdetés a valós CPI/CAC mérésére.
* **13–14. nap (Kiértékelés & Interjúk):** Funnel-adatok kiolvasása, 10 gyors interjú az e-mailt megadókkal, majd visszacsatolás a [05-Executive-Decision.md](file:///C:/Users/Adam/Data/other_projects/idea_graph/02-Ventures/PersonalBeauty/05-Executive-Decision.md)-be!
