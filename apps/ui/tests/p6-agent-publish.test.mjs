// Unit & integration tests for JARVIS P6 Social Publisher, Honest Platform Requirements,
// Review Before Publish Preview Cards, and Scheduled Video Pipelines.

import test from 'node:test';
import assert from 'node:assert/strict';
import {runAgentLoop} from '../lib/agent-loop.ts';

function createMockContext(message, overrides = {}) {
  const proposals = [];
  const diagnostics = [];
  const backendCalls = [];

  const propose = overrides.propose || (async (name, args) => {
    proposals.push({name, args});
    return {status: 'ok', verified: true};
  });

  const requestBackend = overrides.requestBackend || (async (route, init) => {
    backendCalls.push({route, init});
    return {ok: true};
  });

  const ctx = {
    message,
    tools: [
      {name: 'open_app', risk: 'SAFE', description: 'Launch an app'},
      {name: 'fal_video_generate', risk: 'CONFIRM', description: 'Generate paid video via fal.ai'}
    ],
    propose,
    requestBackend,
    onDiagnostic: (msg) => diagnostics.push(msg)
  };

  return {ctx, proposals, diagnostics, backendCalls};
}

test('P6-1 Agent: Truthful Platform Requirements and Account Blockers Inquiry', async () => {
  const {ctx} = createMockContext('What are the publishing requirements and what blocks automatic posting for a personal developer account?');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  // YouTube Data API verification
  assert.ok(res.finalReply.includes('1,600 units'), 'Must disclose 1,600 quota units cost for YouTube');
  assert.ok(res.finalReply.includes('forced to PRIVATE status'), 'Must disclose unverified Google Cloud project private forcing');

  // Instagram Graph API verification
  assert.ok(res.finalReply.includes('Instagram Business or Creator account linked to a verified Facebook Page'));
  assert.ok(res.finalReply.includes('public HTTPS URL'));
  assert.ok(res.finalReply.includes('Supabase Storage'));
  assert.ok(res.finalReply.includes('deletes it immediately after Meta finishes ingesting'));

  // TikTok Content Posting API verification
  assert.ok(res.finalReply.includes('is_aigc: true'), 'Must disclose mandatory TikTok AIGC labeling');
  assert.ok(res.finalReply.includes('privacy_level: SELF_ONLY'), 'Must disclose unaudited TikTok app private restriction');

  assert.equal(res.diagnosticStage, 'PUBLISHING: OFFICIAL PLATFORM REQUIREMENTS');
});

test('P6-2 Agent: Scheduled Video Publishing generates Preview Card with Frozen SHA-256 Hash', async () => {
  const {ctx} = createMockContext('Schedule publish of "C:\\Videos\\hud_demo.mp4" to YouTube at 8 PM: Iron Man Mark 85 HUD Showcase');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, false, 'Done must be false while awaiting confirmation');
  assert.ok(res.confirmationRequired, 'Must require confirmation preview card before scheduling');
  assert.equal(res.confirmationRequired.tool, 'schedule_publish');
  assert.equal(res.confirmationRequired.args.platform, 'youtube');
  assert.equal(res.confirmationRequired.args.videoFile, 'C:\\Videos\\hud_demo.mp4');
  assert.equal(res.confirmationRequired.args.title, 'Iron Man Mark 85 HUD Showcase');
  assert.equal(res.confirmationRequired.args.mode, 'review_before_publish');

  // Verify frozen SHA-256 content hash
  const hash = res.confirmationRequired.args.contentHash;
  assert.ok(hash, 'Must generate contentHash');
  assert.equal(hash.length, 64, 'Must be 64-character SHA-256 hex string');
  assert.ok(res.finalReply.includes(hash.slice(0, 8)), 'Final reply must display hash prefix for user verification');
  assert.ok(res.spokenReply.includes('Please approve the scheduled video publish to youtube'));
});

test('P6-3 Agent: Scheduled Video Pipeline triggers local rendering schedule', async () => {
  const {ctx} = createMockContext('Schedule video pipeline for project "Project Alpha" at 8 AM');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  assert.equal(res.diagnosticStage, 'VIDEO PIPELINE: SCHEDULED EXECUTION');
  assert.ok(res.finalReply.includes('Project Alpha'));
  assert.ok(res.finalReply.includes('Local Windows PC (NVENC/QSV)'));
  assert.ok(res.spokenReply.includes('Scheduled video pipeline for project Project Alpha at 8 AM'));
});

test('P6-4 Agent: Alternative platforms (Instagram Reels and TikTok) supported in natural language', async () => {
  // Instagram Reels
  const {ctx: ctxIg} = createMockContext('Schedule publish of "C:\\Videos\\vertical.mp4" to Instagram at 10 AM: New AI Suit Feature Reel');
  const resIg = await runAgentLoop(ctxIg);
  assert.equal(resIg.done, false);
  assert.equal(resIg.confirmationRequired?.args.platform, 'instagram');

  // TikTok
  const {ctx: ctxTt} = createMockContext('Schedule publish of "C:\\Videos\\clip.mp4" to TikTok at 9 PM: Autonomous Desktop Assistant in Action');
  const resTt = await runAgentLoop(ctxTt);
  assert.equal(resTt.done, false);
  assert.equal(resTt.confirmationRequired?.args.platform, 'tiktok');
  assert.equal(resTt.confirmationRequired?.args.isAigc, true);
});
