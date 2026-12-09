import { randomUUID } from 'node:crypto';
import { loadApiConfig, validateStartupConfig } from '../config/env.js';
import { computeSha256, inspectMagicBytes } from '../lib/magicBytes.js';
import { createSupabaseClientFactory } from '../lib/supabase.js';
import { createSupabaseTrustLayerStore } from '../services/supabaseStore.js';

async function main(): Promise<void> {
  const config = loadApiConfig();
  const diagnostics = validateStartupConfig(config);

  const isPlaceholder =
    !config.supabaseUrl ||
    config.supabaseUrl.includes('your-project-ref.supabase.co');

  if (!diagnostics.ready || isPlaceholder) {
    console.log(
      '[verify:live] Skipping live Supabase smoke checks: live credentials not configured.',
    );
    process.exit(0);
  }

  const factory = createSupabaseClientFactory(config);
  const serviceClient = factory.createServiceRoleClient();
  const store = createSupabaseTrustLayerStore(factory);

  // 1. Verify database connectivity & core schema tables
  const tablesToCheck = [
    'investigations',
    'evidence_items',
    'analysis_runs',
    'analysis_findings',
    'outbox_jobs',
    'audit_logs',
  ] as const;
  for (const table of tablesToCheck) {
    const { error } = await serviceClient.from(table).select('id').limit(1);
    if (error) {
      throw new Error(
        `Database smoke check failed on '${table}': ${error.message}`,
      );
    }
  }

  const { error: rpcError } = await serviceClient.rpc('fn_is_org_member', {
    p_org_id: randomUUID(),
  });
  if (rpcError) {
    throw new Error(`RPC smoke check failed: ${rpcError.message}`);
  }
  console.log('[verify:live] Database connectivity, core tables, and RPCs OK.');

  // 2. End-to-end live DB & storage lifecycle with complete cleanup
  const smokeUserId = randomUUID();
  const smokeEmail = `smoke-${smokeUserId.slice(0, 8)}@verify.trustlayer.local`;
  let smokeOrgId: string | undefined;
  let smokeInvId: string | undefined;

  try {
    const { error: profileErr } = await serviceClient.rpc(
      'fn_sync_profile_email',
      {
        p_user_id: smokeUserId,
        p_email: smokeEmail,
      },
    );
    if (profileErr) {
      throw new Error(`Smoke profile sync failed: ${profileErr.message}`);
    }

    smokeOrgId = await store.ensurePersonalOrganization(
      smokeUserId,
      smokeEmail,
    );

    const inv = await store.createInvestigationWithOwner({
      organizationId: smokeOrgId,
      ownerId: smokeUserId,
      title: '__verify_live_smoke__',
      consent: {
        allowExternalInference: false,
        allowThirdPartyProviders: false,
        allowDerivedArtifactRetention: false,
        disclosureVersion: config.disclosureVersion,
      },
    });
    smokeInvId = inv.id;

    // Exercise getInvestigationRole & getInvestigationById (GET /:id backing queries)
    const role = await store.getInvestigationRole(inv.id, smokeUserId);
    if (role !== 'owner') {
      throw new Error(`Expected 'owner' role on smoke investigation, got ${role}`);
    }
    const fetchedInv = await store.getInvestigationById(inv.id);
    if (!fetchedInv || fetchedInv.id !== inv.id) {
      throw new Error('Smoke getInvestigationById returned missing record');
    }

    // Exercise evidence upload-url -> signed PUT -> download -> magic bytes -> complete
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const evidenceId = randomUUID();
    const storageKey = `investigations/${inv.id}/${evidenceId}/smoke.png`;

    await store.createAwaitingEvidenceUpload({
      id: evidenceId,
      investigationId: inv.id,
      uploadedBy: smokeUserId,
      modality: 'image',
      displayName: 'smoke.png',
      mimeType: 'image/png',
      byteSize: pngBytes.byteLength,
      storageBucket: config.storageBucketEvidence,
      storageKey,
    });

    const { signedUrl } = await store.createSignedUploadUrl({
      bucket: config.storageBucketEvidence,
      storageKey,
      expiresInSeconds: 120,
    });

    const putRes = await fetch(signedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: pngBytes,
    });
    if (!putRes.ok) {
      throw new Error(`Signed upload PUT failed with HTTP ${putRes.status}`);
    }

    const downloaded = await store.downloadStorageObject(
      config.storageBucketEvidence,
      storageKey,
    );
    const magic = inspectMagicBytes(downloaded, 'image/png', 'image');
    if (!magic.valid) {
      throw new Error('Smoke PNG magic-byte verification failed');
    }
    const sha256 = computeSha256(downloaded);

    const completedEv = await store.markEvidenceUploaded({
      evidenceId,
      sha256,
      byteSize: downloaded.byteLength,
    });
    if (completedEv.uploadStatus !== 'uploaded') {
      throw new Error(
        `Expected uploadStatus 'uploaded', got ${completedEv.uploadStatus}`,
      );
    }

    await store.enqueueOutboxJob({
      investigationId: inv.id,
      jobType: 'evidence.analyze.image',
      payload: { evidenceId: completedEv.id, sha256 },
    });

    console.log(
      `[verify:live] E2E investigation read & '${config.storageBucketEvidence}' upload completion OK.`,
    );
  } finally {
    if (smokeInvId) {
      const objects = await store
        .listInvestigationStorageObjects(smokeInvId)
        .catch(() => []);
      await store.removeStorageObjects(objects).catch(() => undefined);
      await store.markInvestigationDeletionPending(smokeInvId).catch(() => undefined);
      await store.fenceInvestigationOutboxJobs(smokeInvId).catch(() => undefined);
      await store.deleteInvestigationRecord(smokeInvId).catch(() => undefined);
    }
    if (smokeOrgId) {
      await serviceClient
        .rpc('fn_delete_organization_trusted', { p_org_id: smokeOrgId })
        .then(undefined, () => undefined);
    }
    await serviceClient
      .from('profiles')
      .delete()
      .eq('id', smokeUserId)
      .then(undefined, () => undefined);
  }

  console.log(
    `[verify:live] Readiness summary: externalInferenceEnabled=${diagnostics.readiness.externalInferenceEnabled}, redisConfigured=${diagnostics.readiness.redisConfigured}`,
  );
}

main().catch((err) => {
  console.error(
    '[verify:live] FAILED:',
    err instanceof Error ? err.message : 'Unknown error',
  );
  process.exit(1);
});
