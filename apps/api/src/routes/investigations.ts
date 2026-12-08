import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  createInvestigationSchema,
  updateExternalInferenceConsentSchema,
} from '@trustlayer/validation';
import type { ApiConfig } from '../config/env.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import {
  assertInvestigationRole,
  getAuthContext,
} from '../middleware/auth.js';
import type { AiEngineClient } from '../services/aiEngineClient.js';
import {
  generateJsonReport,
  generatePdfReport,
} from '../services/reportGenerator.js';
import type {
  AnalysisFindingRecord,
  AnalysisRunRecord,
  TrustAssessmentRecord,
  TrustLayerStore,
} from '../services/trustlayerStore.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertUuid(id: string | undefined, label: string): string {
  if (!id || !UUID_REGEX.test(id)) {
    throw new ValidationError(`Invalid ${label} UUID`);
  }
  return id;
}

export function createInvestigationsRouter(
  store: TrustLayerStore,
  aiEngine: AiEngineClient,
  config: ApiConfig,
): Router {
  const router = Router();

  router.post('/', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const parsed = createInvestigationSchema.parse(req.body);

      const organizationId =
        parsed.organizationId ??
        (await store.ensurePersonalOrganization(auth.userId, auth.email));

      const created = await store.createInvestigationWithOwner({
        organizationId,
        ownerId: auth.userId,
        title: parsed.title,
        ...(parsed.description !== undefined
          ? { description: parsed.description }
          : {}),
        consent: {
          allowExternalInference:
            parsed.externalInferenceConsent.allowExternalInference,
          allowThirdPartyProviders:
            parsed.externalInferenceConsent.allowThirdPartyProviders,
          allowDerivedArtifactRetention:
            parsed.externalInferenceConsent.allowDerivedArtifactRetention,
          disclosureVersion: config.disclosureVersion,
        },
      });

      res.status(201).json({ investigation: created });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigations = await store.listInvestigationsForUser(auth.userId);
      res.status(200).json({ investigations });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor', 'reviewer', 'viewer'],
      );

      const investigation = await store.getInvestigationById(investigationId);
      if (!investigation) {
        throw new NotFoundError('Investigation not found');
      }

      res.status(200).json({ investigation });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/archive', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor'],
      );

      const archived = await store.archiveInvestigation(investigationId);
      res.status(200).json({ investigation: archived });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/consent', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner'],
      );

      const parsed = updateExternalInferenceConsentSchema.parse(req.body ?? {});
      const updated = await store.updateInvestigationConsent(
        investigationId,
        auth.userId,
        {
          allowExternalInference: parsed.consent.allowExternalInference,
          allowThirdPartyProviders: parsed.consent.allowThirdPartyProviders,
          allowDerivedArtifactRetention:
            parsed.consent.allowDerivedArtifactRetention,
          disclosureVersion: parsed.disclosureVersion,
          ...(parsed.reason !== undefined ? { reason: parsed.reason } : {}),
        },
      );

      res.status(200).json({
        investigation: updated,
        disclosureVersion: parsed.disclosureVersion,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/analyze', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor'],
      );

      const investigation = await store.getInvestigationById(investigationId);
      if (!investigation) {
        throw new NotFoundError('Investigation not found');
      }

      const body = (req.body as { evidenceId?: string } | undefined) ?? {};
      const evidenceItems = await store.listEvidenceForInvestigation(
        investigationId,
      );
      const targets = evidenceItems.filter(
        (item) =>
          item.uploadStatus === 'uploaded' &&
          (item.modality === 'image' || item.modality === 'document') &&
          (!body.evidenceId || item.id === body.evidenceId),
      );

      if (targets.length === 0) {
        throw new ValidationError(
          'No uploaded image or document evidence items available to analyze',
        );
      }

      const runs: AnalysisRunRecord[] = [];
      const persistedFindings: AnalysisFindingRecord[] = [];
      let latestAssessment: TrustAssessmentRecord | null = null;

      for (const item of targets) {
        const content = await store.downloadStorageObject(
          item.storageBucket,
          item.storageKey,
        );
        const analysis = await aiEngine.analyzeEvidence({
          investigationId,
          evidenceId: item.id,
          modality: item.modality,
          mimeType: item.mimeType,
          displayName: item.displayName,
          content,
          allowExternalInference: investigation.allowExternalInference,
        });

        const run = await store.createAnalysisRun({
          investigationId,
          evidenceItemId: item.id,
          pipelineName: analysis.pipelineName,
          usedExternalInference: analysis.usedExternalInference,
        });

        const saved = await store.saveAnalysisFindings({
          investigationId,
          runId: run.id,
          evidenceItemId: item.id,
          findings: analysis.findings,
        });

        const completedRun = await store.completeAnalysisRun(run.id);
        runs.push(completedRun);
        persistedFindings.push(...saved);

        latestAssessment = await store.saveTrustAssessment({
          investigationId,
          trustVerdict: analysis.assessment.trustVerdict,
          coordinatedSyntheticStatus:
            analysis.assessment.coordinatedSyntheticStatus,
          rationale: analysis.assessment.rationale,
          limitations: analysis.assessment.limitations,
          createdBy: auth.userId,
        });
      }

      res.status(200).json({
        investigationId,
        runs,
        findings: persistedFindings,
        assessment: latestAssessment,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/findings', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor', 'reviewer', 'viewer'],
      );

      const [evidenceItems, findings, assessment] = await Promise.all([
        store.listEvidenceForInvestigation(investigationId),
        store.listAnalysisFindings(investigationId),
        store.getLatestTrustAssessment(investigationId),
      ]);

      res.status(200).json({
        investigationId,
        evidenceItems,
        findings,
        assessment,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/reports', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor', 'reviewer', 'viewer'],
      );

      const body = (req.body as { format?: string } | undefined) ?? {};
      const format = body.format === 'pdf' ? 'pdf' : 'json';
      if (body.format && body.format !== 'json' && body.format !== 'pdf') {
        throw new ValidationError("Report format must be 'json' or 'pdf'");
      }

      const investigation = await store.getInvestigationById(investigationId);
      if (!investigation) {
        throw new NotFoundError('Investigation not found');
      }

      const [evidenceItems, findings, assessment] = await Promise.all([
        store.listEvidenceForInvestigation(investigationId),
        store.listAnalysisFindings(investigationId),
        store.getLatestTrustAssessment(investigationId),
      ]);

      const bundle = {
        investigation,
        evidenceItems,
        findings,
        assessment,
        generatedAt: new Date().toISOString(),
      };

      const content =
        format === 'pdf'
          ? await generatePdfReport(bundle)
          : generateJsonReport(bundle);

      const reportId = randomUUID();
      const storageKey = `investigations/${investigationId}/reports/${reportId}.${format}`;
      const contentType =
        format === 'pdf' ? 'application/pdf' : 'application/json';

      await store.uploadStorageObject(
        config.storageBucketEvidence,
        storageKey,
        content,
        contentType,
      );

      const report = await store.createReportRecord({
        id: reportId,
        investigationId,
        ...(assessment ? { assessmentId: assessment.id } : {}),
        format,
        storageBucket: config.storageBucketEvidence,
        storageKey,
        generatedBy: auth.userId,
      });

      res.status(201).json({
        report,
        downloadPath: `/api/v1/reports/${report.id}/download`,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');

      const existing = await store.getInvestigationById(investigationId);
      if (!existing) {
        res.status(200).json({
          deleted: true,
          idempotent: true,
          investigationId,
        });
        return;
      }

      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner'],
      );

      await store.markInvestigationDeletionPending(investigationId);
      const fencedJobs =
        await store.fenceInvestigationOutboxJobs(investigationId);
      const storageObjects =
        await store.listInvestigationStorageObjects(investigationId);
      await store.removeStorageObjects(storageObjects);
      await store.deleteInvestigationRecord(investigationId);

      await store.writeAuditLog({
        organizationId: existing.organizationId,
        actorId: auth.userId,
        action: 'investigation.hard_deleted',
        targetTable: 'investigations',
        targetId: investigationId,
        metadata: {
          caseCode: existing.caseCode,
          fencedOutboxJobs: fencedJobs,
          removedStorageObjects: storageObjects.length,
        },
      });

      res.status(200).json({
        deleted: true,
        idempotent: false,
        investigationId,
        fencedOutboxJobs: fencedJobs,
        removedStorageObjects: storageObjects.length,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
