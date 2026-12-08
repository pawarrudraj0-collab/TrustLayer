import cors from 'cors';
import express, { type Express } from 'express';
import type { ApiConfig } from './config/env.js';
import { errorHandler } from './lib/errors.js';
import type { OutboxDispatcher } from './lib/redisOutbox.js';
import type { SupabaseClientFactory } from './lib/supabase.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAccountRouter } from './routes/account.js';
import { createEvidenceRouter } from './routes/evidence.js';
import { createHealthRouter } from './routes/health.js';
import { createInternalRouter } from './routes/internal.js';
import { createInvestigationsRouter } from './routes/investigations.js';
import { createReportsRouter } from './routes/reports.js';
import type { AiEngineClient } from './services/aiEngineClient.js';
import {
  createExternalInferenceClient,
  type ExternalInferenceClient,
} from './services/externalInferenceClient.js';
import { OutboxWorker } from './services/outboxWorker.js';
import type { TrustLayerStore } from './services/trustlayerStore.js';

export interface AppDependencies {
  config: ApiConfig;
  supabaseFactory: SupabaseClientFactory;
  store: TrustLayerStore;
  dispatcher: OutboxDispatcher;
  aiEngine: AiEngineClient;
  outboxWorker?: OutboxWorker;
  externalInference?: ExternalInferenceClient;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(cors({ origin: deps.config.corsOrigin }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/health', createHealthRouter(deps.config));

  const outboxWorker =
    deps.outboxWorker ?? new OutboxWorker(deps.store, deps.aiEngine);
  const externalInference =
    deps.externalInference ??
    createExternalInferenceClient(deps.config, deps.store);

  const requireAuth = createAuthMiddleware(deps.supabaseFactory);
  const v1 = express.Router();
  v1.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  v1.use('/internal', createInternalRouter(outboxWorker, deps.config));
  v1.use(requireAuth);
  v1.use(
    '/investigations',
    createInvestigationsRouter(
      deps.store,
      deps.aiEngine,
      deps.config,
      externalInference,
    ),
  );
  v1.use('/account', createAccountRouter(deps.store));
  v1.use(
    '/evidence',
    createEvidenceRouter(deps.store, deps.dispatcher, deps.config),
  );
  v1.use('/reports', createReportsRouter(deps.store));

  app.use('/api/v1', v1);
  app.use(errorHandler);

  return app;
}
