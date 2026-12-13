# Final Acceptance Checklist (owner / client PC)

Do these in order. Stop and report at the first failure. Use a dedicated test mailbox and a secondary SIM. Never paste secrets into chat or reports.

## 0. Before anything else
1. Review the diff of services/worker (see DEEP_AUDIT_REPAIR_REPORT.md), then run `pnpm install --frozen-lockfile && pnpm typecheck && pnpm test` in CI. UI and desktop suites were not rerun after the Worker change.
2. Deploy the Worker (`wrangler deploy`). **Until then, paired-token vulnerabilities F1 and F2 remain live on the deployed account.**
3. Decide how migrations are applied (F8). If using Supabase CLI, resolve the three duplicate 20261019 prefixes before first apply. Apply only to intended project, after backup.

## 1. Backend
4. Run `node scripts/doctor.mjs` with real .dev.vars/env. All mandatory checks pass.
5. Run `node scripts/supabase-memory-preflight.mjs`. Confirm owner ID.
6. Run `node scripts/release-acceptance.mjs` against staging. An unauthenticated protected call returns 401.

## 2. Windows host
7. Build installer on Windows CI. It is unsigned unless signing is configured; expect SmartScreen warning.
8. Clean install, launch, tray hide/show, single-instance lock, upgrade, uninstall and reinstall. Confirm settings and browser profile survive upgrade.
9. Microphone: push-to-talk (Alt+M / Ctrl+Space; confirm current code), interrupt speech, unplug mic.
10. Wake word: install Python sidecar/model; test minimized; verify near-miss and custom phrase; kill sidecar and confirm restart; quit app and confirm sidecar exits.
11. Windows tools: run each tool once. Confirm delete/move/close ask for confirmation and BLOCKED actions refuse.

## 3. Integrations (owner-approved test accounts only)
12. Gmail: connect, read, prepare send to yourself, confirm it. Schedule email and confirm it only runs if approved. Edit body and confirm approval is lost.
13. WhatsApp (secondary SIM): QR pair, send one message to yourself. Test 30/day cap with a low test value if available. whatsapp-web.js is unofficial and carries ban risk.
14. YouTube playback: search and play; confirm state is reported truthfully.
15. FFmpeg: render short timeline; inspect output with ffprobe (streams, duration, aspect). Test hardware encoder if available.
16. fal.ai: one low-cost paid job only after reading estimate prompt.
17. Publishing: private test uploads only. Unaudited TikTok/YouTube apps are restricted by providers.

## 4. Disclose to client
Not fully offline (only idle wake detection is local). Unofficial WhatsApp automation. Unsigned installer. No Android app. Budget limits are application-side estimates, not provider guarantees. Conversation summaries are deleted after 30 days by cron; confirm intended.
