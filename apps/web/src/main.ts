import { mountTrustLayerApp } from './app/mountWebApp.js';
import { createWebAuthController } from './auth/supabaseAuth.js';

const env = (import.meta as unknown as {
  env?: Record<string, string | undefined>;
}).env ?? {};

const apiBaseUrl =
  env['NEXT_PUBLIC_API_BASE_URL'] ??
  env['VITE_API_BASE_URL'] ??
  'http://localhost:4000';

const supabaseUrl =
  env['NEXT_PUBLIC_SUPABASE_URL'] ?? env['VITE_SUPABASE_URL'];
const supabaseAnonKey =
  env['NEXT_PUBLIC_SUPABASE_ANON_KEY'] ?? env['VITE_SUPABASE_ANON_KEY'];

const auth = createWebAuthController(supabaseUrl, supabaseAnonKey);
const root = document.getElementById('app');

if (root) {
  mountTrustLayerApp(root, apiBaseUrl, () => auth.getAccessToken(), auth);
}
