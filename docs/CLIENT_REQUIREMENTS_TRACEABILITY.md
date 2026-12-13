# Client Requirements Traceability

Status values: `VERIFIED`, `IMPLEMENTED — NOT LIVE VERIFIED`, `PARTIAL`, `MISSING`, `BROKEN`, `BLOCKED BY EXTERNAL PREREQUISITE`.
**Evidence level** says what this pass actually did. "Suites pass" means automated tests passed on Linux (UI 123, desktop 89, Worker 127 after fixes). It does **not** mean the source was reviewed or that the feature works on Windows or against a live account.

`VERIFIED` is used only where this pass exercised the behavior directly. Everything else is at best `IMPLEMENTED — NOT LIVE VERIFIED`.

| Sec | Requirement | Status | Evidence level | Remaining client acceptance step |
|---|---|---|---|---|
| A | Streaming chat, cancel/interrupt, no false success | IMPLEMENTED — NOT LIVE VERIFIED | Suites pass (chat-stream, UI agent-loop tests); source not reviewed | Chat with a real Gemini key; cancel mid-stream; force a provider error |
| B | Push-to-talk, wake word, echo shield, TTS | IMPLEMENTED — NOT LIVE VERIFIED | Suites pass (wake-supervisor, wake-engine-python, audio tests); no hardware | Physical mic/speaker test on target PC; sidecar kill/restart; false-positive phrases |
| C | Multilingual and personas | IMPLEMENTED — NOT LIVE VERIFIED | Suites pass (multilingual-language-persona); no native-speaker listening | Native-speaker check of Urdu/Roman Urdu/Pashto/Hindi voice and layout |
| D | Memory, owner isolation, privacy | PARTIAL | Migrations' RLS/grants/search_path reviewed statically; memories tests pass; no live DB; prompt-injection paths not reviewed | Run supabase-memory-preflight against real project; create/recall/delete a memory |
| E | 22 Windows tools and confirmation policy | IMPLEMENTED — NOT LIVE VERIFIED | Suites pass (p3-tools, browser-routing-and-apps); dispatcher and PowerShell not reviewed; tool count not re-counted | Run manual tool checklist on Windows; confirm CONFIRM actions prompt and BLOCKED never run |
| F | Browser automation and YouTube playback | IMPLEMENTED — NOT LIVE VERIFIED | Suites pass; CDP bound to 127.0.0.1 in source (spot check) | Play a real video; verify reported state |
| G | Gmail (OAuth, read, confirm-before-send) | PARTIAL | Worker confirm flow read in full. A confirmation bypass existed (F1) and is fixed in source, not deployed. PKCE/state in source. No live account. | Deploy fixed Worker; connect test mailbox; send to yourself; confirm scheduled send needs prior approval |
| H | WhatsApp Web, 30/day cap, 3 s delay | IMPLEMENTED — NOT LIVE VERIFIED | Suites pass (whatsapp.test); cap and delay not independently checked against docs | Scan QR on a secondary SIM; send to yourself; hit cap in a test |
| I | Scheduler, leases, outbox, approvals | PARTIAL | Worker task routes reviewed. Approval validation was missing on creation and some edits (F2, F3), fixed in source. Fail-closed read tests pass. RPCs not applied to live DB. | Apply migrations (see F8), deploy Worker, run restart/offline catch-up on Windows |
| J | Local FFmpeg video engine | IMPLEMENTED — NOT LIVE VERIFIED | video-smoke and p5-video-pipeline suites pass; FFmpeg 6.1.1 present; engine source and injection safety not reviewed | Render real timeline on Windows; check FFprobe streams; test GPU-to-CPU fallback |
| K | fal.ai paid generation, budget | IMPLEMENTED — NOT LIVE VERIFIED | fal-adapter suite (mocked); migration review shows reserve_jarvis_video_budget is service-role only | One owner-approved paid test with a low budget |
| L | YouTube/Instagram/TikTok publishing | BLOCKED BY EXTERNAL PREREQUISITE | p6-publisher suite (mocked); Instagram temp-bucket routes read, UUID-only object names and host check; OAuth/token storage not reviewed | Provider developer apps and review; private test publish per platform |
| M | HUD, five workspaces, honest health | IMPLEMENTED — NOT LIVE VERIFIED | UI suite and production build pass; not inspected visually | Visual and keyboard walkthrough on target screen sizes |
| N | First-run wizard, diagnostics export, redaction | IMPLEMENTED — NOT LIVE VERIFIED | p8-packaging-diagnostics suite passes; doctor.mjs ran and correctly blocked without secrets | Export a bundle and grep for real secrets |
| O | Windows installer, tray, upgrade, single instance | BLOCKED BY EXTERNAL PREREQUISITE | Not built; Windows required. Unsigned per docs. | Build on Windows CI; install, upgrade, uninstall |
| P | Android app | MISSING | No Android project, Gradle files or APK in archive. Backend pairing/relay endpoints only. | Separate deliverable |
| — | Security: owner auth, 401 unauthenticated, scheduler fail-closed | VERIFIED (Worker level) | auth-isolation, security and scheduler suites pass; paired-token scope regression tests added | Re-run Worker suite after deploy |
| — | macOS/Linux support | Not claimed | Windows-only by design | — |

