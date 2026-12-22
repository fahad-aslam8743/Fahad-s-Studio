import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createLiveAudioMessage,
  createLiveVideoMessage,
  DEFAULT_GEMINI_LIVE_MODEL,
  LIVE_FUNCTION_CALL_BEHAVIOR,
  isLiveStopCommand,
  isLiveSessionCurrent,
  readLiveTranscriptions,
  shouldStartLiveLaunch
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

test('each wake event starts only once, while later events and manual retry remain possible', () => {
  assert.equal(shouldStartLiveLaunch(7, null, true, false, false), true);
  assert.equal(shouldStartLiveLaunch(7, 7, true, false, false), false);
  assert.equal(shouldStartLiveLaunch(8, 7, true, false, false), true);
  assert.equal(shouldStartLiveLaunch(8, 7, false, false, false), false);
  assert.equal(shouldStartLiveLaunch(8, 7, true, true, false), false);
  assert.equal(shouldStartLiveLaunch(8, 7, true, false, true), false);
});

test('voice stop commands work with or without the Hey Jarvis prefix', () => {
  for (const phrase of ['stop', 'please stop', 'pause', 'cancel', 'Hey Jarvis, stop', 'JARVIS give me control', "I'll take over", 'let me take over']) {
    assert.equal(isLiveStopCommand(phrase), true, phrase);
  }
  assert.equal(isLiveStopCommand("please don't stop until the download finishes"), false);
  assert.equal(isLiveStopCommand('open settings'), false);
});

test('native computer tool calls are blocking so JARVIS waits for each action result', () => {
  assert.equal(LIVE_FUNCTION_CALL_BEHAVIOR, 'BLOCKING');
});

test('stale or closed live sessions cannot deliver messages or tool results into a replacement session', () => {
  assert.equal(isLiveSessionCurrent(3, 3, false, true, true), true);
  assert.equal(isLiveSessionCurrent(2, 3, false, true, true), false);
  assert.equal(isLiveSessionCurrent(3, 3, true, true, true), false);
  assert.equal(isLiveSessionCurrent(3, 3, false, false, true), false);
  assert.equal(isLiveSessionCurrent(3, 3, false, true, false), false);
});
