import { createApp } from './app.js';
import { loadApiConfig, validateStartupConfig } from './config/env.js';
import { RedisOutboxDispatcher } from './lib/redisOutbox.js';
import { createSupabaseClientFactory } from './lib/supabase.js';
import { createAiEngineClient } from './services/aiEngineClient.js';
import { OutboxWorker } from './services/outboxWorker.js';
import { createSupabaseTrustLayerStore } from './services/supabaseStore.js';

const config = loadApiConfig();
const diagnostics = validateStartupConfig(config);
for (const warning of diagnostics.warnings) {
  console.warn(`[trustlayer-api] config warning: ${warning}`);
}
const supabaseFactory = createSupabaseClientFactory(config);
const store = createSupabaseTrustLayerStore(supabaseFactory);
const dispatcher = new RedisOutboxDispatcher(config.redisUrl);
const aiEngine = createAiEngineClient(config);
const outboxWorker = new OutboxWorker(store, aiEngine);

const app = createApp({
  config,
  supabaseFactory,
  store,
  dispatcher,
  aiEngine,
  outboxWorker,
});

const server = app.listen(config.port, config.host, () => {
  console.log(
    `[trustlayer-api] listening on http://${config.host}:${config.port} (${config.nodeEnv})`,
  );
});

let pollTimer: NodeJS.Timeout | undefined;
if (config.outboxPollIntervalMs > 0) {
  pollTimer = setInterval(() => {
    void outboxWorker.sweepOnce().catch((err) => {
      console.error('[trustlayer-api] outbox poll error:', err);
    });
  }, config.outboxPollIntervalMs);
}

async function shutdown(): Promise<void> {
  if (pollTimer) clearInterval(pollTimer);
  await dispatcher.close();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
