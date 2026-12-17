# 🗺️ Project Knowledge Index: Ulti

This document is the root navigational index of persistent project truth.
Agents must consult this map before making architectural assumptions.

---

## 📚 Structure Overview

### 1. Strategy (`knowledge/strategy/`)
Strategic direction, product vision, and execution roadmap.
- [[PLAN_v2]] (`knowledge/strategy/PLAN_v2.md`) — Active product strategy, gamification, growth, and AI-agent architecture.
- [[PROJECT_PLAN]] (`knowledge/strategy/PROJECT_PLAN.md`) — Phased execution roadmap (P0.1–P3), Mermaid dependency/ER diagrams, and risk matrix.
- [[APP_PLAN]] (`knowledge/strategy/APP_PLAN.md`) — *(Superseded by [[PLAN_v2]])* Initial v1 hobby webapp scope & architecture.

### 2. Facts (`knowledge/facts/`)
Canonical truth, runtime configuration, data sources, endpoints, ports, schemas.
- [[ULTI_szabalyzat]] (`knowledge/facts/ULTI_szabalyzat.md`) — Canonical Hungarian Ulti rules & house rules summary.
- [[ULTI_szabalyok_vizualizacio]] (`knowledge/facts/ULTI_szabalyok_vizualizacio.md`) — Mermaid diagrams of game lifecycle, bidding, trick validation, and combinations.
- [[canonical_sources]] (`knowledge/facts/canonical_sources.md`) — Primary data stores and authoritative boundaries.

### 3. Architectural Decisions (`knowledge/decisions/`)
Numbered Architectural Decision Records (ADRs).
- [[ADR-001-deterministic-engine-and-pimc-ev]] (`knowledge/decisions/ADR-001-deterministic-engine-and-pimc-ev.md`) — Deterministic Ulti engine, L1–L3 v01/v02 bots, EV/GTO review, RLS-safe stats, and admin guard.

### 4. Inviolable Rules (`knowledge/rules/`)
Non-negotiable engineering principles, safety constraints, and QA quality gates.
- [[GUIDELINES]] (`knowledge/rules/GUIDELINES.md`) — Strict behavioral, code quality, security, and testing rules for AI agents.
- [[architecture_rules]] (`knowledge/rules/architecture_rules.md`) — Module boundaries and forbidden cross-dependencies.

### 5. Operational Learnings & Discoveries (`knowledge/learnings/`, `knowledge/discoveries/`)
Reusable operational insights, debugging solutions, and verified audit findings.
- [[game_engine_audit]] (`knowledge/discoveries/game_engine_audit.md`) — P0.1 audit of `ulti-webapp` game engine & API routes against [[ULTI_szabalyzat]].

### 6. Context Layer (`context/`)
High-level overview and terminology.
- [[overview]] (`context/overview.md`) — Project mission and North Star.
- [[architecture]] (`context/architecture.md`) — High-level block diagram.
- [[domain]] (`context/domain.md`) — Core entities and terminology.
