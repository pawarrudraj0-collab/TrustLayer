import { loadDotEnvFiles } from './dotenv.js';

export interface ApiConfig {
  nodeEnv: string;
  host: string;
  port: number;
  corsOrigin: string;
  supabaseUrl: string | undefined;
  supabaseAnonKey: string | undefined;
  supabaseServiceRoleKey: string | undefined;
  storageBucketEvidence: string;
  redisUrl: string | undefined;
  aiEngineBaseUrl: string | undefined;
  aiEngineSharedSecret: string | undefined;
  aiEngineTimeoutMs: number;
  externalInferenceEnabled: boolean;
  externalInferenceProvider: string | undefined;
  externalInferenceEndpoint: string | undefined;
  externalInferenceModelId: string | undefined;
  externalInferenceApiKey: string | undefined;
  disclosureVersion: string;
  signedUploadTtlSeconds: number;
  outboxPollIntervalMs: number;
}

const TRUTHY = new Set(['1', 'true', 'yes', 'on']);
const FALSY = new Set(['0', 'false', 'no', 'off', '']);

function parseBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined) {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (TRUTHY.has(normalized)) return true;
  if (FALSY.has(normalized)) return false;
  throw new Error(`Invalid boolean environment value: ${raw}`);
}

function parseIntInRange(
  raw: string | undefined,
  defaultValue: number,
  min: number,
  max: number,
  name: string,
): number {
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(
      `Invalid integer for ${name}: expected ${min}..${max}, got ${raw}`,
    );
  }
  return parsed;
}

function optionalStr(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export interface StartupDiagnostics {
  ready: boolean;
  warnings: string[];
  readiness: {
    supabaseConfigured: boolean;
    serviceRoleConfigured: boolean;
    aiEngineConfigured: boolean;
    redisConfigured: boolean;
    externalInferenceEnabled: boolean;
  };
}

export function validateStartupConfig(config: ApiConfig): StartupDiagnostics {
  const supabaseConfigured = Boolean(config.supabaseUrl && config.supabaseAnonKey);
  const serviceRoleConfigured = Boolean(
    config.supabaseUrl && config.supabaseServiceRoleKey,
  );
  const aiEngineConfigured = Boolean(config.aiEngineBaseUrl);
  const redisConfigured = Boolean(config.redisUrl);

  const warnings: string[] = [];
  if (!supabaseConfigured) {
    warnings.push(
      'SUPABASE_URL or SUPABASE_ANON_KEY is not set; JWT verification is disabled.',
    );
  }
  if (!serviceRoleConfigured) {
    warnings.push(
      'SUPABASE_SERVICE_ROLE_KEY is not set; trusted DB/storage operations will fail.',
    );
  }
  if (!aiEngineConfigured) {
    warnings.push(
      'AI_ENGINE_BASE_URL is not set; analysis will use local deterministic fallback.',
    );
  }
  if (!redisConfigured) {
    warnings.push(
      'REDIS_URL is not set; outbox dispatch will use db_outbox_only fallback.',
    );
  }

  return {
    ready: supabaseConfigured && serviceRoleConfigured,
    warnings,
    readiness: {
      supabaseConfigured,
      serviceRoleConfigured,
      aiEngineConfigured,
      redisConfigured,
      externalInferenceEnabled: config.externalInferenceEnabled,
    },
  };
}

export function loadApiConfig(
  env?: Record<string, string | undefined>,
): ApiConfig {
  const source = env ?? process.env;
  if (!env) {
    loadDotEnvFiles(process.cwd(), source);
  }
  return {
    nodeEnv: optionalStr(source['NODE_ENV']) ?? 'development',
    host: optionalStr(source['API_HOST']) ?? '0.0.0.0',
    port: parseIntInRange(source['API_PORT'], 4000, 1, 65535, 'API_PORT'),
    corsOrigin: optionalStr(source['CORS_ORIGIN']) ?? 'http://localhost:3000',
    supabaseUrl: optionalStr(source['SUPABASE_URL']),
    supabaseAnonKey: optionalStr(source['SUPABASE_ANON_KEY']),
    supabaseServiceRoleKey: optionalStr(source['SUPABASE_SERVICE_ROLE_KEY']),
    storageBucketEvidence:
      optionalStr(source['STORAGE_BUCKET_EVIDENCE']) ?? 'trustlayer-evidence',
    redisUrl: optionalStr(source['REDIS_URL']),
    aiEngineBaseUrl: optionalStr(source['AI_ENGINE_BASE_URL']),
    aiEngineSharedSecret: optionalStr(source['AI_ENGINE_SHARED_SECRET']),
    aiEngineTimeoutMs: parseIntInRange(
      source['AI_ENGINE_TIMEOUT_MS'],
      10000,
      500,
      60000,
      'AI_ENGINE_TIMEOUT_MS',
    ),
    externalInferenceEnabled: parseBool(
      source['EXTERNAL_INFERENCE_ENABLED'],
      false,
    ),
    externalInferenceProvider: optionalStr(
      source['EXTERNAL_INFERENCE_PROVIDER'],
    ),
    externalInferenceEndpoint: optionalStr(
      source['EXTERNAL_INFERENCE_ENDPOINT'],
    ),
    externalInferenceModelId: optionalStr(
      source['EXTERNAL_INFERENCE_MODEL_ID'],
    ),
    externalInferenceApiKey: optionalStr(source['EXTERNAL_INFERENCE_API_KEY']),
    disclosureVersion: optionalStr(source['DISCLOSURE_VERSION']) ?? '1.0.0',
    signedUploadTtlSeconds: parseIntInRange(
      source['SIGNED_UPLOAD_TTL_SECONDS'],
      300,
      60,
      3600,
      'SIGNED_UPLOAD_TTL_SECONDS',
    ),
    outboxPollIntervalMs: parseIntInRange(
      source['OUTBOX_POLL_INTERVAL_MS'],
      0,
      0,
      3600000,
      'OUTBOX_POLL_INTERVAL_MS',
    ),
  };
}
