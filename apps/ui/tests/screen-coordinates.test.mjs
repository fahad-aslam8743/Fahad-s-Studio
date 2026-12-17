import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mapScreenshotPointToScreen} from '../lib/screen-coordinates.ts';

test('maps a resized screenshot point to native monitor pixels', () => {
  assert.deepEqual(mapScreenshotPointToScreen({
    x: 640, y: 360,
    frameWidth: 1280, frameHeight: 720,
    sourceWidth: 2560, sourceHeight: 1440,
    originX: 0, originY: 0
  }), {x: 1280, y: 720});
});

test('preserves negative secondary-monitor origins', () => {
  assert.deepEqual(mapScreenshotPointToScreen({
    x: 640, y: 400,
    frameWidth: 1280, frameHeight: 800,
    sourceWidth: 1920, sourceHeight: 1200,
    originX: -1920, originY: -120
  }), {x: -960, y: 480});
});

test('rejects points outside the visible screenshot instead of clicking at an edge', () => {
  const base = {
    frameWidth: 1280, frameHeight: 800,
    sourceWidth: 1920, sourceHeight: 1200,
    originX: 0, originY: 0
  };
  assert.throws(() => mapScreenshotPointToScreen({...base, x: -1, y: 10}));
  assert.throws(() => mapScreenshotPointToScreen({...base, x: 1280, y: 10}));
  assert.throws(() => mapScreenshotPointToScreen({...base, x: 10, y: 800}));
});

test('rejects invalid screen geometry', () => {
  assert.throws(() => mapScreenshotPointToScreen({
    x: 10, y: 10, frameWidth: 0, frameHeight: 800,
    sourceWidth: 1920, sourceHeight: 1200, originX: 0, originY: 0
  }));
});
