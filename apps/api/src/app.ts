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
import { createInvestigationsRouter } from './routes/investigations.js';
import type { TrustLayerStore } from './services/trustlayerStore.js';

export interface AppDependencies {
  config: ApiConfig;
  supabaseFactory: SupabaseClientFactory;
  store: TrustLayerStore;
  dispatcher: OutboxDispatcher;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.use(cors({ origin: deps.config.corsOrigin }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/health', createHealthRouter());

  const requireAuth = createAuthMiddleware(deps.supabaseFactory);
  const v1 = express.Router();
  v1.use(requireAuth);
  v1.use(
    '/investigations',
    createInvestigationsRouter(deps.store, deps.config.disclosureVersion),
  );
  v1.use('/account', createAccountRouter(deps.store));
  v1.use(
    '/evidence',
    createEvidenceRouter(deps.store, deps.dispatcher, deps.config),
  );

  app.use('/api/v1', v1);
  app.use(errorHandler);

  return app;
}
