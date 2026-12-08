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
  disclosureVersion: string;
  signedUploadTtlSeconds: number;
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

export function loadApiConfig(
  env: Record<string, string | undefined> = process.env,
): ApiConfig {
  return {
    nodeEnv: optionalStr(env['NODE_ENV']) ?? 'development',
    host: optionalStr(env['API_HOST']) ?? '0.0.0.0',
    port: parseIntInRange(env['API_PORT'], 4000, 1, 65535, 'API_PORT'),
    corsOrigin: optionalStr(env['CORS_ORIGIN']) ?? 'http://localhost:3000',
    supabaseUrl: optionalStr(env['SUPABASE_URL']),
    supabaseAnonKey: optionalStr(env['SUPABASE_ANON_KEY']),
    supabaseServiceRoleKey: optionalStr(env['SUPABASE_SERVICE_ROLE_KEY']),
    storageBucketEvidence:
      optionalStr(env['STORAGE_BUCKET_EVIDENCE']) ?? 'trustlayer-evidence',
    redisUrl: optionalStr(env['REDIS_URL']),
    aiEngineBaseUrl: optionalStr(env['AI_ENGINE_BASE_URL']),
    aiEngineSharedSecret: optionalStr(env['AI_ENGINE_SHARED_SECRET']),
    aiEngineTimeoutMs: parseIntInRange(
      env['AI_ENGINE_TIMEOUT_MS'],
      10000,
      500,
      60000,
      'AI_ENGINE_TIMEOUT_MS',
    ),
    externalInferenceEnabled: parseBool(
      env['EXTERNAL_INFERENCE_ENABLED'],
      false,
    ),
    disclosureVersion: optionalStr(env['DISCLOSURE_VERSION']) ?? '1.0.0',
    signedUploadTtlSeconds: parseIntInRange(
      env['SIGNED_UPLOAD_TTL_SECONDS'],
      300,
      60,
      3600,
      'SIGNED_UPLOAD_TTL_SECONDS',
    ),
  };
}
