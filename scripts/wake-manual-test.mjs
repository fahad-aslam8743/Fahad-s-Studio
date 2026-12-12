#!/usr/bin/env node
// JARVIS Manual Verification Script — P1 Wake Detector, Gating & Echo Loopback
//
// Usage:
//   node scripts/wake-manual-test.mjs
//
// This script runs automated validation of the 10 near-miss phrases and provides
// structured, numbered manual test protocols for physical hardware verification.

import {
  calculateUtteranceSimilarity,
  isAcousticEcho,
  extractFrameFeatures,
  OfflineWakeDetector
} from '../apps/ui/lib/offline-wake-detector.ts';

console.log('='.repeat(72));
console.log('   JARVIS ACOUSTIC WAKE DETECTOR & ECHO GATING VERIFICATION HARNESS');
console.log('='.repeat(72));
console.log();

// ── Part 1: Automated Simulation of 10 Near-Miss Phrases ───────────────────

console.log('1. AUTOMATED NEAR-MISS PHONETIC CADENCE REJECTION TEST');
console.log('-'.repeat(72));

const detector = new OfflineWakeDetector({
  wakePhrase: 'Hey Jarvis',
  sensitivity: 0.50,
  onWakeDetected: () => {},
  onCommandCaptured: () => {}
});

const nearMissCases = [
  {
    name: '1. "hey Travis"',
    description: 'Stop plosive /t r/ onset with high frequency burst, lacking affricate /dʒ/',
    feats: { rms: 0.08, zcr: 0.45, lowEnergy: 0.12, midEnergy: 0.20, highMidEnergy: 0.28, highEnergy: 0.40 },
    maxScore: 0.40
  },
  {
    name: '2. "hey service"',
    description: 'Unvoiced sibilant /s/ onset with high spectral hiss, lacking affricate /dʒ/',
    feats: { rms: 0.07, zcr: 0.52, lowEnergy: 0.08, midEnergy: 0.15, highMidEnergy: 0.25, highEnergy: 0.52 },
    maxScore: 0.35
  },
  {
    name: '3. "Jarvis" alone',
    description: 'Lacks initial syllable "Hey" (/h eɪ/) and inter-word valley',
    feats: { rms: 0.09, zcr: 0.18, lowEnergy: 0.45, midEnergy: 0.35, highMidEnergy: 0.12, highEnergy: 0.08 },
    maxScore: 0.30
  },
  {
    name: '4. "hey harvest"',
    description: 'Aspiration /h/ on second word instead of voiced affricate /dʒ/, ends in stop /t/',
    feats: { rms: 0.06, zcr: 0.25, lowEnergy: 0.15, midEnergy: 0.22, highMidEnergy: 0.38, highEnergy: 0.25 },
    maxScore: 0.40
  },
  {
    name: '5. "a jar is"',
    description: 'Unstressed schwa onset /ə/, altered rhythmic cadence',
    feats: { rms: 0.03, zcr: 0.15, lowEnergy: 0.20, midEnergy: 0.25, highMidEnergy: 0.30, highEnergy: 0.25 },
    maxScore: 0.35
  },
  {
    name: '6. "hey darkness"',
    description: 'Stop /d/ + velar stop /k/ with nasal /n/, missing /v/ and sibilant /s/ coda',
    feats: { rms: 0.07, zcr: 0.12, lowEnergy: 0.55, midEnergy: 0.25, highMidEnergy: 0.12, highEnergy: 0.08 },
    maxScore: 0.40
  },
  {
    name: '7. "hey target"',
    description: 'Onset plosive /t/ + velar /ɡ/',
    feats: { rms: 0.07, zcr: 0.42, lowEnergy: 0.10, midEnergy: 0.20, highMidEnergy: 0.30, highEnergy: 0.40 },
    maxScore: 0.35
  },
  {
    name: '8. "play artists"',
    description: 'Plosive onset /p l/ with no aspiration /h/',
    feats: { rms: 0.08, zcr: 0.38, lowEnergy: 0.15, midEnergy: 0.22, highMidEnergy: 0.35, highEnergy: 0.28 },
    maxScore: 0.35
  },
  {
    name: '9. "they started"',
    description: 'Voiced dental fricative /ð/, missing /dʒ/',
    feats: { rms: 0.06, zcr: 0.30, lowEnergy: 0.22, midEnergy: 0.25, highMidEnergy: 0.28, highEnergy: 0.25 },
    maxScore: 0.35
  },
  {
    name: '10. TV audio / chatter',
    description: 'Random cadence, diffuse multi-speaker energy',
    feats: { rms: 0.02, zcr: 0.20, lowEnergy: 0.25, midEnergy: 0.25, highMidEnergy: 0.25, highEnergy: 0.25 },
    maxScore: 0.25
  }
];

let allPassed = true;
for (const testCase of nearMissCases) {
  detector['spotterState'] = testCase.name.includes('alone') ? 0 : 2;
  const score = detector.evaluateAcousticCadence(testCase.feats);
  const passed = score <= testCase.maxScore;
  if (!passed) allPassed = false;
  const status = passed ? 'REJECTED (PASSED)' : 'FALSE TRIGGER (FAILED)';
  console.log(`  ${testCase.name.padEnd(24)} -> Score: ${score.toFixed(2)} / Max: ${testCase.maxScore.toFixed(2)} [${status}]`);
  console.log(`     Acoustic trait: ${testCase.description}`);
}

console.log();
console.log(`Near-Miss Rejection Suite: ${allPassed ? 'ALL 10 NEAR-MISS PHRASES REJECTED' : 'FAILURES DETECTED'}`);
console.log();

// ── Part 2: Layer 4 Transcript Similarity Self-Response Rejection ──────────

console.log('2. LAYER 4 TRANSCRIPT-SIMILARITY ECHO SHIELD VALIDATION');
console.log('-'.repeat(72));

const assistantHistory = [
  'Yes, sir? How may I assist you today?',
  'Opened Google Chrome for you.',
  'Now playing Kesariya on YouTube at 70 percent volume.',
  'You have three unread emails in your inbox from GitHub.'
];

const echoQueries = [
  { text: 'Now playing Kesariya on YouTube at 70 percent volume', expectedEcho: true, desc: 'Exact repeat of previous TTS response' },
  { text: 'Kesariya on YouTube', expectedEcho: true, desc: 'Acoustic room reflection substring' },
  { text: 'opened google chrome', expectedEcho: true, desc: 'Slight transcription variance of assistant statement' },
  { text: 'yes sir how may I assist you', expectedEcho: true, desc: 'Acoustic reflection of greeting' },
  { text: 'open notepad', expectedEcho: false, desc: 'Legitimate distinct user directive' },
  { text: 'what is the current time in Lahore', expectedEcho: false, desc: 'Legitimate user question' }
];

for (const q of echoQueries) {
  const isEcho = isAcousticEcho(q.text, assistantHistory);
  const match = isEcho === q.expectedEcho;
  const label = match ? 'PASSED' : 'FAILED';
  console.log(`  "${q.text.slice(0, 36)}" -> Echo Detected: ${isEcho} (Expected: ${q.expectedEcho}) [${label}]`);
}

console.log();

// ── Part 3: Physical Hardware Verification Protocols ──────────────────────

console.log('='.repeat(72));
console.log('   PHYSICAL HARDWARE VERIFICATION PROTOCOLS (WINDOWS 10/11)');
console.log('='.repeat(72));
console.log(`
PROTOCOL A: 10 NEAR-MISS SPOKEN PHRASE VERIFICATION (MICROPHONE)
1. Launch JARVIS desktop app: pnpm --filter @jarvis/desktop start
2. Minimize or hide JARVIS into the Windows system tray.
3. Speak each of the 10 test phrases clearly at normal volume (1-2 meters from mic):
   a. "hey Travis"
   b. "hey service"
   c. "Jarvis" (alone, without "Hey")
   d. "hey harvest"
   e. "a jar is"
   f. "hey darkness"
   g. "hey target"
   h. "play artists"
   i. "they started"
   j. Play YouTube or TV news audio in the background for 60 seconds
4. VERIFY: The JARVIS HUD remains hidden in the tray with ZERO activations.
5. Speak "Hey Jarvis".
6. VERIFY: The high-tech dual-tone chime plays immediately and the HUD appears!

PROTOCOL B: 70% SPEAKER VOLUME LOOPBACK & ECHO SUPPRESSION TEST
1. Set Windows master speaker volume to 70%.
2. Say: "Hey Jarvis, tell me a comprehensive story about the history of artificial intelligence."
3. JARVIS will stream a long, multi-sentence spoken response through your speakers.
4. While JARVIS is speaking out loud at 70% volume:
   - Observe the WakeWord HUD pill: it shows "HALF-DUPLEX ECHO SHIELD (SPEAKING)" in cyan.
   - Microphone frames are completely gated in software (Layer 1).
   - Attempt speaking "Hey Jarvis" over the speaker audio.
5. When JARVIS finishes speaking:
   - Observe the 1200ms drain settling window (Layer 2) allowing room reflections to decay.
   - If your room has high reverberation, Layer 4 similarity filter drops any transcript
     matching what JARVIS just spoke.
6. VERIFY: JARVIS never responds to its own voice, never enters an infinite self-dialogue loop.

PROTOCOL C: ONE-BREATH DIRECTIVE TEST
1. Without pausing between the wake word and command, say in one breath:
   "Hey Jarvis, open Chrome"
2. VERIFY:
   - The dual-tone chime plays.
   - Trailing speech ("open Chrome") from the 3-second pre-roll circular buffer is preserved.
   - VAD monitors your voice until silence (~1000ms hangover).
   - Chrome opens immediately without asking you to repeat yourself.
`);
console.log('='.repeat(72));
