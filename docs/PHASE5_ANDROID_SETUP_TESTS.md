# Android Companion — Future Scope Only

> **Not implemented in this archive.** The uploaded JARVIS source contains no `apps/android` directory, Kotlin source, Gradle wrapper, Android manifest, or APK. The Worker device-pairing and relay APIs are backend capabilities only; they are not an installable Android application.

## Future implementation requirements

A separate Android project must implement and test: native Kotlin application shell, bundled WebView UI, Android Keystore token storage, one-time pairing flow, microphone foreground service and permissions, secure relay/task polling, notification handling, offline behavior, app signing, and Android-version acceptance tests.

Do not attempt to run Gradle or sideload an APK from this ZIP. There is no Android build artifact.
