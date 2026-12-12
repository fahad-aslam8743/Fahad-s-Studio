import test from 'node:test';
import assert from 'node:assert/strict';
import {SpeechChunker} from '../../../apps/ui/lib/speech-chunker.ts';

test('short greeting "Hello. How may I assist you today?" is NOT split into two tiny sequential TTS requests', () => {
  const chunker = new SpeechChunker({minWords: 6, minChars: 40});

  const deltas = ['Hello.', ' How', ' may', ' I', ' assist', ' you', ' today?'];
  const emittedChunks = [];

  for (const delta of deltas) {
    const ready = chunker.push(delta);
    emittedChunks.push(...ready);
  }

  assert.equal(emittedChunks.length, 0, 'Must not emit "Hello." prematurely as a tiny fragment');

  const finalChunks = chunker.flush();
  emittedChunks.push(...finalChunks);

  assert.equal(emittedChunks.length, 1, 'Must combine into exactly ONE natural spoken chunk');
  assert.equal(emittedChunks[0], 'Hello. How may I assist you today?');
});

test('longer multi-sentence responses stream naturally without artificial delay', () => {
  const chunker = new SpeechChunker({minWords: 6, minChars: 40});
  const text1 = 'Photosynthesis is the process by which green plants create food from sunlight and carbon dioxide. ';
  const text2 = 'This biological process releases essential oxygen into the Earth atmosphere.';

  const chunk1 = chunker.push(text1);
  assert.equal(chunk1.length, 1);
  assert.match(chunk1[0], /Photosynthesis is the process/);

  const chunk2 = chunker.push(text2);
  const finalChunk = chunker.flush();
  const allSecond = [...chunk2, ...finalChunk];
  assert.equal(allSecond.length, 1);
  assert.match(allSecond[0], /releases essential oxygen/);
});

test('chunker reset() flushes buffer immediately on user interruption', () => {
  const chunker = new SpeechChunker();
  chunker.push('Wait, I was saying something...');
  assert.ok(chunker.getBuffer().length > 0);
  chunker.reset();
  assert.equal(chunker.getBuffer().length, 0);
  assert.equal(chunker.flush().length, 0);
});

test('one-word and short 1-to-6-word complete first sentences speak cleanly without stalling', () => {
  // 1. One-word response flushes cleanly
  const oneWord = new SpeechChunker({firstMinWords: 2, firstMinChars: 12, minWords: 12, minChars: 100});
  assert.deepEqual(oneWord.push('Done.'), []);
  assert.deepEqual(oneWord.flush(), ['Done.']);

  // 2. Short 3-word complete first sentence emits IMMEDIATELY during streaming (not held until end of paragraph!)
  const shortFirst = new SpeechChunker({firstMinWords: 2, firstMinChars: 12, minWords: 12, minChars: 100});
  const firstOut = shortFirst.push('Opening YouTube now. ');
  assert.deepEqual(firstOut, ['Opening YouTube now.'], 'Short 3-word complete sentence must emit immediately for low first-audio latency');

  // 3. Subsequent medium/long multi-paragraph content groups naturally and flushes final sentence
  const p1 = shortFirst.push('Here is the first detailed paragraph explaining how your local browser session stays active and avoids duplicate tabs. ');
  const p2 = shortFirst.push('\n\nAnd here is a closing sentence.');
  const tail = shortFirst.flush();
  const all = [...firstOut, ...p1, ...p2, ...tail];
  assert.ok(all.length >= 2);
  assert.match(all[all.length - 1], /closing sentence\.$/);
});

test('SpeechChunker prevents duplicate consecutive chunks and protects abbreviations, decimals, and URLs', () => {
  const chunker = new SpeechChunker({firstMinWords: 2, firstMinChars: 12, minWords: 4, minChars: 20});

  const c1 = chunker.push('Dr. Irfan checked version 3.14 on https://youtube.com today. ');
  assert.equal(c1.length, 1);
  assert.equal(c1[0], 'Dr. Irfan checked version 3.14 on https://youtube.com today.');

  // Identical repeated sentence is suppressed to avoid duplicate TTS playback
  const dup = chunker.push('Dr. Irfan checked version 3.14 on https://youtube.com today. ');
  assert.equal(dup.length, 0, 'Duplicate consecutive chunk must be suppressed');
});
