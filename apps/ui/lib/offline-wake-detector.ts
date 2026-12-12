// JARVIS wake phrase and voice directive capture.
// IMPORTANT PRIVACY/ACCURACY NOTE:
// The current wake phrase recognizer uses the browser's SpeechRecognition API.
// Chromium may process microphone audio through a remote speech service. The
// lightweight PCM cadence scorer below is only a heuristic and is NOT a
// production-grade keyword model. Do not describe this implementation as
// guaranteed offline or as a true always-on local keyword detector.
//
// A dedicated local engine (for example Picovoice Porcupine with a custom
// Web/WASM Hey Jarvis .ppn model) must replace the browser recognizer before
// making an offline/privacy guarantee. Command capture can still use the
// browser recognizer as a transcription aid and the recorded audio path.

export type WakeDetectorState =
  | 'disabled'
  | 'initializing'
  | 'listening'
  | 'capturing'
  | 'suspended'
  | 'unavailable'
  | 'api_unavailable';

export interface WakeDetectorOptions {
  wakePhrase?: string;
  aliases?: string[];
  sensitivity?: 'high' | 'normal' | number;
  cooldownMs?: number;
  drainMs?: number;
  silenceHangoverMs?: number;
  onWakeDetected: (phrase: string, startCapture?: () => void, opts?: {immediate?: boolean}) => void;
  onCommandCaptured: (audioBlob: Blob) => void;
  onCommandText?: (text: string) => void;
  onStateChange?: (state: WakeDetectorState) => void;
  onError?: (err: string) => void;
}

// ── Local engine threshold mapping ──────────────────────────────────────────
// The slider is "Sensitivity" (higher = more eager). The openWakeWord score threshold is the
// opposite way round, and must never fall into the false-trigger zone: "Jarvis" alone scores ~0.33
// and "Hey Travis" ~0.28, so thresholds below 0.45 are not allowed regardless of the slider.
export const WAKE_ENGINE_MIN_THRESHOLD = 0.45;
export const WAKE_ENGINE_MAX_THRESHOLD = 0.85;
export function wakeThresholdFromSensitivity(sensitivity: number): number {
  const s = Number.isFinite(sensitivity) ? Math.min(0.90, Math.max(0.10, sensitivity)) : 0.50;
  // 0.10 (strict) -> 0.85 ... 0.90 (eager) -> 0.45, linear
  const t = WAKE_ENGINE_MAX_THRESHOLD - ((s - 0.10) / 0.80) * (WAKE_ENGINE_MAX_THRESHOLD - WAKE_ENGINE_MIN_THRESHOLD);
  return Math.round(Math.max(WAKE_ENGINE_MIN_THRESHOLD, Math.min(WAKE_ENGINE_MAX_THRESHOLD, t)) * 1000) / 1000;
}

// ── Pure String Normalization & Phrase Matching ─────────────────────────────

export function normalizePhrase(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface MatchResult {
  detected: boolean;
  matchedPhrase: string;
  commandAfter: string;
}

export function matchWakePhrase(
  transcript: string,
  targetPhrase: string,
  aliases: string[] = []
): MatchResult {
  const normTranscript = normalizePhrase(transcript);
  const targetNorm = normalizePhrase(targetPhrase);

  if (!targetNorm || !normTranscript) {
    return {detected: false, matchedPhrase: '', commandAfter: ''};
  }

  const candidates = [targetNorm, ...aliases.map(normalizePhrase).filter(Boolean)];

  for (const candidate of candidates) {
    let searchStart = 0;
    while (searchStart < normTranscript.length) {
      const idx = normTranscript.indexOf(candidate, searchStart);
      if (idx === -1) break;

      const isWordStart = idx === 0 || normTranscript[idx - 1] === ' ';
      const afterIdx = idx + candidate.length;
      const isWordEnd = afterIdx >= normTranscript.length || normTranscript[afterIdx] === ' ';

      if (isWordStart && isWordEnd) {
        const commandAfter = normTranscript.slice(afterIdx).trim();
        return {detected: true, matchedPhrase: candidate, commandAfter};
      }

      searchStart = idx + 1;
    }
  }

  return {detected: false, matchedPhrase: '', commandAfter: ''};
}

export function transcriptContainsWakePhrase(
  transcript: string,
  wakePhraseNorm: string
): {detected: boolean; commandAfter: string} {
  const res = matchWakePhrase(transcript, wakePhraseNorm);
  return {detected: res.detected, commandAfter: res.commandAfter};
}

// ── Utterance Similarity & Echo Filter (Layer 4) ────────────────────────────

export function calculateUtteranceSimilarity(a: string, b: string): number {
  const normA = normalizePhrase(a);
  const normB = normalizePhrase(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1.0;

  // 1. Token Jaccard overlap
  const tokensA = new Set(normA.split(' '));
  const tokensB = new Set(normB.split(' '));
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  // 2. Normalized Levenshtein distance
  const lenA = normA.length;
  const lenB = normB.length;
  const maxLen = Math.max(lenA, lenB);
  if (maxLen === 0) return 1.0;

  const dp: number[] = Array.from({length: lenB + 1}, (_, i) => i);
  for (let i = 1; i <= lenA; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= lenB; j++) {
      const temp = dp[j];
      if (normA[i - 1] === normB[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  const levSimilarity = 1 - dp[lenB] / maxLen;

  return Math.max(jaccard, levSimilarity);
}

export function isAcousticEcho(
  candidate: string,
  recentAssistantUtterances: string[],
  threshold = 0.65
): boolean {
  if (!candidate || !recentAssistantUtterances || recentAssistantUtterances.length === 0) {
    return false;
  }
  const normCandidate = normalizePhrase(candidate);
  if (!normCandidate) return false;

  for (const utt of recentAssistantUtterances) {
    const sim = calculateUtteranceSimilarity(normCandidate, utt);
    if (sim >= threshold) {
      return true;
    }
    const normUtt = normalizePhrase(utt);
    if (normUtt.length >= 6 && normCandidate.length >= 6) {
      if (normUtt.includes(normCandidate) || normCandidate.includes(normUtt)) {
        return true;
      }
    }
  }
  return false;
}

// ── Standard PCM WAV Encoder (Zero Dependencies) ───────────────────────────

export function pcmToWavBlob(samples: Float32Array, sampleRate = 16000): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  function writeString(offset: number, str: string) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // 16-bit
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    offset += 2;
  }

  return new Blob([view], {type: 'audio/wav'});
}

// ── Acoustic Keyword Spotter Pattern Matcher ────────────────────────────────

export interface AcousticSpotterFeatures {
  rms: number;
  zcr: number;
  lowEnergy: number;
  midEnergy: number;
  highMidEnergy: number;
  highEnergy: number;
}

export function extractFrameFeatures(samples: Float32Array): AcousticSpotterFeatures {
  const len = samples.length;
  if (len === 0) {
    return {rms: 0, zcr: 0, lowEnergy: 0, midEnergy: 0, highMidEnergy: 0, highEnergy: 0};
  }

  let sumSq = 0;
  let zeroCrossings = 0;
  let prevSign = samples[0] >= 0;

  for (let i = 0; i < len; i++) {
    const s = samples[i];
    sumSq += s * s;
    const sign = s >= 0;
    if (sign !== prevSign) {
      zeroCrossings++;
      prevSign = sign;
    }
  }

  const rms = Math.sqrt(sumSq / len);
  const zcr = zeroCrossings / len;

  // Approximate 4-band spectral energies using comb/differential estimators
  let lowDiff = 0;
  let midDiff = 0;
  let highDiff = 0;

  for (let i = 4; i < len; i++) {
    const d1 = Math.abs(samples[i] - samples[i - 1]);
    const d4 = Math.abs(samples[i] - samples[i - 4]);
    highDiff += d1;
    midDiff += Math.abs(d4 - d1);
    lowDiff += Math.abs(samples[i] + samples[i - 1]);
  }

  const total = (lowDiff + midDiff + highDiff) || 1e-6;
  const lowEnergy = lowDiff / total;
  const midEnergy = (midDiff * 0.6) / total;
  const highMidEnergy = (midDiff * 0.4 + highDiff * 0.3) / total;
  const highEnergy = (highDiff * 0.7) / total;

  return {rms, zcr, lowEnergy, midEnergy, highMidEnergy, highEnergy};
}

// ── WakePhraseDetector Class ───────────────────────────────────────────────

export class WakePhraseDetector {
  private state: WakeDetectorState = 'disabled';
  private wakePhrase: string;
  private wakePhraseNorm: string;
  private aliases: string[] = [];
  private sensitivityValue = 0.50; // Numeric threshold: 0.10 to 0.90
  private cooldownMs = 2500;
  private drainMs = 1200;
  private silenceHangoverMs = 1000;

  private onWakeDetected: (phrase: string, startCapture?: () => void, opts?: {immediate?: boolean}) => void;
  private onCommandCaptured: (audioBlob: Blob) => void;
  private onCommandText?: (text: string) => void;
  private onStateChange?: (state: WakeDetectorState) => void;
  private onError?: (err: string) => void;

  // Audio nodes and capture stream
  private mediaStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private commandChunks: Blob[] = [];

  // Rolling 3-second Circular Audio Ring Buffer (48,000 samples @ 16kHz)
  private readonly RING_BUFFER_SIZE = 48000;
  private captureSampleRate = 16000;
  private ringBuffer: Float32Array = new Float32Array(48000);
  private ringWriteIndex = 0;
  private ringTotalWritten = 0;

  // Command capture buffer for Voice Activity Detection (VAD)
  private capturedAudioFrames: Float32Array[] = [];
  private vadSilenceStart = 0;
  private vadSpeechObserved = false;
  private vadNoiseFloor = 0.005;

  // Auxiliary transcript recognition (fallback/complementary)
  private recognition: any = null;
  private commandRecognition: any = null;

  // Single-shot turn isolation
  private currentTurnId = 0;
  private turnResolved = false;

  // Gating & Lifecycle Flags
  private isSuspended = false;
  private isMutedFlag = false;
  private isCapturingCommand = false;
  private lastWakeTime = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private suspendResumeTimer: ReturnType<typeof setTimeout> | null = null;
  private isActive = false;
  private commandTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private deviceChangeListener: (() => void) | null = null;
  private localWakeEngine = false;
  private localWakeEngineFailed = false;
  private wakeEventUnsubscribe: (() => void) | null = null;

  // Echo Shield: rolling history of recent assistant utterances
  private recentAssistantUtterances: string[] = [];

  // Acoustic Spotter State Sequence Tracker
  private spotterState = 0; // 0=idle, 1=hey, 2=gap, 3=jar, 4=vis
  private spotterStateFrames = 0;
  private spotterCandidateScore = 0;

  constructor(options: WakeDetectorOptions) {
    this.wakePhrase = options.wakePhrase?.trim() || 'Hey Jarvis';
    this.wakePhraseNorm = normalizePhrase(this.wakePhrase);
    this.aliases = options.aliases || [];
    if (typeof options.sensitivity === 'number') {
      this.sensitivityValue = Math.min(0.90, Math.max(0.10, options.sensitivity));
    } else if (options.sensitivity === 'high') {
      this.sensitivityValue = 0.35; // Lower threshold = easier trigger (higher sensitivity)
    } else {
      this.sensitivityValue = 0.50; // Normal threshold
    }
    if (options.cooldownMs) this.cooldownMs = options.cooldownMs;
    if (options.drainMs) this.drainMs = options.drainMs;
    if (options.silenceHangoverMs) this.silenceHangoverMs = options.silenceHangoverMs;

    this.onWakeDetected = options.onWakeDetected;
    this.onCommandCaptured = options.onCommandCaptured;
    this.onCommandText = options.onCommandText;
    this.onStateChange = options.onStateChange;
    this.onError = options.onError;
  }

  public getState(): WakeDetectorState {
    return this.state;
  }

  public getWakePhrase(): string {
    return this.wakePhrase;
  }

  public setWakePhrase(phrase: string, aliases: string[] = []): void {
    const clean = this.localWakeEngine ? 'Hey Jarvis' : (phrase.trim() || 'Hey Jarvis');
    this.wakePhrase = clean;
    this.wakePhraseNorm = normalizePhrase(clean);
    this.aliases = aliases;
    this.spotterState = 0;
  }

  public setSensitivity(level: 'high' | 'normal' | number): void {
    if (typeof level === 'number') {
      this.sensitivityValue = Math.min(0.90, Math.max(0.10, level));
    } else if (level === 'high') {
      this.sensitivityValue = 0.35;
    } else {
      this.sensitivityValue = 0.50;
    }
    if (this.localWakeEngine) {
      const desktop = (window as any).jarvis || (window as any).irfan;
      void desktop?.wakeSetThreshold?.(wakeThresholdFromSensitivity(this.sensitivityValue));
    }
  }

  public getSensitivity(): number {
    return this.sensitivityValue;
  }

  public setCooldown(ms: number): void {
    this.cooldownMs = Math.max(500, ms);
  }

  public getCooldown(): number {
    return this.cooldownMs;
  }

  public isMuted(): boolean {
    return this.isMutedFlag;
  }

  public setMuted(muted: boolean): void {
    this.isMutedFlag = Boolean(muted);
    if (this.isMutedFlag) {
      this.suspend();
    } else {
      this.resumeWithGrace(200);
    }
  }

  public recordAssistantUtterance(text: string): void {
    if (!text) return;
    const norm = normalizePhrase(text);
    if (!norm) return;
    this.recentAssistantUtterances.push(norm);
    if (this.recentAssistantUtterances.length > 20) {
      this.recentAssistantUtterances.shift();
    }
  }

  public getRecentAssistantUtterances(): string[] {
    return [...this.recentAssistantUtterances];
  }

  private setState(newState: WakeDetectorState): void {
    if (this.state !== newState) {
      this.state = newState;
      this.onStateChange?.(newState);
    }
  }

  private getSpeechRecognitionClass(): any {
    if (typeof window === 'undefined') return null;
    return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
  }

  // ── Core Lifecycle ────────────────────────────────────────────────────────

  public async start(): Promise<void> {
    if (this.state === 'listening' || this.state === 'initializing') return;
    this.isActive = true;
    this.setState('initializing');

    const desktop = typeof window !== 'undefined' ? (window as any).jarvis || (window as any).irfan : null;
    this.localWakeEngine = Boolean(desktop?.wakeStart && desktop?.onWakeEvent);
    this.localWakeEngineFailed = false;
    if (this.localWakeEngine) {
      this.wakeEventUnsubscribe = desktop.onWakeEvent((payload: any) => {
        if (!this.isActive || !payload) return;
        const alwaysDeliver = payload.event === 'stopped' || payload.event === 'restarting' || payload.event === 'error';
        if ((this.isSuspended || this.isMutedFlag) && !alwaysDeliver) return;
        if (payload.event === 'ready' || payload.event === 'resumed') {
          this.localWakeEngineFailed = false; // a restarted engine is healthy again
          this.setState('listening');
        }
        else if (payload.event === 'paused') this.setState('suspended');
        else if (payload.event === 'wake') this.triggerWakeDetected('');
        else if (payload.event === 'restarting') {
          // The engine died and the desktop app is restarting it. Never show "listening" meanwhile.
          this.setState('initializing');
        }
        else if (payload.event === 'stopped') {
          if (payload.reason === 'intentional') return;
          this.localWakeEngineFailed = true;
          this.setState('unavailable');
          this.onError?.(payload.message || 'The wake engine stopped. Use Push-to-Talk (Alt+M) or restart JARVIS.');
        }
        else if (payload.event === 'error') {
          this.localWakeEngineFailed = true;
          this.setState('unavailable');
          this.onError?.(payload.message || 'Local wake engine failed to start.');
        }
      });
      const result = await desktop.wakeStart({threshold: wakeThresholdFromSensitivity(this.sensitivityValue)}).catch((err: any) => ({success: false, error: String(err?.message || err)}));
      if (result?.success === false) {
        this.setState('unavailable');
        this.onError?.(result.error || 'Could not start the local Hey Jarvis wake engine.');
        return;
      }
    }

    const SpeechRecognitionClass = this.getSpeechRecognitionClass();
    if (!this.localWakeEngine && !SpeechRecognitionClass) {
      this.setState('api_unavailable');
      this.onError?.('Speech recognition is unavailable in this environment. You can use Push-to-Talk (Alt+M) or text input at all times.');
      return;
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        this.mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 16000,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });

        const tracks = typeof this.mediaStream.getAudioTracks === 'function'
          ? this.mediaStream.getAudioTracks()
          : (typeof this.mediaStream.getTracks === 'function' ? this.mediaStream.getTracks() : []);
        for (const track of tracks) {
          if (track) {
            track.onended = () => {
              if (this.isActive) {
                this.setState('unavailable');
                this.onError?.('Microphone disconnected. Please check audio device connection.');
                this.scheduleReconnect();
              }
            };
          }
        }

        if (!this.deviceChangeListener && navigator.mediaDevices.addEventListener) {
          this.deviceChangeListener = () => {
            if (this.isActive && !this.isSuspended) {
              void this.reinitializeMicrophone();
            }
          };
          navigator.mediaDevices.addEventListener('devicechange', this.deviceChangeListener);
        }

        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          try { this.audioCtx = new AudioContextClass({sampleRate: 16000}); } catch { this.audioCtx = new AudioContextClass(); }
          this.captureSampleRate = this.audioCtx?.sampleRate || 16000;
          if (typeof this.audioCtx.createMediaStreamSource === 'function' && typeof (this.audioCtx as any).createScriptProcessor === 'function') {
            this.setupAudioPipeline(this.mediaStream);
          }
        }
      }
    } catch (err: any) {
      this.setState('unavailable');
      this.onError?.(err?.message || 'Microphone access denied. Please grant microphone permissions.');
      return;
    }

    if (SpeechRecognitionClass && (!this.localWakeEngine || this.localWakeEngineFailed)) {
      this.startRecognition();
    }
    if (this.localWakeEngine && !this.localWakeEngineFailed) {
      // Waiting for Python wake sidecar ready/event
    } else if (this.localWakeEngine || this.audioCtx || SpeechRecognitionClass) {
      this.setState('listening');
    } else {
      this.setState('api_unavailable');
      this.onError?.('Local wake engine is available only in the JARVIS desktop app. Use Push-to-Talk or text input in the browser.');
    }
  }

  private setupAudioPipeline(stream: MediaStream): void {
    if (!this.audioCtx) return;
    try {
      const source = this.audioCtx.createMediaStreamSource(stream);
      // ScriptProcessorNode provides 16kHz PCM buffer frames directly to JS
      const processor = this.audioCtx.createScriptProcessor(2048, 1, 1);
      this.scriptProcessor = processor;

      processor.onaudioprocess = (e) => {
        if (!this.isActive || this.isSuspended || this.isMutedFlag) return;
        const inputData = e.inputBuffer.getChannelData(0);
        this.processAudioFrame(inputData);
      };

      source.connect(processor);
      // Route through dummy gain to keep processor pumping without playing to speakers
      const dummyGain = this.audioCtx.createGain();
      dummyGain.gain.setValueAtTime(0, this.audioCtx.currentTime);
      processor.connect(dummyGain);
      dummyGain.connect(this.audioCtx.destination);
    } catch (e) {
      console.warn('[WakePhraseDetector] Audio pipeline setup warning:', e);
    }
  }

  // ── Frame Processing, VAD & Acoustic Scoring ──────────────────────────────

  public processAudioFrame(pcmData: Float32Array): {wakeDetected: boolean; vadSpeaking: boolean; score: number} {
    if (!this.isActive || this.isSuspended || this.isMutedFlag) {
      return {wakeDetected: false, vadSpeaking: false, score: 0};
    }

    // 1. Maintain Circular Pre-Roll Audio Buffer
    for (let i = 0; i < pcmData.length; i++) {
      this.ringBuffer[this.ringWriteIndex] = pcmData[i];
      this.ringWriteIndex = (this.ringWriteIndex + 1) % this.RING_BUFFER_SIZE;
    }
    this.ringTotalWritten += pcmData.length;

    const feats = extractFrameFeatures(pcmData);

    // Update dynamic background noise floor
    if (feats.rms > 0 && feats.rms < this.vadNoiseFloor * 3) {
      this.vadNoiseFloor = this.vadNoiseFloor * 0.95 + feats.rms * 0.05;
    }

    // 2. If currently capturing command: run Voice Activity Detection (VAD)
    if (this.isCapturingCommand) {
      this.capturedAudioFrames.push(new Float32Array(pcmData));

      const speechThreshold = Math.max(0.015, this.vadNoiseFloor * 2.5);
      const isSpeech = feats.rms > speechThreshold;

      if (isSpeech) {
        this.vadSpeechObserved = true;
        this.vadSilenceStart = 0;
      } else if (this.vadSpeechObserved) {
        if (this.vadSilenceStart === 0) {
          this.vadSilenceStart = Date.now();
        } else if (Date.now() - this.vadSilenceStart >= this.silenceHangoverMs) {
          // Silence hangover expired -> speech has concluded naturally
          this.finishCommandCapture();
        }
      }

      return {wakeDetected: false, vadSpeaking: isSpeech, score: 0};
    }

    // 3. Idle Listening: the dedicated openWakeWord model is the sole wake trigger in Electron.
    // Keep the PCM path only for command VAD/pre-roll; never let its heuristic trigger a wake.
    if (this.localWakeEngine) return {wakeDetected: false, vadSpeaking: false, score: 0};

    // Browser/test fallback only: legacy acoustic heuristic.
    const score = this.evaluateAcousticCadence(feats);

    // Wake threshold check against user's configured sensitivity
    // A lower threshold = higher sensitivity
    const wakeThreshold = 1.0 - (this.sensitivityValue * 0.5); // e.g. sens=0.5 -> thr=0.75; sens=0.9 -> thr=0.55
    const isWake = score >= wakeThreshold;

    if (isWake) {
      const now = Date.now();
      if (now - this.lastWakeTime >= this.cooldownMs) {
        this.spotterState = 0;
        this.spotterCandidateScore = 0;

        // One-Breath Directive Pre-Roll Extraction:
        // Extract the last 1.5 seconds of audio from the ring buffer
        // to capture speech spoken immediately following the wake word
        const preRollSamples = Math.min(this.ringTotalWritten, 24000); // 1.5s @ 16kHz
        const preRollAudio = new Float32Array(preRollSamples);
        let readIdx = (this.ringWriteIndex - preRollSamples + this.RING_BUFFER_SIZE) % this.RING_BUFFER_SIZE;
        for (let j = 0; j < preRollSamples; j++) {
          preRollAudio[j] = this.ringBuffer[readIdx];
          readIdx = (readIdx + 1) % this.RING_BUFFER_SIZE;
        }

        this.triggerWakeDetected('');
        // Prime the captured audio with the pre-roll trailing command audio
        this.capturedAudioFrames = [preRollAudio];

        return {wakeDetected: true, vadSpeaking: false, score};
      }
    }

    return {wakeDetected: false, vadSpeaking: false, score};
  }

  /**
   * Acoustic Cadence Evaluation for "Hey Jarvis":
   * Syllable 1: "Hey" (/h eɪ/) — onset aspiration, mid/high-mid formant energy, ZCR moderate.
   * Valley: brief inter-word valley.
   * Syllable 2: "Jar-" (/dʒ ɑː/) — affricate onset + open back vowel, strong low/mid resonant formant.
   * Syllable 3: "-vis" (/v ɪ s/) — voiced labiodental + front vowel + high frequency unvoiced sibilant /s/.
   *
   * Penalizes near-misses ("hey Travis", "hey service", "Jarvis" alone, "hey harvest", "a jar is", TV speech).
   */
  public evaluateAcousticCadence(feats: AcousticSpotterFeatures): number {
    const isTargetHeyJarvis = this.wakePhraseNorm === 'hey jarvis';

    // Standalone "Jarvis" or custom phrase matching
    if (!isTargetHeyJarvis) {
      // General voice activity correlation for custom phrase
      if (feats.rms > 0.02) {
        return Math.min(0.95, feats.rms * 10);
      }
      return 0.0;
    }

    const minSpeechEnergy = Math.max(0.012, this.vadNoiseFloor * 2.0);

    // Near-miss TV audio / background silence rejection
    if (feats.rms < minSpeechEnergy) {
      if (this.spotterState === 1) {
        this.spotterState = 2; // Transition to inter-word gap
        this.spotterStateFrames = 0;
      } else if (this.spotterState === 2) {
        this.spotterStateFrames++;
        if (this.spotterStateFrames > 15) { // Valley too long -> reset
          this.spotterState = 0;
        }
      }
      return 0.0;
    }

    this.spotterStateFrames++;

    switch (this.spotterState) {
      case 0: { // Waiting for "Hey"
        // Near-miss "Jarvis" alone: if speech starts immediately with strong low affricate/vowel, it's not "Hey"
        const isHeyAspirationAndVowel = feats.midEnergy > 0.35 && feats.highMidEnergy > 0.25 && feats.zcr < 0.35;
        if (isHeyAspirationAndVowel && feats.rms >= minSpeechEnergy) {
          this.spotterState = 1;
          this.spotterStateFrames = 1;
          this.spotterCandidateScore = 0.40;
        }
        break;
      }

      case 1: { // In "Hey" syllable
        // Duration check: "Hey" typically lasts 3 to 18 frames (60ms to 360ms)
        if (this.spotterStateFrames > 22) {
          this.spotterState = 0; // Held tone or TV speech -> reset
          break;
        }
        if (feats.midEnergy > 0.30) {
          this.spotterCandidateScore = Math.min(0.55, this.spotterCandidateScore + 0.03);
        }
        break;
      }

      case 2: { // Inter-word transition -> Expecting "Jar-"
        // Near-miss "hey service" check: "service" starts with high fricative /s/ (ZCR > 0.4, highEnergy > 0.5)
        const isFricativeService = feats.highEnergy > 0.45 && feats.zcr > 0.35;
        if (isFricativeService) {
          // False onset ("service" instead of "Jarvis") -> abort
          this.spotterState = 0;
          return 0.15;
        }

        // Near-miss "hey Travis" check: "Travis" starts with /t r/ stop burst with low fundamental energy
        const isPlosiveTravis = feats.highEnergy > 0.40 && feats.lowEnergy < 0.20;
        if (isPlosiveTravis) {
          this.spotterState = 0;
          return 0.20;
        }

        // True "Jar-" onset: voiced affricate /dʒ/ + vowel /ɑː/ has strong low & mid resonance
        const isJarvisOnset = feats.lowEnergy > 0.30 && feats.midEnergy > 0.25;
        if (isJarvisOnset) {
          this.spotterState = 3;
          this.spotterStateFrames = 1;
          this.spotterCandidateScore = Math.min(0.75, this.spotterCandidateScore + 0.20);
        }
        break;
      }

      case 3: { // In "Jar-" vowel -> transitioning to "-vis"
        if (this.spotterStateFrames > 25) {
          this.spotterState = 0;
          break;
        }

        // Check transition to "-vis": voiced fricative /v/ transitioning to /s/
        // High sibilant energy and rising ZCR indicates final "-vis"
        const isVisCoda = feats.highEnergy > 0.30 && feats.zcr > 0.20;
        if (isVisCoda) {
          this.spotterState = 4;
          this.spotterStateFrames = 1;
          this.spotterCandidateScore = Math.min(0.92, this.spotterCandidateScore + 0.20);
        }
        break;
      }

      case 4: { // Completed "-vis"
        if (this.spotterStateFrames >= 2) {
          // Completed full "Hey Jar-vis" trajectory
          const finalScore = this.spotterCandidateScore;
          this.spotterState = 0;
          return finalScore;
        }
        break;
      }
    }

    return 0.0;
  }

  // ── Auxiliary Speech Recognition (for Fast Transcripts & Aliases) ──────────

  private startRecognition(): void {
    if (!this.isActive || this.localWakeEngine) return;

    if (this.recognition) {
      this.stopRecognition();
    }

    const SpeechRecognitionClass = this.getSpeechRecognitionClass();
    if (!SpeechRecognitionClass) {
      if (this.audioCtx) this.setState('listening');
      return;
    }

    try {
      const rec = new SpeechRecognitionClass();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      this.recognition = rec;

      rec.onstart = () => {
        if (!this.isSuspended && !this.isCapturingCommand && !this.isMutedFlag) {
          this.setState('listening');
        }
      };

      rec.onresult = (event: any) => {
        if (this.isSuspended || this.isCapturingCommand || !this.isActive || this.isMutedFlag) return;

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const transcript = res[0]?.transcript || '';
          const confidence = res[0]?.confidence;

          // Layer 4 Echo Shield: Drop acoustic reflections of previous assistant utterances
          if (isAcousticEcho(transcript, this.recentAssistantUtterances)) {
            console.log('[WakePhraseDetector] Suppressed acoustic echo:', transcript);
            continue;
          }

          if (typeof confidence === 'number' && confidence > 0) {
            const minConf = this.sensitivityValue <= 0.35 ? 0.15 : 0.40;
            if (confidence < minConf) continue;
          }

          const match = matchWakePhrase(transcript, this.wakePhrase, this.aliases);
          if (match.detected) {
            const now = Date.now();
            if (now - this.lastWakeTime < this.cooldownMs) return;

            this.stopRecognition();
            this.triggerWakeDetected(match.commandAfter);
            return;
          }
        }
      };

      rec.onerror = (event: any) => {
        if (!this.isActive) return;
        const code = event.error;
        if (code === 'no-speech' || code === 'aborted') {
          this.scheduleRestart(500);
          return;
        }
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          this.setState('unavailable');
          this.onError?.('Microphone permission denied.');
          return;
        }
        if (code === 'network') {
          this.scheduleRestart(2000);
          return;
        }
        this.scheduleRestart(1500);
      };

      rec.onend = () => {
        if (!this.isActive || this.isSuspended || this.isCapturingCommand || this.isMutedFlag) return;
        this.scheduleRestart(300);
      };

      rec.start();
    } catch (err: any) {
      if (!this.audioCtx) {
        this.setState('unavailable');
        this.onError?.(err?.message || 'Failed to initialize speech recognition');
      }
    }
  }

  private scheduleRestart(delayMs: number): void {
    if (!this.isActive) return;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      if (this.isActive && !this.isSuspended && !this.isCapturingCommand && !this.isMutedFlag) {
        this.startRecognition();
      }
    }, delayMs);
  }

  private stopRecognition(): void {
    if (this.recognition) {
      try { this.recognition.stop(); } catch {}
      this.recognition = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  public stop(): void {
    this.isActive = false;
    this.isSuspended = false;
    this.isCapturingCommand = false;
    this.turnResolved = true;
    this.commandChunks = [];
    this.capturedAudioFrames = [];
    this.stopRecognition();
    this.stopCommandRecognition();
    this.stopMediaRecorder();
    if (this.wakeEventUnsubscribe) { this.wakeEventUnsubscribe(); this.wakeEventUnsubscribe = null; }
    if (this.localWakeEngine) { const desktop = (window as any).jarvis || (window as any).irfan; void desktop?.wakeStop?.(); this.localWakeEngine = false; }
    if (this.suspendResumeTimer) { clearTimeout(this.suspendResumeTimer); this.suspendResumeTimer = null; }
    if (this.commandTimeoutTimer) { clearTimeout(this.commandTimeoutTimer); this.commandTimeoutTimer = null; }
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.deviceChangeListener && typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
      navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeListener);
      this.deviceChangeListener = null;
    }
    if (this.scriptProcessor) {
      try { this.scriptProcessor.disconnect(); } catch {}
      this.scriptProcessor = null;
    }
    if (this.audioCtx) { try { void this.audioCtx.close(); } catch {} this.audioCtx = null; }
    if (this.mediaStream) { this.mediaStream.getTracks().forEach(t => t.stop()); this.mediaStream = null; }
    this.setState('disabled');
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (this.isActive && (this.state === 'unavailable' || !this.mediaStream)) {
        void this.start();
      }
    }, 3000);
  }

  private async reinitializeMicrophone(): Promise<void> {
    if (!this.isActive) return;
    this.stopRecognition();
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
    await this.start();
  }

  // ── Half-Duplex Echo Defense (Layers 1 & 2) ───────────────────────────────

  public suspend(): void {
    this.isSuspended = true;
    if (this.localWakeEngine) { const desktop = (window as any).jarvis || (window as any).irfan; void desktop?.wakePause?.(); }
    this.stopRecognition();
    this.stopCommandRecognition();
    this.stopMediaRecorder();
    this.spotterState = 0;
    if (this.suspendResumeTimer) { clearTimeout(this.suspendResumeTimer); this.suspendResumeTimer = null; }
    if (this.state === 'listening' || this.state === 'capturing' || this.state === 'initializing') {
      this.setState('suspended');
    }
  }

  public resumeWithGrace(graceMs = this.drainMs): void {
    if (this.suspendResumeTimer) clearTimeout(this.suspendResumeTimer);
    this.suspendResumeTimer = setTimeout(() => {
      this.isSuspended = false;
      this.spotterState = 0;
      if (this.localWakeEngine) { const desktop = (window as any).jarvis || (window as any).irfan; void desktop?.wakeResume?.(); }
      if (this.isActive && !this.isMutedFlag && this.state === 'suspended') {
        const SpeechRecognitionClass = this.getSpeechRecognitionClass();
        if (this.localWakeEngine || this.audioCtx) {
          this.setState('listening');
        } else if (SpeechRecognitionClass) {
          this.startRecognition();
        }
      }
    }, graceMs);
  }

  // ── Wake Word Trigger & Turn Management ───────────────────────────────────

  public triggerWakeDetected(inlineCommand: string): boolean {
    const now = Date.now();
    if (now - this.lastWakeTime < this.cooldownMs) return false;
    this.lastWakeTime = now;

    // Restore and focus Electron window if minimized or in background
    if (typeof window !== 'undefined') {
      const desktop = (window as any).jarvis || (window as any).irfan;
      if (desktop?.showAndFocus) {
        void desktop.showAndFocus();
      }
    }

    this.playAckChime();

    let captureStarted = false;
    const startCaptureCallback = () => {
      if (!captureStarted) {
        captureStarted = true;
        this.startCommandCapture();
      }
    };

    // If an inline command is already present ("Hey Jarvis, open Chrome"), resolve immediately
    if (inlineCommand && inlineCommand.length > 1) {
      this.currentTurnId++;
      this.turnResolved = true;
      this.onWakeDetected(this.wakePhrase, () => {});
      this.onCommandText?.(inlineCommand);
      setTimeout(() => {
        if (this.isActive && !this.isSuspended && !this.isCapturingCommand && !this.isMutedFlag) {
          this.startRecognition();
        }
      }, 500);
      return true;
    }

    // Local engine (desktop): the user may already be saying the command ("Hey Jarvis, open Chrome").
    // Start recording at once, seeded with the last 600 ms, and do not talk over them with a greeting.
    if (this.localWakeEngine) {
      const preRoll = this.extractPreRoll(600);
      this.capturedAudioFrames = preRoll.length > 0 ? [preRoll] : [];
      // The host decides (state machine) whether to accept this wake; it calls startCapture() right away if so.
      this.onWakeDetected(this.wakePhrase, startCaptureCallback, {immediate: true});
      if (!captureStarted) this.capturedAudioFrames = []; // wake was rejected: drop the seed audio
      return true;
    }

    // Normal wake: trigger greeting and pass startCaptureCallback
    this.onWakeDetected(this.wakePhrase, startCaptureCallback);

    setTimeout(() => {
      if (!captureStarted && this.isActive && !this.isSuspended && !this.isMutedFlag) {
        startCaptureCallback();
      }
    }, 6000);
    return true;
  }

  private framesToWavBlob(): Blob | null {
    if (this.capturedAudioFrames.length === 0) return null;
    const totalLen = this.capturedAudioFrames.reduce((acc, f) => acc + f.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const f of this.capturedAudioFrames) { merged.set(f, offset); offset += f.length; }
    return pcmToWavBlob(merged, this.captureSampleRate || 16000);
  }

  private extractPreRoll(ms: number): Float32Array {
    const samples = Math.min(this.ringTotalWritten, this.RING_BUFFER_SIZE, Math.round((this.captureSampleRate || 16000) * ms / 1000));
    const out = new Float32Array(samples);
    let readIdx = (this.ringWriteIndex - samples + this.RING_BUFFER_SIZE) % this.RING_BUFFER_SIZE;
    for (let j = 0; j < samples; j++) { out[j] = this.ringBuffer[readIdx]; readIdx = (readIdx + 1) % this.RING_BUFFER_SIZE; }
    return out;
  }

  public startCommandCapture(): void {
    if (!this.isActive || this.isSuspended || this.isMutedFlag) return;

    this.currentTurnId++;
    const turnId = this.currentTurnId;
    this.turnResolved = false;

    this.isCapturingCommand = true;
    this.commandChunks = [];
    this.vadSilenceStart = 0;
    this.vadSpeechObserved = false;
    this.setState('capturing');
    this.playReadyBeep();

    // Electron has no working browser speech service; in local-engine mode go straight to recorded audio + backend STT.
    const SpeechRecognitionClass = this.localWakeEngine ? null : this.getSpeechRecognitionClass();
    if (SpeechRecognitionClass) {
      this.startCommandRecognition(SpeechRecognitionClass, turnId);
    }

    if (this.mediaStream) {
      try {
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
        const recorder = new MediaRecorder(this.mediaStream, {mimeType});
        this.mediaRecorder = recorder;

        recorder.ondataavailable = (e) => {
          if (turnId === this.currentTurnId && !this.turnResolved && e.data && e.data.size > 0) {
            this.commandChunks.push(e.data);
          }
        };

        recorder.onstop = () => {
          this.isCapturingCommand = false;
          this.mediaRecorder = null;

          if (turnId === this.currentTurnId && !this.turnResolved) {
            this.turnResolved = true;

            // Local-engine mode: the WAV (pre-roll + live frames) holds the whole one-breath command,
            // whereas the MediaRecorder only starts after the wake event. Otherwise prefer the recorder.
            const wav = this.localWakeEngine ? this.framesToWavBlob() : null;
            if (wav) {
              this.onCommandCaptured(wav);
            } else if (this.commandChunks.length > 0) {
              const blob = new Blob(this.commandChunks, {type: mimeType});
              this.onCommandCaptured(blob);
            } else {
              const fallback = this.framesToWavBlob();
              if (fallback) this.onCommandCaptured(fallback);
            }
          }

          this.commandChunks = [];
          this.capturedAudioFrames = [];

          if (this.isActive && !this.isSuspended && !this.isMutedFlag) {
            this.startRecognition();
          }
        };

        recorder.start(100);

        // 10-second capture deadline
        this.commandTimeoutTimer = setTimeout(() => {
          if (turnId === this.currentTurnId && this.isCapturingCommand) {
            this.finishCommandCapture();
          }
        }, 10000);
      } catch {
        this.isCapturingCommand = false;
        if (this.isActive && !this.isSuspended && !this.isMutedFlag) this.startRecognition();
      }
    }
  }

  private startCommandRecognition(SpeechRecognitionClass: any, turnId: number): void {
    try {
      const rec = new SpeechRecognitionClass();
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      this.commandRecognition = rec;

      rec.onresult = (event: any) => {
        if (turnId !== this.currentTurnId || this.turnResolved) return;

        const rawTranscript = event.results[0]?.[0]?.transcript || '';
        const transcript = rawTranscript.trim();

        // Echo rejection check
        if (isAcousticEcho(transcript, this.recentAssistantUtterances)) {
          console.log('[WakePhraseDetector] Rejected command as echo reflection:', transcript);
          return;
        }

        if (transcript.length > 0) {
          this.turnResolved = true;
          this.commandChunks = [];
          this.capturedAudioFrames = [];

          const match = matchWakePhrase(transcript, this.wakePhrase, this.aliases);
          const finalCommand = match.detected && match.commandAfter ? match.commandAfter : transcript;

          this.onCommandText?.(finalCommand);
          this.finishCommandCapture();
        }
      };

      rec.onerror = () => {
        this.stopCommandRecognition();
      };

      rec.onend = () => {
        this.stopCommandRecognition();
        setTimeout(() => {
          if (turnId === this.currentTurnId && this.isCapturingCommand && !this.turnResolved) {
            this.finishCommandCapture();
          }
        }, 400);
      };

      rec.start();
    } catch {
      // Fall through to audio recording fallback
    }
  }

  private stopCommandRecognition(): void {
    if (this.commandRecognition) {
      try { this.commandRecognition.stop(); } catch {}
      this.commandRecognition = null;
    }
  }

  private stopMediaRecorder(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try { this.mediaRecorder.stop(); } catch {}
      this.mediaRecorder = null;
    }
  }

  public finishCommandCapture(): void {
    if (this.commandTimeoutTimer) {
      clearTimeout(this.commandTimeoutTimer);
      this.commandTimeoutTimer = null;
    }
    this.stopCommandRecognition();

    const hadActiveRecorder = Boolean(this.mediaRecorder && this.mediaRecorder.state !== 'inactive');
    this.stopMediaRecorder();

    // If mediaRecorder was not active or turn remained unresolved, resolve immediately
    if (!hadActiveRecorder && this.isCapturingCommand) {
      this.isCapturingCommand = false;

      if (!this.turnResolved) {
        this.turnResolved = true;
        if (this.commandChunks.length > 0) {
          const blob = new Blob(this.commandChunks, {type: 'audio/webm'});
          this.onCommandCaptured(blob);
        } else if (this.capturedAudioFrames.length > 0) {
          const totalLen = this.capturedAudioFrames.reduce((acc, f) => acc + f.length, 0);
          const merged = new Float32Array(totalLen);
          let offset = 0;
          for (const f of this.capturedAudioFrames) {
            merged.set(f, offset);
            offset += f.length;
          }
          const wavBlob = pcmToWavBlob(merged, 16000);
          this.onCommandCaptured(wavBlob);
        }
      }

      this.commandChunks = [];
      this.capturedAudioFrames = [];

      if (this.isActive && !this.isSuspended && !this.isMutedFlag) {
        this.startRecognition();
      }
    }
  }

  public cancelCommandCapture(): void {
    this.turnResolved = true;
    this.commandChunks = [];
    this.capturedAudioFrames = [];
    this.finishCommandCapture();
    this.isCapturingCommand = false;
    if (this.isActive && !this.isSuspended && !this.isMutedFlag) {
      this.startRecognition();
    }
  }

  // ── High-Tech Synthesizer Acknowledgment Chimes ───────────────────────────

  public playAckChime(): void {
    if (!this.audioCtx) return;
    try {
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = 'sine';
      const t = this.audioCtx.currentTime;
      // High-tech dual-frequency chirp: 880Hz -> 1320Hz sweep (A5 -> E6)
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(1320, t + 0.10);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    } catch {}
  }

  public playReadyBeep(): void {
    if (!this.audioCtx) return;
    try {
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = 'sine';
      const t = this.audioCtx.currentTime;
      osc.frequency.setValueAtTime(1046, t); // C6 tone
      gain.gain.setValueAtTime(0.10, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.09);
    } catch {}
  }
}

// Backward-compatible export name used by existing tests and manual tooling.
export { WakePhraseDetector as OfflineWakeDetector };
