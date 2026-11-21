---
type: system_knowledge
role: validation_playbook
system_version: 1.0
date: 2026-11-21
system_index: "[[00-System/Master-Framework]]"
decision_rules: "[[00-System/Decision-Rules]]"
---

# Validation Playbook: Vibecoded Micro-MVP & Interactive Paywall

> **Cél:** Bármely B2C / SaaS üzleti ötlet gyors, 0 Ft-os adminisztrációjú validálása **teljes app-fejlesztés, cégalapítás és fizetési integráció előtt**.

---

## 1. Alapelv: Micro-MVP vs. Teljes App

Soha ne építsd le a teljes terméket, amíg nincs viselkedési bizonyíték a fizetési szándékra és a visszatérésre!

| Szempont | ❌ Teljes App (Validáció előtt tilos) | ✅ Validációs Micro-MVP (3–4 nap vibecoding) |
| :--- | :--- | :--- |
| **Platform** | Natív iOS / Android app, Store jóváhagyás | Mobilbarát **weboldal** (Next.js / Vite) |
| **Funkciók** | Minden pillér, fiókkezelés, saját adatbázis | **1 működő „Aha!” funkció** + a többi pillér Fake Door fülként |
| **Fizetés** | Stripe/Barion, számlázó, ÁSZF, adózás | **Interactive Fake Door Paywall** (valós kattintás mérése pénzlevonás nélkül) |
| **Cél** | Kész termék | **14 nap alatt bizonyítani:** van-e aktiváció, fizetési szándék és D7–D14 visszatérés? |

---

## 2. Az „Interactive Value-First Paywall” Mintázat

1. **Nulla súrlódásos belépés (2 perc, regisztráció nélkül):** A felhasználó megadja a saját bemeneti adatait (pl. profil, termékek, probléma).
2. **Ingyenes „Aha!” ízelítő:** A rendszer ad **1 valódi, személyre szabott felismerést**, hogy a felhasználó *érezze* az értéket.
3. **Elmosott (Blurred) Paywall + A/B/C Árteszt:** A teljes eredmény el van mosva; a látogatók véletlenszerűen kapnak eltérő árvariánsokat (`session_id` alapján).
4. **Fake Door Feloldás (1. kör):** A *„Feloldom X Ft-ért”* gombra kattintáskor **elmentjük a kattintást** (`paywall_cta_click`), majd kiírjuk: *„Korai bétában vagyunk, az első hónapot ajándékba adjuk — add meg az e-mailed!”*
5. **Fake Door Fülek (többi pillér tesztelése):** A nem létező funkciók menüpontként ott vannak; kattintásnál mérjük az érdeklődést (`pillar_tab_click`).
6. **2. kör (Csak ha az 1. kör GO!):** Ha a Fake Door paywall kattintás eléri a küszöböt (pl. ≥10%), akkor jön a valós fizetési link (Stripe/Barion) tesztje.

---

## 3. Kötelező Funnel Tracking (`events` tábla)

* `session_start` (`session_id`, `utm_source`, `price_variant`)
* `onboarding_complete` (`session_id`, `duration_sec`)
* `aha_viewed` (`session_id`)
* `paywall_viewed` (`session_id`, `price_variant`)
* `paywall_cta_click` (`session_id`, `price_variant`) ← **Fő fizetési szándék metrika**
* `beta_email_submitted` (`session_id`, `price_variant`)
* `pillar_tab_click` (`session_id`, `tab_name`) ← **Feature/pillér prioritás**
* `return_session` (`session_id`, `days_since_first`) ← **D7 / D14 retention**

---

## 4. Referencia Alkalmazás
* Példa: [[02-Ventures/PersonalBeauty/06-Validation-Plan]]
