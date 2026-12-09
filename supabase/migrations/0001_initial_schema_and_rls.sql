-- =============================================================================
-- Project TrustLayer — Initial PostgreSQL 15+ Schema, Triggers, Privileges & RLS
-- Migration: 0001_initial_schema_and_rls.sql
-- Spec Version: SCHEMA-AND-RLS v1.4.0
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Extensions & Sequences
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE IF NOT EXISTS public.investigation_case_code_seq
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

-- -----------------------------------------------------------------------------
-- 2. Core Tables (17-Table Model)
-- -----------------------------------------------------------------------------

-- 1. profiles
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  full_name text,
  avatar_url text,
  is_system_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

-- 2. organizations
CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (pg_catalog.btrim(name) <> ''),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  is_personal boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

-- 3. organization_members
CREATE TABLE public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (organization_id, user_id)
);

-- 4. investigations
CREATE TABLE public.investigations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  case_code text NOT NULL UNIQUE CHECK (pg_catalog.btrim(case_code) <> ''),
  title text NOT NULL CHECK (pg_catalog.btrim(title) <> ''),
  description text,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'processing', 'completed', 'archived', 'deletion_pending')),
  is_sample boolean NOT NULL DEFAULT false,
  allow_external_inference boolean NOT NULL DEFAULT false,
  allow_third_party_providers boolean NOT NULL DEFAULT false,
  allow_derived_artifact_retention boolean NOT NULL DEFAULT false,
  contract_version text NOT NULL DEFAULT '1.0.0' CHECK (contract_version = '1.0.0'),
  created_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

-- 5. investigation_members
CREATE TABLE public.investigation_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'editor', 'reviewer', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (investigation_id, user_id)
);

-- 6. consent_history
CREATE TABLE public.consent_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  allow_external_inference boolean NOT NULL,
  allow_third_party_providers boolean NOT NULL,
  allow_derived_artifact_retention boolean NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

-- 7. graph_nodes
CREATE TABLE public.graph_nodes (
  id uuid PRIMARY KEY,
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  node_type text NOT NULL CHECK (node_type IN ('evidence', 'entity')),
  label text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (investigation_id, id)
);

-- 8. evidence_items
CREATE TABLE public.evidence_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  modality text NOT NULL CHECK (modality IN ('image', 'audio', 'video', 'document', 'text')),
  display_name text NOT NULL CHECK (pg_catalog.btrim(display_name) <> ''),
  notes text,
  mime_type text NOT NULL CHECK (pg_catalog.btrim(mime_type) <> ''),
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[a-fA-F0-9]{64}$'),
  storage_bucket text NOT NULL CHECK (pg_catalog.btrim(storage_bucket) <> ''),
  storage_key text NOT NULL CHECK (pg_catalog.btrim(storage_key) <> ''),
  upload_status text NOT NULL DEFAULT 'pending'
    CHECK (upload_status IN ('pending', 'uploaded', 'verified', 'failed')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (investigation_id, id),
  UNIQUE (storage_bucket, storage_key)
);

-- 9. evidence_derivatives
CREATE TABLE public.evidence_derivatives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  evidence_item_id uuid NOT NULL,
  derivative_type text NOT NULL CHECK (pg_catalog.btrim(derivative_type) <> ''),
  storage_bucket text NOT NULL CHECK (pg_catalog.btrim(storage_bucket) <> ''),
  storage_key text NOT NULL CHECK (pg_catalog.btrim(storage_key) <> ''),
  mime_type text NOT NULL CHECK (pg_catalog.btrim(mime_type) <> ''),
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT fk_derivatives_evidence_same_inv
    FOREIGN KEY (investigation_id, evidence_item_id)
    REFERENCES public.evidence_items (investigation_id, id)
    ON DELETE CASCADE
);

-- 10. analysis_runs
CREATE TABLE public.analysis_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  evidence_item_id uuid,
  pipeline_name text NOT NULL CHECK (pg_catalog.btrim(pipeline_name) <> ''),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  used_external_inference boolean NOT NULL DEFAULT false,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (investigation_id, id),
  CONSTRAINT fk_runs_evidence_same_inv
    FOREIGN KEY (investigation_id, evidence_item_id)
    REFERENCES public.evidence_items (investigation_id, id)
    ON DELETE SET NULL (evidence_item_id)
);

-- 11. analysis_findings
CREATE TABLE public.analysis_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  run_id uuid NOT NULL,
  evidence_item_id uuid,
  epistemic_level text NOT NULL CHECK (
    epistemic_level IN (
      'OBSERVED_FACT',
      'DETECTOR_SIGNAL',
      'DERIVED_RELATION',
      'HYPOTHESIS',
      'HUMAN_ANNOTATION'
    )
  ),
  finding_code text NOT NULL CHECK (pg_catalog.btrim(finding_code) <> ''),
  summary text NOT NULL CHECK (pg_catalog.btrim(summary) <> ''),
  confidence numeric(5, 4) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT fk_findings_run_same_inv
    FOREIGN KEY (investigation_id, run_id)
    REFERENCES public.analysis_runs (investigation_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_findings_evidence_same_inv
    FOREIGN KEY (investigation_id, evidence_item_id)
    REFERENCES public.evidence_items (investigation_id, id)
    ON DELETE SET NULL (evidence_item_id)
);

-- 12. extracted_entities
CREATE TABLE public.extracted_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  evidence_item_id uuid,
  run_id uuid,
  entity_type text NOT NULL CHECK (pg_catalog.btrim(entity_type) <> ''),
  entity_value text NOT NULL CHECK (pg_catalog.btrim(entity_value) <> ''),
  confidence numeric(5, 4) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (investigation_id, id),
  CONSTRAINT fk_entities_evidence_same_inv
    FOREIGN KEY (investigation_id, evidence_item_id)
    REFERENCES public.evidence_items (investigation_id, id)
    ON DELETE SET NULL (evidence_item_id),
  CONSTRAINT fk_entities_run_same_inv
    FOREIGN KEY (investigation_id, run_id)
    REFERENCES public.analysis_runs (investigation_id, id)
    ON DELETE SET NULL (run_id)
);

-- 13. evidence_relationships
CREATE TABLE public.evidence_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  source_node_id uuid NOT NULL,
  target_node_id uuid NOT NULL,
  relationship_type text NOT NULL CHECK (pg_catalog.btrim(relationship_type) <> ''),
  epistemic_level text NOT NULL DEFAULT 'DERIVED_RELATION' CHECK (
    epistemic_level IN (
      'OBSERVED_FACT',
      'DETECTOR_SIGNAL',
      'DERIVED_RELATION',
      'HYPOTHESIS',
      'HUMAN_ANNOTATION'
    )
  ),
  weight numeric(5, 4) CHECK (weight IS NULL OR (weight >= 0 AND weight <= 1)),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CHECK (source_node_id <> target_node_id),
  CONSTRAINT fk_relationships_source_same_inv
    FOREIGN KEY (investigation_id, source_node_id)
    REFERENCES public.graph_nodes (investigation_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_relationships_target_same_inv
    FOREIGN KEY (investigation_id, target_node_id)
    REFERENCES public.graph_nodes (investigation_id, id)
    ON DELETE CASCADE
);

-- 14. trust_assessments
CREATE TABLE public.trust_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  trust_verdict text NOT NULL CHECK (
    trust_verdict IN (
      'LIKELY_AUTHENTIC',
      'LIKELY_MANIPULATED',
      'CONFLICTING_EVIDENCE',
      'INCONCLUSIVE'
    )
  ),
  coordinated_synthetic_status text NOT NULL DEFAULT 'INSUFFICIENT_EVIDENCE' CHECK (
    coordinated_synthetic_status IN (
      'NONE_DETECTED',
      'POSSIBLE_COORDINATION',
      'LIKELY_COORDINATED_SYNTHETIC',
      'INSUFFICIENT_EVIDENCE'
    )
  ),
  rationale text NOT NULL CHECK (pg_catalog.btrim(rationale) <> ''),
  contract_version text NOT NULL DEFAULT '1.0.0' CHECK (contract_version = '1.0.0'),
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (investigation_id, id)
);

-- 15. reports
CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid NOT NULL REFERENCES public.investigations (id) ON DELETE CASCADE,
  assessment_id uuid,
  format text NOT NULL CHECK (format IN ('json', 'pdf', 'markdown')),
  storage_bucket text,
  storage_key text,
  generated_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT fk_reports_assessment_same_inv
    FOREIGN KEY (investigation_id, assessment_id)
    REFERENCES public.trust_assessments (investigation_id, id)
    ON DELETE SET NULL (assessment_id)
);

-- 16. outbox_jobs
CREATE TABLE public.outbox_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id uuid REFERENCES public.investigations (id) ON DELETE CASCADE,
  job_type text NOT NULL CHECK (pg_catalog.btrim(job_type) <> ''),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'claimed', 'completed', 'failed', 'dead_letter')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

-- 17. audit_logs
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations (id) ON DELETE SET NULL,
  investigation_id uuid REFERENCES public.investigations (id) ON DELETE SET NULL,
  actor_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  action text NOT NULL CHECK (pg_catalog.btrim(action) <> ''),
  target_table text,
  target_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

-- Helpful Indexes
CREATE INDEX idx_org_members_user ON public.organization_members (user_id);
CREATE INDEX idx_inv_org ON public.investigations (organization_id);
CREATE INDEX idx_inv_members_user ON public.investigation_members (user_id);
CREATE INDEX idx_evidence_inv ON public.evidence_items (investigation_id);
CREATE INDEX idx_runs_inv ON public.analysis_runs (investigation_id);
CREATE INDEX idx_findings_inv ON public.analysis_findings (investigation_id);
CREATE INDEX idx_entities_inv ON public.extracted_entities (investigation_id);
CREATE INDEX idx_rel_inv ON public.evidence_relationships (investigation_id);
CREATE INDEX idx_outbox_pending ON public.outbox_jobs (status, available_at);
CREATE INDEX idx_audit_inv ON public.audit_logs (investigation_id);

-- -----------------------------------------------------------------------------
-- 3. Trigger Functions (SECURITY DEFINER, Pinned search_path)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_set_investigation_case_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_seq bigint;
BEGIN
  IF NEW.case_code IS NULL OR pg_catalog.btrim(NEW.case_code) = '' THEN
    v_seq := pg_catalog.nextval('public.investigation_case_code_seq');
    NEW.case_code := 'TL-' || pg_catalog.lpad(v_seq::text, 6, '0');
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_sync_graph_node_from_evidence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.graph_nodes (id, investigation_id, node_type, label)
    VALUES (NEW.id, NEW.investigation_id, 'evidence', NEW.display_name)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    DELETE FROM public.graph_nodes
    WHERE id = OLD.id AND investigation_id = OLD.investigation_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_sync_graph_node_from_entity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.graph_nodes (id, investigation_id, node_type, label)
    VALUES (NEW.id, NEW.investigation_id, 'entity', NEW.entity_value)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    DELETE FROM public.graph_nodes
    WHERE id = OLD.id AND investigation_id = OLD.investigation_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_guard_profiles_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_claims_raw text := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '');
  v_jwt_role text := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    CASE WHEN v_claims_raw IS NOT NULL THEN NULLIF(v_claims_raw::pg_catalog.jsonb ->> 'role', '') ELSE NULL END
  );
BEGIN
  IF current_user NOT IN ('service_role', 'postgres', 'supabase_admin')
     AND v_jwt_role IS DISTINCT FROM 'service_role' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.is_system_admin IS DISTINCT FROM OLD.is_system_admin
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot modify protected profile columns'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_guard_investigations_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_claims_raw text := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '');
  v_jwt_role text := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    CASE WHEN v_claims_raw IS NOT NULL THEN NULLIF(v_claims_raw::pg_catalog.jsonb ->> 'role', '') ELSE NULL END
  );
BEGIN
  IF current_user NOT IN ('service_role', 'postgres', 'supabase_admin')
     AND v_jwt_role IS DISTINCT FROM 'service_role' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
       OR NEW.case_code IS DISTINCT FROM OLD.case_code
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.is_sample IS DISTINCT FROM OLD.is_sample
       OR NEW.allow_external_inference IS DISTINCT FROM OLD.allow_external_inference
       OR NEW.allow_third_party_providers IS DISTINCT FROM OLD.allow_third_party_providers
       OR NEW.allow_derived_artifact_retention IS DISTINCT FROM OLD.allow_derived_artifact_retention
       OR NEW.contract_version IS DISTINCT FROM OLD.contract_version
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot modify protected investigation columns'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_guard_evidence_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_claims_raw text := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '');
  v_jwt_role text := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    CASE WHEN v_claims_raw IS NOT NULL THEN NULLIF(v_claims_raw::pg_catalog.jsonb ->> 'role', '') ELSE NULL END
  );
BEGIN
  IF current_user NOT IN ('service_role', 'postgres', 'supabase_admin')
     AND v_jwt_role IS DISTINCT FROM 'service_role' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.investigation_id IS DISTINCT FROM OLD.investigation_id
       OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
       OR NEW.modality IS DISTINCT FROM OLD.modality
       OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
       OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
       OR NEW.sha256 IS DISTINCT FROM OLD.sha256
       OR NEW.storage_bucket IS DISTINCT FROM OLD.storage_bucket
       OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
       OR NEW.upload_status IS DISTINCT FROM OLD.upload_status
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot modify protected evidence columns'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_protect_last_org_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_remaining_owners integer;
  v_trusted_cascade text := NULLIF(pg_catalog.current_setting('app.trusted_cascade_delete', true), '');
BEGIN
  IF v_trusted_cascade = 'on' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.role = 'owner' AND (TG_OP = 'DELETE' OR NEW.role <> 'owner') THEN
    -- Lock parent organization row to prevent concurrent last-owner removal
    PERFORM 1 FROM public.organizations WHERE id = OLD.organization_id FOR UPDATE;

    SELECT pg_catalog.count(*)::integer
    INTO v_remaining_owners
    FROM public.organization_members
    WHERE organization_id = OLD.organization_id
      AND role = 'owner'
      AND id <> OLD.id;

    IF v_remaining_owners = 0 THEN
      RAISE EXCEPTION 'Cannot remove or demote the last owner of organization %', OLD.organization_id
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_protect_last_investigation_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_remaining_owners integer;
  v_trusted_cascade text := NULLIF(pg_catalog.current_setting('app.trusted_cascade_delete', true), '');
BEGIN
  IF v_trusted_cascade = 'on' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1
    FROM public.investigations i
    WHERE i.id = OLD.investigation_id
      AND i.status <> 'deletion_pending'
  ) THEN
    RETURN OLD;
  END IF;

  IF OLD.role = 'owner' AND (TG_OP = 'DELETE' OR NEW.role <> 'owner') THEN
    -- Lock parent investigation row to prevent concurrent last-owner removal
    PERFORM 1 FROM public.investigations WHERE id = OLD.investigation_id FOR UPDATE;

    SELECT pg_catalog.count(*)::integer
    INTO v_remaining_owners
    FROM public.investigation_members
    WHERE investigation_id = OLD.investigation_id
      AND role = 'owner'
      AND id <> OLD.id;

    IF v_remaining_owners = 0 THEN
      RAISE EXCEPTION 'Cannot remove or demote the last owner of investigation %', OLD.investigation_id
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

-- Attach Triggers
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

CREATE TRIGGER trg_profiles_guard_protected
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_profiles_protected_columns();

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

CREATE TRIGGER trg_org_members_updated_at
  BEFORE UPDATE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

CREATE TRIGGER trg_org_members_last_owner
  BEFORE UPDATE OF role OR DELETE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.fn_protect_last_org_owner();

CREATE TRIGGER trg_investigations_case_code
  BEFORE INSERT ON public.investigations
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_investigation_case_code();

CREATE TRIGGER trg_investigations_updated_at
  BEFORE UPDATE ON public.investigations
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

CREATE TRIGGER trg_investigations_guard_protected
  BEFORE UPDATE ON public.investigations
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_investigations_protected_columns();

CREATE TRIGGER trg_inv_members_updated_at
  BEFORE UPDATE ON public.investigation_members
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

CREATE TRIGGER trg_inv_members_last_owner
  BEFORE UPDATE OF role OR DELETE ON public.investigation_members
  FOR EACH ROW EXECUTE FUNCTION public.fn_protect_last_investigation_owner();

CREATE TRIGGER trg_evidence_updated_at
  BEFORE UPDATE ON public.evidence_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

CREATE TRIGGER trg_evidence_guard_protected
  BEFORE UPDATE ON public.evidence_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_evidence_protected_columns();

CREATE TRIGGER trg_evidence_sync_graph_node
  AFTER INSERT OR DELETE ON public.evidence_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_sync_graph_node_from_evidence();

CREATE TRIGGER trg_entity_sync_graph_node
  AFTER INSERT OR DELETE ON public.extracted_entities
  FOR EACH ROW EXECUTE FUNCTION public.fn_sync_graph_node_from_entity();

-- -----------------------------------------------------------------------------
-- 4. Trusted Workflow Functions (service_role only)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_sync_profile_email(
  p_user_id uuid,
  p_email text,
  p_full_name text DEFAULT NULL
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_profile public.profiles;
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (p_user_id, p_email, p_full_name)
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        updated_at = pg_catalog.now()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_bootstrap_personal_org(
  p_user_id uuid,
  p_org_name text,
  p_org_slug text
)
RETURNS public.organizations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_org public.organizations;
BEGIN
  INSERT INTO public.organizations (name, slug, is_personal, created_by)
  VALUES (p_org_name, p_org_slug, true, p_user_id)
  RETURNING * INTO v_org;

  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (v_org.id, p_user_id, 'owner');

  RETURN v_org;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_create_investigation_with_owner(
  p_org_id uuid,
  p_owner_id uuid,
  p_title text,
  p_description text DEFAULT NULL,
  p_case_code text DEFAULT NULL,
  p_is_sample boolean DEFAULT false
)
RETURNS public.investigations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inv public.investigations;
BEGIN
  INSERT INTO public.investigations (
    organization_id,
    case_code,
    title,
    description,
    is_sample,
    created_by
  )
  VALUES (
    p_org_id,
    p_case_code,
    p_title,
    p_description,
    p_is_sample,
    p_owner_id
  )
  RETURNING * INTO v_inv;

  INSERT INTO public.investigation_members (investigation_id, user_id, role)
  VALUES (v_inv.id, p_owner_id, 'owner');

  RETURN v_inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_transfer_org_ownership(
  p_org_id uuid,
  p_from_user_id uuid,
  p_to_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_from_user_id = p_to_user_id THEN
    RAISE EXCEPTION 'Source and target owners must be different users';
  END IF;

  PERFORM 1 FROM public.organizations WHERE id = p_org_id FOR UPDATE;

  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_org_id AND user_id = p_from_user_id AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'User % is not an owner of organization %', p_from_user_id, p_org_id;
  END IF;

  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (p_org_id, p_to_user_id, 'owner')
  ON CONFLICT (organization_id, user_id) DO UPDATE
    SET role = 'owner', updated_at = pg_catalog.now();

  UPDATE public.organization_members
  SET role = 'admin', updated_at = pg_catalog.now()
  WHERE organization_id = p_org_id AND user_id = p_from_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_transfer_investigation_ownership(
  p_investigation_id uuid,
  p_from_user_id uuid,
  p_to_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_from_user_id = p_to_user_id THEN
    RAISE EXCEPTION 'Source and target owners must be different users';
  END IF;

  PERFORM 1 FROM public.investigations WHERE id = p_investigation_id FOR UPDATE;

  IF NOT EXISTS (
    SELECT 1 FROM public.investigation_members
    WHERE investigation_id = p_investigation_id AND user_id = p_from_user_id AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'User % is not an owner of investigation %', p_from_user_id, p_investigation_id;
  END IF;

  INSERT INTO public.investigation_members (investigation_id, user_id, role)
  VALUES (p_investigation_id, p_to_user_id, 'owner')
  ON CONFLICT (investigation_id, user_id) DO UPDATE
    SET role = 'owner', updated_at = pg_catalog.now();

  UPDATE public.investigation_members
  SET role = 'editor', updated_at = pg_catalog.now()
  WHERE investigation_id = p_investigation_id AND user_id = p_from_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_delete_organization_trusted(
  p_org_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM pg_catalog.set_config('app.trusted_cascade_delete', 'on', true);
  DELETE FROM public.organizations WHERE id = p_org_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_delete_investigation_trusted(
  p_investigation_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM pg_catalog.set_config('app.trusted_cascade_delete', 'on', true);
  DELETE FROM public.investigations WHERE id = p_investigation_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Auth-Bound RLS Helper Functions
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_is_org_member(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    WHERE om.organization_id = p_org_id
      AND om.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.fn_has_org_role(p_org_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    WHERE om.organization_id = p_org_id
      AND om.user_id = auth.uid()
      AND om.role = ANY (p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.fn_is_investigation_member(p_investigation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.investigation_members im
    WHERE im.investigation_id = p_investigation_id
      AND im.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.fn_has_investigation_role(p_investigation_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.investigation_members im
    WHERE im.investigation_id = p_investigation_id
      AND im.user_id = auth.uid()
      AND im.role = ANY (p_roles)
  );
$$;

-- -----------------------------------------------------------------------------
-- 6. Sanitized Public Sample Views (SAMPLE-001 & SAMPLE-002 only)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.sample_cases_public AS
SELECT
  i.id,
  i.case_code,
  i.title,
  i.description,
  i.status,
  i.contract_version,
  i.created_at
FROM public.investigations i
WHERE i.is_sample = true
  AND i.case_code IN ('SAMPLE-001', 'SAMPLE-002');

CREATE OR REPLACE VIEW public.sample_findings_public AS
SELECT
  f.id,
  i.case_code,
  f.epistemic_level,
  f.finding_code,
  f.summary,
  f.confidence,
  f.created_at
FROM public.analysis_findings f
JOIN public.investigations i ON i.id = f.investigation_id
WHERE i.is_sample = true
  AND i.case_code IN ('SAMPLE-001', 'SAMPLE-002');

-- -----------------------------------------------------------------------------
-- 7. Explicit Privilege Baseline & Grants
-- -----------------------------------------------------------------------------

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- Allow authenticated users to execute only auth-bound RLS helpers
GRANT EXECUTE ON FUNCTION public.fn_is_org_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_has_org_role(uuid, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_is_investigation_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_has_investigation_role(uuid, text[]) TO authenticated;

-- Trusted workflow functions: service_role only
GRANT EXECUTE ON FUNCTION public.fn_sync_profile_email(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_bootstrap_personal_org(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_create_investigation_with_owner(uuid, uuid, text, text, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_transfer_org_ownership(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_transfer_investigation_ownership(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_delete_organization_trusted(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_delete_investigation_trusted(uuid) TO service_role;

-- Public anon read access strictly to sanitized sample views
GRANT SELECT ON public.sample_cases_public TO anon, authenticated;
GRANT SELECT ON public.sample_findings_public TO anon, authenticated;

-- Approved authenticated table/column privileges
-- Note: NO direct INSERT on profiles, investigations, evidence_items, consent_history, outbox_jobs, audit_logs
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, avatar_url) ON public.profiles TO authenticated;

GRANT SELECT ON public.organizations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_members TO authenticated;

GRANT SELECT ON public.investigations TO authenticated;
GRANT UPDATE (title, description) ON public.investigations TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.investigation_members TO authenticated;
GRANT SELECT ON public.consent_history TO authenticated;
GRANT SELECT ON public.graph_nodes TO authenticated;

GRANT SELECT ON public.evidence_items TO authenticated;
GRANT UPDATE (display_name, notes) ON public.evidence_items TO authenticated;

GRANT SELECT ON public.evidence_derivatives TO authenticated;
GRANT SELECT ON public.analysis_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.analysis_findings TO authenticated;
GRANT SELECT ON public.extracted_entities TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.evidence_relationships TO authenticated;
GRANT SELECT ON public.trust_assessments TO authenticated;
GRANT SELECT ON public.reports TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. Row Level Security (Enabled on all 17 tables)
-- -----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investigations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investigation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.graph_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_derivatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analysis_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analysis_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extracted_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trust_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbox_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- profiles
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- organizations
CREATE POLICY organizations_select_member ON public.organizations
  FOR SELECT TO authenticated
  USING (public.fn_is_org_member(id));

-- organization_members
CREATE POLICY org_members_select_member ON public.organization_members
  FOR SELECT TO authenticated
  USING (public.fn_is_org_member(organization_id));

CREATE POLICY org_members_insert_owner_admin ON public.organization_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.fn_has_org_role(organization_id, ARRAY['owner', 'admin'])
    AND role <> 'owner'
  );

CREATE POLICY org_members_update_owner_admin ON public.organization_members
  FOR UPDATE TO authenticated
  USING (public.fn_has_org_role(organization_id, ARRAY['owner', 'admin']))
  WITH CHECK (
    public.fn_has_org_role(organization_id, ARRAY['owner', 'admin'])
    AND role <> 'owner'
  );

CREATE POLICY org_members_delete_owner_admin ON public.organization_members
  FOR DELETE TO authenticated
  USING (public.fn_has_org_role(organization_id, ARRAY['owner', 'admin']));

-- investigations
CREATE POLICY investigations_select_member ON public.investigations
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(id));

CREATE POLICY investigations_update_owner_editor ON public.investigations
  FOR UPDATE TO authenticated
  USING (public.fn_has_investigation_role(id, ARRAY['owner', 'editor']))
  WITH CHECK (public.fn_has_investigation_role(id, ARRAY['owner', 'editor']));

-- investigation_members
CREATE POLICY inv_members_select_member ON public.investigation_members
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

CREATE POLICY inv_members_insert_owner ON public.investigation_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.fn_has_investigation_role(investigation_id, ARRAY['owner'])
    AND role <> 'owner'
  );

CREATE POLICY inv_members_update_owner ON public.investigation_members
  FOR UPDATE TO authenticated
  USING (public.fn_has_investigation_role(investigation_id, ARRAY['owner']))
  WITH CHECK (
    public.fn_has_investigation_role(investigation_id, ARRAY['owner'])
    AND role <> 'owner'
  );

CREATE POLICY inv_members_delete_owner ON public.investigation_members
  FOR DELETE TO authenticated
  USING (public.fn_has_investigation_role(investigation_id, ARRAY['owner']));

-- consent_history
CREATE POLICY consent_history_select_member ON public.consent_history
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

-- graph_nodes
CREATE POLICY graph_nodes_select_member ON public.graph_nodes
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

-- evidence_items
CREATE POLICY evidence_items_select_member ON public.evidence_items
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

CREATE POLICY evidence_items_update_owner_editor ON public.evidence_items
  FOR UPDATE TO authenticated
  USING (public.fn_has_investigation_role(investigation_id, ARRAY['owner', 'editor']))
  WITH CHECK (public.fn_has_investigation_role(investigation_id, ARRAY['owner', 'editor']));

-- evidence_derivatives
CREATE POLICY evidence_derivatives_select_member ON public.evidence_derivatives
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

-- analysis_runs
CREATE POLICY analysis_runs_select_member ON public.analysis_runs
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

-- analysis_findings (human annotations manageable by owner/editor/reviewer)
CREATE POLICY analysis_findings_select_member ON public.analysis_findings
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

CREATE POLICY analysis_findings_insert_human_annotation ON public.analysis_findings
  FOR INSERT TO authenticated
  WITH CHECK (
    public.fn_has_investigation_role(investigation_id, ARRAY['owner', 'editor', 'reviewer'])
    AND epistemic_level = 'HUMAN_ANNOTATION'
  );

CREATE POLICY analysis_findings_update_human_annotation ON public.analysis_findings
  FOR UPDATE TO authenticated
  USING (
    public.fn_has_investigation_role(investigation_id, ARRAY['owner', 'editor', 'reviewer'])
    AND epistemic_level = 'HUMAN_ANNOTATION'
  )
  WITH CHECK (
    public.fn_has_investigation_role(investigation_id, ARRAY['owner', 'editor', 'reviewer'])
    AND epistemic_level = 'HUMAN_ANNOTATION'
  );

CREATE POLICY analysis_findings_delete_human_annotation ON public.analysis_findings
  FOR DELETE TO authenticated
  USING (
    public.fn_has_investigation_role(investigation_id, ARRAY['owner', 'editor'])
    AND epistemic_level = 'HUMAN_ANNOTATION'
  );

-- extracted_entities
CREATE POLICY extracted_entities_select_member ON public.extracted_entities
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

-- evidence_relationships
CREATE POLICY evidence_relationships_select_member ON public.evidence_relationships
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

CREATE POLICY evidence_relationships_insert_owner_editor ON public.evidence_relationships
  FOR INSERT TO authenticated
  WITH CHECK (public.fn_has_investigation_role(investigation_id, ARRAY['owner', 'editor']));

CREATE POLICY evidence_relationships_delete_owner_editor ON public.evidence_relationships
  FOR DELETE TO authenticated
  USING (public.fn_has_investigation_role(investigation_id, ARRAY['owner', 'editor']));

-- trust_assessments
CREATE POLICY trust_assessments_select_member ON public.trust_assessments
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

-- reports
CREATE POLICY reports_select_member ON public.reports
  FOR SELECT TO authenticated
  USING (public.fn_is_investigation_member(investigation_id));

-- outbox_jobs & audit_logs: zero authenticated/anon access (service_role only)

COMMIT;
