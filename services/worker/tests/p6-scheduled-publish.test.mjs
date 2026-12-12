import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve, dirname} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const workerSrc = resolve(__dir, '../src/index.js');
const workerUrl = pathToFileURL(workerSrc).href;

const MOCK_ENV = {
  APP_TOKEN: 'test-secret-token',
  GEMINI_API_KEY: 'test-gemini-key',
  SUPABASE_URL: 'https://test.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  ALLOWED_ORIGINS: '*'
};

const AUTH_HEADERS = {
  'content-type': 'application/json',
  'authorization': 'Bearer ' + MOCK_ENV.APP_TOKEN
};

async function computeSha256(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(x => x.toString(16).padStart(2, '0')).join('');
}

test('P6-1 Worker: Create scheduled task with action_type="video_pipeline"', async () => {
  let createdRow = null;
  const env = {...MOCK_ENV};

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    createdRow = {id: 'task_pipe_1', ...body};
    return new Response(JSON.stringify([createdRow]), {
      status: 201,
      headers: {'content-type': 'application/json'}
    });
  };

  try {
    const {default: worker} = await import(workerUrl);
    const req = new Request('https://jarvis.example.com/tasks', {
      method: 'POST',
      headers: AUTH_HEADERS,
      body: JSON.stringify({
        title: 'Daily Auto-Draft Pipeline Render',
        schedule_type: 'daily',
        schedule_value: '08:00',
        action_type: 'video_pipeline',
        execution_target: 'pc',
        action_config: {
          project_id: 'proj_alpha_reel',
          export_preset: 'reels'
        }
      })
    });

    const res = await worker.fetch(req, env);
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.action_type, 'video_pipeline');
    assert.equal(data.execution_target, 'pc');
    assert.equal(data.action_config.project_id, 'proj_alpha_reel');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('P6-2 Worker: Create scheduled task with action_type="publish" and frozen content hash', async () => {
  let createdRow = null;
  const env = {...MOCK_ENV};

  const platform = 'youtube';
  const videoFile = 'C:\\media\\showcase.mp4';
  const title = 'Iron Man Autonomous HUD Flight Test';
  const contentHash = await computeSha256(`publish:${platform}:${videoFile}:${title}`);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    createdRow = {id: 'task_pub_1', ...body};
    return new Response(JSON.stringify([createdRow]), {
      status: 201,
      headers: {'content-type': 'application/json'}
    });
  };

  try {
    const {default: worker} = await import(workerUrl);
    const req = new Request('https://jarvis.example.com/tasks', {
      method: 'POST',
      headers: AUTH_HEADERS,
      body: JSON.stringify({
        title: `Publish: ${title}`,
        schedule_type: 'once',
        schedule_value: '20:00',
        action_type: 'publish',
        execution_target: 'pc',
        action_config: {
          platform,
          video_file: videoFile,
          title,
          privacy: 'private',
          is_aigc: true,
          pre_approved: true,
          content_hash: contentHash
        }
      })
    });

    const res = await worker.fetch(req, env);
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.action_type, 'publish');
    assert.equal(data.action_config.content_hash, contentHash);
    assert.equal(data.action_config.pre_approved, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('P6-3 Worker: Tamper detection invalidates pre-approval when publish metadata changes', async () => {
  let updatedRow = null;
  const env = {...MOCK_ENV};

  const platform = 'youtube';
  const videoFile = 'C:\\media\\showcase.mp4';
  const originalTitle = 'Iron Man Autonomous HUD Flight Test';
  const originalHash = await computeSha256(`publish:${platform}:${videoFile}:${originalTitle}`);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    updatedRow = {id: 'task_pub_1', ...body};
    return new Response(JSON.stringify([updatedRow]), {
      status: 200,
      headers: {'content-type': 'application/json'}
    });
  };

  try {
    const {default: worker} = await import(workerUrl);
    const taskId = 'a0000000-0000-0000-0000-000000000001';

    // Update with modified title but keeping originalHash -> should trigger invalidation
    const req = new Request(`https://jarvis.example.com/tasks/${taskId}`, {
      method: 'PATCH',
      headers: AUTH_HEADERS,
      body: JSON.stringify({
        action_type: 'publish',
        action_config: {
          platform,
          video_file: videoFile,
          title: 'Modified Title Without Re-Approval',
          pre_approved: true,
          content_hash: originalHash
        }
      })
    });

    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    const data = await res.json();

    // Verify pre_approved was stripped to false
    assert.equal(data.action_config.pre_approved, false, 'Pre-approval must be revoked on content mismatch');
    assert.ok(data.action_config.invalidated_reason.includes('Content modified after approval'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('P6-4 Worker: Tamper detection retains pre-approval when content hash matches updated content', async () => {
  let updatedRow = null;
  const env = {...MOCK_ENV};

  const platform = 'instagram';
  const videoFile = 'C:\\media\\reel.mp4';
  const title = 'Verified Reel';
  const validHash = await computeSha256(`publish:${platform}:${videoFile}:${title}`);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    updatedRow = {id: 'task_pub_2', ...body};
    return new Response(JSON.stringify([updatedRow]), {
      status: 200,
      headers: {'content-type': 'application/json'}
    });
  };

  try {
    const {default: worker} = await import(workerUrl);
    const taskId = 'a0000000-0000-0000-0000-000000000002';

    const req = new Request(`https://jarvis.example.com/tasks/${taskId}`, {
      method: 'PATCH',
      headers: AUTH_HEADERS,
      body: JSON.stringify({
        action_type: 'publish',
        action_config: {
          platform,
          video_file: videoFile,
          title,
          pre_approved: true,
          content_hash: validHash
        }
      })
    });

    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    const data = await res.json();

    // Pre-approval must remain true
    assert.equal(data.action_config.pre_approved, true);
    assert.equal(data.action_config.invalidated_reason, undefined);
  } finally {
    globalThis.fetch = origFetch;
  }
});
