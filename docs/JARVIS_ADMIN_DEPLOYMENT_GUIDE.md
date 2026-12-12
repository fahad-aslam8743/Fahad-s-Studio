# Irfan's Studio — JARVIS Administrator Deployment, Secrets, Backups and Release

## Infrastructure
- Desktop Target: Windows 10/11 64-bit Electron native application.
- Cloudflare Worker: Local runtime via `wrangler dev` (`http://127.0.0.1:8787`) or deployed to Cloudflare Workers. Routes: `/health`, `/chat`, `/tts`, `/tts/stream`, `/stt`, `/personas`, `/memories`, `/memories/status`, `/email/*`, `/video/*`, `/tasks/*`.
- Backend Access: Authenticated via single-owner `APP_TOKEN` (minimum 32 random characters). Paired devices belong to the same owner.
- Supabase: Postgres with `pgvector` (768 dimensions) for memory embeddings and scheduler queue. Memory and summary tables/RPCs are locked strictly to `service_role`.

## Server-Only Runtime Variables (Never in Client Source)
- `APP_TOKEN`: Secure 32+ character authentication secret.
- `GEMINI_API_KEY`: Google AI Studio API key (transmitted strictly via `x-goog-api-key` header, never in URL query strings).
- `GEMINI_MODEL`: Chat model override (Worker default: `gemini-3.6-flash`; `.env.example` override: `gemini-2.5-flash`).
- `GEMINI_FALLBACK_MODEL`: Fallback chat model override (Worker default: `gemini-3.5-flash-lite`; `.env.example` override: `gemini-2.5-flash-lite`).
- `GEMINI_EMBED_MODEL`: 768-dim embedding model (Default: `gemini-embedding-001`; do NOT use obsolete `text-embedding-004`).
- `GEMINI_STT_MODEL`: Speech-to-text model override (Worker default: `gemini-3.1-flash-lite`; `.env.example` override: `gemini-2.5-flash`).
- `GEMINI_TTS_MODEL`: Text-to-speech model override (Worker default: `gemini-3.8-flash-tts`, fallbacks `gemini-3.8-flash-lite-tts`, `gemini-3.1-flash-tts-preview`, `gemini-2.5-flash-preview-tts`).
- `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`: Supabase database credentials (`https://iqqszfuyyhagdovfzzqd.supabase.co`).
- `JARVIS_OWNER_ID`: **Mandatory** (unless `JARVIS_MEMORY_DISABLED=true`) canonical single-owner ID; must match `SET LOCAL jarvis.canonical_owner_id` and migrated DB `owner_id`. Silent fallback to `owner` is disabled.
- `JARVIS_MEMORY_DISABLED`: Optional `true` flag to run intentionally without memory persistence.
- `GEMINI_DAILY_REQUEST_LIMIT`: Daily AI request quota (default `500`).
- `FAL_KEY` & `FAL_DAILY_LIMIT_USD`: Optional fal.ai video generation.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `OAUTH_ENCRYPTION_KEY`: Optional Gmail OAuth integration.

## Database Migrations (Exact Safe Production Sequence)
> **STRICT GATE:** If preflight returns **`BLOCKED`** or **`INCONCLUSIVE`**, **DO NOT APPLY** any migration until the issue is resolved and preflight returns **`SAFE TO APPLY`**.

1. **Back up the production Supabase database** before making any schema changes.
2. **Run the read-only preflight check:** `node scripts/supabase-memory-preflight.mjs` (performs complete paginated inspection of BOTH `public.memories` and `public.conversation_summaries` and checks `lower(trim(fact))` + `fact_norm` duplicates).
3. **Confirm preflight verdict is `SAFE TO APPLY`** (`BLOCKED` or `INCONCLUSIVE` = **DO NOT APPLY**).
4. **Record the exact required canonical `JARVIS_OWNER_ID`** printed by preflight.
5. **Configure `JARVIS_OWNER_ID`** with that exact value in Cloudflare Worker secrets (`wrangler secret put JARVIS_OWNER_ID`) and local `services/worker/.dev.vars`.
6. **Apply migrations in chronological order after owner approval:**
   - `20261019_phase3_4.sql`
   - `20261019_phase4_atomic_budget.sql`
   - `20261019_phase5_6_devices_limits.sql`
   - `20261027_personas_scheduler.sql`
   - `20261104_scheduler_claim_atomic.sql`
   - `20261107170000_scheduler_hardening.sql`
   - `20261114000000_irfan_memories_and_summaries.sql` *(strictly `service_role`-only from first execution; zero `authenticated` exposure window)*
   - `20261118000000_memory_privacy_ownership_hardening.sql` *(inside the same transaction, execute `SET LOCAL jarvis.canonical_owner_id = '<exact-JARVIS_OWNER_ID>';` first)*
7. **Run `node scripts/doctor.mjs`** to verify schema, canonical owner consistency, RLS policies, indexes, atomic RPCs (`match_irfan_memories`, `jarvis_upsert_memory`), and live Gemini models.
8. **Verify memory CRUD and chat memory isolation** (`/memories/status`, `/memories`, and `/chat`).
   > **No Unsafe Fallback:** If `jarvis_upsert_memory` is missing (`RPC_MISSING`) or `JARVIS_OWNER_ID` is unset/mismatched (`OWNER_NOT_CONFIGURED` / `OWNER_MISMATCH`), the Worker fails clearly instead of falling back to `'owner'`, returning silent empty arrays, or performing non-atomic writes.

## Windows Diagnostics & Self-Test
Run `node scripts/doctor.mjs` on the Windows host to verify (read-only, zero secret output):
1. Node.js runtime (v22+) & pnpm (v10+)
2. Chromium browser (Edge or Chrome)
3. Optional FFmpeg / FFprobe in PATH
4. Effective Gemini Chat, Embeddings (768d), STT & TTS operations via `x-goog-api-key` header
5. Read-only Supabase connectivity, tables, `owner_id`/`fact_norm`, RLS policies, indexes & RPC signatures
