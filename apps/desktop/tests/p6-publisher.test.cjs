const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

// Mock electron in require.cache before requiring publisher.js
try {
  const electronPath = require.resolve('electron');
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: {
      app: {
        isPackaged: false,
        getPath: name => path.join(os.tmpdir(), 'jarvis-test', name)
      },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (str) => Buffer.from('mock_encrypted:' + str, 'utf8'),
        decryptString: (buf) => {
          const s = buf.toString('utf8');
          return s.startsWith('mock_encrypted:') ? s.slice('mock_encrypted:'.length) : s;
        }
      },
      shell: {
        openExternal: async () => {}
      }
    }
  };
} catch {}

const {
  OFFICIAL_PLATFORM_REQUIREMENTS,
  publishMetadataSchema,
  publishTaskConfigSchema,
  hashPublishContent,
  defaultPublishingSettings,
  generatePkcePair,
  PublishQueueManager,
  uploadToYouTube,
  uploadToInstagram,
  uploadToTikTok
} = require('../dist/publisher.js');

test('P6-1: Official Platform Requirements and Personal Developer Account Blockers', () => {
  // YouTube Data API v3 verification
  const yt = OFFICIAL_PLATFORM_REQUIREMENTS.youtube;
  assert.ok(yt, 'YouTube requirements must exist');
  assert.strictEqual(yt.quotaCostPerUpload, 1600, 'YouTube videos.insert must document 1,600 quota units cost');
  assert.strictEqual(yt.maxUploadsPerDay, 6, '10,000 daily quota allows maximum ~6 uploads per day');
  assert.ok(yt.unverifiedAppPolicy.includes('forced to PRIVATE status'), 'Unverified Google Cloud projects must disclose forced private status');
  assert.ok(yt.oauthScopes.includes('https://www.googleapis.com/auth/youtube.upload'));

  // Instagram Graph API verification
  const ig = OFFICIAL_PLATFORM_REQUIREMENTS.instagram;
  assert.ok(ig, 'Instagram requirements must exist');
  assert.ok(ig.accountTypeRequirement.includes('Business or Creator account linked to a verified Facebook Page'));
  assert.ok(ig.publicUrlRequirement.includes('publicly accessible HTTPS URL'));
  assert.ok(ig.publicUrlStrategy.includes('authenticated Worker'), 'Upload must go through the authenticated Worker (service-role key never on the desktop)');
  assert.ok(ig.publicUrlStrategy.includes('signed read URL'));
  assert.ok(ig.publicUrlStrategy.includes('deletes the temporary object after the publish attempt'));
  assert.ok(ig.containerFlow.includes('FINISHED'));

  // TikTok Content Posting API verification
  const tt = OFFICIAL_PLATFORM_REQUIREMENTS.tiktok;
  assert.ok(tt, 'TikTok requirements must exist');
  assert.ok(tt.unverifiedAppPolicy.includes('SELF_ONLY'));
  assert.ok(tt.aiContentDisclosure.includes('is_aigc: true'));
});

test('P6-2: Cryptographic Content Hash & Tamper Invalidation', () => {
  const hash1 = hashPublishContent('youtube', 'C:/videos/reel.mp4', 'JARVIS Demo');
  assert.strictEqual(typeof hash1, 'string');
  assert.strictEqual(hash1.length, 64, 'Must be valid 64-character SHA-256 hex string');

  // Determinism
  const hash2 = hashPublishContent('youtube', 'C:/videos/reel.mp4', 'JARVIS Demo');
  assert.strictEqual(hash1, hash2, 'Identical content must yield identical hash');

  // Case normalization for platform
  const hashUpper = hashPublishContent('YOUTUBE', 'C:/videos/reel.mp4', 'JARVIS Demo');
  assert.strictEqual(hash1, hashUpper, 'Platform name must be normalized');

  // Modification invalidation
  const hashTamperedTitle = hashPublishContent('youtube', 'C:/videos/reel.mp4', 'Different Title');
  assert.notStrictEqual(hash1, hashTamperedTitle, 'Title change must invalidate hash');

  const hashTamperedPath = hashPublishContent('youtube', 'C:/videos/malicious.mp4', 'JARVIS Demo');
  assert.notStrictEqual(hash1, hashTamperedPath, 'Path change must invalidate hash');

  const hashOtherPlatform = hashPublishContent('tiktok', 'C:/videos/reel.mp4', 'JARVIS Demo');
  assert.notStrictEqual(hash1, hashOtherPlatform, 'Platform change must invalidate hash');
});

test('P6-3: Zod Schemas for Metadata and Scheduled Publish Config', () => {
  const validMetadata = {
    title: 'Autonomous Flight Demonstration',
    description: 'Demonstrating Mark 7 suit HUD flight controls.',
    tags: ['jarvis', 'tech', 'ai'],
    hashtags: ['#ironman', '#tech', '#autonomous'],
    language: 'en',
    privacy: 'private',
    isAigc: true
  };

  const parsed = publishMetadataSchema.parse(validMetadata);
  assert.strictEqual(parsed.title, 'Autonomous Flight Demonstration');
  assert.strictEqual(parsed.isAigc, true);
  assert.strictEqual(parsed.privacy, 'private');

  // Schema defaults
  const minimal = publishMetadataSchema.parse({title: 'Minimal Clip'});
  assert.strictEqual(minimal.privacy, 'private');
  assert.strictEqual(minimal.isAigc, true);
  assert.strictEqual(minimal.language, 'en');

  // Rejection of invalid title
  assert.throws(() => {
    publishMetadataSchema.parse({title: ''});
  });

  // Task config validation
  const validTask = {
    platform: 'youtube',
    videoPath: 'C:/media/demo.mp4',
    metadata: parsed,
    idempotencyKey: 'pub_test_123',
    preApproved: true,
    contentHash: 'a'.repeat(64),
    scheduledTime: '20:00'
  };
  const taskParsed = publishTaskConfigSchema.parse(validTask);
  assert.strictEqual(taskParsed.platform, 'youtube');
  assert.strictEqual(taskParsed.preApproved, true);
});

test('P6-4: PKCE Pair Generation (code_verifier and code_challenge)', () => {
  const pkce = generatePkcePair();
  assert.ok(pkce.verifier, 'Must have code_verifier');
  assert.ok(pkce.challenge, 'Must have code_challenge');
  assert.ok(pkce.verifier.length >= 43 && pkce.verifier.length <= 128, 'Verifier must be between 43 and 128 characters');
  assert.ok(/^[A-Za-z0-9_-]+$/.test(pkce.verifier), 'Verifier must be URL-safe');
  assert.ok(/^[A-Za-z0-9_-]+$/.test(pkce.challenge), 'Challenge must be URL-safe Base64');

  // Uniqueness
  const pkce2 = generatePkcePair();
  assert.notStrictEqual(pkce.verifier, pkce2.verifier, 'Consecutive PKCE verifiers must be distinct');
});

test('P6-5: Default Publishing Safety Settings (Review Before Publish Default)', () => {
  assert.strictEqual(defaultPublishingSettings.reviewBeforePublish.youtube, true);
  assert.strictEqual(defaultPublishingSettings.reviewBeforePublish.instagram, true);
  assert.strictEqual(defaultPublishingSettings.reviewBeforePublish.tiktok, true);

  assert.strictEqual(defaultPublishingSettings.fullyAutomatic.youtube, false);
  assert.strictEqual(defaultPublishingSettings.fullyAutomatic.instagram, false);
  assert.strictEqual(defaultPublishingSettings.fullyAutomatic.tiktok, false);
});

test('P6-6: PublishQueueManager State Lifecycle & Error Propagation', async () => {
  const qm = new PublishQueueManager();

  // Enqueue starts in Scheduled
  const item = await qm.enqueue('task_99', 'youtube', 'C:/renders/test.mp4', {
    title: 'Autonomous System Check',
    privacy: 'private',
    isAigc: true,
    description: '',
    tags: [],
    hashtags: [],
    language: 'en'
  }, '2026-11-05T20:00:00Z');

  assert.strictEqual(item.taskId, 'task_99');
  assert.strictEqual(item.status, 'Scheduled');
  assert.strictEqual(item.platform, 'youtube');

  // Transition to Rendering
  await qm.updateStatus(item.id, 'Rendering');
  let list = await qm.list();
  assert.strictEqual(list.find(q => q.id === item.id).status, 'Rendering');

  // Transition to Ready
  await qm.updateStatus(item.id, 'Ready');
  list = await qm.list();
  assert.strictEqual(list.find(q => q.id === item.id).status, 'Ready');

  // Transition to Uploading with progress
  await qm.updateStatus(item.id, 'Uploading', {progressPercent: 45});
  list = await qm.list();
  const uploading = list.find(q => q.id === item.id);
  assert.strictEqual(uploading.status, 'Uploading');
  assert.strictEqual(uploading.progressPercent, 45);

  // Transition to Published with remote URL
  await qm.updateStatus(item.id, 'Published', {
    progressPercent: 100,
    remoteMediaId: 'yt_abc_123',
    remoteUrl: 'https://youtu.be/yt_abc_123'
  });
  list = await qm.list();
  const published = list.find(q => q.id === item.id);
  assert.strictEqual(published.status, 'Published');
  assert.strictEqual(published.remoteMediaId, 'yt_abc_123');
  assert.strictEqual(published.remoteUrl, 'https://youtu.be/yt_abc_123');

  // Test Failure State with real platform error message
  const failedItem = await qm.enqueue('task_fail', 'instagram', 'C:/renders/bad.mp4', {
    title: 'Fail test',
    privacy: 'private',
    isAigc: true,
    description: '',
    tags: [],
    hashtags: [],
    language: 'en'
  });

  await qm.updateStatus(failedItem.id, 'Failed', {
    error: 'OAuthException (code 100): Unsupported video format or dimensions for Reels container.'
  });
  list = await qm.list();
  const failed = list.find(q => q.id === failedItem.id);
  assert.strictEqual(failed.status, 'Failed');
  assert.ok(failed.error.includes('OAuthException (code 100)'), 'Must preserve real platform error string');

  // Verify list
  assert.ok(list.length >= 2);
});

test('P6-7: Mocked YouTube Resumable Upload (Protocol & Quota Error)', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-yt-test-'));
  const fakeVideo = path.join(tmpDir, 'test.mp4');
  await fs.writeFile(fakeVideo, Buffer.alloc(1024 * 1024, 0x42)); // 1MB fake video

  const origFetch = global.fetch;
  try {
    // 1. Success case
    let step = 0;
    global.fetch = async (url, opts) => {
      step++;
      if (step === 1) {
        // Initial Resumable Session creation
        assert.ok(url.includes('uploadType=resumable'));
        assert.strictEqual(opts.method, 'POST');
        return {
          ok: true,
          status: 200,
          headers: new Headers({
            location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=fake_upload_123'
          }),
          json: async () => ({})
        };
      } else if (step === 2) {
        // Chunked upload
        assert.ok(url.includes('fake_upload_123'));
        assert.strictEqual(opts.method, 'PUT');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'yt_mock_vid_777',
            status: {privacyStatus: 'private'}
          })
        };
      }
      throw new Error('Unexpected fetch call');
    };

    let progressCalled = false;
    const res = await uploadToYouTube(
      {accessToken: 'ya29.mock_token', expiresAt: Date.now() + 3600000},
      fakeVideo,
      {
        title: 'Mocked Upload',
        description: 'Testing resumable',
        tags: [],
        hashtags: [],
        language: 'en',
        privacy: 'private',
        isAigc: true
      },
      (pct) => {
        progressCalled = true;
        assert.ok(pct >= 0 && pct <= 100);
      }
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.remoteMediaId, 'yt_mock_vid_777');
    assert.strictEqual(res.remoteUrl, 'https://youtu.be/yt_mock_vid_777');
    assert.strictEqual(progressCalled, true);

    // 2. Quota Exceeded Error case (403 quotaExceeded)
    global.fetch = async () => {
      return {
        ok: false,
        status: 403,
        text: async () => JSON.stringify({
          error: {
            code: 403,
            message: 'The request cannot be completed because you have exceeded your quota.',
            errors: [{reason: 'quotaExceeded'}]
          }
        }),
        json: async () => ({
          error: {
            code: 403,
            message: 'The request cannot be completed because you have exceeded your quota.',
            errors: [{reason: 'quotaExceeded'}]
          }
        })
      };
    };

    const quotaRes = await uploadToYouTube(
      {accessToken: 'ya29.mock_token', expiresAt: Date.now() + 3600000},
      fakeVideo,
      {
        title: 'Quota Test',
        description: '',
        tags: [],
        hashtags: [],
        language: 'en',
        privacy: 'private',
        isAigc: true
      }
    );

    assert.strictEqual(quotaRes.success, false);
    assert.ok(quotaRes.realPlatformError.includes('quotaExceeded'), 'Must preserve quotaExceeded in realPlatformError');
  } finally {
    global.fetch = origFetch;
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('P6-8: Mocked Instagram Reels Publishing (Worker upload ticket, signed URL, polling, post-publish cleanup)', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-ig-test-'));
  const fakeVideo = path.join(tmpDir, 'reel.mp4');
  await fs.writeFile(fakeVideo, Buffer.alloc(1024 * 512, 0x55));

  const origFetch = global.fetch;
  const calls = [];
  let tempDeleted = false;
  let pollCount = 0;
  const WORKER = 'https://jarvis-worker.example.workers.dev';

  try {
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      calls.push(u);

      if (u === `${WORKER}/publish/instagram/upload-ticket`) {
        assert.strictEqual(opts.headers.Authorization, 'Bearer owner-token');
        return {ok: true, status: 200, json: async () => ({uploadUrl: 'https://storage.example.com/upload/reel?sig=up', objectPath: 'u/reel.mp4'})};
      }
      if (u.startsWith('https://storage.example.com/upload/')) {
        assert.strictEqual(opts.method, 'PUT');
        return {ok: true, status: 200, json: async () => ({})};
      }
      if (u === `${WORKER}/publish/instagram/finish-upload`) {
        assert.deepStrictEqual(JSON.parse(opts.body), {objectPath: 'u/reel.mp4'});
        return {ok: true, status: 200, json: async () => ({signedUrl: 'https://storage.example.com/read/reel.mp4?token=fake_sig'})};
      }
      if (u === `${WORKER}/publish/instagram/delete-temp`) {
        assert.deepStrictEqual(JSON.parse(opts.body), {objectPath: 'u/reel.mp4'});
        tempDeleted = true;
        return {ok: true, status: 200, json: async () => ({})};
      }
      if (u.includes('/17841400000000/media') && !u.includes('media_publish')) {
        assert.ok(u.includes('media_type=REELS'));
        assert.ok(u.includes('fake_sig'), 'Meta must receive the signed read URL');
        return {ok: true, status: 200, json: async () => ({id: 'container_ig_999'})};
      }
      if (u.includes('/container_ig_999?fields=status_code')) {
        pollCount++;
        return {ok: true, status: 200, json: async () => ({status_code: 'FINISHED'})};
      }
      if (u.includes('/17841400000000/media_publish')) {
        assert.ok(u.includes('creation_id=container_ig_999'));
        return {ok: true, status: 200, json: async () => ({id: 'published_ig_reel_888'})};
      }
      throw new Error(`Unexpected fetch call in Instagram test: ${u}`);
    };

    const res = await uploadToInstagram(
      {accessToken: 'EAAB_mock_fb_token', igUserId: '17841400000000', expiresAt: Date.now() + 3600000},
      fakeVideo,
      {title: 'Iron Man Reel', description: 'Flight test caption #reels', tags: [], hashtags: ['#reels'], language: 'en', privacy: 'public', isAigc: true},
      {apiUrl: WORKER, token: 'owner-token'}
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.remoteMediaId, 'published_ig_reel_888');
    assert.ok(pollCount >= 1, 'Must have polled container status');
    assert.strictEqual(tempDeleted, true, 'CRITICAL: temporary video object MUST be deleted through the Worker after publish');
    assert.ok(!calls.some(c => c.includes('/storage/v1/')), 'Desktop must never call Supabase storage directly');
  } finally {
    global.fetch = origFetch;
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('P6-8b: Instagram refuses to run without a Worker connection and cleans up when upload fails', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-ig-test2-'));
  const fakeVideo = path.join(tmpDir, 'reel.mp4');
  await fs.writeFile(fakeVideo, Buffer.alloc(2048, 0x11));
  const meta = {title: 't', description: 'd', tags: [], hashtags: [], language: 'en', privacy: 'private', isAigc: true};
  const tokens = {accessToken: 'x', igUserId: '1784', expiresAt: Date.now() + 3600000};
  const origFetch = global.fetch;
  const WORKER = 'https://jarvis-worker.example.workers.dev';
  let deleted = false;
  try {
    await assert.rejects(() => uploadToInstagram(tokens, fakeVideo, meta, undefined), /authenticated JARVIS backend connection/);

    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.endsWith('/publish/instagram/upload-ticket')) return {ok: true, status: 200, json: async () => ({uploadUrl: 'https://storage.example.com/up', objectPath: 'u/x.mp4'})};
      if (u === 'https://storage.example.com/up') return {ok: false, status: 500, json: async () => ({})};
      if (u.endsWith('/publish/instagram/delete-temp')) { deleted = true; return {ok: true, status: 200, json: async () => ({})}; }
      throw new Error('Unexpected fetch: ' + u);
    };
    await assert.rejects(() => uploadToInstagram(tokens, fakeVideo, meta, {apiUrl: WORKER, token: 't'}), /storage upload failed/);
    assert.strictEqual(deleted, true, 'Temp object cleanup must run after a failed upload');
  } finally {
    global.fetch = origFetch;
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('P6-9: Mocked TikTok Content Posting API (Direct Upload & AIGC Disclosure)', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-tt-test-'));
  const fakeVideo = path.join(tmpDir, 'tiktok.mp4');
  await fs.writeFile(fakeVideo, Buffer.alloc(1024 * 256, 0x77));

  const origFetch = global.fetch;
  let initPayloadChecked = false;
  let chunkUploaded = false;

  try {
    global.fetch = async (url, opts) => {
      const urlStr = String(url);

      // Direct Upload Init
      if (urlStr.includes('/v2/post/publish/video/init/')) {
        const body = JSON.parse(opts.body);
        assert.strictEqual(body.post_info.is_aigc, true, 'TikTok MUST receive is_aigc: true');
        assert.strictEqual(body.post_info.privacy_level, 'SELF_ONLY', 'Unaudited app must use SELF_ONLY');
        initPayloadChecked = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              publish_id: 'tt_publish_id_123',
              upload_url: 'https://upload.tiktokapis.com/chunk_upload_test'
            },
            error: {code: 'ok', message: ''}
          })
        };
      }

      // Chunk PUT
      if (urlStr.includes('upload.tiktokapis.com/chunk_upload_test')) {
        assert.strictEqual(opts.method, 'PUT');
        chunkUploaded = true;
        return {ok: true, status: 200, text: async () => 'OK'};
      }

      // Status polling
      if (urlStr.includes('/v2/post/publish/status/fetch/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              status: 'SUCCESS',
              fail_reason: ''
            },
            error: {code: 'ok', message: ''}
          })
        };
      }

      throw new Error(`Unexpected fetch call in TikTok test: ${urlStr}`);
    };

    const res = await uploadToTikTok(
      {accessToken: 'act.mock_tiktok_token', expiresAt: Date.now() + 3600000},
      fakeVideo,
      {
        title: 'Autonomous TikTok Video',
        description: 'Desktop AI doing real work #fyp',
        tags: [],
        hashtags: ['#fyp', '#tech'],
        language: 'en',
        privacy: 'self_only',
        isAigc: true
      }
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(initPayloadChecked, true);
    assert.strictEqual(chunkUploaded, true);
    assert.strictEqual(res.remoteMediaId, 'tt_publish_id_123');
    assert.strictEqual(res.privacy, 'self_only');
  } finally {
    global.fetch = origFetch;
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});
