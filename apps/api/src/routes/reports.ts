import { Router } from 'express';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import {
  assertInvestigationRole,
  getAuthContext,
} from '../middleware/auth.js';
import type { TrustLayerStore } from '../services/trustlayerStore.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createReportsRouter(store: TrustLayerStore): Router {
  const router = Router();

  router.get('/:reportId/download', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const reportId = req.params['reportId'];
      if (!reportId || !UUID_REGEX.test(reportId)) {
        throw new ValidationError('Invalid reportId UUID');
      }

      const report = await store.getReportById(reportId);
      if (!report) {
        throw new NotFoundError('Report not found');
      }

      await assertInvestigationRole(
        store.getInvestigationRole.bind(store),
        report.investigationId,
        auth.userId,
        ['owner', 'editor', 'reviewer', 'viewer'],
      );

      const content = await store.downloadStorageObject(
        report.storageBucket,
        report.storageKey,
      );

      const contentType =
        report.format === 'pdf' ? 'application/pdf' : 'application/json';
      const extension = report.format === 'pdf' ? 'pdf' : 'json';

      res.setHeader('Content-Type', contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="trustlayer-report-${report.id}.${extension}"`,
      );
      res.status(200).send(content);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
