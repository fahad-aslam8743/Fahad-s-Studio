# JARVIS Live Computer Operator

JARVIS's live computer mode is a Freefall/Skydive-inspired operator for the Windows desktop. It keeps the existing Electron shell, local wake-word engine, Gemini backend, browser service, and native Windows tools.

## Start a hands-free session

1. Run the installed Windows desktop build and connect the owner account in Settings.
2. In the Console, choose **Enable hands-free mode**.
3. Approve microphone access and choose the monitor in JARVIS's native Windows monitor picker.
4. Say **Hey Jarvis**, or choose **Start talking now**.

The local openWakeWord service remains on-device while idle. It keeps a short local audio handoff buffer so the beginning of the spoken request is not lost while the live connection starts. The microphone and selected screen are streamed to Gemini only while a live session is active.

## What the operator can do

- Speak naturally in English, Urdu, Roman Urdu, Punjabi, and mixed-language requests.
- Observe the selected desktop at up to one frame per second. Frames are resized, JPEG encoded asynchronously, and unchanged frames are skipped (with a periodic refresh).
- Use the existing local tool catalog for Windows applications, browser tabs, accessible UI controls, mouse, keyboard, files, media, and system controls.
- Work one action at a time, inspect the result, and continue from the new screen state.
- Resume a live connection when Gemini rotates or drops a session, where a valid resumption handle is available.
- Let the user interrupt, stop, or take over at any time.

Mouse coordinates produced from the model's resized screenshot are translated back to native coordinates for the selected monitor, including monitor offsets and high-DPI scaling. Out-of-frame coordinates are rejected rather than clamped. If the selected display disconnects, stop live mode and choose a monitor again before resuming computer control.

## Stop and take over

- Say **stop controlling the PC** or **give me control**.
- Press **Alt+Shift+J** anywhere in Windows for the global emergency stop.
- Press **Escape twice** while JARVIS is focused.
- Use **End live session** or **Disable PC mode** in the JARVIS panel.

## Safety and privacy

- Choosing a monitor and enabling local PC control require an explicit user action.
- Idle wake-word detection runs locally. Screen frames and live microphone audio are sent only while a live session is active.
- Gemini receives only a short-lived origin-bound ticket from the Worker. The Gemini API key remains in the Worker.
- Passwords, one-time codes, recovery codes, private keys, and payment-card details must be entered by the user manually. JARVIS must not request or type them.
- The user explicitly enables a session-scoped PC-control grant; ordinary pointer movement and routine clicks do not prompt repeatedly. For sending, submitting, publishing, purchasing, paying, transferring, deleting, account/security changes, and other consequential actions, JARVIS must use semantic browser/accessibility controls so the native confirmation gate can recognize the action. It is instructed never to use coordinates or Enter to bypass approval. Keep the desktop visible and take over whenever needed.
- CAPTCHA, Windows UAC, protected dialogs, and sign-in prompts remain under the user's control.

## Runtime configuration

The Worker needs the existing `APP_TOKEN` and `GEMINI_API_KEY` secrets. Live sessions use the Gemini Live API model `models/gemini-4-live` through the authenticated `/live/session` and `/live/socket` Worker routes. The Worker selects `models/gemini-4-live` by default for the existing history-seeded legacy WebSocket flow. Set `JARVIS_LIVE_MODEL=models/gemini-live-1` only when the Gemini API project has paid-tier Live API access. The client streams PCM using `realtimeInput.audio` and screen frames using `realtimeInput.video`; it does not use the deprecated `mediaChunks` envelope. No Gemini API key is shipped to the desktop renderer.

## Validation status

The GitHub Actions workflow builds the UI, runs the UI/Worker/desktop test suites, checks PowerShell scripts, and packages the Windows installer. A real Windows test is still required for wake-word reliability, microphone/speaker routing, monitor mapping, mouse accuracy, and takeover behavior.


Live computer actions are declared with `behavior: BLOCKING`: JARVIS sends one native action, waits for the local executor/approval result, and only then allows the model to continue to its next action. This avoids relying on the Live API's non-blocking default for a workflow that must be strictly sequential.
