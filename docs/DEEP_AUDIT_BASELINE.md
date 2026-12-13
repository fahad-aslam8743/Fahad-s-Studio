# Deep Audit — Baseline (Irfan's Studio — JARVIS)

**Audit environment:** Linux (Ubuntu 24), Node v22.23.5, pnpm 10.18.0, Python 3.12.3, FFmpeg 6.1.1. Container clock 2026-12-13 20:37–20:41 UTC.
**Not Windows.** Nothing in this document is a Windows, hardware, installer or live-account result.

## Source identity
- Archive: `Fahad-s-Studio-32477c65c9daf6db48bfa2a0335b8e61e375e29c.zip`. The commit ID comes from the archive folder name only. **The archive has no .git metadata, so commit and branch could not be verified.**
- `docs/FEATURE_STATUS.md` names branch `client-handoff-windows-android`, while audit brief says `main`. Reconcile before release.
- Monorepo: `apps/desktop` (Electron), `apps/ui` (Next.js HUD), `services/worker` (Cloudflare Worker, plain JS), `packages/shared`, `supabase/migrations` (8 files), `scripts/` (doctor, release-acceptance, wake-engine). About 33k lines of source.

## Honest scope of this pass
| Area | Depth this pass |
|---|---|
| Worker auth, owner/paired scope, email routes, task routes, body limits | **Deep** (read, exploited, fixed, regression-tested) |
| Supabase migrations: RLS, grants, search_path | **Static grep review** of all 8 files; no live DB |
| Electron webPreferences, navigation/window-open handlers, CDP binding | **Spot check** |
| Everything else (voice/wake, 22 Windows tools, video engine, publisher OAuth, WhatsApp, memory, personas, HUD/a11y, installer) | **Test-suite results and docs only. Source was not independently reviewed line by line in this pass.** |

The requirement matrix in `CLIENT_REQUIREMENTS_TRACEABILITY.md` never marks an unreviewed area VERIFIED.

## Commands actually run
| # | Command | Result |
|---|---|---|
| 1 | `pnpm install --frozen-lockfile` | exit 0, 609 packages, 19.8 s |
| 2 | `pnpm typecheck` | exit 0. Covers desktop, UI and shared. Worker is plain JS and has no typecheck script. |
| 3 | `pnpm test` (root; includes UI production build and desktop TS build) | exit 0. UI **123/123**, desktop **89/89**, Worker **119/119**, 0 skipped |
| 4 | `node scripts/doctor.mjs` (no secrets set) | exit 1, BLOCKED (5 mandatory checks failed). Correct behavior without secrets. FFmpeg and FFprobe detected. |
| 5 | Worker new regression tests against unpatched code | **8/8 fail**, reproducing defects (see FINDINGS) |
| 6 | Worker full suite after fixes | **127/127 pass** |

## NOT RUN / BLOCKED
Windows installer build and verification. Desktop electron-builder packaging. scripts/release-acceptance.mjs (needs owner endpoints and secrets). Live Gmail, WhatsApp, YouTube, Instagram, TikTok and fal.ai tests. Microphone, wake word and TTS on hardware. DPAPI. Tray and upgrade tests. FFmpeg render and FFprobe verification of real output. Supabase migration application.

## Documentation contradictions found
1. FEATURE_STATUS.md claimed Win32 hardware verification and COMPLETE AND VERIFIED for hardware-dependent rows. Unsupported by archive evidence; archive was produced on Linux.
2. FEATURE_STATUS.md said full desktop compiled-module tests remained unverified; they passed in this pass (89/89).
3. devices.js hard-coded a deployment URL; index.js hard-coded two Vercel preview origins.
4. Three migrations share version prefix 20261019 (see FINDINGS F8).
