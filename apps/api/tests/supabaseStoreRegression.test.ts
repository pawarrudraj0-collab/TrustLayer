import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config/env.js';
import { RedisOutboxDispatcher } from '../src/lib/redisOutbox.js';
import type { SupabaseClientFactory } from '../src/lib/supabase.js';
import { createAiEngineClient } from '../src/services/aiEngineClient.js';
import { createSupabaseTrustLayerStore } from '../src/services/supabaseStore.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const USER_EMAIL = 'regression@trustlayer.test';
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52,
]);

type DbRow = Record<string, unknown>;

function createSchemaMockSupabaseFactory() {
  const tables = new Map<string, DbRow[]>([
    ['profiles', []],
    ['organizations', []],
    ['organization_members', []],
    ['investigations', []],
    ['investigation_members', []],
    ['consent_history', []],
    ['graph_nodes', []],
    ['evidence_items', []],
    ['evidence_derivatives', []],
    ['analysis_runs', []],
    ['analysis_findings', []],
    ['extracted_entities', []],
    ['evidence_relationships', []],
    ['trust_assessments', []],
    ['reports', []],
    ['outbox_jobs', []],
    ['audit_logs', []],
  ]);

  const storageObjects = new Map<string, Buffer>();
  const rpcCalls: string[] = [];
  let seq = 0;

  function makeQueryBuilder(table: string) {
    const filters: Array<(row: DbRow) => boolean> = [];
    let pendingAction: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: DbRow | DbRow[] | undefined;
    let limitCount: number | undefined;
    let expectSingle = false;
    let expectMaybeSingle = false;

    const execute = async () => {
      const rows = tables.get(table);
      if (!rows) {
        return { data: null, error: { message: `Unknown table ${table}` } };
      }

      if (pendingAction === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload ?? {}];
        const inserted = list.map((item) => {
          const now = new Date().toISOString();
          const record: DbRow = {
            id: (item['id'] as string | undefined) ?? randomUUID(),
            created_at: now,
            updated_at: now,
            ...item,
          };
          if (table === 'outbox_jobs') {
            record['attempts'] = record['attempts'] ?? 0;
            record['available_at'] = record['available_at'] ?? now;
          }
          rows.push(record);
          return record;
        });
        if (expectSingle || expectMaybeSingle) {
          return { data: inserted[0] ?? null, error: null };
        }
        return { data: inserted, error: null };
      }

      const matched = rows.filter((row) => filters.every((fn) => fn(row)));

      if (pendingAction === 'update') {
        const patch = (payload as DbRow | undefined) ?? {};
        if (table === 'evidence_items' && 'upload_status' in patch) {
          const allowed = new Set(['pending', 'uploaded', 'verified', 'failed']);
          if (!allowed.has(String(patch['upload_status']))) {
            return {
              data: null,
              error: { message: 'Invalid upload_status check constraint' },
            };
          }
        }
        const updated: DbRow[] = [];
        for (const row of matched) {
          Object.assign(row, patch, { updated_at: new Date().toISOString() });
          updated.push({ ...row });
        }
        if (expectSingle) {
          return updated[0]
            ? { data: updated[0], error: null }
            : { data: null, error: { message: 'PGRST116: 0 rows' } };
        }
        if (expectMaybeSingle) {
          return { data: updated[0] ?? null, error: null };
        }
        return { data: updated, error: null };
      }

      if (pendingAction === 'delete') {
        const remaining = rows.filter((row) => !filters.every((fn) => fn(row)));
        tables.set(table, remaining);
        return { data: matched, error: null };
      }

      const sliced =
        limitCount !== undefined ? matched.slice(0, limitCount) : matched;
      if (expectSingle) {
        return sliced[0]
          ? { data: sliced[0], error: null }
          : { data: null, error: { message: 'PGRST116: 0 rows' } };
      }
      if (expectMaybeSingle) {
        return { data: sliced[0] ?? null, error: null };
      }
      return { data: sliced, error: null };
    };

    const builder: Record<string, unknown> = {
      select() {
        return builder;
      },
      insert(data: DbRow | DbRow[]) {
        pendingAction = 'insert';
        payload = data;
        return builder;
      },
      update(data: DbRow) {
        pendingAction = 'update';
        payload = data;
        return builder;
      },
      delete() {
        pendingAction = 'delete';
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((row) => row[col] === val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((row) => vals.includes(row[col]));
        return builder;
      },
      lte() {
        return builder;
      },
      contains(col: string, obj: Record<string, unknown>) {
        filters.push((row) => {
          const val = row[col] as Record<string, unknown> | undefined;
          return val !== undefined && Object.entries(obj).every(([k, v]) => val[k] === v);
        });
        return builder;
      },
      or() {
        return builder;
      },
      order() {
        return builder;
      },
      range() {
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      single() {
        expectSingle = true;
        return execute();
      },
      maybeSingle() {
        expectMaybeSingle = true;
        return execute();
      },
      then(
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown,
      ) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  }

  const serviceClient = {
    from(table: string) {
      return makeQueryBuilder(table);
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      rpcCalls.push(fn);
      const now = new Date().toISOString();
      if (fn === 'fn_sync_profile_email') {
        const profile = {
          id: args['p_user_id'],
          email: args['p_email'],
          created_at: now,
          updated_at: now,
        };
        tables.get('profiles')?.push(profile);
        return { data: profile, error: null };
      }
      if (fn === 'fn_bootstrap_personal_org') {
        const orgId = randomUUID();
        const org = {
          id: orgId,
          name: args['p_org_name'],
          slug: args['p_org_slug'],
          is_personal: true,
          created_by: args['p_user_id'],
          created_at: now,
          updated_at: now,
        };
        tables.get('organizations')?.push(org);
        tables.get('organization_members')?.push({
          id: randomUUID(),
          organization_id: orgId,
          user_id: args['p_user_id'],
          role: 'owner',
          created_at: now,
          updated_at: now,
        });
        return { data: org, error: null };
      }
      if (fn === 'fn_create_investigation_with_owner') {
        seq += 1;
        const invId = randomUUID();
        const inv = {
          id: invId,
          organization_id: args['p_org_id'],
          case_code: `TL-${String(seq).padStart(6, '0')}`,
          title: args['p_title'],
          description: args['p_description'] ?? null,
          status: 'open',
          is_sample: false,
          allow_external_inference: false,
          allow_third_party_providers: false,
          allow_derived_artifact_retention: false,
          contract_version: '1.0.0',
          created_by: args['p_owner_id'],
          created_at: now,
          updated_at: now,
        };
        tables.get('investigations')?.push(inv);
        tables.get('investigation_members')?.push({
          id: randomUUID(),
          investigation_id: invId,
          user_id: args['p_owner_id'],
          role: 'owner',
          created_at: now,
          updated_at: now,
        });
        return { data: inv, error: null };
      }
      if (fn === 'fn_delete_investigation_trusted') {
        const id = args['p_investigation_id'];
        tables.set(
          'investigations',
          (tables.get('investigations') ?? []).filter((r) => r['id'] !== id),
        );
        tables.set(
          'investigation_members',
          (tables.get('investigation_members') ?? []).filter(
            (r) => r['investigation_id'] !== id,
          ),
        );
        tables.set(
          'evidence_items',
          (tables.get('evidence_items') ?? []).filter(
            (r) => r['investigation_id'] !== id,
          ),
        );
        return { data: null, error: null };
      }
      return { data: null, error: { message: `Unknown RPC ${fn}` } };
    },
    storage: {
      from(bucket: string) {
        return {
          async createSignedUploadUrl(key: string) {
            return {
              data: { signedUrl: `https://storage.local/${bucket}/${key}` },
              error: null,
            };
          },
          async download(key: string) {
            const buf = storageObjects.get(`${bucket}/${key}`);
            if (!buf) {
              return { data: null, error: { message: 'Not found' } };
            }
            return {
              data: {
                async arrayBuffer() {
                  return buf.buffer.slice(
                    buf.byteOffset,
                    buf.byteOffset + buf.byteLength,
                  );
                },
              },
              error: null,
            };
          },
          async upload(key: string, content: Buffer) {
            storageObjects.set(`${bucket}/${key}`, Buffer.from(content));
            return { data: { path: key }, error: null };
          },
          async remove(keys: string[]) {
            for (const k of keys) {
              storageObjects.delete(`${bucket}/${k}`);
            }
            return { data: [], error: null };
          },
        };
      },
    },
  };

  const factory: SupabaseClientFactory = {
    createUserClient() {
      throw new Error('Unused');
    },
    createServiceRoleClient() {
      return serviceClient as never;
    },
    async verifyAccessToken(token) {
      return token === 'valid-jwt'
        ? { userId: USER_ID, email: USER_EMAIL }
        : null;
    },
  };

  return { factory, storageObjects, rpcCalls };
}

test('Regression: SupabaseTrustLayerStore handles GET /:id, complete upload, analyze, and trusted delete', async () => {
  const { factory, storageObjects, rpcCalls } =
    createSchemaMockSupabaseFactory();
  const store = createSupabaseTrustLayerStore(factory);
  const config = loadApiConfig({});
  const app = createApp({
    config,
    supabaseFactory: factory,
    store,
    dispatcher: new RedisOutboxDispatcher(undefined),
    aiEngine: createAiEngineClient(config),
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const authHeader = { Authorization: 'Bearer valid-jwt' };

  try {
    // 1. Create investigation
    const createRes = await fetch(`${baseUrl}/api/v1/investigations`, {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Supabase Store Regression Check' }),
    });
    assert.equal(createRes.status, 201);
    const { investigation } = (await createRes.json()) as {
      investigation: { id: string; caseCode: string };
    };

    // 2. GET /api/v1/investigations/:id
    const detailRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}`,
      { headers: authHeader },
    );
    assert.equal(detailRes.status, 200);
    const detailBody = (await detailRes.json()) as {
      investigation: { id: string; title: string };
    };
    assert.equal(detailBody.investigation.id, investigation.id);

    // 3. Upload URL + storage put + POST /api/v1/evidence/:id/complete
    const urlRes = await fetch(`${baseUrl}/api/v1/evidence/upload-url`, {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        investigationId: investigation.id,
        modality: 'image',
        fileName: 'sample.png',
        mimeType: 'image/png',
        byteSize: VALID_PNG.byteLength,
      }),
    });
    assert.equal(urlRes.status, 201);
    const urlBody = (await urlRes.json()) as {
      evidenceId: string;
      storageBucket: string;
      storageKey: string;
    };

    storageObjects.set(
      `${urlBody.storageBucket}/${urlBody.storageKey}`,
      VALID_PNG,
    );

    const completeRes = await fetch(
      `${baseUrl}/api/v1/evidence/${urlBody.evidenceId}/complete`,
      {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          investigationId: investigation.id,
          storageKey: urlBody.storageKey,
          byteSize: VALID_PNG.byteLength,
        }),
      },
    );
    assert.equal(completeRes.status, 200);
    const completeBody = (await completeRes.json()) as {
      evidence: { uploadStatus: string; sha256?: string };
      outboxJobId: string;
    };
    assert.equal(completeBody.evidence.uploadStatus, 'uploaded');
    assert.equal(completeBody.evidence.sha256?.length, 64);
    assert.ok(completeBody.outboxJobId);

    // 4. POST /api/v1/investigations/:id/analyze
    const analyzeRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/analyze`,
      {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    assert.equal(analyzeRes.status, 200);
    const analyzeBody = (await analyzeRes.json()) as {
      findings: Array<{ epistemicLevel: string }>;
      assessment: { trustVerdict: string } | null;
    };
    assert.ok(analyzeBody.findings.length >= 2);
    assert.equal(analyzeBody.assessment?.trustVerdict, 'INCONCLUSIVE');

    // 5. Missing record update returns NotFoundError (not 500)
    await assert.rejects(
      () => store.updateInvestigation(randomUUID(), { title: 'Missing' }),
      /Investigation not found/,
    );

    // 6. Trusted hard delete executes fn_delete_investigation_trusted cleanly
    const delRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}`,
      { method: 'DELETE', headers: authHeader },
    );
    assert.equal(delRes.status, 200);
    assert.ok(rpcCalls.includes('fn_delete_investigation_trusted'));
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});
