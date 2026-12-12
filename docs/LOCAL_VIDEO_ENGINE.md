# Irfan's Studio — JARVIS Local Video Production

**Module:** Local FFmpeg editing, rendering, audio mixing and subtitle workflows.

## Architecture

JARVIS uses Gemini as the creative planner, configured TTS/Whisper providers for speech, optional fal.ai for paid generative video, and FFmpeg/FFprobe as the local media-processing and rendering engine. FFmpeg does not invent footage, scripts or voices. Local editing remains available without fal.ai credits.

## Local editing capabilities

The structured timeline supports multiple source clips, in/out trimming, playback speed, per-clip volume, cinematic/warm/cool/vintage/grayscale/vivid grading, fade and wipe transitions, animated-time text overlays, multiple voice/music/SFX tracks, track offsets, voice-aware sidechain music ducking, loudness normalization, aspect-ratio composition, preview rendering and H.264/AAC export. The YouTube preset exports 16:9; Reels/TikTok/Shorts presets export 9:16; Custom preserves the supplied dimensions. Silent source clips are supplied with a generated silent audio stream so mixed timelines do not fail merely because one clip has no audio.

The renderer validates timeline intervals, IDs, supported overlay colors, absolute source/output paths, source existence, output/source collisions and source clip duration. It refuses to overwrite source media. Rendering uses FFmpeg's progress protocol, verifies the resulting file with FFprobe, attempts a detected hardware encoder and falls back to CPU `libx264` if that encoder fails. CPU rendering is constrained to two encoder threads by default for modest-memory Windows PCs.

## Hardware acceleration

JARVIS detects available FFmpeg encoder builds (NVENC, QSV and AMF). Encoder presence in the FFmpeg build does not guarantee a usable GPU driver; therefore a failed hardware render is retried with CPU encoding. Hardware encoding is optional, not required.

## Windows setup

Run from the repository root in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-ffmpeg.ps1 -Install -TestRender
```

The script uses `winget` to install Gyan.FFmpeg when requested, verifies FFmpeg and FFprobe, lists available H.264 hardware encoders, and can create and inspect a short synthetic MP4. Restart JARVIS after installing so its process inherits the updated PATH. If binaries are installed outside PATH, configure `JARVIS_FFMPEG_PATH` and `JARVIS_FFPROBE_PATH` to their executable paths.

## Verification

```powershell
node --test apps/desktop/tests/video-diagnostics.test.cjs
node --test apps/desktop/tests/video-smoke.test.cjs
```

The smoke test is conditional on local FFmpeg availability. A passing schema test is not proof that a particular PC's microphone, TTS provider, GPU driver, codecs or external services work. Complete `docs/PHASE4_VIDEO_SETUP_TESTS.md` on the target Windows PC before client handover.

## Known boundaries

- FFmpeg assembles and transforms media; it is not a generative model.
- TTS availability depends on the configured speech provider and its credentials/models.
- Whisper transcription requires a working local Whisper CLI and model.
- fal.ai is optional, paid, and requires a configured API key and explicit paid-generation approval.
- Rendering speed depends on source codec, resolution, CPU/GPU, RAM, disk speed and FFmpeg build.
