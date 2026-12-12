// Unit & integration tests for JARVIS P5 Video Router, Prompt Director,
// Auto-Draft Ingest, Timeline Model, and Honest FFmpeg Limitations.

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

test('P5 Video Router: routes free/local/ffmpeg to local engine with zero cloud cost', async () => {
  const {ctx} = createMockContext('Use free local ffmpeg to edit video of my podcast');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  assert.ok(res.finalReply.includes('Free Local FFmpeg Engine'));
  assert.ok(res.finalReply.includes('Zero cloud cost'));
  assert.equal(res.diagnosticStage, 'VIDEO: ROUTED TO LOCAL FFMPEG');
});

test('P5 Video Router: routes paid/fal/ai to fal.ai and requires approval on cost estimate', async () => {
  const {ctx} = createMockContext('Generate a paid video with fal of a sports car in neon rain');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, false);
  assert.ok(res.confirmationRequired);
  assert.equal(res.confirmationRequired.tool, 'fal_video_generate');
  assert.equal(res.confirmationRequired.args.estimateUsd, 0.50);
  assert.ok(res.finalReply.includes('Estimated Cost: **USD $0.50**'));
  assert.ok(res.finalReply.includes('Please approve'));
  assert.equal(res.diagnosticStage, 'VIDEO: ROUTED TO FAL.AI (APPROVAL REQUIRED)');
});

test('P5 Video Router: asks once when video engine intent is unspecified', async () => {
  const {ctx} = createMockContext('Create a video about alpine mountain peaks');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  assert.ok(res.finalReply.includes('Would you like to use the **free local FFmpeg video engine**'));
  assert.ok(res.finalReply.includes('paid fal.ai generative engine'));
  assert.ok(res.spokenReply.includes('free local FFmpeg'));
  assert.equal(res.diagnosticStage, 'VIDEO: ROUTER CLARIFICATION REQUESTED');
});

test('P5 Prompt Director: expands vague idea into cinematography brief showing original vs rewritten prompt', async () => {
  const {ctx} = createMockContext('Director prompt: A cybernetic detective in a foggy alley');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  assert.ok(res.finalReply.includes('Director Prompt Expansion'));
  assert.ok(res.finalReply.includes('ORIGINAL REQUEST:'));
  assert.ok(res.finalReply.includes('A cybernetic detective in a foggy alley'));
  assert.ok(res.finalReply.includes('REWRITTEN CINEMATIC BRIEF:'));
  assert.ok(res.finalReply.includes('35mm Anamorphic'));
  assert.ok(res.finalReply.includes('Golden hour'));
  assert.ok(res.finalReply.includes('NEGATIVE PROMPT:'));
  assert.equal(res.diagnosticStage, 'VIDEO: PROMPT DIRECTOR EXPANSION');
});

test('P5 Prompt Director: handles "make it cinematic" standalone command', async () => {
  const {ctx} = createMockContext('make it cinematic');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  assert.ok(res.finalReply.includes('Director Prompt Expansion'));
  assert.ok(res.finalReply.includes('REWRITTEN CINEMATIC BRIEF:'));
  assert.equal(res.diagnosticStage, 'VIDEO: PROMPT DIRECTOR EXPANSION');
});

test('P5 Incremental Edits: "make it shorter" applies 25% duration trim', async () => {
  const {ctx} = createMockContext('make it shorter');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  assert.ok(res.finalReply.includes('trimming 25%'));
  assert.ok(res.finalReply.includes('new project version'));
  assert.equal(res.diagnosticStage, 'VIDEO: TIMELINE INCREMENTAL EDIT (SHORTER)');
});

test('P5 Incremental Edits: "make it punchier" applies 1.25x tempo and tight cuts', async () => {
  const {ctx} = createMockContext('make it punchier');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  assert.ok(res.finalReply.includes('1.25x speed ramps'));
  assert.ok(res.finalReply.includes('tightening in/out points'));
  assert.equal(res.diagnosticStage, 'VIDEO: TIMELINE INCREMENTAL EDIT (PUNCHIER)');
});

test('P5 Honest Limitations: explains clearly what FFmpeg cannot do', async () => {
  const {ctx} = createMockContext('what can ffmpeg not do');
  const res = await runAgentLoop(ctx);

  assert.equal(res.done, true);
  assert.ok(res.finalReply.includes('Honest Breakdown of FFmpeg Capabilities'));
  assert.ok(res.finalReply.includes('What FFmpeg CAN do:'));
  assert.ok(res.finalReply.includes('What FFmpeg CANNOT do:'));
  assert.ok(res.finalReply.includes('CANNOT generate new visual content from text'));
  assert.ok(res.finalReply.includes('CANNOT synthesize true semantic AI B-roll'));
  assert.ok(res.spokenReply.includes('It cannot generate new pixels or imagine AI B-roll'));
  assert.equal(res.diagnosticStage, 'VIDEO: HONEST LIMITATIONS DISCLOSED');
});
