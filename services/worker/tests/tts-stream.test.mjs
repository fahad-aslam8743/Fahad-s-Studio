import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const APP_TOKEN = 'test-token-min-32-chars-long-secure-key';
const ENV = {
  APP_TOKEN,
  GEMINI_API_KEY: 'test-key',
  SUPABASE_URL: 'https://fake.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  GEMINI_TTS_MODEL: 'gemini-3.8-flash-tts'
};

function ttsRequest(path, body) {
  return new Request('https://worker.test' + path, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + APP_TOKEN,
      'content-type': 'application/json',
      origin: 'http://localhost:3000'
    },
    body: JSON.stringify(body)
  });
}

function sseAudio(data, trailingBlankLine = true) {
  const event = 'data: ' + JSON.stringify({
    candidates: [{
      content: {
        parts: [{inlineData: {mimeType: 'audio/l16;rate=24000', data}}]
      }
    }]
  });
  return event + (trailingBlankLine ? '\n\n' : '');
}

test('/tts/stream rejects invalid or oversized text', async () => {
  const empty = await worker.fetch(ttsRequest('/tts/stream', {text: ''}), ENV);
  assert.equal(empty.status, 400);

  const tooLong = await worker.fetch(ttsRequest('/tts/stream', {text: 'a'.repeat(3000)}), ENV);
  assert.equal(tooLong.status, 400);
});

test('/tts/stream uses language-specific speech metadata and streams Gemini PCM', async () => {
  const oldFetch = globalThis.fetch;
  const audio = Buffer.from([0, 1, 2, 3]).toString('base64');
  let requestedUrl = '';
  let requestedBody = null;

  globalThis.fetch = async (url, options = {}) => {
    const value = String(url);
    if (value.includes('jarvis_daily_ai_check')) {
      return new Response('true', {status: 200});
    }
    if (value.includes(':streamGenerateContent')) {
      requestedUrl = value;
      requestedBody = JSON.parse(options.body);
      return new Response(sseAudio(audio), {
        status: 200,
        headers: {'content-type': 'text/event-stream'}
      });
    }
    return oldFetch(url, options);
  };

  try {
    const res = await worker.fetch(ttsRequest('/tts/stream', {
      text: 'جی بالکل، میں آپ کی مدد کر سکتا ہوں۔',
      language: 'ur',
      gender: 'male',
      tone: 'formal'
    }), ENV);

    assert.equal(res.status, 200);
    assert.match(requestedUrl, /gemini-3\.8-flash-tts:streamGenerateContent\?alt=sse/);
    const part = requestedBody.contents[0].parts[0];
    assert.equal(part.text, 'جی بالکل، میں آپ کی مدد کر سکتا ہوں۔');
    assert.match(part.speechMetadata.style, /native Pakistani Urdu accent/i);
    assert.match(part.speechMetadata.style, /Do not pronounce Urdu with English phonology/i);
    assert.deepEqual(requestedBody.generationConfig.responseModalities, ['AUDIO']);
    assert.equal(requestedBody.generationConfig.speechConfig.voiceConfig.voice, 'Fenrir');
    assert.equal(requestedBody.generationConfig.speechConfig.languageCode, undefined);

    const output = await res.text();
    assert.match(output, /event: meta/);
    assert.match(output, /event: chunk/);
    assert.ok(output.includes(audio));
    assert.match(output, /event: done/);
    assert.match(output, /"language":"ur"/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('/tts/stream detects Pashto and applies Pashto-native pronunciation instructions', async () => {
  const oldFetch = globalThis.fetch;
  let requestedBody = null;
  const audio = Buffer.from([4, 3, 2, 1]).toString('base64');

  globalThis.fetch = async (url, options = {}) => {
    const value = String(url);
    if (value.includes('jarvis_daily_ai_check')) return new Response('true', {status: 200});
    if (value.includes(':streamGenerateContent')) {
      requestedBody = JSON.parse(options.body);
      return new Response(sseAudio(audio), {
        status: 200,
        headers: {'content-type': 'text/event-stream'}
      });
    }
    return oldFetch(url, options);
  };

  try {
    const res = await worker.fetch(ttsRequest('/tts/stream', {
      text: 'زه له تاسو سره په پښتو خبرې کوم.',
      gender: 'male'
    }), ENV);
    assert.equal(res.status, 200);
    assert.match(requestedBody.contents[0].parts[0].speechMetadata.style, /native Pashto/i);
    assert.match(requestedBody.contents[0].parts[0].speechMetadata.style, /Do not pronounce Pashto with an Urdu or English accent/i);
    assert.equal(requestedBody.generationConfig.speechConfig.languageCode, undefined);
    assert.match(await res.text(), /"language":"ps"/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('/tts/stream retries the current Lite model when the primary TTS model is rate-limited', async () => {
  const oldFetch = globalThis.fetch;
  const audio = Buffer.from([1, 2, 3, 4]).toString('base64');
  const requestedModels = [];

  globalThis.fetch = async (url, options = {}) => {
    const value = String(url);
    if (value.includes('jarvis_daily_ai_check')) return new Response('true', {status: 200});
    if (value.includes(':streamGenerateContent')) {
      const model = value.match(/models\/([^:]+):/)?.[1];
      requestedModels.push(model);
      if (model === 'gemini-3.8-flash-tts') return new Response('quota exceeded', {status: 429});
      return new Response(sseAudio(audio), {
        status: 200,
        headers: {'content-type': 'text/event-stream'}
      });
    }
    return oldFetch(url, options);
  };

  try {
    const res = await worker.fetch(ttsRequest('/tts/stream', {
      text: 'नमस्ते, मैं आपकी सहायता कर सकता हूँ।',
      language: 'hi'
    }), ENV);
    assert.equal(res.status, 200);
    assert.deepEqual(requestedModels, ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']);
    assert.match(await res.text(), /"language":"hi"/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('/tts/stream flushes final Gemini audio event without a trailing blank line', async () => {
  const oldFetch = globalThis.fetch;
  const audio = Buffer.from([9, 8, 7, 6]).toString('base64');

  globalThis.fetch = async (url, options = {}) => {
    const value = String(url);
    if (value.includes('jarvis_daily_ai_check')) return new Response('true', {status: 200});
    if (value.includes(':streamGenerateContent')) {
      return new Response(sseAudio(audio, false), {
        status: 200,
        headers: {'content-type': 'text/event-stream'}
      });
    }
    return oldFetch(url, options);
  };

  try {
    const res = await worker.fetch(ttsRequest('/tts/stream', {
      text: 'میں حاضر ہوں۔',
      language: 'ur'
    }), ENV);
    assert.equal(res.status, 200);
    const output = await res.text();
    assert.ok(output.includes(audio));
    assert.match(output, /event: done/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('/tts/stream falls back to unary GenerateContent while preserving native accent metadata', async () => {
  const oldFetch = globalThis.fetch;
  const audio = Buffer.from([10, 20, 30, 40]).toString('base64');
  let capturedBody = null;
  let streamAttempts = 0;

  globalThis.fetch = async (url, options = {}) => {
    const value = String(url);
    if (value.includes('jarvis_daily_ai_check')) return new Response('true', {status: 200});
    if (value.includes(':streamGenerateContent')) {
      streamAttempts++;
      return new Response('upstream unavailable', {status: 503});
    }
    if (value.includes(':generateContent')) {
      capturedBody = JSON.parse(options.body);
      return new Response(JSON.stringify({
        candidates: [{
          content: {
            parts: [{inlineData: {mimeType: 'audio/wav', data: audio}}]
          }
        }]
      }), {status: 200, headers: {'content-type': 'application/json'}});
    }
    return oldFetch(url, options);
  };

  try {
    const res = await worker.fetch(ttsRequest('/tts/stream', {
      text: 'میں آپ کی مدد کے لیے حاضر ہوں۔',
      language: 'ur'
    }), ENV);
    assert.equal(res.status, 200);
    assert.equal(streamAttempts, 2);
    const part = capturedBody.contents[0].parts[0];
    assert.equal(part.text, 'میں آپ کی مدد کے لیے حاضر ہوں۔');
    assert.match(part.speechMetadata.style, /native Pakistani Urdu accent/i);
    const output = await res.text();
    assert.ok(output.includes(audio));
    assert.match(output, /"fallback":true/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('unary /tts uses the current Gemini GenerateContent API and language accent metadata', async () => {
  const oldFetch = globalThis.fetch;
  const audio = Buffer.from([10, 20, 30, 40]).toString('base64');
  let capturedBody = null;
  let capturedUrl = '';

  globalThis.fetch = async (url, options = {}) => {
    const value = String(url);
    if (value.includes('jarvis_daily_ai_check')) return new Response('true', {status: 200});
    if (value.includes(':generateContent')) {
      capturedUrl = value;
      capturedBody = JSON.parse(options.body);
      return new Response(JSON.stringify({
        candidates: [{
          content: {
            parts: [{inlineData: {mimeType: 'audio/wav', data: audio}}]
          }
        }]
      }), {status: 200, headers: {'content-type': 'application/json'}});
    }
    return oldFetch(url, options);
  };

  try {
    const res = await worker.fetch(ttsRequest('/tts', {
      text: 'नमस्ते',
      language: 'hi',
      voice: 'Kore'
    }), ENV);
    assert.equal(res.status, 200);
    assert.match(capturedUrl, /gemini-3\.8-flash-tts:generateContent/);
    assert.equal(capturedBody.contents[0].parts[0].text, 'नमस्ते');
    assert.match(capturedBody.contents[0].parts[0].speechMetadata.style, /native Hindi accent/i);
    assert.equal(capturedBody.generationConfig.speechConfig.languageCode, 'hi-IN');
    const data = await res.json();
    assert.equal(data.pcm, audio);
    assert.equal(data.language, 'hi');
    assert.equal(data.voice, 'Kore');
  } finally {
    globalThis.fetch = oldFetch;
  }
});
