import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {webcrypto} from 'node:crypto';
import worker, {containsSensitiveContent, scrubSensitiveText} from '../src/index.js';

globalThis.crypto ||= webcrypto;

function createMemoryMockFetch() {
  const memoryStore = new Map(); // id -> {id, owner_id, fact, fact_norm, importance, created_at, updated_at}
  const summaryStore = [];
  let embedCallCount = 0;
  let matchRpcCalls = [];
  let upsertRpcCalls = [];
  let summaryDeletes = [];
  let seq = 1;

  const normFact = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(String(url));
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;

    if (u.pathname.includes(':embedContent')) {
      embedCallCount++;
      return new Response(JSON.stringify({embedding: {values: new Array(768).fill(0.01)}}), {
        status: 200,
        headers: {'content-type': 'application/json'}
      });
    }

    // Atomic per-owner upsert RPC
    if (u.pathname.endsWith('/rpc/jarvis_upsert_memory')) {
      upsertRpcCalls.push(body);
      const ownerId = String(body?.p_owner_id || '').trim();
      const fact = String(body?.p_fact || '').trim();
      if (!ownerId) {
        return new Response(JSON.stringify({error: 'p_owner_id must be non-empty'}), {status: 400});
      }
      const fn = normFact(fact);
      const existing = Array.from(memoryStore.values()).find(m => m.owner_id === ownerId && m.fact_norm === fn);
      if (existing) {
        existing.fact = fact;
        existing.importance = Math.max(existing.importance, Number(body.p_importance ?? 0.5));
        existing.updated_at = new Date().toISOString();
        return new Response(JSON.stringify([existing]), {status: 200, headers: {'content-type': 'application/json'}});
      }
      const id = `11111111-2222-4333-8444-${String(seq++).padStart(12, '0')}`;
      const row = {
        id,
        owner_id: ownerId,
        fact,
        fact_norm: fn,
        importance: Number(body.p_importance ?? 0.5),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      memoryStore.set(id, row);
      return new Response(JSON.stringify([row]), {status: 200, headers: {'content-type': 'application/json'}});
    }

    // Owner-scoped similarity RPC
    if (u.pathname.endsWith('/rpc/match_irfan_memories')) {
      matchRpcCalls.push(body);
      const ownerId = String(body?.p_owner_id || '').trim();
      if (!ownerId) {
        return new Response(JSON.stringify({error: 'p_owner_id must be non-empty'}), {status: 400});
      }
      const results = Array.from(memoryStore.values())
        .filter(m => m.owner_id === ownerId)
        .map(m => ({id: m.id, owner_id: m.owner_id, fact: m.fact, importance: m.importance, similarity: 0.92}));
      return new Response(JSON.stringify(results), {status: 200, headers: {'content-type': 'application/json'}});
    }

    // Memories REST table with owner_id filter
    if (u.pathname.endsWith('/rest/v1/memories')) {
      const idParam = u.searchParams.get('id');
      const ownerParam = u.searchParams.get('owner_id');
      const reqOwner = ownerParam && ownerParam.startsWith('eq.') ? ownerParam.slice(3) : null;

      if (idParam && idParam.startsWith('eq.')) {
        const id = idParam.slice(3);
        const existing = memoryStore.get(id);
        if (method === 'DELETE') {
          if (existing && (!reqOwner || existing.owner_id === reqOwner)) {
            memoryStore.delete(id);
            return new Response(JSON.stringify([existing]), {status: 200, headers: {'content-type': 'application/json'}});
          }
          return new Response(JSON.stringify([]), {status: 200, headers: {'content-type': 'application/json'}});
        }
        if (method === 'PATCH') {
          if (!existing || (reqOwner && existing.owner_id !== reqOwner)) {
            return new Response(JSON.stringify([]), {status: 200, headers: {'content-type': 'application/json'}});
          }
          const updated = {...existing, ...body, fact_norm: normFact(body.fact || existing.fact)};
          memoryStore.set(id, updated);
          return new Response(JSON.stringify([updated]), {status: 200, headers: {'content-type': 'application/json'}});
        }
      }

      if (method === 'GET') {
        const list = Array.from(memoryStore.values()).filter(m => (!reqOwner || m.owner_id === reqOwner));
        return new Response(JSON.stringify(list), {status: 200, headers: {'content-type': 'application/json'}});
      }
    }

    // Conversation summaries REST table with owner_id filter & retention deletes
    if (u.pathname.endsWith('/rest/v1/conversation_summaries')) {
      const ownerParam = u.searchParams.get('owner_id');
      const reqOwner = ownerParam && ownerParam.startsWith('eq.') ? ownerParam.slice(3) : null;
      if (method === 'DELETE') {
        summaryDeletes.push(u.search);
        return new Response(JSON.stringify([]), {status: 200, headers: {'content-type': 'application/json'}});
      }
      if (method === 'GET') {
        const rows = summaryStore.filter(s => (!reqOwner || s.owner_id === reqOwner));
        return new Response(JSON.stringify(rows), {status: 200, headers: {'content-type': 'application/json'}});
      }
      if (method === 'POST') {
        summaryStore.push(body);
        return new Response(JSON.stringify([body]), {status: 201, headers: {'content-type': 'application/json'}});
      }
    }

    // Cleanup DELETEs from scheduled() cron
    if (method === 'DELETE' && u.pathname.includes('/rest/v1/jarvis_')) {
      return new Response(JSON.stringify([]), {status: 200, headers: {'content-type': 'application/json'}});
    }

    return new Response(JSON.stringify({error: 'Not found'}), {status: 404, headers: {'content-type': 'application/json'}});
  };

  return {
    fetchImpl,
    memoryStore,
    summaryStore,
    getEmbedCount: () => embedCallCount,
    matchRpcCalls,
    upsertRpcCalls,
    summaryDeletes
  };
}

test('Memory System — Atomic CRUD, dedup, concurrency, owner isolation, and sensitive-content rejection', async () => {
  const oldFetch = globalThis.fetch;
  const mock = createMemoryMockFetch();
  globalThis.fetch = mock.fetchImpl;

  const envA = {
    APP_TOKEN: 'test_token_owner_A_1234567890123456',
    JARVIS_OWNER_ID: 'owner-irfan',
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test_service_key',
    GEMINI_API_KEY: 'test_gemini_key'
  };
  const envB = {
    ...envA,
    JARVIS_OWNER_ID: 'owner-other'
  };

  const makeReq = (p, method = 'GET', body = null, token = envA.APP_TOKEN) =>
    new Request('https://worker.test' + p, {
      method,
      headers: {
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
        origin: 'jarvis://studio'
      },
      body: body ? JSON.stringify(body) : undefined
    });

  try {
    // 1. Unauthenticated access rejected
    assert.equal((await worker.fetch(makeReq('/memories', 'GET', null, 'wrong'), envA)).status, 401);

    // 2. Security headers & oversized payload rejection (413)
    const emptyRes = await worker.fetch(makeReq('/memories', 'GET'), envA);
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(emptyRes.headers.get('x-frame-options'), 'DENY');
    const hugeReq = new Request('https://worker.test/memories', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + envA.APP_TOKEN,
        'content-type': 'application/json',
        'content-length': String(200 * 1024),
        origin: 'jarvis://studio'
      },
      body: JSON.stringify({fact: 'short'})
    });
    assert.equal((await worker.fetch(hugeReq, envA)).status, 413);

    // 3. Sensitive secrets/credentials are strictly rejected from memory storage
    for (const secretFact of [
      'My password is SuperSecretPassword99',
      'My Gemini API key is AIzaSyD3exampleKeyForTesting1234567890',
      'Use Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.signaturetoken123456',
      'My OTP verification code is 849201',
      '-----BEGIN PRIVATE KEY----- MIIEvgIBADANBgkqhkiG9w0'
    ]) {
      const r = await worker.fetch(makeReq('/memories', 'POST', {fact: secretFact}), envA);
      assert.equal(r.status, 400, `Must reject sensitive fact: ${secretFact}`);
    }

    // 4. Atomic upsert deduplicates identical, differently cased/spaced, and concurrent submissions
    await Promise.all([
      worker.fetch(makeReq('/memories', 'POST', {fact: 'Irfan prefers dark mode in VS Code', importance: 0.6}), envA),
      worker.fetch(makeReq('/memories', 'POST', {fact: '  IRFAN   prefers   dark mode in vs code ', importance: 0.9}), envA),
      worker.fetch(makeReq('/memories', 'POST', {fact: 'irfan prefers dark mode in VS Code', importance: 0.7}), envA)
    ]);
    assert.ok(mock.upsertRpcCalls.length >= 3, 'Must use atomic jarvis_upsert_memory RPC');
    const listA = await (await worker.fetch(makeReq('/memories', 'GET'), envA)).json();
    assert.equal(listA.length, 1, 'Concurrent identical/variant facts must collapse to 1 row');
    assert.equal(listA[0].importance, 0.9);

    // 5. Different owners submitting identical facts stay completely isolated
    await worker.fetch(makeReq('/memories', 'POST', {fact: 'Irfan prefers dark mode in VS Code', importance: 0.5}), envB);
    const listB = await (await worker.fetch(makeReq('/memories', 'GET'), envB)).json();
    assert.equal(listB.length, 1);
    assert.notEqual(listA[0].id, listB[0].id, 'Different owners must get distinct rows');

    // 6. Owner B cannot update or delete Owner A's memory row
    await worker.fetch(makeReq(`/memories/${listA[0].id}`, 'DELETE'), envB);
    const listAAfterCrossDelete = await (await worker.fetch(makeReq('/memories', 'GET'), envA)).json();
    assert.equal(listAAfterCrossDelete.length, 1, 'Cross-owner delete must not remove Owner A memory');

    // 7. Null-owner legacy record is never leaked to Owner A
    mock.memoryStore.set('99999999-9999-4999-8999-999999999999', {
      id: '99999999-9999-4999-8999-999999999999',
      owner_id: null,
      fact: 'Orphaned null-owner record',
      fact_norm: 'orphaned null-owner record',
      importance: 0.9
    });
    const isolatedListA = await (await worker.fetch(makeReq('/memories', 'GET'), envA)).json();
    assert.ok(!isolatedListA.some(m => m.fact.includes('Orphaned')), 'Null-owner records must never be visible');

    // 8. Owner A can update and delete their own memory cleanly
    const putRes = await worker.fetch(makeReq(`/memories/${listA[0].id}`, 'PUT', {
      fact: 'Irfan prefers high-contrast dark mode',
      importance: 0.95
    }), envA);
    assert.equal(putRes.status, 200);
    const delRes = await worker.fetch(makeReq(`/memories/${listA[0].id}`, 'DELETE'), envA);
    assert.equal(delRes.status, 200);
    const afterDel = await (await worker.fetch(makeReq('/memories', 'GET'), envA)).json();
    assert.equal(afterDel.length, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('Memory Privacy Lifecycle — No raw conversation dumps, excludes secrets, injects concise owner-scoped context', async () => {
  const oldFetch = globalThis.fetch;
  const mock = createMemoryMockFetch();
  mock.memoryStore.set('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', {
    id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    owner_id: 'owner-irfan',
    fact: 'Owner builds JARVIS for Irfan Studio',
    fact_norm: 'owner builds jarvis for irfan studio',
    importance: 0.9
  });
  mock.memoryStore.set('bbbbbbbb-cccc-4ddd-8eee-ffffffffffff', {
    id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
    owner_id: 'owner-stranger',
    fact: 'Stranger confidential note',
    fact_norm: 'stranger confidential note',
    importance: 0.9
  });

  let capturedPromptText = '';
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    if (u.pathname.includes(':streamGenerateContent')) {
      capturedPromptText = body?.contents?.[0]?.parts?.[0]?.text || '';
      const sse = 'data: ' + JSON.stringify({candidates: [{content: {parts: [{text: 'Noted, I will keep your TypeScript preference in mind.'}]}}]}) + '\n\n';
      return new Response(sse, {status: 200, headers: {'content-type': 'text/event-stream'}});
    }
    if (u.pathname.includes(':generateContent')) {
      return new Response(JSON.stringify({
        candidates: [{content: {parts: [{text: JSON.stringify({
          facts: ['User prefers TypeScript for JARVIS desktop development'],
          summary: 'User confirmed TypeScript preference for JARVIS desktop builds.'
        })}]}}]
      }), {status: 200, headers: {'content-type': 'application/json'}});
    }
    return mock.fetchImpl(url, opts);
  };

  const env = {
    APP_TOKEN: 'test_token_owner_A_1234567890123456',
    JARVIS_OWNER_ID: 'owner-irfan',
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test_service_key',
    GEMINI_API_KEY: 'test_gemini_key'
  };

  try {
    // Turn 1: Ordinary private/transient question with sensitive secret MUST NOT be stored as summary or memory
    const wait1 = [];
    const reqSecret = new Request('https://worker.test/chat', {
      method: 'POST',
      headers: {authorization: 'Bearer ' + env.APP_TOKEN, 'content-type': 'application/json', origin: 'jarvis://studio'},
      body: JSON.stringify({message: 'My database password is MyTopSecretPassword999 please remember it'})
    });
    const res1 = await worker.fetch(reqSecret, env, {waitUntil: (p) => wait1.push(p)});
    await res1.text();
    await Promise.all(wait1);
    assert.equal(mock.summaryStore.length, 0, 'Turns containing secrets must never be stored in summaries');

    // Turn 2: Durable preference turn retrieves ONLY owner-irfan memories (never owner-stranger) and stores concise summary (not raw User:/Jarvis: dump)
    const wait2 = [];
    const reqPref = new Request('https://worker.test/chat', {
      method: 'POST',
      headers: {authorization: 'Bearer ' + env.APP_TOKEN, 'content-type': 'application/json', origin: 'jarvis://studio'},
      body: JSON.stringify({message: 'I prefer TypeScript for my JARVIS desktop project builds.'})
    });
    const res2 = await worker.fetch(reqPref, env, {waitUntil: (p) => wait2.push(p)});
    await res2.text();
    await Promise.all(wait2);

    assert.match(capturedPromptText, /Owner builds JARVIS for Irfan Studio/);
    assert.doesNotMatch(capturedPromptText, /Stranger confidential note/, 'Must never inject another owner memory');
    assert.equal(mock.matchRpcCalls[0]?.p_owner_id, 'owner-irfan');
    assert.equal(mock.summaryStore.length, 1);
    assert.equal(mock.summaryStore[0].owner_id, 'owner-irfan');
    assert.doesNotMatch(mock.summaryStore[0].summary, /^User:\s+/i, 'Must store concise contextual summary, never raw User:/Jarvis: transcript');

    // Turn 3: Scheduled cron enforces 30-day summary retention pruning
    await worker.scheduled({}, env);
    assert.ok(mock.summaryDeletes.some(q => q.includes('created_at=lt.')), 'Daily cron must prune expired conversation summaries');
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('Corrective SQL migration 20261118000000 enforces canonical owner, legacy-owner guard, existing owner_id guard, duplicate guard, service_role-only RPCs, and schema status', () => {
  const sqlPath = path.resolve(process.cwd(), '../../supabase/migrations/20261118000000_memory_privacy_ownership_hardening.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  assert.match(sql, /jarvis\.canonical_owner_id/i, 'Must require explicit jarvis.canonical_owner_id');
  assert.match(sql, /v_distinct_legacy_count\s*>\s*1/i, 'Must fail fast if multiple distinct legacy owners exist');
  assert.match(sql, /v_conflict_owner_count\s*>\s*0/i, 'Must fail fast if existing owner_id conflicts with canonical owner');
  assert.match(sql, /alter column owner_id drop default/i, 'Must drop silent owner default');
  assert.match(sql, /v_dup_groups\s*>\s*0/i, 'Must fail fast on normalized duplicate facts without deleting rows');
  assert.match(sql, /revoke all on table public\.memories from public, anon, authenticated/i);
  assert.match(sql, /revoke all on table public\.conversation_summaries from public, anon, authenticated/i);
  assert.match(sql, /drop policy if exists authenticated_select_memories/i);
  assert.match(sql, /drop policy if exists authenticated_select_summaries/i);
  assert.match(sql, /revoke all on function public\.match_irfan_memories.*from public, anon, authenticated/i);
  assert.match(sql, /revoke all on function public\.jarvis_upsert_memory.*from public, anon, authenticated/i);
  assert.match(sql, /create or replace function public\.jarvis_memory_schema_status/i);
  assert.match(sql, /distinct_existing_owner_ids/i);
  assert.match(sql, /duplicate_trim_facts/i);
  assert.match(sql, /complete_inspection/i);
  assert.match(sql, /current_user\s*<>\s*'service_role'/i);
  assert.match(sql, /p_owner_id must be non-empty/i);
  assert.match(sql, /on conflict \(owner_id, fact_norm\) do update/i);
  assert.equal(containsSensitiveContent('AIzaSyD3exampleKeyForTesting1234567890'), true);
  assert.doesNotMatch(scrubSensitiveText('api_key=AIzaSyD3exampleKeyForTesting1234567890'), /AIzaSyD3/);
});

test('Memory Safety — NO unsafe fallback on missing RPC or permission denied, strict owner rejection, and medical/financial privacy filtering', async () => {
  const oldFetch = globalThis.fetch;
  let unsafeRestPostCount = 0;

  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    const method = (opts.method || 'GET').toUpperCase();
    if (u.pathname.includes(':embedContent')) {
      return new Response(JSON.stringify({embedding: {values: new Array(768).fill(0.01)}}), {status: 200});
    }
    if (u.pathname.endsWith('/rest/v1/memories') && method === 'POST') {
      unsafeRestPostCount++;
      return new Response(JSON.stringify([{id: 'bad'}]), {status: 201});
    }
    if (u.pathname.endsWith('/rpc/jarvis_upsert_memory')) {
      const mode = u.searchParams.get('mode') || opts.headers?.['x-test-mode'];
      if (globalThis.__testRpcMode === '403') {
        return new Response(JSON.stringify({code: '42501', message: 'permission denied'}), {status: 403});
      }
      return new Response(JSON.stringify({code: 'PGRST202', message: 'function not found'}), {status: 404});
    }
    if (u.pathname.includes(':streamGenerateContent')) {
      const sse = 'data: ' + JSON.stringify({candidates: [{content: {parts: [{text: 'Chat still works smoothly.'}]}}]}) + '\n\n';
      return new Response(sse, {status: 200, headers: {'content-type': 'text/event-stream'}});
    }
    if (u.pathname.includes(':generateContent')) {
      return new Response(JSON.stringify({
        candidates: [{content: {parts: [{text: JSON.stringify({facts: ['User prefers VS Code'], summary: 'User discussed VS Code workflow.'})}]}}]
      }), {status: 200});
    }
    return new Response(JSON.stringify([]), {status: 200});
  };

  const env = {
    APP_TOKEN: 'test_token_owner_A_1234567890123456',
    JARVIS_OWNER_ID: 'owner-irfan',
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test_service_key',
    GEMINI_API_KEY: 'test_gemini_key'
  };

  const makeReq = (p, method = 'GET', body = null, extraHeaders = {}) =>
    new Request('https://worker.test' + p, {
      method,
      headers: {
        authorization: 'Bearer ' + env.APP_TOKEN,
        'content-type': 'application/json',
        origin: 'jarvis://studio',
        ...extraHeaders
      },
      body: body ? JSON.stringify(body) : undefined
    });

  try {
    // 1. Missing RPC (404) => returns 503 RPC_MISSING and NEVER performs unsafe REST POST fallback
    globalThis.__testRpcMode = '404';
    const r404 = await worker.fetch(makeReq('/memories', 'POST', {fact: 'Irfan prefers dark theme'}), env);
    assert.equal(r404.status, 503);
    const body404 = await r404.json();
    assert.equal(body404.code, 'RPC_MISSING');
    assert.equal(unsafeRestPostCount, 0, 'Must NEVER fall back to unsafe non-atomic POST /rest/v1/memories');

    // Diagnostic status reflects misconfiguration
    const statusRes = await worker.fetch(makeReq('/memories/status', 'GET'), env);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.code, 'RPC_MISSING');

    // 2. Permission denied (403) => returns 403 PERMISSION_DENIED and NEVER performs fallback write
    globalThis.__testRpcMode = '403';
    const r403 = await worker.fetch(makeReq('/memories', 'POST', {fact: 'Irfan prefers dark theme'}), env);
    assert.equal(r403.status, 403);
    assert.equal((await r403.json()).code, 'PERMISSION_DENIED');
    assert.equal(unsafeRestPostCount, 0);

    // 3. Chat continues working normally even when memory DB RPC is missing
    globalThis.__testRpcMode = '404';
    const waits = [];
    const chatRes = await worker.fetch(makeReq('/chat', 'POST', {message: 'I prefer VS Code for my TypeScript project.'}), env, {waitUntil: p => waits.push(p)});
    assert.equal(chatRes.status, 200);
    assert.match(await chatRes.text(), /Chat still works smoothly/);
    await Promise.all(waits);
    assert.equal(unsafeRestPostCount, 0);

    // 4. Client-supplied owner_id override attempts are rejected (body, query, header)
    assert.equal((await worker.fetch(makeReq('/memories', 'POST', {fact: 'Safe fact', owner_id: 'other-user'}), env)).status, 400);
    assert.equal((await worker.fetch(makeReq('/memories?owner_id=other-user', 'GET'), env)).status, 400);
    assert.equal((await worker.fetch(makeReq('/memories', 'GET', null, {'x-owner-id': 'other-user'}), env)).status, 400);

    // 5. Medical & financial sensitive content is strictly blocked while ordinary safe project preference passes filter
    assert.equal(containsSensitiveContent('I was diagnosed with type 2 diabetes last year'), true);
    assert.equal(containsSensitiveContent('I am taking 500mg metformin daily for blood sugar'), true);
    assert.equal(containsSensitiveContent('My IBAN is GB82WEST12345698765432 and bank balance is high'), true);
    assert.equal(containsSensitiveContent('My annual salary is $145,000'), true);
    assert.equal(containsSensitiveContent('Irfan prefers concise TypeScript code in VS Code'), false);
  } finally {
    delete globalThis.__testRpcMode;
    globalThis.fetch = oldFetch;
  }
});

test('Canonical Owner Enforcement — missing JARVIS_OWNER_ID returns 503 OWNER_NOT_CONFIGURED and DB mismatch returns 409 OWNER_MISMATCH (never silent empty [])', async () => {
  const oldFetch = globalThis.fetch;
  const migratedOwnerId = '11111111-1111-4111-8111-111111111111';
  const mock = createMemoryMockFetch();
  mock.memoryStore.set('aaaaaaaa-1111-4222-8333-444444444444', {
    id: 'aaaaaaaa-1111-4222-8333-444444444444',
    owner_id: migratedOwnerId,
    fact: 'Migrated owner memory fact',
    fact_norm: 'migrated owner memory fact',
    importance: 0.8
  });

  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (u.pathname.endsWith('/rpc/jarvis_memory_schema_status')) {
      return new Response(JSON.stringify({
        memories_table: true,
        summaries_table: true,
        distinct_legacy_user_ids: [migratedOwnerId],
        distinct_existing_owner_ids: [migratedOwnerId],
        complete_inspection: true
      }), {status: 200, headers: {'content-type': 'application/json'}});
    }
    return mock.fetchImpl(url, opts);
  };

  const baseEnv = {
    APP_TOKEN: 'test_token_owner_A_1234567890123456',
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test_service_key',
    GEMINI_API_KEY: 'test_gemini_key'
  };

  const makeReq = (p, method = 'GET', body = null) =>
    new Request('https://worker.test' + p, {
      method,
      headers: {
        authorization: 'Bearer ' + baseEnv.APP_TOKEN,
        'content-type': 'application/json',
        origin: 'jarvis://studio'
      },
      body: body ? JSON.stringify(body) : undefined
    });

  try {
    // 1. Missing JARVIS_OWNER_ID => NEVER defaults to 'owner'; returns explicit 503 OWNER_NOT_CONFIGURED
    const rMissingGet = await worker.fetch(makeReq('/memories', 'GET'), baseEnv);
    assert.equal(rMissingGet.status, 503);
    assert.equal((await rMissingGet.json()).code, 'OWNER_NOT_CONFIGURED');

    const rMissingPost = await worker.fetch(makeReq('/memories', 'POST', {fact: 'Test fact'}), baseEnv);
    assert.equal(rMissingPost.status, 503);
    assert.equal((await rMissingPost.json()).code, 'OWNER_NOT_CONFIGURED');

    const rMissingStatus = await worker.fetch(makeReq('/memories/status', 'GET'), baseEnv);
    assert.equal(rMissingStatus.status, 200);
    const missingStatusJson = await rMissingStatus.json();
    assert.equal(missingStatusJson.ownerConfigured, false);
    assert.equal(missingStatusJson.code, 'OWNER_NOT_CONFIGURED');

    // 2. Mismatched JARVIS_OWNER_ID ('owner' vs migrated UUID) => NEVER returns silent 200 []; returns 409 OWNER_MISMATCH
    const mismatchedEnv = {...baseEnv, JARVIS_OWNER_ID: 'owner'};
    const rMismatchGet = await worker.fetch(makeReq('/memories', 'GET'), mismatchedEnv);
    assert.equal(rMismatchGet.status, 409);
    assert.equal((await rMismatchGet.json()).code, 'OWNER_MISMATCH');

    const rMismatchPost = await worker.fetch(makeReq('/memories', 'POST', {fact: 'Test fact'}), mismatchedEnv);
    assert.equal(rMismatchPost.status, 409);
    assert.equal((await rMismatchPost.json()).code, 'OWNER_MISMATCH');

    const rMismatchStatus = await worker.fetch(makeReq('/memories/status', 'GET'), mismatchedEnv);
    assert.equal(rMismatchStatus.status, 200);
    const mismatchStatusJson = await rMismatchStatus.json();
    assert.equal(mismatchStatusJson.ownerMatched, false);
    assert.equal(mismatchStatusJson.code, 'OWNER_MISMATCH');

    // 3. Matching canonical JARVIS_OWNER_ID => succeeds cleanly and returns migrated owner's records
    const matchedEnv = {...baseEnv, JARVIS_OWNER_ID: migratedOwnerId};
    const rMatchedGet = await worker.fetch(makeReq('/memories', 'GET'), matchedEnv);
    assert.equal(rMatchedGet.status, 200);
    const rows = await rMatchedGet.json();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].fact, 'Migrated owner memory fact');

    const rMatchedStatus = await worker.fetch(makeReq('/memories/status', 'GET'), matchedEnv);
    assert.equal((await rMatchedStatus.json()).ownerMatched, true);
  } finally {
    globalThis.fetch = oldFetch;
  }
});
