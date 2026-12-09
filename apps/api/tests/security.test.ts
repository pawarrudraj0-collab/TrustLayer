import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config/env.js';
import { RedisOutboxDispatcher } from '../src/lib/redisOutbox.js';
import type { SupabaseClientFactory } from '../src/lib/supabase.js';
import { createAiEngineClient } from '../src/services/aiEngineClient.js';
import { createExternalInferenceClient } from '../src/services/externalInferenceClient.js';
import type { TrustLayerStore } from '../src/services/trustlayerStore.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '99999999-9999-4999-8999-999999999999';
const INV_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function createSecurityTestApp(throwOnList = false) {
  const store: TrustLayerStore = {
    async getOrganizationRole(orgId, userId) {
      if (orgId === ORG_B && userId === USER_A) return null;
      return 'owner';
    },
    async getInvestigationRole(_invId, userId) {
      return userId === USER_A ? 'owner' : null;
    },
    async ensurePersonalOrganization() {
      return 'org-personal';
    },
    async createInvestigationWithOwner(params) {
      const now = new Date().toISOString();
      return {
        id: INV_A,
        organizationId: params.organizationId,
        caseCode: 'TL-000001',
        title: params.title,
        status: 'open',
        allowExternalInference: false,
        allowThirdPartyProviders: false,
        allowDerivedArtifactRetention: false,
        contractVersion: '1.0.0',
        createdBy: params.ownerId,
        createdAt: now,
        updatedAt: now,
      };
    },
    async listInvestigationsForUser() {
      if (throwOnList) {
        throw new Error('pg_catalog constraint secret_internal_detail');
      }
      return [];
    },
    async getInvestigationById() {
      return null;
    },
    async updateInvestigation() {
      throw new Error('Unused');
    },
    async archiveInvestigation() {
      throw new Error('Unused');
    },
    async markInvestigationDeletionPending() {},
    async fenceInvestigationOutboxJobs() {
      return 0;
    },
    async listInvestigationStorageObjects() {
      return [];
    },
    async removeStorageObjects() {},
    async deleteInvestigationRecord() {},
    async writeAuditLog() {},
    async listAuditEvents() {
      return [];
    },
    async updateAccountConsent() {},
    async getAccountConsent() {
      return {
        allowExternalInference: false,
        allowThirdPartyProviders: false,
        allowDerivedArtifactRetention: false,
        disclosureVersion: '1.0.0',
      };
    },
    async updateInvestigationConsent() {
      throw new Error('Unused');
    },
    async createAwaitingEvidenceUpload(params) {
      const now = new Date().toISOString();
      return {
        id: params.id,
        investigationId: params.investigationId,
        uploadedBy: params.uploadedBy,
        modality: params.modality,
        displayName: params.displayName,
        mimeType: params.mimeType,
        byteSize: params.byteSize,
        storageBucket: params.storageBucket,
        storageKey: params.storageKey,
        uploadStatus: 'awaiting_upload',
        createdAt: now,
        updatedAt: now,
      };
    },
    async createSignedUploadUrl(params) {
      return { signedUrl: `https://storage.local/${params.storageKey}` };
    },
    async getEvidenceItemById() {
      return null;
    },
    async listEvidenceForInvestigation() {
      return [];
    },
    async downloadStorageObject() {
      return Buffer.alloc(0);
    },
    async uploadStorageObject() {},
    async markEvidenceUploaded() {
      throw new Error('Unused');
    },
    async fenceEvidenceOutboxJobs() {
      return 0;
    },
    async deleteEvidenceItem() {},
    async enqueueOutboxJob() {
      return {
        id: randomUUID(),
        investigationId: INV_A,
        jobType: 'test',
        payload: {},
        status: 'pending',
        attempts: 0,
        availableAt: new Date().toISOString(),
      };
    },
    async claimPendingOutboxJobs() {
      return [];
    },
    async completeOutboxJob() {},
    async retryOrDeadLetterOutboxJob() {
      return 'failed';
    },
    async createAnalysisRun() {
      throw new Error('Unused');
    },
    async completeAnalysisRun() {
      throw new Error('Unused');
    },
    async saveAnalysisFindings() {
      return [];
    },
    async listAnalysisFindings() {
      return [];
    },
    async saveExtractedEntities() {
      return [];
    },
    async listExtractedEntities() {
      return [];
    },
    async listGraphNodes() {
      return [];
    },
    async saveEvidenceRelationships() {
      return [];
    },
    async listEvidenceRelationships() {
      return [];
    },
    async saveTrustAssessment() {
      throw new Error('Unused');
    },
    async getLatestTrustAssessment() {
      return null;
    },
    async createReportRecord() {
      throw new Error('Unused');
    },
    async getReportById() {
      return null;
    },
  };

  const supabaseFactory: SupabaseClientFactory = {
    createUserClient() {
      throw new Error('Unused');
    },
    createServiceRoleClient() {
      throw new Error('Unused');
    },
    async verifyAccessToken(token) {
      return token === 'token-a' ? { userId: USER_A } : null;
    },
  };

  const config = loadApiConfig({});
  return createApp({
    config,
    supabaseFactory,
    store,
    dispatcher: new RedisOutboxDispatcher(undefined),
    aiEngine: createAiEngineClient(config),
  });
}

test('Security: cross-org investigation creation is blocked, path traversal sanitized, and 500s redacted', async () => {
  const app = createSecurityTestApp(true);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Cross-org investigation creation denied (403)
    const crossOrgRes = await fetch(`${baseUrl}/api/v1/investigations`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        organizationId: ORG_B,
        title: 'Unauthorized Org Case',
      }),
    });
    assert.equal(crossOrgRes.status, 403);

    // 2. Filename path traversal & dotfile prefix stripped in storageKey
    const uploadRes = await fetch(`${baseUrl}/api/v1/evidence/upload-url`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        investigationId: INV_A,
        modality: 'image',
        fileName: '../../../..evil.png',
        mimeType: 'image/png',
        byteSize: 128,
      }),
    });
    assert.equal(uploadRes.status, 201);
    const uploadBody = (await uploadRes.json()) as { storageKey: string };
    assert.ok(!uploadBody.storageKey.includes('..'));
    assert.ok(uploadBody.storageKey.endsWith('/evil.png'));

    // 3. Security headers + redacted 500 internal error
    const errRes = await fetch(`${baseUrl}/api/v1/investigations`, {
      headers: { Authorization: 'Bearer token-a' },
    });
    assert.equal(errRes.status, 500);
    assert.equal(errRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(errRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(errRes.headers.get('cache-control'), 'no-store');
    assert.equal(errRes.headers.get('x-powered-by'), null);
    const errBody = (await errRes.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(errBody.error.message, 'An unexpected error occurred');
    assert.ok(!errBody.error.message.includes('secret_internal_detail'));

    // 4. Empty PATCH rejected (400) and invalid evidenceId on analyze rejected (400)
    const emptyPatchRes = await fetch(`${baseUrl}/api/v1/investigations/${INV_A}`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer token-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(emptyPatchRes.status, 400);

    const badAnalyzeRes = await fetch(
      `${baseUrl}/api/v1/investigations/${INV_A}/analyze`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-a',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ evidenceId: 'not-a-uuid' }),
      },
    );
    assert.equal(badAnalyzeRes.status, 400);
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});

test('Security: external inference rejects insecure HTTP endpoint in production', async () => {
  let called = false;
  const prodConfig = loadApiConfig({
    NODE_ENV: 'production',
    EXTERNAL_INFERENCE_ENABLED: 'true',
    EXTERNAL_INFERENCE_PROVIDER: 'openai',
    EXTERNAL_INFERENCE_ENDPOINT: 'http://insecure.example.test/v1/chat',
    EXTERNAL_INFERENCE_MODEL_ID: 'm1',
    EXTERNAL_INFERENCE_API_KEY: 'k1',
  });
  const stubStore = {
    async getAccountConsent() {
      return {
        allowExternalInference: true,
        allowThirdPartyProviders: false,
        allowDerivedArtifactRetention: false,
        disclosureVersion: '1.0.0',
      };
    },
    async getInvestigationById() {
      return {
        id: INV_A,
        allowExternalInference: true,
      };
    },
    async writeAuditLog() {},
  } as unknown as TrustLayerStore;

  const client = createExternalInferenceClient(prodConfig, stubStore, (async () => {
    called = true;
    return new Response('{}', { status: 200 });
  }) as typeof fetch);

  const res = await client.runTripleLockedInference({
    investigationId: INV_A,
    actorId: USER_A,
    evidenceSummary: [],
  });
  assert.equal(res.executed, false);
  assert.equal(called, false);
  assert.match(res.reason ?? '', /HTTPS/);
});
