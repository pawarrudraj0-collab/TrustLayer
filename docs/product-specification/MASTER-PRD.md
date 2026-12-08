# Project TrustLayer — Master Product Requirements Document (PRD)

**Document Version:** `v1.2.5`  
**Contract Version:** `1.0.0`  
**Status:** Locked (Slice 1 Foundation)  
**Last Updated:** `2026-12-08`

---

## 1. Product Vision & Mission

Project TrustLayer is an evidence-first, multi-modal authenticity and provenance investigation platform. It enables analysts, journalists, trust-and-safety teams, and legal/compliance investigators to ingest heterogeneous digital media (`image`, `audio`, `video`, `document`, `text`), run deterministic and model-assisted forensic pipelines, correlate findings across modalities, and synthesize transparent epistemic assessments without conflating raw observations with model hypotheses.

---

## 2. Core Epistemic & Domain Model

### 2.1 Modalities
Supported evidence modalities are strictly enumerated:
- `image`
- `audio`
- `video`
- `document`
- `text`

### 2.2 Epistemic Levels
Every finding, claim, or annotation in TrustLayer MUST carry an explicit epistemic level:
1. `OBSERVED_FACT` — Verifiable metadata, cryptographic hashes, container structure, or deterministic file properties.
2. `DETECTOR_SIGNAL` — Output of a specific forensic detector or statistical model with confidence/calibration metadata.
3. `DERIVED_RELATION` — Cross-modal or intra-modal relationship computed between graph nodes (e.g., frame-to-audio alignment, entity co-occurrence).
4. `HYPOTHESIS` — Synthesized interpretive claim supported by or conflicting with underlying signals.
5. `HUMAN_ANNOTATION` — Investigator-authored note, tag, or override with attribution.

### 2.3 Trust Verdicts & Coordinated Synthetic Status
- **TrustVerdict:** `LIKELY_AUTHENTIC`, `LIKELY_MANIPULATED`, `CONFLICTING_EVIDENCE`, `INCONCLUSIVE`
- **CoordinatedSyntheticStatus:** `NONE_DETECTED`, `POSSIBLE_COORDINATION`, `LIKELY_COORDINATED_SYNTHETIC`, `INSUFFICIENT_EVIDENCE`
- **InvestigationStatus:** `open`, `processing`, `completed`, `archived`, `deletion_pending`

---

## 3. Security, Privacy & Consent Principles

1. **Opt-In External Inference:** All external inference consent flags (`allowExternalInference`, `allowThirdPartyProviders`, `allowDerivedArtifactRetention`) MUST default to `false`. Every consent state change is recorded in an immutable `consent_history` ledger.
2. **Server-Mediated Lifecycle:** Clients (`anon`, `authenticated`) never insert directly into `profiles`, `investigations`, `evidence_items`, `consent_history`, `outbox_jobs`, or `audit_logs`. All creation and privileged state transitions execute through validated API workflows using `service_role`.
3. **Public Sample Sandbox:** Unauthenticated (`anon`) users may inspect only sanitized read-only views (`sample_cases_public`, `sample_findings_public`) strictly scoped to `SAMPLE-001` and `SAMPLE-002`.
4. **Immutable Audit Trail:** Security-relevant actions (ownership transfers, consent updates, deletions, report exports) are logged to `audit_logs`.

---

## 4. Slice 1 Scope (Foundation)

- Monorepo structure (`apps/web`, `apps/api`, `services/ai-engine`, `packages/*`, `supabase/*`, `docs/`).
- Shared TypeScript domain types (`@trustlayer/shared-types`) and Zod validation schemas (`@trustlayer/validation`).
- Typed AI engine configuration loader (`services/ai-engine/app/common/config.py`) with zero hardcoded secrets or model assumptions.
- Locked specifications (`MASTER-PRD.md`, `SYSTEM-ARCHITECTURE.md`, `SCHEMA-AND-RLS.md`).
- PostgreSQL 15+ 17-table schema, privilege baseline, RLS policies, and verification test suite.
