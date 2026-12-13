# Deep Audit — Findings

Severity: P0 data-loss/security-critical, P1 broken or unsafe primary workflow, P2 correctness/robustness, P3 polish/docs.

## Fixed in this pass (all in services/worker)

### F1 — P1: paired mobile token could send email with no confirmation
- Route: `POST /email/send-preapproved`.
- Root cause: reachable by any authenticated caller, including paired-device tokens. It recomputed the approval hash from the same body the caller supplied, so the check always passed.
- Reproduction: paired token posts recipient, subject, body and matching SHA-256. Observed HTTP 200 and Gmail send on unpatched code.
- Fix: owner-only; paired token gets 403.
- Test: paired mobile token cannot use the no-confirmation pre-approved Gmail send route.

### F2 — P1: approval flags on scheduled tasks were not validated on creation
- Root cause: `POST /tasks` stored `action_config.pre_approved` and `content_hash` as given. Desktop executes Gmail, WhatsApp and publish tasks when approval flag/hash match; the unkeyed SHA-256 can be computed by anyone.
- Fix: paired tokens may only create reminder, app_launch and browser_open tasks, and cannot set approval fields. Creation validates the hash using desktop normalization and drops approval on mismatch or missing hash.
- Tests cover paired high-risk task denial and approval invalidation.
- Residual risk: hash proves integrity, not authenticity. Anyone with owner APP_TOKEN can mint a matching approval. Stronger design: HMAC signing key held only by desktop (DPAPI).

### F3 — P2: PATCH skipped hash validation when action_type omitted
- Reproduction: edit approved Gmail task body while sending only action_config. Old hash check used request action_type, so no check ran.
- Fix: use stored row action_type when body omits it.
- Test: PATCH validates approval hash when action_type is omitted.

### F4 — P2: scheduled Gmail with leading/trailing whitespace failed with 403
- Root cause: desktop hashes trimmed subject/body; Worker hashed untrimmed values.
- Fix: same trim normalization on both sides.
- Test: owner pre-approved Gmail send tolerates desktop trim normalization.

### F5 — P3: mismatch response disclosed expected hash
- Fix: removed expected hash from response. Regression test verifies no disclosure.

### F6 — P2: body-size limit relied on Content-Length
- Root cause: chunked requests without Content-Length bypassed 128 KB (12 MB for /stt) cap.
- Fix: bounded stream read and HTTP 413 on overflow.
- Test: chunked upload without Content-Length is rejected.

### F7 — P2: paired tokens could reach desktop-poller endpoints
- Endpoints: /tasks/due, /tasks/:id/claim, /tasks/:id/complete.
- Risk: paired token could claim or complete tasks and suppress execution.
- Fix: owner-only. Regression test covers these routes.

## Open findings (not changed)

| ID | Sev | Finding | Recommended action |
|---|---|---|---|
| F8 | P2 | Three migrations share version prefix 20261019 (phase3_4, phase4_atomic_budget, phase5_6_devices_limits). Supabase CLI db push keys on prefix and may reject duplicates. SQL editor application works. | Confirm migration method. If CLI, rename to unique timestamps before first apply. Do not rename on a project that already applied them. |
| F9 | P2 | FEATURE_STATUS.md claimed Win32 hardware verification unsupported by archive. | Correct table and use CLIENT_REQUIREMENTS_TRACEABILITY.md. |
| F10 | P2 | Paired token can still reach /email/inbox, /email/search, /email/thread/*, /memories, /video/* and /youtube/* through route allow-list. /video paid confirmation path not exercised. | Owner must decide mobile read/action scope. No Android app ships in archive; narrow allow-list as needed. |
| F11 | P3 | Deployment constants hard-coded: devices.js backend URL and two preview origins in index.js. | Move to environment/config. |
| F12 | P3 | Worker has no typecheck. Cron deletes conversation_summaries older than 30 days. | Confirm retention is disclosed to client. |
| F13 | Info | Browser automation uses fixed CDP port 9222 on 127.0.0.1 and may attach to existing session on 9222/9229. Local processes can talk to CDP. | Keep disclosed as known limitation. |

## Areas requiring dedicated follow-up review (not done)
Electron IPC schemas and sender validation; publisher.ts OAuth/PKCE and token storage; video-engine.ts filter/command injection; Windows tool dispatcher and PowerShell arguments; memory privacy and prompt-injection in agent-loop.ts; diagnostics redaction; UI accessibility and Urdu/Pashto layout.
