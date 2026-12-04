---
type: discovery
status: resolved
resolved_in: P0.1
audited_by: qa-validator
canonical_reference: "[[ULTI_szabalyzat]]"
related:
  - "[[INDEX]]"
  - "[[PROJECT_PLAN]]"
  - "[[ULTI_szabalyok_vizualizacio]]"
---

# Ulti Játékmotor & API Audit Riport

> [!NOTE]
> **Státusz: P0.1-ben javítva és validálva.** Az alábbi hibák és hiányosságok javítása megtörtént (`vitest`: 17/17, `tsc --noEmit`: 0 hiba, célzott `eslint`: 0 hiba/0 warning, `next build`: sikeres).

**Auditált fájlok:**
- `ulti-webapp/src/lib/game/deck.ts`, `rules.ts`, `scoring.ts`
- `ulti-webapp/src/app/api/game/start/route.ts`, `bid/route.ts`, `trump/route.ts`, `announce/route.ts`, `play/route.ts`

**Kanonikus referencia:** [[ULTI_szabalyzat]]

---

## 1. Ami már működik (Implemented)
- **Pakli és osztás (`deck.ts`, `start/route.ts`):** 32 lapos magyar kártya, Fisher-Yates keverés, 12–10–10 osztás, kliens oldali kézelrejtés az API válaszban.
- **Alap licit és adu (`bid/route.ts`, `trump/route.ts`):** Önrablós talonfelvétel és csere váza, 10 egyszerűsített alaplicit, 2 passz utáni lezárás és aduválasztás.
- **Alap ütésvalidálás (`rules.ts`, `play/route.ts`):** `validatePlay` kezeli a színre színt, aduzást, íberelést, valamint az adu 7 kijátszhatóságát Ultinál.
- **Alap pontozás (`scoring.ts`):** Ász/Tízes pontok, talon pontjai a védőknek, 20/40 bemondások összeadása, védők közötti elszámolás.

---

## 2. Kritikus hibák (Critical Bugs)

1. **`/api/game/announce` runtime összeomlás:**
   - `announce/route.ts:15` lekérdezi a `games` táblát `rooms(*)` join nélkül, majd a `31–33`. sorban `game.rooms.player1_id`-ra hivatkozik (`TypeError`).
2. **Színnélküli lapok erősorrendje hibás (`Betli`, `Színnélküli Durchmars`):**
   - `deck.ts:20-29` fixen `x: 7 > kiraly: 6 > felso: 5 > also: 4` sorrendet használ. Színnélküli játékban az `X`-nek az `Alsó` alatt kell lennie (`Ász > Király > Felső > Alsó > X > IX > VIII > VII`).
3. **Utolsó ütés +10 pont hiányzik:**
   - `scoring.ts:64-66` beállítja a `wonLastTrick = true` értéket, de nem adja hozzá a `+10` pontot a `cardPoints`-hoz (így max 80 pont számolódik 90 helyett).

---

## 3. Hiányzó szabályok és validációs rések (Gaps)

- **Osztás és irány:** `start/route.ts` fixen `player1_id`-t használ osztónak (nincs osztó-rotáció) és óramutatóval egyező irányt ír az ellentétes helyett.
- **Licit validáció:**
  - A 12 lapos kezdő játékos (vagy aki felvette a talont) tud `pass`-t küldeni `bid/route.ts`-ben.
  - `droppedCards` ellenőrzésekor hiányzik annak vizsgálata, hogy a 2 lap valóban különböző és szerepel a játékos kezében.
- **Kombinált licitek és hiányzó játékok (`rules.ts`, `scoring.ts`):**
  - Hiányzik a `Négy Ász`, minden kombinált licit (`Parti+Ulti`, `40-100+Ulti+Durchmars` stb.), `Ulti` `baseValue`-ja 4 a 5 helyett (`Parti+Ulti`).
  - Hiányzik a `Színnélküli Durchmars` (6p), `ReDurchmars` (12p), `Színnélküli Terített Durchmars` (24p).
  - Hiányzik a `Piros` 2x szorzó (és annak tiltása Betli/Színnélküli Durchmarsnál).
- **Kontra / Rekontra és Bedobás:**
  - `scoring.ts` `Math.pow(2, doubles.length)`-et használ (nincs max 4x / Rekontra korlát), `announce/route.ts` nem ellenőrzi, ki jogosult kontrázni/rekontrázni, és hiányzik a „bedobás kontrával” funkció.
- **20/40 bemondások és Csendes teljesítések:**
  - `announce/route.ts` engedi a 20/40-et `40-100`, `20-100` és `Durchmars` alatt is, és nem ellenőrzi, hogy a játékos kezében van-e a Király + Felső.
  - Hiányzik a `40-100`/`20-100` kézbeli 40/20 meglétének ellenőrzése, valamint a **Csendes 100**, **Csendes Ulti** (+ ultimóbuktatási különdíj), **Csendes Négy Ász** és **Csendes Durchmars** pontozása.
- **Korai lezárás és Terítés:**
  - `Betli` / `Durchmars` nem áll le azonnal bukáskor (`play/route.ts:104`).
  - `Terített` játékoknál az 1. ütés utáni lapfelfedés nincs implementálva.

---

## 4. Javasolt P0.1 javítási sorrend
1. `announce/route.ts` join hiba javítása + 20/40 jogosultság és kéz-validáció + max 2 kontra/rekontra + bedobás.
2. Dinamikus `getCardPower(card, isNoTrump)` helper bevezetése `rules.ts` és `play/route.ts` számára.
3. `scoring.ts` javítása: utolsó ütés `+10` pont, max 4x szorzó, csendes teljesítések és ultimóbuktatási különdíj.
4. `bid/route.ts` és `play/route.ts` szigorítása (talon-dobás validáció, 12 lapos passz tiltása, Betli/Durchmars korai lezárás).
5. Strukturált `Bid` szerződésmodell (`baseContract`, `hasUlti`, `hasNegyAsz`, `isPiros`, `isTeritett`, `isSzinnelkuli`) és Vitest unit tesztek az [[ULTI_szabalyzat]] alapján.
