# JARVIS — Full Manual QA Verification Checklist

This document is the complete, requirement-by-requirement manual QA checklist for JARVIS on Windows 10/11. Every feature implemented across Phases P0 through P8 is covered with exact verification steps, expected results, and Pass/Fail verification check-boxes.

---

## Pre-Flight & Core Tooling (P0)

### 1. Build & Compilation Integrity
- [ ] **PASS** / [ ] **FAIL** — `pnpm build` triggers real TypeScript compiler (`tsc`) on `apps/desktop` and Next.js static export on `apps/ui`.
- [ ] **PASS** / [ ] **FAIL** — Intentional type errors cause `pnpm build` to fail immediately and report compiler errors.
- [ ] **PASS** / [ ] **FAIL** — `dist/` is removed from git tracking and listed in `.gitignore`.
- [ ] **PASS** / [ ] **FAIL** — `video-engine.ts` incorporates the newest timeline model logic merged from previous artifacts.

### 2. Cleanup & Brand Alignment
- [ ] **PASS** / [ ] **FAIL** — Android folders (`apps/android`, workflows) and legacy Fastify service (`services/api`) are deleted.
- [ ] **PASS** / [ ] **FAIL** — App ID is `com.jarvis.desktop`, product name is `JARVIS`, package names use `@jarvis/*`.
- [ ] **PASS** / [ ] **FAIL** — README accurately reflects current verified capabilities.

### 3. Model IDs & Diagnostics
- [ ] **PASS** / [ ] **FAIL** — Model IDs for chat, STT, TTS, and embeddings are read strictly from configuration (`.dev.vars`).
- [ ] **PASS** / [ ] **FAIL** — Startup self-test validates all 4 Gemini model IDs and fails loudly with clear provider error messages if an ID is invalid.
- [ ] **PASS** / [ ] **FAIL** — Single command `pnpm doctor` executes and reports Node, pnpm, ffmpeg, Chrome, env vars, and AI Studio connectivity.

---

## Browser Wake Phrase & Audio Pipeline (P1)

> Windows desktop idle wake detection uses openWakeWord locally after the one-time Python/model installation. Post-wake transcription and cloud reasoning are still network-dependent.

### 4. Keyword Spotting & Tray Execution
- [ ] **PASS** / [ ] **FAIL** — Wake word spotter runs in Electron main/background process while the window is hidden in the system tray.
- [ ] **PASS** / [ ] **FAIL** — Saying *"Hey Jarvis"* immediately restores, brings to front, and focuses the command window.
- [ ] **PASS** / [ ] **FAIL** — Ambient background speech other than the wake phrase is discarded locally and never sent to cloud APIs.
- [ ] **PASS** / [ ] **FAIL** — Upon wake, a short chime/acknowledgment plays, records until silence (VAD), and transcribes accurately.
- [ ] **PASS** / [ ] **FAIL** — Single-breath execution: Saying *"Hey Jarvis, open Chrome"* in one breath opens Chrome without needing a second trigger.

### 5. Half-Duplex Gating & Self-Response Prevention
- [ ] **PASS** / [ ] **FAIL** — Microphone input is strictly gated while JARVIS is speaking plus a 900ms acoustic drain period.
- [ ] **PASS** / [ ] **FAIL** — Audio loopback test: With speakers at 70% volume, JARVIS does not hear itself or enter infinite reply loops.
- [ ] **PASS** / [ ] **FAIL** — Levenshtein similarity filter compares incoming transcripts against the last 3 assistant outputs and discards self-echoes.
- [ ] **PASS** / [ ] **FAIL** — 10 near-miss test phrases (*"hey Travis"*, *"hey service"*, *"harvest"*, *"Jarvis"* alone, TV news audio) do not trigger false wake activations.
- [ ] **PASS** / [ ] **FAIL** — Push-to-talk shortcut (`Alt+M` or `Ctrl+Space`) and system tray microphone mute operate reliably.

---

## Language Detection, Multilingual & Personas (P2)

### 6. Per-Turn Language & Code-Switching
- [ ] **PASS** / [ ] **FAIL** — Per-turn script + Gemini classification distinguishes Roman Urdu (Latin script) vs English vs Urdu/Hindi.
- [ ] **PASS** / [ ] **FAIL** — JARVIS replies in the detected language unless a specific language is pinned in the HUD.
- [ ] **PASS** / [ ] **FAIL** — Code-switching test: An utterance mixing Urdu and English (*"Bhai chrome open karo and play some lo-fi music"*) is answered in natural mixed Roman Urdu/English.
- [ ] **PASS** / [ ] **FAIL** — Detected language badge displays in real-time in the HUD status matrix.

### 7. Gemini Speech TTS & Dynamic Personas
- [ ] **PASS** / [ ] **FAIL** — TTS routes through Gemini voice mapping per language x gender x tone with Windows SAPI offline fallback.
- [ ] **PASS** / [ ] **FAIL** — Switching personas by voice command (*"Speak like a female, energetic"* or *"Be witty and formal"*) instantly adjusts system prompt, voice model, and speaking rate.
- [ ] **PASS** / [ ] **FAIL** — 20-utterance multilingual test suite executes with 100% pass rate.

---

## Win32 Desktop Automation & Tools (P3)

### 8. Window Management & System Controls
- [ ] **PASS** / [ ] **FAIL** — Window snapping: *"Snap this window to the left / right"* positions the active window accurately.
- [ ] **PASS** / [ ] **FAIL** — Minimize all (`Win+D`) and restore all commands function reliably.
- [ ] **PASS** / [ ] **FAIL** — Media keys: Media play/pause, next track, and previous track dispatch properly.
- [ ] **PASS** / [ ] **FAIL** — Security confirmation gates: PC lock executes safely; Sleep, Shutdown, and Restart prompt for explicit user confirmation with countdown.

### 9. App Index & Fuzzy Matching
- [ ] **PASS** / [ ] **FAIL** — Fuzzy search locates Start Menu and UWP applications (e.g. *"open the calculator"*, *"open notepad"*, *"settings"*).
- [ ] **PASS** / [ ] **FAIL** — Resolve-then-act verification: When an app or window title cannot be found, JARVIS truthfully reports that it was not found instead of claiming success.
- [ ] **PASS** / [ ] **FAIL** — Tool execution results verify window/process state post-execution.

### 10. Web & YouTube Automation
- [ ] **PASS** / [ ] **FAIL** — Web search: *"Google recent tech news"* opens the query in default Chrome browser.
- [ ] **PASS** / [ ] **FAIL** — YouTube search & play: *"Play Kesariya on YouTube"* opens YouTube and initiates playback on the first real video result.

---

## Scheduling, Durability & Messaging (P4)

### 11. Pre-Approved Scheduled Actions
- [ ] **PASS** / [ ] **FAIL** — Scheduling directive (*"WhatsApp Ahmed at 8 AM: Meeting confirmed"*) displays a preview card in the HUD.
- [ ] **PASS** / [ ] **FAIL** — Approving once freezes the message content and calculates an immutable SHA-256 hash.
- [ ] **PASS** / [ ] **FAIL** — At the scheduled execution time, the message sends automatically without requiring a second prompt.
- [ ] **PASS** / [ ] **FAIL** — Any attempt to modify message content invalidates the pre-approval and requires re-confirmation.

### 12. Gmail & Outbox Durability
- [ ] **PASS** / [ ] **FAIL** — Gmail unread summary, inbox search, and reply drafting operate with prompt-injection content isolation.
- [ ] **PASS** / [ ] **FAIL** — Missed-run policy: If the PC was asleep or powered off at scheduled run time, the task executes late within the grace window (default 60 min).
- [ ] **PASS** / [ ] **FAIL** — Durable SQLite outbox ensures at-least-once delivery with idempotency keys so messages are never duplicated.
- [ ] **PASS** / [ ] **FAIL** — WhatsApp respects the 30 message/day cap and displays clear terms-of-service ban risk disclosures.

---

## Dual-Engine Video Studio (P5)

### 13. Engine Router & Hardware Ingest
- [ ] **PASS** / [ ] **FAIL** — Engine routing: Keywords *"free/local/ffmpeg"* route to local engine; *"paid/fal/AI generate"* route to fal.ai.
- [ ] **PASS** / [ ] **FAIL** — Paid fal.ai actions show cost estimates and enforce the daily spending safety cap ($5.00 default).
- [ ] **PASS** / [ ] **FAIL** — FFmpeg probes input footage and auto-detects hardware acceleration (`h264_nvenc`, `h264_qsv`, `h264_amf`) with `libx264` CPU fallback.

### 14. Auto-Draft & Timeline Model
- [ ] **PASS** / [ ] **FAIL** — Auto-draft pipeline executes silence removal, scene detection, ducked background music, and loudnorm audio normalization.
- [ ] **PASS** / [ ] **FAIL** — Generates aspect variants (16:9 widescreen, 9:16 vertical reels, 1:1 square, 4:5 social).
- [ ] **PASS** / [ ] **FAIL** — Renders a low-resolution fast preview before compiling final background render.
- [ ] **PASS** / [ ] **FAIL** — Structured JSON timeline edits validate strictly against the Zod schema before FFmpeg execution.

---

## Social Platform Publishing (P6)

### 15. Official API Publishing & Account Boundaries
- [ ] **PASS** / [ ] **FAIL** — System browser PKCE OAuth handles authentication; tokens are securely stored in Windows DPAPI `safeStorage`.
- [ ] **PASS** / [ ] **FAIL** — YouTube Data API v3: Chunked resumable upload functions properly; unverified personal accounts default to private uploads.
- [ ] **PASS** / [ ] **FAIL** — Instagram Graph API: Enforces Business/Creator account and public HTTPS signed URL requirements.
- [ ] **PASS** / [ ] **FAIL** — TikTok Content Posting API: Enforces private upload default (`SELF_ONLY`) for unaudited apps and attaches `is_aigc: true` disclosure.
- [ ] **PASS** / [ ] **FAIL** — Publishing queue UI displays Scheduled -> Rendering -> Ingesting -> Published state transitions with retry logic.

---

## Iron Man HUD & System Telemetry (P7)

### 16. Iron Man Holographic HUD
- [ ] **PASS** / [ ] **FAIL** — 3D Arc-reactor core rotates with holographic concentric rings and pulses reactively with live audio amplitude.
- [ ] **PASS** / [ ] **FAIL** — Real-time waveform visualizer connects to system audio stream and reflects input/output audio.
- [ ] **PASS** / [ ] **FAIL** — Holographic scanline and tactical reticle corner brackets render cleanly without layout overflow.
- [ ] **PASS** / [ ] **FAIL** — Interactive radial menu allows instant access to Mic, Performance, Notifications, Video, WhatsApp, and Gmail.
- [ ] **PASS** / [ ] **FAIL** — Mark VII diagnostic boot sequence animates on first launch, auto-completes, and can be skipped or re-triggered.
- [ ] **PASS** / [ ] **FAIL** — Command log displays timestamped directives (`[HH:MM:SS] YOU / JARVIS`) and auto-scrolls to latest entries.
- [ ] **PASS** / [ ] **FAIL** — Real-time 9-subsystem matrix displays live health status (wake, STT, TTS, scheduler, WhatsApp, Gmail, FFmpeg, fal.ai, publish queue).

### 17. Live Hardware Telemetry & Smart Notifications
- [ ] **PASS** / [ ] **FAIL** — Performance panel displays live CPU, RAM, GPU, Disk, Network RX/TX, and Top Processes.
- [ ] **PASS** / [ ] **FAIL** — Zero idle CPU draw: When the JARVIS window is minimized or hidden in the tray, performance sampling is suspended.
- [ ] **PASS** / [ ] **FAIL** — Smart notifications classify arrivals by priority (`urgent`, `high`, `medium`, `low`).
- [ ] **PASS** / [ ] **FAIL** — Asking *"What did I miss?"* triggers a synthesized spoken digest of unread priority alerts.
- [ ] **PASS** / [ ] **FAIL** — *"Turn on do not disturb"* / *"Turn off do not disturb"* toggles silent logging and mutes intrusive audio chimes.
- [ ] **PASS** / [ ] **FAIL** — `prefers-reduced-motion` media query disables heavy 3D spins and ticker animations for accessibility.

---

## Production Packaging & Diagnostics (P8)

### 18. NSIS Installer & App Lifecycle
- [ ] **PASS** / [ ] **FAIL** — `apps/desktop/package.json` configures NSIS installer with desktop shortcut, start menu shortcut, and custom directory selection.
- [ ] **PASS** / [ ] **FAIL** — Single-instance lock: Launching a second copy of JARVIS restores and focuses the existing window and exits gracefully.
- [ ] **PASS** / [ ] **FAIL** — Auto-start: "Start with Windows" option sets login items with `--hidden` flag so JARVIS launches directly into the system tray.

### 19. First-Run Setup Wizard & Diagnostics Export
- [ ] **PASS** / [ ] **FAIL** — First-run setup wizard launches on initial run and guides user through Mic calibration, FFmpeg check, Google OAuth, WhatsApp QR, fal.ai key, and platform accounts.
- [ ] **PASS** / [ ] **FAIL** — Setup wizard can be re-run on demand from the Settings panel.
- [ ] **PASS** / [ ] **FAIL** — "Export Diagnostics Bundle" generates a sanitized `.json` snapshot in the user's Downloads folder with all credentials redacted.


## Local Hey Jarvis wake-word verification

- [ ] Install Python 3.11 and run `scripts/wake-engine/install-wake-engine.ps1` once while online.
- [ ] Start JARVIS desktop and confirm the status shows `LOCAL WAKE ENGINE: HEY JARVIS`.
- [ ] Disconnect the network and say `Hey Jarvis`; confirm the local wake event still fires.
- [ ] Say unrelated phrases and confirm they do not wake JARVIS.
- [ ] Confirm microphone mute pauses the local engine and unmute resumes it.
- [ ] Confirm JARVIS speech pauses wake detection and the detector resumes after the audio-drain grace period.
- [ ] Confirm closing JARVIS stops the Python sidecar process.
- [ ] Confirm command transcription/cloud reasoning limitations are clearly understood: only idle wake detection is local.
