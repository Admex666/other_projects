---
type: strategy
status: active
supersedes: "[[APP_PLAN]]"
related:
  - "[[INDEX]]"
  - "[[PROJECT_PLAN]]"
  - "[[ULTI_szabalyzat]]"
  - "[[GUIDELINES]]"
---

# Magyar Kártyajáték-platform
## Termékstratégia, gamification, growth és AI-agent architektúra

**Dokumentum célja:** A termék és a hozzá kapcsolódó, AI-agentekkel támogatott vállalkozási működés átfogó specifikációjának előkészítése.

**Címzett:** Google Antigravity CLI – Orchestrator Agent

**Projekt státusza:** Koncepció és architekturális tervezés

**Alapvető cél:** Egy hosszú távon fenntartható, üzletileg életképes magyar kártyajáték-platform létrehozása, amely újra népszerűvé teszi a hagyományos magyar kártyajátékokat, összeköti a generációkat, és modern digitális közösségi élményt teremt.

---

# 1. Vezetői összefoglaló

Egy új generációs magyar kártyajáték-platformot szeretnénk létrehozni, amelynek elsődleges játéka az ulti, de hosszú távon több hagyományos magyar kártyajátékot is integrál.

Nem egyszerű online kártyajátékot szeretnénk építeni.

A cél egy olyan platform, amely három alapvető élményt egyesít:

1. **Play:** játék és szórakozás.
2. **Improve:** fejlődés, tanulás és stratégiai készségfejlesztés.
3. **Belong:** közösség, társaság és identitás.

A termék egyszerre szól:

- A hagyományos ultit ismerő, tapasztalt játékosoknak.
- A fiatalabb generációnak, akik számára új élményként lehet bemutatni ezeket a játékokat.
- A különböző generációknak, akiket közös játékélményen keresztül szeretnénk összekapcsolni.

Az üzleti cél nem egy kis hobbiapp létrehozása, hanem egy valódi vállalkozás felépítése. A hosszabb távú profitcél havi 1–3 millió forint vagy ennél magasabb összeg.

A termékfejlesztést AI-alapú, automatizált működés támogatja. Különböző agentek felelnek az üzleti elemzésért, kutatásért, termékfejlesztésért, játékmenetért, marketingért, közösségépítésért és adatelemzésért.

Az alapító elsősorban stratégiai, termék- és üzleti döntéseket hoz. A repetitív munkafolyamatokat lehetőség szerint automatizálni kell.

## 1.1. Alapvető termékfilozófia

A platformnak nem pusztán több játékidőt kell generálnia.

A cél az, hogy a felhasználók:

- Megtanulják a játékokat.
- Egyre jobb játékosokká váljanak.
- Barátokat hívjanak meg.
- Visszatérő társaságokat és közösségeket alakítsanak ki.
- Valódi kompetenciát és fejlődést tapasztaljanak.
- Hosszú távon azonosuljanak a platformmal és a magyar kártyajáték-kultúrával.

A gamification nem öncélú engagement-generálás. A valódi motivációt, a fejlődést, a társas kapcsolatokat és a játékélményt kell támogatnia.

---

# 2. A termék koncepciója

## 2.1. A platform alapvető pillérei

### PLAY – Játékélmény

- Online multiplayer kártyajátékok.
- Privát asztalok.
- Barátok meghívása.
- AI-ellenfelek.
- Gyors játékindítás.
- Különböző játékmódok.
- Ranglistás és casual játék.
- Később több magyar kártyajáték.

### IMPROVE – Fejlődés

- Interaktív oktatás.
- Ulti Academy.
- Napi stratégiai feladványok.
- Parti utáni elemzés.
- Képességprofil.
- Fejlődési statisztikák.
- Heti célok.
- Szintbesorolás és ligák.

### BELONG – Közösség

- Baráti társaságok.
- Privát klubok.
- Meghívási rendszer.
- Közösségi ranglisták.
- Rivalries, azaz visszatérő ellenfelek közötti rivalizálás.
- Heti és havi klubversenyek.
- Egyetemi bajnokságok.
- Offline események.
- Generációk közötti mentorprogram.

## 2.2. Játékok

Az elsődleges játék az ulti.

Az ulti háromszemélyes, magyar kártyával játszott stratégiai, ütésvivő kártyajáték. A játékmotornak pontosan kell kezelnie a licitálást, a vállalásokat, a lapkijátszást, az ütéseket és a pontozást.

Későbbi játékok:

- Snapszer.
- 66.
- Zsírozás.
- Makaó.
- Egyéb hagyományos magyar kártyajátékok.

Fontos, hogy minden játék önálló, tesztelhető játékmotorral rendelkezzen, miközben a platform közös felhasználói, közösségi és gamification-rendszert használ.

A játékok szabályváltozatait külön kell dokumentálni és konfigurálni. Nem feltételezhető, hogy minden közösség ugyanazt a szabályrendszert használja.

## 2.3. Célcsoportok

### A. Meglévő ultis közösség

Jellemző igények:

- Megbízható online játék.
- Ismerős szabályok.
- Jó játékélmény.
- Barátokkal való játék.
- Versenyzési lehetőség.
- A hagyományos játékkultúra megőrzése.

### B. Fiatalabb generáció

Tesztelendő hipotézisek:

- A társasági élmény vonzóbb lehet, mint maga a hagyományos játék.
- A kompetenciafejlődés és a versengés motiváló lehet.
- A játék akkor könnyebben befogadható, ha modern, könnyen tanulható formában jelenik meg.
- A baráti meghívás és az együtt játszás erős belépési pont lehet.
- A rövid, interaktív stratégiai feladványok alkalmasak lehetnek a figyelem felkeltésére.

Ezek nem bizonyított piackutatási eredmények. Validálandó hipotézisek.

### C. Generációk összekapcsolása

Lehetséges egyedi értékajánlat:

A tapasztalt játékosok tudását összekapcsolni a fiatalabb generáció digitális és közösségi szokásaival.

Például:

- Tapasztalt ultisok mentorálhatnak kezdőket.
- Közös klubok jöhetnek létre.
- A fiatalok és idősebb játékosok együtt vehetnek részt versenyeken.
- A platform dokumentálhatja a fejlődést és a közös eredményeket.

---

# 3. Gamification-stratégia

## 3.1. Alapelv

A gamification ne pusztán pontokat, badge-eket és ranglistákat jelentsen.

A fő motivációs tényezők:

1. Mastery – valódi készségfejlődés.
2. Social belonging – közösséghez tartozás.
3. Winnable competition – elérhető és motiváló verseny.
4. Completion – célok teljesítése.
5. Anticipation – várakozás és következő kihívás.
6. Identity – játékosidentitás és közösségi szerep.

A pontok, jelvények és ranglisták csak ezeket támogató másodlagos eszközök legyenek.

## 3.2. Mastery – készségfejlődés

Ez az egyik legfontosabb motivációs pillér.

A felhasználó ne csak azt lássa, hogy nyert vagy veszített, hanem azt is, hogy miben fejlődött.

Lehetséges képességterületek:

- Licitálási döntések.
- Lapkövetés.
- Kockázatkezelés.
- Ütésstratégia.
- Vállalások megértése.
- Partnerrel való együttműködés, ahol az adott játékmód ezt megköveteli.
- Ellenfélhez és játékszituációhoz való alkalmazkodás.

### Skill Profile

Minden játékos rendelkezhet egy képességprofillal.

Például:

- Licitálás: 72/100.
- Lapkövetés: 65/100.
- Kockázatkezelés: 81/100.
- Stratégiai döntések: 74/100.

Ezek kezdetben egyszerű, transzparens mutatók lehetnek. Nem szabad hamis pontosságot sugallni.

A képességértékelés nem alapulhat kizárólag a parti végeredményén.

Egy jó döntés is vezethet veszteséghez, és egy rossz döntés is eredményezhet győzelmet.

A hosszabb távú cél egy olyan értékelési rendszer, amely szimulációval vagy megfelelő referenciahelyzetekkel becsüli meg a döntések minőségét.

### Parti utáni elemzés

Minden befejezett parti után:

- Fontos döntési helyzetek azonosítása.
- Hibás vagy kockázatos döntések bemutatása.
- Alternatív döntések ismertetése.
- Tanulási javaslatok.
- Egy-két konkrét fejlesztési pont.

Az AI magyarázhatja a döntéseket, de a szabályok és a matematikailag meghatározható eredmények forrása mindig a determinisztikus játékmotor és a rögzített játéknapló legyen.

## 3.3. Ulti Academy

Interaktív tanulási rendszer.

Nem egy hosszú, statikus szabálykönyv.

Lehetséges tanulási folyamat:

1. A játék céljának megismerése.
2. Lapok és alapszabályok.
3. Első licitálási döntések.
4. Egyszerű játékszituációk.
5. Gyakorlópartik.
6. Gyakori hibák.
7. Önálló játék.
8. Első verseny.

Az Academy modulnak adaptívnak kell lennie: a játékos aktuális tudásszintjéhez igazítsa a következő feladatokat.

## 3.4. Daily Hand – napi stratégiai feladvány

Minden nap egy érdekes játékhelyzet.

A felhasználó:

- Megkapja a lapokat és a játékhelyzetet.
- Meghoz egy döntést.
- Megkapja a helyes vagy ajánlott megoldás magyarázatát.
- Összehasonlíthatja döntését más játékosokéval.
- Megnézheti a stratégiai indoklást.
- Megoszthatja a feladványt barátaival.

Ez egyszerre lehet:

- Tanulási funkció.
- Napi visszatérési motiváció.
- Social media tartalomforrás.
- Organikus felhasználószerzési csatorna.

A feladványoknak ellenőrzött, determinisztikus játékszituációkból kell származniuk.

## 3.5. Winnable Competition

A globális ranglista önmagában nem feltétlenül motiváló.

Egy kezdő játékos számára egy több ezer fős ranglista könnyen elérhetetlennek tűnhet.

Ezért különböző versenyszinteket kell kialakítani:

- Kezdő liga.
- Középhaladó liga.
- Haladó liga.
- Mesteri liga.
- Baráti társaságok ranglistája.
- Egyetemi ranglisták.
- Városi vagy klubranglisták.

A játékosok hasonló tudásszintű ellenfelekkel versenyezhessenek.

A versenyek lehetnek:

- Heti.
- Havi.
- Szezonális.
- Klubalapú.
- Baráti társaságok közötti.

A rangsorolásnál figyelembe kell venni a játékosok tudásszintjét, aktivitását és a versenyrendszer integritását.

## 3.6. Rivalries

A rendszer megjegyzi a visszatérő ellenfeleket.

Például:

- Leggyakoribb ellenfél.
- Egymás elleni eredmények.
- Utolsó öt parti.
- Legutóbbi győztes.
- Visszavágó meghívása.

Ez személyesebb versengést teremt, mint egy anonim globális ranglista.

## 3.7. Completion – célok és teljesítések

Heti célok például:

- 3 befejezett parti.
- 2 új licitálási szituáció megoldása.
- 1 parti elemzése.
- 1 magasabb tudásszintű ellenfél elleni játék.
- 1 új vállalás vagy szabály megtanulása.
- 1 barát meghívása.

A célok a fejlődést és a közösségi aktivitást támogassák.

Nem szabad büntető mechanikákat alkalmazni.

Különösen kerülendő a kényszerítő streak, amely a motivációból kötelességet vagy szorongást csinál.

A napi aktivitás helyett a heti rugalmasság legyen az alap.

## 3.8. Anticipation – várakozás

Lehetséges mechanikák:

- Heti stratégiai kihívás.
- Havi klubverseny.
- Szezonvégi összefoglaló.
- Visszavágó lehetőségek.
- Kiemelt Daily Hand.
- Közösségi események.

Kerülendő:

- Lootbox.
- Pénzért vásárolható véletlen jutalom.
- FOMO-alapú kényszerítés.
- Manipulatív értesítések.

## 3.9. Achievement és jutalmazás

A badge-ek és achievementek létezhetnek, de jelentésük legyen.

Példák:

- Első befejezett parti.
- Első sikeres vállalás.
- 10 különböző stratégiai feladvány megoldása.
- Első klubverseny.
- Első mentorált játékos.
- 100 befejezett parti.
- 10 különböző ellenfél legyőzése.

A jutalmak elsősorban:

- Kozmetikai elemek.
- Profilkeretek.
- Kártyahátlapok.
- Klubjelvények.
- Profilcímek.

A kompetencia és a közösségi identitás fontosabb, mint a virtuális jutalmak mennyisége.

---

# 4. Felhasználószerzés – hogyan vonjuk be az embereket?

## 4.1. Alapelv

Nem pusztán az ultit kell reklámozni.

A cél a stratégiai játékélmény, a társasági élmény és a generációk közötti kapcsolat bemutatása.

A marketingnek önmagában is értéket kell adnia.

## 4.2. Elsődleges acquisition csatornák

### A. Rövid videós tartalom

Platformok:

- TikTok.
- Instagram Reels.
- YouTube Shorts.

A tartalomgyártás automatizált pipeline-ból történjen.

Az alapító nem szeretne rendszeresen videókat készíteni vagy kézzel vágni. Legfeljebb az elkészült anyagok ellenőrzését és esetenkénti javítását vállalja.

### Tartalomformátumok

1. Stratégiai feladványok.
2. Gyakori játékoshibák.
3. Ultioktatás.
4. Érdekes játékszituációk.
5. Generációk közötti játék.
6. Magyar kártyakultúra.
7. Termékdemók.
8. Közösségi kihívások.

Példák:

- „Te melyik lapot játszanád ki?”
- „Meg tudod nyerni ezt a helyzetet?”
- „Ezért veszítik el a kezdők ezt a partit.”
- „A nagypapád tud valamit, amit te még nem.”
- „Három döntés, amit minden ultisnak ismernie kell.”

### B. Egyetemi challenge

Különösen érdekes tesztelési lehetőség.

Lehetséges folyamat:

1. Egyetemi vagy kollégiumi közösség bevonása.
2. Kezdő oktatóest.
3. Baráti társaságok létrehozása.
4. Egyetemi liga.
5. Online és offline eredmények összekapcsolása.
6. Visszatérő szezonok.

### C. Bring Your Friends

Az ulti háromszemélyes, ezért a meghívási mechanika erre épüljön.

Egy felhasználó két barátját meghívhatja, így létrejön egy teljes háromfős asztal.

Ha nincs elegendő játékos, lehetőség legyen AI-ellenfélre vagy várólistára.

A meghívás ne csak referral link legyen, hanem közvetlen játékélményhez kapcsolódjon.

### D. Közösségi csoportok

- Meglévő ultis közösségek.
- Facebook-csoportok.
- Helyi klubok.
- Egyetemi társaságok.
- Offline kártyás események.

A meglévő közösségek bevonása fontos, mert már rendelkeznek a játék iránti érdeklődéssel.

## 4.3. Automatikus content workflow

A Growth Agent minden héten tartalomtervet készít.

A tartalomgyártási folyamat:

1. Research Agent témákat és trendeket keres.
2. Game Design Agent validálja a játékhelyzeteket.
3. Content Agent megírja a koncepciót és a szkriptet.
4. Visual Agent elkészíti a képeket és grafikai elemeket.
5. Video Agent összeállítja a videót.
6. Caption Agent elkészíti a feliratot, leírást és platformonkénti szöveget.
7. Quality Agent ellenőrzi a tartalmat.
8. Az alapító jóváhagyja vagy visszaküldi javításra.
9. A rendszer publikálja, ahol a platform API-ja ezt lehetővé teszi.
10. A Growth Agent elemzi az eredményeket.

A videókat automatikusan kell összeállítani, például FFmpeg vagy Remotion segítségével.

Képalkotáshoz ComfyUI vagy más, megfelelő licencű generatív eszköz használható.

A felhasznált eszközöknek lehetőség szerint ingyenes vagy self-hosted alternatívákkal kell rendelkezniük.

---

# 5. Retention – hogyan tartsuk meg a felhasználókat?

A megtartás nem egyetlen funkción múlik.

A cél egy olyan rendszer, amelyben a játékosnak több, egymást erősítő oka van visszatérni.

## 5.1. Retention mechanikák

| Mechanika | Milyen motivációt támogat? |
|---|---|
| Daily Hand | Tanulás és kíváncsiság |
| Ulti Academy | Kompetenciafejlődés |
| Skill Profile | Saját fejlődés |
| Heti célok | Teljesítés |
| Baráti társaság | Közösségi kötődés |
| Privát klub | Tartós csoportidentitás |
| Ligák | Versengés |
| Rivalries | Személyes motiváció |
| Heti kihívások | Anticipation |
| Szezonösszegzés | Haladás és identitás |
| Mentorprogram | Közösségi szerep |
| Új játékok | Felfedezés |

## 5.2. Felhasználói journey

A kívánt felhasználói út:

1. Discovery – találkozik a tartalommal.
2. Curiosity – érdekesnek találja a játékhelyzetet.
3. First success – megold egy feladványt vagy megérti az alapokat.
4. First game – befejezi az első partit.
5. Social activation – meghívja barátait vagy csatlakozik egy társasághoz.
6. Competition – kipróbálja a ligát vagy kihívást.
7. Mastery – elkezd tudatosan fejlődni.
8. Identity – kialakul a játékosidentitása.
9. Commitment – rendszeresen visszatér.

### User Journey Mermaid

```mermaid
flowchart TD
    A["Social media / ajánlás"] --> B["Landing page"]
    B --> C["Regisztráció"]
    C --> D["Ulti Academy"]
    D --> E["Első sikerélmény"]
    E --> F["Első befejezett parti"]
    F --> G["Barát meghívása"]
    G --> H["Privát asztal / klub"]
    H --> I["Liga és kihívások"]
    I --> J["Skill Profile és fejlődés"]
    J --> K["Közösségi identitás"]
    K --> L["Visszatérő játékos"]
    L --> M["Új játékos meghívása"]
    M --> A
```

## 5.3. Retention hipotézisek

Tesztelendő kérdések:

- A játékosok inkább a fejlődés vagy a társaság miatt térnek vissza?
- A Daily Hand növeli a későbbi játékindítások számát?
- A privát asztalok jobb retentiont eredményeznek-e, mint az anonim matchmaking?
- A heti célok növelik-e a visszatérést anélkül, hogy kötelességérzetet okoznának?
- A parti utáni elemzés növeli-e a játékosok kompetenciaérzetét?
- A ligák és a rivalries javítják-e a hosszú távú megtartást?

Ezeket külön kísérletekkel kell mérni.

---

# 6. Termékanalitika és mérési rendszer

A platformot már az első verziótól mérhetőre kell építeni.

Nem elegendő a regisztrációk számát figyelni.

A teljes felhasználói életciklust követni kell.

## 6.1. Acquisition metrikák

- Weboldallátogatók.
- Regisztrációk.
- Regisztrációs konverzió.
- Social media elérés.
- Videónézési arány.
- Videómegtekintésből weboldalra érkezők.
- Meghívási források.
- Organikus és fizetett forgalom elkülönítése.

## 6.2. Activation metrikák

- Academy megkezdése.
- Academy befejezése.
- Első játék elindítása.
- Első parti befejezése.
- Első barát meghívása.
- Első privát asztal létrehozása.
- Első Daily Hand megoldása.

Kiemelt metrika:

**First Completed Game Rate:** a regisztrált felhasználók közül hányan fejeznek be legalább egy partit.

## 6.3. Engagement metrikák

- Befejezett partik száma.
- Heti aktív játékosok.
- Egy játékosra jutó partik.
- Napi feladványok megoldása.
- Heti célok teljesítése.
- Baráti játékok aránya.
- Privát asztalok használata.
- Klubaktivitás.
- Parti utáni elemzések megnyitása.

## 6.4. Retention metrikák

- D1 retention.
- D7 retention.
- D30 retention.
- Heti aktív játékosok.
- Havi aktív játékosok.
- Visszatérő játékosok aránya.
- Első parti utáni visszatérés.
- Közösségbe belépők retentionje.
- Baráti asztalt használók retentionje.

A retentiont kohorszok alapján kell vizsgálni.

## 6.5. Social metrikák

- Meghívások száma.
- Meghívás elfogadási arány.
- Meghívottak első partijának aránya.
- Baráti társaságok száma.
- Aktív klubok száma.
- Klubtagok aktivitása.
- Visszavágók száma.
- Organikus ajánlások.

Kiemelt metrika:

**Invitation-to-Game Conversion:** a meghívott játékosok közül hányan jutnak el az első befejezett partiig.

## 6.6. Mastery metrikák

- Academy fejlődési szintek.
- Feladványok megoldási aránya.
- Stratégiai döntések minősége.
- Képességprofil változása.
- Parti utáni elemzések használata.
- Azonos hibák ismétlődése.
- Magasabb szintű ellenfelek elleni játék.

A fejlődési mutatókat nem szabad kizárólag a győzelmi arányból levezetni.

## 6.7. Monetizációs metrikák

Lehetséges üzleti modellek:

- Freemium előfizetés.
- Prémium statisztikák.
- Haladó elemzések.
- Klub-előfizetés.
- Fizikai termékek.
- Offline események.
- Szponzoráció.
- Későbbi partneri együttműködések.

Mérendő:

- Free-to-paid konverzió.
- MRR.
- ARPPU.
- Churn.
- LTV.
- CAC.
- Előfizetési megtartás.
- Klub-előfizetések száma.

Az árak és konverziós arányok kezdetben hipotézisek, amelyeket validálni kell.

## 6.8. Javasolt eseményséma

Minden fontos felhasználói interakció eseményként kerüljön rögzítésre.

Példák:

```text
user_registered
onboarding_started
academy_started
academy_completed
lesson_completed
daily_hand_viewed
daily_hand_answered
game_created
game_started
game_completed
game_abandoned
friend_invited
invitation_accepted
club_created
club_joined
rematch_requested
league_joined
weekly_goal_completed
post_game_analysis_viewed
subscription_started
subscription_cancelled
```

Az eseményekhez releváns tulajdonságok:

- user_id
- session_id
- game_id
- game_type
- event_timestamp
- acquisition_source
- experience_level
- game_mode
- club_id, ha releváns
- experiment_variant, ha releváns

Személyes adatokat csak szükséges mértékben tároljunk.

## 6.9. Kísérletezés

A rendszernek lehetőséget kell biztosítania különböző onboarding- és retention-mechanikák tesztelésére.

Három első hipotézis:

**A – Mastery-first onboarding**

A felhasználó először megtanul egy stratégiai alapot, majd gyakorlóhelyzetet kap.

**B – Social-first onboarding**

A felhasználó először barátokat hív meg, vagy egy közös asztalhoz csatlakozik.

**C – Competition-first onboarding**

A felhasználó először egy egyszerű kihívást és kezdő ligát próbál ki.

Mérni kell:

- Onboarding completion.
- Első befejezett parti.
- D7 retention.
- Meghívások.
- Heti játékaktivitás.

Nem feltételezhető előre, hogy melyik lesz a nyertes változat.

---

# 7. AI-agent szervezeti struktúra

A vállalkozás működését különböző AI-agent szerepkörök támogatják.

Nem feltétlenül kell minden szerephez külön modellt futtatni. Egy közös agent-runtime több specializált agentet is kezelhet, külön promptokkal, eszközökkel és jogosultságokkal.

## 7.1. Agentek

### 1. Orchestrator Agent

Feladata:

- A teljes rendszer koordinálása.
- Feladatok kiosztása.
- Agentek eredményeinek összegyűjtése.
- Workflow-k indítása.
- Hibakezelés.
- Jóváhagyások kezelése.
- Heti összefoglalók elkészítése.

### 2. Business & Strategy Agent

Feladata:

- Üzleti modell.
- Versenytársfigyelés.
- Piaci kutatás.
- Árazási hipotézisek.
- Bevételi forgatókönyvek.
- Költségbecslések.
- Stratégiai javaslatok.

Minden piaci állításnál forrásokat és bizonytalanságot kell megadnia.

### 3. Research & Community Insight Agent

Feladata:

- Közösségi visszajelzések feldolgozása.
- Felhasználói interjúk rendszerezése.
- Visszatérő problémák felismerése.
- Közösségi igények csoportosítása.
- Pain point hipotézisek készítése.

### 4. Product & UX Agent

Feladata:

- User journey.
- Onboarding.
- Feature prioritizálás.
- UX-javaslatok.
- Funkcionális specifikációk.
- Retention mechanikák tervezése.

### 5. Game Design Agent

Feladata:

- Játékszabályok dokumentálása.
- Játékszituációk létrehozása.
- Oktatási tartalmak.
- Daily Hand feladványok.
- Játékmotor tesztesetei.
- Szabályváltozatok kezelése.

A szabályok helyességéért nem az AI, hanem a tesztelt játékmotor felel.

### 6. Engineering & QA Agent

Feladata:

- Kódolási feladatok.
- GitHub issue-k.
- Pull requestek.
- Hibakeresés.
- Tesztek generálása.
- Code review.
- Staging és release előkészítése.

### 7. Growth & Content Agent

Feladata:

- Tartalomstratégia.
- Videóötletek.
- Szkriptek.
- Képgenerálási promptok.
- Videógyártási workflow.
- Social media szövegek.
- Kampányok.
- Publikálási folyamat.
- Kampányeredmények elemzése.

### 8. Data & Experiment Agent

Feladata:

- Analytics.
- Funnel elemzés.
- Retention.
- Kohorszok.
- Kísérletek.
- KPI riportok.
- Anomáliák felismerése.
- Fejlesztési javaslatok.

### 9. Community Operations Agent

Feladata:

- Közösségi aktivitás figyelése.
- Klubok aktivitásának elemzése.
- Eseményjavaslatok.
- Moderációs segítség.
- Közösségi kérdések összegzése.
- Mentorprogram támogatása.

---

# 8. Agent workflow és vállalkozási loop

A rendszer három fő loopból áll.

1. Business loop.
2. Product loop.
3. Growth loop.

Ezeket közös adatbázis és Orchestrator kapcsolja össze.

## 8.1. Teljes rendszerarchitektúra

```mermaid
flowchart TD
    F["Alapító / Product Owner"] --> O["Orchestrator Agent"]

    O --> B["Business Agent"]
    O --> P["Product Agent"]
    O --> G["Growth Agent"]
    O --> C["Community Agent"]
    O --> D["Data Agent"]
    O --> E["Engineering Agent"]
    O --> R["Research Agent"]
    O --> GD["Game Design Agent"]

    B <--> K[("Közös tudásbázis")]
    P <--> K
    G <--> K
    C <--> K
    D <--> K
    E <--> K
    R <--> K
    GD <--> K

    B --> H["Üzleti hipotézisek"]
    P --> I["Roadmap"]
    G --> J["Tartalom és kampányok"]
    C --> L["Közösségi aktivitás"]
    D --> M["Metrikák és insightok"]
    E --> N["Fejlesztés és tesztelés"]
    R --> Q["Felhasználói kutatás"]
    GD --> S["Játéktartalom és szabályok"]

    H --> O
    I --> O
    J --> O
    L --> O
    M --> O
    N --> O
    Q --> O
    S --> O

    O --> A["Jóváhagyási pontok"]
    A --> F
```

## 8.2. Business loop

A vállalkozási működés heti ciklusa:

```mermaid
flowchart TD
    A["Heti workflow indítása"] --> B["Research Agent"]
    B --> C["Piaci és közösségi jelek"]
    C --> D["Business Agent"]
    D --> E["Üzleti hipotézisek"]
    E --> F["Product Agent"]
    F --> G["Prioritási lista"]
    G --> H["Data Agent"]
    H --> I["Metrikák és problémák"]
    I --> J["Growth Agent"]
    J --> K["Kísérlet és kampányterv"]
    K --> L["Orchestrator összefoglaló"]
    L --> M{"Alapítói jóváhagyás?"}
    M -->|Nem| N["Módosítás vagy elvetés"]
    N --> D
    M -->|Igen| O["Végrehajtás"]
    O --> P["Mérés"]
    P --> Q["Eredmények tudásbázisba"]
    Q --> A
```

Minden hipotézishez kötelezően tartozzon:

- Feltételezés.
- Célzott felhasználói probléma.
- Tesztelési módszer.
- Sikerességi metrika.
- Eredmény.
- Következő döntés.

## 8.3. Product loop

```mermaid
flowchart TD
    A["Játékos belép"] --> B["Onboarding"]
    B --> C["Első játék"]
    C --> D["Játékesemények rögzítése"]
    D --> E["Analytics és adatbázis"]
    E --> F["Data Agent"]
    F --> G["Drop-off és retention elemzés"]
    G --> H["Product Agent"]
    H --> I["Fejlesztési hipotézis"]
    I --> J["Engineering Agent"]
    J --> K["Implementáció"]
    K --> L["Automatikus tesztek"]
    L --> M{"Teszt sikeres?"}
    M -->|Nem| J
    M -->|Igen| N["Staging és jóváhagyás"]
    N --> O["Release"]
    O --> P["Változás hatásának mérése"]
    P --> F
```

## 8.4. Growth loop

```mermaid
flowchart TD
    A["Growth Agent: heti tartalomterv"] --> B["Research: trendek és témák"]
    B --> C["Game Design: játékhelyzet validálása"]
    C --> D["Content Agent: koncepció és szkript"]
    D --> E["Visual Agent: képek és grafika"]
    E --> F["Video Agent: videó összeállítása"]
    F --> G["Caption Agent: felirat és leírás"]
    G --> H["Quality Agent: ellenőrzés"]
    H --> I{"Megfelel a minőségnek?"}
    I -->|Nem| D
    I -->|Igen| J["Jóváhagyás"]
    J --> K["Publikálás"]
    K --> L["Elérés és konverziós adatok"]
    L --> M["Growth Agent: elemzés"]
    M --> A
```

## 8.5. Teljes automatizációs architektúra

```mermaid
flowchart TB
    subgraph UI["Vezérlőfelület"]
        DASH["Founder Dashboard"]
        APPROVE["Jóváhagyások"]
        REPORT["Heti riport"]
    end

    subgraph ORCH["Orchestration"]
        TRIGGER["Cron / Webhook / Event"]
        ROUTER["Orchestrator"]
        QUEUE["Feladatqueue"]
    end

    subgraph AGENTS["Agentek"]
        A1["Business"]
        A2["Research"]
        A3["Product"]
        A4["Game Design"]
        A5["Engineering"]
        A6["Growth"]
        A7["Community"]
        A8["Data"]
    end

    subgraph TOOLS["Toolok"]
        T1["Web Research"]
        T2["Supabase"]
        T3["PostHog"]
        T4["GitHub"]
        T5["Image Generation"]
        T6["Video Assembly"]
        T7["Social APIs"]
        T8["Notifications"]
    end

    subgraph DATA["Közös adattárolás"]
        DB[("PostgreSQL")]
        KB[("Knowledge Base")]
        LOG[("Agent Logs")]
        ASSET[("Media Assets")]
    end

    DASH --> ROUTER
    TRIGGER --> ROUTER
    ROUTER --> QUEUE
    QUEUE --> AGENTS
    AGENTS <--> TOOLS
    TOOLS <--> DATA
    AGENTS <--> DATA
    ROUTER --> APPROVE
    ROUTER --> REPORT
    APPROVE --> ROUTER
```

---

# 9. Technológiai architektúra

A konkrét technológiai választást az Antigravity környezetében rendelkezésre álló eszközökhöz kell igazítani.

Kiindulási javaslat:

| Terület | Javasolt technológia |
|---|---|
| Frontend | Next.js + TypeScript |
| UI | Tailwind CSS + shadcn/ui |
| Backend | Supabase |
| Adatbázis | PostgreSQL |
| Auth | Supabase Auth |
| Realtime | Supabase Realtime |
| Analytics | PostHog |
| Hibakövetés | Sentry |
| Verziókezelés | GitHub |
| Automatizáció | n8n vagy Activepieces |
| Lokális LLM | Ollama |
| Képgenerálás | ComfyUI |
| Videógyártás | FFmpeg / Remotion |
| Hosting | Vercel vagy megfelelő alternatíva |

Ezek javasolt opciók, nem kötelező technológiák. A meglévő Antigravity környezethez és a tényleges erőforrásokhoz kell igazítani őket.

## 9.1. Agentek technikai kialakítása

Minden agent rendelkezzen:

- Egyedi szerepkörrel.
- Rendszerutasítással.
- Engedélyezett tool-listával.
- Strukturált input/output sémával.
- Futási limittel.
- Hibakezeléssel.
- Naplózással.
- Jogosultságokkal.

Nem szükséges minden agenthez külön AI-modell vagy külön szerver.

A cél egy moduláris, könnyen bővíthető rendszer.

## 9.2. Közös adatbázis

A központi adatmodellben legalább a következő logikai entitások legyenek:

- users
- profiles
- games
- game_sessions
- game_events
- game_variants
- clubs
- club_members
- friendships
- invitations
- leagues
- seasons
- leaderboards
- achievements
- player_skills
- daily_hands
- daily_hand_attempts
- learning_progress
- subscriptions
- analytics_events
- experiments
- experiment_assignments
- content_ideas
- content_assets
- content_publications
- agent_tasks
- agent_runs
- agent_outputs
- approvals
- knowledge_documents

A tényleges adatbázis-sémát normalizáltan, migrációkkal, jogosultságokkal és RLS-szabályokkal kell megtervezni.

## 9.3. Játékmotor

A játékmotor kritikus komponens.

Követelmények:

- Determinisztikus működés.
- Szerveroldali szabályvalidáció.
- Privát lapinformációk kezelése.
- Eseményalapú játéknapló.
- Visszajátszhatóság.
- Szabályváltozatok.
- Automatizált tesztek.
- Integritás és csalás elleni védelem.

Az AI-agent nem helyettesítheti a játékmotort.

Az AI feladata lehet:

- Oktatás.
- Magyarázat.
- Elemzés.
- Feladványok előkészítése.
- Tartalomgenerálás.

A játék szabályosságáról kizárólag a determinisztikus játékmotor döntsön.

---

# 10. Agent governance és autonómia

A rendszerben három autonómiaszintet használjunk.

| Szint | Működés | Példa |
|---|---|---|
| A – Automatikus | Önálló, alacsony kockázatú művelet | Riport, metrikaelemzés |
| B – Jóváhagyásos | Előkészít, de jóváhagyást kér | Social publikálás, roadmap-változás |
| C – Korlátozott végrehajtás | Előre meghatározott szabályokkal végrehajt | Tesztfuttatás, issue létrehozás |

Kezdetben jóváhagyást igényeljen:

- Production release.
- Éles adatbázis-módosítás.
- Pénzügyi tranzakció.
- Tömeges felhasználói kommunikáció.
- Social media publikálás.
- Üzleti modell vagy árazás módosítása.
- Jogosultságok megváltoztatása.

Minden agenttevékenység legyen naplózva.

Az agentek ne hajthassanak végre tetszőleges shell-parancsokat vagy destruktív műveleteket korlátozás nélkül.

A rendszer rendelkezzen:

- Retry logikával.
- Timeouttal.
- Költséglimittel.
- Idempotens műveletekkel.
- Hibakezeléssel.
- Feladatállapotokkal.
- Auditloggal.

---

# 11. Üzleti modell

A hosszú távú cél egy fenntartható, havi 1–3 millió forint vagy magasabb profitot termelő vállalkozás.

Lehetséges bevételi források:

## Freemium

Az alapvető játékélmény ingyenes.

Prémium funkciók:

- Részletes statisztikák.
- Haladó parti elemzés.
- Extra fejlődési funkciók.
- Személyre szabott tanulási útvonalak.
- Extra kozmetikai elemek.

## Klub-előfizetés

- Privát klub.
- Saját ranglista.
- Klubversenyek.
- Eseményszervezés.
- Klubstatisztikák.

## Offline események

- Ultiestek.
- Klubversenyek.
- Egyetemi bajnokságok.
- Generációk közötti események.

## További lehetőségek

- Fizikai kártyatermékek.
- Szponzoráció.
- Partneri együttműködések.
- Később más kártyajátékok.

Az árazás és a monetizációs mechanikák validálandó hipotézisek.

Kezdetben ne legyen pénztét, pénzdíj vagy pénzre váltható token. Pénzdíjas konstrukció előtt magyar szerencsejáték-jogban jártas szakértő írásos jogi minősítése szükséges.

---

# 12. Fejlesztési prioritások

Az architektúrában már az első verzióban jelenjen meg a teljes termék és agentrendszer, de a funkciók megvalósítását prioritás szerint kell ütemezni.

## P0 – Core platform

- Felhasználói regisztráció.
- Profil.
- Ulti játékmotor.
- Háromfős online játék.
- Privát asztalok.
- AI-gyakorlás.
- Alapvető matchmaking.
- Ulti Academy.
- Eseményalapú analytics.
- Alapvető közösségi funkciók.
- Orchestrator és agent-regiszter.
- Közös adattárolás.
- Founder Dashboard alapjai.

## P1 – Retention és fejlődés

- Daily Hand.
- Parti utáni elemzés.
- Skill Profile.
- Heti célok.
- Baráti társaságok.
- Kezdő liga.
- Meghívási rendszer.
- Retention dashboard.
- Automatikus heti riport.

## P2 – Growth és közösség

- Klubok.
- Rivalries.
- Szezonok.
- Egyetemi bajnokságok.
- Mentorprogram.
- Automatikus tartalomgyártás.
- Videó-összeállítás.
- Social publikálási workflow.

## P3 – Üzleti bővítés

- Prémium előfizetés.
- Klub-előfizetés.
- További kártyajátékok.
- Haladó statisztikák.
- Közösségi események.
- Szponzorációs lehetőségek.

A teljes rendszer moduláris legyen, hogy a későbbi funkciók ne igényeljenek alapvető architekturális újraírást.

---

# 13. Validáció és sikerességi kritériumok

A termék fejlesztése mellett folyamatosan validálni kell az üzleti és felhasználói hipotéziseket.

## Első validációs célok

- 30–40 felhasználói interjú.
- 10–15 tapasztalt ultis.
- 10–15 fiatalabb potenciális játékos.
- 5–10 klub- vagy versenyszervező.
- Első 50–100 tesztelő.
- Első működő online játék.
- Első baráti társaságok.
- Első visszatérő játékosok.

## Kezdeti belső célértékek

Ezek tesztelendő célok, nem iparági benchmarkok:

- 100 regisztrált felhasználó.
- 70 legalább egyszer játszó felhasználó.
- 40–50 heti aktív felhasználó.
- D30 retention: 20–25% vagy magasabb.
- Heti 100 befejezett parti.
- 10–15 felhasználó, aki tényleges fizetési hajlandóságot mutat.

A számok alapján dönteni kell arról, hogy mely funkciókat érdemes továbbfejleszteni.

---

# 14. Automatizációs ütemezés

A rendszernek eseményvezérelt és ütemezett workflow-kat is támogatnia kell.

| Gyakoriság | Feladat |
|---|---|
| Naponta | Hibák és visszajelzések feldolgozása |
| Naponta | Játékosaktivitás elemzése |
| Naponta | Daily Hand előkészítése |
| Hetente | Business riport |
| Hetente | Product prioritások |
| Hetente | Growth tartalomterv |
| Hetente | Videók és posztok előállítása |
| Hetente | Retention és funnel elemzés |
| Release után | QA és metrikák ellenőrzése |
| Havonta | Monetizáció és üzleti modell felülvizsgálata |

---

# 15. Founder Dashboard

Az alapító egyetlen központi felületen lássa a vállalkozás működését.

Szükséges dashboard modulok:

## Business Overview

- Regisztrált felhasználók.
- Aktív felhasználók.
- MRR.
- Költségek.
- Bevételi trendek.
- Üzleti hipotézisek.

## Product Overview

- Funnel.
- Activation.
- Retention.
- Befejezett partik.
- Legfontosabb drop-off pontok.
- Hibák.
- Roadmap.

## Growth Overview

- Tartalomötletek.
- Elkészült videók.
- Jóváhagyásra váró posztok.
- Publikált tartalmak.
- Elérés.
- Konverzió.

## Community Overview

- Aktív klubok.
- Aktív társaságok.
- Meghívások.
- Közösségi visszajelzések.
- Események.

## Agent Operations

- Futó agentfeladatok.
- Befejezett feladatok.
- Sikertelen futások.
- Token- és API-költségek.
- Jóváhagyásra váró műveletek.
- Agentnaplók.

---

# 16. Projektstruktúra – javasolt kiindulási modell

```text
card-platform/
│
├── apps/
│   ├── web/
│   └── founder-dashboard/
│
├── packages/
│   ├── game-engine/
│   ├── shared-types/
│   ├── analytics/
│   └── agent-contracts/
│
├── agents/
│   ├── orchestrator/
│   ├── business/
│   ├── research/
│   ├── product/
│   ├── game-design/
│   ├── engineering/
│   ├── growth/
│   ├── community/
│   └── data/
│
├── workflows/
│   ├── business-loop/
│   ├── product-loop/
│   ├── growth-loop/
│   ├── content-generation/
│   └── weekly-report/
│
├── prompts/
│
├── tests/
│
├── docs/
│   ├── product-strategy.md
│   ├── gamification.md
│   ├── user-journey.md
│   ├── analytics-spec.md
│   ├── agent-architecture.md
│   ├── workflow-diagrams.md
│   └── technical-architecture.md
│
└── infrastructure/
```

Ez csak javasolt logikai struktúra. A tényleges Antigravity-projekt és a meglévő repository állapota alapján kell kialakítani.

---

# 17. Feladat az Orchestrator Agent számára

**FONTOS: A dokumentum áttekintése után ne kezdj automatikusan teljes körű implementációba. Először készíts megvalósíthatósági elemzést, és beszéld át az architektúrát a projekt tulajdonosával.**

A következő feladatokat végezd el:

## 1. Meglévő környezet felmérése

- Vizsgáld meg a jelenlegi repositoryt.
- Ismerd meg a meglévő agenteket.
- Vizsgáld meg az elérhető toolokat.
- Nézd meg, milyen automatizációs és modellezési lehetőségek állnak rendelkezésre.
- Azonosítsd a már meglévő és újrahasznosítható komponenseket.
- Ne írj felül meglévő működő rendszereket indoklás nélkül.

## 2. Megvalósíthatósági elemzés

Minden fő funkciónál értékeld:

- Technikailag megvalósítható-e?
- Milyen agent szükséges hozzá?
- Milyen tool szükséges hozzá?
- Milyen külső API vagy szolgáltatás kell?
- Megvalósítható-e ingyenes vagy self-hosted eszközökkel?
- Milyen költségekkel járhat?
- Milyen biztonsági kockázatok vannak?
- Mely részek igényelnek manuális beavatkozást?
- Mely részek automatizálhatók teljesen?

Külön vizsgáld meg az Antigravity CLI saját agent- és workflow-képességeit. Ne feltételezd automatikusan, hogy külön n8n vagy más orchestration platform szükséges.

## 3. Architektúra-javaslat

Készíts egy konkrét technikai architektúrát:

- Agent registry.
- Orchestrator.
- Agentek közötti kommunikáció.
- Toolhozzáférések.
- Közös adatbázis.
- Tudásbázis.
- Task queue.
- Workflow engine.
- Logging.
- Error handling.
- Approval rendszer.
- Költségfigyelés.

Mutasd meg, mely komponenseket kezelheti az Antigravity közvetlenül, és melyekhez kell külső infrastruktúra.

## 4. Agentenkénti specifikáció

Minden agenthez készíts:

- Szerepkör.
- Felelősségi kör.
- System prompt.
- Elérhető toolok.
- Tiltott műveletek.
- Input schema.
- Output schema.
- Workflow-kapcsolatok.
- Hibakezelés.
- Autonómiaszint.

## 5. Adatmodell

Készíts konkrét adatbázis-tervet:

- Táblák.
- Kapcsolatok.
- Kulcsok.
- Indexek.
- RLS-szabályok.
- Event schema.
- Agent task schema.
- Approval schema.

## 6. Fejlesztési backlog

A teljes rendszert bontsd:

- Epicekre.
- Feature-ökre.
- Taskokra.
- Függőségekre.
- Prioritásokra.
- Elfogadási kritériumokra.

Minden fejlesztési feladat legyen tesztelhető és egyértelműen definiált.

## 7. Kockázatelemzés

Külön vizsgáld:

- Túlkomplikált agentarchitektúra.
- Felesleges API-költségek.
- Agentek közötti hibás kommunikáció.
- Nem megbízható AI-kimenetek.
- Biztonsági kockázatok.
- Adatvédelmi követelmények.
- Játékmotor integritása.
- Social platform API-korlátok.
- Automatikus tartalomgyártás minősége.
- Skálázhatóság.

## 8. Közös tervezési egyeztetés

Az elemzés után mutasd be:

1. Mi valósítható meg közvetlenül?
2. Mi igényel kompromisszumot?
3. Mi nem érdemes az első verzióba?
4. Milyen egyszerűbb alternatíva létezik?
5. Milyen architektúrát javasolsz?
6. Milyen költség- és infrastruktúraigénye van?
7. Milyen sorrendben érdemes implementálni?

A bizonytalan pontoknál kérdezz rá a projekt tulajdonosánál.

**Ne feltételezd, hogy minden, ami elméletileg lehetséges, üzletileg is érdemes. A cél a lehető legnagyobb automatizálás a lehető legkisebb felesleges komplexitás mellett.**

---

# 18. Végső termékvízió

Egy modern, közösségi és stratégiai magyar kártyajáték-platformot építünk.

A platform egyszerre:

- Játékplatform.
- Oktatási rendszer.
- Stratégiai fejlődési környezet.
- Versenyrendszer.
- Közösségi tér.
- Generációkat összekötő digitális platform.

Az ulti az első játék, de nem a végső határ.

A felhasználók nemcsak játszani jönnek, hanem tanulni, fejlődni, versenyezni, barátokkal időt tölteni és egy közösség részévé válni.

A vállalkozás működését egy specializált AI-agent rendszer támogatja, amely folyamatosan kutat, elemez, fejlesztési javaslatokat készít, tartalmat gyárt, és méri a növekedést.

A hosszú távú cél egy olyan AI-native vállalkozás létrehozása, ahol az alapító a stratégiai és kreatív döntésekre koncentrál, míg a repetitív operatív feladatok jelentős részét automatizált workflow-k végzik.

**A legfontosabb stratégiai elv:**

Nem egy kártyajátékot akarunk gamification elemekkel ellátni, hanem egy olyan fejlődési és közösségi platformot építünk, amelynek középpontjában a magyar kártyajáték-kultúra áll.

A technológia, a gamification és az AI-agentek mind ezt a célt szolgálják.