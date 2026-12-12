import test from 'node:test';
import assert from 'node:assert/strict';
import {handleVideo} from '../src/video.js';

test('Worker Router: classifies local/free/ffmpeg vs paid/fal/ai vs unspecified', async () => {
  const env = {FAL_KEY: 'mock_key', FAL_DAILY_LIMIT_USD: '5'};

  // 1. Free / Local / FFmpeg
  const localReq = new Request('https://example.com/video/route', {
    method: 'POST',
    body: JSON.stringify({query: 'Use free local ffmpeg to trim and edit my clip'})
  });
  const localRes = await handleVideo(localReq, env, '/video/route');
  assert.equal(localRes.status, 200);
  const localData = await localRes.json();
  assert.equal(localData.engine, 'local');
  assert.equal(localData.requiresClarification, false);

  // 2. Paid / fal / AI generate
  const paidReq = new Request('https://example.com/video/route', {
    method: 'POST',
    body: JSON.stringify({query: 'Generate a video with fal AI of a hypercar in rain'})
  });
  const paidRes = await handleVideo(paidReq, env, '/video/route');
  assert.equal(paidRes.status, 200);
  const paidData = await paidRes.json();
  assert.equal(paidData.engine, 'fal');
  assert.equal(paidData.requiresClarification, false);

  // 3. Unspecified: asks user once
  const unspecReq = new Request('https://example.com/video/route', {
    method: 'POST',
    body: JSON.stringify({query: 'Create a video about marine ecosystems'})
  });
  const unspecRes = await handleVideo(unspecReq, env, '/video/route');
  assert.equal(unspecRes.status, 200);
  const unspecData = await unspecRes.json();
  assert.equal(unspecData.engine, 'unspecified');
  assert.equal(unspecData.requiresClarification, true);
  assert.ok(unspecData.question.includes('free local FFmpeg'));
  assert.ok(unspecData.question.includes('paid fal.ai'));
});

test('Worker Prompt Director: expands raw idea into cinematography brief with original and rewritten prompt', async () => {
  const env = {FAL_KEY: 'mock_key', GEMINI_MODEL: 'gemini-3.8-flash'};
  const mockGemini = async () => ({
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify({
                subject: 'Vintage Aston Martin',
                action: 'speeds along mountain pass with tires smoking on hairpin turn',
                shotType: 'Low-Angle Tracking',
                lens: '35mm Anamorphic',
                cameraMovement: 'Fast Dynamic Orbit',
                lighting: 'Golden hour dramatic sidelight',
                colorGrade: 'Teal and orange with Kodak 2383 look',
                mood: 'High-octane, stylish',
                styleReferences: 'Classic 1970s cinema',
                negativePrompt: 'blurry, oversaturated, deformed, jitter',
                duration: 5,
                aspectRatio: '16:9'
              })
            }
          ]
        }
      }
    ]
  });

  const textOf = (r) => r.candidates[0].content.parts[0].text;

  const req = new Request('https://example.com/video/director', {
    method: 'POST',
    body: JSON.stringify({idea: 'Make a cool car chase video'})
  });

  const res = await handleVideo(req, env, '/video/director', mockGemini, textOf);
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.originalPrompt, 'Make a cool car chase video');
  assert.ok(data.rewrittenPrompt.includes('Vintage Aston Martin'));
  assert.ok(data.rewrittenPrompt.includes('35mm Anamorphic'));
  assert.ok(data.rewrittenPrompt.includes('Golden hour dramatic sidelight'));
  assert.ok(data.negativePrompt.includes('blurry'));
  assert.equal(data.approvalRequired, true);
});

test('Worker fal.ai cost guardrails: calculates estimate and requires approval', async () => {
  const env = {FAL_KEY: 'mock_key', FAL_DAILY_LIMIT_USD: '5', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'mock_key'};

  // Mock fetch for Supabase usage check and insertion
  globalThis.fetch = async (url, opts) => {
    if (url.includes('jarvis_video_usage')) {
      return new Response(JSON.stringify([{estimated_usd: 1.0}]), {status: 200});
    }
    if (url.includes('jarvis_video_jobs')) {
      return new Response(JSON.stringify([{id: 'mock-job-uuid-1234'}]), {status: 200});
    }
    return new Response('{}', {status: 200});
  };

  const req = new Request('https://example.com/video/prepare', {
    method: 'POST',
    body: JSON.stringify({
      kind: 'text',
      prompt: 'Cinematic sunset drone flight over canyon',
      duration: 5,
      resolution: '720p',
      aspectRatio: '16:9'
    })
  });

  const res = await handleVideo(req, env, '/video/prepare');
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.status, 'confirmation_required');
  assert.equal(data.estimateUsd, 0.50); // 5s * $0.10/s
  assert.equal(data.estimateOnly, true);
  assert.equal(data.dailyLimitUsd, 5);
  assert.equal(data.id, 'mock-job-uuid-1234');
});
