import { Router } from 'express';
import { CONTRACT_VERSION } from '@trustlayer/shared-types';
import {
  type ApiConfig,
  validateStartupConfig,
} from '../config/env.js';

export function createHealthRouter(config: ApiConfig): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const diagnostics = validateStartupConfig(config);
    res.status(200).json({
      status: 'ok',
      service: 'trustlayer-api',
      contractVersion: CONTRACT_VERSION,
      readiness: diagnostics.readiness,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
