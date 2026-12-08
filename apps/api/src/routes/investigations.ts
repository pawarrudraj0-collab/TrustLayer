import { Router } from 'express';
import {
  createInvestigationSchema,
  updateExternalInferenceConsentSchema,
} from '@trustlayer/validation';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import {
  assertInvestigationRole,
  getAuthContext,
} from '../middleware/auth.js';
import type { TrustLayerStore } from '../services/trustlayerStore.js';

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
  defaultDisclosureVersion: string,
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
          disclosureVersion: defaultDisclosureVersion,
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

      // Minimal non-sensitive audit entry (no PII or evidence payloads)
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
