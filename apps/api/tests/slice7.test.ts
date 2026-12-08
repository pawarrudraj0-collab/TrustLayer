import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config/env.js';
import { RedisOutboxDispatcher } from '../src/lib/redisOutbox.js';
import type { SupabaseClientFactory } from '../src/lib/supabase.js';
import type { InvestigationRole } from '../src/middleware/auth.js';
import { createAiEngineClient } from '../src/services/aiEngineClient.js';
import { createExternalInferenceClient } from '../src/services/externalInferenceClient.js';
import type {
  AnalysisFindingRecord,
  AnalysisRunRecord,
  AuditEventRecord,
  ConsentUpdateParams,
  EvidenceItemRecord,
  EvidenceRelationshipRecord,
  ExtractedEntityRecord,
  GraphNodeRecord,
  InvestigationRecord,
  OutboxJobRecord,
  ReportRecord,
  TrustAssessmentRecord,
  TrustLayerStore,
} from '../src/services/trustlayerStore.js';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';

function createSlice7Store() {
  const investigations = new Map<string, InvestigationRecord>();
  const roles = new Map<string, Map<string, InvestigationRole>>();
  const evidence = new Map<string, EvidenceItemRecord>();
  const storage = new Map<string, Buffer>();
  const runs: AnalysisRunRecord[] = [];
  const findings: AnalysisFindingRecord[] = [];
  const relationships: EvidenceRelationshipRecord[] = [];
  const assessments: TrustAssessmentRecord[] = [];
  const reports = new Map<string, ReportRecord>();
  const auditEvents: AuditEventRecord[] = [];
  let accountConsent: ConsentUpdateParams = {
    allowExternalInference: false,
    allowThirdPartyProviders: false,
    allowDerivedArtifactRetention: false,
    disclosureVersion: '1.0.0',
  };

  const store: TrustLayerStore = {
    async getOrganizationRole() {
      return 'owner';
    },
    async getInvestigationRole(invId, userId) {
      return roles.get(invId)?.get(userId) ?? null;
    },
    async ensurePersonalOrganization() {
      return 'org-1';
    },
    async createInvestigationWithOwner(params) {
      const id = randomUUID();
      const now = new Date().toISOString();
      const rec: InvestigationRecord = {
        id,
        organizationId: params.organizationId,
        caseCode: 'TL-000701',
        title: params.title,
        status: 'open',
        allowExternalInference: params.consent.allowExternalInference,
        allowThirdPartyProviders: false,
        allowDerivedArtifactRetention: false,
        contractVersion: '1.0.0',
        createdBy: params.ownerId,
        createdAt: now,
        updatedAt: now,
      };
      investigations.set(id, rec);
      roles.set(id, new Map([[params.ownerId, 'owner']]));
      return rec;
    },
    async listInvestigationsForUser() {
      return [...investigations.values()];
    },
    async getInvestigationById(id) {
      return investigations.get(id) ?? null;
    },
    async updateInvestigation(id, patch) {
      const inv = investigations.get(id)!;
      const updated = { ...inv, ...patch };
      investigations.set(id, updated);
      return updated;
    },
    async archiveInvestigation(id) {
      return investigations.get(id)!;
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
    async writeAuditLog(params) {
      auditEvents.push({
        id: randomUUID(),
        ...(params.investigationId !== undefined
          ? { investigationId: params.investigationId }
          : {}),
        actorId: params.actorId,
        action: params.action,
        metadata: params.metadata ?? {},
        createdAt: new Date().toISOString(),
      });
    },
    async listAuditEvents(investigationId) {
      return auditEvents.filter((e) => e.investigationId === investigationId);
    },
    async updateAccountConsent(_userId, consent) {
      accountConsent = consent;
    },
    async getAccountConsent() {
      return accountConsent;
    },
    async updateInvestigationConsent(id, _actorId, consent) {
      const inv = investigations.get(id)!;
      const updated = {
        ...inv,
        allowExternalInference: consent.allowExternalInference,
      };
      investigations.set(id, updated);
      return updated;
    },
    async createAwaitingEvidenceUpload(params) {
      const now = new Date().toISOString();
      const rec: EvidenceItemRecord = {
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
      evidence.set(rec.id, rec);
      return rec;
    },
    async createSignedUploadUrl(params) {
      return { signedUrl: `https://storage.local/${params.storageKey}` };
    },
    async getEvidenceItemById(id) {
      return evidence.get(id) ?? null;
    },
    async listEvidenceForInvestigation(invId) {
      return [...evidence.values()].filter((e) => e.investigationId === invId);
    },
    async downloadStorageObject(bucket, key) {
      return storage.get(`${bucket}/${key}`) ?? Buffer.alloc(0);
    },
    async uploadStorageObject(bucket, key, content) {
      storage.set(`${bucket}/${key}`, content);
    },
    async markEvidenceUploaded(params) {
      const rec = evidence.get(params.evidenceId)!;
      const updated: EvidenceItemRecord = {
        ...rec,
        uploadStatus: 'uploaded',
        sha256: params.sha256,
        byteSize: params.byteSize,
      };
      evidence.set(rec.id, updated);
      return updated;
    },
    async fenceEvidenceOutboxJobs() {
      return 0;
    },
    async deleteEvidenceItem() {},
    async enqueueOutboxJob(params): Promise<OutboxJobRecord> {
      return {
        id: randomUUID(),
        investigationId: params.investigationId,
        jobType: params.jobType,
        payload: params.payload,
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
    async createAnalysisRun(params) {
      const run: AnalysisRunRecord = {
        id: randomUUID(),
        investigationId: params.investigationId,
        pipelineName: params.pipelineName,
        status: 'running',
        usedExternalInference: params.usedExternalInference,
        createdAt: new Date().toISOString(),
      };
      runs.push(run);
      return run;
    },
    async completeAnalysisRun(runId) {
      const r = runs.find((x) => x.id === runId)!;
      r.status = 'completed';
      return r;
    },
    async saveAnalysisFindings(params) {
      const saved = params.findings.map((f) => ({
        id: randomUUID(),
        investigationId: params.investigationId,
        runId: params.runId,
        ...(params.evidenceItemId !== undefined
          ? { evidenceItemId: params.evidenceItemId }
          : {}),
        epistemicLevel: f.epistemicLevel,
        findingCode: f.findingCode,
        summary: f.summary,
        confidence: f.confidence,
        limitations: f.limitations,
        payload: f.payload,
        createdAt: new Date().toISOString(),
      }));
      findings.push(...saved);
      return saved;
    },
    async listAnalysisFindings(invId) {
      return findings.filter((f) => f.investigationId === invId);
    },
    async saveExtractedEntities(): Promise<ExtractedEntityRecord[]> {
      return [];
    },
    async listExtractedEntities(): Promise<ExtractedEntityRecord[]> {
      return [];
    },
    async listGraphNodes(): Promise<GraphNodeRecord[]> {
      return [];
    },
    async saveEvidenceRelationships(params) {
      const saved = params.relationships.map((r) => ({
        id: randomUUID(),
        investigationId: params.investigationId,
        sourceNodeId: r.sourceNodeId,
        targetNodeId: r.targetNodeId,
        relationshipType: r.relationshipType,
        epistemicLevel: r.epistemicLevel,
        weight: r.weight,
        metadata: r.metadata,
        createdAt: new Date().toISOString(),
      }));
      relationships.push(...saved);
      return saved;
    },
    async listEvidenceRelationships(invId) {
      return relationships.filter((r) => r.investigationId === invId);
    },
    async saveTrustAssessment(params) {
      const rec: TrustAssessmentRecord = {
        id: randomUUID(),
        investigationId: params.investigationId,
        trustVerdict: params.trustVerdict,
        coordinatedSyntheticStatus: params.coordinatedSyntheticStatus,
        rationale: params.rationale,
        limitations: params.limitations,
        contractVersion: '1.0.0',
        createdAt: new Date().toISOString(),
      };
      assessments.push(rec);
      return rec;
    },
    async getLatestTrustAssessment(invId) {
      return assessments.filter((a) => a.investigationId === invId).at(-1) ?? null;
    },
    async createReportRecord(params) {
      const rec: ReportRecord = {
        id: params.id,
        investigationId: params.investigationId,
        format: params.format,
        storageBucket: params.storageBucket,
        storageKey: params.storageKey,
        generatedBy: params.generatedBy,
        createdAt: new Date().toISOString(),
      };
      reports.set(rec.id, rec);
      return rec;
    },
    async getReportById(id) {
      return reports.get(id) ?? null;
    },
  };

  return { store, storage, auditEvents };
}

test('Slice 7: triple-locked external inference blocks unless all 3 locks are true', async () => {
  const { store, auditEvents } = createSlice7Store();
  let externalFetchCalls = 0;

  const mockFetch = (async () => {
    externalFetchCalls += 1;
    return new Response(
      JSON.stringify({ summary: 'Mocked external hypothesis', confidence: 0.6 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const inv = await store.createInvestigationWithOwner({
    organizationId: 'org-1',
    ownerId: OWNER_ID,
    title: 'Triple-Lock Consent Case',
    consent: {
      allowExternalInference: false,
      allowThirdPartyProviders: false,
      allowDerivedArtifactRetention: false,
      disclosureVersion: '1.0.0',
    },
  });

  // Lock 1 false (server env disabled)
  const disabledClient = createExternalInferenceClient(
    loadApiConfig({ EXTERNAL_INFERENCE_ENABLED: 'false' }),
    store,
    mockFetch,
  );
  const res1 = await disabledClient.runTripleLockedInference({
    investigationId: inv.id,
    actorId: OWNER_ID,
    evidenceSummary: [],
  });
  assert.equal(res1.executed, false);
  assert.equal(externalFetchCalls, 0);

  // Lock 1 true, Lock 2 false (account consent false)
  const enabledClient = createExternalInferenceClient(
    loadApiConfig({
      EXTERNAL_INFERENCE_ENABLED: 'true',
      EXTERNAL_INFERENCE_PROVIDER: 'openai',
      EXTERNAL_INFERENCE_ENDPOINT: 'https://api.example.test/v1/chat/completions',
      EXTERNAL_INFERENCE_MODEL_ID: 'test-model',
      EXTERNAL_INFERENCE_API_KEY: 'test-key-placeholder',
    }),
    store,
    mockFetch,
  );
  const res2 = await enabledClient.runTripleLockedInference({
    investigationId: inv.id,
    actorId: OWNER_ID,
    evidenceSummary: [],
  });
  assert.equal(res2.executed, false);
  assert.equal(externalFetchCalls, 0);

  // Lock 1 + 2 true, Lock 3 false (investigation consent false)
  await store.updateAccountConsent(OWNER_ID, {
    allowExternalInference: true,
    allowThirdPartyProviders: false,
    allowDerivedArtifactRetention: false,
    disclosureVersion: '1.0.0',
  });
  const res3 = await enabledClient.runTripleLockedInference({
    investigationId: inv.id,
    actorId: OWNER_ID,
    evidenceSummary: [],
  });
  assert.equal(res3.executed, false);
  assert.equal(externalFetchCalls, 0);

  // All 3 locks true -> executes once, tags provider, logs audit
  await store.updateInvestigationConsent(inv.id, OWNER_ID, {
    allowExternalInference: true,
    allowThirdPartyProviders: false,
    allowDerivedArtifactRetention: false,
    disclosureVersion: '1.0.0',
  });
  const res4 = await enabledClient.runTripleLockedInference({
    investigationId: inv.id,
    actorId: OWNER_ID,
    evidenceSummary: [
      {
        evidenceId: 'ev-1',
        modality: 'text',
        mimeType: 'text/plain',
        findingSummaries: ['Observed text'],
      },
    ],
  });
  assert.equal(res4.executed, true);
  assert.equal(externalFetchCalls, 1);
  assert.equal(res4.findings[0]?.payload['provider'], 'external:openai');
  assert.ok(
    res4.findings[0]?.limitations[0]?.includes('EXTERNAL_MODEL_INFERENCE_USED'),
  );
  assert.ok(
    auditEvents.some((e) => e.action === 'external_inference.blocked'),
  );
  assert.ok(
    auditEvents.some((e) => e.action === 'external_inference.executed'),
  );
});

test('Slice 7: chronological timeline endpoint and enriched JSON report', async () => {
  const { store, storage } = createSlice7Store();
  const config = loadApiConfig({});
  const supabaseFactory: SupabaseClientFactory = {
    createUserClient() {
      throw new Error('Unused');
    },
    createServiceRoleClient() {
      throw new Error('Unused');
    },
    async verifyAccessToken(token) {
      return token === 'token-owner' ? { userId: OWNER_ID } : null;
    },
  };
  const app = createApp({
    config,
    supabaseFactory,
    store,
    dispatcher: new RedisOutboxDispatcher(undefined),
    aiEngine: createAiEngineClient(config),
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const invRes = await fetch(`${baseUrl}/api/v1/investigations`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Timeline & Report Case' }),
    });
    const { investigation } = (await invRes.json()) as {
      investigation: InvestigationRecord;
    };

    const textBytes = Buffer.from('timeline test text', 'utf8');
    const upUrlRes = await fetch(`${baseUrl}/api/v1/evidence/upload-url`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        investigationId: investigation.id,
        modality: 'text',
        fileName: 't.txt',
        mimeType: 'text/plain',
        byteSize: textBytes.byteLength,
      }),
    });
    const upUrl = (await upUrlRes.json()) as {
      evidenceId: string;
      storageBucket: string;
      storageKey: string;
    };
    storage.set(`${upUrl.storageBucket}/${upUrl.storageKey}`, textBytes);
    await fetch(`${baseUrl}/api/v1/evidence/${upUrl.evidenceId}/complete`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        investigationId: investigation.id,
        storageKey: upUrl.storageKey,
        byteSize: textBytes.byteLength,
      }),
    });

    await fetch(`${baseUrl}/api/v1/investigations/${investigation.id}/analyze`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });

    const tlRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/timeline`,
      { headers: { Authorization: 'Bearer token-owner' } },
    );
    assert.equal(tlRes.status, 200);
    const tlBody = (await tlRes.json()) as {
      events: Array<{ category: string }>;
    };
    assert.ok(tlBody.events.some((e) => e.category === 'evidence'));
    assert.ok(tlBody.events.some((e) => e.category === 'finding'));

    const repRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/reports`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ format: 'json' }),
      },
    );
    const { downloadPath } = (await repRes.json()) as { downloadPath: string };
    const dlRes = await fetch(`${baseUrl}${downloadPath}`, {
      headers: { Authorization: 'Bearer token-owner' },
    });
    const reportJson = (await dlRes.json()) as {
      timeline: unknown[];
      externalInferenceProvenance: { investigationOptIn: boolean };
    };
    assert.ok(Array.isArray(reportJson.timeline) && reportJson.timeline.length > 0);
    assert.equal(reportJson.externalInferenceProvenance.investigationOptIn, false);
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});
