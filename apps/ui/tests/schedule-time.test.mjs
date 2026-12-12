import test from 'node:test';
import assert from 'node:assert/strict';
import {nextLocalOccurrence} from '../lib/schedule-time.ts';

test('local publication time schedules later today when still in the future', () => {
  const now = new Date(2026, 10, 7, 18, 30, 45);
  const expected = new Date(2026, 10, 7, 20, 0, 0, 0).toISOString();
  assert.equal(nextLocalOccurrence('20:00', now), expected);
});

test('local publication time schedules tomorrow when today time has passed', () => {
  const now = new Date(2026, 10, 7, 20, 0, 1);
  const expected = new Date(2026, 10, 8, 20, 0, 0, 0).toISOString();
  assert.equal(nextLocalOccurrence('20:00', now), expected);
});

test('invalid wall-clock values are rejected instead of silently scheduling now', () => {
  for (const value of ['25:00', '12:60', '8pm', '']) assert.throws(() => nextLocalOccurrence(value));
});
