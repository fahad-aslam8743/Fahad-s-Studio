import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto, createHash} from 'node:crypto';
import worker from '../src/index.js';
globalThis.crypto ||= webcrypto;

const OWNER = 'owner-token-0123456789-0123456789-0123456789';
const PAIRED = 'paired-device-token-0123456789-0123456789-0123456789-abcdef';
const KEY_B64 = Buffer.alloc(32, 7).toString('base64');
const baseEnv = {
  APP_TOKEN: OWNER,
  GEMINI_API_KEY: 'gk',
  SUPABASE_URL: 'https://fake.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'svc',
  GOOGLE_CLIENT_ID: 'cid',
  GOOGLE_CLIENT_SECRET: 'csecret',
  GOOGLE_REDIRECT_URI: 'https://worker.test/email/oauth/callback',
  OAUTH_ENCRYPTION_KEY: KEY_B64
};
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function seal(text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', Buffer.from(KEY_B64, 'base64'), 'AES-GCM', false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, new TextEncoder().encode(text));
  return b64url(iv) + '.' + b64url(cipher);
}
const sha = (s) => createHash('sha256').update(s).digest('hex');
const resp = (x, status = 200) => new Response(JSON.stringify(x), {status, headers: {'content-type': 'application/json'}});

function installFetch({gmailSent = []} = {}) {
  const old = globalThis.fetch;
  const rows = [];
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(String(url));
    const method = opt.method || 'GET';
    if (u.host === 'oauth2.googleapis.com') return resp({access_token: 'access'});
    if (u.host === 'gmail.googleapis.com') {
      gmailSent.push({path: u.pathname, body: opt.body ? JSON.parse(opt.body) : null});
      return resp({id: 'gm1'});
    }
    const table = u.pathname.split('/').pop();
    if (table === 'jarvis_rate_check') return resp(true);
    if (table === 'jarvis_devices' && method === 'GET') return resp([{id: '11111111-1111-4111-8111-111111111111', label: 'phone', platform: 'android'}]);
    if (table === 'jarvis_email_accounts' && method === 'GET') return resp([{refresh_token_cipher: await seal('refresh-token')}]);
    if (table === 'jarvis_scheduled_tasks' && method === 'POST') {
      const data = JSON.parse(opt.body);
      rows.push(data);
      return resp([data], 201);
    }
    if (table === 'jarvis_scheduled_tasks' && method === 'PATCH') return resp([JSON.parse(opt.body)]);
    return resp([]);
  };
  return {restore: () => { globalThis.fetch = old; }, rows};
}
const call = (path, token, init = {}) => worker.fetch(new Request('https://worker.test' + path, {
  ...init,
  headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers || {})}
}), baseEnv, {});
const post = (path, token, body) => call(path, token, {method: 'POST', body: JSON.stringify(body)});

const gmailTask = (cfg) => ({title: 'Mail', action_type: 'gmail_send', schedule_type: 'once', schedule_value: '09:00', timezone: 'UTC', next_run_at: '2027-01-01T09:00:00Z', action_config: cfg});

test('paired mobile token cannot use the no-confirmation pre-approved Gmail send route', async () => {
  const gmailSent = [];
  const f = installFetch({gmailSent});
  try {
    const to = 'victim@example.com', subject = 'Hi', body = 'attacker text';
    const res = await post('/email/send-preapproved', PAIRED, {to, subject, body, content_hash: sha('gmail:' + to + ':' + subject + ':' + body)});
    assert.equal(res.status, 403);
    assert.equal(gmailSent.some(x => x.path.endsWith('/messages/send')), false, 'no mail may be sent');
  } finally { f.restore(); }
});

test('paired mobile token cannot schedule high-risk actions or self-approve content', async () => {
  const f = installFetch();
  try {
    const cfg = {to: 'victim@example.com', subject: 'S', body: 'B', pre_approved: true, content_hash: sha('gmail:victim@example.com:S:B')};
    for (const type of ['gmail_send', 'whatsapp_send', 'publish', 'video_pipeline', 'tool', 'chat']) {
      const res = await post('/tasks', PAIRED, {...gmailTask(cfg), action_type: type});
      assert.equal(res.status, 403, type + ' must be refused for a paired device');
    }
    const selfApproved = await post('/tasks', PAIRED, {...gmailTask({}), action_type: 'reminder', action_config: {pre_approved: true, content_hash: 'x'}});
    assert.equal(selfApproved.status, 403, 'paired device may not set approval fields');
    assert.equal(f.rows.length, 0, 'nothing may be persisted');
    const ok = await post('/tasks', PAIRED, {...gmailTask({}), action_type: 'reminder', action_config: {message: 'drink water'}});
    assert.equal(ok.status, 201, 'harmless reminders remain allowed');
  } finally { f.restore(); }
});

test('paired mobile token cannot claim or complete desktop tasks or rewrite action config', async () => {
  const f = installFetch();
  try {
    const id = '33333333-3333-4333-8333-333333333333';
    assert.equal((await post('/tasks/' + id + '/claim', PAIRED, {})).status, 403);
    assert.equal((await post('/tasks/' + id + '/complete', PAIRED, {})).status, 403);
    const patch = await call('/tasks/' + id, PAIRED, {method: 'PATCH', body: JSON.stringify({action_config: {pre_approved: true, content_hash: 'x'}})});
    assert.equal(patch.status, 403);
  } finally { f.restore(); }
});

test('task creation invalidates a pre-approval whose content hash does not match', async () => {
  const f = installFetch();
  try {
    const bad = await post('/tasks', OWNER, gmailTask({to: 'a@example.com', subject: 'S', body: 'B', pre_approved: true, content_hash: 'deadbeef'}));
    assert.equal(bad.status, 201);
    const stored = f.rows.at(-1).action_config;
    assert.equal(stored.pre_approved, false);
    assert.match(stored.invalidated_reason, /pre-approval invalidated/);

    const missing = await post('/tasks', OWNER, gmailTask({to: 'a@example.com', subject: 'S', body: 'B', pre_approved: true}));
    assert.equal(missing.status, 201);
    assert.equal(f.rows.at(-1).action_config.pre_approved, false, 'approval without a hash is not approval');

    const good = await post('/tasks', OWNER, gmailTask({to: 'A@Example.com', subject: 'S', body: ' B ', pre_approved: true, content_hash: sha('gmail:a@example.com:S:B')}));
    assert.equal(good.status, 201);
    assert.equal(f.rows.at(-1).action_config.pre_approved, true, 'a matching hash keeps the approval');
  } finally { f.restore(); }
});

test('PATCH validates the approval hash even when action_type is omitted from the body', async () => {
  const f = installFetch();
  const old = globalThis.fetch;
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(String(url));
    if (u.pathname.endsWith('/jarvis_scheduled_tasks') && (opt.method || 'GET') === 'GET') return resp([{id: '33333333-3333-4333-8333-333333333333', action_type: 'gmail_send'}]);
    return old(url, opt);
  };
  try {
    const id = '33333333-3333-4333-8333-333333333333';
    const res = await call('/tasks/' + id, OWNER, {method: 'PATCH', body: JSON.stringify({action_config: {to: 'a@example.com', subject: 'S', body: 'edited', pre_approved: true, content_hash: sha('gmail:a@example.com:S:original')}})});
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.action_config.pre_approved, false, 'edited content must lose its approval');
  } finally { globalThis.fetch = old; f.restore(); }
});

test('owner pre-approved Gmail send tolerates the same trim normalisation the desktop uses', async () => {
  const gmailSent = [];
  const f = installFetch({gmailSent});
  try {
    const to = 'Friend@Example.com', subject = ' Hello ', body = 'Line one\n';
    const hash = sha('gmail:' + to.trim().toLowerCase() + ':' + subject.trim() + ':' + body.trim());
    const res = await post('/email/send-preapproved', OWNER, {to, subject, body, content_hash: hash});
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal((await res.json()).status, 'sent');
    assert.equal(gmailSent.filter(x => x.path.endsWith('/messages/send')).length, 1);
  } finally { f.restore(); }
});

test('send-preapproved mismatch response does not disclose the expected hash', async () => {
  const f = installFetch();
  try {
    const res = await post('/email/send-preapproved', OWNER, {to: 'a@example.com', subject: 'S', body: 'B', content_hash: 'wrong'});
    assert.equal(res.status, 403);
    const text = await res.text();
    assert.equal(/expected/i.test(text), false);
    assert.equal(text.includes(sha('gmail:a@example.com:S:B')), false);
  } finally { f.restore(); }
});

test('request body limit is enforced for chunked uploads that omit Content-Length', async () => {
  const f = installFetch();
  try {
    const big = new Uint8Array(200 * 1024).fill(97);
    const stream = new ReadableStream({start(c) { c.enqueue(big.slice(0, 100 * 1024)); c.enqueue(big.slice(100 * 1024)); c.close(); }});
    const req = new Request('https://worker.test/tasks', {method: 'POST', body: stream, duplex: 'half', headers: {authorization: 'Bearer ' + OWNER, 'content-type': 'application/json'}});
    assert.equal(req.headers.get('content-length'), null);
    const res = await worker.fetch(req, baseEnv, {});
    assert.equal(res.status, 413);
  } finally { f.restore(); }
});

test('device redeem returns the request origin (or PUBLIC_BACKEND_URL), not a hard-coded deployment', async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async (url, opt = {}) => {
    const t = new URL(String(url)).pathname.split('/').pop();
    if (t === 'jarvis_rate_check') return resp(true);
    if (t === 'jarvis_device_pairs') return resp([{}]);
    if (t === 'jarvis_devices') return resp([{id: '11111111-1111-4111-8111-111111111111'}]);
    return resp([]);
  };
  try {
    const code = 'A'.repeat(32);
    const r = await worker.fetch(new Request('https://my.worker.example/devices/redeem', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({code})}), baseEnv, {});
    assert.equal(r.status, 200);
    assert.equal((await r.json()).backend, 'https://my.worker.example');
  } finally { globalThis.fetch = old; }
});
