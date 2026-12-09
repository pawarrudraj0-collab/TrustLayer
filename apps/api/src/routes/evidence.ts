import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import {
  completeUploadSchema,
  requestUploadUrlSchema,
} from '@trustlayer/validation';
import type { ApiConfig } from '../config/env.js';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import {
  computeSha256,
  inspectMagicBytes,
  validateUploadAllowlist,
} from '../lib/magicBytes.js';
import type { OutboxDispatcher } from '../lib/redisOutbox.js';
import {
  assertInvestigationRole,
  getAuthContext,
} from '../middleware/auth.js';
import type { TrustLayerStore } from '../services/trustlayerStore.js';

function sanitizeFileName(fileName: string): string {
  const base = path.posix.basename(fileName.replace(/\\/g, '/'));
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 128);
  return cleaned || 'evidence.bin';
}

export function createEvidenceRouter(
  store: TrustLayerStore,
  dispatcher: OutboxDispatcher,
  config: ApiConfig,
): Router {
  const router = Router();

  router.post('/upload-url', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const parsed = requestUploadUrlSchema.parse(req.body);

      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        parsed.investigationId,
        auth.userId,
        ['owner', 'editor'],
      );

      validateUploadAllowlist(parsed.modality, parsed.mimeType, parsed.byteSize);

      const evidenceId = randomUUID();
      const safeName = sanitizeFileName(parsed.fileName);
      const storageKey = `investigations/${parsed.investigationId}/${evidenceId}/${safeName}`;

      const record = await store.createAwaitingEvidenceUpload({
        id: evidenceId,
        investigationId: parsed.investigationId,
        uploadedBy: auth.userId,
        modality: parsed.modality,
        displayName: parsed.fileName,
        mimeType: parsed.mimeType.trim().toLowerCase(),
        byteSize: parsed.byteSize,
        storageBucket: config.storageBucketEvidence,
        storageKey,
      });

      const { signedUrl } = await store.createSignedUploadUrl({
        bucket: config.storageBucketEvidence,
        storageKey,
        expiresInSeconds: config.signedUploadTtlSeconds,
      });

      res.status(201).json({
        evidenceId: record.id,
        investigationId: record.investigationId,
        storageBucket: record.storageBucket,
        storageKey: record.storageKey,
        signedUploadUrl: signedUrl,
        expiresInSeconds: config.signedUploadTtlSeconds,
        status: record.uploadStatus,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/complete', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const evidenceIdParam = req.params['id'];
      const parsed = completeUploadSchema.parse({
        ...((req.body as Record<string, unknown> | undefined) ?? {}),
        evidenceId: evidenceIdParam,
      });

      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        parsed.investigationId,
        auth.userId,
        ['owner', 'editor'],
      );

      const existing = await store.getEvidenceItemById(parsed.evidenceId);
      if (!existing || existing.investigationId !== parsed.investigationId) {
        throw new NotFoundError('Evidence item not found');
      }
      if (existing.storageKey !== parsed.storageKey) {
        throw new ValidationError('Storage key does not match awaiting record');
      }
      if (
        existing.uploadStatus === 'uploaded' ||
        existing.uploadStatus === 'verified'
      ) {
        throw new ConflictError('Evidence upload has already been completed');
      }

      const fileBuffer = await store.downloadStorageObject(
        existing.storageBucket,
        existing.storageKey,
      );

      if (fileBuffer.byteLength !== parsed.byteSize) {
        throw new ValidationError(
          `Uploaded byte size (${fileBuffer.byteLength}) does not match expected size (${parsed.byteSize})`,
        );
      }

      validateUploadAllowlist(
        existing.modality,
        existing.mimeType,
        fileBuffer.byteLength,
      );

      const magic = inspectMagicBytes(
        fileBuffer,
        existing.mimeType,
        existing.modality,
      );
      if (!magic.valid) {
        throw new ValidationError(
          `File signature does not match declared MIME type '${existing.mimeType}'`,
        );
      }

      const computedSha256 = computeSha256(fileBuffer);
      if (
        parsed.sha256 &&
        parsed.sha256.toLowerCase() !== computedSha256.toLowerCase()
      ) {
        throw new ValidationError(
          'Computed SHA-256 digest does not match provided checksum',
        );
      }

      const updated = await store.markEvidenceUploaded({
        evidenceId: existing.id,
        sha256: computedSha256,
        byteSize: fileBuffer.byteLength,
      });

      const job = await store.enqueueOutboxJob({
        investigationId: existing.investigationId,
        jobType: `evidence.analyze.${existing.modality}`,
        payload: {
          evidenceId: updated.id,
          modality: updated.modality,
          storageBucket: updated.storageBucket,
          storageKey: updated.storageKey,
          sha256: computedSha256,
        },
      });

      const dispatchResult = await dispatcher.dispatch({
        jobId: job.id,
        investigationId: existing.investigationId,
        jobType: job.jobType,
        payload: job.payload,
      });

      res.status(200).json({
        evidence: updated,
        outboxJobId: job.id,
        dispatch: dispatchResult,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const evidenceId = req.params['id'];
      if (
        !evidenceId ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          evidenceId,
        )
      ) {
        throw new ValidationError('Invalid evidenceId UUID');
      }

      const existing = await store.getEvidenceItemById(evidenceId);
      if (!existing) {
        res.status(200).json({
          deleted: true,
          idempotent: true,
          evidenceId,
        });
        return;
      }

      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        existing.investigationId,
        auth.userId,
        ['owner', 'editor'],
      );

      const fencedJobs = await store.fenceEvidenceOutboxJobs(evidenceId);
      await store.removeStorageObjects([
        { bucket: existing.storageBucket, key: existing.storageKey },
      ]);
      await store.deleteEvidenceItem(evidenceId);

      await store.writeAuditLog({
        investigationId: existing.investigationId,
        actorId: auth.userId,
        action: 'evidence.deleted',
        targetTable: 'evidence_items',
        targetId: evidenceId,
        metadata: {
          modality: existing.modality,
          fencedOutboxJobs: fencedJobs,
        },
      });

      res.status(200).json({
        deleted: true,
        idempotent: false,
        evidenceId,
        fencedOutboxJobs: fencedJobs,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
