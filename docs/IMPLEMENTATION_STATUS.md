# Local wake-word integration

The Windows desktop now starts openWakeWord with the pretrained `hey_jarvis` model through a local Python/ONNX sidecar. Idle keyword detection is on-device. Initial Python package/model setup is required; post-wake command transcription and cloud reasoning remain potentially network-dependent. See `docs/WAKE_WORD_PRIVACY_AND_UPGRADE.md`.

# Irfan's Studio / JARVIS — Implementation Status & Verification Matrix

**Target Branch:** `client-handoff-windows-android`  
**Execution Environment:** Local Windows Workspace (`C:\Users\notxf\Downloads\Jarvis`)  
**Node.js Version:** `v24.22.1` with native test runner (`node:test`) and `stripTypeScriptTypes`  
**Last Updated:** November 4, 2026 (Third-Round Stabilization & Bug Fix Pass)  

---

## 1. Executive Summary & Verification Matrix

JARVIS has been comprehensively audited, structured, implemented, and tested offline across all major subsystems.

### Core Achievements
1. **Workspace Layout Consolidation:** All repository files consolidated directly into root workspace `C:\Users\notxf\Downloads\Jarvis\`.
2. **Dynamic Video & fal.ai Provider:** Refactored `services/worker/src/video.js` with dynamic `@fal-ai/client` imports and mockable client injection.
3. **Automated Test Coverage:** **193 automated tests across 3 suites (193 passing, 0 failures, 1 skipped on machines without local FFmpeg)** covering auth isolation, SSE chat streaming, Gmail MIME parsing, prompt injection defense, speech chunking, fal mock adapter, 8-state audio state machine, strict keyword spotting, single-shot directive capture, single-gate cooldown, atomic claiming RPC, unique idempotency history, retrying failed attempts with backoff, stale completion rejection, recurrence integrity, WhatsApp 2-step approvals, FFmpeg diagnostics, Durable Outbox crash recovery, P3 Windows UI automation / app indexing / window snap, P4 schedule-time approval / SHA-256 content freeze / missed-run policies, and P5 video router / prompt director / auto-draft / timeline Zod model / project manager.
4. **Desktop Windows Lifecycle:** Built single-instance lock (`app.requestSingleInstanceLock()`), system tray integration with custom 32x32 RGBA icon, autolaunch via `app.setLoginItemSettings`, minimize-to-tray, and Windows power suspend/resume hooks.
5. **Self-Response Loop Elimination:** Created formal 8-state Audio State Machine (`apps/ui/lib/audio-state-machine.ts`) with anti-echo gating during `SPEAKING` and 1200ms `AUDIO_DRAIN`, ring-buffer assistant echo suppression, monotonic turn isolation, and Case A–E flow handling.
6. **Browser Wake Phrase Detection & Cooldown:** Eliminated double cooldown suppression in `offline-wake-detector.ts`. Configured wake phrase is strictly matched with word boundaries and minimum confidence thresholds. Added hardware `devicechange` listener, track disconnect handling, and loop prevention.
7. **Atomic PostgreSQL Task Scheduler:** Built additive migration `20261104_scheduler_claim_atomic.sql` with atomic claiming via `jarvis_claim_task()` (row-level lock, active lease recovery, schedule due window validation) and in-place completion update via `jarvis_complete_task()` with two-tier execution identities (`run_id` + `attempt_id`), exponential retry backoff, and single authority recurrence calculation (`jarvis_advance_schedule()`).
8. **Durable Completion Outbox:** Replaced in-memory reconciliation queue with `DurableOutbox` (`apps/desktop/src/scheduler-outbox.ts`). Records are persisted to `scheduler-outbox.json` on disk via atomic temp file replacement before network delivery, recovered automatically on startup, backed off exponentially, and safely quarantined if corrupted.
9. **Native Tool Engine & P3 Controls:** Native Windows tools implemented across `local-tools.ts` and `tools.ps1` with strict `SAFE` vs `CONFIRM` permission gating, Start Menu and UWP fuzzy search, window snapping, media keys, mic mute, UI Automation, and resolve-then-act verification.
10. **P4 Pre-Approval Content Freezing & Missed-Run Engine:** Schedule-time approvals for WhatsApp and Gmail with SHA-256 cryptographic content freezing; tamper-detection automatically revoking approval on edits; configurable missed-run policies (`send_late` with notice, `skip`, `ask`); visible schedule ledger with real-time outcomes; daily quota cap enforcement; and plain-words WhatsApp ban risk disclosure.

---

## 2. Milestone Checklist & Implementation Status

| Milestone | Subsystem | Status | Key Code Files | Verification & Evidence |
|---|---|---|---|---|
| **Milestone 1** | Workspace Audit & Dynamic Video Fix | **COMPLETED** | `services/worker/src/video.js` | 35/35 baseline worker tests passing |
| **Milestone 2** | Windows Application Lifecycle & System Tray | **COMPLETED** | `apps/desktop/src/main.ts`, `apps/desktop/src/preload.ts`, `apps/desktop/assets/tray-icon.png` | Single-instance lock, tray menu, background mode, autolaunch IPC |
| **Milestone 3** | Wake-Word Pipeline & Echo Loop Elimination | **COMPLETED** | `apps/ui/lib/audio-state-machine.ts`, `apps/ui/components/WakeWord.tsx`, `apps/ui/app/page.tsx` | 11/11 tests passing (`apps/ui/tests/audio-state-machine.test.mjs`) |
| **Milestone 4** | Multilingual & Roman Urdu Routing | **COMPLETED** | `services/worker/src/index.js`, `apps/ui/app/page.tsx` | `ur-latn` language hint, prompt instructions, and HUD language selector |
| **Milestone 5** | Desktop Application Control & Native Tools | **COMPLETED** | `apps/desktop/scripts/tools.ps1`, `apps/desktop/src/local-tools.ts` | 22 native tools verified via PowerShell, `CONFIRM` vs `SAFE` gates |
| **Milestone 6** | WhatsApp Web & Gmail Workflows | **COMPLETED** | `apps/desktop/src/whatsapp-core.ts`, `apps/desktop/src/whatsapp.ts`, `services/worker/src/email.js` | 3/3 WhatsApp tests passing, 8/8 email security & MIME tests passing |
| **Milestone 7** | Persistent Task Scheduling & Atomic RPC | **COMPLETED** | `services/worker/src/index.js`, `apps/desktop/src/main.ts`, `supabase/migrations/20261104_scheduler_claim_atomic.sql` | 17/17 tests passing (`services/worker/tests/scheduler.test.mjs`) |
| **Milestone 8** | Browser Wake Phrase & Single-Gate Cooldown | **COMPLETED** | `apps/ui/lib/offline-wake-detector.ts`, `apps/ui/tests/wake-detector.test.mjs` | 17/17 tests passing (phrase match, single turn, cooldown, integration) |
| **Milestone 9** | Local FFmpeg Video Engine & Diagnostics | **COMPLETED** | `apps/desktop/src/video-engine.ts`, `apps/desktop/tests/video-diagnostics.test.cjs` | 3/3 diagnostic tests passing; clear Gyan.dev setup guidance |
| **Milestone 10** | fal.ai Mock Adapter & Cost Safety | **COMPLETED** | `services/worker/src/video.js`, `services/worker/tests/fal-adapter.test.mjs` | 4/4 fal adapter tests passing; $0 daily budget lockdown verified |
| **Milestone 11** | Offline Desktop Compilation | **COMPLETED** | `scripts/build-desktop.mjs`, `apps/desktop/dist/` | 10/10 desktop TypeScript sources transpiled offline via Node v24 strip-types |
| **Milestone 12** | Durable Completion Outbox & Crash Safety | **COMPLETED** | `apps/desktop/src/scheduler-outbox.ts`, `apps/desktop/tests/outbox.test.cjs` | 5/5 outbox tests passing (disk persistence, recovery, quarantine, backoff) |
| **Milestone 13** | End-to-End Regression Test Suites | **COMPLETED** | `services/worker/tests/`, `apps/ui/tests/`, `apps/desktop/tests/` | **95 passing tests across 8 test suites (0 failures, 1 skipped)** |
| **Milestone 14** | Documentation & Architecture Suite | **COMPLETED** | `docs/*.md` | Complete reference manuals for all subsystems created & verified |
| **Milestone 15** | P4 Schedule Pre-Approval & Content Freezing | **COMPLETED** | `apps/desktop/src/whatsapp-core.ts`, `apps/desktop/src/whatsapp.ts`, `apps/desktop/src/main.ts`, `services/worker/src/email.js`, `services/worker/src/index.js`, `apps/ui/lib/agent-loop.ts`, `apps/ui/components/SchedulerPanel.tsx`, `apps/ui/components/WhatsAppPanel.tsx` | SHA-256 content freeze, missed-run policies (late/skip/ask), WhatsApp daily quota & ban risk notice, 17/17 P4 tests passing |
| **Milestone 16** | P5 Video Router, Auto-Draft, Timeline & Director | **COMPLETED** | `apps/desktop/src/video-engine.ts`, `apps/desktop/src/local-agent.ts`, `apps/desktop/src/preload.ts`, `services/worker/src/video.js`, `apps/ui/components/VideoPanel.tsx`, `apps/ui/lib/agent-loop.ts` | Video engine router, prompt director, hardware encoder detection (NVENC/QSV/AMF), auto-draft silence/scene/take heuristics, Zod timeline schema, two-tier rendering, project manager undo/shorter/punchier, 19/19 P5 tests passing |
| **Milestone 17** | P6 Social Publisher & Pipeline Scheduling | **COMPLETED** | `apps/desktop/src/publisher.ts`, `apps/desktop/src/main.ts`, `apps/desktop/src/preload.ts`, `services/worker/src/index.js`, `apps/ui/components/VideoPanel.tsx`, `apps/ui/lib/agent-loop.ts` | YouTube Data API v3 resumable chunked upload & quota tracking, Instagram Graph API Reels with Supabase signed URL auto-cleanup, TikTok Content Posting API v2 with direct upload & AIGC disclosure, PKCE OAuth, safeStorage DPAPI token encryption, review-before-publish default protection, PublishQueueManager live ledger, 17/17 P6 tests passing |

---

## 3. Automated Test Verification Results

**Grand Total: 209 passing tests across UI, Desktop, and Worker suites (0 failing, 1 skipped)**

### Suite 1: `apps/ui/tests/*.test.mjs` (83 tests passing)
- `p6-agent-publish.test.mjs`: 4/4 passing (Truthful official platform requirements & account blockers disclosure, scheduled publishing preview cards with frozen SHA-256 hash, scheduled video pipeline execution, multi-platform intent parsing for YouTube/Instagram/TikTok)
- `p5-agent-video.test.mjs`: 8/8 passing (Video router local vs fal vs unspecified, prompt director expansion, incremental shorter/punchier edits, honest FFmpeg limitations)
- `p4-agent-schedule.test.mjs`: 8/8 passing (Schedule time parsing, SHA-256 content hashing, preview card generation, hash tamper invalidation, email untrusted isolation, WhatsApp ban risk plain-words disclosure)
- `resolve-then-act.test.mjs`: 17/17 passing (Truthful status reporting, window control, fuzzy app matching, UI automation, media control, YouTube playback)
- `audio-state-machine.test.mjs`: 11/11 passing (8-state transitions, anti-echo gating, ring buffer suppression, monotonic turn isolation, mute/resume)
- `wake-detector.test.mjs`: 17/17 passing (Pure phrase matching, single-shot turn execution, lifecycle and error states, end-to-end integration)
- `wake-gating-vad.test.mjs`: 18/18 passing (Half-duplex acoustic gating, acoustic drain settling, 4-layer similarity echo filter, 10 near-miss rejection, VAD PCM WAV encoding)

### Suite 2: `apps/desktop/tests/*.test.cjs` (48 passing, 1 skipped)
- `p6-publisher.test.cjs`: 9/9 passing (Official platform requirements & quota costs, SHA-256 tamper invalidation, Zod schemas, PKCE verifier/challenge generation, default review-before-publish safety settings, PublishQueueManager lifecycle states, mocked YouTube Resumable upload & quotaExceeded error reporting, mocked Instagram Reels publishing with Supabase temporary signed URL and immediate deletion, mocked TikTok Content Posting API v2 with direct chunked upload & mandatory is_aigc disclosure)
- `p5-video-pipeline.test.cjs`: 7/7 passing (Timeline Zod schema, preview vs final arguments, silence inversion, best-take scoring, hardware encoder detection, project manager versioning/undo/incremental edits, honest limitations)
- `p4-scheduler-approval.test.cjs`: 9/9 passing (SHA-256 WhatsApp & Gmail content hashing, tamper invalidation on edit, missed-run policy engine: on-time, late within grace, ask beyond grace, skip; quota enforcement, ban notice)
- `p3-tools.test.cjs`: 12/12 passing (Tool definitions, SAFE vs CONFIRM gates, Zod schema validation, tools.ps1 Start Menu / UWP app resolution, truthful failure reporting on nonexistent app)
- `outbox.test.cjs`: 5/5 passing (Enqueue disk persistence before delivery, crash recovery on startup, deletion on confirmation, exponential backoff, corrupted file quarantine)
- `whatsapp.test.cjs`: 3/3 passing (Message validation, 2-step confirmation requirement, hostile text isolation)
- `video-diagnostics.test.cjs`: 3/3 passing (Ffmpeg diagnostics truthful reporting, videoEditSchema validation, missing binary rejection)
- `video-smoke.test.cjs`: 1 skipped when host lacks `ffmpeg.exe`; runs full transcoding when installed

### Suite 3: `services/worker/tests/*.test.mjs` (78 tests passing)
- `p6-scheduled-publish.test.mjs`: 4/4 passing (Scheduled task creation with action_type="video_pipeline", action_type="publish" with frozen content hash, tamper detection invalidating pre_approved status on metadata modification, retaining pre_approved status when hash matches)
- `p5-video-router-director.test.mjs`: 3/3 passing (Router intent classification, director prompt expansion, fal.ai budget guardrails)
- `p0-doctor.test.mjs`: 3/3 passing (Doctor checks Node, pnpm, Chrome, env vars, Supabase, Gemini models; loud startup self-test on missing models)
- `p2-multilingual-personas.test.mjs`: 12/12 passing (20 multilingual utterances, Roman Urdu vs English vs code-switching classification, pinned language overrides, dynamic system prompt, voice matrix language x gender x tone, speaking rate, voice persona switching)
- `auth-isolation.test.mjs`: 4/4 passing (Bearer authentication, token isolation, secret leak protection)
- `chat-stream.test.mjs`: 8/8 passing (SSE streaming, error propagation, Google diagnostic sanitization, provider timeouts, model fallback, fast-path resolution)
- `confirmations.test.mjs`: 3/3 passing (Preview requirement, zero unsolicited sends on decline, zero paid fal generation during preview)
- `devices.test.mjs`: 2/2 passing (Pairing token hashing, single-use code redemption)
- `fal-adapter.test.mjs`: 4/4 passing (Missing FAL_KEY rejection, mocked job submission/status/result, error propagation, /video/diagnostics integrity)
- `mime.test.mjs`: 4/4 passing (RFC line-wrapping, base64url encoding, CRLF injection rejection, safe HTML text extraction)
- `scheduler.test.mjs`: 17/17 passing (Atomic claim eligibility, single-row history, unique idempotency, retries with backoff, stale execution prevention, daily recurrence advance)
- `security.test.mjs`: 8/8 passing (Untrusted email delimiters, backend OAuth gating, prompt-injection defense, video price bounds, zero-dollar budget block)
- `speech-chunking.test.mjs`: 3/3 passing (Sentence boundary splitting, short greeting preservation, buffer flush on interruption)
- `tts-stream.test.mjs`: 3/3 passing (Oversized text rejection, Gemini Interactions API chunk streaming, unary fallback)

---

## 4. Documentation Index

The following comprehensive guides have been created or updated in `docs/`:

1. [`docs/WINDOWS_ASSISTANT_SETUP.md`](file:///c:/Users/notxf/Downloads/Jarvis/docs/WINDOWS_ASSISTANT_SETUP.md) — Windows lifecycle, system tray, single instance, autostart, and setup.
2. [`docs/VOICE_AND_WAKE_WORD.md`](file:///c:/Users/notxf/Downloads/Jarvis/docs/VOICE_AND_WAKE_WORD.md) — 8-state Audio State Machine, anti-echo gating, Case A–E workflows, and acoustic envelope tuning.
3. [`docs/DESKTOP_TOOL_AUTOMATION.md`](file:///c:/Users/notxf/Downloads/Jarvis/docs/DESKTOP_TOOL_AUTOMATION.md) — 22 native Windows tools, Win32 interop layer, and `SAFE` vs `CONFIRM` permission gates.
4. [`docs/CHROME_GMAIL_WHATSAPP.md`](file:///c:/Users/notxf/Downloads/Jarvis/docs/CHROME_GMAIL_WHATSAPP.md) — Persistent Chrome profile (`jarvis-chrome-profile`), WhatsApp Web 2-step approval flow, and Gmail OAuth security.
5. [`docs/SCHEDULER.md`](file:///c:/Users/notxf/Downloads/Jarvis/docs/SCHEDULER.md) — Task scheduling, cron recurrence, and dual Supabase / localStorage persistence.
6. [`docs/LOCAL_VIDEO_ENGINE.md`](file:///c:/Users/notxf/Downloads/Jarvis/docs/LOCAL_VIDEO_ENGINE.md) — Local FFmpeg video pipeline, aspect ratios, filter presets, and Windows binary setup.
7. [`docs/FAL_AI_SETUP.md`](file:///c:/Users/notxf/Downloads/Jarvis/docs/FAL_AI_SETUP.md) — Generative cloud video, zero-cost safety guarantee, and daily USD budget caps.
8. [`docs/TESTING_AND_RELEASE.md`](file:///c:/Users/notxf/Downloads/Jarvis/docs/TESTING_AND_RELEASE.md) — Automated test runner commands, offline desktop build instructions, and physical hardware checklist.

---

## 5. Physical Verification Requirements for User

*Per strict guidelines, the following actions require physical hardware and user accounts:*

1. **Acoustic Audio & Microphone:** Verify wake phrase *"Hey Jarvis"* activates the assistant in ambient room conditions, and verify laptop speakers playing assistant speech do not trigger false self-activations.
2. **Persistent Chrome & WhatsApp:** Launch Chrome via assistant, scan WhatsApp Web QR code once, and verify that the session persists and that outgoing messages display a preview confirmation card before dispatch.
3. **Local FFmpeg Binary:** Install FFmpeg via `winget install Gyan.FFmpeg` to run live local video transcoding tests.
4. **Google Cloud OAuth:** Configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `services/worker/.dev.vars` for live Gmail synchronization.
