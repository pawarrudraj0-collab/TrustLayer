import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ApiConfig } from '../config/env.js';
import { ApiError } from './errors.js';

export interface SupabaseClientFactory {
  createUserClient(accessToken: string): SupabaseClient;
  createServiceRoleClient(): SupabaseClient;
  verifyAccessToken(
    accessToken: string,
  ): Promise<{ userId: string; email?: string } | null>;
}

export function createSupabaseClientFactory(
  config: ApiConfig,
): SupabaseClientFactory {
  let cachedServiceClient: SupabaseClient | undefined;

  function requireUrlAndAnon(): { url: string; anonKey: string } {
    if (!config.supabaseUrl || !config.supabaseAnonKey) {
      throw new ApiError(
        500,
        'SUPABASE_CONFIG_MISSING',
        'SUPABASE_URL and SUPABASE_ANON_KEY must be configured',
      );
    }
    return { url: config.supabaseUrl, anonKey: config.supabaseAnonKey };
  }

  return {
    createUserClient(accessToken: string): SupabaseClient {
      const { url, anonKey } = requireUrlAndAnon();
      return createClient(url, anonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
        global: {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      });
    },

    createServiceRoleClient(): SupabaseClient {
      if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
        throw new ApiError(
          500,
          'SUPABASE_SERVICE_CONFIG_MISSING',
          'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured for trusted operations',
        );
      }
      if (!cachedServiceClient) {
        cachedServiceClient = createClient(
          config.supabaseUrl,
          config.supabaseServiceRoleKey,
          {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
            },
          },
        );
      }
      return cachedServiceClient;
    },

    async verifyAccessToken(
      accessToken: string,
    ): Promise<{ userId: string; email?: string } | null> {
      const userClient = this.createUserClient(accessToken);
      let lastThrown: unknown;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const { data, error } = await userClient.auth.getUser(accessToken);
          if (error || !data.user) {
            return null;
          }
          return {
            userId: data.user.id,
            ...(data.user.email !== undefined
              ? { email: data.user.email }
              : {}),
          };
        } catch (err) {
          lastThrown = err;
        }
      }
      throw new ApiError(
        503,
        'AUTH_SERVICE_UNAVAILABLE',
        lastThrown instanceof Error
          ? `Auth verification unavailable: ${lastThrown.message}`
          : 'Auth verification unavailable',
      );
    },
  };
}
