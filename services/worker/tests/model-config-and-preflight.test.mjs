import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {GEMINI_DEFAULTS, resolveGeminiModels} from '../src/model-config.js';
import {verifyGeminiModels} from '../src/index.js';
import {parseEnvFile} from '../../../scripts/doctor-lib.mjs';
import {runMemoryMigrationPreflight} from '../../../scripts/supabase-preflight-lib.mjs';

function makePaginatedMockSupabase({
  memories = [],
  summaries = [],
  tables = ['memories', 'conversation_summaries'],
  rpcs = [],
  hasOwnerIdCol = false,
  omitContentRange = false,
  failOnPage = null, // {table, pageIndex, status}
  mutateTotalAfterFirstPage = false
} = {}) {
  const writes = [];
  const pageCalls = {memories: 0, conversation_summaries: 0};

  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(String(url));
    const method = (opts.method || 'GET').toUpperCase();
    if (method !== 'GET' && !u.pathname.endsWith('/rpc/jarvis_memory_schema_status')) {
      writes.push({method, path: u.pathname});
    }

    if (u.pathname === '/rest/v1/' || u.pathname === '/rest/v1') {
      const paths = {};
      const definitions = {};
      if (tables.includes('memories')) {
        paths['/memories'] = {get: {}};
        definitions.memories = {
          properties: hasOwnerIdCol
            ? {id: {}, user_id: {}, owner_id: {}, fact: {}, fact_norm: {}}
            : {id: {}, user_id: {}, fact: {}}
        };
      }
      if (tables.includes('conversation_summaries')) {
        paths['/conversation_summaries'] = {get: {}};
        definitions.conversation_summaries = {
          properties: hasOwnerIdCol
            ? {id: {}, user_id: {}, owner_id: {}, summary: {}}
            : {id: {}, user_id: {}, summary: {}}
        };
      }
      for (const r of rpcs) {
        paths[`/rpc/${r.name}`] = {
          post: {parameters: [{in: 'body', schema: {properties: Object.fromEntries(r.params.map(p => [p, {}]))}}]}
        };
      }
      return new Response(JSON.stringify({paths, definitions}), {status: 200});
    }

    if (u.pathname.endsWith('/rpc/jarvis_memory_schema_status')) {
      return new Response(JSON.stringify({error: 'not found'}), {status: 404});
    }

    const handleTable = (tableName, allRows) => {
      if (!tables.includes(tableName)) return new Response('', {status: 404});
      const callIdx = pageCalls[tableName]++;
      if (failOnPage && failOnPage.table === tableName && failOnPage.pageIndex === callIdx) {
        return new Response(JSON.stringify({error: 'injected failure'}), {status: failOnPage.status || 500});
      }
      const limit = Number(u.searchParams.get('limit') || 500);
      const offset = Number(u.searchParams.get('offset') || 0);
      const slice = allRows.slice(offset, offset + limit);
      const reportedTotal = mutateTotalAfterFirstPage && callIdx > 0 ? allRows.length + 1 : allRows.length;
      const headers = {'content-type': 'application/json'};
      if (!omitContentRange) {
        headers['content-range'] = slice.length
          ? `${offset}-${offset + slice.length - 1}/${reportedTotal}`
          : `*/${reportedTotal}`;
      }
      return new Response(JSON.stringify(slice), {status: 200, headers});
    };

    if (u.pathname.endsWith('/rest/v1/memories')) {
      return handleTable('memories', memories);
    }
    if (u.pathname.endsWith('/rest/v1/conversation_summaries')) {
      return handleTable('conversation_summaries', summaries);
    }
    return new Response('', {status: 404});
  };

  return {fetchImpl, writes, pageCalls};
}

test('Model Config — missing embedding defaults to gemini-embedding-001 (768d) and .env.example agrees', () => {
  const defaults = resolveGeminiModels({});
  assert.equal(defaults.embed, 'gemini-embedding-001');
  assert.equal(defaults.embedDimensions, 768);
  assert.equal(defaults.embedIsObsolete, false);
  assert.equal(defaults.chat, GEMINI_DEFAULTS.chat);
  assert.equal(defaults.stt, GEMINI_DEFAULTS.stt);
  assert.equal(defaults.tts, GEMINI_DEFAULTS.tts);

  const custom = resolveGeminiModels({
    GEMINI_MODEL: 'gemini-2.5-flash',
    GEMINI_FALLBACK_MODEL: 'gemini-2.5-flash-lite',
    GEMINI_EMBED_MODEL: 'gemini-embedding-001',
    GEMINI_STT_MODEL: 'gemini-2.5-flash',
    GEMINI_TTS_MODEL: 'gemini-3.8-flash-lite-tts'
  });
  assert.equal(custom.chat, 'gemini-2.5-flash');
  assert.equal(custom.chatFallback, 'gemini-2.5-flash-lite');
  assert.equal(custom.embed, 'gemini-embedding-001');
  assert.equal(custom.stt, 'gemini-2.5-flash');
  assert.equal(custom.tts, 'gemini-3.8-flash-lite-tts');

  const retiredTts = resolveGeminiModels({GEMINI_TTS_MODEL: 'gemini-3.1-flash-tts-preview'});
  assert.equal(retiredTts.tts, 'gemini-3.8-flash-tts');
  assert.deepEqual(retiredTts.ttsInteractionCandidates, ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']);

  const obsolete = resolveGeminiModels({GEMINI_EMBED_MODEL: 'text-embedding-004'});
  assert.equal(obsolete.embedIsObsolete, true);

  const envExamplePath = path.resolve(process.cwd(), '../../.env.example');
  const parsedExample = parseEnvFile(envExamplePath);
  assert.equal(parsedExample.GEMINI_EMBED_MODEL, 'gemini-embedding-001');
  assert.notEqual(parsedExample.GEMINI_EMBED_MODEL, 'text-embedding-004');
  assert.ok(parsedExample.JARVIS_OWNER_ID, '.env.example must explicitly list mandatory JARVIS_OWNER_ID');

  const devVarsExamplePath = path.resolve(process.cwd(), '.dev.vars.example');
  const parsedDevVarsExample = parseEnvFile(devVarsExamplePath);
  assert.equal(parsedDevVarsExample.GEMINI_EMBED_MODEL, 'gemini-embedding-001');
  assert.notEqual(parsedDevVarsExample.GEMINI_EMBED_MODEL, 'text-embedding-004');
  assert.ok(parsedDevVarsExample.JARVIS_OWNER_ID, '.dev.vars.example must explicitly list mandatory JARVIS_OWNER_ID');
});

test('verifyGeminiModels sends API key exclusively via x-goog-api-key header (never URL) and reports TTS fallback accurately', async () => {
  const oldFetch = globalThis.fetch;

  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    assert.ok(!u.includes('key='), `API key must never appear in URL query string: ${u}`);
    assert.equal(opts.headers?.['x-goog-api-key'], 'super_secret_gemini_key_123456');

    if (u.includes(':embedContent')) {
      return new Response(JSON.stringify({embedding: {values: new Array(768).fill(0.01)}}), {
        status: 200,
        headers: {'content-type': 'application/json'}
      });
    }
    if (u.includes('/models/gemini-3.8-flash-tts:generateContent')) {
      return new Response(JSON.stringify({error: {message: 'primary TTS unavailable'}}), {status: 404});
    }
    return new Response(JSON.stringify({candidates: [{content: {parts: [{text: 'ok'}]}}]}), {
      status: 200,
      headers: {'content-type': 'application/json'}
    });
  };

  try {
    const results = await verifyGeminiModels({
      GEMINI_API_KEY: 'super_secret_gemini_key_123456',
      GEMINI_MODEL: 'gemini-2.5-flash',
      GEMINI_EMBED_MODEL: 'gemini-embedding-001',
      GEMINI_STT_MODEL: 'gemini-2.5-flash',
      GEMINI_TTS_MODEL: 'gemini-3.8-flash-tts'
    });

    const ttsResult = results.find(r => r.role === 'text-to-speech');
    assert.equal(ttsResult.verified, false, 'Primary TTS must NOT be marked verified when fallback was needed');
    assert.equal(ttsResult.usedFallback, true);
    assert.equal(ttsResult.fallbackModel, 'gemini-3.8-flash-lite-tts');
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('Preflight Pagination — inspects all pages across memories AND conversation_summaries including partial final page', async () => {
  const ownerA = '11111111-1111-4111-8111-111111111111';
  const ownerB = '22222222-2222-4222-8222-222222222222';

  // 1. Clean 5-row memories & 5-row summaries paginated at pageSize=2 (pages: 2, 2, 1 partial final page)
  const clean = makePaginatedMockSupabase({
    memories: [
      {id: 'm1', user_id: ownerA, fact: 'Prefers VS Code'},
      {id: 'm2', user_id: null, fact: 'Uses Windows 11'},
      {id: 'm3', user_id: ownerA, fact: 'Builds JARVIS for Irfan Studio'},
      {id: 'm4', user_id: ownerA, fact: 'Uses TypeScript'},
      {id: 'm5', user_id: null, fact: 'Prefers concise answers'}
    ],
    summaries: [
      {id: 's1', user_id: ownerA},
      {id: 's2', user_id: ownerA},
      {id: 's3', user_id: null},
      {id: 's4', user_id: ownerA},
      {id: 's5', user_id: ownerA}
    ]
  });
  const rClean = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: ownerA,
    fetchImpl: clean.fetchImpl,
    pageSize: 2
  });
  assert.equal(rClean.status, 'SAFE TO APPLY');
  assert.equal(rClean.safeToApplyMigration, true);
  assert.equal(rClean.inspectionComplete, true);
  assert.equal(rClean.memoriesCount, 5);
  assert.equal(rClean.summariesCount, 5);
  assert.equal(rClean.paginationProof.memories.pagesFetched, 3);
  assert.equal(rClean.paginationProof.summaries.pagesFetched, 3);
  assert.equal(rClean.requiredCanonicalOwnerId, ownerA);
  assert.equal(rClean.nullOwnershipCount, 3);
  assert.equal(clean.writes.length, 0, 'Preflight must be strictly read-only');

  // 2. Duplicate fact hidden on page 3 (row 5) is caught — BOTH lower(trim(fact)) and fact_norm!
  const dupOnPage3 = makePaginatedMockSupabase({
    memories: [
      {id: 'm1', user_id: ownerA, fact: 'Irfan prefers dark mode'},
      {id: 'm2', user_id: ownerA, fact: 'Fact two'},
      {id: 'm3', user_id: ownerA, fact: 'Fact three'},
      {id: 'm4', user_id: ownerA, fact: 'Fact four'},
      {id: 'm5', user_id: null, fact: '  IRFAN PREFERS DARK MODE  '}
    ],
    summaries: []
  });
  const rDup3 = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: ownerA,
    fetchImpl: dupOnPage3.fetchImpl,
    pageSize: 2
  });
  assert.equal(rDup3.status, 'BLOCKED');
  assert.equal(rDup3.safeToApplyMigration, false);
  assert.equal(rDup3.initialTrimDuplicateCount, 1);
  assert.equal(rDup3.normalizedDuplicateCount, 1);
  assert.ok(rDup3.blockingReasons.some(r => r.includes('lower(trim(fact))')));

  // 3. Second legacy owner hidden on page 3 of conversation_summaries is caught!
  const multiOwnerInSummariesPage3 = makePaginatedMockSupabase({
    memories: [{id: 'm1', user_id: ownerA, fact: 'Fact one'}],
    summaries: [
      {id: 's1', user_id: ownerA},
      {id: 's2', user_id: ownerA},
      {id: 's3', user_id: ownerA},
      {id: 's4', user_id: ownerA},
      {id: 's5', user_id: ownerB}
    ]
  });
  const rMultiSum = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: ownerA,
    fetchImpl: multiOwnerInSummariesPage3.fetchImpl,
    pageSize: 2
  });
  assert.equal(rMultiSum.status, 'BLOCKED');
  assert.equal(rMultiSum.safeToApplyMigration, false);
  assert.deepEqual(rMultiSum.distinctLegacyUserIds, [ownerA, ownerB]);
  assert.ok(rMultiSum.blockingReasons.some(b => b.includes('Multiple distinct legacy user_id')));
});

test('Preflight Incomplete Pagination — returns INCONCLUSIVE (NEVER SAFE TO APPLY) when full dataset cannot be proven', async () => {
  const ownerA = '11111111-1111-4111-8111-111111111111';
  const rows = [
    {id: 'm1', user_id: ownerA, fact: 'Fact 1'},
    {id: 'm2', user_id: ownerA, fact: 'Fact 2'},
    {id: 'm3', user_id: ownerA, fact: 'Fact 3'}
  ];

  // 1. Missing Content-Range header => INCONCLUSIVE
  const noRange = makePaginatedMockSupabase({memories: rows, omitContentRange: true});
  const rNoRange = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: ownerA,
    fetchImpl: noRange.fetchImpl,
    pageSize: 2
  });
  assert.equal(rNoRange.status, 'INCONCLUSIVE');
  assert.equal(rNoRange.safeToApplyMigration, false);
  assert.equal(rNoRange.inspectionComplete, false);
  assert.ok(rNoRange.inconclusiveReasons.some(r => r.includes('Content-Range')));

  // 2. HTTP 500 on page 2 => INCONCLUSIVE
  const midFail = makePaginatedMockSupabase({
    memories: rows,
    failOnPage: {table: 'memories', pageIndex: 1, status: 500}
  });
  const rMidFail = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: ownerA,
    fetchImpl: midFail.fetchImpl,
    pageSize: 2
  });
  assert.equal(rMidFail.status, 'INCONCLUSIVE');
  assert.equal(rMidFail.safeToApplyMigration, false);
  assert.ok(rMidFail.inconclusiveReasons.some(r => r.includes('HTTP 500')));

  // 3. Concurrent write changing total mid-pagination => INCONCLUSIVE
  const drifting = makePaginatedMockSupabase({memories: rows, mutateTotalAfterFirstPage: true});
  const rDrift = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: ownerA,
    fetchImpl: drifting.fetchImpl,
    pageSize: 2
  });
  assert.equal(rDrift.status, 'INCONCLUSIVE');
  assert.equal(rDrift.safeToApplyMigration, false);
  assert.ok(rDrift.inconclusiveReasons.some(r => r.includes('changed during inspection')));
});

test('Preflight Canonical Owner Consistency — missing JARVIS_OWNER_ID, owner mismatch, conflicting existing owner_id all BLOCK', async () => {
  const ownerA = '11111111-1111-4111-8111-111111111111';
  const ownerB = '22222222-2222-4222-8222-222222222222';

  // 1. Missing JARVIS_OWNER_ID => BLOCKED and displays requiredCanonicalOwnerId
  const single = makePaginatedMockSupabase({
    memories: [{id: 'm1', user_id: ownerA, fact: 'Prefers VS Code'}]
  });
  const rMissingOwner = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: '',
    fetchImpl: single.fetchImpl
  });
  assert.equal(rMissingOwner.status, 'BLOCKED');
  assert.equal(rMissingOwner.safeToApplyMigration, false);
  assert.equal(rMissingOwner.requiredCanonicalOwnerId, ownerA);
  assert.ok(rMissingOwner.blockingReasons.some(r => r.includes('JARVIS_OWNER_ID is not configured') && r.includes(ownerA)));

  // 2. Mismatched JARVIS_OWNER_ID (e.g. 'owner' vs legacy UUID) => BLOCKED
  const rMismatch = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: 'owner',
    fetchImpl: makePaginatedMockSupabase({
      memories: [{id: 'm1', user_id: ownerA, fact: 'Prefers VS Code'}]
    }).fetchImpl
  });
  assert.equal(rMismatch.status, 'BLOCKED');
  assert.equal(rMismatch.safeToApplyMigration, false);
  assert.ok(rMismatch.blockingReasons.some(r => r.includes('OWNER_MISMATCH')));

  // 3. Existing conflicting owner_id values across memories/summaries => BLOCKED
  const conflictOwner = makePaginatedMockSupabase({
    hasOwnerIdCol: true,
    memories: [{id: 'm1', user_id: ownerA, owner_id: ownerA, fact: 'Fact A'}],
    summaries: [{id: 's1', user_id: ownerA, owner_id: ownerB}]
  });
  const rConflict = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: ownerA,
    fetchImpl: conflictOwner.fetchImpl
  });
  assert.equal(rConflict.status, 'BLOCKED');
  assert.equal(rConflict.safeToApplyMigration, false);
  assert.deepEqual(rConflict.distinctExistingOwnerIds, [ownerA, ownerB]);
  assert.ok(rConflict.blockingReasons.some(r => r.includes('Multiple distinct existing owner_id')));

  // 4. Missing tables => BLOCKED
  const missing = makePaginatedMockSupabase({tables: []});
  const rMissing = await runMemoryMigrationPreflight({
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'secret_service_key',
    configuredOwnerId: ownerA,
    fetchImpl: missing.fetchImpl
  });
  assert.equal(rMissing.status, 'BLOCKED');
  assert.equal(rMissing.safeToApplyMigration, false);
  assert.ok(rMissing.blockingReasons.some(b => b.includes('Missing public.memories')));
});

test('SQL Migrations Security Audit — initial migration 20261114000000 has ZERO authenticated access window', () => {
  const initialSqlPath = path.resolve(process.cwd(), '../../supabase/migrations/20261114000000_irfan_memories_and_summaries.sql');
  const initialSql = fs.readFileSync(initialSqlPath, 'utf8');

  assert.doesNotMatch(initialSql, /create\s+policy\s+authenticated_select_/i, 'Initial migration must NOT create authenticated SELECT policies');
  assert.doesNotMatch(initialSql, /grant\s+[^;]+\s+to\s+authenticated\b/i, 'Initial migration must NOT grant any privileges to authenticated');
  assert.doesNotMatch(initialSql, /grant\s+[^;]+\s+to\s+anon\b/i, 'Initial migration must NOT grant any privileges to anon');
  assert.match(initialSql, /revoke all on table public\.memories from public, anon, authenticated/i);
  assert.match(initialSql, /revoke all on table public\.conversation_summaries from public, anon, authenticated/i);
  assert.match(initialSql, /revoke all on function public\.match_irfan_memories.*from public, anon, authenticated/i);
  assert.match(initialSql, /current_user\s*<>\s*'service_role'/i);
  assert.match(initialSql, /lower\(trim\(fact\)\)/i);
});
