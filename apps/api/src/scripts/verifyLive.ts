import { randomUUID } from 'node:crypto';
import { loadApiConfig, validateStartupConfig } from '../config/env.js';
import { createSupabaseClientFactory } from '../lib/supabase.js';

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

  // 1. Verify database connectivity & core schema tables
  const tablesToCheck = ['investigations', 'outbox_jobs', 'audit_logs'] as const;
  for (const table of tablesToCheck) {
    const { error } = await serviceClient.from(table).select('id').limit(1);
    if (error) {
      throw new Error(`Database smoke check failed on '${table}': ${error.message}`);
    }
  }

  // Verify RPC function presence without mutating data
  const { error: rpcError } = await serviceClient.rpc('fn_is_org_member', {
    p_org_id: randomUUID(),
  });
  if (rpcError) {
    throw new Error(`RPC smoke check failed: ${rpcError.message}`);
  }
  console.log('[verify:live] Database connectivity, core tables, and RPCs OK.');

  // 2. Verify private storage bucket signed upload URL & cleanup
  const smokeKey = `_smoke/${randomUUID()}.png`;
  const { data: signedData, error: signError } = await serviceClient.storage
    .from(config.storageBucketEvidence)
    .createSignedUploadUrl(smokeKey);

  if (signError || !signedData?.signedUrl) {
    throw new Error(
      `Storage signed upload URL check failed: ${signError?.message ?? 'missing signedUrl'}`,
    );
  }

  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  const putRes = await fetch(signedData.signedUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/png' },
    body: pngBytes,
  });
  if (!putRes.ok) {
    throw new Error(`Signed upload PUT failed with HTTP ${putRes.status}`);
  }

  const { error: removeError } = await serviceClient.storage
    .from(config.storageBucketEvidence)
    .remove([smokeKey]);
  if (removeError) {
    throw new Error(`Storage cleanup failed: ${removeError.message}`);
  }

  console.log(
    `[verify:live] Private bucket '${config.storageBucketEvidence}' signed upload & cleanup OK.`,
  );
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
