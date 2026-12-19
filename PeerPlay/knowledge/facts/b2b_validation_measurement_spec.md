# 📊 B2B Validációs Mérési & Telemetria Specifikáció

> **Státusz:** Kanonikus Specifikáció  
> **Dátum:** 2026-12-19  
> **Kapcsolódó ADR:** [0004_email_first_validation_funnel.md](file:///E:/Data/other_projects/PeerPlay/knowledge/decisions/0004_email_first_validation_funnel.md)

---

## 1. Alapelvek & Adatvédelem

1. **Zéró PII az URL-ben:** Ne kerüljön név, e-mail-cím vagy cégnév URL-paraméterbe. A kampányokat kizárólag anonim UTM-paraméterekkel azonosítjuk (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`).
2. **Szerveroldali eseményrögzítés:** A böngésző `localStorage` nem alkalmas központi mérésre. Minden funnel-esemény a Next.js API-n keresztül (`POST /api/telemetry/b2b`) a központi SQLite adatbázisba (`B2bFunnelEvent` tábla, `prisma/dev.db`) kerül.
3. **E-mail-megnyitás nem elsődleges KPI:** A megnyitási arány (pixel) megbízhatatlan; az elsődleges viselkedési mérőszám a **kattintás + webes elköteleződés**.
4. **Munkavállalói adatok tilalma:** A Collaboration Explorer nem kér munkavállalói neveket vagy belső szervezeti dokumentumokat.
5. **Külön hozzájárulás:** Az eredményoldalon opcionálisan megadott e-mail-cím kizárólag a kért anyag elküldésére használható, a későbbi marketingkommunikációhoz külön hozzájárulás szükséges.

---

## 2. Funnel Események (`B2bFunnelEvent.eventType`)

| Esemény | Kiváltó művelet | Mit mérünk? |
| :--- | :--- | :--- |
| `landing_view` | Explorer oldal betöltése | Megérkezett az oldalra (UTM bontásban) |
| `explorer_start` | 1. kérdés megkezdése / válaszadás | Elindította a kérdéssort |
| `explorer_complete` | 5. kérdés beküldése | Befejezte a kérdéssort |
| `result_view` | Hipotetikus modell megjelenítése | Megnézte az azonnali eredményt |
| `sample_report_click` | Kattintás a 2 oldalas PDF mintára | Érdekelte a mintariport |
| `loom_click` | Kattintás a 3 perces videó szekcióra | Megnézte / kérte a videót |
| `email_submit` | Opcionális e-mail beküldése | Kérte a további anyagot |
| `pilot_interest` | Pilot érdeklődés bejelölése | Jelezte a pilotérdeklődést |
| `meeting_request` | Egyeztetés kérése opció | Kifejezetten egyeztetést kért |

---

## 3. Adatgyűjtési Architektúra

```text
E-mail / Ellenőrzött csatorna (UTM link)
    ↓
public/collaboration_explorer.html (anonim visitorId + UTM)
    ↓  POST /api/telemetry/b2b
Next.js API Route (src/app/api/telemetry/b2b/route.ts)
    ↓
SQLite / Prisma (B2bFunnelEvent)
    ↓  GET /api/telemetry/b2b
Aggregált Validációs Metrikák (CONTINUE / REFINE / PIVOT / PILOT)
```
