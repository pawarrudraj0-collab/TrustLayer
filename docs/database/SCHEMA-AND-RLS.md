# Project TrustLayer — Database Schema & RLS Specification

**Document Version:** `v1.4.0`  
**Target Engine:** PostgreSQL 15+ (Supabase)  
**Status:** Locked (Slice 1 Foundation)  
**Last Updated:** `2026-12-08`

---

## 1. 17-Table Relational Model

| # | Table | Purpose |
|---|---|---|
| 1 | `profiles` | User profile metadata synced from `auth.users` |
| 2 | `organizations` | Tenant/workspace boundary (`personal` or `team`) |
| 3 | `organization_members` | Organization RBAC (`owner`, `admin`, `member`, `viewer`) |
| 4 | `investigations` | Case container with auto-generated `TL-000001` `case_code` |
| 5 | `investigation_members` | Case-level RBAC (`owner`, `editor`, `reviewer`, `viewer`) |
| 6 | `consent_history` | Immutable ledger of external inference consent changes |
| 7 | `graph_nodes` | Unified investigation graph node registry (`evidence`, `entity`) |
| 8 | `evidence_items` | Primary ingested evidence metadata & integrity digests |
| 9 | `evidence_derivatives` | Derived thumbnails, transcripts, frames, or extracted text |
| 10 | `analysis_runs` | Execution records for forensic/correlation pipelines |
| 11 | `analysis_findings` | Epistemic findings (`OBSERVED_FACT`, `DETECTOR_SIGNAL`, etc.) |
| 12 | `extracted_entities` | Extracted people, domains, hashes, handles, or artifacts |
| 13 | `evidence_relationships` | Directed typed edges between `graph_nodes` |
| 14 | `trust_assessments` | Synthesized `TrustVerdict` & `CoordinatedSyntheticStatus` |
| 15 | `reports` | Exportable investigation reports |
| 16 | `outbox_jobs` | Transactional outbox for background worker dispatch |
| 17 | `audit_logs` | Immutable security & lifecycle audit log |

---

## 2. Integrity & PostgreSQL 15+ Patterns

1. **Composite Foreign Keys & Column-List `ON DELETE SET NULL`:**  
   All investigation-scoped tables carry `investigation_id`. Optional references (`evidence_item_id`, `run_id`, `assessment_id`) use composite foreign keys `(investigation_id, <col>)` with PostgreSQL 15+ `ON DELETE SET NULL (<col>)` so deleting a referenced row clears only the optional column while preserving `investigation_id` and preventing cross-investigation references.
2. **Zero Subqueries in `CHECK` Constraints:**  
   All cross-table invariants are enforced via composite foreign keys and triggers rather than `CHECK` subqueries.
3. **Graph Node Synchronization:**  
   `SECURITY DEFINER` triggers on `evidence_items` and `extracted_entities` automatically maintain `graph_nodes` (`INSERT` and `DELETE`), cascading cleanup to `evidence_relationships`.
4. **Concurrency-Safe Last-Owner Protection:**  
   `BEFORE UPDATE OR DELETE` triggers on `organization_members` and `investigation_members` lock the parent `organizations` or `investigations` row `FOR UPDATE` before verifying that at least one `owner` remains.

---

## 3. Privilege Baseline, RLS & Public Views

- **Default-Deny Baseline:** `REVOKE ALL` on all tables, sequences, and routines from `PUBLIC`, `anon`, and `authenticated`, plus `ALTER DEFAULT PRIVILEGES` revocations.
- **No Direct Client Inserts** on `profiles`, `investigations`, `evidence_items`, `consent_history`, `outbox_jobs`, and `audit_logs`.
- **Column-Level Update Grants + Trigger Guards:** `authenticated` users may update only non-protected metadata columns (`full_name`, `avatar_url` on `profiles`; `title`, `description` on `investigations`; `display_name`, `notes` on `evidence_items`).
- **RLS Enabled on All 17 Tables:** Policies use `auth.uid()`-bound `SECURITY DEFINER` membership helpers with pinned `search_path = pg_catalog, public`.
- **Sanitized Sample Views:** `sample_cases_public` and `sample_findings_public` expose only `is_sample = true` rows for `case_code IN ('SAMPLE-001', 'SAMPLE-002')`.
