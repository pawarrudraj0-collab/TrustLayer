import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  createInvestigationSchema,
  listInvestigationsQuerySchema,
  updateExternalInferenceConsentSchema,
  updateInvestigationSchema,
} from '@trustlayer/validation';
import type { ApiConfig } from '../config/env.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import {
  assertInvestigationRole,
  assertOrganizationRole,
  getAuthContext,
} from '../middleware/auth.js';
import type { AiEngineClient } from '../services/aiEngineClient.js';
import type { ExternalInferenceClient } from '../services/externalInferenceClient.js';
import {
  generateJsonReport,
  generatePdfReport,
} from '../services/reportGenerator.js';
import { buildInvestigationTimeline } from '../services/timelineBuilder.js';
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
  externalInference?: ExternalInferenceClient,
): Router {
  const router = Router();

  router.post('/', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const parsed = createInvestigationSchema.parse(req.body);

      let organizationId: string;
      if (parsed.organizationId) {
        await assertOrganizationRole(
          store.getOrganizationRole.bind(store),
          parsed.organizationId,
          auth.userId,
          ['owner', 'admin', 'member'],
        );
        organizationId = parsed.organizationId;
      } else {
        organizationId = await store.ensurePersonalOrganization(
          auth.userId,
          auth.email,
        );
      }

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
      const query = listInvestigationsQuerySchema.parse(req.query);
      const mappedStatus =
        query.status === 'active' ? 'open' : query.status;

      const investigations = await store.listInvestigationsForUser(auth.userId, {
        ...(mappedStatus !== undefined ? { status: mappedStatus } : {}),
        ...(query.q !== undefined ? { q: query.q } : {}),
        limit: query.limit,
        offset: query.offset,
      });
      res.status(200).json({
        investigations,
        pagination: { limit: query.limit, offset: query.offset },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      const parsed = updateInvestigationSchema.parse(req.body ?? {});

      if (
        parsed.title === undefined &&
        parsed.description === undefined &&
        parsed.status === undefined &&
        parsed.externalInferenceEnabled === undefined
      ) {
        throw new ValidationError(
          'At least one updatable investigation field must be provided',
        );
      }

      if (parsed.externalInferenceEnabled !== undefined) {
        await assertInvestigationRole(
          store.getInvestigationRole.bind(store),
          investigationId,
          auth.userId,
          ['owner'],
        );
      } else {
        await assertInvestigationRole(
          store.getInvestigationRole.bind(store),
          investigationId,
          auth.userId,
          ['owner', 'editor'],
        );
      }

      const existing = await store.getInvestigationById(investigationId);
      if (!existing) {
        throw new NotFoundError('Investigation not found');
      }

      let updated = existing;
      const mappedStatus =
        parsed.status === 'active' ? 'open' : parsed.status;
      if (
        parsed.title !== undefined ||
        parsed.description !== undefined ||
        mappedStatus !== undefined
      ) {
        updated = await store.updateInvestigation(investigationId, {
          ...(parsed.title !== undefined ? { title: parsed.title } : {}),
          ...(parsed.description !== undefined
            ? { description: parsed.description }
            : {}),
          ...(mappedStatus !== undefined ? { status: mappedStatus } : {}),
        });
      }

      if (parsed.externalInferenceEnabled !== undefined) {
        updated = await store.updateInvestigationConsent(
          investigationId,
          auth.userId,
          {
            allowExternalInference: parsed.externalInferenceEnabled,
            allowThirdPartyProviders: existing.allowThirdPartyProviders,
            allowDerivedArtifactRetention:
              existing.allowDerivedArtifactRetention,
            disclosureVersion: config.disclosureVersion,
            reason: 'Updated via PATCH /investigations/:id',
          },
        );
      }

      await store.writeAuditLog({
        organizationId: existing.organizationId,
        investigationId,
        actorId: auth.userId,
        action: 'investigation.updated',
        targetTable: 'investigations',
        targetId: investigationId,
        metadata: {
          updatedFields: Object.keys(parsed),
        },
      });

      res.status(200).json({ investigation: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/audit-events', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor', 'reviewer', 'viewer'],
      );

      const auditEvents = await store.listAuditEvents(investigationId);
      res.status(200).json({
        investigationId,
        auditEvents,
      });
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

      const body =
        (req.body as
          | { evidenceId?: string; runExternalInference?: boolean }
          | undefined) ?? {};
      const targetEvidenceId =
        body.evidenceId !== undefined
          ? assertUuid(body.evidenceId, 'evidenceId')
          : undefined;

      const investigation = await store.getInvestigationById(investigationId);
      if (!investigation) {
        throw new NotFoundError('Investigation not found');
      }

      const accountConsent = await store.getAccountConsent(auth.userId);
      const effectiveExternalConsent =
        accountConsent.allowExternalInference &&
        investigation.allowExternalInference;

      const evidenceItems = await store.listEvidenceForInvestigation(
        investigationId,
      );
      const targets = evidenceItems.filter(
        (item) =>
          (item.uploadStatus === 'uploaded' ||
            item.uploadStatus === 'verified') &&
          (!targetEvidenceId || item.id === targetEvidenceId),
      );

      if (targets.length === 0) {
        throw new ValidationError(
          'No uploaded evidence items available to analyze',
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
          allowExternalInference: effectiveExternalConsent,
        });

        const run = await store.createAnalysisRun({
          investigationId,
          evidenceItemId: item.id,
          pipelineName: analysis.pipelineName,
          usedExternalInference: analysis.usedExternalInference,
        });

        const savedFindings = await store.saveAnalysisFindings({
          investigationId,
          runId: run.id,
          evidenceItemId: item.id,
          findings: analysis.findings,
        });

        await store.saveExtractedEntities({
          investigationId,
          runId: run.id,
          entities: analysis.entities,
        });

        const completedRun = await store.completeAnalysisRun(run.id);
        runs.push(completedRun);
        persistedFindings.push(...savedFindings);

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

      // Run cross-evidence correlation across all uploaded items and entities
      const allEntities = await store.listExtractedEntities(investigationId);
      const correlation = await aiEngine.correlateInvestigation({
        investigationId,
        evidenceItems: targets.map((e) => ({
          id: e.id,
          createdAt: e.createdAt,
          ...(e.sha256 !== undefined ? { sha256: e.sha256 } : {}),
        })),
        entities: allEntities.map((ent) => ({
          id: ent.id,
          ...(ent.evidenceItemId !== undefined
            ? { evidenceId: ent.evidenceItemId }
            : {}),
          entityType: ent.entityType,
          entityValue: ent.entityValue,
        })),
      });

      if (correlation.relationships.length > 0) {
        await store.saveEvidenceRelationships({
          investigationId,
          relationships: correlation.relationships,
        });
      }
      if (correlation.findings.length > 0 && runs[0]) {
        const corrSaved = await store.saveAnalysisFindings({
          investigationId,
          runId: runs[0].id,
          findings: correlation.findings,
        });
        persistedFindings.push(...corrSaved);
      }

      if (body.runExternalInference && externalInference && runs[0]) {
        const extResult = await externalInference.runTripleLockedInference({
          investigationId,
          actorId: auth.userId,
          evidenceSummary: targets.map((item) => {
            const itemFindings = persistedFindings.filter(
              (f) => f.evidenceItemId === item.id,
            );
            const transcriptFinding = itemFindings.find(
              (f) => typeof f.payload['transcriptText'] === 'string',
            );
            const transcript =
              typeof transcriptFinding?.payload['transcriptText'] === 'string'
                ? transcriptFinding.payload['transcriptText']
                : undefined;
            return {
              evidenceId: item.id,
              modality: item.modality,
              mimeType: item.mimeType,
              findingSummaries: itemFindings.map((f) => f.summary),
              ...(transcript ? { transcriptExcerpt: transcript.slice(0, 1000) } : {}),
            };
          }),
        });
        if (extResult.executed && extResult.findings.length > 0) {
          const extSaved = await store.saveAnalysisFindings({
            investigationId,
            runId: runs[0].id,
            findings: extResult.findings,
          });
          persistedFindings.push(...extSaved);
        }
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

  router.post('/:id/correlate', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor'],
      );

      const [evidenceItems, entities] = await Promise.all([
        store.listEvidenceForInvestigation(investigationId),
        store.listExtractedEntities(investigationId),
      ]);

      const correlation = await aiEngine.correlateInvestigation({
        investigationId,
        evidenceItems: evidenceItems.map((e) => ({
          id: e.id,
          createdAt: e.createdAt,
          ...(e.sha256 !== undefined ? { sha256: e.sha256 } : {}),
        })),
        entities: entities.map((ent) => ({
          id: ent.id,
          ...(ent.evidenceItemId !== undefined
            ? { evidenceId: ent.evidenceItemId }
            : {}),
          entityType: ent.entityType,
          entityValue: ent.entityValue,
        })),
      });

      const relationships = await store.saveEvidenceRelationships({
        investigationId,
        relationships: correlation.relationships,
      });

      res.status(200).json({
        investigationId,
        relationships,
        findings: correlation.findings,
        assessment: correlation.assessment,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/graph', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor', 'reviewer', 'viewer'],
      );

      const [nodes, entities, relationships] = await Promise.all([
        store.listGraphNodes(investigationId),
        store.listExtractedEntities(investigationId),
        store.listEvidenceRelationships(investigationId),
      ]);

      res.status(200).json({
        investigationId,
        nodes,
        entities,
        relationships,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/timeline', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const investigationId = assertUuid(req.params['id'], 'investigationId');
      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        investigationId,
        auth.userId,
        ['owner', 'editor', 'reviewer', 'viewer'],
      );

      const [evidenceItems, findings, relationships, auditEvents] =
        await Promise.all([
          store.listEvidenceForInvestigation(investigationId),
          store.listAnalysisFindings(investigationId),
          store.listEvidenceRelationships(investigationId),
          store.listAuditEvents(investigationId),
        ]);

      const events = buildInvestigationTimeline({
        evidenceItems,
        findings,
        relationships,
        auditEvents,
      });

      res.status(200).json({ investigationId, events });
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

      const [evidenceItems, findings, relationships, auditEvents, assessment] =
        await Promise.all([
          store.listEvidenceForInvestigation(investigationId),
          store.listAnalysisFindings(investigationId),
          store.listEvidenceRelationships(investigationId),
          store.listAuditEvents(investigationId),
          store.getLatestTrustAssessment(investigationId),
        ]);

      const timeline = buildInvestigationTimeline({
        evidenceItems,
        findings,
        relationships,
        auditEvents,
      });

      const bundle = {
        investigation,
        evidenceItems,
        findings,
        relationships,
        timeline,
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
