# Deep Audit — Repair Report

All changes are in `services/worker`. No desktop, UI or database changes were made.

| File | Change | Why |
|---|---|---|
| `src/index.js` | Shared paired-safe task policy, approval validation/normalization, paired-device route gates, bounded request body handling. | F1, F2, F3, F6, F7 |
| `src/email.js` | `/email/send-preapproved` trims subject/body before hashing and no longer returns expected hash. | F4, F5 |
| `src/devices.js` | `/devices/redeem` returns `PUBLIC_BACKEND_URL` or request origin instead of hard-coded workers.dev URL. | F11 |
| `tests/paired-privilege.test.mjs` | **New, 8 tests.** Regression coverage for paired privilege, approval integrity, body limit and pairing origin. | F1–F7, F11 |

## Verification
- Worker suite: 119 → **127/127** passing in the audited ZIP environment.
- UI and desktop suites were not modified; baseline passed 123 and 89. They were not rerun after Worker changes.
- **Not deployed.** Fixes take effect only after `wrangler deploy`. The Worker running in the Cloudflare account remains unchanged until deployment.

## Behavior changes
- Paired mobile token receives 403 for pre-approved sends, high-risk task types, approval fields, /tasks/due, claim and complete, and action_config rewrites.
- Scheduled task with pre_approved true but missing/wrong content_hash is stored as unapproved.
- Scheduled Gmail with surrounding whitespace sends after matching desktop trim normalization.
- No git state, database or deployment was changed by the original audit.

## Second pass
- devices.js pairing redeem now returns PUBLIC_BACKEND_URL or request origin.
- FEATURE_STATUS.md removes unsupported Win32 hardware verification claims.
- Deliberately not changed: migration names (F8; unsafe if already applied), paired-token read scope (F10; owner decision).
