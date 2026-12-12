# JARVIS — Windows Desktop User Guide

## Getting Started on Windows 10/11
1. **Launch JARVIS**: Start the JARVIS desktop application or run `pnpm dev` for local development.
2. **Configure Settings**: Open Settings in the top HUD navigation. Verify your backend URL (`http://127.0.0.1:8787` by default) and enter your secure `APP_TOKEN`. Click *Save to Windows Credentials* to persist credentials using Windows DPAPI encryption.

## Conversational Interaction & Voice
- **Text Chat**: Type your directive into the holographic HUD command bar.
- **Voice Recognition**: Click the microphone icon or press global shortcuts:
  - `Alt + M`: Push-to-Talk activation.
  - `Ctrl + Space`: Hands-free query activation.
- **Wake Phrase Listening**: The Windows desktop uses a local openWakeWord model for the fixed phrase "Hey Jarvis". Complete the one-time Python/model installation in `WAKE_WORD_PRIVACY_AND_UPGRADE.md`. Post-wake command transcription may still use an online speech service.

## WhatsApp Web Integration (Windows Dedicated)
- Open the WhatsApp tab in JARVIS.
- Click **Connect** to initialize the headless Chromium browser.
- Scan the displayed QR code with your dedicated WhatsApp device.
- Compose or dictate messages (e.g. "Send WhatsApp to +1234567890 saying Hello").
- Review the recipient and body on the approval card before confirming delivery.

## Local Video Studio (FFmpeg)
- Select **FREE LOCAL FFmpeg** mode in the Video Studio tab.
- Provide absolute video paths on your Windows disk.
- Request an editing plan (e.g., vertical 9:16 aspect ratio, subtitles, trimming).
- Review the generated plan and approve local rendering.

## Scheduler & Automations
- Open the Scheduler tab to schedule recurring routines (e.g., daily email digest, reminders).
- The desktop scheduler poller checks every 60 seconds and executes due directives locally with durable outbox crash recovery.
