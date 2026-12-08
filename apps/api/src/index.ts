import { createApp } from './app.js';
import { loadApiConfig, validateStartupConfig } from './config/env.js';
import { RedisOutboxDispatcher } from './lib/redisOutbox.js';
import { createSupabaseClientFactory } from './lib/supabase.js';
import { createAiEngineClient } from './services/aiEngineClient.js';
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

const app = createApp({
  config,
  supabaseFactory,
  store,
  dispatcher,
  aiEngine,
});

const server = app.listen(config.port, config.host, () => {
  console.log(
    `[trustlayer-api] listening on http://${config.host}:${config.port} (${config.nodeEnv})`,
  );
});

async function shutdown(): Promise<void> {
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
