const test = require('node:test');
const assert = require('node:assert/strict');
const {WakeRestartPolicy, clampWakeThreshold, WAKE_MIN_THRESHOLD, WAKE_MAX_THRESHOLD} = require('../dist/wake-supervisor.js');

test('threshold is clamped so a loud slider can never reach the false-trigger zone', () => {
  assert.equal(clampWakeThreshold(0.05), WAKE_MIN_THRESHOLD);
  assert.equal(clampWakeThreshold(0.3), WAKE_MIN_THRESHOLD);
  assert.equal(clampWakeThreshold(7), WAKE_MAX_THRESHOLD);
  assert.equal(clampWakeThreshold('x'), 0.6);
  assert.equal(clampWakeThreshold(undefined), 0.6);
  assert.equal(clampWakeThreshold(0.7), 0.7);
});

test('an unexpected crash restarts with growing backoff', () => {
  const p = new WakeRestartPolicy([1000, 2000, 5000], 30000);
  const d1 = p.onExit({code: 1, intentional: false, uptimeMs: 500});
  const d2 = p.onExit({code: 1, intentional: false, uptimeMs: 500});
  assert.deepEqual([d1.action, d1.delayMs, d1.attempt], ['restart', 1000, 1]);
  assert.deepEqual([d2.action, d2.delayMs, d2.attempt], ['restart', 2000, 2]);
});

test('gives up after repeated failures and says so', () => {
  const p = new WakeRestartPolicy([10, 20], 30000);
  p.onExit({code: 1, intentional: false, uptimeMs: 1});
  p.onExit({code: 1, intentional: false, uptimeMs: 1});
  const d = p.onExit({code: 1, intentional: false, uptimeMs: 1});
  assert.equal(d.action, 'give_up');
  assert.equal(d.reason, 'too_many_failures');
  assert.match(d.message, /Push-to-Talk/);
});

test('missing deps / model / failed self-test are fatal: no pointless restart loop', () => {
  for (const code of [2, 3, 5]) {
    const d = new WakeRestartPolicy().onExit({code, intentional: false, uptimeMs: 100});
    assert.equal(d.action, 'give_up');
    assert.equal(d.reason, 'fatal');
    assert.match(d.message, /installer/);
  }
});

test('a microphone failure (code 4) is retried, an intentional stop is not', () => {
  assert.equal(new WakeRestartPolicy().onExit({code: 4, intentional: false, uptimeMs: 100}).action, 'restart');
  const d = new WakeRestartPolicy().onExit({code: 0, intentional: true, uptimeMs: 100});
  assert.equal(d.action, 'give_up');
  assert.equal(d.reason, 'intentional');
});

test('a long stable run resets the failure budget', () => {
  const p = new WakeRestartPolicy([10, 20], 30000);
  p.onExit({code: 1, intentional: false, uptimeMs: 1});
  p.onExit({code: 1, intentional: false, uptimeMs: 1});
  const d = p.onExit({code: 1, intentional: false, uptimeMs: 60000});
  assert.equal(d.action, 'restart');
  assert.equal(d.attempt, 1);
});
