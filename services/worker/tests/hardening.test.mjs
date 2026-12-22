import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {createLiveTicket, verifyLiveTicket, resolveLiveModel} from '../src/index.js';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve, dirname} from 'node:path';

const baseEnv = {
  APP_TOKEN: 'owner-token-that-is-long-enough-for-test',
  GEMINI_API_KEY: 'test-gemini-key',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key'
};

test('model verification is owner-only and rejects anonymous calls before provider access', async () => {
  const originalFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('generativelanguage.googleapis.com')) providerCalls += 1;
    return new Response('[]', {status: 200, headers: {'content-type': 'application/json'}});
  };
  try {
    const response = await worker.fetch(new Request('https://worker.test/models/verify'), baseEnv, {});
    assert.equal(response.status, 401);
    assert.equal(providerCalls, 0);
    const health = await worker.fetch(new Request('https://worker.test/health?check_models=true'), baseEnv, {});
    assert.equal(health.status, 401);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('basic health remains public without triggering model verification', async () => {
  const response = await worker.fetch(new Request('https://worker.test/health'), baseEnv, {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
});

test('cron cleanup never marks scheduled desktop actions complete or advances them', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({url: String(url), method: options.method || 'GET', body: options.body});
    return new Response('[]', {status: 200, headers: {'content-type': 'application/json'}});
  };
  try {
    await worker.scheduled({}, baseEnv, {});
    assert.equal(calls.some(c => c.url.includes('/jarvis_task_history') && c.method === 'POST'), false);
    assert.equal(calls.some(c => c.url.includes('/rpc/jarvis_advance_schedule')), false);
    assert.equal(calls.some(c => c.url.includes('/jarvis_scheduled_tasks')), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('forward SQL migration hardens SECURITY DEFINER search paths, ACLs, and retry semantics', async () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const sql = await readFile(resolve(here, '../../../supabase/migrations/20261107170000_scheduler_hardening.sql'), 'utf8');
  assert.equal((sql.match(/SECURITY DEFINER\s+SET search_path = pg_catalog/g) || []).length, 2);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.jarvis_claim_task\(uuid, text, text, integer, text, text\) FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.jarvis_complete_task\(uuid, text, text, boolean, text, text, text, text\) FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS pending_run_id text/);
  assert.match(sql, /CHECK \(action_type IN \([^;]*browser_open[^;]*\)\)/);
  assert.match(sql, /COALESCE\(NULLIF\(v_task\.pending_run_id, ''\), NULLIF\(p_run_id, ''\)/);
  assert.match(sql, /pending_run_id = v_run_id/);
  assert.match(sql, /pending_run_id = NULL/);
  assert.match(sql, /retry_count, 0\) > GREATEST\(0, COALESCE\(v_task\.max_retries, 3\)\)/);
  assert.match(sql, /v_new_retry_count > GREATEST\(0, COALESCE\(v_task\.max_retries, 3\)\)/);
  assert.match(sql, /SET search_path = pg_catalog[\s\S]*REVOKE ALL ON FUNCTION public\.jarvis_advance_schedule\(uuid\) FROM PUBLIC, anon, authenticated/i);
});

test('Instagram temporary storage URLs are owner-only and service credentials never leave the Worker', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({url: String(url), method: options.method || 'GET', headers: options.headers, body: options.body});
    if (String(url).includes('/upload/sign/')) {
      return new Response(JSON.stringify({url: '/object/upload/sign/jarvis-temp-reels/12345678-1234-1234-1234-123456789abc.mp4?token=upload-token'}), {status: 200});
    }
    if (String(url).includes('/object/sign/')) {
      return new Response(JSON.stringify({signedURL: '/object/sign/jarvis-temp-reels/12345678-1234-1234-1234-123456789abc.mp4?token=read-token'}), {status: 200});
    }
    return new Response('{}', {status: 200});
  };
  try {
    const anonymous = await worker.fetch(new Request('https://worker.test/publish/instagram/upload-ticket', {method: 'POST', body: '{}'}), baseEnv, {});
    assert.equal(anonymous.status, 401);

    const ticketResponse = await worker.fetch(new Request('https://worker.test/publish/instagram/upload-ticket', {
      method: 'POST', headers: {authorization: 'Bearer ' + baseEnv.APP_TOKEN, 'content-type': 'application/json'}, body: JSON.stringify({fileName: 'demo.mp4'})
    }), baseEnv, {});
    assert.equal(ticketResponse.status, 200);
    const ticket = await ticketResponse.json();
    assert.match(ticket.objectPath, /^[0-9a-f-]{36}\.mp4$/i);
    assert.match(ticket.uploadUrl, /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/upload\/sign\//);
    assert.equal(JSON.stringify(ticket).includes(baseEnv.SUPABASE_SERVICE_ROLE_KEY), false);

    const finishResponse = await worker.fetch(new Request('https://worker.test/publish/instagram/finish-upload', {
      method: 'POST', headers: {authorization: 'Bearer ' + baseEnv.APP_TOKEN, 'content-type': 'application/json'}, body: JSON.stringify({objectPath: ticket.objectPath})
    }), baseEnv, {});
    assert.equal(finishResponse.status, 200);
    const finish = await finishResponse.json();
    assert.match(finish.signedUrl, /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/sign\//);

    const deleteResponse = await worker.fetch(new Request('https://worker.test/publish/instagram/delete-temp', {
      method: 'POST', headers: {authorization: 'Bearer ' + baseEnv.APP_TOKEN, 'content-type': 'application/json'}, body: JSON.stringify({objectPath: ticket.objectPath})
    }), baseEnv, {});
    assert.equal(deleteResponse.status, 200);
    assert.equal((await deleteResponse.json()).deleted, true);
    assert.equal(calls.length, 3);
    assert.ok(calls.every(call => call.headers?.apikey === baseEnv.SUPABASE_SERVICE_ROLE_KEY));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Instagram temporary storage rejects path traversal and malformed object identifiers', async () => {
  const originalFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async () => { providerCalls += 1; return new Response('{}', {status: 200}); };
  try {
    const response = await worker.fetch(new Request('https://worker.test/publish/instagram/delete-temp', {
      method: 'POST', headers: {authorization: 'Bearer ' + baseEnv.APP_TOKEN, 'content-type': 'application/json'}, body: JSON.stringify({objectPath: '../../other-bucket/secret.mp4'})
    }), baseEnv, {});
    assert.equal(response.status, 400);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('due-task query combines execution-target and expired-lease filters in one PostgREST AND expression', async () => {
  const originalFetch = globalThis.fetch;
  let databaseUrl = '';
  globalThis.fetch = async url => {
    databaseUrl = String(url);
    return new Response('[]', {status: 200, headers: {'content-type': 'application/json'}});
  };
  try {
    const response = await worker.fetch(new Request('https://worker.test/tasks/due?target=pc', {
      headers: {authorization: 'Bearer ' + baseEnv.APP_TOKEN}
    }), baseEnv, {});
    assert.equal(response.status, 200);
    const query = new URL(databaseUrl).searchParams;
    assert.equal(query.has('or'), false, 'duplicate top-level or parameters must not overwrite one another');
    const and = query.get('and') || '';
    assert.match(and, /or\(execution_target\.eq\.any,execution_target\.eq\.pc\)/);
    assert.match(and, /or\(claim_expires_at\.is\.null,claim_expires_at\.lte\./);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('scheduler list and due-task endpoints fail closed when database is missing or unavailable', async () => {
  const auth = {authorization: 'Bearer ' + baseEnv.APP_TOKEN};

  const noDatabase = {...baseEnv, SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: ''};
  for (const route of ['/tasks', '/tasks/due?target=pc']) {
    const response = await worker.fetch(new Request('https://worker.test' + route, {headers: auth}), noDatabase, {});
    assert.equal(response.status, 503, route + ' must not report an empty successful task list without a database');
    assert.match((await response.json()).error, /database|configuration pending/i);
  }

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({error: 'temporary database failure'}), {
    status: 503, headers: {'content-type': 'application/json'}
  });
  try {
    for (const route of ['/tasks', '/tasks/due?target=pc']) {
      const response = await worker.fetch(new Request('https://worker.test' + route, {headers: auth}), baseEnv, {});
      assert.equal(response.status, 502, route + ' must expose scheduler database failure rather than pretending there are no tasks');
      assert.match((await response.json()).error, /database unavailable/i);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('live model defaults to the supported legacy model and validates explicit overrides', () => {\n  assert.equal(resolveLiveModel({}), 'models/gemini-4-live');\n  assert.equal(resolveLiveModel({JARVIS_LIVE_MODEL: 'models/gemini-live-1'}), 'models/gemini-live-1');\n  assert.equal(resolveLiveModel({JARVIS_LIVE_MODEL: 'gemini-live-1'}), 'models/gemini-live-1');\n  assert.equal(resolveLiveModel({JARVIS_LIVE_MODEL: 'https://attacker.example'}), 'models/gemini-4-live');\n});\n\ntest('live tickets are signed, scoped, and bound to their app origin', async () => {
  const now = 1_800_000_000_000;
  const ticket = await createLiveTicket(baseEnv, 'jarvis://studio', 'owner', 45, now);
  const claims = await verifyLiveTicket(baseEnv, ticket, now + 1000);
  assert.equal(claims?.iss, 'jarvis-live');
  assert.equal(claims?.scope, 'desktop-live');
  assert.equal(claims?.sub, 'owner');
  assert.equal(claims?.origin, 'jarvis://studio');
  assert.equal(claims?.exp - claims?.iat, 45);
});

test('live tickets expire and cannot be verified with a different application secret', async () => {
  const now = 1_800_000_000_000;
  const ticket = await createLiveTicket(baseEnv, 'jarvis://studio', 'owner', 45, now);
  assert.equal(await verifyLiveTicket(baseEnv, ticket, now + 46_000), null);
  assert.equal(await verifyLiveTicket({...baseEnv, APP_TOKEN: 'a-different-application-secret-with-entropy'}, ticket, now), null);
});

test('tampered or malformed live tickets are rejected', async () => {
  const now = 1_800_000_000_000;
  const ticket = await createLiveTicket(baseEnv, 'jarvis://studio', 'owner', 45, now);
  const [body, signature] = ticket.split('.');
  const replacement = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  assert.equal(await verifyLiveTicket(baseEnv, body + '.' + replacement, now), null);
  assert.equal(await verifyLiveTicket(baseEnv, 'not-a-ticket', now), null);
  assert.equal(await verifyLiveTicket(baseEnv, 'x'.repeat(3000), now), null);
});


test('live session tickets require owner authentication and are bound to the desktop origin', async () => {
  const anonymous = await worker.fetch(new Request('https://worker.test/live/session', {
    method: 'POST',
    headers: {origin: 'jarvis://studio', 'content-type': 'application/json'},
    body: '{}'
  }), baseEnv, {});
  assert.equal(anonymous.status, 401);

  const issued = await worker.fetch(new Request('https://worker.test/live/session', {
    method: 'POST',
    headers: {
      origin: 'jarvis://studio',
      authorization: 'Bearer ' + baseEnv.APP_TOKEN,
      'content-type': 'application/json'
    },
    body: '{}'
  }), baseEnv, {});
  assert.equal(issued.status, 200);
  const payload = await issued.json();
  assert.equal(payload.expiresInSeconds, 45);
  assert.equal(payload.websocketPath, '/live/socket');
  assert.equal(payload.model, 'models/gemini-4-live');
  const claims = await verifyLiveTicket(baseEnv, payload.ticket);
  assert.equal(claims?.origin, 'jarvis://studio');
  assert.equal(claims?.sub, 'owner');
});
