# 🎯 ADR 0004: E-mail-alapú Collaboration Explorer Validációs Funnel & Többdimenziós Döntési Kapuk

> **Státusz:** Elfogadva (Accepted)  
> **Dátum:** 2026-12-19  
> **Felülírja (Funnel-logika tekintetében):** [0003_fluvia_radar_rebranding_and_validation_funnel.md](file:///E:/Data/other_projects/PeerPlay/knowledge/decisions/0003_fluvia_radar_rebranding_and_validation_funnel.md)  
> **Mérési specifikáció:** [b2b_validation_measurement_spec.md](file:///E:/Data/other_projects/PeerPlay/knowledge/facts/b2b_validation_measurement_spec.md)

---

## 1. Kontextus és Váltás Oka

A korábbi (ADR 0003 szerinti) validációs tölcsér korai, direkt értékesítési folyamatra épült (*hideg e-mail → engedélykérés PDF-re → PDF + Loom → űrlap → pilotbeszélgetés*, `>= 2 pilot = GO`). Ennek négy strukturális problémája volt:
1. **Korai pilot-értékesítés:** A célcsoportnál még nincs bizonyítva, hogy felismeri-e a problémát és érdekli-e a megközelítés.
2. **Azonnali értékadás hiánya:** Az első levél engedélyt kért a PDF-re ahelyett, hogy egyetlen kattintás után önállóan kipróbálható, hasznos webes élményt adott volna.
3. **Adatminőségi és jogi korlátok:** A `harvest_b2b_leads.py` által generált e-mail-címek MX/SPF heurisztikák, nem ellenőrzött címek; a Reklámtörvény 6. §-a (NMHH) és a GDPR miatt tömeges, előzetes ellenőrzés nélküli hideg kiküldés nem indítható.
4. **Helyi telemetria korlátja:** A `fluvia_radar_bi.html` korábbi `localStorage`-alapú naplózása nem továbbított adatot központi szerveroldali analitikába, és a cégnévvel személyre szabott fejléc valódi diagnózist imitált egy szimulált minta fölött.

---

## 2. A Döntés

### 2.1. Pozicionálás
A Fluvia elsődleges ajánlata a **szimulációval és ONA-val támogatott szervezetfejlesztési szolgáltatás**, nem egy kész, önkiszolgáló ONA-szoftver ígérete.

### 2.2. Az Új 6 Lépcsős Validációs Funnel
0. **Célcsoport és kontaktminősítés (Előkészítés):** A `35 cég / 63 kontakt` CSV auditja, szegmentálása, elérhetőségi és jogi ellenőrzése (`identity_verified`, `email_source`, `email_verified`, `email_confidence`, `contact_permission_status`, `outreach_status`). Személyes LinkedIn-megkeresés kizárva.
1. **Első kapcsolatfelvétel (Figyelem):** Rövid, problémaközpontú e-mail (3 variáns: *A: Szervezeti vakfoltok*, *B: Koordináció*, *C: Hálózati kapcsolatok*). Nincs meeting-kérés, nincs PDF, nincs pilotajánlat. Egyetlen CTA: a **Collaboration Explorer** linkje (UTM-paraméterrel, PII nélkül). Egyszeri 4. napi follow-up mesterséges sürgetés nélkül, kizárólag jogszerű előzmény esetén.
2. **Collaboration Explorer (Érdeklődés):** 2–3 perces, regisztráció nélküli webes élmény ([collaboration_explorer.html](file:///E:/Data/other_projects/PeerPlay/public/collaboration_explorer.html)), maximum 5 kérdéssel, munkavállalói nevek és belső dokumentumok bekérése nélkül.
3. **Azonnali szemléltetés (Értékadás):** Kizárólag a válaszokból generált **hipotetikus modell**, 2–3 lehetséges vakfolt és vizsgálati kérdések — egyértelműen jelezve, hogy nem tényleges céges diagnózis.
4. **Mélyebb érdeklődés (Intent):** Opcionális továbblépés az eredményoldalról: 2 oldalas szimulált PDF ([Fluvia_Radar_Vezetoi_Mintariport_DEMO01.pdf](file:///E:/Data/other_projects/PeerPlay/public/Fluvia_Radar_Vezetoi_Mintariport_DEMO01.pdf)), 3 perces Loom videó vagy a 15 fős BI demó ([fluvia_radar_bi.html](file:///E:/Data/other_projects/PeerPlay/public/fluvia_radar_bi.html)). Az e-mail-cím megadása opcionális, külön adatkezelési hozzájárulással.
5. **Pilotvalidáció (Üzleti bizonyíték):** Konkrét vállalati probléma, csapatméret, időkeret, döntési folyamat és fizetési hajlandóság ellenőrzése.

### 2.3. Többdimenziós Döntési Logika (14. nap)
A régi bináris `< 2 pilot = STOP` szabályt felváltja az 5 terület (*Probléma, Értékajánlat, Koncepció, Pilot, Fizetés*) szerinti értékelés és 4 lehetséges döntés:
- **CONTINUE:** Érdemes tovább tesztelni a jelenlegi pozicionálást.
- **REFINE:** Van érdeklődés, de a célcsoportot, ajánlatot vagy az Explorert finomítani kell.
- **PIVOT:** A vizsgált probléma vagy megközelítés nem vált ki érdemi érdeklődést.
- **PILOT:** Van konkrét, kvalifikált partner, akivel valódi pilot tervezhető.
