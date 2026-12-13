/**
 * P7 Test Suite: UI HUD Directives & Subsystem Matrix
 * Verifies natural language smart notification queries ("What did I miss?", "Turn on/off DND")
 * and HUD subsystem status matrix mappings.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('P7: Iron Man HUD Directives & Accessibility', () => {
  let originalWindow;

  before(() => {
    originalWindow = globalThis.window;
  });

  after(() => {
    globalThis.window = originalWindow;
  });

  it('handles "What did I miss?" spoken digest directive in agent-loop', async () => {
    const { runAgentLoop } = await import('../lib/agent-loop.ts');

    let digestCalled = false;
    globalThis.window = {
      jarvis: {
        notificationsDigest: async () => {
          digestCalled = true;
          return {
            totalUnread: 2,
            urgentCount: 1,
            highCount: 0,
            spoken: 'You have 2 unread notifications, including 1 urgent item from Security Center.'
          };
        }
      }
    };

    const res = await runAgentLoop({
      message: 'What did I miss?',
      tools: [],
      propose: async () => ({}),
      requestBackend: async () => ({})
    });

    assert.ok(digestCalled, 'notificationsDigest should have been invoked on native bridge');
    assert.ok(res.spokenReply.includes('You have 2 unread notifications'), 'Spoken output must contain digest content');
  });

  it('handles "Turn on do not disturb" and "Turn off do not disturb" directives', async () => {
    const { runAgentLoop } = await import('../lib/agent-loop.ts');

    let dndState = null;
    globalThis.window = {
      jarvis: {
        notificationsSetDnd: async (val) => {
          dndState = val;
          return true;
        }
      }
    };

    const onRes = await runAgentLoop({
      message: 'Turn on do not disturb',
      tools: [],
      propose: async () => ({}),
      requestBackend: async () => ({})
    });

    assert.strictEqual(dndState, true, 'DND should have been enabled');
    assert.ok(onRes.spokenReply.toLowerCase().includes('do not disturb') && onRes.spokenReply.toLowerCase().includes('activated'), 'Confirmation spoken for DND ON');

    const offRes = await runAgentLoop({
      message: 'Turn off do not disturb mode',
      tools: [],
      propose: async () => ({}),
      requestBackend: async () => ({})
    });

    assert.strictEqual(dndState, false, 'DND should have been disabled');
    assert.ok(offRes.spokenReply.toLowerCase().includes('do not disturb') && offRes.spokenReply.toLowerCase().includes('deactivated'), 'Confirmation spoken for DND OFF');
  });

  it('verifies globals.css enforces prefers-reduced-motion for Iron Man HUD animations', () => {
    const cssPath = path.resolve(__dirname, '../app/globals.css');
    const cssContent = fs.readFileSync(cssPath, 'utf8');

    assert.ok(cssContent.includes('@media (prefers-reduced-motion: reduce)'), 'globals.css must contain prefers-reduced-motion media query');
    assert.ok(cssContent.includes('animation-duration: 0.01ms'), 'Animations must be nulled under reduced motion');
  });

  it('verifies the simplified HUD avoids fake subsystem states and keeps voice controls discoverable', () => {
    const hudPath = path.resolve(__dirname, '../components/IronManHud.tsx');
    const hudContent = fs.readFileSync(hudPath, 'utf8');
    const wakePath = path.resolve(__dirname, '../components/WakeWord.tsx');
    const wakeContent = fs.readFileSync(wakePath, 'utf8');

    assert.ok(hudContent.includes('Voice controls'), 'HUD must expose a compact voice control section');
    assert.ok(hudContent.includes('Wake-word status and microphone controls stay visible'), 'HUD must direct users to the live wake status');
    assert.ok(!hudContent.includes('WAKE DETECTOR') && !hudContent.includes('FFMPEG ENGINE'), 'HUD must not display static subsystem indicators as if they were live');
    assert.ok(wakeContent.includes('wakeStatus') && wakeContent.includes('onWakeEvent'), 'Wake UI must consume native wake service status and lifecycle events');
    assert.ok(wakeContent.includes('audio/webm') && wakeContent.includes('15000'), 'Wake command capture must be bounded and produce a supported audio recording');
  });});
