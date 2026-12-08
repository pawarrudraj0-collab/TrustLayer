import { Router } from 'express';
import { updateExternalInferenceConsentSchema } from '@trustlayer/validation';
import { getAuthContext } from '../middleware/auth.js';
import type { TrustLayerStore } from '../services/trustlayerStore.js';

export function createAccountRouter(store: TrustLayerStore): Router {
  const router = Router();

  router.post('/consent', async (req, res, next) => {
    try {
      const auth = getAuthContext(req);
      const parsed = updateExternalInferenceConsentSchema.parse(req.body ?? {});

      await store.updateAccountConsent(auth.userId, {
        allowExternalInference: parsed.consent.allowExternalInference,
        allowThirdPartyProviders: parsed.consent.allowThirdPartyProviders,
        allowDerivedArtifactRetention:
          parsed.consent.allowDerivedArtifactRetention,
        disclosureVersion: parsed.disclosureVersion,
        ...(parsed.reason !== undefined ? { reason: parsed.reason } : {}),
      });

      res.status(200).json({
        contractVersion: parsed.contractVersion,
        scope: 'account',
        userId: auth.userId,
        consent: parsed.consent,
        disclosureVersion: parsed.disclosureVersion,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
