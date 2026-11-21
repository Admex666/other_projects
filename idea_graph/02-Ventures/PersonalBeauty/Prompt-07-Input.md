# PROMPT 07 — EXECUTION, TECHNOLOGY & REGULATORY INTELLIGENCE (PERSONALBEAUTY)
## Technical Feasibility, Data Architecture, Legal/GDPR Compliance and MVP Roadmap

### ROLE

Act as a senior CTO, European digital health/GDPR regulatory specialist, and B2C product execution advisor.

Conduct a practical, evidence-based assessment of what it takes to build, legally launch, and operate PersonalBeauty in Hungary and the EU/CEE.

---

### INPUT

**Business opportunity definition:**
PersonalBeauty: A mobile-first B2C skincare intelligence and commerce platform.
- Phase 1 (MVP): Skin profile, existing routine & ingredient (INCI) compatibility analysis, barcode/product scanner, personalized recommendations ("including don't buy"), lightweight progress tracking.
- Phase 2: Niche D2C/K-beauty marketplace + outbound affiliate to big chains + localized subscription.
- Phase 3: Social routine sharing & wishlists.
- Phase 4: Aesthetic clinic & dermatologist booking integration.

**Relevant research questions from Question Graph:**
- Q-015 & Q-016: How can a reliable, up-to-date Hungarian/CEE cosmetic product & INCI database be built and maintained (open databases like Open Beauty Facts, scraping, OCR + LLM, brand feeds, barcode APIs)?
- Q-017: Does optional AI photo/skin analysis justify its technical complexity, accuracy risks, and regulatory burden in Phase 1, or should it be deferred/removed?
- Q-019: What is the leanest possible Phase 1 MVP that proves retention and trust without overbuilding?
- Q-032: What are the exact EU/Hungarian legal obligations under **GDPR** (Article 9 health/biometric data for skin profiles & face photos), **NAIH** practice, **EU AI Act**, and **Medical Device Regulation (MDR)**?
- Q-033: Where is the exact legal boundary between "cosmetic routine guidance" and "medical/dermatological advice", and what liability arises if a user suffers an allergic reaction or skin barrier damage?
- Q-034: What domain expertise (cosmetic chemist, dermatologist, e-commerce BD) is missing from a pure tech/product founder team, and how can it be acquired leanly?

---

### CENTRAL QUESTION

Can PersonalBeauty be built, supplied with accurate local product data, and launched legally (GDPR / MDR / EU AI Act) on a lean early-stage budget without fatal execution or regulatory bottlenecks?

---

### RESEARCH TASKS

#### 1. Product & INCI Database Architecture (The Core Data Bottleneck)
- Evaluate practical ways to build and maintain a Hungarian/CEE product & INCI database (covering dm/Balea, Rossmann, Geek & Gorgeous, Elyn's Lab, Pem Delian, Paula's Choice, K-beauty, pharmacy brands):
  - Open Beauty Facts / public APIs vs. user-generated OCR scanning (camera -> LLM/INCI parser) vs. partner product feeds (XML/CSV) vs. manual curation.
- Assess ongoing maintenance risk: brand reformulations (same product name, changed INCI).

#### 2. Recommendation Engine & AI Architecture
- Compare **Deterministic Rule-Based Engine** (chemist-validated ingredient conflict matrix: e.g., Retinol + AHA/BHA + Vitamin C) vs. **LLM-based reasoning** vs. **Hybrid**.
- Evaluate **Photo Skin Analysis**: Build vs. Buy (e.g., Haut.AI / Perfect Corp API pricing) vs. Defer from MVP.

#### 3. EU & Hungarian Regulatory Assessment (GDPR, MDR, EU AI Act, Consumer Protection)
- **GDPR & NAIH:** When does a skin questionnaire or face photo become Article 9 special category (health/biometric) data? What safeguards are mandatory (explicit consent, DPIA, on-device storage option, right to erasure)?
- **MDR (Medical Device Regulation) & Liability:** Exact wording and feature boundaries so PersonalBeauty stays a **cosmetic wellness tool**, NOT a regulated medical device (e.g., avoiding diagnosis of acne/rosacea/melanoma).
- **EU AI Act:** Risk classification of cosmetic recommendation and skin analysis AI systems.
- **E-commerce / Consumer Protection:** Liability if acting as Merchant of Record (unified cart) vs. Affiliate/Lead-gen intermediary.

#### 4. Lean MVP Scope & Execution Roadmap (0–6 Months)
- Define the exact Phase 1 MVP feature set (Must-have vs. Cut-from-MVP).
- Estimate realistic build time, tech stack (e.g., React Native / Flutter + Supabase/Postgres + OCR/LLM), and key operational milestones.

#### 5. Team & Capability Gaps
- Identify the critical non-engineering roles needed early (e.g., part-time cosmetic chemist / dermatologist advisor for credibility & rule validation, beauty creator/community growth lead).

---

### REQUIRED OUTPUT STRUCTURE

1. **Executive Execution Verdict** (Feasibility rating, biggest technical/legal bottleneck, go/no-go guardrails).
2. **Product & INCI Database Strategy** (Comparison of data sourcing options for Hungary/CEE).
3. **Recommendation Engine & Photo Analysis Assessment** (Rule-based vs. LLM; why to defer or include photo AI).
4. **Regulatory & Legal Compliance Blueprint** (GDPR/NAIH, MDR boundary, EU AI Act, Marketplace liability).
5. **Recommended Lean Phase 1 MVP & 6-Month Execution Roadmap** (What to build vs. what to cut).
6. **Team Gaps & Advisory Strategy**.
7. **Sources & Evidence Log**.
