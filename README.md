# Irfan's Studio — JARVIS (Windows 10/11 Desktop AI Assistant)

**Irfan's Studio — JARVIS** is a local-first Windows 10/11 desktop AI assistant combining an Electron native shell, a Next.js 15 HUD, local openWakeWord wake-phrase detection (`"Hey Jarvis"`), native Windows PowerShell automation, managed browser/CDP control, optional local FFmpeg video editing, and a Cloudflare Worker backend powered by Google Gemini and Supabase.

> **Architecture & Privacy Model:** JARVIS is a **single-owner personal assistant**. Paired mobile devices authenticate to the Worker as devices of the same owner. Memory and summary tables in Supabase are locked down to `service_role` only (zero `anon`/`authenticated` table or RPC access), scoped by `owner_id`, and raw conversations or sensitive secrets (passwords, API keys, tokens, OTPs, financial credentials) are never persisted as long-term memory.

---

> **Release scope:** This release is Windows-first (Windows 10/11 x64, optimized for 8 GB RAM systems with no Docker requirement). Android pairing/relay backend APIs exist, but there is no Android app project or APK in this archive.

## 1. Prerequisites (Windows 10/11 64-bit)

1. **Node.js**: Version 22.x or 24.x LTS (x64).
2. **pnpm**: Version 10.x (`npm install -g pnpm@10`).
3. **Browser**: Google Chrome or Microsoft Edge (used for browser automation and WhatsApp Web).
4. **Google AI Studio Key**: API key from [Google AI Studio](https://aistudio.google.com/).
5. **Supabase Project**: Configured project URL (default configured project: `https://iqqszfuyyhagdovfzzqd.supabase.co`) and private `SUPABASE_SERVICE_ROLE_KEY`.
6. **Optional — FFmpeg & FFprobe**: For free local video rendering (`winget install Gyan.FFmpeg` or `.\scripts\setup-ffmpeg.ps1 -Install`).
7. **Optional — Python 3.10–3.12**: For offline local openWakeWord (`"Hey Jarvis"`) engine (`.\scripts\wake-engine\install-wake-engine.ps1`).

## 2. Environment Variables & Local `.dev.vars` Setup

Copy `.env.example` to `services/worker/.dev.vars`:
```powershell
Copy-Item .env.example services\worker\.dev.vars
```

### Mandatory variables (`services/worker/.dev.vars`)
- `APP_TOKEN`: Secure random token (minimum 32 characters). Enter this same token in JARVIS Desktop **Settings** so the desktop shell authenticates to the Worker.
- `GEMINI_API_KEY`: Your key from Google AI Studio.
- `SUPABASE_URL`: Your Supabase HTTPS project URL (e.g. `https://iqqszfuyyhagdovfzzqd.supabase.co`).
- `SUPABASE_SERVICE_ROLE_KEY`: Private Supabase service-role secret (never placed in UI/frontend).
- `JARVIS_OWNER_ID`: **Mandatory** (unless `JARVIS_MEMORY_DISABLED=true`) canonical single-owner ID matching the database `owner_id` / `jarvis.canonical_owner_id`. Silent fallback to `owner` is disabled.

### Optional variables
- `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_EMBED_MODEL`, `GEMINI_STT_MODEL`, `GEMINI_TTS_MODEL`: Model overrides (single authoritative defaults live in `services/worker/src/model-config.js`: Chat `gemini-3.6-flash` / fallback `gemini-3.5-flash-lite`, Embeddings `gemini-embedding-001` [768d, never obsolete `text-embedding-004`], STT `gemini-3.1-flash-lite`, TTS `gemini-3.8-flash-tts`). `.env.example` sets verified Google AI Studio `gemini-2.5-flash` / `gemini-embedding-001` overrides.
- `JARVIS_MEMORY_DISABLED`: Optional `true` to intentionally disable memory persistence while keeping chat active.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OAUTH_ENCRYPTION_KEY`: For Gmail OAuth integration.
- `FAL_KEY`: Optional paid fal.ai generative video engine (always requires explicit cost approval).
- `YOUTUBE_API_KEY`: Optional YouTube Data API v3 key.
- `JARVIS_BROWSER_CDP_URL`: Optional explicit Chrome/Edge CDP endpoint (e.g. `http://127.0.0.1:9222`).

Never commit `.env`, `.dev.vars`, API keys, OAuth tokens, or signing certificates.

## 3. Preflight Health Check (`pnpm doctor`)

Run the diagnostic check before startup:
```powershell
node scripts/doctor.mjs
```
`doctor.mjs` uses the exact same model resolution as the Worker (`model-config.js`), transmits `GEMINI_API_KEY` exclusively via the `x-goog-api-key` header (never in URLs), never prints secret values (strictly `PRESENT`, `MISSING`, or `INVALID`), performs real operation probes (Chat, 768-dim Embeddings, STT, TTS with explicit fallback reporting), and runs a read-only Supabase memory schema readiness check:
- **`READY` (exit 0)**: All mandatory checks (including hardened memory tables/RLS/indexes/RPCs) and optional checks passed.
- **`READY WITH OPTIONAL WARNINGS` (exit 0)**: All mandatory checks passed; optional integrations or degraded fallback/memory-disabled warnings exist.
- **`BLOCKED` (exit 1)**: Mandatory secrets, live model operations, or hardened Supabase memory schema checks failed.

## 4. Supabase Setup & Safe Migration Sequence

> **CRITICAL:** If preflight returns **`BLOCKED`** or **`INCONCLUSIVE`**, **DO NOT APPLY** any migration.

Never apply migrations directly to production without backing up first. Follow this exact 8-step sequence:
1. **Back up** the production Supabase database.
2. **Run the read-only preflight script** (full paginated inspection of both `memories` and `conversation_summaries`):
   ```powershell
   node scripts/supabase-memory-preflight.mjs
   ```
3. **Confirm preflight verdict is `SAFE TO APPLY`** (`BLOCKED` or `INCONCLUSIVE` = **DO NOT APPLY**).
4. **Record the exact required canonical `JARVIS_OWNER_ID`** printed by preflight.
5. **Configure `JARVIS_OWNER_ID`** identically in Cloudflare Worker secrets and local `services/worker/.dev.vars`.
6. **Obtain owner approval and apply migrations** in `supabase/migrations/` in exact chronological order:
   - `20261114000000_irfan_memories_and_summaries.sql` *(strictly `service_role`-only from first execution; zero `authenticated` exposure window)*
   - `20261118000000_memory_privacy_ownership_hardening.sql` *(set `SET LOCAL jarvis.canonical_owner_id = '<exact-JARVIS_OWNER_ID>';` inside the same migration transaction)*
7. **Run `node scripts/doctor.mjs`** to verify schema, canonical owner consistency, RLS, indexes, atomic RPC signatures (`match_irfan_memories`, `jarvis_upsert_memory`), and Gemini models.
8. **Verify memory CRUD and chat memory isolation** against the Worker (`/memories/status`, `/memories`, and `/chat`).

> **No Unsafe Fallback:** The Worker never silently defaults `JARVIS_OWNER_ID` to `'owner'`, never returns silent empty `[]` on `OWNER_MISMATCH`, and never falls back to non-atomic `GET + POST` writes when `jarvis_upsert_memory` is missing (`RPC_MISSING`).

## 5. Local Development & Startup

### Quick Launch (recommended on Windows)
```powershell
powershell -ExecutionPolicy Bypass -File .\start-jarvis.ps1
```
Or run directly via `pnpm.cmd`:
```powershell
& "$env:APPDATA\npm\pnpm.cmd" install
& "$env:APPDATA\npm\pnpm.cmd" dev
```
This starts the local Cloudflare Worker (`http://127.0.0.1:8787`), Next.js UI (`http://127.0.0.1:3001`), and Electron desktop app together.

### Verification Commands
```powershell
& "$env:APPDATA\npm\pnpm.cmd" typecheck
& "$env:APPDATA\npm\pnpm.cmd" build
& "$env:APPDATA\npm\pnpm.cmd" test
node scripts/doctor.mjs
```

## 6. Local Wake-Word Engine & Microphone Setup

JARVIS uses openWakeWord locally for idle `"Hey Jarvis"` detection. Install the Python 3.10–3.12 runtime and ONNX model once:
```powershell
Set-ExecutionPolicy -Scope Process Bypass -Force
.\scripts\wake-engine\install-wake-engine.ps1
```
- Grant Windows microphone permission (**Settings → Privacy & security → Microphone**).
- Select your input device in the JARVIS Wake panel or use Push-to-Talk (`Alt+M` / `Ctrl+Space`).
- Browser SpeechRecognition fallback is a post-wake/browser aid and is **not** equivalent to verified offline openWakeWord detection.
- See [`docs/WAKE_WORD_PRIVACY_AND_UPGRADE.md`](docs/WAKE_WORD_PRIVACY_AND_UPGRADE.md).

## 7. Browser Automation (CDP vs Managed Profile)

- **JARVIS-managed persistent profile (default):** Launches Chrome/Edge with an isolated profile under `%APPDATA%\@jarvis\desktop\jarvis-chrome-profile` so Gmail and WhatsApp Web logins persist without touching your normal Chrome profile.
- **Explicit CDP attachment:** To attach to an existing Chrome/Edge window, launch it explicitly with `--remote-debugging-port=9222` (bound strictly to `127.0.0.1`, never exposed to LAN/untrusted networks).
- **Ordinary Chrome window without debugging:** Cannot be attached externally by Puppeteer/CDP; JARVIS transparently reports this and uses its managed persistent profile.

## 8. Gmail, WhatsApp & FFmpeg Setup

- **Gmail:** Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `OAUTH_ENCRYPTION_KEY` in the Worker, then click **Connect Gmail** in the Email tab. Outbound emails always show a preview and require confirmation.
- **WhatsApp Web:** Open the WhatsApp tab and scan the QR code in the JARVIS-managed browser session. Outbound messages always require explicit user confirmation and respect daily rate limits.
- **FFmpeg verification & test render:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-ffmpeg.ps1 -TestRender
  ```

## 9. Windows Installer, Backup & Upgrades

Build and verify the Windows x64 NSIS installer:
```powershell
& "$env:APPDATA\npm\pnpm.cmd" --filter @jarvis/ui build
& "$env:APPDATA\npm\pnpm.cmd" --filter @jarvis/desktop dist:win
node apps/desktop/scripts/verify-package.cjs
```
Output: `apps/desktop/release/JARVIS Setup 0.1.0.exe`.
- **Backup & Upgrades:** User data (`%APPDATA%\@jarvis\desktop\`, encrypted DPAPI tokens, persistent browser profile, scheduled task outbox) is preserved across upgrades and uninstall (`deleteAppDataOnUninstall: false`). Back up `%APPDATA%\@jarvis\desktop\` before major changes.
- **Code Signing Notice:** Local builds without a real Authenticode certificate are **unsigned**. To sign for Windows SmartScreen, supply `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` in `.github/workflows/signed-release.yml` or configure Azure Trusted Signing.

## 10. Cloudflare Worker Deployment

Deploy only when authorized:
```powershell
cd services/worker
npx wrangler@4 deploy
```

## 11. Troubleshooting

- **PowerShell blocks `pnpm.ps1`:** Use `& "$env:APPDATA\npm\pnpm.cmd"` or `.\start-jarvis.ps1`.
- **401 Unauthorized in UI:** Open JARVIS **Settings** and ensure the configured token matches `APP_TOKEN` in `services/worker/.dev.vars`.
- **Doctor reports `BLOCKED`:** Check the exact `[MANDATORY]` variable or failed probe printed by `node scripts/doctor.mjs`.
- **Wake engine missing Python/models:** Re-run `.\scripts\wake-engine\install-wake-engine.ps1` with Python 3.10–3.12 installed.
- **FFmpeg not detected:** Run `.\scripts\setup-ffmpeg.ps1 -Install` and restart your terminal.

> **Final code audit:** See [`docs/FINAL_CODE_AUDIT_DECEMBER_12.md`](docs/FINAL_CODE_AUDIT_DECEMBER_12.md) for the latest code-level correction, executed test results, client requirement map, and remaining Windows/account acceptance steps.
