import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SignUpResult {
  confirmationRequired: boolean;
  message: string;
}

export interface WebAuthController {
  isConfigured(): boolean;
  getAccessToken(): Promise<string | null>;
  getUserEmail(): Promise<string | null>;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<SignUpResult>;
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  onAuthChange(callback: () => void): () => void;
}

export function createWebAuthController(
  supabaseUrl: string | undefined,
  supabaseAnonKey: string | undefined,
): WebAuthController {
  const configured = Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes('your-project-ref.supabase.co'),
  );

  const client: SupabaseClient | null =
    supabaseUrl && supabaseAnonKey
      ? createClient(supabaseUrl, supabaseAnonKey)
      : null;

  return {
    isConfigured(): boolean {
      return configured;
    },

    async getAccessToken(): Promise<string | null> {
      if (!client) return null;
      const { data } = await client.auth.getSession();
      return data.session?.access_token ?? null;
    },

    async getUserEmail(): Promise<string | null> {
      if (!client) return null;
      const { data } = await client.auth.getSession();
      return data.session?.user?.email ?? null;
    },

    async signIn(email: string, password: string): Promise<void> {
      if (!client) {
        throw new Error('Supabase Auth is not configured in .env');
      }
      const { error } = await client.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw new Error(error.message);
    },

    async signUp(email: string, password: string): Promise<SignUpResult> {
      if (!client) {
        throw new Error('Supabase Auth is not configured in .env');
      }
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) throw new Error(error.message);

      if (data.session) {
        return {
          confirmationRequired: false,
          message: 'Account created and signed in immediately.',
        };
      }
      return {
        confirmationRequired: true,
        message:
          'Account created! Check your email inbox to confirm your address, then sign in.',
      };
    },

    async signInWithGoogle(): Promise<void> {
      if (!client) {
        throw new Error('Supabase Auth is not configured in .env');
      }
      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error } = await client.auth.signInWithOAuth(
        redirectTo
          ? { provider: 'google', options: { redirectTo } }
          : { provider: 'google' },
      );
      if (error) throw new Error(error.message);
    },

    async signOut(): Promise<void> {
      if (!client) return;
      const { error } = await client.auth.signOut();
      if (error) throw new Error(error.message);
    },

    onAuthChange(callback: () => void): () => void {
      if (!client) return () => undefined;
      const { data } = client.auth.onAuthStateChange(() => callback());
      return () => data.subscription.unsubscribe();
    },
  };
}
