import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyGeminiModels} from '../src/index.js';

test('verifyGeminiModels fails loudly when GEMINI_API_KEY is missing', async () => {
  await assert.rejects(
    async () => verifyGeminiModels({}),
    /GEMINI_API_KEY is not configured/
  );
});

test('verifyGeminiModels fails loudly with provider error and guidance when model is not found in AI Studio', async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 404,
          status: 'NOT_FOUND',
          message: 'models/gemini-unreal-99 is not found for API version v1beta'
        }
      }),
      {status: 404, headers: {'content-type': 'application/json'}}
    );

  try {
    await assert.rejects(
      async () =>
        verifyGeminiModels({
          GEMINI_API_KEY: 'test_key',
          GEMINI_MODEL: 'gemini-unreal-99'
        }),
      (err) => {
        assert.match(err.message, /\[LOUD FAILURE\]/);
        assert.match(err.message, /gemini-unreal-99/);
        assert.match(err.message, /Google AI Studio/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('verifyGeminiModels returns verified status for all configured models on 200 responses', async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({candidates: [{content: {parts: [{text: 'pong'}]}}]}), {status: 200, headers: {'content-type': 'application/json'}});

  try {
    const results = await verifyGeminiModels({
      GEMINI_API_KEY: 'test_key',
      GEMINI_MODEL: 'gemini-2.5-flash',
      GEMINI_EMBED_MODEL: 'gemini-embedding-001',
      GEMINI_TTS_MODEL: 'gemini-2.5-flash',
      GEMINI_STT_MODEL: 'gemini-2.5-flash'
    });
    assert.equal(results.length, 4);
    assert.equal(results.every(r => r.verified === true), true);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

import worker, {__resetModelVerifyCooldown} from '../src/index.js';

function mockGemini() {
  const old = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({candidates: [{content: {parts: [{text: 'pong'}]}}], embedding: {values: [0.1]}}), {status: 200, headers: {'content-type': 'application/json'}});
  };
  return {calls: () => calls, restore: () => { globalThis.fetch = old; }};
}
const ENV = {APP_TOKEN: 'owner-secret', GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-2.5-flash'};

test('unauthenticated /models/verify is rejected and makes zero Gemini calls', async () => {
  __resetModelVerifyCooldown();
  const m = mockGemini();
  try {
    const r = await worker.fetch(new Request('https://w.test/models/verify'), ENV, {});
    assert.equal(r.status, 401);
    assert.equal(m.calls(), 0);
  } finally { m.restore(); }
});

test('wrong token and missing APP_TOKEN config are both rejected', async () => {
  __resetModelVerifyCooldown();
  const m = mockGemini();
  try {
    const bad = await worker.fetch(new Request('https://w.test/models/verify', {headers: {authorization: 'Bearer nope'}}), ENV, {});
    assert.equal(bad.status, 401);
    const noCfg = await worker.fetch(new Request('https://w.test/models/verify', {headers: {authorization: 'Bearer undefined'}}), {GEMINI_API_KEY: 'k'}, {});
    assert.equal(noCfg.status, 401);
    assert.equal(m.calls(), 0);
  } finally { m.restore(); }
});

test('unauthenticated /health?check_models=true is rejected; plain /health stays public and makes no Gemini calls', async () => {
  __resetModelVerifyCooldown();
  const m = mockGemini();
  try {
    const r = await worker.fetch(new Request('https://w.test/health?check_models=true'), ENV, {});
    assert.equal(r.status, 401);
    const plain = await worker.fetch(new Request('https://w.test/health'), ENV, {});
    assert.equal(plain.status, 200);
    assert.equal(m.calls(), 0);
  } finally { m.restore(); }
});

test('owner can verify, and rapid repeats are rate limited with Retry-After', async () => {
  __resetModelVerifyCooldown();
  const m = mockGemini();
  try {
    const h = {authorization: 'Bearer owner-secret'};
    const ok = await worker.fetch(new Request('https://w.test/models/verify', {headers: h}), ENV, {});
    assert.equal(ok.status, 200);
    const before = m.calls();
    const again = await worker.fetch(new Request('https://w.test/health?check_models=true', {headers: h}), ENV, {});
    assert.equal(again.status, 429);
    assert.ok(Number(again.headers.get('retry-after')) > 0);
    assert.equal(m.calls(), before);
  } finally { m.restore(); }
});
