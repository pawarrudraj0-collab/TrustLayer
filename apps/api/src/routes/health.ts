import { Router } from 'express';
import { CONTRACT_VERSION } from '@trustlayer/shared-types';

export function createHealthRouter(): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'trustlayer-api',
      contractVersion: CONTRACT_VERSION,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
