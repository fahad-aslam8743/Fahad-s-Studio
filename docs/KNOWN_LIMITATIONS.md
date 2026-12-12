# JARVIS — Honest Known Limitations & Platform Boundaries

This document provides a truthful, engineering-level disclosure of every operational limitation, platform constraint, API boundary, and known trade-off in JARVIS.

---

## 1. Operating System & Platform Boundaries
- **Windows 10/11 x64 Only**: JARVIS is strictly designed for Windows desktop environments. It directly binds to Win32 APIs, Windows PowerShell (`tools.ps1`), UI Automation, Windows Media Key hooks, and Windows DPAPI credential storage (`safeStorage`). It cannot run on macOS, Linux, or mobile devices.
- **PowerShell Execution Policy**: Certain corporate Windows laptops enforce `Restricted` PowerShell policies. JARVIS executes `tools.ps1` with `-ExecutionPolicy Bypass -NoProfile`, which works on standard Windows machines, but strict Enterprise Group Policies (GPO) with AppLocker or WDAC (Windows Defender Application Control) script rules may block execution without administrative exception.

---

## 2. WhatsApp Web Automation & Ban Risk
- **Terms of Service Violation**: JARVIS utilizes `whatsapp-web.js`, an open-source library that instruments WhatsApp Web via Puppeteer. WhatsApp explicitly prohibits automated clients in its Terms of Service.
- **Account Ban Risk**: Meta continuously deploys server-side behavioral heuristics to detect non-official web client cadences, rapid typing speeds, and headless sessions. While JARVIS incorporates strict mitigations:
  - Daily hard cap of **30 messages per day**
  - **3-second minimum human-like delay** between actions
  - **Pre-approval content freeze** (SHA-256 hash locked before schedule)
  - **Ban risk warning dialog** displayed in the Setup Wizard and WhatsApp panel
  ...the risk of a temporary (24–48 hour) or permanent WhatsApp phone number ban **cannot be reduced to zero**. A dedicated secondary SIM card is strongly recommended.

---

## 3. Social Publishing Platform Restrictions (Personal Developer Accounts)

### YouTube Data API v3
- **Unverified App Privacy Enforcement**: Google Cloud projects created by personal developers start in *Testing* mode. All videos uploaded through unaudited projects are **strictly forced to Private** status by YouTube. Setting uploads to Public requires completing Google OAuth verification and the YouTube Brand Compliance Audit.
- **Daily Quota Ceiling**: Each `videos.insert` upload consumes **1,600 quota units** out of the default 10,000 daily free units allocated to a Google Cloud project. This limits personal developer accounts to approximately **6 video uploads per 24-hour cycle** before incurring quota exhaustion errors.

### Instagram Graph API (Reels Publishing)
- **Account Type Restriction**: Meta's Graph API **completely rejects personal Instagram accounts**. Publishing Reels via API strictly requires an **Instagram Business or Creator Account** linked to a published Facebook Page.
- **Public URL Mandate**: Meta's servers cannot receive local file binary streams (`C:\Videos\final.mp4`). They require an active, publicly reachable HTTPS URL for video ingest. JARVIS uploads the rendered file to a temporary signed URL in Supabase Storage and deletes it immediately after Meta signals ingest completion.
- **Two-Step Container Delay**: Instagram Reels require a two-stage asynchronous flow (`POST /media` container creation -> background encoding polling -> `POST /media_publish`). Ingest typically takes between 15 and 90 seconds depending on video length and Meta server load.

### TikTok Content Posting API (v2)
- **Unaudited Developer Restriction**: TikTok developer applications in development status are locked to `privacy_level: SELF_ONLY` (Private). Public or Friends-only distribution is blocked until your app passes TikTok's commercial review.
- **Mandatory Synthetic/AI Disclosure**: Under EU Digital Services Act and TikTok policy, videos enhanced with AI directors, synthesizers, or automated voiceover must pass `is_aigc: true` during publishing. JARVIS sets this flag automatically.

---

## 4. Acoustic Keyword Spotting & Audio Loopback
- **Half-Duplex Mic Gating**: While JARVIS is speaking via Gemini speech or Windows SAPI, the microphone is gated and a 900ms drain cooldown is enforced to prevent JARVIS from hearing its own voice and creating infinite self-response loops.
- **Speaker Bleed in Untreated Rooms**: If the Windows system volume is set higher than 85% on external speakers in a room with hard reflective surfaces, room reverberation may occasionally exceed the 900ms drain window. To prevent runaway self-triggers, JARVIS checks the Levenshtein transcript similarity of incoming speech against its last 3 assistant utterances and discards near-identical matches.
- **Ambient Noise & False Positives**: Words phonetically similar to "Hey Jarvis" (such as *"hey Travis"*, *"harvest"*, *"hey service"*, or loud TV dialogue) can occasionally trigger the wake sensor. The sensitivity slider (default 0.70) and 2000ms re-trigger cooldown allow users to tune accuracy for their acoustic environment.

---

## 5. Local Video Rendering Performance
- **Hardware Acceleration Dependency**: JARVIS auto-detects GPU hardware encoders (`h264_nvenc` for NVIDIA, `h264_qsv` for Intel, `h264_amf` for AMD). On systems equipped with a modern GPU, low-res preview rendering takes ~2–5 seconds and 1080p rendering takes ~10–25 seconds.
- **CPU Fallback Latency**: If run on a virtual machine or low-power PC lacking hardware acceleration, rendering falls back to software `libx264`. Software rendering will utilize 85–100% of available CPU cores and takes 3x–5x longer.

---

## 6. Microsoft Defender SmartScreen & Code Signing
- **Unsigned Binaries**: Compiling the NSIS installer without a commercial digital certificate causes Windows Defender SmartScreen to show an unrecognized app blue banner on initial launch. Users must click *More info* -> *Run anyway*.
- **Post-2023 Hardware Security Mandate**: Standard software `.pfx` certificates are no longer issued by public CAs. Purchasing a certificate requires a physical FIPS 140-2 Level 2 USB token ($250–$600/year) or Microsoft Azure Trusted Signing ($9.99/month).


## Wake-word privacy
The Windows desktop idle wake detector uses openWakeWord locally with the pretrained `hey_jarvis` model after the one-time Python environment/model setup. It does not upload idle microphone audio. Post-wake command transcription may still use a remote browser speech service; Gemini reasoning and cloud workflows remain online. See `WAKE_WORD_PRIVACY_AND_UPGRADE.md`.

## Cloud dependency
Gemini chat, Supabase memory/persistence, and Cloudflare Worker workflows require network connectivity and valid service configuration. The desktop shell and selected Windows tools are local, but JARVIS is not a fully offline AI assistant.

## Gmail provider
`email-provider.js` is an abstract provider contract; Gmail's actual API implementation is in `email.js`. Outlook remains unimplemented.

## Social platform review
The publisher's code cannot override YouTube, Meta or TikTok app-review, account-eligibility, quota, or privacy restrictions. These must be completed and tested with the owner's developer apps and social accounts.


### Local wake-word engine

The desktop idle wake detector uses openWakeWord with the pretrained `hey_jarvis` model. It requires the one-time Python environment/model setup described in `WAKE_WORD_PRIVACY_AND_UPGRADE.md`. Command transcription and cloud reasoning remain network-dependent; only idle keyword detection is local.
