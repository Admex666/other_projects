# 🚀 VitaSteps Kitérő – Meta Ads Kampányterv (Pilot Launch)

**Termék:** VitaSteps Kitérő – *A Kisföldalatti Nyomában*  
**Árazás:** 3 990 Ft (Egyszeri díj, örök hozzáférés, 0 Ft szállítási költség)  
**Tölcsér modell:** 2 lépcsős freemium tölcsér (1. megálló ingyenes kipróbálás a böngészőben `/app/` ➔ Retargeting a 3 990 Ft-os teljes feloldásra).  
**Költségkeret pilot teszteléshez:** 5 000 Ft / 5 nap (1 000 Ft / nap)  

---

## 1. Meta Ads Manager Beállítási Útmutató (5 000 Ft / 5 napos Pilot)

> ⚠️ **Fontos büdzsészabály:** `1 000 Ft / nap` mellett **NEM szabad szétaprózni** több kampányra vagy több hirdetéssorozatra a pénzt, mert a Meta algoritmusa nem tud tanulni. A 5 napos pilot alatt **1 Kampány – 1 Ad Set – 3 Hirdetés** struktúrával indulunk, a Retargeting (`AD 04`) pedig csak a `GO` döntés után indul külön!

### A) Kampány szint (Campaign)
* **Kampány neve:** `Kitero_Pilot_Kisfoldalatti` *(FONTOS: szerepeljen benne a `kitero` szó, mert a napi automata riport és a Gemini AI ez alapján találja meg a kampányt!)*
* **Kampánycél (Campaign Objective):** **Értékesítés (Sales)** *(NE Forgalom / Traffic legyen, mert az csak olcsó, nem vásárló kattintókat hoz!)*
* **Költségkeret (Advantage+ Campaign Budget / CBO):** **Napi költségkeret: `1 000 Ft / nap`** (vagy Élettartam-költségkeret: `5 000 Ft` 5 napra ütemezve).

### B) Hirdetéssorozat szint (Ad Set — 1 db)
* **Hirdetéssorozat neve:** `BP_25_55_Broad_Interests`
* **Konverziós hely (Conversion location):** **Webhely (Website)**
* **Teljesítménycél (Performance goal):** Konverziók számának maximalizálása
* **Pixel:** `808533555643359` (VitaSteps Pixel)
* **Konverziós esemény (Conversion event):**
  * **Ajánlott az 5 000 Ft-os tesztre:** **`Próbaidőszak indítása` (`StartTrial`)** — ez akkor sül el, amikor valaki elindítja az ingyenes 1. megállót. Ebből ~27 db várható 5 nap alatt, így a Meta gyorsabban talál jó közönséget. *(Alternatíva: `Vásárlás` / `Purchase`, de 1-2 eladásnál kevesebb jelzést kap a rendszer).*
* **Helyszín:** **Budapest + 25 km** (csakis a környéken élők / itt tartózkodók).
* **Kor & Nem:** **25 – 55 év**, Minden nem.
* **Részletes célzás (Detailed Targeting):** Nyitott vagy enyhe érdeklődés-csoport: *Túrázás, Városnézés, Kultúra, Múzeumok, Budapest, Hétvégi programok* *(Advantage+ közönség bekapcsolva maradhat, vagy szűkítetlen broad Budapesten).*
* **Elhelyezések (Placements):** **Advantage+ elhelyezések** *(vagy manuálisan csak: Facebook Feed, Instagram Feed, Instagram Stories, Facebook Reels — Audience Network-öt érdemes kikapcsolni a véletlen kattintások miatt!).*

### C) Hirdetés szint (Ads — 3 db kreatív egy Ad Setben)
Töltsd fel mindhárom hirdetést ugyanabba az 1 Ad Setbe, így a Meta automatikusan arra a kreatívra tolja az `1 000 Ft/nap` többségét, amelyik a legolcsóbban hozza az embereket:
1. **`AD 01`:** `01_wunsch_before_after.png` („A Kézben Tartott Városi Titok”)
2. **`AD 02`:** `01_andrassy_discovery.png` („Felfedezni a saját városod”)
3. **`AD 03`:** `01_szabad_vs_tomeg.png` („6–9 000 Ft-os vezetés vs. 3 990 Ft szabadság”)

*(**2. Fázis – GO esetén:** Ha az 5 napos pilot sikeres, akkor indul a külön `Kitero_Retargeting_Warm` kampány `Vásárlás (Purchase)` céllal a `ViewContent`, `StartTrial` és `InitiateCheckout` közönségekre az `AD 04`-gyel.)*

---

## 2. Kreatív Részletek & Szövegezések

### 🎯 AD 01: „A Kézben Tartott Városi Titok” (Fő Skálázó – Téli kimozdulás)
- **Célcsoport:** Széles hideg budapesti közönség (25–55 év).
- **Vizuál fájl:** `campaigns/kitero/01_wunsch_before_after.png` (kézben tartott telefon a Wünsch-híd előtt + felugró titokkártya).
- **Primary Text:**
  > Eleged van már a decemberi kanapén ülésből és az ünnepi rohanásból? ❄️🧣
  > Tudtad, hogy a Városligetben áll egy híd, ami sehova nem vezet — mégis élet-halál kérdése volt? 🌉
  >
  > Öltözz fel melegen, dobd be a fülest, és mozdulj ki egy 9 állomásos belvárosi kalandra a Mexikói úttól a Vörösmarty térig: **VitaSteps Kitérő – A Kisföldalatti Nyomában**!
  >
  > 🎧 **Imre hangos narrációja** automatikusan megszólal a zsebedben, ahogy odaérsz  
  > ☕ **Te diktálod a tempót:** bármikor megállhatsz egy forralt borra vagy forró kávéra  
  > 🔓 **27 kinyitható Titok Kártya** kulisszatitkokkal és archív fotókkal  
  >
  > ✅ **Az 1. megálló teljesen INGYENESEN kipróbálható** közvetlenül a böngésződben (letöltés nélkül).  
  > ✅ A teljes séta **3 990 Ft** egyszeri díj — **örök hozzáférés** (ha most csak félig járod le, az ünnepek közt vagy tavasszal is folytathatod!).
- **Headline:** `Mozdulj ki a téli kanapéról! 1. megálló INGYEN`
- **CTA:** `További információ` ➔ `https://vitastepsss.vercel.app/app/?utm_source=meta&utm_medium=cpc&utm_campaign=kitero_prospecting&utm_content=ad01_wunsch`

---

### 🎯 AD 02: „Felfedezni a kivilágított várost, ahol naponta elsétálsz” (Téli Kíváncsiság-szög)
- **Vizuál:** `campaigns/kitero/01_andrassy_discovery.png` (sétáló fülhallgatóval felnéz egy palotára).
- **Primary Text:**
  > Két ünnepi bevásárlás vagy a bejgli-kóma közben jólesne egy kis friss levegő? 🚶‍♂️🏛️❄️
  > Hányszor sétáltál már el a téli Andrássy úton úgy, hogy észre sem vetted, milyen titkok mellett mész el?
  >
  > A mindennapi útvonalak tele vannak elfeledett párbajokkal, császári botrányokkal és olyan rejtélyekkel, amikről még a budapestiek 95%-a sem tud:
  > • Melyik palotát építették egy hashajtó ásványvíz világbirodalmából?
  > • Miért nem lehetett az Operaház nagyobb a bécsinél?
  > • Hová tűntek a Vörösmarty téri adventi forgatag alól a Zsolnay pavilonok?
  >
  > 🎁 **Próbáld ki az 1. megállót most 0 Ft-ért** a telefonodon — egy bögre forró tea vagy forralt bor mellé tökéletes téli program!
- **Headline:** `Téli séta az Andrássyn: 9 rejtett titok (1. megálló INGYEN)`
- **CTA:** `További információ` ➔ `https://vitastepsss.vercel.app/app/?utm_source=meta&utm_medium=cpc&utm_campaign=kitero_prospecting&utm_content=ad02_secrets`

---

### 🎯 AD 03: „6–9 000 Ft-os fagyoskodás vs. 3 990 Ft téli szabadság” (Téli Ár-érték táblázat)
- **Vizuál:** `campaigns/kitero/01_szabad_vs_tomeg.png` (téliesített összehasonlító infografika).
- **Primary Text:**
  > 6 000–9 000 Ft egy vezetett téli sétáért, ahol 30 idegennel fagyoskodsz és lépést kell tartanod? 🥶💸
  > Mi lenne, ha a feléből, a saját tempódban sétálnál — és amikor fázol, egyszerűen beülnél egy meleg kávézóba?
  >
  > A **VitaSteps Kitérő**:
  > ❌ Nincs kötött időpont ➔ Akkor indulsz, amikor kisüt a téli nap
  > ❌ Nincs fagyoskodó tömeg ➔ Egyedül vagy párban, a saját ritmusodban mész
  > ❌ Nincs rohanás ➔ Megállsz egy forralt borra vagy bejglire, amikor jól esik
  > ❌ Nem egyszeri alkalom ➔ 3 990 Ft-ért örökre a tiéd, tavaszig bármikor újrakezdheted
  >
  > **Az 1. megállót teljesen ingyen odaadjuk.** Kattints, és nézd meg a telefonodon! 👇
- **Headline:** `3 990 Ft örökre – Fagyoskodás helyett szabad téli séta`
- **CTA:** `További információ` ➔ `https://vitastepsss.vercel.app/app/?utm_source=meta&utm_medium=cpc&utm_campaign=kitero_prospecting&utm_content=ad03_compare`

---

### 🎯 AD 04: „Meleg Retargeting – Fejezd be a Kisföldalatti titkait!”
- **Célcsoport:** App látogatók, 1. megállót kipróbálók, korábbi éremvásárlók.
- **Vizuál:** 4 kártyás Karusszel (Wünsch-híd, Babocsay-villa '56, Operaház, Vörösmarty tér).
- **Primary Text:**
  > Az 1. megállót már ismered — de a Kisföldalatti igazi titkai csak ezután kezdődnek. 🔓
  >
  > Mi vár rád a következő 8 megállónál?
  > 🌉 A híd, ami a fű felett áll
  > 🏛️ A diplomáciai csapda 1956-ban
  > 🎭 Császári féltékenység az Operánál
  >
  > ✅ Egyszeri 3 990 Ft (nincs havidíj, nincs előfizetés)  
  > ✅ Örök hozzáférés a telefonodon  
  >
  > Kattints, oldd fel 30 másodperc alatt, és folytasd a sétát! 👇
- **Headline:** `Oldd fel mind a 9 megállót – Egyszeri 3 990 Ft`
- **CTA:** `Vásárlás most` ➔ `https://vitastepsss.vercel.app/app/?utm_source=meta&utm_medium=retargeting&utm_campaign=kitero_warm`

---

## 3. Elvárt Funnel & Stop/Go Feltételek (5 000 Ft / 5 napos Pilot)

*Bázisadatok (Meta Ads fiók múltbeli tényadatai, `434 828 Ft` összköltés alapján):* átlagos CPM `1 386 Ft` (ősszel `1 540–2 099 Ft`), Link CTR `2.05%`, Link CPC `68 Ft`, LPV/Click `79.6%`, Purchase/LPV `1.27%` (jobb kampányokban `1.71%–2.22%`).

### Elvárt tölcsér (`5 000 Ft` büdzsé, `~1 515 Ft` konzervatív budapesti CPM mellett):

| Lépés (Event) | Elvárt db (Sáv) | Előző lépéshez (%) | Összes Megjelenéshez (%) | App megnyitáshoz (%) | Egységköltség |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **1. Megjelenés** | **3 300 db** *(3 000–3 600)* | – | 100% | – | ~1 515 Ft CPM |
| **2. Link kattintás** (`link_click`) | **68 db** *(55–80)* | **2.06%** *(CTR)* | 2.06% | – | **~74 Ft** |
| **3. App megnyitás** (`app_opened` / LPV) | **54 db** *(44–65)* | **79.4%** | 1.64% | 100% | **~93 Ft** |
| **4. 1. megálló indítás** (`stop_1_started`) | **27 db** *(22–32)* | **50.0%** | 0.82% | 50.0% | **~185 Ft** |
| **5. Hang elindítása** (`stop_1_audio_played`) | **18 db** *(14–22)* | **66.7%** | 0.55% | 33.3% | **~278 Ft** |
| **6. Paywall megnyitás** (`paywall_viewed`) | **11 db** *(8–14)* | **61.1%** | 0.33% | 20.4% | **~455 Ft** |
| **7. Fizetés indítás** (`checkout_started`) | **3 db** *(2–4)* | **27.3%** | 0.09% | 5.6% | **~1 667 Ft** |
| **8. Vásárlás** (`purchase_completed`, 3 990 Ft) | **1 db** *(1–2 db)* | **33.3%** | 0.03% | **1.85%** | **2 500 – 5 000 Ft** |

### Döntési Kapuk (Az 5. nap végén):
* 🛑 **STOP (Kreatív / Horog csere):** `Link CTR < 1.0%` vagy `Link CPC > 130 Ft`; vagy `App -> 1. megálló < 25%`; vagy `0 db checkout_started` és `< 5 db paywall_viewed`.
* 🟡 **PIVOT (Ár / Paywall / Retargeting finomhangolás):** `20+ stop_1_started`, `10+ paywall_viewed`, `2–3+ checkout_started`, de `0 vásárlás` ➔ árérzékenység tesztelése (`2 990 / 3 490 Ft`) vagy célzott retargeting indítása.
* 🟢 **GO / SCALE (Büdzséemelés és új séták gyártása):** `CTR >= 1.8%`, `45+ app megnyitás`, `20+ 1. megálló indítás`, `3+ checkout_started` és **legalább 1–2 vásárlás** (2 vásárlásnál `CAC = 2 500 Ft`, `ROAS = 1.60x`, azonnali nyereség).
