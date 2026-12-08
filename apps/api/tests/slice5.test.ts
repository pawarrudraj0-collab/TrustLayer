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
import type {
  AnalysisFindingRecord,
  AnalysisRunRecord,
  AuditEventRecord,
  ConsentUpdateParams,
  EvidenceItemRecord,
  EvidenceRelationshipRecord,
  ExtractedEntityRecord,
  GraphNodeRecord,
  InvestigationListFilter,
  InvestigationRecord,
  OutboxJobRecord,
  ReportRecord,
  TrustAssessmentRecord,
  TrustLayerStore,
} from '../src/services/trustlayerStore.js';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const VIEWER_ID = '22222222-2222-4222-8222-222222222222';

function createSlice5Harness() {
  const investigations = new Map<string, InvestigationRecord>();
  const roles = new Map<string, Map<string, InvestigationRole>>();
  const evidence = new Map<string, EvidenceItemRecord>();
  const storage = new Map<string, Buffer>();
  const runs: AnalysisRunRecord[] = [];
  const findings: AnalysisFindingRecord[] = [];
  const entities: ExtractedEntityRecord[] = [];
  const relationships: EvidenceRelationshipRecord[] = [];
  const assessments: TrustAssessmentRecord[] = [];
  const outboxJobs: OutboxJobRecord[] = [];
  const auditEvents: AuditEventRecord[] = [];
  let seq = 0;

  const store: TrustLayerStore = {
    async getOrganizationRole(_orgId, userId) {
      return userId === OWNER_ID ? 'owner' : null;
    },
    async getInvestigationRole(investigationId, userId) {
      return roles.get(investigationId)?.get(userId) ?? null;
    },
    async ensurePersonalOrganization(userId) {
      return `org-${userId.slice(0, 8)}`;
    },
    async createInvestigationWithOwner(params) {
      seq += 1;
      const id = randomUUID();
      const now = new Date().toISOString();
      const rec: InvestigationRecord = {
        id,
        organizationId: params.organizationId,
        caseCode: `TL-${String(seq).padStart(6, '0')}`,
        title: params.title,
        status: 'open',
        allowExternalInference: params.consent.allowExternalInference,
        allowThirdPartyProviders: params.consent.allowThirdPartyProviders,
        allowDerivedArtifactRetention:
          params.consent.allowDerivedArtifactRetention,
        contractVersion: '1.0.0',
        createdBy: params.ownerId,
        createdAt: now,
        updatedAt: now,
      };
      investigations.set(id, rec);
      roles.set(
        id,
        new Map<string, InvestigationRole>([
          [params.ownerId, 'owner'],
          [VIEWER_ID, 'viewer'],
        ]),
      );
      return rec;
    },
    async listInvestigationsForUser(
      userId: string,
      filter: InvestigationListFilter = {},
    ) {
      let list = [...investigations.values()].filter((inv) =>
        roles.get(inv.id)?.has(userId),
      );
      if (filter.status) {
        list = list.filter((i) => i.status === filter.status);
      }
      if (filter.q) {
        const q = filter.q.toLowerCase();
        list = list.filter(
          (i) =>
            i.title.toLowerCase().includes(q) ||
            i.caseCode.toLowerCase().includes(q),
        );
      }
      const offset = filter.offset ?? 0;
      const limit = filter.limit ?? 20;
      return list.slice(offset, offset + limit);
    },
    async getInvestigationById(investigationId) {
      return investigations.get(investigationId) ?? null;
    },
    async updateInvestigation(investigationId, patch) {
      const inv = investigations.get(investigationId)!;
      const updated = { ...inv, ...patch, updatedAt: new Date().toISOString() };
      investigations.set(investigationId, updated);
      return updated;
    },
    async archiveInvestigation(investigationId) {
      const inv = investigations.get(investigationId)!;
      const updated = { ...inv, status: 'archived' as const };
      investigations.set(investigationId, updated);
      return updated;
    },
    async markInvestigationDeletionPending() {},
    async fenceInvestigationOutboxJobs() {
      return 0;
    },
    async listInvestigationStorageObjects() {
      return [];
    },
    async removeStorageObjects(objects) {
      for (const o of objects) {
        storage.delete(`${o.bucket}/${o.key}`);
      }
    },
    async deleteInvestigationRecord(id) {
      investigations.delete(id);
    },
    async writeAuditLog(params) {
      auditEvents.push({
        id: randomUUID(),
        ...(params.organizationId !== undefined
          ? { organizationId: params.organizationId }
          : {}),
        ...(params.investigationId !== undefined
          ? { investigationId: params.investigationId }
          : {}),
        actorId: params.actorId,
        action: params.action,
        ...(params.targetTable !== undefined
          ? { targetTable: params.targetTable }
          : {}),
        ...(params.targetId !== undefined ? { targetId: params.targetId } : {}),
        metadata: params.metadata ?? {},
        createdAt: new Date().toISOString(),
      });
    },
    async listAuditEvents(investigationId) {
      return auditEvents.filter((e) => e.investigationId === investigationId);
    },
    async updateAccountConsent() {},
    async getAccountConsent(): Promise<ConsentUpdateParams> {
      return {
        allowExternalInference: false,
        allowThirdPartyProviders: false,
        allowDerivedArtifactRetention: false,
        disclosureVersion: '1.0.0',
      };
    },
    async updateInvestigationConsent(investigationId, _actorId, consent) {
      const inv = investigations.get(investigationId)!;
      const updated = {
        ...inv,
        allowExternalInference: consent.allowExternalInference,
      };
      investigations.set(investigationId, updated);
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
    async getEvidenceItemById(evidenceId) {
      return evidence.get(evidenceId) ?? null;
    },
    async listEvidenceForInvestigation(investigationId) {
      return [...evidence.values()].filter(
        (e) => e.investigationId === investigationId,
      );
    },
    async downloadStorageObject(bucket, storageKey) {
      const buf = storage.get(`${bucket}/${storageKey}`);
      if (!buf) throw new Error('Missing');
      return buf;
    },
    async uploadStorageObject(bucket, storageKey, content) {
      storage.set(`${bucket}/${storageKey}`, content);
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
    async fenceEvidenceOutboxJobs(evidenceId) {
      let count = 0;
      for (const j of outboxJobs) {
        if (
          j.payload['evidenceId'] === evidenceId &&
          (j.status === 'pending' || j.status === 'claimed')
        ) {
          j.status = 'dead_letter';
          count += 1;
        }
      }
      return count;
    },
    async deleteEvidenceItem(evidenceId) {
      evidence.delete(evidenceId);
    },
    async enqueueOutboxJob(params) {
      const job: OutboxJobRecord = {
        id: randomUUID(),
        investigationId: params.investigationId,
        jobType: params.jobType,
        payload: params.payload,
        status: 'pending',
        attempts: 0,
        availableAt: new Date(0).toISOString(),
      };
      outboxJobs.push(job);
      return job;
    },
    async claimPendingOutboxJobs(limit) {
      const claimed: OutboxJobRecord[] = [];
      for (const j of outboxJobs) {
        if (j.status === 'pending' && claimed.length < limit) {
          j.status = 'claimed';
          claimed.push(j);
        }
      }
      return claimed;
    },
    async completeOutboxJob(jobId) {
      const j = outboxJobs.find((x) => x.id === jobId);
      if (j) j.status = 'completed';
    },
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
    async listAnalysisFindings(investigationId) {
      return findings.filter((f) => f.investigationId === investigationId);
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
    async listExtractedEntities(investigationId) {
      return entities.filter((e) => e.investigationId === investigationId);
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
    async listEvidenceRelationships(investigationId) {
      return relationships.filter((r) => r.investigationId === investigationId);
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
    async getLatestTrustAssessment(investigationId) {
      return (
        assessments.filter((a) => a.investigationId === investigationId).at(-1) ??
        null
      );
    },
    async createReportRecord(params): Promise<ReportRecord> {
      return {
        id: params.id,
        investigationId: params.investigationId,
        format: params.format,
        storageBucket: params.storageBucket,
        storageKey: params.storageKey,
        generatedBy: params.generatedBy,
        createdAt: new Date().toISOString(),
      };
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
      if (token === 'token-owner') return { userId: OWNER_ID };
      if (token === 'token-viewer') return { userId: VIEWER_ID };
      return null;
    },
  };

  const config = loadApiConfig({
    AI_ENGINE_SHARED_SECRET: 'test-internal-secret-1234',
  });
  const app = createApp({
    config,
    supabaseFactory,
    store,
    dispatcher: new RedisOutboxDispatcher(undefined),
    aiEngine: createAiEngineClient(config),
  });

  return { app, storage, outboxJobs };
}

test('Slice 5: PATCH investigation, pagination/filter, audit-events, evidence delete, and internal outbox sweep', async () => {
  const { app, storage, outboxJobs } = createSlice5Harness();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Create two investigations
    const inv1Res = await fetch(`${baseUrl}/api/v1/investigations`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Alpha Fraud Case' }),
    });
    const { investigation: inv1 } = (await inv1Res.json()) as {
      investigation: InvestigationRecord;
    };

    await fetch(`${baseUrl}/api/v1/investigations`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Beta Media Review' }),
    });

    // Search/filter query
    const searchRes = await fetch(
      `${baseUrl}/api/v1/investigations?q=Alpha&limit=10&offset=0`,
      { headers: { Authorization: 'Bearer token-owner' } },
    );
    assert.equal(searchRes.status, 200);
    const searchBody = (await searchRes.json()) as {
      investigations: InvestigationRecord[];
    };
    assert.equal(searchBody.investigations.length, 1);

    // PATCH investigation (viewer cannot update -> 403; owner can update title, status, consent)
    const viewerPatch = await fetch(
      `${baseUrl}/api/v1/investigations/${inv1.id}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer token-viewer',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Blocked' }),
      },
    );
    assert.equal(viewerPatch.status, 403);

    const ownerPatch = await fetch(
      `${baseUrl}/api/v1/investigations/${inv1.id}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Alpha Fraud Case (Updated)',
          status: 'archived',
          externalInferenceEnabled: true,
        }),
      },
    );
    assert.equal(ownerPatch.status, 200);
    const patched = (await ownerPatch.json()) as {
      investigation: InvestigationRecord;
    };
    assert.equal(patched.investigation.title, 'Alpha Fraud Case (Updated)');
    assert.equal(patched.investigation.status, 'archived');
    assert.equal(patched.investigation.allowExternalInference, true);

    // Upload + complete + delete individual evidence item
    const textBytes = Buffer.from('evidence text payload', 'utf8');
    const upUrlRes = await fetch(`${baseUrl}/api/v1/evidence/upload-url`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        investigationId: inv1.id,
        modality: 'text',
        fileName: 'note.txt',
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
        investigationId: inv1.id,
        storageKey: upUrl.storageKey,
        byteSize: textBytes.byteLength,
      }),
    });

    const delEvRes = await fetch(
      `${baseUrl}/api/v1/evidence/${upUrl.evidenceId}`,
      {
        method: 'DELETE',
        headers: { Authorization: 'Bearer token-owner' },
      },
    );
    assert.equal(delEvRes.status, 200);
    const delEvBody = (await delEvRes.json()) as {
      deleted: boolean;
      fencedOutboxJobs: number;
    };
    assert.equal(delEvBody.deleted, true);
    assert.equal(delEvBody.fencedOutboxJobs, 1);
    assert.equal(outboxJobs[0]?.status, 'dead_letter');

    // Audit events endpoint
    const auditRes = await fetch(
      `${baseUrl}/api/v1/investigations/${inv1.id}/audit-events`,
      { headers: { Authorization: 'Bearer token-viewer' } },
    );
    assert.equal(auditRes.status, 200);
    const auditBody = (await auditRes.json()) as {
      auditEvents: AuditEventRecord[];
    };
    assert.ok(
      auditBody.auditEvents.some((e) => e.action === 'investigation.updated'),
    );
    assert.ok(
      auditBody.auditEvents.some((e) => e.action === 'evidence.deleted'),
    );

    // Internal outbox sweep endpoint (401 without secret, 200 with secret)
    const unauthSweep = await fetch(`${baseUrl}/api/v1/internal/outbox/sweep`, {
      method: 'POST',
    });
    assert.equal(unauthSweep.status, 401);

    const authSweep = await fetch(`${baseUrl}/api/v1/internal/outbox/sweep`, {
      method: 'POST',
      headers: {
        'X-TrustLayer-Internal-Secret': 'test-internal-secret-1234',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ limit: 10 }),
    });
    assert.equal(authSweep.status, 200);
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});
