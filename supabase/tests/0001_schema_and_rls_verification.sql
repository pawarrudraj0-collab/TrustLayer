-- =============================================================================
-- Project TrustLayer — Schema, Privilege & RLS Verification Script
-- Target: PostgreSQL 15+ (Supabase)
-- Wrapped in BEGIN ... ROLLBACK so all test fixtures are reverted.
-- =============================================================================

BEGIN;

-- Create temporary fixture table for sharing UUIDs across DO blocks
CREATE TEMP TABLE _test_ctx (
  key text PRIMARY KEY,
  val uuid NOT NULL
) ON COMMIT DROP;

-- -----------------------------------------------------------------------------
-- Setup: Bootstrap users, org, investigations, evidence, entities, samples
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_owner_id uuid := gen_random_uuid();
  v_other_id uuid := gen_random_uuid();
  v_org_id uuid;
  v_inv1_id uuid;
  v_inv2_id uuid;
  v_sample1_id uuid;
  v_sample_hidden_id uuid;
  v_ev1_id uuid := gen_random_uuid();
  v_ev2_id uuid := gen_random_uuid();
  v_run1_id uuid := gen_random_uuid();
  v_run_sample_id uuid := gen_random_uuid();
  v_run_hidden_id uuid := gen_random_uuid();
  v_ent1_id uuid := gen_random_uuid();
BEGIN
  PERFORM public.fn_sync_profile_email(v_owner_id, 'owner@trustlayer.test', 'Owner User');
  PERFORM public.fn_sync_profile_email(v_other_id, 'other@trustlayer.test', 'Other User');

  SELECT id INTO v_org_id
  FROM public.fn_bootstrap_personal_org(v_owner_id, 'Owner Org', 'owner-org-test');

  SELECT id INTO v_inv1_id
  FROM public.fn_create_investigation_with_owner(v_org_id, v_owner_id, 'Case One', 'Primary test case');

  SELECT id INTO v_inv2_id
  FROM public.fn_create_investigation_with_owner(v_org_id, v_owner_id, 'Case Two', 'Secondary test case');

  -- Verify TL-000001 format auto-generation
  IF NOT EXISTS (
    SELECT 1 FROM public.investigations WHERE id = v_inv1_id AND case_code ~ '^TL-[0-9]{6}$'
  ) THEN
    RAISE EXCEPTION 'Expected auto-generated TL-XXXXXX case_code for investigation %', v_inv1_id;
  END IF;

  INSERT INTO public.evidence_items (
    id, investigation_id, uploaded_by, modality, display_name, mime_type, byte_size, storage_bucket, storage_key
  ) VALUES
    (v_ev1_id, v_inv1_id, v_owner_id, 'image', 'photo1.png', 'image/png', 1024, 'trustlayer-evidence', 'inv1/photo1.png'),
    (v_ev2_id, v_inv2_id, v_owner_id, 'audio', 'clip2.wav', 'audio/wav', 2048, 'trustlayer-evidence', 'inv2/clip2.wav');

  INSERT INTO public.analysis_runs (id, investigation_id, evidence_item_id, pipeline_name, status)
  VALUES (v_run1_id, v_inv1_id, v_ev1_id, 'image-forensics', 'completed');

  INSERT INTO public.analysis_findings (investigation_id, run_id, evidence_item_id, epistemic_level, finding_code, summary)
  VALUES (v_inv1_id, v_run1_id, v_ev1_id, 'OBSERVED_FACT', 'EXIF_PRESENT', 'EXIF metadata parsed');

  INSERT INTO public.extracted_entities (id, investigation_id, evidence_item_id, run_id, entity_type, entity_value)
  VALUES (v_ent1_id, v_inv1_id, v_ev1_id, v_run1_id, 'domain', 'example.org');

  -- Sample cases: SAMPLE-001 (public) and SAMPLE-999 (must NOT appear in sample views)
  SELECT id INTO v_sample1_id
  FROM public.fn_create_investigation_with_owner(v_org_id, v_owner_id, 'Public Sample 1', 'Sanitized sample', 'SAMPLE-001', true);

  SELECT id INTO v_sample_hidden_id
  FROM public.fn_create_investigation_with_owner(v_org_id, v_owner_id, 'Hidden Sample 999', 'Not allowlisted', 'SAMPLE-999', true);

  INSERT INTO public.analysis_runs (id, investigation_id, pipeline_name, status)
  VALUES
    (v_run_sample_id, v_sample1_id, 'sample-pipeline', 'completed'),
    (v_run_hidden_id, v_sample_hidden_id, 'sample-pipeline', 'completed');

  INSERT INTO public.analysis_findings (investigation_id, run_id, epistemic_level, finding_code, summary)
  VALUES
    (v_sample1_id, v_run_sample_id, 'OBSERVED_FACT', 'SAMPLE_FACT', 'Visible sample finding'),
    (v_sample_hidden_id, v_run_hidden_id, 'OBSERVED_FACT', 'HIDDEN_FACT', 'Must not be visible to anon');

  INSERT INTO _test_ctx (key, val) VALUES
    ('owner_id', v_owner_id),
    ('other_id', v_other_id),
    ('org_id', v_org_id),
    ('inv1_id', v_inv1_id),
    ('inv2_id', v_inv2_id),
    ('ev1_id', v_ev1_id),
    ('ev2_id', v_ev2_id),
    ('run1_id', v_run1_id),
    ('ent1_id', v_ent1_id);
END $$;

-- -----------------------------------------------------------------------------
-- Test 1: Cross-investigation FK rejection (SQLSTATE 23503)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_inv1_id uuid := (SELECT val FROM _test_ctx WHERE key = 'inv1_id');
  v_ev2_id uuid := (SELECT val FROM _test_ctx WHERE key = 'ev2_id');
  v_run1_id uuid := (SELECT val FROM _test_ctx WHERE key = 'run1_id');
BEGIN
  BEGIN
    INSERT INTO public.analysis_findings (
      investigation_id, run_id, evidence_item_id, epistemic_level, finding_code, summary
    ) VALUES (
      v_inv1_id, v_run1_id, v_ev2_id, 'DETECTOR_SIGNAL', 'CROSS_INV_TEST', 'Should fail FK'
    );
    RAISE EXCEPTION 'Expected SQLSTATE 23503 for cross-investigation evidence_item_id';
  EXCEPTION
    WHEN foreign_key_violation THEN
      -- Expected SQLSTATE 23503
      NULL;
  END;
END $$;

-- -----------------------------------------------------------------------------
-- Test 2: Graph node sync & cascading relationship deletion
--         + Test 3: Optional reference ON DELETE SET NULL preserving investigation_id
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_inv1_id uuid := (SELECT val FROM _test_ctx WHERE key = 'inv1_id');
  v_ev1_id uuid := (SELECT val FROM _test_ctx WHERE key = 'ev1_id');
  v_ent1_id uuid := (SELECT val FROM _test_ctx WHERE key = 'ent1_id');
  v_run1_id uuid := (SELECT val FROM _test_ctx WHERE key = 'run1_id');
  v_rel_count integer;
  v_finding_ev uuid;
  v_finding_inv uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.graph_nodes WHERE id = v_ev1_id AND node_type = 'evidence') THEN
    RAISE EXCEPTION 'Expected graph_node for evidence %', v_ev1_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.graph_nodes WHERE id = v_ent1_id AND node_type = 'entity') THEN
    RAISE EXCEPTION 'Expected graph_node for entity %', v_ent1_id;
  END IF;

  INSERT INTO public.evidence_relationships (
    investigation_id, source_node_id, target_node_id, relationship_type
  ) VALUES (
    v_inv1_id, v_ev1_id, v_ent1_id, 'MENTIONS_DOMAIN'
  );

  -- Delete evidence item: should remove graph_node, cascade relationship, and SET NULL on analysis_findings.evidence_item_id while preserving investigation_id
  DELETE FROM public.evidence_items WHERE id = v_ev1_id;

  IF EXISTS (SELECT 1 FROM public.graph_nodes WHERE id = v_ev1_id) THEN
    RAISE EXCEPTION 'Expected graph_node % to be deleted on evidence_items delete', v_ev1_id;
  END IF;

  SELECT count(*)::integer INTO v_rel_count
  FROM public.evidence_relationships
  WHERE investigation_id = v_inv1_id AND source_node_id = v_ev1_id;

  IF v_rel_count <> 0 THEN
    RAISE EXCEPTION 'Expected cascading deletion of evidence_relationships, found %', v_rel_count;
  END IF;

  SELECT evidence_item_id, investigation_id
  INTO v_finding_ev, v_finding_inv
  FROM public.analysis_findings
  WHERE run_id = v_run1_id
  LIMIT 1;

  IF v_finding_ev IS NOT NULL OR v_finding_inv <> v_inv1_id THEN
    RAISE EXCEPTION 'Expected ON DELETE SET NULL (evidence_item_id) to preserve investigation_id';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- Test 4: Privilege boundaries for authenticated role
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_owner_id uuid := (SELECT val FROM _test_ctx WHERE key = 'owner_id');
  v_org_id uuid := (SELECT val FROM _test_ctx WHERE key = 'org_id');
  v_inv1_id uuid := (SELECT val FROM _test_ctx WHERE key = 'inv1_id');
  v_ev2_id uuid := (SELECT val FROM _test_ctx WHERE key = 'ev2_id');
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);

  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Blocked direct INSERT on protected tables
  BEGIN
    INSERT INTO public.investigations (organization_id, title, created_by)
    VALUES (v_org_id, 'Unauthorized Direct Insert', v_owner_id);
    RAISE EXCEPTION 'Expected authenticated INSERT on investigations to be denied';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.evidence_items (
      investigation_id, uploaded_by, modality, display_name, mime_type, byte_size, storage_bucket, storage_key
    ) VALUES (
      v_inv1_id, v_owner_id, 'text', 'direct.txt', 'text/plain', 10, 'b', 'k'
    );
    RAISE EXCEPTION 'Expected authenticated INSERT on evidence_items to be denied';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.audit_logs (action) VALUES ('SPOOF');
    RAISE EXCEPTION 'Expected authenticated INSERT on audit_logs to be denied';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  -- Blocked UPDATE on protected columns (profiles, investigations, evidence_items)
  BEGIN
    UPDATE public.profiles SET is_system_admin = true WHERE id = v_owner_id;
    RAISE EXCEPTION 'Expected authenticated UPDATE of profiles.is_system_admin to be denied';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.investigations SET status = 'completed' WHERE id = v_inv1_id;
    RAISE EXCEPTION 'Expected authenticated UPDATE of investigations.status to be denied';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.evidence_items SET sha256 = repeat('a', 64) WHERE id = v_ev2_id;
    RAISE EXCEPTION 'Expected authenticated UPDATE of evidence_items.sha256 to be denied';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  -- Allowed UPDATE on safe metadata columns
  UPDATE public.profiles SET full_name = 'Updated Owner' WHERE id = v_owner_id;
  UPDATE public.investigations SET title = 'Updated Case One' WHERE id = v_inv1_id;
  UPDATE public.evidence_items SET notes = 'Verified note' WHERE id = v_ev2_id;

  EXECUTE 'RESET ROLE';
END $$;

-- -----------------------------------------------------------------------------
-- Test 5: Role escalation, last-owner protection & transactional ownership transfer
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_owner_id uuid := (SELECT val FROM _test_ctx WHERE key = 'owner_id');
  v_other_id uuid := (SELECT val FROM _test_ctx WHERE key = 'other_id');
  v_org_id uuid := (SELECT val FROM _test_ctx WHERE key = 'org_id');
  v_inv1_id uuid := (SELECT val FROM _test_ctx WHERE key = 'inv1_id');
  v_new_owner_role text;
  v_old_owner_role text;
BEGIN
  -- 5a. Authenticated owner cannot self-promote another user to 'owner' via direct insert/update (RLS blocks role = 'owner')
  PERFORM set_config('request.jwt.claim.sub', v_owner_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  BEGIN
    INSERT INTO public.organization_members (organization_id, user_id, role)
    VALUES (v_org_id, v_other_id, 'owner');
    RAISE EXCEPTION 'Expected RLS to block direct insertion of role=owner';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  -- 5b. Last-owner protection blocks deleting or demoting sole owner
  BEGIN
    DELETE FROM public.organization_members WHERE organization_id = v_org_id AND user_id = v_owner_id;
    RAISE EXCEPTION 'Expected last-owner trigger to block deleting sole org owner';
  EXCEPTION
    WHEN raise_exception THEN NULL;
  END;

  BEGIN
    DELETE FROM public.investigation_members WHERE investigation_id = v_inv1_id AND user_id = v_owner_id;
    RAISE EXCEPTION 'Expected last-owner trigger to block deleting sole investigation owner';
  EXCEPTION
    WHEN raise_exception THEN NULL;
  END;

  EXECUTE 'RESET ROLE';

  -- 5c. Trusted transactional ownership transfer succeeds
  PERFORM public.fn_transfer_org_ownership(v_org_id, v_owner_id, v_other_id);

  SELECT role INTO v_new_owner_role
  FROM public.organization_members
  WHERE organization_id = v_org_id AND user_id = v_other_id;

  SELECT role INTO v_old_owner_role
  FROM public.organization_members
  WHERE organization_id = v_org_id AND user_id = v_owner_id;

  IF v_new_owner_role <> 'owner' OR v_old_owner_role <> 'admin' THEN
    RAISE EXCEPTION 'Ownership transfer failed: new=% old=%', v_new_owner_role, v_old_owner_role;
  END IF;

  PERFORM public.fn_transfer_investigation_ownership(v_inv1_id, v_owner_id, v_other_id);
END $$;

-- -----------------------------------------------------------------------------
-- Test 6: Anonymous sample isolation (anon reads only SAMPLE-001/SAMPLE-002 views)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_sample_count integer;
  v_hidden_count integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  EXECUTE 'SET LOCAL ROLE anon';

  SELECT count(*)::integer INTO v_sample_count
  FROM public.sample_cases_public
  WHERE case_code IN ('SAMPLE-001', 'SAMPLE-002');

  SELECT count(*)::integer INTO v_hidden_count
  FROM public.sample_cases_public
  WHERE case_code NOT IN ('SAMPLE-001', 'SAMPLE-002');

  IF v_sample_count < 1 OR v_hidden_count <> 0 THEN
    RAISE EXCEPTION 'Unexpected sample_cases_public visibility: visible=% hidden=%', v_sample_count, v_hidden_count;
  END IF;

  -- Direct base table access must be denied for anon
  BEGIN
    PERFORM 1 FROM public.investigations LIMIT 1;
    RAISE EXCEPTION 'Expected anon SELECT on public.investigations to be denied';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM public.profiles LIMIT 1;
    RAISE EXCEPTION 'Expected anon SELECT on public.profiles to be denied';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  EXECUTE 'RESET ROLE';
END $$;

ROLLBACK;
