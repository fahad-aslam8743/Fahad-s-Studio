export const DEFAULT_GEMINI_LIVE_MODEL = 'models/gemini-4-live';
export const LIVE_AUDIO_MIME_TYPE = 'audio/pcm;rate=16000';
export const LIVE_VIDEO_MIME_TYPE = 'image/jpeg';
// JARVIS executes exactly one native action at a time and waits for its result.
export const LIVE_FUNCTION_CALL_BEHAVIOR = 'BLOCKING' as const;

export function createLiveAudioMessage(data: string) {
  if (typeof data !== 'string' || !data) throw new TypeError('Live audio payload must be a non-empty base64 string.');
  return {realtimeInput: {audio: {mimeType: LIVE_AUDIO_MIME_TYPE, data}}};
}

export function createLiveVideoMessage(data: string) {
  if (typeof data !== 'string' || !data) throw new TypeError('Live video payload must be a non-empty base64 string.');
  return {realtimeInput: {video: {mimeType: LIVE_VIDEO_MIME_TYPE, data}}};
}

type MessageRecord = Record<string, any>;

function asRecord(value: unknown): MessageRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as MessageRecord : {};
}

export function readLiveTranscriptions(rawMessage: unknown): {inputText: string; outputText: string} {
  const message = asRecord(rawMessage);
  const content = asRecord(message.serverContent ?? message.server_content);
  const input = asRecord(content.inputTranscription ?? content.input_transcription ?? message.inputTranscription ?? message.input_transcription);
  const output = asRecord(content.outputTranscription ?? content.output_transcription ?? message.outputTranscription ?? message.output_transcription);
  return {
    inputText: typeof input.text === 'string' ? input.text : '',
    outputText: typeof output.text === 'string' ? output.text : ''
  };
}

export function shouldStartLiveLaunch(
  launchId: number | null | undefined,
  lastStartedLaunchId: number | null,
  screenReady: boolean,
  active: boolean,
  starting: boolean
): boolean {
  return launchId !== null && launchId !== undefined &&
    launchId !== lastStartedLaunchId && screenReady && !active && !starting;
}

export function isLiveStopCommand(value: unknown): boolean {
  let text = String(value ?? '').trim();
  if (!text) return false;
  text = text.replace(/^(?:hey\s+)?jarvis[\s,:-]*/i, '').replace(/^please\s+/i, '').trim();
  return /^(?:stop|pause|cancel)\b|^(?:give me control|let me take over|i(?:'|’)ll take over|i am taking over)\b/i.test(text);
}

export function isLiveSessionCurrent(
  generation: number,
  currentGeneration: number,
  stopped: boolean,
  ownsSocket: boolean,
  socketOpen: boolean
): boolean {
  return !stopped && generation === currentGeneration && ownsSocket && socketOpen;
}
