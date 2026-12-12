import test from 'node:test';
import assert from 'node:assert/strict';
import {runAgentLoop} from '../lib/agent-loop.ts';
import {resolveIntent, isActionOrToolRequest, stripConversationalLead} from '../lib/intent-router.ts';
import {SpeechChunker, formatTextForFastSpeech} from '../lib/speech-chunker.ts';
import {parseAudioChunkBytes} from '../lib/audio-streamer.ts';
import {getDistanceFromBottom, isNearBottom, computeNextContainerScrollTop} from '../lib/chat-scroll.ts';
import {resolveInteractiveLanguage, parseLanguageSwitchCommand} from '../lib/language-detector.ts';

function makeAgentCtx(message, overrides = {}) {
  const proposals = [];
  const diagnostics = [];
  const backendCalls = [];

  const propose =
    overrides.propose ||
    (async (name, args) => {
      proposals.push({name, args});
      // Mimic real Electron IPC `{ status: 'completed', result: ... }` wrapper
      return {
        status: 'completed',
        result: {
          status: 'opened',
          verified: true,
          reusedTab: false,
          actualState: `Executed ${name}`
        }
      };
    });

  const requestBackend =
    overrides.requestBackend ||
    (async (route) => {
      backendCalls.push(route);
      return {messages: [], spoken: 'No unread emails.'};
    });

  return {
    proposals,
    diagnostics,
    backendCalls,
    ctx: {
      message,
      tools: [],
      propose,
      requestBackend,
      onDiagnostic: (l) => diagnostics.push(l)
    }
  };
}

test.describe('Intelligent Routing: Websites vs Desktop Apps', () => {
  test('website requests without "on web" route to browser and NEVER call open_app', async () => {
    const cases = [
      {cmd: 'open youtube', expectedTool: 'browser_open', expectedHost: 'youtube.com'},
      {cmd: 'open youtube on web', expectedTool: 'browser_open', expectedHost: 'youtube.com'},
      {cmd: 'open google', expectedTool: 'browser_open', expectedHost: 'google.com'},
      {cmd: 'open facebook', expectedTool: 'browser_open', expectedHost: 'facebook.com'},
      {cmd: 'open github', expectedTool: 'browser_open', expectedHost: 'github.com'},
      {cmd: 'visit wikipedia.org', expectedTool: 'browser_open', expectedHost: 'wikipedia.org'},
      {cmd: 'open whatsapp', expectedTool: 'whatsapp_open'},
      {cmd: 'open whatsapp web', expectedTool: 'whatsapp_open'},
      {cmd: 'open gmail', expectedTool: 'gmail_open'}
    ];

    for (const c of cases) {
      const {ctx, proposals} = makeAgentCtx(c.cmd);
      const res = await runAgentLoop(ctx);
      assert.equal(res.done, true);
      assert.equal(proposals.length, 1, `Expected 1 tool proposal for "${c.cmd}"`);
      assert.equal(proposals[0].name, c.expectedTool);
      assert.notEqual(proposals[0].name, 'open_app');
      if (c.expectedHost) {
        assert.ok(proposals[0].args.url.includes(c.expectedHost));
      }
    }
  });

  test('tab reuse responses report concise already-open confirmation', async () => {
    const {ctx} = makeAgentCtx('open whatsapp web', {
      propose: async () => ({
        status: 'completed',
        result: {status: 'focused', reusedTab: true, reloaded: false, actualState: 'Focused'}
      })
    });
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.match(res.finalReply, /already open/i);
    assert.match(res.finalReply, /Switching to that tab/i);
  });

  test('IPC wrapped open_app result for "open vs code" unwraps verified:true and never falsely reports not found', async () => {
    const {ctx, proposals} = makeAgentCtx('open vs code', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          status: 'completed',
          result: {
            status: 'opened',
            verified: true,
            alreadyRunning: false,
            app: 'Visual Studio Code',
            pid: 4242,
            windowTitle: 'Welcome - Visual Studio Code',
            actualState: 'Process Code (PID 4242) active'
          }
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'open_app');
    assert.equal(proposals[0].args.name, 'vs code');
    assert.doesNotMatch(res.finalReply, /Could not find an application/i);
    assert.match(res.finalReply, /Visual Studio Code/i);
  });

  test('already-running desktop app reports already running and focuses cleanly', async () => {
    const {ctx} = makeAgentCtx('open vs code', {
      propose: async () => ({
        status: 'completed',
        result: {
          status: 'already_running',
          alreadyRunning: true,
          verified: true,
          app: 'Visual Studio Code',
          pid: 5151
        }
      })
    });
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.match(res.finalReply, /already running/i);
    assert.match(res.finalReply, /Bringing it forward/i);
  });
});

test.describe('Multi-Step Compound Command Execution', () => {
  test('"open youtube on web and play kesariya" routes to youtube_play with query "kesariya"', async () => {
    const {ctx, proposals} = makeAgentCtx('open youtube on web and play kesariya', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          status: 'completed',
          result: {status: 'playing', title: 'Kesariya - Brahmāstra', url: 'https://www.youtube.com/watch?v=BddP6PYo2gs'}
        };
      }
    });
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(proposals.length, 1);
    assert.equal(proposals[0].name, 'youtube_play');
    assert.equal(proposals[0].args.query, 'kesariya');
    assert.match(res.finalReply, /Kesariya/i);
  });

  test('"open gmail and find latest email from Ali" focuses Gmail tab and searches backend inbox', async () => {
    const {ctx, proposals, backendCalls} = makeAgentCtx('open gmail and find latest email from Ali', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {status: 'completed', result: {status: 'focused', reusedTab: true}};
      },
      requestBackend: async (route) => {
        backendCalls.push(route);
        return {
          messages: [{headers: {from: 'Ali <ali@example.com>', subject: 'Project Update'}}]
        };
      }
    });
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(proposals[0].name, 'gmail_open');
    assert.equal(backendCalls[0], '/email/search?q=Ali');
    assert.match(res.finalReply, /Project Update/i);
  });

  test('"open whatsapp and find the chat with Ali" invokes whatsapp_find_chat safely', async () => {
    const {ctx, proposals} = makeAgentCtx('open whatsapp and find the chat with Ali', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {status: 'completed', result: {status: 'found', contact: 'Ali', actualState: 'Opened WhatsApp Web tab and selected chat with Ali.'}};
      }
    });
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(proposals[0].name, 'whatsapp_find_chat');
    assert.equal(proposals[0].args.contact, 'Ali');
    assert.match(res.finalReply, /selected chat with Ali/i);
  });

  test('"open vs code and open my JARVIS project" locates folder and opens VS Code with workspace', async () => {
    const {ctx, proposals} = makeAgentCtx('open vs code and open my JARVIS project', {
      propose: async (name, args) => {
        proposals.push({name, args});
        if (name === 'find_file') {
          return {status: 'completed', result: {matches: ['C:\\Users\\notxf\\Downloads\\Jarvisss\\J2']}};
        }
        return {status: 'completed', result: {status: 'opened', verified: true, app: 'Visual Studio Code'}};
      }
    });
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(proposals[0].name, 'find_file');
    assert.equal(proposals[1].name, 'open_app');
    assert.equal(proposals[1].args.name, 'vs code');
    assert.equal(proposals[1].args.workspace, 'C:\\Users\\notxf\\Downloads\\Jarvisss\\J2');
  });

  test('intent classification distinguishes action directives vs conversational chat', () => {
    assert.equal(isActionOrToolRequest('open youtube'), true);
    assert.equal(isActionOrToolRequest('open vs code'), true);
    assert.equal(isActionOrToolRequest('switch to gmail tab'), true);
    assert.equal(isActionOrToolRequest('calculator kholo'), true);
    assert.equal(isActionOrToolRequest('hiiii'), false);
    assert.equal(isActionOrToolRequest('what is photosynthesis?'), false);
    assert.equal(resolveIntent('switch to youtube tab').kind, 'browser_switch_tab');
  });
});

test.describe('SpeechChunker & Container-Scoped Chat Auto-Scroll', () => {
  test('SpeechChunker does not break on abbreviations (Dr., e.g.) or decimals (3.14)', () => {
    const chunker = new SpeechChunker({minWords: 6, minChars: 35, maxChars: 300});
    const singleSentence = 'Dr. Smith checked v3.0 and measured 3.14 ms latency, e.g. under load right now.';
    const pushed = chunker.push(singleSentence);
    const all = [...pushed, ...chunker.flush()];
    assert.equal(all.length, 1);
    assert.match(all[0], /Dr\. Smith checked v3\.0/);
  });

  test('chat container auto-scrolls only inside container when user is near bottom, and preserves scroll when reading up', () => {
    const atBottom = {scrollHeight: 1000, scrollTop: 620, clientHeight: 360}; // gap = 20px <= 72px
    assert.equal(getDistanceFromBottom(atBottom), 20);
    assert.equal(isNearBottom(atBottom), true);
    assert.equal(computeNextContainerScrollTop(atBottom, isNearBottom(atBottom)), 1000);

    const scrolledUp = {scrollHeight: 1000, scrollTop: 200, clientHeight: 360}; // gap = 440px > 72px
    assert.equal(isNearBottom(scrolledUp), false);
    assert.equal(computeNextContainerScrollTop(scrolledUp, isNearBottom(scrolledUp)), 200);
  });

  test('formatTextForFastSpeech reduces inter-line and SAPI sentence pauses while keeping decimals & abbreviations', () => {
    const raw = 'Dr. Smith checked v3.0.\n- Latency is 3.14 ms.\n- Status: Online.';
    const fast = formatTextForFastSpeech(raw, {aggressivePunctuationSmoothing: true});
    assert.equal(fast.includes('\n'), false);
    assert.match(fast, /Dr\. Smith/);
    assert.match(fast, /3\.14/);
    assert.match(fast, /v3\.0,\s+Latency is 3\.14 ms,\s+Status, Online\.$/);
  });
});

test.describe('Conversational Lead-Ins, Typo Aliases & Window Control Fixes', () => {
  test('strips conversational lead-ins ("jarvis open vs code", "i said open vs cod") without breaking greetings', () => {
    assert.equal(stripConversationalLead('jarvis open vs code'), 'open vs code');
    assert.equal(stripConversationalLead('i said open vs cod'), 'open vs cod');
    assert.equal(stripConversationalLead('Jarvis, please maximize vs code.'), 'maximize vs code');
    assert.equal(stripConversationalLead('hi jarvis'), 'hi jarvis');
    assert.equal(isActionOrToolRequest('hi jarvis'), false);
  });

  test('"jarvis open vs code" and "i said open vs cod" normalize to open_app("vs code")', async () => {
    for (const phrase of ['jarvis open vs code', 'i said open vs cod']) {
      const {ctx, proposals} = makeAgentCtx(phrase, {
        propose: async (name, args) => {
          proposals.push({name, args});
          return {status: 'completed', result: {status: 'opened', verified: true, app: 'Visual Studio Code'}};
        }
      });
      const res = await runAgentLoop(ctx);
      assert.equal(res.done, true);
      assert.equal(proposals[0].name, 'open_app');
      assert.equal(proposals[0].args.name, 'vs code');
      assert.ok(res.finalReply && res.finalReply.length > 0);
    }
  });

  test('"maximize vs code" and "minimize vs code" invoke window_control cleanly and report failure truthfully if not found', async () => {
    const {ctx, proposals} = makeAgentCtx('maximize vs code', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {status: 'completed', result: {ok: true, verified: true, actualState: 'Maximized Code'}};
      }
    });
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'window_control');
    assert.deepEqual(proposals[0], {name: 'window_control', args: {name: 'vs code', action: 'maximize'}});
    assert.match(res.finalReply, /Maximized vs code/i);

    const {ctx: failCtx} = makeAgentCtx('maximize unknown_app', {
      propose: async () => {
        throw new Error('No open window matching "unknown_app"');
      }
    });
    const failRes = await runAgentLoop(failCtx);
    assert.equal(failRes.done, true);
    assert.match(failRes.finalReply, /Could not maximize unknown_app/i);
  });

  test('English mode adapts immediately to Urdu / Roman Urdu and skips /tools/plan on conversational Urdu', async () => {
    assert.equal(resolveInteractiveLanguage('kya scene hy', 'en').code, 'ur-latn');
    assert.equal(resolveInteractiveLanguage('آپ کیسے ہیں؟', 'en').code, 'ur');
    assert.equal(resolveInteractiveLanguage('Open Google Chrome please', 'en').code, 'en');
    assert.equal(resolveInteractiveLanguage('Hello', 'ur-latn').code, 'ur-latn');

    // Conversational Urdu phrases must never waste 850-1400ms on tool planning or tool routing
    assert.equal(isActionOrToolRequest('kya aap mera masla samjha sakte hain?'), false);
    assert.equal(isActionOrToolRequest('kya scene hy bhai?'), false);

    let backendPlannerCalled = false;
    const {ctx} = makeAgentCtx('kya aap bata sakte ho time kaise manage karein?', {
      requestBackend: async (route) => {
        backendPlannerCalled = true;
        return {action: 'none'};
      }
    });
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, false);
    assert.equal(backendPlannerCalled, false);

    // Explicit Urdu switch phrases resolve cleanly on client side too
    assert.equal(parseLanguageSwitchCommand('talk in urdu').language, 'ur');
    assert.equal(parseLanguageSwitchCommand('kya tum urud ma baat kar sakti').language, 'ur');
    assert.equal(parseLanguageSwitchCommand('talk in roman urdu').language, 'ur-latn');
    assert.equal(parseLanguageSwitchCommand('switch to english').language, 'en');
    assert.equal(parseLanguageSwitchCommand('explain why Urdu poetry is famous').matched, false);
  });
});

test.describe('Urdu & Roman-Urdu Tool Routing, onToolStart, and PCM/Chunker Integrity', () => {
  test('Urdu Nastaliq and Roman-Urdu action commands execute the right desktop/browser tools cleanly', async () => {
    const cases = [
      {cmd: 'یوٹیوب کھولو', expectedTool: 'browser_open', expectedHost: 'youtube.com'},
      {cmd: 'بھائی ذرا یوٹیوب کھول دیں۔', expectedTool: 'browser_open', expectedHost: 'youtube.com'},
      {cmd: 'youtube open karo', expectedTool: 'browser_open', expectedHost: 'youtube.com'},
      {cmd: 'youtube khol do', expectedTool: 'browser_open', expectedHost: 'youtube.com'},
      {cmd: 'kya aap youtube khol sakte hain?', expectedTool: 'browser_open', expectedHost: 'youtube.com'},
      {cmd: 'جی میل کھولو', expectedTool: 'gmail_open'},
      {cmd: 'واٹس ایپ کھولو', expectedTool: 'whatsapp_open'},
      {cmd: 'وی ایس کوڈ کھولو', expectedTool: 'open_app', expectedApp: 'vs code'},
      {cmd: 'vs code maximize karo', expectedTool: 'window_control', expectedAction: 'maximize'},
      {cmd: 'یوٹیوب پر کسریہ چلاؤ', expectedTool: 'youtube_play', expectedQuery: 'کسریہ'},
      {cmd: 'youtube par kesariya chalao', expectedTool: 'youtube_play', expectedQuery: 'kesariya'},
      {cmd: 'YOUTUBE OPEN KAR KAY KOI ACHI SI NAAT LAGA DO', expectedTool: 'youtube_play', expectedQuery: 'KOI ACHI SI NAAT'},
      {cmd: 'youtube open karke koi achi si naat chala do', expectedTool: 'youtube_play', expectedQuery: 'koi achi si naat'},
      {cmd: 'youtube kholo aur koi achi si naat lagao', expectedTool: 'youtube_play', expectedQuery: 'koi achi si naat'},
      {cmd: 'یوٹیوب اوپن کر کے کوئی اچھی سی نعت لگا دو', expectedTool: 'youtube_play', expectedQuery: 'کوئی اچھی سی نعت'},
      {cmd: 'koi achi si naat laga do', expectedTool: 'youtube_play', expectedQuery: 'koi achi si naat'},
      {cmd: 'naat chala do', expectedTool: 'youtube_play', expectedQuery: 'naat'},
      {cmd: 'surah rahman laga do', expectedTool: 'youtube_play', expectedQuery: 'surah rahman'}
    ];

    for (const c of cases) {
      assert.equal(isActionOrToolRequest(c.cmd), true, `Expected action classification for "${c.cmd}"`);
      let startedTool = '';
      const {ctx, proposals} = makeAgentCtx(c.cmd);
      ctx.onToolStart = (toolName) => {
        startedTool = toolName;
      };
      const res = await runAgentLoop(ctx);
      assert.equal(res.done, true, `Expected done=true for "${c.cmd}"`);
      assert.equal(proposals.length, 1, `Expected 1 tool proposal for "${c.cmd}"`);
      assert.equal(proposals[0].name, c.expectedTool, `Unexpected tool for "${c.cmd}"`);
      assert.equal(startedTool, c.expectedTool, `Expected onToolStart for "${c.cmd}"`);
      if (c.expectedHost) {
        assert.ok(proposals[0].args.url.includes(c.expectedHost), `Expected host ${c.expectedHost} for "${c.cmd}"`);
      }
      if (c.expectedApp) {
        assert.equal(proposals[0].args.name, c.expectedApp, `Expected normalized app name for "${c.cmd}"`);
      }
      if (c.expectedAction) {
        assert.equal(proposals[0].args.action, c.expectedAction);
        assert.equal(proposals[0].args.name, 'vs code');
      }
      if (c.expectedQuery) {
        assert.equal(proposals[0].args.query, c.expectedQuery);
      }
    }
  });

  test('onToolStart does NOT fire for conversational Urdu questions', async () => {
    let toolStarted = false;
    const {ctx, proposals} = makeAgentCtx('kya aap bata sakte ho time kaise manage karein?');
    ctx.onToolStart = () => {
      toolStarted = true;
    };
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, false);
    assert.equal(proposals.length, 0);
    assert.equal(toolStarted, false);
  });

  test('parseAudioChunkBytes handles odd-byte Int16 PCM split across SSE chunks and parses RIFF WAV headers', () => {
    // 2 samples of 16-bit LE PCM: [0x00, 0x40] (+0.5), [0x00, 0xC0] (-0.5)
    // Split mid-sample: chunk1 = [0x00, 0x40, 0x00] (3 bytes), chunk2 = [0xC0] (1 byte)
    const c1 = new Uint8Array([0x00, 0x40, 0x00]);
    const c2 = new Uint8Array([0xc0]);
    const p1 = parseAudioChunkBytes(c1, 24000, null);
    assert.equal(p1.samples.length, 1);
    assert.ok(Math.abs(p1.samples[0] - 0.5) < 1e-4);
    assert.equal(p1.nextCarryByte, 0x00);

    const p2 = parseAudioChunkBytes(c2, 24000, p1.nextCarryByte);
    assert.equal(p2.samples.length, 1);
    assert.ok(Math.abs(p2.samples[0] - -0.5) < 1e-4);
    assert.equal(p2.nextCarryByte, null);

    // Construct a minimal 48-byte RIFF WAV header @ 22050 Hz, 1 ch, with 2 PCM samples
    const wav = new Uint8Array(48);
    const dv = new DataView(wav.buffer);
    wav.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
    dv.setUint32(4, 40, true);
    wav.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8); // "WAVEfmt "
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); // PCM
    dv.setUint16(22, 1, true); // 1 channel
    dv.setUint32(24, 22050, true); // 22050 Hz
    dv.setUint32(28, 44100, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    wav.set([0x64, 0x61, 0x74, 0x61], 36); // "data"
    dv.setUint32(40, 4, true);
    dv.setInt16(44, 16384, true);
    dv.setInt16(46, -16384, true);

    const pw = parseAudioChunkBytes(wav, 24000, null);
    assert.equal(pw.sampleRate, 22050);
    assert.equal(pw.channels, 1);
    assert.equal(pw.samples.length, 2);
    assert.ok(Math.abs(pw.samples[0] - 0.5) < 1e-4);
    assert.ok(Math.abs(pw.samples[1] - -0.5) < 1e-4);
  });

  test('SpeechChunker and formatTextForFastSpeech recognize Urdu ۔ and ؟ boundaries properly', () => {
    const chunker = new SpeechChunker({minWords: 4, minChars: 15, maxChars: 120});
    const out1 = chunker.push('جی بالکل، میں آپ کی مدد کر سکتا ہوں۔ ');
    const out2 = chunker.push('آپ کیا چاہتے ہیں؟');
    const all = [...out1, ...out2, ...chunker.flush()];
    assert.ok(all.length >= 1);
    assert.match(all.join(' '), /مدد کر سکتا ہوں۔/);
    assert.match(all.join(' '), /چاہتے ہیں؟/);

    const cloudFormatted = formatTextForFastSpeech('جی بالکل۔ آپ کیسے ہیں؟', {aggressivePunctuationSmoothing: false});
    assert.equal(cloudFormatted, 'جی بالکل۔ آپ کیسے ہیں؟');
  });
});

test.describe('Natural Language Intent Matrix & Fast First-Sentence SpeechChunker', () => {
  test('all 15 natural-language command examples resolve to exact tools without classifying sentences as app names', () => {
    assert.equal(resolveIntent('Open YouTube.').kind, 'website_open');
    assert.deepEqual(resolveIntent('Open YouTube and play Kesariya.'), {kind: 'youtube_play', query: 'Kesariya', openFirst: true});
    assert.deepEqual(resolveIntent('Search for React tutorials on YouTube.'), {kind: 'youtube_search', query: 'React tutorials'});
    assert.equal(resolveIntent('Open Gmail.').kind, 'website_open');
    assert.equal(resolveIntent('Open my WhatsApp.').kind, 'website_open');
    assert.deepEqual(resolveIntent('Switch to the WhatsApp tab.'), {kind: 'browser_switch_tab', query: 'WhatsApp'});
    assert.deepEqual(resolveIntent('Open VS Code.'), {kind: 'desktop_app', appName: 'vs code'});
    assert.deepEqual(resolveIntent('Open my project in VS Code.'), {kind: 'desktop_app', appName: 'vs code', workspaceQuery: 'project'});
    assert.deepEqual(resolveIntent('Find Chrome.'), {kind: 'find_or_focus_app', appName: 'google chrome'});
    assert.deepEqual(resolveIntent('Open Google and search for something.'), {kind: 'google_search', query: 'something'});
    assert.deepEqual(resolveIntent('Open WhatsApp and send a message to Ali.'), {kind: 'whatsapp_compose', contact: 'Ali'});
    assert.deepEqual(resolveIntent('Remind me tomorrow to finish my project.'), {kind: 'create_reminder', title: 'finish my project', timePhrase: 'tomorrow'});
    assert.deepEqual(resolveIntent('Close the current tab.'), {kind: 'browser_nav', action: 'close_tab'});
    assert.deepEqual(resolveIntent('Stop.'), {kind: 'cancel_stop'});
    assert.deepEqual(resolveIntent('Cancel that.'), {kind: 'cancel_stop'});
  });

  test('agent loop handles Close the current tab, Find Chrome, Remind me tomorrow, and WhatsApp compose safely', async () => {
    const calls = [];
    const backendCalls = [];
    const propose = async (name, args) => {
      calls.push({name, args});
      if (name === 'browser_nav') return {status: 'ok', currentUrl: 'https://www.youtube.com'};
      if (name === 'focus_app') return {focused: true, title: 'Google Chrome', processName: 'chrome'};
      if (name === 'whatsapp_find_chat') return {status: 'found', contact: args.contact, actualState: `Selected ${args.contact}`};
      return {ok: true};
    };
    const requestBackend = async (route, init) => {
      backendCalls.push({route, body: init?.body ? JSON.parse(init.body) : null});
      return {id: '11111111-2222-4333-8444-555555555555', status: 'active'};
    };

    const closeRes = await runAgentLoop({message: 'Close the current tab.', tools: [], propose, requestBackend});
    assert.equal(closeRes.done, true);
    assert.equal(closeRes.toolExecuted, 'browser_nav');
    assert.deepEqual(calls[0], {name: 'browser_nav', args: {action: 'close_tab'}});

    const findRes = await runAgentLoop({message: 'Find Chrome.', tools: [], propose, requestBackend});
    assert.equal(findRes.done, true);
    assert.equal(findRes.toolExecuted, 'focus_app');
    assert.match(findRes.finalReply, /Chrome/i);

    const remRes = await runAgentLoop({message: 'Remind me tomorrow to finish my project.', tools: [], propose, requestBackend});
    assert.equal(remRes.done, true);
    assert.equal(remRes.toolExecuted, 'create_reminder');
    assert.equal(backendCalls[0].route, '/tasks');
    assert.equal(backendCalls[0].body.action_type, 'reminder');
    assert.equal(backendCalls[0].body.title, 'finish my project');

    // Open WhatsApp and send a message to Ali (without message body) asks for text and NEVER sends automatically
    const waAsk = await runAgentLoop({message: 'Open WhatsApp and send a message to Ali.', tools: [], propose, requestBackend});
    assert.equal(waAsk.done, true);
    assert.match(waAsk.finalReply, /What message/i);

    // With message body, requires confirmation card and NEVER sends directly
    const waConfirm = await runAgentLoop({message: 'Open WhatsApp and send a message to Ali saying Running five minutes late', tools: [], propose, requestBackend});
    assert.equal(waConfirm.done, false);
    assert.equal(waConfirm.confirmationRequired?.tool, 'whatsapp_send');
    assert.equal(waConfirm.confirmationRequired?.args?.to, 'Ali');
  });

  test('SpeechChunker emits smaller first sentence quickly without waiting for 30 words and protects URLs', () => {
    const chunker = new SpeechChunker({
      firstMinWords: 7,
      firstMinChars: 42,
      minWords: 16,
      minChars: 130,
      maxChars: 440
    });

    // First complete natural sentence (9 words, 55 chars) emits immediately instead of waiting for 30 words
    const first = chunker.push('I have opened YouTube and started playing your video. ');
    assert.equal(first.length, 1, 'First natural sentence must emit immediately for low voice latency');
    assert.equal(first[0], 'I have opened YouTube and started playing your video.');

    // Subsequent short sentence with URL does NOT split mid-URL and accumulates to natural size
    const secondPart1 = chunker.push('Check https://youtube.com for details. ');
    assert.equal(secondPart1.length, 0, 'Subsequent chunk should accumulate rather than emitting tiny fragment');
    const rest = chunker.flush();
    assert.equal(rest.length, 1);
    assert.match(rest[0], /https:\/\/youtube\.com/);
  });
});
