# Project TrustLayer

Evidence-first, multi-modal authenticity and provenance investigation platform.

## Architecture

- `apps/api`: Express + TypeScript backend (`/health`, `/api/v1/*`), JWT auth, signed private storage uploads, magic-byte & SHA-256 verification, `OutboxWorker`, and JSON/PDFKit report generation.
- `apps/web`: Light-mode minimalist investigator workspace with Supabase Auth session wiring and `@trustlayer/api-client`.
- `services/ai-engine`: Python 3.11+ deterministic modality analyzers (`image`, `audio`, `video`, `document`, `text`), cross-evidence correlation (`/correlate`), and epistemic assessment synthesizer (`/analyze`).
- `packages/*`: Shared domain types (`@trustlayer/shared-types`), Zod schemas (`@trustlayer/validation`), typed API client (`@trustlayer/api-client`), and light-mode UI primitives (`@trustlayer/ui`).
- `supabase/`: PostgreSQL 15+ 17-table schema, `SECURITY DEFINER` triggers, RLS policies, and SQL verification tests.

## Local Setup

1. **Install Node dependencies** (`Node >= 20`, `pnpm >= 10`):
   ```bash
   pnpm install
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Populate `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `STORAGE_BUCKET_EVIDENCE` (create as a **private** bucket in Supabase Storage). Keep `EXTERNAL_INFERENCE_ENABLED=false` unless explicitly opting in.

3. **Apply Database Migration & Verify RLS** (PostgreSQL 15+ / Supabase):
   - Apply `supabase/migrations/0001_initial_schema_and_rls.sql`.
   - Run `supabase/tests/0001_schema_and_rls_verification.sql` inside `psql` (`BEGIN ... ROLLBACK`).

## Development Commands

- **API server**: `pnpm dev:api`
- **Web workspace (Vite)**: `pnpm dev:web`
- **AI Engine (Python)**: `cd services/ai-engine && python -m app.server`
- **Build, Typecheck, Lint & Unit Tests**:
  ```bash
  pnpm build
  pnpm typecheck
  pnpm lint
  pnpm test
  ```
- **Live Supabase Smoke Verification** (skips cleanly if live credentials are not set):
  ```bash
  pnpm verify:live
  ```

## Production & Deployment Notes

- **Web (`apps/web`)**: Build static assets with `pnpm --filter @trustlayer/web build` (`dist-web/`) for Vercel/Cloudflare/static hosting. Set `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- **API (`apps/api`)**: Build with `pnpm --filter @trustlayer/api build` and start with `pnpm --filter @trustlayer/api start` (Node 20+). Keep `SUPABASE_SERVICE_ROLE_KEY` and `AI_ENGINE_SHARED_SECRET` strictly server-side.
- **AI Engine (`services/ai-engine`)**: Run `python -m app.server` on an internal network with `AI_ENGINE_SHARED_SECRET` matching `apps/api`. For local speech-to-text, install `pip install -e ".[asr]"` and `ffmpeg`.
- **External Inference**: Disabled by default (`EXTERNAL_INFERENCE_ENABLED=false`). Requires server config + account opt-in + investigation opt-in (triple-lock) before any redacted summary is sent externally.
