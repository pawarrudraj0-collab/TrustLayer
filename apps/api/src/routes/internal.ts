import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import type { ApiConfig } from '../config/env.js';
import { UnauthorizedError } from '../lib/errors.js';
import type { OutboxWorker } from '../services/outboxWorker.js';

function verifySharedSecret(
  provided: string | undefined,
  expected: string | undefined,
): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function createInternalRouter(
  outboxWorker: OutboxWorker,
  config: ApiConfig,
): Router {
  const router = Router();

  router.post('/outbox/sweep', async (req, res, next) => {
    try {
      const provided = req.header('X-TrustLayer-Internal-Secret');
      if (!verifySharedSecret(provided, config.aiEngineSharedSecret)) {
        throw new UnauthorizedError('Invalid internal service secret');
      }

      const rawLimit = (req.body as { limit?: unknown } | undefined)?.limit;
      const limit =
        typeof rawLimit === 'number' && rawLimit >= 1 && rawLimit <= 100
          ? Math.floor(rawLimit)
          : 20;

      const summary = await outboxWorker.sweepOnce(limit);
      res.status(200).json({ summary });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
