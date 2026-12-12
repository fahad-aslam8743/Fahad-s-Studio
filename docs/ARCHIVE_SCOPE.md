# JARVIS archive scope and release boundary

**Snapshot reviewed:** November 7, 2026

## Included and source-backed

- Windows Electron desktop client (`apps/desktop`)
- Next.js desktop HUD (`apps/ui`)
- Cloudflare Worker backend (`services/worker`)
- Shared schemas (`packages/shared`)
- Supabase SQL migrations, including the forward scheduler hardening migration
- Automated unit/regression tests and Windows installer CI configuration

## Not included

- Native Android application source, Gradle wrapper, or APK. Worker pairing/relay APIs are not an Android app.
- Live social account authorization. The owner must create/approve platform developer apps, OAuth clients and account permissions, then connect their accounts in the desktop app.
- Owner-specific Gmail/Google OAuth, Gemini, fal.ai, YouTube and other third-party credentials. These must be configured outside source control.
- Windows Authenticode certificate. Without it, the NSIS installer is unsigned and Windows may display SmartScreen warnings.

## External activation still required

1. Apply `supabase/migrations/20261107170000_scheduler_hardening.sql` to the intended Supabase project after reviewing the target project and migration history. It is idempotent and reasserts the scheduler schema/functions/ACLs.
2. Deploy the updated Worker from `services/worker/wrangler.toml` after checking its account and bindings. Do not commit secrets.
3. Configure the Worker secrets and OAuth settings in the provider dashboards; use the app's documented secure settings for owner credentials.
4. Create the relevant platform developer apps, configure the loopback OAuth redirect `http://127.0.0.1:43821/callback` where accepted, enter each App ID/Client ID and secret in Video Studio → Social Publisher, save them encrypted, then use Connect Account. Verify each platform's app-review, publishing, media-hosting, and privacy restrictions. Platform APIs may restrict public publishing until review.
5. Build and install the Windows NSIS package on the target Windows PC, then run the physical-device acceptance checklist.

## Social publishing setup

The Windows client includes OAuth connect flows for YouTube, Instagram Graph API, and TikTok Content Posting API, and schedules posts through the Worker `/tasks` endpoint at the next selected local wall-clock time. Enter each platform's developer App ID/Client ID and secret in Video Studio → Social Publisher; the desktop stores them and account tokens using Electron safeStorage. OAuth uses the fixed loopback callback `http://127.0.0.1:43821/callback` (Google's installed-app flow uses PKCE; TikTok uses PKCE; Meta uses its authorization-code flow). Add this exact callback where the provider permits loopback redirect URIs. If a provider account/app review policy disallows local loopback redirects, that provider must be configured for an approved redirect strategy before it can connect.

Instagram Reels uses a private `jarvis-temp-reels` Supabase Storage bucket. The desktop requests one-time upload/read URLs from the authenticated Worker; the Supabase service-role key is never sent to the desktop. Apply the forward migration before using Instagram publishing. Temporary media is deleted after the Meta publishing attempt.

YouTube and TikTok refresh tokens are refreshed automatically when possible. Meta long-lived tokens require reconnecting when expired. Public posting can remain restricted until each provider reviews the developer app.

## What this archive does not claim

A passing unit suite does not prove live API credentials, OAuth consent, account permissions, provider quotas, Windows audio hardware, GPU/FFmpeg support, installer signing, or production deployment. Android is not a build target in this snapshot.
