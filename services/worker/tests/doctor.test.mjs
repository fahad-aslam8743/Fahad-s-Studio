import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {runDoctorChecks} from '../../../scripts/doctor-lib.mjs';

const VALID_ENV = {
  APP_TOKEN: 'a_very_secure_random_app_token_at_least_32_chars_long',
  GEMINI_API_KEY: 'test_gemini_secret_value_should_never_be_printed',
  GEMINI_MODEL: 'gemini-2.5-flash',
  GEMINI_FALLBACK_MODEL: 'gemini-2.5-flash-lite',
  GEMINI_EMBED_MODEL: 'gemini-embedding-001',
  GEMINI_STT_MODEL: 'gemini-2.5-flash',
  GEMINI_TTS_MODEL: 'gemini-3.8-flash-tts',
  SUPABASE_URL: 'https://iqqszfuyyhagdovfzzqd.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test_supabase_service_role_secret_never_print',
  JARVIS_OWNER_ID: 'owner-irfan',
  GOOGLE_CLIENT_SECRET: 'optional_google_secret_never_print',
  OAUTH_ENCRYPTION_KEY: 'optional_oauth_enc_key_never_print',
  FAL_KEY: 'optional_fal_key_never_print',
  YOUTUBE_API_KEY: 'optional_yt_key_never_print'
};

function makeDoctorMockFetch(opts = {}) {
  const capturedUrls = [];
  const fetchImpl = async (url, reqOpts = {}) => {
    const u = String(url);
    capturedUrls.push({url: u, headers: reqOpts.headers || {}});

    // Enforce API key is NEVER placed in query string
    if (u.includes('generativelanguage.googleapis.com')) {
      assert.ok(!u.includes('key='), `GEMINI_API_KEY must NEVER be in URL query parameter: ${u}`);
      assert.ok(reqOpts.headers?.['x-goog-api-key'], 'Must send GEMINI_API_KEY via x-goog-api-key header');
    }

    if (opts.onGemini && u.includes('generativelanguage.googleapis.com')) {
      return opts.onGemini(u, reqOpts);
    }

    if (u.includes(':embedContent')) {
      return new Response(JSON.stringify({embedding: {values: new Array(opts.embedDims ?? 768).fill(0.01)}}), {
        status: 200,
        headers: {'content-type': 'application/json'}
      });
    }
    if (u.includes('generativelanguage.googleapis.com')) {
      return new Response(JSON.stringify({candidates: [{content: {parts: [{text: 'ok'}]}}]}), {
        status: 200,
        headers: {'content-type': 'application/json'}
      });
    }

    // Supabase OpenAPI root
    if (u.endsWith('/rest/v1/') || u.endsWith('/rest/v1')) {
      if (opts.supabaseDown) return new Response('down', {status: 503});
      const rpcs = opts.missingUpsertRpc
        ? {'/rpc/match_irfan_memories': {post: {parameters: [{in: 'body', schema: {properties: {p_owner_id: {}, query_embedding: {}}}}]}}}
        : opts.oldMatchSignature
        ? {
            '/rpc/match_irfan_memories': {post: {parameters: [{in: 'body', schema: {properties: {query_embedding: {}, match_count: {}}}}]}},
            '/rpc/jarvis_upsert_memory': {post: {parameters: [{in: 'body', schema: {properties: {p_owner_id: {}, p_fact: {}}}}]}}
          }
        : {
            '/rpc/match_irfan_memories': {post: {parameters: [{in: 'body', schema: {properties: {p_owner_id: {}, query_embedding: {}}}}]}},
            '/rpc/jarvis_upsert_memory': {post: {parameters: [{in: 'body', schema: {properties: {p_owner_id: {}, p_fact: {}}}}]}},
            '/rpc/jarvis_memory_schema_status': {post: {parameters: []}}
          };
      return new Response(JSON.stringify({
        paths: {'/memories': {get: {}}, '/conversation_summaries': {get: {}}, ...rpcs},
        definitions: {
          memories: {properties: {id: {}, owner_id: {}, fact: {}, fact_norm: {}}},
          conversation_summaries: {properties: {id: {}, owner_id: {}, summary: {}, summary_hash: {}}}
        }
      }), {status: 200});
    }

    // Supabase read-only schema status RPC
    if (u.endsWith('/rpc/jarvis_memory_schema_status')) {
      if (opts.missingUpsertRpc || opts.oldMatchSignature) {
        return new Response(JSON.stringify({error: 'not found'}), {status: 404});
      }
      return new Response(JSON.stringify({
        memories_table: true,
        summaries_table: true,
        memories_rls: opts.rlsDisabled ? false : true,
        summaries_rls: opts.rlsDisabled ? false : true,
        policies: opts.insecurePolicy
          ? [
              {table: 'memories', name: 'service_role_all_memories'},
              {table: 'memories', name: 'authenticated_select_memories'},
              {table: 'conversation_summaries', name: 'service_role_all_summaries'}
            ]
          : [
              {table: 'memories', name: 'service_role_all_memories'},
              {table: 'conversation_summaries', name: 'service_role_all_summaries'}
            ],
        indexes: ['memories_embedding_hnsw_idx', 'memories_owner_fact_norm_uidx'],
        rpcs: [
          {name: 'match_irfan_memories', args: 'query_embedding vector, p_owner_id text, match_count integer, similarity_threshold double precision'},
          {name: 'jarvis_upsert_memory', args: 'p_owner_id text, p_fact text, p_importance double precision, p_embedding vector'}
        ],
        memories_count: 5,
        summaries_count: 2,
        null_owner_count: 0,
        duplicate_normalized_facts: 0,
        duplicate_trim_facts: 0,
        distinct_legacy_user_ids: opts.dbOwners || ['owner-irfan'],
        distinct_existing_owner_ids: opts.dbOwners || ['owner-irfan'],
        complete_inspection: true
      }), {status: 200});
    }

    if (u.includes('/rest/v1/memories') || u.includes('/rest/v1/conversation_summaries')) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: {'content-type': 'application/json', 'content-range': '*/0'}
      });
    }

    return new Response(JSON.stringify({ok: true}), {status: 200});
  };
  return {fetchImpl, capturedUrls};
}

test('Doctor reports READY (exit 0) with valid hardened schema + models and NEVER prints secrets or puts key in URL', async () => {
  const mock = makeDoctorMockFetch();
  const res = await runDoctorChecks({
    envOverride: VALID_ENV,
    checkBinaries: false,
    fetchImpl: mock.fetchImpl,
    nodeVersion: 'v22.14.0'
  });

  assert.equal(res.status, 'READY');
  assert.equal(res.exitCode, 0);
  assert.equal(res.mandatoryFailures.length, 0);
  assert.equal(res.optionalWarnings.length, 0);
  assert.equal(res.databaseReadiness?.hardenedSchemaReady, true);

  const fullText = res.lines.map(l => l.message).join('\n');
  assert.doesNotMatch(fullText, /a_very_secure/);
  assert.doesNotMatch(fullText, /test_gemini_secret/);
  assert.doesNotMatch(fullText, /test_supabase_service_role/);
  assert.match(fullText, /APP_TOKEN: PRESENT/);
});

test('Doctor reports READY WITH OPTIONAL WARNINGS (exit 0) when optional integrations are absent or TTS uses fallback', async () => {
  const mock = makeDoctorMockFetch({
    onGemini: async (u) => {
      if (u.includes('/models/gemini-3.8-flash-tts:generateContent')) {
        return new Response(JSON.stringify({error: {message: 'primary TTS unavailable'}}), {status: 404});
      }
      if (u.includes(':embedContent')) {
        return new Response(JSON.stringify({embedding: {values: new Array(768).fill(0.01)}}), {status: 200});
      }
      return new Response(JSON.stringify({candidates: [{content: {parts: [{text: 'ok'}]}}]}), {status: 200});
    }
  });
  const res = await runDoctorChecks({
    envOverride: {
      APP_TOKEN: VALID_ENV.APP_TOKEN,
      GEMINI_API_KEY: VALID_ENV.GEMINI_API_KEY,
      GEMINI_TTS_MODEL: 'gemini-3.8-flash-tts',
      SUPABASE_URL: VALID_ENV.SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: VALID_ENV.SUPABASE_SERVICE_ROLE_KEY,
      JARVIS_OWNER_ID: VALID_ENV.JARVIS_OWNER_ID
    },
    checkBinaries: false,
    fetchImpl: mock.fetchImpl,
    nodeVersion: 'v22.14.0'
  });

  assert.equal(res.status, 'READY WITH OPTIONAL WARNINGS');
  assert.equal(res.exitCode, 0);
  assert.ok(res.optionalWarnings.some(w => w.includes('fallback "gemini-3.8-flash-lite-tts" verified')));
});

test('Doctor reports BLOCKED (exit 1) when hardened memory schema, RPC, signature, RLS, or policy is missing/incorrect', async () => {
  for (const [label, opts] of [
    ['missing jarvis_upsert_memory RPC', {missingUpsertRpc: true}],
    ['outdated match_irfan_memories signature', {oldMatchSignature: true}],
    ['RLS disabled', {rlsDisabled: true}],
    ['insecure authenticated_select policy', {insecurePolicy: true}],
    ['owner ID mismatch between JARVIS_OWNER_ID and DB owner_id', {dbOwners: ['different-owner-uuid']}]
  ]) {
    const mock = makeDoctorMockFetch(opts);
    const res = await runDoctorChecks({
      envOverride: VALID_ENV,
      checkBinaries: false,
      fetchImpl: mock.fetchImpl,
      nodeVersion: 'v22.14.0'
    });
    assert.equal(res.status, 'BLOCKED', `Must be BLOCKED on: ${label}`);
    assert.equal(res.exitCode, 1);
    assert.equal(res.databaseReadiness?.hardenedSchemaReady, false);
  }

  // Missing JARVIS_OWNER_ID (when memory is NOT disabled) must BLOCK
  const noOwnerEnv = {...VALID_ENV};
  delete noOwnerEnv.JARVIS_OWNER_ID;
  const noOwnerRes = await runDoctorChecks({
    envOverride: noOwnerEnv,
    checkBinaries: false,
    fetchImpl: makeDoctorMockFetch().fetchImpl,
    nodeVersion: 'v22.14.0'
  });
  assert.equal(noOwnerRes.status, 'BLOCKED');
  assert.equal(noOwnerRes.exitCode, 1);
  assert.ok(noOwnerRes.mandatoryFailures.some(f => f.includes('JARVIS_OWNER_ID')));
});

test('Doctor reports degraded mode (READY WITH OPTIONAL WARNINGS) when JARVIS_MEMORY_DISABLED=true', async () => {
  const mock = makeDoctorMockFetch({missingUpsertRpc: true});
  const res = await runDoctorChecks({
    envOverride: {...VALID_ENV, JARVIS_MEMORY_DISABLED: 'true'},
    checkBinaries: false,
    fetchImpl: mock.fetchImpl,
    nodeVersion: 'v22.14.0'
  });
  assert.equal(res.status, 'READY WITH OPTIONAL WARNINGS');
  assert.equal(res.exitCode, 0);
  assert.ok(res.optionalWarnings.some(w => w.includes('JARVIS_MEMORY_DISABLED=true')));
});

test('Doctor reports BLOCKED (exit 1) on obsolete text-embedding-004, missing/invalid secrets, or network timeout', async () => {
  const obsoleteRes = await runDoctorChecks({
    envOverride: {...VALID_ENV, GEMINI_EMBED_MODEL: 'text-embedding-004'},
    checkBinaries: false,
    fetchImpl: makeDoctorMockFetch().fetchImpl,
    nodeVersion: 'v22.14.0'
  });
  assert.equal(obsoleteRes.status, 'BLOCKED');
  assert.ok(obsoleteRes.mandatoryFailures.some(f => f.includes('obsolete')));

  const timeoutRes = await runDoctorChecks({
    envOverride: VALID_ENV,
    checkBinaries: false,
    fetchImpl: makeDoctorMockFetch({
      onGemini: async () => { throw new Error('The operation was aborted due to timeout'); }
    }).fetchImpl,
    nodeVersion: 'v22.14.0'
  });
  assert.equal(timeoutRes.status, 'BLOCKED');
  assert.equal(timeoutRes.exitCode, 1);

  const weakRes = await runDoctorChecks({
    envOverride: {APP_TOKEN: 'short', GEMINI_API_KEY: VALID_ENV.GEMINI_API_KEY, SUPABASE_URL: 'http://bad.local', SUPABASE_SERVICE_ROLE_KEY: VALID_ENV.SUPABASE_SERVICE_ROLE_KEY},
    checkBinaries: false,
    fetchImpl: makeDoctorMockFetch().fetchImpl,
    nodeVersion: 'v22.14.0'
  });
  assert.equal(weakRes.status, 'BLOCKED');
  assert.equal(weakRes.exitCode, 1);
});

test('CLI scripts/doctor.mjs exits with nonzero code (1) and prints BLOCKED when mandatory config is absent', () => {
  const rootDir = path.resolve(process.cwd(), '../..');
  const scriptPath = path.join(rootDir, 'scripts', 'doctor.mjs');
  const child = spawnSync(process.execPath, [scriptPath], {
    cwd: process.env.TEMP || '/tmp',
    env: {
      PATH: process.env.PATH,
      PROGRAMFILES: process.env.PROGRAMFILES || '',
      'PROGRAMFILES(X86)': process.env['PROGRAMFILES(X86)'] || '',
      LOCALAPPDATA: process.env.LOCALAPPDATA || '',
      SYSTEMROOT: process.env.SYSTEMROOT || ''
    },
    encoding: 'utf8',
    timeout: 15000
  });
  assert.equal(child.status, 1);
  assert.match(child.stdout, /STATUS:\s+BLOCKED/);
});
