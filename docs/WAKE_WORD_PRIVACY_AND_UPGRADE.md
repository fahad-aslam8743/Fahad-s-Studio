# JARVIS local wake-word engine

**Integrated engine: openWakeWord, using its pretrained `hey_jarvis` model.**

JARVIS desktop now launches a local Python sidecar that captures microphone audio with `sounddevice` and runs openWakeWord/ONNX inference on this PC. Idle wake detection does not use Chromium SpeechRecognition and does not send microphone audio to a cloud service. The model is the fixed `Hey Jarvis` phrase; changing the text field does not retrain or change the acoustic model.

## One-time Windows setup

Requirements: 64-bit Windows, 64-bit Python 3.10, 3.11 or 3.12 (3.11 preferred), a working microphone, and internet access for the initial Python package/model installation. After installation and model download, wake detection itself runs locally and can work without internet.

From the repository root, run PowerShell:

```powershell
Set-ExecutionPolicy -Scope Process Bypass -Force
.\scripts\wake-engine\install-wake-engine.ps1
```

The installer creates an isolated environment at `%LOCALAPPDATA%\JARVIS\wake-engine\.venv`, installs openWakeWord, ONNX Runtime, NumPy and sounddevice, then runs `openwakeword.utils.download_models()` (the pip package ships **no** model files) and finally a `--self-test` that loads the model and pushes audio through it. The installer only prints success if that self-test passes. The service also re-downloads missing model files by itself on first start if they are ever deleted. JARVIS starts that environment automatically. Set `JARVIS_WAKE_PYTHON` only if you want to use a different Python executable.

## Licence (read before selling JARVIS)

openWakeWord's **pre-trained models, including `hey_jarvis`, are licensed CC BY-NC-SA 4.0 (non-commercial)**. That is fine for your own PC. If you distribute or sell JARVIS to a client, you must either train/obtain a commercially licensed wake model, use a commercially licensed engine, or get permission from the model authors. The openWakeWord code itself is Apache-2.0; the restriction is on the pretrained model files.

## Reliability behaviour

- **Threshold:** the Sensitivity slider is mapped to an engine threshold between 0.45 (Eager) and 0.85 (Strict). It can never drop below 0.45, because "Jarvis" alone (~0.33) and "Hey Travis" (~0.28) start to trigger below that. The Python service and the desktop app clamp it again independently.
- **Two frames in a row:** a wake fires only when two consecutive 80 ms frames score at or above the threshold, then a 2.5 s cooldown applies.
- **Engine supervision:** if the Python process dies, the desktop app restarts it (1 s, 2 s, 5 s, 10 s, 30 s backoff). The UI shows "initializing" while it restarts, never "listening". Missing dependencies/model files are treated as fatal (no restart loop) and the UI shows an error telling you to re-run the installer. After 5 failed restarts it stops and tells you to use Push-to-Talk (Alt+M).
- **One-breath commands:** in the desktop app a wake starts recording immediately, seeded with the last 600 ms of audio, and JARVIS does not speak a greeting first (a chime plays instead). Command audio goes to the backend speech-to-text; browser SpeechRecognition is not used in Electron.

## Known design costs

- Needs a Python install and a virtual environment (openWakeWord pulls in scipy and scikit-learn). That is a heavy install to hand to a client.
- The microphone listener has no echo cancellation. It relies on pausing while JARVIS speaks.
- Real-world accuracy (false accepts/rejects in your room) has not been measured by this repository; tune the slider on your own microphone.

## Privacy and boundaries

- Idle wake-word audio is processed locally by openWakeWord. The Python sidecar writes only status and wake events to the Electron process; it does not stream audio off-device.
- After the wake phrase, the recorded command audio is sent to the configured JARVIS backend for transcription and reasoning. This change makes *wake detection* local; it does not make the entire assistant offline.
- Gemini reasoning, Cloudflare Worker features, Supabase persistence, Gmail, WhatsApp and social publishing still require their respective network services.
- The local model is pretrained for `Hey Jarvis`. Arbitrary custom phrases, aliases and language variants require a separately trained model and are not enabled by the current UI.
- Microphone access is required. Muting or speaking pauses the local detector; the detector resumes after the existing grace interval.

## Troubleshooting

- If the UI reports missing dependencies, run the installer above and restart JARVIS.
- If the model fails to load, run the installer while online so it can download/cache the model.
- If the microphone cannot open, close other applications that may hold it exclusively and check Windows microphone privacy permissions.
- The sidecar logs errors to the existing local desktop diagnostics log.

## Implementation

- `scripts/wake-engine/openwakeword_service.py`: local audio capture and inference loop (`--self-test` mode for the installer).
- `scripts/wake-engine/wake_gate.py` (+ `test_wake_gate.py`): threshold clamp, 2-frame rule, cooldown.
- `apps/desktop/src/wake-supervisor.ts`: restart/backoff policy for the sidecar.
- `scripts/wake-engine/requirements.txt`: isolated Python dependencies.
- `apps/desktop/src/main.ts`: starts/stops/pauses the sidecar and relays event-only IPC.
- `apps/desktop/src/preload.ts`: exposes a narrow wake-engine API to the renderer.
- `apps/ui/lib/offline-wake-detector.ts`: uses local IPC for idle detection in Electron; retains browser recognition only as a non-desktop/test fallback and as an optional post-wake command transcription aid.
