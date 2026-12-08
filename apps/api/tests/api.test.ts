import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config/env.js';
import { computeSha256 } from '../src/lib/magicBytes.js';
import { RedisOutboxDispatcher } from '../src/lib/redisOutbox.js';
import type { SupabaseClientFactory } from '../src/lib/supabase.js';
import type { InvestigationRole } from '../src/middleware/auth.js';
import { createAiEngineClient } from '../src/services/aiEngineClient.js';
import type {
  AnalysisFindingRecord,
  AnalysisRunRecord,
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
const VIEWER_ID = '22222222-2222-4222-8222-222222222222';
const OUTSIDER_ID = '33333333-3333-4333-8333-333333333333';

function createInMemoryHarness() {
  const investigations = new Map<string, InvestigationRecord>();
  const roles = new Map<string, Map<string, InvestigationRole>>();
  const evidence = new Map<string, EvidenceItemRecord>();
  const storage = new Map<string, Buffer>();
  const outboxJobs: OutboxJobRecord[] = [];
  const runs: AnalysisRunRecord[] = [];
  const findings: AnalysisFindingRecord[] = [];
  const assessments: TrustAssessmentRecord[] = [];
  const reports = new Map<string, ReportRecord>();
  const auditLogs: Array<{ action: string; targetId?: string }> = [];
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
        ...(params.description !== undefined
          ? { description: params.description }
          : {}),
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
    async listInvestigationsForUser(userId) {
      return [...investigations.values()].filter((inv) =>
        roles.get(inv.id)?.has(userId),
      );
    },
    async getInvestigationById(investigationId) {
      return investigations.get(investigationId) ?? null;
    },
    async updateInvestigation(investigationId, patch) {
      const inv = investigations.get(investigationId);
      if (!inv) throw new Error('Not found');
      const updated = { ...inv, ...patch };
      investigations.set(investigationId, updated);
      return updated;
    },
    async archiveInvestigation(investigationId) {
      const inv = investigations.get(investigationId);
      if (!inv) throw new Error('Not found');
      const updated = { ...inv, status: 'archived' as const };
      investigations.set(investigationId, updated);
      return updated;
    },
    async markInvestigationDeletionPending(investigationId) {
      const inv = investigations.get(investigationId);
      if (inv) {
        investigations.set(investigationId, {
          ...inv,
          status: 'deletion_pending',
        });
      }
    },
    async fenceInvestigationOutboxJobs(investigationId) {
      let count = 0;
      for (const job of outboxJobs) {
        if (
          job.investigationId === investigationId &&
          (job.status === 'pending' || job.status === 'claimed')
        ) {
          job.status = 'dead_letter';
          count += 1;
        }
      }
      return count;
    },
    async listInvestigationStorageObjects(investigationId) {
      return [...evidence.values()]
        .filter((e) => e.investigationId === investigationId)
        .map((e) => ({ bucket: e.storageBucket, key: e.storageKey }));
    },
    async removeStorageObjects(objects) {
      for (const obj of objects) {
        storage.delete(`${obj.bucket}/${obj.key}`);
      }
    },
    async deleteInvestigationRecord(investigationId) {
      investigations.delete(investigationId);
      roles.delete(investigationId);
      for (const [eid, item] of evidence.entries()) {
        if (item.investigationId === investigationId) {
          evidence.delete(eid);
        }
      }
    },
    async writeAuditLog(params) {
      auditLogs.push({
        action: params.action,
        ...(params.targetId !== undefined ? { targetId: params.targetId } : {}),
      });
    },
    async listAuditEvents() {
      return [];
    },
    async updateAccountConsent(userId, _consent: ConsentUpdateParams) {
      auditLogs.push({ action: 'account.consent_updated', targetId: userId });
    },
    async getAccountConsent() {
      return {
        allowExternalInference: false,
        allowThirdPartyProviders: false,
        allowDerivedArtifactRetention: false,
        disclosureVersion: '1.0.0',
      };
    },
    async updateInvestigationConsent(investigationId, _actorId, consent) {
      const inv = investigations.get(investigationId);
      if (!inv) throw new Error('Not found');
      const updated: InvestigationRecord = {
        ...inv,
        allowExternalInference: consent.allowExternalInference,
        allowThirdPartyProviders: consent.allowThirdPartyProviders,
        allowDerivedArtifactRetention: consent.allowDerivedArtifactRetention,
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
      return {
        signedUrl: `https://storage.local/upload/${params.bucket}/${params.storageKey}?exp=${params.expiresInSeconds}`,
      };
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
      if (!buf) throw new Error('Missing object');
      return buf;
    },
    async uploadStorageObject(bucket, storageKey, content) {
      storage.set(`${bucket}/${storageKey}`, content);
    },
    async markEvidenceUploaded(params) {
      const rec = evidence.get(params.evidenceId);
      if (!rec) throw new Error('Not found');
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
        availableAt: new Date().toISOString(),
      };
      outboxJobs.push(job);
      return job;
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
        ...(params.evidenceItemId !== undefined
          ? { evidenceItemId: params.evidenceItemId }
          : {}),
        pipelineName: params.pipelineName,
        status: 'running',
        usedExternalInference: params.usedExternalInference,
        createdAt: new Date().toISOString(),
      };
      runs.push(run);
      return run;
    },
    async completeAnalysisRun(runId) {
      const found = runs.find((r) => r.id === runId);
      if (!found) throw new Error('Run not found');
      found.status = 'completed';
      found.completedAt = new Date().toISOString();
      return found;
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
    async listAnalysisFindings(investigationId) {
      return findings.filter((f) => f.investigationId === investigationId);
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
    async saveEvidenceRelationships(): Promise<EvidenceRelationshipRecord[]> {
      return [];
    },
    async listEvidenceRelationships(): Promise<EvidenceRelationshipRecord[]> {
      return [];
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
      const matching = assessments.filter(
        (a) => a.investigationId === investigationId,
      );
      return matching.at(-1) ?? null;
    },
    async createReportRecord(params) {
      const rec: ReportRecord = {
        id: params.id,
        investigationId: params.investigationId,
        ...(params.assessmentId !== undefined
          ? { assessmentId: params.assessmentId }
          : {}),
        format: params.format,
        storageBucket: params.storageBucket,
        storageKey: params.storageKey,
        generatedBy: params.generatedBy,
        createdAt: new Date().toISOString(),
      };
      reports.set(rec.id, rec);
      return rec;
    },
    async getReportById(reportId) {
      return reports.get(reportId) ?? null;
    },
  };

  const supabaseFactory: SupabaseClientFactory = {
    createUserClient() {
      throw new Error('Not used in unit test');
    },
    createServiceRoleClient() {
      throw new Error('Not used in unit test');
    },
    async verifyAccessToken(token) {
      if (token === 'token-owner')
        return { userId: OWNER_ID, email: 'owner@trustlayer.test' };
      if (token === 'token-viewer')
        return { userId: VIEWER_ID, email: 'viewer@trustlayer.test' };
      if (token === 'token-outsider')
        return { userId: OUTSIDER_ID, email: 'outsider@trustlayer.test' };
      return null;
    },
  };

  const config = loadApiConfig({});
  const dispatcher = new RedisOutboxDispatcher(undefined);
  const aiEngine = createAiEngineClient(config);
  const app = createApp({ config, supabaseFactory, store, dispatcher, aiEngine });

  return { app, storage, outboxJobs, auditLogs };
}

test('API foundation: health, auth, authorization, upload verification, consent, and idempotent deletion', async () => {
  const { app, storage, outboxJobs, auditLogs } = createInMemoryHarness();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = (await healthRes.json()) as { status: string };
    assert.equal(healthBody.status, 'ok');

    const unauthRes = await fetch(`${baseUrl}/api/v1/investigations`);
    assert.equal(unauthRes.status, 401);

    const createRes = await fetch(`${baseUrl}/api/v1/investigations`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Deepfake Audio Investigation' }),
    });
    assert.equal(createRes.status, 201);
    const createBody = (await createRes.json()) as {
      investigation: InvestigationRecord;
    };
    const invId = createBody.investigation.id;
    assert.equal(createBody.investigation.caseCode, 'TL-000001');
    assert.equal(createBody.investigation.allowExternalInference, false);

    const outsiderRes = await fetch(
      `${baseUrl}/api/v1/investigations/${invId}`,
      {
        headers: { Authorization: 'Bearer token-outsider' },
      },
    );
    assert.equal(outsiderRes.status, 403);

    const viewerUploadRes = await fetch(
      `${baseUrl}/api/v1/evidence/upload-url`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-viewer',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          investigationId: invId,
          modality: 'image',
          fileName: 'frame.png',
          mimeType: 'image/png',
          byteSize: 12,
        }),
      },
    );
    assert.equal(viewerUploadRes.status, 403);

    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const uploadUrlRes = await fetch(`${baseUrl}/api/v1/evidence/upload-url`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        investigationId: invId,
        modality: 'image',
        fileName: 'frame.png',
        mimeType: 'image/png',
        byteSize: pngBytes.byteLength,
      }),
    });
    assert.equal(uploadUrlRes.status, 201);
    const uploadUrlBody = (await uploadUrlRes.json()) as {
      evidenceId: string;
      storageBucket: string;
      storageKey: string;
      status: string;
    };
    assert.equal(uploadUrlBody.status, 'awaiting_upload');

    storage.set(
      `${uploadUrlBody.storageBucket}/${uploadUrlBody.storageKey}`,
      pngBytes,
    );

    const completeRes = await fetch(
      `${baseUrl}/api/v1/evidence/${uploadUrlBody.evidenceId}/complete`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          investigationId: invId,
          storageKey: uploadUrlBody.storageKey,
          byteSize: pngBytes.byteLength,
        }),
      },
    );
    assert.equal(completeRes.status, 200);
    const completeBody = (await completeRes.json()) as {
      evidence: EvidenceItemRecord;
      outboxJobId: string;
      dispatch: { dispatched: boolean; fallback?: string };
    };
    assert.equal(completeBody.evidence.uploadStatus, 'uploaded');
    assert.equal(completeBody.evidence.sha256, computeSha256(pngBytes));
    assert.equal(completeBody.dispatch.dispatched, false);
    assert.equal(completeBody.dispatch.fallback, 'db_outbox_only');
    assert.equal(outboxJobs.length, 1);

    const acctConsentRes = await fetch(`${baseUrl}/api/v1/account/consent`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(acctConsentRes.status, 200);
    const acctConsentBody = (await acctConsentRes.json()) as {
      consent: { allowExternalInference: boolean };
      disclosureVersion: string;
    };
    assert.equal(acctConsentBody.consent.allowExternalInference, false);
    assert.equal(acctConsentBody.disclosureVersion, '1.0.0');

    const del1 = await fetch(`${baseUrl}/api/v1/investigations/${invId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer token-owner' },
    });
    assert.equal(del1.status, 200);
    const del1Body = (await del1.json()) as {
      deleted: boolean;
      idempotent: boolean;
      fencedOutboxJobs: number;
      removedStorageObjects: number;
    };
    assert.equal(del1Body.deleted, true);
    assert.equal(del1Body.idempotent, false);
    assert.equal(del1Body.fencedOutboxJobs, 1);
    assert.equal(del1Body.removedStorageObjects, 1);
    assert.equal(storage.size, 0);
    assert.ok(
      auditLogs.some((a) => a.action === 'investigation.hard_deleted'),
    );

    const del2 = await fetch(`${baseUrl}/api/v1/investigations/${invId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer token-owner' },
    });
    assert.equal(del2.status, 200);
    const del2Body = (await del2.json()) as {
      deleted: boolean;
      idempotent: boolean;
    };
    assert.equal(del2Body.deleted, true);
    assert.equal(del2Body.idempotent, true);
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});
