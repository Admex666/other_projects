---
type: fact
status: canonical
derived_from: "[[ULTI_szabalyzat]]"
related:
  - "[[INDEX]]"
  - "[[PROJECT_PLAN]]"
---

# Ulti Szabályok – Vizuális Áttekintés (Mermaid)

> [!NOTE]
> Ez a dokumentum az [[ULTI_szabalyzat]] szabályait fordítja le ellenőrizhető folyamatábrákra és állapotgépre, hogy a determinisztikus játékmotor (`P0.1`) minden ága egyértelműen ellenőrizhető legyen.

---

## 1. Parti életciklusa (Állapotgép)

```mermaid
stateDiagram-v2
    [*] --> Osztas : 32 lap (12-10-10), oramutatoval ellentetes irany
    Osztas --> Licit : Osztotol jobbra ulo (12 lap) letesz 2 talont es bemond
    Licit --> Licit : Kovetkezo jatekos felveszi a talont es emel (onrablas)
    Licit --> Bedobas : Kontraval elutasitva / bedobva a legelejen
    Licit --> Jatek : Mindenki passzol a felvevo licitjere
    Jatek --> Jatek : 1-10. utes (elso utes elott 20/40 jelentes, ha engedelyezett)
    Jatek --> KoraiVege : Betli vagy Szinnelkuli Durchmars elbukik
    Jatek --> Pontozas : Mind a 10 utes lezarult
    KoraiVege --> Pontozas
    Bedobas --> Pontozas
    Pontozas --> [*]
```

---

## 2. Önrablós licitálás menete

```mermaid
flowchart TD
    S["Kezdo jatekos (12 lap)"] --> T1["2 lapot letesz talonba (rejtve)"]
    T1 --> B1["Valaszt egy bemondast (Felvevo lesz)"]
    B1 --> N["Kovetkezo jatekos lep (oramutatoval ellentetes)"]
    N --> D{"Benyul a talonert?"}
    D -->|"Igen (Elrabolja)"| T2["Felveszi a 2 talont, uj 2 lapot tesz le"]
    T2 --> B2["Kotelezo nagyobb erteku bemondast mondani (Uj Felvevo)"]
    B2 --> N
    D -->|"Nem (Passzol)"| C{"Mindenki mas passzolt?"}
    C -->|"Nem"| N
    C -->|"Igen"| F{"Felvevo sajat magara emel?"}
    F -->|"Igen"| T2
    F -->|"Nem (Passzol)"| K["Licit lezarul: Kontra / Rekontra fazis"]
```

---

## 3. Lapkijátszás és Íberelés (Ütésvalidálás)

```mermaid
flowchart TD
    P["Jatekos lapot jatszik ki"] --> L{"O az elso hivo az utesben?"}
    L -->|"Igen"| OK1["Barmilyen lap kijatszhato (adu 7 is Ultinal)"]
    L -->|"Nem"| HS{"Van nala a hivott szinbol?"}

    HS -->|"Igen"| FS{"A kijatszott lap a hivott szin?"}
    FS -->|"Nem"| ERR1["HIBA: Szinre szint kell adni"]
    FS -->|"Igen"| OB1{"Tudja iberelni (felulutni) az aktualis nyerot?"}
    OB1 -->|"Igen, es nem tette"| ERR2["HIBA: Kotelezo felulutni (iberelni)"]
    OB1 -->|"Nem vagy megtette"| OK2["Ervenyes lap"]

    HS -->|"Nem"| HT{"Szinnelkuli jatek vagy nincs aduja?"}
    HT -->|"Nincs adu / Szinnelkuli"| OK3["Barmilyen lap kijatszhato"]
    HT -->|"Van aduja"| PT{"A kijatszott lap adu?"}
    PT -->|"Nem"| ERR3["HIBA: Adut kell tenni"]
    PT -->|"Igen"| OB2{"Mar van adu az utesben es tudja iberelni?"}
    OB2 -->|"Igen, es nem tette"| ERR4["HIBA: Adut aduba felul kell utni"]
    OB2 -->|"Nem vagy megtette"| OK4["Ervenyes lap"]
```

---

## 4. Lapok erősorrendje és Vállalások kombinálhatósága

### 4.1. Erősorrend (legerősebb → leggyengébb)
* **Adujáték:** `Ász (10p)` > `X (10p)` > `Király` > `Felső` > `Alsó` > `IX` > `VIII` > `VII`
* **Színnélküli játék (Betli, Színnélküli Durchmars):** `Ász` > `Király` > `Felső` > `Alsó` > `X` > `IX` > `VIII` > `VII`

### 4.2. Bemondások és kombinációk (Adujáték vs. Színnélküli)

```mermaid
flowchart LR
    subgraph ADU["Adujatekok (X > Kiraly)"]
        P["Parti (1p)"]
        N40["40-100 (4p)"]
        N20["20-100 (8p)"]
        U["Ulti (4p) - onmagaban nem!"]
        A4["Negy Asz (4p) - onmagaban nem!"]
        D["Durchmars (6p)"]
        TD["Teritett Durchmars (12p)"]

        P --- U
        P --- A4
        N40 --- U
        N40 --- A4
        N40 --- D
        N40 --- TD
        N20 --- U
        N20 --- A4
        N20 --- D
        N20 --- TD
        U --- D
        U --- TD
        U --- A4
    end

    subgraph SZINNELKULI["Szinnelkuli jatekok (nem kombinalhatok!)"]
        B["Betli (5p)"]
        EB["ReBetli (10p)"]
        TB["Teritett Betli"]
        ND["Szinnelkuli Durchmars (6p)"]
        ED["ReDurchmars (12p)"]
        NTD["Szinnelkuli Teritett Durchmars (24p)"]
    end
```

> [!IMPORTANT]
> **Házi szabályok ([[ULTI_szabalyzat]] alapján):**
> - **Piros adu:** duplázza a játék értékét (Betli és Színnélküli Durchmars nem lehet piros).
> - **Csendes teljesítések:** Csendes Ulti (2p + 2p buktatás), Csendes Négy Ász (2p, talon Ász nem számít védőnél), Csendes Durchmars (3p), Csendes Száz (Partinál, több jelentéssel is elérhető).
> - **Védők csendes fizetése:** Védő által teljesített vagy bukott csendes Ulti, Négy Ász és Durchmars közösen fizet.
> - **Kontra / Rekontra:** 2x és 4x szorzó (további hazárd fokozatok nincsenek).
