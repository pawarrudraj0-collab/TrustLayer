-- =============================================================================
-- Project TrustLayer — Fix Trigger NULLIF Grammar & Trusted Investigation Delete
-- Migration: 0002_fix_trigger_nullif_and_cascade_delete.sql
-- =============================================================================

BEGIN;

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

REVOKE ALL ON FUNCTION public.fn_delete_investigation_trusted(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_delete_investigation_trusted(uuid) TO service_role;

COMMIT;
