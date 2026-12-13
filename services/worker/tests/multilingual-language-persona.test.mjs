import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import {
  detectLanguage,
  parsePersonaVoiceCommand,
  getVoiceFor,
  getSpeakingRateFor,
  getTtsStyleFor,
  getTtsLanguageCode,
  buildLanguageInstruction,
  VOICE_MATRIX,
  PERSONAS,
  FIXED_20_MULTILINGUAL_UTTERANCES,
  SUPPORTED_LANGUAGES
} from '../src/language-persona.js';

const testEnv = {
  APP_TOKEN: 'test-token',
  GEMINI_API_KEY: 'test-key',
  SUPABASE_URL: 'https://fake.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'fake-service-key'
};

test('Fixed 20 Multilingual Utterances: Accurate language & persona classification', () => {
  for (const item of FIXED_20_MULTILINGUAL_UTTERANCES) {
    if (item.isVoiceCommand) {
      const parsed = parsePersonaVoiceCommand(item.text);
      assert.equal(parsed.matched, true, `Utterance ${item.id} ("${item.text}") should match voice command`);
      assert.equal(parsed.gender, item.expectedGender, `Utterance ${item.id} gender should be ${item.expectedGender}`);
      assert.equal(parsed.tone, item.expectedTone, `Utterance ${item.id} tone should be ${item.expectedTone}`);
    } else {
      const detected = detectLanguage(item.text);
      assert.equal(
        detected.code,
        item.expectedLang,
        `Utterance ${item.id} ("${item.text}") expected ${item.expectedLang}, got ${detected.code}`
      );
      if (item.expectedLang === 'ur-latn-en') {
        assert.equal(detected.isCodeSwitch, true, `Utterance ${item.id} should flag isCodeSwitch: true`);
      }
    }
  }
});

test('Per-turn language detection: Pinned language overrides automatic detection', () => {
  const pinnedUrdu = detectLanguage('Hello world this is completely English text', 'ur-latn');
  assert.equal(pinnedUrdu.code, 'ur-latn');
  assert.equal(pinnedUrdu.pinned, true);

  const pinnedHindi = detectLanguage('Can you open Google Chrome for me?', 'hi');
  assert.equal(pinnedHindi.code, 'hi');
  assert.equal(pinnedHindi.pinned, true);

  const autoDetected = detectLanguage('Can you open Google Chrome for me?', 'auto');
  assert.equal(autoDetected.code, 'en');
  assert.equal(autoDetected.pinned, false);
});

test('Code-switching vs Roman Urdu vs English classification logic', () => {
  // Pure English
  const eng = detectLanguage('Can you summarize my unread emails from this morning?');
  assert.equal(eng.code, 'en');
  assert.equal(eng.isCodeSwitch, false);

  // Pure Roman Urdu
  const rUrdu = detectLanguage('Aap batao kal ka kya scene hai bhai?');
  assert.equal(rUrdu.code, 'ur-latn');
  assert.equal(rUrdu.isCodeSwitch, false);

  // Code-switching: mixed English clauses with Roman Urdu
  const mixed1 = detectLanguage('Yaar Chrome open kardo aur check karo if any new email arrived');
  assert.equal(mixed1.code, 'ur-latn-en');
  assert.equal(mixed1.isCodeSwitch, true);

  const mixed2 = detectLanguage('Bhai tomorrow ka weather kaisa hoga, should I take an umbrella?');
  assert.equal(mixed2.code, 'ur-latn-en');
  assert.equal(mixed2.isCodeSwitch, true);
});

test('Dynamic system prompt instruction generation per language', () => {
  const codeSwitchPrompt = buildLanguageInstruction('ur-latn-en');
  assert.match(codeSwitchPrompt, /code-switching between English and Urdu/i);
  assert.match(codeSwitchPrompt, /naturally blend conversational English and Roman Urdu/i);

  const romanUrduPrompt = buildLanguageInstruction('ur-latn');
  assert.match(romanUrduPrompt, /MUST reply in Roman Urdu using Latin script/i);
  assert.match(romanUrduPrompt, /Do not use Nastaliq/i);

  const urduPrompt = buildLanguageInstruction('ur');
  assert.match(urduPrompt, /standard Nastaliq\/Arabic script/i);

  const hindiPrompt = buildLanguageInstruction('hi');
  assert.match(hindiPrompt, /Devanagari script/i);

  const englishPrompt = buildLanguageInstruction('en');
  assert.match(englishPrompt, /Respond in English/i);
});

test('TTS pronunciation style follows Urdu, Roman Urdu, Hindi, Pashto, and English', () => {
  assert.equal(detectLanguage('زه له تاسو سره په پښتو خبرې کوم.').code, 'ps');
  assert.match(buildLanguageInstruction('ps'), /speaking Pashto/i);
  assert.match(getTtsStyleFor('ur'), /native Pakistani Urdu accent/i);
  assert.match(getTtsStyleFor('ur-latn'), /naturally spoken Pakistani Urdu/i);
  assert.match(getTtsStyleFor('ur-latn-en'), /Pakistani bilingual code-switching/i);
  assert.match(getTtsStyleFor('hi'), /native Hindi accent/i);
  assert.match(getTtsStyleFor('ps'), /native Pashto/i);
  assert.match(getTtsStyleFor('en'), /natural English pronunciation/i);
  assert.equal(getTtsLanguageCode('ur'), 'ur');
  assert.equal(getTtsLanguageCode('ur-latn'), 'ur');
  assert.equal(getTtsLanguageCode('hi'), 'hi-IN');
  assert.equal(getTtsLanguageCode('ps'), 'ps');
  assert.equal(getTtsLanguageCode('ur-latn-en'), null);
});

test('Multidimensional Voice Matrix (language x gender x tone)', () => {
  const tones = ['calm', 'energetic', 'formal', 'witty', 'romantic'];
  for (const t of tones) {
    const maleVoice = getVoiceFor('en', 'male', t);
    const femaleVoice = getVoiceFor('en', 'female', t);
    assert.equal(maleVoice, VOICE_MATRIX.male[t]);
    assert.equal(femaleVoice, VOICE_MATRIX.female[t]);
  }

  // Exact mappings
  assert.equal(getVoiceFor('ur-latn', 'male', 'energetic'), 'Puck');
  assert.equal(getVoiceFor('ur-latn', 'female', 'energetic'), 'Kore');
  assert.equal(getVoiceFor('en', 'male', 'calm'), 'Fenrir');
  assert.equal(getVoiceFor('en', 'female', 'calm'), 'Zephyr');
  assert.equal(getVoiceFor('en', 'male', 'romantic'), 'Charon');
  assert.equal(getVoiceFor('en', 'female', 'romantic'), 'Aoede');
  assert.equal(getVoiceFor('en', 'male', 'witty'), 'Puck');
  assert.equal(getVoiceFor('en', 'female', 'witty'), 'Kore');
});

test('Speaking rate mapping per tone', () => {
  assert.equal(getSpeakingRateFor('calm'), 0.90);
  assert.equal(getSpeakingRateFor('energetic'), 1.15);
  assert.equal(getSpeakingRateFor('witty'), 1.08);
  assert.equal(getSpeakingRateFor('romantic'), 0.92);
  assert.equal(getSpeakingRateFor('formal'), 1.00);
  assert.equal(getSpeakingRateFor('unknown'), 1.00);
});

test('Voice command persona switching: multi-pattern parser', () => {
  const c1 = parsePersonaVoiceCommand('speak like a female, energetic');
  assert.deepEqual(c1, {
    matched: true,
    persona: 'energetic',
    gender: 'female',
    tone: 'energetic',
    voice: 'Kore',
    speakingRate: 1.15
  });

  const c2 = parsePersonaVoiceCommand('switch to a calm male voice please');
  assert.deepEqual(c2, {
    matched: true,
    persona: 'calm',
    gender: 'male',
    tone: 'calm',
    voice: 'Fenrir',
    speakingRate: 0.90
  });

  const c3 = parsePersonaVoiceCommand('be witty and sarcastic, talk like a male');
  assert.deepEqual(c3, {
    matched: true,
    persona: 'witty',
    gender: 'male',
    tone: 'witty',
    voice: 'Puck',
    speakingRate: 1.08
  });

  const c4 = parsePersonaVoiceCommand('what time is it right now?');
  assert.equal(c4.matched, false);
});

test('Worker /chat handles voice command switching with SSE meta event', async () => {
  const req = new Request('http://127.0.0.1:8787/chat', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer test-token',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: 'Speak like a female, energetic'
    })
  });

  const res = await worker.fetch(req, testEnv);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type')?.includes('text/event-stream'), true);

  const text = await res.text();
  assert.match(text, /"personaSwitched":true/);
  assert.match(text, /"gender":"female"/);
  assert.match(text, /"tone":"energetic"/);
  assert.match(text, /"voice":"Kore"/);
  assert.match(text, /"speakingRate":1\.15/);
  assert.match(text, /dynamic energetic/i);
});

test('Worker /chat fast-path responds in Roman Urdu and includes detectedLanguage metadata', async () => {
  const req = new Request('http://127.0.0.1:8787/chat', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer test-token',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: 'salam jarvis'
    })
  });

  const res = await worker.fetch(req, testEnv);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /"detectedLanguage":"ur-latn"/);
  assert.match(text, /Ji, main haazir hoon/);
});

test('Worker /stt endpoint detects language and returns metadata', async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    return new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{ text: 'Aap kaise hain bhai, aaj ka kya plan hai?' }]
        }
      }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    const req = new Request('http://127.0.0.1:8787/stt', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        audio: 'dGVzdGF1ZGlv',
        mime: 'audio/webm',
        language: 'auto'
      })
    });

    const res = await worker.fetch(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.text, 'Aap kaise hain bhai, aaj ka kya plan hai?');
    assert.equal(body.language, 'ur-latn');
    assert.equal(body.languageName, 'Roman Urdu');
    assert.equal(body.isCodeSwitch, false);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('Worker /tts/stream sends an accent style for the selected language and correct voice', async () => {
  const oldFetch = globalThis.fetch;
  let sentBody = null;

  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('jarvis_daily_ai_check')) {
      return new Response('true', {status: 200});
    }
    if (String(url).includes(':streamGenerateContent')) {
      sentBody = JSON.parse(options.body);
      const payload = JSON.stringify({
        candidates: [{
          content: {parts: [{inlineData: {mimeType: 'audio/l16', data: 'dGVzdA=='}}]}
        }]
      });
      return new Response('data: ' + payload + '\n\n', {
        status: 200,
        headers: {'content-type': 'text/event-stream'}
      });
    }
    return new Response('{}', {status: 200});
  };

  try {
    const req = new Request('http://127.0.0.1:8787/tts/stream', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text: 'Hello world',
        persona: 'energetic',
        gender: 'male',
        tone: 'energetic'
      })
    });

    const res = await worker.fetch(req, testEnv);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type')?.includes('text/event-stream'), true);

    const part = sentBody.contents[0].parts[0];
    assert.equal(part.text, 'Hello world');
    assert.match(part.speechMetadata.style, /natural English pronunciation/i);
    assert.equal(sentBody.generationConfig.speechConfig.voiceConfig.voice, 'Puck');

    const sseText = await res.text();
    assert.match(sseText, /"voice":"Puck"/);
    assert.match(sseText, /"speakingRate":1\.15/);
    assert.match(sseText, /"tone":"energetic"/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('Worker /personas endpoint lists all built-in personas with voice and tone metadata', async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    // Return empty custom personas list from Supabase mock
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    const req = new Request('http://127.0.0.1:8787/personas', {
      method: 'GET',
      headers: { Authorization: 'Bearer test-token' }
    });

    const res = await worker.fetch(req, testEnv);
    assert.equal(res.status, 200);
    const list = await res.json();
    assert.equal(Array.isArray(list), true);

    const ids = list.map(p => p.id);
    assert.ok(ids.includes('jarvis'));
    assert.ok(ids.includes('formal'));
    assert.ok(ids.includes('calm'));
    assert.ok(ids.includes('energetic'));
    assert.ok(ids.includes('witty'));
    assert.ok(ids.includes('romantic'));
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('Colloquial Roman Urdu detection and live Urdu adaptation when UI language is "en"', async () => {
  assert.equal(detectLanguage('kya scene hy').code, 'ur-latn');
  assert.equal(detectLanguage('bhai btao kya masla hua').code, 'ur-latn');
  assert.equal(detectLanguage('shukria').code, 'ur-latn');
  assert.equal(detectLanguage('yeh kaam nhi ho rha').code, 'ur-latn');

  // Even when client sends language: "en", Urdu / Roman Urdu fast-path adapts immediately
  const req = new Request('http://127.0.0.1:8787/chat', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer test-token',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: 'salam jarvis',
      language: 'en'
    })
  });
  const res = await worker.fetch(req, testEnv);
  assert.equal(res.status, 200);
  const sse = await res.text();
  assert.match(sse, /"detectedLanguage":"ur-latn"/);
  assert.match(sse, /Ji, main haazir hoon/);

  // Same for Nastaliq Urdu when language is "en"
  const reqUr = new Request('http://127.0.0.1:8787/chat', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer test-token',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: 'السلام علیکم',
      language: 'en'
    })
  });
  const resUr = await worker.fetch(reqUr, testEnv);
  assert.equal(resUr.status, 200);
  const sseUr = await resUr.text();
  assert.match(sseUr, /"detectedLanguage":"ur"/);
  assert.match(sseUr, /جی، میں حاضر ہوں/);
});

test('Language switch commands ("talk in urdu", "kya tum urud ma baat kar sakti") resolve fast without Gemini timeout', async () => {
  assert.equal(detectLanguage('kya tum urud ma baat kar sakti').code, 'ur-latn');

  for (const phrase of ['talk in urdu', 'kya tum urud ma baat kar sakti', 'Urdu mein baat karo']) {
    const req = new Request('http://127.0.0.1:8787/chat', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ message: phrase, language: 'en' })
    });
    const res = await worker.fetch(req, testEnv);
    assert.equal(res.status, 200);
    const sse = await res.text();
    assert.match(sse, /"languageSwitched":true/, `Expected languageSwitched:true for "${phrase}"`);
    assert.match(sse, /"switchedLanguage":"ur"/);
    assert.match(sse, /جی بالکل/);
  }
});
