# 🚀 VitaSteps Kitérő – Meta Ads Kampányterv (Pilot Launch)

**Termék:** VitaSteps Kitérő – *A Kisföldalatti Nyomában*  
**Árazás:** 3 990 Ft (Egyszeri díj, örök hozzáférés, 0 Ft szállítási költség)  
**Tölcsér modell:** 2 lépcsős freemium tölcsér (1. megálló ingyenes kipróbálás a böngészőben `/app/` ➔ Retargeting a 3 990 Ft-os teljes feloldásra).  
**Költségkeret pilot teszteléshez:** 5 000 Ft / 5 nap (1 000 Ft / nap)  

---

## 1. Kampánystruktúra & Költségvetés-megosztás

```text
[META HIRDETÉSKEZELŐ]
  ├── 1. KAMPÁNY: Kitero_Prospecting_Cold (70% büdzsé: ~2 500 Ft/nap)
  │     ├── Cél: Forgalom / ViewContent / StartTrial (1. megálló ingyenes teszt)
  │     ├── Célközönség: Budapest + 25 km, 25–55 év, túrázás/városi séták/kultúra/hétvégi program
  │     └── Kreatívok:
  │           ├── AD 01: „A Kézben Tartott Városi Titok” (Wünsch-híd split / Reels)
  │           ├── AD 02: „Az Ingyenes 1. Megálló Horga” (Érdekességek / Kíváncsiság)
  │           └── AD 03: „6–9 000 Ft-os vezetés vs. 3 990 Ft szabadság” (Ár-érték összehasonlító kártya)
  │
  └── 2. KAMPÁNY: Kitero_Retargeting_Warm (30% büdzsé: ~1 000–1 500 Ft/nap)
        ├── Cél: Vásárlás (Purchase - 3 990 Ft teljes séta feloldás)
        ├── Célközönség:
        │     • 1. megállót kipróbálók (Custom Event: stop_1_started / stop_1_audio_played - 30 nap)
        │     • Weboldal látogatók (/kitero és /app - 30 nap)
        │     • Korábbi VitaSteps éremvásárlók ügyféllista (80%+ lojalitás!)
        └── Kreatívok:
              └── AD 04: „Fejezd be a Kisföldalatti titkait!” (Karusszel: 8 további állomás vár rád)
```

---

## 2. Kreatív Részletek & Szövegezések

### 🎯 AD 01: „A Kézben Tartott Városi Titok” (Fő Skálázó)
- **Célcsoport:** Széles hideg budapesti közönség (25–55 év).
- **Vizuál fájl:** `campaigns/kitero/wunsch_split_1.png` vagy 15 mp Reels (kézben tartott telefon a Wünsch-híd előtt + felugró titokkártya).
- **Primary Text:**
  > Tudtad, hogy a Városligetben áll egy híd, ami sehova nem vezet — mégis élet-halál kérdése volt? 🌉
  > A legtöbben naponta elsétálnak mellette anélkül, hogy sejtenék a történetét.
  >
  > Elindult a **VitaSteps Kitérő – A Kisföldalatti Nyomában**: egy 9 állomásos, saját tempóban bejárható digitális élményséta a Mexikói úttól a Vörösmarty térig.
  >
  > 🎧 **Imre hangos narrációja** automatikusan megszólal, ahogy odaérsz  
  > 🔓 **27 kinyitható Titok Kártya** kulisszatitkokkal és archív fotókkal  
  > ☕ Akkor állsz meg kávézni, amikor csak akarsz  
  >
  > ✅ **Az 1. megálló teljesen INGYENESEN kipróbálható** (letöltés nélkül, közvetlenül a böngésződben).  
  > ✅ A teljes séta mindössze **3 990 Ft** (egyszeri díj, örök hozzáférés).
- **Headline:** `Próbáld ki az 1. megállót INGYEN! – A Kisföldalatti Nyomában`
- **CTA:** `További információ` ➔ `https://vitastepsss.vercel.app/app/?utm_source=meta&utm_medium=cpc&utm_campaign=kitero_prospecting&utm_content=ad01_wunsch`

---

### 🎯 AD 02: „Felfedezni a saját városod, ahol naponta elsétálsz” (Kíváncsiság-szög)
- **Vizuál:** `campaigns/kitero/varos_seta_contrast.png` (sétáló fülhallgatóval felnéz egy palotára).
- **Primary Text:**
  > Hányszor sétáltál már el úgy az Andrássy úton, hogy észre sem vetted, mi van melletted? 🚶‍♂️🏛️
  >
  > A mindennapi útvonalak tele vannak elfeledett párbajokkal, császári botrányokkal és olyan rejtélyekkel, amikről még a budapestiek 95%-a sem tud:
  > • Melyik palotát építették egy hashajtó ásványvíz világbirodalmából?
  > • Miért nem lehetett az Operaház nagyobb a bécsinél?
  > • Hová tűntek a Vörösmarty tér Zsolnay pavilonjai?
  >
  > 🎁 **Próbáld ki az 1. megállót most 0 Ft-ért** a telefonodon!
- **Headline:** `Budapest 9 rejtett titka – 1. megálló INGYEN`
- **CTA:** `További információ` ➔ `https://vitastepsss.vercel.app/app/?utm_source=meta&utm_medium=cpc&utm_campaign=kitero_prospecting&utm_content=ad02_secrets`

---

### 🎯 AD 03: „6–9 000 Ft-os idegenvezetés vs. 3 990 Ft szabadság” (Ár-érték táblázat)
- **Vizuál:** `campaigns/kitero/idegenvezetes_vs_kitero_table.png` (összehasonlító infografika).
- **Primary Text:**
  > 6 000–9 000 Ft egy vezetett budapesti sétáért, ahol 30 emberrel kell lépést tartanod? 💸
  > Mi lenne, ha a feléből, a saját tempódban fedeznéd fel a várost?
  >
  > A **VitaSteps Kitérő**:
  > ❌ Nincs kötött időpont ➔ Akkor mész, amikor jó az idő
  > ❌ Nincs tömeg ➔ Saját ritmusodban sétálsz
  > ❌ Nincs rohanás ➔ Bármikor beülhetsz egy kávéra
  > ❌ Nem egyszeri alkalom ➔ 3 990 Ft egyszeri díjért örökre a tiéd
  >
  > **Az 1. megállót teljesen ingyen odaadjuk.** Kattints és próbáld ki! 👇
- **Headline:** `3 990 Ft örökre – Szabadabb és olcsóbb, mint egy idegenvezetés`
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
