# Phase 6 — Messaging, Wake, and Packaging Scope

> **Current release boundary:** Windows Electron desktop, web UI, and Cloudflare Worker only. No Android source project or APK is included.

## Implemented in the current archive

- Windows desktop messaging integrations and confirmation controls are present in source.
- Worker device-pairing and relay APIs are present for future companion clients.
- Windows NSIS installer workflow is configured.
- Android signing, Play Protect, APK distribution, and Android background wake behavior are not buildable or testable from this archive.

## Separate future Android work

Before Android can be released, create a native Kotlin project, implement the companion UI/bridge and secure token storage, configure platform permissions and foreground services, add stable signing, and test on physical Android devices. The Worker APIs alone do not satisfy these requirements.
