import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config/env.js';
import { RedisOutboxDispatcher } from '../src/lib/redisOutbox.js';
import type { SupabaseClientFactory } from '../src/lib/supabase.js';
import type { InvestigationRole } from '../src/middleware/auth.js';
import {
  createAiEngineClient,
  type AiEngineClient,
} from '../src/services/aiEngineClient.js';
import { OutboxWorker } from '../src/services/outboxWorker.js';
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

function createSlice3Harness(aiEngineOverride?: AiEngineClient) {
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
  const accountConsents = new Map<string, ConsentUpdateParams>();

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
      const id = randomUUID();
      const now = new Date().toISOString();
      const rec: InvestigationRecord = {
        id,
        organizationId: params.organizationId,
        caseCode: 'TL-000301',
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
      roles.set(id, new Map<string, InvestigationRole>([[params.ownerId, 'owner']]));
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
      const inv = investigations.get(investigationId)!;
      const updated = { ...inv, ...patch };
      investigations.set(investigationId, updated);
      return updated;
    },
    async archiveInvestigation(investigationId) {
      return investigations.get(investigationId)!;
    },
    async markInvestigationDeletionPending(investigationId) {
      const inv = investigations.get(investigationId);
      if (inv) investigations.set(investigationId, { ...inv, status: 'deletion_pending' });
    },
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
    async updateAccountConsent(userId, consent) {
      accountConsents.set(userId, consent);
    },
    async getAccountConsent(userId) {
      return (
        accountConsents.get(userId) ?? {
          allowExternalInference: false,
          allowThirdPartyProviders: false,
          allowDerivedArtifactRetention: false,
          disclosureVersion: '1.0.0',
        }
      );
    },
    async updateInvestigationConsent(investigationId, _actorId, consent) {
      const inv = investigations.get(investigationId)!;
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
      if (!buf) throw new Error('Missing object');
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
        availableAt: new Date(0).toISOString(),
      };
      outboxJobs.push(job);
      return job;
    },
    async claimPendingOutboxJobs(limit) {
      const claimed: OutboxJobRecord[] = [];
      for (const job of outboxJobs) {
        if (
          (job.status === 'pending' || job.status === 'failed') &&
          claimed.length < limit
        ) {
          job.status = 'claimed';
          claimed.push(job);
        }
      }
      return claimed;
    },
    async completeOutboxJob(jobId) {
      const job = outboxJobs.find((j) => j.id === jobId);
      if (job) job.status = 'completed';
    },
    async retryOrDeadLetterOutboxJob(params) {
      const job = outboxJobs.find((j) => j.id === params.jobId)!;
      job.attempts = params.attempts;
      job.availableAt = params.availableAt;
      job.status = params.attempts >= params.maxAttempts ? 'dead_letter' : 'failed';
      return job.status;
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
      const found = runs.find((r) => r.id === runId)!;
      found.status = 'completed';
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
    async saveExtractedEntities(params) {
      const saved = params.entities.map((e) => ({
        id: randomUUID(),
        investigationId: params.investigationId,
        evidenceItemId: e.evidenceId,
        ...(params.runId !== undefined ? { runId: params.runId } : {}),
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
    async listGraphNodes(investigationId): Promise<GraphNodeRecord[]> {
      const evNodes: GraphNodeRecord[] = [...evidence.values()]
        .filter((e) => e.investigationId === investigationId)
        .map((e) => ({
          id: e.id,
          investigationId,
          nodeType: 'evidence',
          label: e.displayName,
          createdAt: e.createdAt,
        }));
      const entNodes: GraphNodeRecord[] = entities
        .filter((e) => e.investigationId === investigationId)
        .map((e) => ({
          id: e.id,
          investigationId,
          nodeType: 'entity',
          label: e.entityValue,
          createdAt: e.createdAt,
        }));
      return [...evNodes, ...entNodes];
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
      return null;
    },
  };

  const config = loadApiConfig({});
  const dispatcher = new RedisOutboxDispatcher(undefined);
  const aiEngine = aiEngineOverride ?? createAiEngineClient(config);
  const app = createApp({ config, supabaseFactory, store, dispatcher, aiEngine });

  return { app, store, storage, outboxJobs, aiEngine };
}

test('Slice 3: multi-modality (audio/video/text) analysis and cross-evidence correlation graph', async () => {
  const { app, storage } = createSlice3Harness();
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
      body: JSON.stringify({ title: 'Multi-Modality Correlation Case' }),
    });
    const { investigation } = (await invRes.json()) as {
      investigation: InvestigationRecord;
    };

    const samples: Array<{
      modality: 'audio' | 'video' | 'text';
      fileName: string;
      mimeType: string;
      bytes: Buffer;
    }> = [
      {
        modality: 'audio',
        fileName: 'voice.wav',
        mimeType: 'audio/wav',
        bytes: Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1'),
      },
      {
        modality: 'video',
        fileName: 'clip.mp4',
        mimeType: 'video/mp4',
        bytes: Buffer.from('\x00\x00\x00\x18ftypisommoov', 'latin1'),
      },
      {
        modality: 'text',
        fileName: 'note1.txt',
        mimeType: 'text/plain',
        bytes: Buffer.from('See https://shared.example.org/evidence', 'utf8'),
      },
      {
        modality: 'text',
        fileName: 'note2.txt',
        mimeType: 'text/plain',
        bytes: Buffer.from('Also linked https://shared.example.org/other', 'utf8'),
      },
    ];

    for (const sample of samples) {
      const upUrlRes = await fetch(`${baseUrl}/api/v1/evidence/upload-url`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          investigationId: investigation.id,
          modality: sample.modality,
          fileName: sample.fileName,
          mimeType: sample.mimeType,
          byteSize: sample.bytes.byteLength,
        }),
      });
      assert.equal(upUrlRes.status, 201);
      const upUrl = (await upUrlRes.json()) as {
        evidenceId: string;
        storageBucket: string;
        storageKey: string;
      };
      storage.set(`${upUrl.storageBucket}/${upUrl.storageKey}`, sample.bytes);

      const compRes = await fetch(
        `${baseUrl}/api/v1/evidence/${upUrl.evidenceId}/complete`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer token-owner',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            investigationId: investigation.id,
            storageKey: upUrl.storageKey,
            byteSize: sample.bytes.byteLength,
          }),
        },
      );
      assert.equal(compRes.status, 200);
    }

    const analyzeRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/analyze`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(analyzeRes.status, 200);
    const analyzeBody = (await analyzeRes.json()) as {
      findings: AnalysisFindingRecord[];
    };
    assert.ok(
      analyzeBody.findings.some(
        (f) => f.findingCode === 'SHARED_ENTITY_ACROSS_EVIDENCE',
      ),
    );

    const graphRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/graph`,
      { headers: { Authorization: 'Bearer token-owner' } },
    );
    assert.equal(graphRes.status, 200);
    const graphBody = (await graphRes.json()) as {
      nodes: GraphNodeRecord[];
      entities: ExtractedEntityRecord[];
      relationships: EvidenceRelationshipRecord[];
    };
    assert.ok(graphBody.nodes.length >= 6);
    assert.equal(graphBody.entities.length, 2);
    assert.equal(
      graphBody.relationships.filter(
        (r) => r.relationshipType === 'EXTRACTED_ENTITY',
      ).length,
      2,
    );
    assert.equal(
      graphBody.relationships.filter(
        (r) => r.relationshipType === 'TIMELINE_SEQUENCE',
      ).length,
      3,
    );
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});

test('Slice 3: OutboxWorker re-checks consent before analysis and enforces bounded retries', async () => {
  const seenConsentFlags: boolean[] = [];
  let shouldFail = false;

  const mockAiEngine: AiEngineClient = {
    async analyzeEvidence(input) {
      seenConsentFlags.push(input.allowExternalInference);
      if (shouldFail) {
        throw new Error('Transient worker error');
      }
      return {
        pipelineName: 'mock-v1',
        usedExternalInference: false,
        fallbackUsed: true,
        findings: [],
        entities: [],
        assessment: {
          trustVerdict: 'INCONCLUSIVE',
          coordinatedSyntheticStatus: 'INSUFFICIENT_EVIDENCE',
          rationale: 'Mock',
          limitations: [],
        },
      };
    },
    async correlateInvestigation() {
      return {
        fallbackUsed: true,
        findings: [],
        relationships: [],
        assessment: {
          trustVerdict: 'INCONCLUSIVE',
          coordinatedSyntheticStatus: 'INSUFFICIENT_EVIDENCE',
          rationale: 'Mock',
          limitations: [],
        },
      };
    },
  };

  const { store, storage, outboxJobs } = createSlice3Harness(mockAiEngine);
  const inv = await store.createInvestigationWithOwner({
    organizationId: 'org-1',
    ownerId: OWNER_ID,
    title: 'Worker Consent & Retry Test',
    consent: {
      allowExternalInference: true,
      allowThirdPartyProviders: false,
      allowDerivedArtifactRetention: false,
      disclosureVersion: '1.0.0',
    },
  });

  // Account consent is false (revoked/default) -> worker must pass allowExternalInference=false
  const ev = await store.createAwaitingEvidenceUpload({
    id: randomUUID(),
    investigationId: inv.id,
    uploadedBy: OWNER_ID,
    modality: 'text',
    displayName: 'doc.txt',
    mimeType: 'text/plain',
    byteSize: 5,
    storageBucket: 'trustlayer-evidence',
    storageKey: 'k1',
  });
  storage.set('trustlayer-evidence/k1', Buffer.from('hello', 'utf8'));
  await store.markEvidenceUploaded({
    evidenceId: ev.id,
    sha256: 'a'.repeat(64),
    byteSize: 5,
  });
  await store.enqueueOutboxJob({
    investigationId: inv.id,
    jobType: 'evidence.analyze.text',
    payload: { evidenceId: ev.id },
  });

  const worker = new OutboxWorker(store, mockAiEngine, {
    maxAttempts: 2,
    baseBackoffMs: 10,
  });

  const sweep1 = await worker.sweepOnce();
  assert.equal(sweep1.completed, 1);
  assert.deepEqual(seenConsentFlags, [false]);

  // Bounded retry -> dead_letter after maxAttempts=2
  shouldFail = true;
  await store.enqueueOutboxJob({
    investigationId: inv.id,
    jobType: 'evidence.analyze.text',
    payload: { evidenceId: ev.id },
  });

  const sweepFail1 = await worker.sweepOnce();
  assert.equal(sweepFail1.retried, 1);
  const sweepFail2 = await worker.sweepOnce();
  assert.equal(sweepFail2.deadLettered, 1);
  assert.equal(outboxJobs.at(-1)?.status, 'dead_letter');
});
