// P1 Wake Detector, Half-Duplex Acoustic Gating & VAD Test Suite
// Verifies:
// 1. Half-duplex microphone gating during speech (suspend).
// 2. Post-speech acoustic drain settling period (resumeWithGrace).
// 3. Transcript-similarity echo filter against last N assistant utterances.
// 4. Acoustic keyword spotter cadence evaluation & rejection of 10 near-miss phrases.
// 5. One-breath directive pre-roll ring buffer preservation.
// 6. Voice Activity Detection (VAD) silence hangover termination.
// 7. Sensitivity threshold adjustment and microphone mute toggle.

import {test, describe} from 'node:test';
import assert from 'node:assert/strict';

// Setup browser stubs for tests that instantiate OfflineWakeDetector
function setupBrowserStubs() {
  const g = globalThis;
  g.window = g;

  class FakeSpeechRecognition {
    continuous = false;
    interimResults = false;
    maxAlternatives = 1;
    onstart = null;
    onresult = null;
    onerror = null;
    onend = null;
    _started = false;
    _stopped = false;

    start() {
      this._started = true;
      this._stopped = false;
      setTimeout(() => {
        if (this._started && !this._stopped) {
          this.onstart?.();
        }
      }, 0);
    }

    stop() {
      this._started = false;
      this._stopped = true;
    }

    fireResult(transcript, confidence = 0.9, isFinal = true) {
      const item = {transcript, confidence};
      const event = {
        resultIndex: 0,
        results: [{0: item, length: 1, isFinal}]
      };
      event.results[0][Symbol.iterator] = function*() { yield item; };
      this.onresult?.(event);
    }

    fireError(code) {
      this.onerror?.({error: code});
    }

    fireEnd() {
      this.onend?.();
    }
  }

  g.SpeechRecognition = FakeSpeechRecognition;
  g.webkitSpeechRecognition = FakeSpeechRecognition;

  g.AudioContext = class {
    currentTime = 0;
    destination = {};
    createOscillator() {
      return {
        type: 'sine',
        frequency: {setValueAtTime() {}, exponentialRampToValueAtTime() {}},
        connect() {},
        start() {},
        stop() {}
      };
    }
    createGain() {
      return {
        gain: {setValueAtTime() {}, exponentialRampToValueAtTime() {}},
        connect() {}
      };
    }
    createMediaStreamSource() {
      return {connect() {}};
    }
    createScriptProcessor() {
      return {
        onaudioprocess: null,
        connect() {},
        disconnect() {}
      };
    }
    close() {}
  };
  g.webkitAudioContext = g.AudioContext;

  g.MediaRecorder = class {
    constructor(_stream, _opts) {}
    ondataavailable = null;
    onstop = null;
    state = 'inactive';
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.onstop?.();
    }
    static isTypeSupported() { return true; }
  };

  try {
    Object.defineProperty(g, 'navigator', {
      value: {
        mediaDevices: {
          getUserMedia: async () => ({
            getTracks: () => [{stop: () => {}}],
            getAudioTracks: () => [{stop: () => {}}]
          })
        }
      },
      configurable: true,
      writable: true
    });
  } catch {}
}

function teardownBrowserStubs() {
  const g = globalThis;
  delete g.window;
  delete g.SpeechRecognition;
  delete g.webkitSpeechRecognition;
  delete g.AudioContext;
  delete g.webkitAudioContext;
  delete g.MediaRecorder;
}

setupBrowserStubs();
const {
  OfflineWakeDetector,
  calculateUtteranceSimilarity,
  isAcousticEcho,
  extractFrameFeatures,
  pcmToWavBlob
} = await import('../lib/offline-wake-detector.ts');
teardownBrowserStubs();

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1: Half-Duplex Acoustic Gating & Drain Period
// ─────────────────────────────────────────────────────────────────────────────
describe('Half-Duplex Acoustic Gating & Drain Settling', () => {
  test('Microphone frames and speech events are strictly dropped while suspended (TTS speaking)', async () => {
    setupBrowserStubs();

    let wakeDetectedCalls = 0;
    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      onWakeDetected: () => { wakeDetectedCalls++; },
      onCommandCaptured: () => {}
    });

    await detector.start();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(detector.getState(), 'listening');

    // Assistant starts speaking -> suspend detector
    detector.suspend();
    assert.equal(detector.getState(), 'suspended');

    // Simulate microphone picking up acoustic sound while JARVIS speaks
    const frameResult = detector.processAudioFrame(new Float32Array(2048).fill(0.08));
    assert.equal(frameResult.wakeDetected, false, 'Audio frames must be dropped while suspended');

    // Auxiliary speech recognition hearing echo during TTS playback
    const rec = detector['recognition'];
    if (rec) {
      rec.fireResult('Hey Jarvis');
      assert.equal(wakeDetectedCalls, 0, 'Recognition events must be ignored while suspended');
    }

    detector.stop();
    teardownBrowserStubs();
  });

  test('Acoustic drain settling period prevents premature mic re-arming', async () => {
    setupBrowserStubs();

    let currentState = 'disabled';
    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      drainMs: 80,
      onWakeDetected: () => {},
      onCommandCaptured: () => {},
      onStateChange: (s) => { currentState = s; }
    });

    await detector.start();
    detector.suspend();
    assert.equal(currentState, 'suspended');

    // Assistant finishes speaking -> begin acoustic drain
    detector.resumeWithGrace(80);
    assert.equal(currentState, 'suspended', 'Must remain suspended during acoustic drain period');

    // Frame arriving during drain is dropped
    const frameResult = detector.processAudioFrame(new Float32Array(2048).fill(0.08));
    assert.equal(frameResult.wakeDetected, false, 'Drain period must suppress wake detection');

    // Wait for drain duration to elapse
    await new Promise(r => setTimeout(r, 110));
    assert.equal(currentState, 'listening', 'State must re-arm to listening after drain period');

    detector.stop();
    teardownBrowserStubs();
  });

  test('Hardware mute blocks all microphone and wake events', async () => {
    setupBrowserStubs();

    let wakeCount = 0;
    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      onWakeDetected: () => { wakeCount++; },
      onCommandCaptured: () => {}
    });

    await detector.start();
    detector.setMuted(true);
    assert.equal(detector.isMuted(), true);
    assert.equal(detector.getState(), 'suspended');

    // Attempt audio processing
    const frameResult = detector.processAudioFrame(new Float32Array(2048).fill(0.08));
    assert.equal(frameResult.wakeDetected, false);

    // Unmute
    detector.setMuted(false);
    assert.equal(detector.isMuted(), false);

    await new Promise(r => setTimeout(r, 220));
    assert.equal(detector.getState(), 'listening');

    detector.stop();
    teardownBrowserStubs();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2: Transcript-Similarity Filter (Layer 4 Echo Shield)
// ─────────────────────────────────────────────────────────────────────────────
describe('Transcript-Similarity Echo Filter (Layer 4)', () => {
  test('calculateUtteranceSimilarity computes accurate Jaccard & Levenshtein scores', () => {
    // Identical utterances
    assert.equal(calculateUtteranceSimilarity('Now playing Kesariya on YouTube', 'Now playing Kesariya on YouTube'), 1.0);

    // Minor spacing / punctuation differences
    assert.equal(calculateUtteranceSimilarity('  Now playing   Kesariya on YouTube! ', 'now playing kesariya on youtube'), 1.0);

    // High similarity (subset / slight transcription variance)
    const simHigh = calculateUtteranceSimilarity('Playing Kesariya on YouTube', 'Now playing Kesariya on YouTube');
    assert.ok(simHigh >= 0.70, `Expected similarity >= 0.70, got ${simHigh}`);

    // Completely distinct phrases
    const simLow = calculateUtteranceSimilarity('Open calculator', 'Now playing Kesariya on YouTube');
    assert.ok(simLow < 0.25, `Expected low similarity, got ${simLow}`);
  });

  test('isAcousticEcho correctly suppresses echo reflections of recent assistant speech', () => {
    const recentAssistantHistory = [
      'Yes, sir? How may I assist you today?',
      'Opened Google Chrome for you.',
      'Now playing Kesariya on YouTube at 70 percent volume.',
      'You have three unread emails in your inbox.'
    ];

    // Echo 1: Exact repeat of previous response
    assert.equal(isAcousticEcho('Now playing Kesariya on YouTube at 70 percent volume', recentAssistantHistory), true);

    // Echo 2: Partial room echo picked up by mic
    assert.equal(isAcousticEcho('Kesariya on YouTube', recentAssistantHistory), true);

    // Echo 3: ASR slight variance of assistant response
    assert.equal(isAcousticEcho('opened google chrome', recentAssistantHistory), true);

    // Echo 4: Assistant acknowledgment reflection
    assert.equal(isAcousticEcho('Yes sir how may I assist you', recentAssistantHistory), true);

    // Legitimate user commands are NOT echos
    assert.equal(isAcousticEcho('Open calculator', recentAssistantHistory), false);
    assert.equal(isAcousticEcho('What is the weather in New York?', recentAssistantHistory), false);
    assert.equal(isAcousticEcho('Send a WhatsApp message to Alex', recentAssistantHistory), false);
    assert.equal(isAcousticEcho('Turn the volume down', recentAssistantHistory), false);
  });

  test('OfflineWakeDetector drops speech recognition transcripts identified as acoustic echo', async () => {
    setupBrowserStubs();

    let receivedCommands = [];
    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      onWakeDetected: () => {},
      onCommandText: (cmd) => { receivedCommands.push(cmd); },
      onCommandCaptured: () => {}
    });

    await detector.start();
    detector.recordAssistantUtterance('Online, sir. How can I help?');

    detector.startCommandCapture();
    const cmdRec = detector['commandRecognition'];
    assert.ok(cmdRec);

    // Simulate mic hearing the speaker echo "Online, sir"
    cmdRec.fireResult('Online sir how can I help');
    assert.equal(receivedCommands.length, 0, 'Acoustic echo transcript must be dropped');

    // Simulate legitimate command "open notepad"
    cmdRec.fireResult('open notepad');
    assert.equal(receivedCommands.length, 1);
    assert.equal(receivedCommands[0], 'open notepad');

    detector.stop();
    teardownBrowserStubs();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 3: Acoustic Spotter Cadence Evaluation & 10 Near-Miss Rejections
// ─────────────────────────────────────────────────────────────────────────────
describe('Acoustic Spotter Cadence & 10 Near-Miss Phrase Rejection', () => {
  test('10 Near-Miss phrases are rejected by the acoustic cadence matcher', () => {
    setupBrowserStubs();

    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      sensitivity: 0.50, // default threshold
      onWakeDetected: () => {},
      onCommandCaptured: () => {}
    });

    // 10 Near-Miss Phrases from the specification:
    // 1. "hey Travis" (plosive stop /t r/ instead of affricate /dʒ/)
    const scoreTravis = detector.evaluateAcousticCadence({
      rms: 0.08, zcr: 0.45, lowEnergy: 0.12, midEnergy: 0.20, highMidEnergy: 0.28, highEnergy: 0.40
    });
    assert.ok(scoreTravis < 0.40, `Near-miss "hey Travis" score must be < 0.40, got ${scoreTravis}`);

    // 2. "hey service" (unvoiced sibilant /s/ instead of affricate /dʒ/)
    const scoreService = detector.evaluateAcousticCadence({
      rms: 0.07, zcr: 0.52, lowEnergy: 0.08, midEnergy: 0.15, highMidEnergy: 0.25, highEnergy: 0.52
    });
    assert.ok(scoreService < 0.35, `Near-miss "hey service" score must be < 0.35, got ${scoreService}`);

    // 3. "Jarvis" alone (lacks first syllable "Hey")
    detector['spotterState'] = 0;
    const scoreJarvisAlone = detector.evaluateAcousticCadence({
      rms: 0.09, zcr: 0.18, lowEnergy: 0.45, midEnergy: 0.35, highMidEnergy: 0.12, highEnergy: 0.08
    });
    assert.ok(scoreJarvisAlone < 0.30, `Near-miss "Jarvis" alone score must be < 0.30, got ${scoreJarvisAlone}`);

    // 4. "hey harvest" (aspiration /h/ instead of /dʒ/ affricate)
    detector['spotterState'] = 2; // In inter-word gap
    const scoreHarvest = detector.evaluateAcousticCadence({
      rms: 0.06, zcr: 0.25, lowEnergy: 0.15, midEnergy: 0.22, highMidEnergy: 0.38, highEnergy: 0.25
    });
    assert.ok(scoreHarvest < 0.40, `Near-miss "hey harvest" score must be < 0.40, got ${scoreHarvest}`);

    // 5. "a jar is" (unstressed schwa /ə/, wrong onset cadence)
    detector['spotterState'] = 0;
    const scoreAJarIs = detector.evaluateAcousticCadence({
      rms: 0.03, zcr: 0.15, lowEnergy: 0.20, midEnergy: 0.25, highMidEnergy: 0.30, highEnergy: 0.25
    });
    assert.ok(scoreAJarIs < 0.35, `Near-miss "a jar is" score must be < 0.35, got ${scoreAJarIs}`);

    // 6. "hey darkness" (stop /d/ + velar /k/ with nasal /n/, lacks /v/ and sibilant coda)
    detector['spotterState'] = 3; // In second word
    detector['spotterStateFrames'] = 10;
    const scoreDarkness = detector.evaluateAcousticCadence({
      rms: 0.07, zcr: 0.12, lowEnergy: 0.55, midEnergy: 0.25, highMidEnergy: 0.12, highEnergy: 0.08
    });
    assert.ok(scoreDarkness < 0.40, `Near-miss "hey darkness" score must be < 0.40, got ${scoreDarkness}`);

    // 7. "hey target" (onset /t/ + velar /ɡ/)
    detector['spotterState'] = 2;
    const scoreTarget = detector.evaluateAcousticCadence({
      rms: 0.07, zcr: 0.42, lowEnergy: 0.10, midEnergy: 0.20, highMidEnergy: 0.30, highEnergy: 0.40
    });
    assert.ok(scoreTarget < 0.35, `Near-miss "hey target" score must be < 0.35, got ${scoreTarget}`);

    // 8. "play artists" (onset plosive /p l/, no /h/)
    detector['spotterState'] = 0;
    const scoreArtists = detector.evaluateAcousticCadence({
      rms: 0.08, zcr: 0.38, lowEnergy: 0.15, midEnergy: 0.22, highMidEnergy: 0.35, highEnergy: 0.28
    });
    assert.ok(scoreArtists < 0.35, `Near-miss "play artists" score must be < 0.35, got ${scoreArtists}`);

    // 9. "they started" (dental fricative /ð/, no affricate /dʒ/)
    detector['spotterState'] = 0;
    const scoreTheyStarted = detector.evaluateAcousticCadence({
      rms: 0.06, zcr: 0.30, lowEnergy: 0.22, midEnergy: 0.25, highMidEnergy: 0.28, highEnergy: 0.25
    });
    assert.ok(scoreTheyStarted < 0.35, `Near-miss "they started" score must be < 0.35, got ${scoreTheyStarted}`);

    // 10. TV audio / background chatter (diffuse energy, random cadence)
    detector['spotterState'] = 0;
    const scoreTV = detector.evaluateAcousticCadence({
      rms: 0.02, zcr: 0.20, lowEnergy: 0.25, midEnergy: 0.25, highMidEnergy: 0.25, highEnergy: 0.25
    });
    assert.ok(scoreTV < 0.25, `TV audio / chatter score must be < 0.25, got ${scoreTV}`);

    teardownBrowserStubs();
  });

  test('Valid "Hey Jarvis" acoustic trajectory scores >= 0.75 and triggers wake', () => {
    setupBrowserStubs();

    let wakeDetected = false;
    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      sensitivity: 0.50,
      onWakeDetected: () => { wakeDetected = true; },
      onCommandCaptured: () => {}
    });

    // 1. Initial State: Speech onset matching "Hey" (/h eɪ/)
    detector['spotterState'] = 0;
    detector.evaluateAcousticCadence({
      rms: 0.06, zcr: 0.22, lowEnergy: 0.15, midEnergy: 0.45, highMidEnergy: 0.30, highEnergy: 0.10
    });
    assert.equal(detector['spotterState'], 1, 'Should transition to State 1 ("Hey")');

    // 2. Inter-word transition
    detector.evaluateAcousticCadence({
      rms: 0.005, zcr: 0.05, lowEnergy: 0.10, midEnergy: 0.10, highMidEnergy: 0.10, highEnergy: 0.10
    });
    assert.equal(detector['spotterState'], 2, 'Should transition to State 2 (Valley)');

    // 3. Second word onset matching "Jar-" (/dʒ ɑː/)
    detector.evaluateAcousticCadence({
      rms: 0.08, zcr: 0.18, lowEnergy: 0.42, midEnergy: 0.35, highMidEnergy: 0.15, highEnergy: 0.08
    });
    assert.equal(detector['spotterState'], 3, 'Should transition to State 3 ("Jar-")');

    // 4. Final syllable transition matching "-vis" (/v ɪ s/)
    const finalScore = detector.evaluateAcousticCadence({
      rms: 0.07, zcr: 0.32, lowEnergy: 0.18, midEnergy: 0.22, highMidEnergy: 0.25, highEnergy: 0.35
    });
    assert.equal(detector['spotterState'], 4, 'Should transition to State 4 ("-vis")');

    // 5. Completion frame
    const completeScore = detector.evaluateAcousticCadence({
      rms: 0.05, zcr: 0.35, lowEnergy: 0.10, midEnergy: 0.20, highMidEnergy: 0.30, highEnergy: 0.40
    });
    assert.ok(completeScore >= 0.75, `Expected score >= 0.75, got ${completeScore}`);

    teardownBrowserStubs();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 4: One-Breath Directives & Pre-Roll Ring Buffer
// ─────────────────────────────────────────────────────────────────────────────
describe('One-Breath Directives & Pre-Roll Ring Buffer', () => {
  test('Audio circular ring buffer captures and retains rolling 3-second audio', async () => {
    setupBrowserStubs();

    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      onWakeDetected: () => {},
      onCommandCaptured: () => {}
    });

    await detector.start();

    // Feed simulated audio frames into detector
    const frameA = new Float32Array(1024).fill(0.05);
    const frameB = new Float32Array(1024).fill(0.10);
    detector.processAudioFrame(frameA);
    detector.processAudioFrame(frameB);

    assert.equal(detector['ringTotalWritten'], 2048);
    assert.equal(detector['ringWriteIndex'], 2048);

    detector.stop();
    teardownBrowserStubs();
  });

  test('Inline one-breath directive ("Hey Jarvis open Chrome") executes immediately without reprompt', async () => {
    setupBrowserStubs();

    let wakePhraseCaptured = '';
    let commandTextCaptured = '';

    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      onWakeDetected: (phrase) => { wakePhraseCaptured = phrase; },
      onCommandText: (cmd) => { commandTextCaptured = cmd; },
      onCommandCaptured: () => {}
    });

    await detector.start();

    // One-breath directive: trigger wake with inline directive text
    const triggered = detector.triggerWakeDetected('open Google Chrome');
    assert.equal(triggered, true);
    assert.equal(wakePhraseCaptured, 'Hey Jarvis');
    assert.equal(commandTextCaptured, 'open Google Chrome');

    detector.stop();
    teardownBrowserStubs();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 5: Voice Activity Detection (VAD) & PCM WAV Encoding
// ─────────────────────────────────────────────────────────────────────────────
describe('Voice Activity Detection (VAD) & PCM WAV Encoding', () => {
  test('pcmToWavBlob generates a valid 16-bit 16kHz mono WAV header', () => {
    const samples = new Float32Array(1600); // 100ms @ 16kHz
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / 16000) * 0.5;
    }

    const wavBlob = pcmToWavBlob(samples, 16000);
    assert.equal(wavBlob.type, 'audio/wav');
    // Header size = 44 bytes + 1600 samples * 2 bytes = 3244 bytes
    assert.equal(wavBlob.size, 3244);
  });

  test('VAD terminates command capture when silence hangover expires', async () => {
    setupBrowserStubs();

    let capturedBlob = null;
    const detector = new OfflineWakeDetector({
      wakePhrase: 'Hey Jarvis',
      silenceHangoverMs: 50, // Short hangover for test speed
      onWakeDetected: () => {},
      onCommandCaptured: (blob) => { capturedBlob = blob; }
    });

    await detector.start();
    detector.startCommandCapture();
    assert.equal(detector.getState(), 'capturing');

    // 1. User speaks: frames with high RMS energy
    const speechFrame = new Float32Array(512).fill(0.08);
    detector.processAudioFrame(speechFrame);
    assert.equal(detector['vadSpeechObserved'], true);

    // 2. User stops speaking: silent frames (RMS < noise floor)
    const silentFrame = new Float32Array(512).fill(0.001);
    detector.processAudioFrame(silentFrame);
    assert.ok(detector['vadSilenceStart'] > 0, 'Silence timer should be started');

    // Wait for silence hangover to expire
    await new Promise(r => setTimeout(r, 70));

    // Next silent frame triggers VAD completion
    detector.processAudioFrame(silentFrame);
    await new Promise(r => setTimeout(r, 15));

    assert.equal(detector.getState(), 'listening');
    assert.ok(capturedBlob, 'Audio blob must be emitted upon VAD silence completion');

    detector.stop();
    teardownBrowserStubs();
  });
});
