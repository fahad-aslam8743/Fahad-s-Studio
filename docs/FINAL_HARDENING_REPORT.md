# JARVIS Final Source Hardening Report

**Prepared:** November 7, 2026  
**Source:** `JARVIS_FIXED.zip` (uploaded archive; not a live Git checkout)

## Changes completed in this archive

### Scheduler and database

- Added `pending_run_id` so one scheduled occurrence keeps the same logical run ID across backoff retries, while each attempt gets a new attempt ID.
- Fixed Social Publisher scheduling to call the actual `/tasks` API endpoint and persist the next local wall-clock occurrence as an absolute `next_run_at`; invalid schedule timestamps are rejected.
- Updated the desktop poller to use the persisted pending run ID and added isolated identity tests.
- Corrected retry semantics: `max_retries = 3` permits the initial attempt plus three retries.
- Hardened scheduler RPCs with `SECURITY DEFINER`, `search_path = pg_catalog`, fully qualified application tables, and EXECUTE revoked from `PUBLIC`, `anon`, and `authenticated`; only `service_role` is granted EXECUTE.
- Hardened lease ownership, expiry, attempt identity, lease-duration bounds, and empty identity validation.
- Hardened the recurrence helper and made the forward migration idempotently reassert the schema and function permissions.
- Corrected the PostgREST due-task filter so target and lease filters are combined in one `and=(...)` expression.
- Cloudflare cron no longer marks unexecuted desktop actions completed. It performs maintenance and abandoned temporary-media cleanup only.
- Task creation now validates UUIDs, schedule type/time, IANA timezone, supported action type, execution target, and JSON action configuration; the database action constraint is expanded by the forward migration.

### Worker and security

- Model verification now requires the owner `APP_TOKEN`; anonymous health checks remain public but cannot trigger billable provider verification calls.
- Added owner-only Instagram temporary-media ticket, signed-read-URL, and delete endpoints. The Supabase service-role key remains on the Worker and is never sent to the desktop.
- Added strict UUID object-path validation and signed-URL host validation.
- Added a private `jarvis-temp-reels` storage bucket to the forward Supabase migration, with a 200 MiB MP4 limit.
- Added daily cleanup for abandoned temporary Instagram media.

### Windows desktop and publishing

- All `ipcMain.handle` handlers now pass through a trusted-renderer/main-frame origin check. The scheduler's one-time IPC response listener is also checked.
- Added tests for trusted bundled renderer and explicitly allowed local development origins.
- Added encrypted developer-app configuration and OAuth connection flows for YouTube, Instagram Graph API, and TikTok Content Posting API.
- OAuth uses a loopback callback on `http://127.0.0.1:43821/callback`; Google and TikTok use PKCE. Provider secrets and tokens are stored through Electron `safeStorage`; Linux plaintext fallback is rejected.
- Added YouTube and TikTok token refresh handling; expired Meta long-lived tokens require reconnection.
- Instagram publishing now uses Worker-issued one-time Supabase Storage URLs instead of a fake example CDN URL or exposing a service-role key.
- TikTok direct upload now uses bounded chunks; YouTube and TikTok local video sizes are bounded to avoid unbounded memory use.
- Removed the renderer's raw OAuth-token injection IPC in favor of first-party OAuth connection.
- Fixed the Scheduler UI to use the real `/tasks` API, submit absolute local-time run dates and valid UUIDs, expose only supported action/target choices, and never report an offline localStorage-only task as persisted. Added application-launch and browser-open input fields.

### Build and release workflow

- Root `pnpm test` now includes UI, desktop helper/compiled-module, and Worker test suites.
- Desktop tests build the desktop TypeScript output before running compiled-module tests.
- CI uses frozen lockfile installs and runs the relevant test/build stages.
- pnpm build-script allowlist permits only `electron`, `esbuild`, and `workerd`; other build scripts remain blocked/ignored.
- Documentation now explicitly states that this archive is Windows-first and contains no Android app source or APK.

## Verification performed in this archive environment

| Check | Result |
|---|---:|
| UI tests | 90 passed, 0 failed |
| Worker tests | 88 passed, 0 failed |
| Desktop IPC-origin + scheduler-identity + external-URL helper tests | 9 passed, 0 failed |
| **Total executed tests** | ~~187 passed~~ — superseded, see correction below |
| JavaScript syntax checks | Passed |
| TypeScript/TSX syntax transpilation | Passed |
| `package.json` JSON parsing | Passed |
| GitHub Actions YAML parsing | Passed |

## Not claimed as verified

This environment had no installed workspace dependencies and no network access to the package registry. Therefore the following could not be executed here:

- Full `pnpm typecheck` with the repository's actual dependency graph.
- Next.js production build, Electron compiled-module test suite, or Windows NSIS installer build.
- Windows installed-app, microphone, wake-word, PowerShell, GPU, FFmpeg, and hardware acceptance.
- Applying the SQL migration to the live Supabase project or verifying live PostgreSQL function privileges.
- Deploying the updated Worker to Cloudflare or testing it with the live Supabase Storage bucket.
- Live Google, Meta, TikTok, Gmail, WhatsApp, Gemini, or fal.ai authorization and provider calls.

A green unit suite is not proof of live OAuth approval, platform publishing access, production deployment, or Windows hardware compatibility.

## Owner-side activation still required

1. Review and apply `supabase/migrations/20261107170000_scheduler_hardening.sql` to the intended Supabase project. It adds `pending_run_id`, hardens the scheduler RPCs, and creates/locks down the private temporary Instagram bucket.
2. Deploy the updated Worker from `services/worker/wrangler.toml` with the existing owner secrets and correct Supabase bindings.
3. On Windows, run `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, and `pnpm --filter @jarvis/desktop dist:win`; inspect the generated installer and run the physical-device acceptance checklist.
4. In Video Studio → Social Publisher, enter each developer App ID/Client ID and secret, save, and connect the accounts. Provider developer-app approval, business-account eligibility, scopes, and redirect URI acceptance remain controlled by Google, Meta, and TikTok.
5. Install FFmpeg if local video rendering is required. Add an Authenticode certificate only if a signed Windows installer is required.

**Android:** no Android source project, Gradle wrapper, or APK exists in this uploaded archive. Android app development remains a separate deliverable; the existing Worker pairing APIs do not constitute an installable Android app.


## Correction (wake-engine review pass)

The earlier "187 passed" figure only ran part of the desktop suite (the `.mjs` desktop tests and two Instagram tests were not run or were stale). Measured after this pass, with `pnpm install` done and the desktop code compiled:

| Suite | Result |
|---|---|
| UI (`apps/ui/tests`) | 97 / 97 |
| Desktop (`apps/desktop/tests`, `.cjs` + `.mjs`) | 76 / 76 |
| Worker (`services/worker/tests`) | 92 / 92 |
| Wake gate (Python, `scripts/wake-engine`) | 7 / 7 |

Fixed in this pass: installer never downloaded the model (now does, then self-tests); a dead wake engine was shown as listening (now surfaced, auto-restarted with backoff); the sensitivity slider could push the threshold to 0.1 (now floored at 0.45 and requires two consecutive frames); one-breath commands were talked over and used browser speech recognition in Electron (now records immediately with pre-roll and uses backend STT); Instagram tests updated to the Worker upload-ticket flow; `/models/verify` and `/health?check_models=true` now require the owner token and are rate limited.
