import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WakePhraseDetector, wakeThresholdFromSensitivity, WAKE_ENGINE_MIN_THRESHOLD} from '../lib/offline-wake-detector.ts';

test('Electron idle wake uses the local bridge and never starts idle SpeechRecognition', async () => {
  const g = globalThis;
  g.window = g;
  let browserRecognitionStarts = 0;
  class FakeSpeechRecognition { start() { browserRecognitionStarts++; } stop() {} }
  g.SpeechRecognition = FakeSpeechRecognition;
  g.webkitSpeechRecognition = FakeSpeechRecognition;
  const calls = [];
  let eventHandler;
  g.jarvis = {
    wakeStart: async options => { calls.push(['start', options]); return {success: true, starting: true}; },
    wakePause: async () => { calls.push(['pause']); },
    wakeResume: async () => { calls.push(['resume']); },
    wakeStop: async () => { calls.push(['stop']); },
    wakeSetThreshold: async threshold => { calls.push(['threshold', threshold]); },
    onWakeEvent: handler => { eventHandler = handler; return () => { calls.push(['unsubscribe']); }; },
    showAndFocus: async () => { calls.push(['focus']); }
  };

  let wakes = 0;
  const states = [];
  const detector = new WakePhraseDetector({
    wakePhrase: 'Hey Jarvis',
    onWakeDetected: () => { wakes++; },
    onCommandCaptured: () => {},
    onStateChange: state => states.push(state)
  });

  await detector.start();
  assert.deepEqual(calls[0], ['start', {threshold: 0.65}]);
  assert.equal(browserRecognitionStarts, 0, 'idle wake must not start browser SpeechRecognition');
  eventHandler({event: 'ready', local: true});
  assert.equal(detector.getState(), 'listening');
  eventHandler({event: 'wake', phrase: 'Hey Jarvis', score: 0.9});
  assert.equal(wakes, 1);
  detector.setSensitivity(0.7);
  assert.deepEqual(calls.find(x => x[0] === 'threshold'), ['threshold', 0.55]);
  detector.setSensitivity(0.9);
  assert.equal(calls.filter(x => x[0] === 'threshold').at(-1)[1], WAKE_ENGINE_MIN_THRESHOLD);

  detector.suspend();
  assert.ok(calls.some(x => x[0] === 'pause'));
  detector.resumeWithGrace(1);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(calls.some(x => x[0] === 'resume'));
  detector.stop();
  assert.ok(calls.some(x => x[0] === 'unsubscribe'));
  assert.ok(calls.some(x => x[0] === 'stop'));
  delete g.jarvis;
  delete g.SpeechRecognition;
  delete g.webkitSpeechRecognition;
});


function installDesktop(extra = {}) {
  const g = globalThis;
  g.window = g;
  const state = {srStarts: 0, handler: null, calls: []};
  class FakeSR { start() { state.srStarts++; } stop() {} }
  g.SpeechRecognition = FakeSR; g.webkitSpeechRecognition = FakeSR;
  g.jarvis = {
    wakeStart: async o => { state.calls.push(['start', o]); return {success: true, starting: true}; },
    wakePause: async () => {}, wakeResume: async () => {}, wakeStop: async () => {}, wakeSetThreshold: async () => {},
    onWakeEvent: h => { state.handler = h; return () => {}; },
    showAndFocus: async () => {},
    ...extra
  };
  state.cleanup = () => { delete g.jarvis; delete g.SpeechRecognition; delete g.webkitSpeechRecognition; };
  return state;
}

test('sensitivity -> engine threshold never drops into the false-trigger zone', () => {
  for (let s = 0; s <= 1.0001; s += 0.05) {
    const t = wakeThresholdFromSensitivity(s);
    assert.ok(t >= 0.45 && t <= 0.85, `sensitivity ${s} gave threshold ${t}`);
  }
  assert.equal(wakeThresholdFromSensitivity(0.9), 0.45);
  assert.ok(wakeThresholdFromSensitivity(0.7) > 0.33, '"Jarvis" alone (0.33) must stay below the High preset');
  assert.ok(wakeThresholdFromSensitivity(0.1) > wakeThresholdFromSensitivity(0.9), 'higher sensitivity = lower threshold');
  assert.equal(wakeThresholdFromSensitivity(NaN), wakeThresholdFromSensitivity(0.5));
});

test('a dead engine is never shown as listening: stopped => unavailable + error, restarting => initializing, ready => listening', async () => {
  const d = installDesktop();
  const errors = [];
  const detector = new WakePhraseDetector({wakePhrase: 'Hey Jarvis', onWakeDetected: () => {}, onCommandCaptured: () => {}, onError: e => errors.push(e)});
  await detector.start();
  d.handler({event: 'ready'});
  assert.equal(detector.getState(), 'listening');

  d.handler({event: 'restarting', attempt: 1, delayMs: 1000});
  assert.equal(detector.getState(), 'initializing');
  d.handler({event: 'ready'});
  assert.equal(detector.getState(), 'listening');

  d.handler({event: 'stopped', code: 3, fatal: true, reason: 'fatal', message: 'Re-run the wake engine installer.'});
  assert.equal(detector.getState(), 'unavailable');
  assert.match(errors.at(-1), /installer/);

  detector.stop();
  d.cleanup();
});

test('stopped/restarting are delivered even while the detector is suspended (JARVIS speaking)', async () => {
  const d = installDesktop();
  const detector = new WakePhraseDetector({wakePhrase: 'Hey Jarvis', onWakeDetected: () => {}, onCommandCaptured: () => {}, onError: () => {}});
  await detector.start();
  d.handler({event: 'ready'});
  detector.suspend();
  d.handler({event: 'stopped', code: 1, fatal: true, reason: 'too_many_failures', message: 'gave up'});
  assert.equal(detector.getState(), 'unavailable');
  detector.stop();
  d.cleanup();
});

test('an intentional stop event does not raise an error', async () => {
  const d = installDesktop();
  const errors = [];
  const detector = new WakePhraseDetector({wakePhrase: 'Hey Jarvis', onWakeDetected: () => {}, onCommandCaptured: () => {}, onError: e => errors.push(e)});
  await detector.start();
  d.handler({event: 'ready'});
  d.handler({event: 'stopped', code: 0, reason: 'intentional'});
  assert.equal(errors.length, 0);
  detector.stop();
  d.cleanup();
});

test('one-breath: local wake starts recording immediately (no greeting first) and never uses browser SpeechRecognition', async () => {
  const d = installDesktop();
  const seen = [];
  const detector = new WakePhraseDetector({
    wakePhrase: 'Hey Jarvis',
    onWakeDetected: (_p, startCapture, opts) => { seen.push(opts); startCapture?.(); },
    onCommandCaptured: () => {}
  });
  await detector.start();
  d.handler({event: 'ready'});
  const before = d.srStarts;
  d.handler({event: 'wake', phrase: 'Hey Jarvis', score: 0.9});
  assert.deepEqual(seen, [{immediate: true}], 'host must be told to skip the spoken greeting');
  assert.equal(detector.getState(), 'capturing', 'recording must already be running when the wake fires');
  assert.equal(d.srStarts, before, 'command capture must not touch browser SpeechRecognition in Electron');
  detector.stop();
  d.cleanup();
});

test('one-breath: a wake the host rejects does not start recording', async () => {
  const d = installDesktop();
  const detector = new WakePhraseDetector({wakePhrase: 'Hey Jarvis', onWakeDetected: () => { /* host rejects: never calls startCapture */ }, onCommandCaptured: () => {}});
  await detector.start();
  d.handler({event: 'ready'});
  d.handler({event: 'wake', phrase: 'Hey Jarvis', score: 0.9});
  assert.notEqual(detector.getState(), 'capturing');
  detector.stop();
  d.cleanup();
});
