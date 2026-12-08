# Project TrustLayer — System Architecture Specification

**Document Version:** `v1.3.2`  
**Contract Version:** `1.0.0`  
**Status:** Locked (Slice 1 Foundation)  
**Last Updated:** `2026-12-08`

---

## 1. Monorepo & Service Topology

```text
trustlayer/
├── apps/
│   ├── web/                  # Frontend investigator workspace
│   └── api/                  # Trusted backend API & workflow orchestrator
├── services/
│   └── ai-engine/            # Python forensic & correlation analysis service
├── packages/
│   ├── shared-types/         # Canonical domain enums & TypeScript interfaces
│   ├── validation/           # Zod request/payload schemas (opt-in consent defaults)
│   ├── api-client/           # Typed client SDK
│   └── ui/                   # Shared UI primitives
├── supabase/
│   ├── migrations/           # PostgreSQL 15+ schema, triggers, RLS, views
│   ├── seed/                 # Seed data scripts
│   └── tests/                # Executable SQL verification scripts
└── docs/                     # Locked product, architecture, and DB specs
```

---

## 2. Trust Boundaries & Execution Roles

### 2.1 Client Tier (`apps/web`, `anon` / `authenticated`)
- Authenticates via Supabase Auth (JWT).
- Reads authorized workspace/investigation data directly via RLS-protected queries or via `apps/api`.
- Cannot directly `INSERT` into `profiles`, `investigations`, `evidence_items`, `consent_history`, `outbox_jobs`, or `audit_logs`.
- Cannot update protected integrity, ownership, or status columns.

### 2.2 Trusted API Tier (`apps/api`, `service_role`)
- Validates all incoming payloads against `@trustlayer/validation` (`ContractVersion = '1.0.0'`).
- Executes privileged mutations via `SECURITY DEFINER` database workflow functions (`fn_bootstrap_personal_org`, `fn_create_investigation_with_owner`, `fn_transfer_org_ownership`, `fn_transfer_investigation_ownership`, `fn_delete_organization_trusted`).
- Enqueues asynchronous analysis work into `outbox_jobs`.

### 2.3 AI Engine (`services/ai-engine`)
- Modular pipeline packages: `app/image`, `app/audio`, `app/video`, `app/document`, `app/correlation`, `app/assessment`, `app/common`.
- Loads runtime configuration exclusively from environment variables via `app/common/config.py`.
- Enforces `external_inference.enabled = False` unless explicitly enabled and permitted by the investigation's consent state.

---

## 3. Data Flow & Asynchronous Processing

1. **Investigation Creation:** `apps/api` calls `fn_create_investigation_with_owner`, generating a `TL-XXXXXX` `case_code` and assigning the initial `owner` in `investigation_members`.
2. **Evidence Ingestion:** Client requests a signed upload URL -> `apps/api` records upload completion -> `evidence_items` insert triggers `graph_nodes` sync -> `outbox_jobs` dispatches modality analysis.
3. **Analysis & Correlation:** `services/ai-engine` produces `analysis_runs`, `analysis_findings`, `extracted_entities` (auto-synced to `graph_nodes`), and `evidence_relationships`.
4. **Assessment & Reporting:** `trust_assessments` synthesizes `TrustVerdict` and `CoordinatedSyntheticStatus`; `reports` references the assessment and investigation.
