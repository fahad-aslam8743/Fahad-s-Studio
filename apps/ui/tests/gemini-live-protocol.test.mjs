import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createLiveAudioMessage,
  createLiveVideoMessage,
  DEFAULT_GEMINI_LIVE_MODEL,
  readLiveTranscriptions
} from '../lib/gemini-live-protocol.ts';

test('Live API audio uses the current realtimeInput.audio envelope', () => {
  const message = createLiveAudioMessage('AQID');
  assert.deepEqual(message, {
    realtimeInput: {audio: {mimeType: 'audio/pcm;rate=16000', data: 'AQID'}}
  });
  assert.equal('mediaChunks' in message.realtimeInput, false);
});

test('Live API screen frames use realtimeInput.video, not the deprecated mediaChunks field', () => {
  const message = createLiveVideoMessage('/9j/4AAQ');
  assert.deepEqual(message, {
    realtimeInput: {video: {mimeType: 'image/jpeg', data: '/9j/4AAQ'}}
  });
  assert.equal('mediaChunks' in message.realtimeInput, false);
});

test('empty audio and video payloads are rejected before socket send', () => {
  assert.throws(() => createLiveAudioMessage(''), /non-empty/);
  assert.throws(() => createLiveVideoMessage(''), /non-empty/);
});

test('default Live API model is the supported legacy model for history seeding', () => {
  assert.equal(DEFAULT_GEMINI_LIVE_MODEL, 'models/gemini-4-live');
});

test('reads input and output transcriptions from the correct serverContent envelope', () => {
  assert.deepEqual(readLiveTranscriptions({
    serverContent: {
      inputTranscription: {text: 'open calculator'},
      outputTranscription: {text: 'Opening Calculator'}
    }
  }), {inputText: 'open calculator', outputText: 'Opening Calculator'});
});

test('retains compatibility with providers that place transcription at the top level', () => {
  assert.deepEqual(readLiveTranscriptions({
    input_transcription: {text: 'hello'},
    output_transcription: {text: 'hi'}
  }), {inputText: 'hello', outputText: 'hi'});
});
