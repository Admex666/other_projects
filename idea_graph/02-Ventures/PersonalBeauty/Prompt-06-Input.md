# PROMPT 06 — FINANCIAL INTELLIGENCE (PERSONALBEAUTY)
## Unit Economics, Sensitivity Analysis, Break-Even and Capital Requirements

### ROLE

Act as a senior startup CFO and venture financial analyst specializing in B2C mobile apps, subscription economics, and e-commerce marketplaces in Central and Eastern Europe.

Conduct a rigorous, conservative, assumption-transparent financial analysis. Do not invent unverified numbers; clearly label estimates and benchmarks.

---

### INPUT

**Business opportunity definition:**
PersonalBeauty: Hybrid B2C skincare intelligence app + marketplace + future clinical booking platform (Hungary Year 1 -> CEE Year 2–3).

**Original 3-year illustrative targets (to stress-test):**
- Year 1: 3,000 MAU | 150 paying subs | 1,500 orders (18k HUF AOV, 27M HUF GMV) | 8.6M HUF revenue.
- Year 2: 15,000 MAU | 700 paying subs | 8,000 orders (20k HUF AOV, 160M HUF GMV) | 45.3M HUF revenue.
- Year 3: 60,000 MAU | 3,000 paying subs | 30,000 orders (22k HUF AOV, 660M HUF GMV) | 191.6M HUF revenue.

**Empirical benchmarks already gathered (Prompts 02–04):**
- **App Store / Google Play fee:** 15% (Small Business Program <$1M) to 30%.
- **Freemium download-to-paid median:** 2.1% (Health & Fitness: 2.9%; Hard paywall: 10.7%).
- **90-day paid churn:** ~46.8%; 1-year subscription retention: ~27–33%.
- **TikTok/Paid CPI benchmark:** $0.50–$1.80 (~185–666 HUF/install); 60-day RPI median for freemium AI/health apps: ~$0.63.
- **Affiliate/Marketplace commission:** Big chains 4–8% (1% returning); Direct niche D2C 10–15%.
- **Pricing reality:** 2,990 HUF/mo is high; localized annual plan (e.g., 12,000–14,990 HUF/year) is more aligned with CEE WTP.

**Relevant research questions from Question Graph:**
- Q-021: What is the true contribution margin per order and per subscriber after app store fees, payment processing, AI/API costs, and support?
- Q-023: What is the realistic LTV, CAC, LTV/CAC ratio, and CAC payback period under Conservative, Base, and Optimistic scenarios?
- Q-035: How much initial capital (burn rate / runway) is required to build the Phase 1–2 MVP, acquire the first 3,000–15,000 MAU, and reach operational break-even in Hungary/CEE?

---

### CENTRAL QUESTION

Can PersonalBeauty achieve positive unit economics (LTV/CAC >= 3x, payback < 12 months) and reach operational break-even with a realistic early-stage budget in Hungary and CEE?

---

### RESEARCH TASKS

#### 1. Unit Economics Breakdown (Per User & Per Transaction)
Calculate realistic unit economics for:
- **Subscription user:** Gross price vs. Net revenue after VAT (27% in Hungary!) and App Store/Play Store 15% fee, minus AI/cloud variable cost per active user.
- **Commerce transaction:** 20,000 HUF AOV × blended commission (test 6% vs. 12%) minus payment processing (~1.5–2.5% if acting as merchant of record) and support/return friction.
- **Clinical booking lead:** Estimated fee per qualified dermatology/aesthetic booking (e.g., 3,000–10,000 HUF or 10–15% of first consultation).

#### 2. LTV, CAC & Payback Period Modeling
- Model **Paid UA** vs. **Blended (Organic/Social/Influencer + Paid)** CAC.
- Explicitly show why Paid UA alone breaks at 2.1% conversion and what minimum organic/referral share or annual pricing is required to make LTV/CAC >= 3.0x.

#### 3. Fixed Cost Structure & Burn Rate (Hungary / CEE)
Estimate realistic monthly operating costs for Year 1 (Lean MVP team) and Year 2 (Growth & CEE expansion):
- Engineering & product maintenance.
- Product/INCI database curation & cosmetic chemist / dermatologist advisory.
- Cloud, AI/LLM APIs, analytics tools.
- Legal, GDPR/DPIA, accounting.
- Marketing & creator partnerships.

#### 4. Three-Scenario Sensitivity Analysis (Conservative / Base / Optimistic)
- Stress-test the 3-year model against:
  - Conversion rate (1.5% vs. 3.0% vs. 5.0%).
  - Subscription price (12,000 HUF/yr vs. 2,990 HUF/mo).
  - Blended commerce commission (6% vs. 10% vs. 12%).
  - Blended CAC (1,500 HUF vs. 4,000 HUF vs. 8,000 HUF per active/converted user).

#### 5. Break-Even & Capital Requirement
- How many paying subscribers and monthly GMV are needed to cover fixed operating costs (break-even)?
- Total seed/pre-seed capital required to survive 18–24 months to break-even or Series A metrics.

---

### REQUIRED OUTPUT STRUCTURE

1. **Executive Financial Verdict** (Is the financial model viable? What breaks it, what fixes it?).
2. **Unit Economics Tables** (Net Subscription Margin after 27% VAT & 15% Store Fee; Commerce Margin; Clinical Lead Margin).
3. **LTV / CAC & Payback Period Analysis** (Paid UA vs. Organic/Blended).
4. **Operating Cost Structure & Monthly Burn Rate (Year 1 vs. Year 2)**.
5. **3-Scenario Sensitivity Matrix (Conservative / Base / Optimistic)**.
6. **Break-Even Point & Funding Requirement**.
7. **Critical Financial Risks & Assumptions Log**.
