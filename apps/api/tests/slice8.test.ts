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

function createE2EHarness(externalFetch: typeof fetch) {
  const investigations = new Map<string, InvestigationRecord>();
  const roles = new Map<string, Map<string, InvestigationRole>>();
  const evidence = new Map<string, EvidenceItemRecord>();
  const storage = new Map<string, Buffer>();
  const runs: AnalysisRunRecord[] = [];
  const findings: AnalysisFindingRecord[] = [];
  const entities: ExtractedEntityRecord[] = [];
  const relationships: EvidenceRelationshipRecord[] = [];
  const assessments: TrustAssessmentRecord[] = [];
  const reports = new Map<string, ReportRecord>();
  const auditEvents: AuditEventRecord[] = [];
  let accountConsent: ConsentUpdateParams = {
    allowExternalInference: true,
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
      return 'org-e2e';
    },
    async createInvestigationWithOwner(params) {
      const id = randomUUID();
      const now = new Date().toISOString();
      const rec: InvestigationRecord = {
        id,
        organizationId: params.organizationId,
        caseCode: 'TL-000801',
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
    async markInvestigationDeletionPending(id) {
      const inv = investigations.get(id);
      if (inv) investigations.set(id, { ...inv, status: 'deletion_pending' });
    },
    async fenceInvestigationOutboxJobs() {
      return 0;
    },
    async listInvestigationStorageObjects(invId) {
      return [...evidence.values()]
        .filter((e) => e.investigationId === invId)
        .map((e) => ({ bucket: e.storageBucket, key: e.storageKey }));
    },
    async removeStorageObjects(objects) {
      for (const o of objects) storage.delete(`${o.bucket}/${o.key}`);
    },
    async deleteInvestigationRecord(id) {
      investigations.delete(id);
      for (const [eid, e] of evidence.entries()) {
        if (e.investigationId === id) evidence.delete(eid);
      }
    },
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
    async listAuditEvents(invId) {
      return auditEvents.filter((e) => e.investigationId === invId);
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
    async deleteEvidenceItem(id) {
      evidence.delete(id);
    },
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
    async saveExtractedEntities(params) {
      const saved = params.entities.map((e) => ({
        id: randomUUID(),
        investigationId: params.investigationId,
        evidenceItemId: e.evidenceId,
        entityType: e.entityType,
        entityValue: e.entityValue,
        confidence: e.confidence,
        metadata: e.metadata,
        createdAt: new Date().toISOString(),
      }));
      entities.push(...saved);
      return saved;
    },
    async listExtractedEntities(invId) {
      return entities.filter((e) => e.investigationId === invId);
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

  const config = loadApiConfig({
    EXTERNAL_INFERENCE_ENABLED: 'true',
    EXTERNAL_INFERENCE_PROVIDER: 'openai',
    EXTERNAL_INFERENCE_ENDPOINT: 'https://api.example.test/v1/chat/completions',
    EXTERNAL_INFERENCE_MODEL_ID: 'test-model',
    EXTERNAL_INFERENCE_API_KEY: 'test-key',
  });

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
    externalInference: createExternalInferenceClient(config, store, externalFetch),
  });

  return { app, storage, auditEvents };
}

test('Slice 8: full lifecycle, consent revocation blocks external calls, and idempotent hard delete', async () => {
  let externalCalls = 0;
  const mockExternalFetch = (async () => {
    externalCalls += 1;
    return new Response(
      JSON.stringify({ summary: 'External hypothesis', confidence: 0.7 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const { app, storage, auditEvents } = createE2EHarness(mockExternalFetch);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Create investigation with consent initially true
    const invRes = await fetch(`${baseUrl}/api/v1/investigations`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Slice 8 E2E Case',
        externalInferenceConsent: {
          allowExternalInference: true,
          allowThirdPartyProviders: false,
          allowDerivedArtifactRetention: false,
        },
      }),
    });
    const { investigation } = (await invRes.json()) as {
      investigation: InvestigationRecord;
    };

    // 2. Upload image + text
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const up1 = await (
      await fetch(`${baseUrl}/api/v1/evidence/upload-url`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          investigationId: investigation.id,
          modality: 'image',
          fileName: 'photo.png',
          mimeType: 'image/png',
          byteSize: pngBytes.byteLength,
        }),
      })
    ).json() as { evidenceId: string; storageBucket: string; storageKey: string };
    storage.set(`${up1.storageBucket}/${up1.storageKey}`, pngBytes);
    await fetch(`${baseUrl}/api/v1/evidence/${up1.evidenceId}/complete`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        investigationId: investigation.id,
        storageKey: up1.storageKey,
        byteSize: pngBytes.byteLength,
      }),
    });

    // 3. Revoke investigation consent mid-flight via PATCH before analyze
    await fetch(`${baseUrl}/api/v1/investigations/${investigation.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ externalInferenceEnabled: false }),
    });

    // 4. Analyze with runExternalInference=true -> must block external HTTP call!
    const analyzeRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/analyze`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ runExternalInference: true }),
      },
    );
    assert.equal(analyzeRes.status, 200);
    assert.equal(externalCalls, 0);
    assert.ok(
      auditEvents.some((e) => e.action === 'external_inference.blocked'),
    );

    // 5. Timeline + PDF report export
    const tlRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/timeline`,
      { headers: { Authorization: 'Bearer token-owner' } },
    );
    assert.equal(tlRes.status, 200);

    const pdfRep = (await (
      await fetch(`${baseUrl}/api/v1/investigations/${investigation.id}/reports`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ format: 'pdf' }),
      })
    ).json()) as { downloadPath: string };
    const pdfDl = await fetch(`${baseUrl}${pdfRep.downloadPath}`, {
      headers: { Authorization: 'Bearer token-owner' },
    });
    assert.equal(pdfDl.status, 200);

    // 6. Idempotent hard deletion
    const del1 = (await (
      await fetch(`${baseUrl}/api/v1/investigations/${investigation.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer token-owner' },
      })
    ).json()) as { deleted: boolean; idempotent: boolean };
    assert.equal(del1.deleted, true);
    assert.equal(del1.idempotent, false);

    const del2 = (await (
      await fetch(`${baseUrl}/api/v1/investigations/${investigation.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer token-owner' },
      })
    ).json()) as { deleted: boolean; idempotent: boolean };
    assert.equal(del2.deleted, true);
    assert.equal(del2.idempotent, true);
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});
