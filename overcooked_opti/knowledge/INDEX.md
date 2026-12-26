# 🗺️ Project Knowledge Index: Overcooked Opti

This document is the root navigational index of persistent project truth.
Agents must consult this map before making architectural assumptions.

---

## 📚 Structure Overview

### 1. Facts (`knowledge/facts/`)
Canonical truth, runtime configuration, data sources, endpoints, ports, schemas.
- `config/` (7 YAML files) and `src/overcooked_optimizer/models/` (Pydantic v2 schemas) are the runtime canonical sources.

### 2. Architectural Decisions (`knowledge/decisions/`)
Numbered Architectural Decision Records (ADRs).
- `decisions/001_mvp_architecture.md` — CP-SAT millisecond `AddCircuit` routing, unattended cooking split, 4-factor bottleneck score, and thin Streamlit UI boundary.

### 3. Inviolable Rules (`knowledge/rules/`)
Non-negotiable engineering principles, safety constraints, and QA quality gates.
- `handover.md` Section 1 & `AGENTS.md`: strict layer separation (no business logic in `app/`), reproducible seeded simulation, and mandatory `qa-validator` verification.

### 4. Operational Learnings (`knowledge/learnings/`)
Reusable operational insights, debugging solutions, and edge-case recoveries.
- See `docs/assumptions.md` for documented MVP modeling boundaries (e.g., `map.yaml` row-width alignment, pairwise travel approximation vs post-solve collision check).

### 5. Context Layer (`context/`) & Technical Docs (`docs/`)
- `context/overview.md` — Project mission and North Star.
- `docs/architecture.md`, `docs/game_model.md`, `docs/production_model.md`, `docs/optimization.md`, `docs/simulation.md`, `docs/metrics.md`, `docs/assumptions.md`, `docs/diagrams.md`.
