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

function createSlice2Harness() {
  const investigations = new Map<string, InvestigationRecord>();
  const roles = new Map<string, Map<string, InvestigationRole>>();
  const evidence = new Map<string, EvidenceItemRecord>();
  const storage = new Map<string, Buffer>();
  const runs: AnalysisRunRecord[] = [];
  const findings: AnalysisFindingRecord[] = [];
  const assessments: TrustAssessmentRecord[] = [];
  const reports = new Map<string, ReportRecord>();
  const outboxJobs: OutboxJobRecord[] = [];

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
        caseCode: 'TL-000101',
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
      const inv = investigations.get(investigationId)!;
      return { ...inv, status: 'archived' };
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
    async updateInvestigationConsent(investigationId) {
      return investigations.get(investigationId)!;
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
      const found = runs.find((r) => r.id === runId)!;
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
      return (
        assessments.filter((a) => a.investigationId === investigationId).at(-1) ??
        null
      );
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
      throw new Error('Unused');
    },
    createServiceRoleClient() {
      throw new Error('Unused');
    },
    async verifyAccessToken(token) {
      if (token === 'token-owner') return { userId: OWNER_ID };
      if (token === 'token-viewer') return { userId: VIEWER_ID };
      if (token === 'token-outsider') return { userId: OUTSIDER_ID };
      return null;
    },
  };

  const config = loadApiConfig({});
  const dispatcher = new RedisOutboxDispatcher(undefined);
  const aiEngine = createAiEngineClient(config);
  const app = createApp({ config, supabaseFactory, store, dispatcher, aiEngine });

  return { app, storage };
}

test('Slice 2: image/document analysis, persisted findings, and JSON/PDFKit report export', async () => {
  const { app, storage } = createSlice2Harness();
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
      body: JSON.stringify({ title: 'Image & PDF Vertical Slice' }),
    });
    assert.equal(invRes.status, 201);
    const { investigation } = (await invRes.json()) as {
      investigation: InvestigationRecord;
    };

    const pdfBytes = Buffer.from('%PDF-1.7\n%%EOF\n%%EOF\n', 'ascii');
    const upUrlRes = await fetch(`${baseUrl}/api/v1/evidence/upload-url`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        investigationId: investigation.id,
        modality: 'document',
        fileName: 'statement.pdf',
        mimeType: 'application/pdf',
        byteSize: pdfBytes.byteLength,
      }),
    });
    assert.equal(upUrlRes.status, 201);
    const upUrl = (await upUrlRes.json()) as {
      evidenceId: string;
      storageBucket: string;
      storageKey: string;
    };

    storage.set(`${upUrl.storageBucket}/${upUrl.storageKey}`, pdfBytes);

    const completeRes = await fetch(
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
          byteSize: pdfBytes.byteLength,
        }),
      },
    );
    assert.equal(completeRes.status, 200);

    // Viewer cannot trigger analysis (403)
    const viewerAnalyze = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/analyze`,
      {
        method: 'POST',
        headers: { Authorization: 'Bearer token-viewer' },
      },
    );
    assert.equal(viewerAnalyze.status, 403);

    // Owner triggers analysis (runs local fallback cleanly)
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
      runs: AnalysisRunRecord[];
      findings: AnalysisFindingRecord[];
      assessment: TrustAssessmentRecord;
    };
    assert.equal(analyzeBody.runs.length, 1);
    assert.equal(analyzeBody.runs[0]?.usedExternalInference, false);
    assert.ok(analyzeBody.findings.length >= 2);
    assert.equal(analyzeBody.assessment.trustVerdict, 'INCONCLUSIVE');

    // Persisted findings retrieval
    const findingsRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/findings`,
      { headers: { Authorization: 'Bearer token-viewer' } },
    );
    assert.equal(findingsRes.status, 200);
    const findingsBody = (await findingsRes.json()) as {
      findings: AnalysisFindingRecord[];
    };
    assert.equal(findingsBody.findings.length, analyzeBody.findings.length);

    // Generate & download JSON report
    const jsonRepRes = await fetch(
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
    assert.equal(jsonRepRes.status, 201);
    const jsonRep = (await jsonRepRes.json()) as { downloadPath: string };

    const jsonDownload = await fetch(`${baseUrl}${jsonRep.downloadPath}`, {
      headers: { Authorization: 'Bearer token-viewer' },
    });
    assert.equal(jsonDownload.status, 200);
    assert.match(jsonDownload.headers.get('content-type') ?? '', /application\/json/);

    // Generate & download PDFKit report
    const pdfRepRes = await fetch(
      `${baseUrl}/api/v1/investigations/${investigation.id}/reports`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-owner',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ format: 'pdf' }),
      },
    );
    assert.equal(pdfRepRes.status, 201);
    const pdfRep = (await pdfRepRes.json()) as { downloadPath: string };

    // Outsider blocked from downloading report (403)
    const outsiderDownload = await fetch(`${baseUrl}${pdfRep.downloadPath}`, {
      headers: { Authorization: 'Bearer token-outsider' },
    });
    assert.equal(outsiderDownload.status, 403);

    const pdfDownload = await fetch(`${baseUrl}${pdfRep.downloadPath}`, {
      headers: { Authorization: 'Bearer token-owner' },
    });
    assert.equal(pdfDownload.status, 200);
    assert.match(pdfDownload.headers.get('content-type') ?? '', /application\/pdf/);
    const pdfBuf = Buffer.from(await pdfDownload.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});
