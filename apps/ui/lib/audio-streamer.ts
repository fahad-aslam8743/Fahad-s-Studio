// Low-latency Web Audio incremental PCM / WAV streaming player for Gemini TTS
// Audio formats supported:
// 1. Raw 16-bit signed LE linear PCM (audio/l16), 24 kHz mono
// 2. Standard 16-bit PCM WAV (audio/wav with RIFF header), any valid sample rate / channels

export interface AudioStreamerOptions {
  sampleRate?: number;
  onPlaybackStart?: () => void;
  onPlaybackEnd?: () => void;
  onError?: (err: unknown) => void;
}

export interface ParsedPcmPayload {
  samples: Float32Array;
  sampleRate: number;
  channels: number;
  nextCarryByte: number | null;
}

export function parseAudioChunkBytes(
  rawBytes: Uint8Array,
  defaultSampleRate = 24000,
  carryByte: number | null = null
): ParsedPcmPayload {
  if (!rawBytes || rawBytes.length === 0) {
    return {
      samples: new Float32Array(0),
      sampleRate: defaultSampleRate,
      channels: 1,
      nextCarryByte: carryByte
    };
  }

  let sampleRate = defaultSampleRate;
  let channels = 1;
  let pcmBytes: Uint8Array;

  const isRiffWav =
    rawBytes.length >= 44 &&
    rawBytes[0] === 0x52 && // 'R'
    rawBytes[1] === 0x49 && // 'I'
    rawBytes[2] === 0x46 && // 'F'
    rawBytes[3] === 0x46; // 'F'

  if (isRiffWav) {
    const hdrView = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    const wavChannels = hdrView.getUint16(22, true);
    const wavSampleRate = hdrView.getUint32(24, true);
    if (wavChannels >= 1 && wavChannels <= 2) channels = wavChannels;
    if (wavSampleRate >= 8000 && wavSampleRate <= 96000) sampleRate = wavSampleRate;

    let pcmOffset = 44;
    for (let i = 12; i < rawBytes.length - 8; i++) {
      if (
        rawBytes[i] === 0x64 &&
        rawBytes[i + 1] === 0x61 &&
        rawBytes[i + 2] === 0x74 &&
        rawBytes[i + 3] === 0x61
      ) {
        pcmOffset = i + 8;
        break;
      }
    }
    pcmBytes = rawBytes.subarray(pcmOffset);
    carryByte = null;
  } else if (carryByte !== null) {
    pcmBytes = new Uint8Array(rawBytes.length + 1);
    pcmBytes[0] = carryByte;
    pcmBytes.set(rawBytes, 1);
  } else {
    pcmBytes = rawBytes;
  }

  const nextCarryByte = pcmBytes.length % 2 === 1 ? pcmBytes[pcmBytes.length - 1] : null;
  const usableBytes = pcmBytes.length - (nextCarryByte !== null ? 1 : 0);
  const numSamples = Math.floor(usableBytes / 2);

  if (numSamples <= 0) {
    return {
      samples: new Float32Array(0),
      sampleRate,
      channels,
      nextCarryByte
    };
  }

  const samples = new Float32Array(numSamples);
  const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, numSamples * 2);
  for (let i = 0; i < numSamples; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32768.0;
  }

  return {
    samples,
    sampleRate,
    channels,
    nextCarryByte
  };
}

export class AudioStreamer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleRate: number;
  private scheduledEndTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private isPlaying = false;
  private streamActive = false;
  private pendingCarryByte: number | null = null;
  private hasReportedStart = false;
  private onPlaybackStart?: () => void;
  private onPlaybackEnd?: () => void;
  private onError?: (err: unknown) => void;

  constructor(options: AudioStreamerOptions = {}) {
    this.sampleRate = options.sampleRate || 24000;
    this.onPlaybackStart = options.onPlaybackStart;
    this.onPlaybackEnd = options.onPlaybackEnd;
    this.onError = options.onError;
  }

  private initContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      this.ctx = new AudioCtx({sampleRate: this.sampleRate});
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public beginStream(): void {
    this.streamActive = true;
    this.pendingCarryByte = null;
  }

  public endStream(): void {
    this.streamActive = false;
    this.pendingCarryByte = null;
    if (this.activeSources.size === 0 && this.isPlaying) {
      const currentTime = this.ctx?.currentTime ?? 0;
      if (currentTime >= this.scheduledEndTime - 0.05) {
        this.isPlaying = false;
        this.hasReportedStart = false;
        this.scheduledEndTime = 0;
        this.onPlaybackEnd?.();
      }
    }
  }

  /**
   * Explicitly ensures the AudioContext is initialized and resumed within a user gesture.
   */
  public ensureContext(): void {
    try {
      const ctx = this.initContext();
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
    } catch {}
  }

  public getAnalyser(): AnalyserNode | null {
    if (!this.analyser) {
      this.initContext();
    }
    return this.analyser;
  }

  public queuePcmBase64(base64Chunk: string): void {
    try {
      if (!base64Chunk || typeof base64Chunk !== 'string') return;
      const ctx = this.initContext();
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      // Decode base64 to binary
      const binaryString = atob(base64Chunk.trim());
      const len = binaryString.length;
      if (len < 1) return;

      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const parsed = parseAudioChunkBytes(bytes, this.sampleRate, this.pendingCarryByte);
      this.pendingCarryByte = parsed.nextCarryByte;

      const frames = Math.floor(parsed.samples.length / parsed.channels);
      if (frames <= 0) return;

      const audioBuffer = ctx.createBuffer(parsed.channels, frames, parsed.sampleRate);
      if (parsed.channels === 1) {
        audioBuffer.copyToChannel(new Float32Array(parsed.samples), 0);
      } else {
        for (let ch = 0; ch < parsed.channels; ch++) {
          const chData = audioBuffer.getChannelData(ch);
          for (let f = 0; f < frames; f++) {
            chData[f] = parsed.samples[f * parsed.channels + ch];
          }
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;

      if (this.analyser) {
        source.connect(this.analyser);
      } else {
        source.connect(ctx.destination);
      }

      const now = ctx.currentTime;
      const startTime = Math.max(now + 0.005, this.scheduledEndTime);
      source.start(startTime);
      this.scheduledEndTime = startTime + audioBuffer.duration;

      this.activeSources.add(source);
      this.isPlaying = true;

      if (!this.hasReportedStart) {
        this.hasReportedStart = true;
        this.onPlaybackStart?.();
      }

      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0 && !this.streamActive) {
          if (ctx.currentTime >= this.scheduledEndTime - 0.05) {
            this.isPlaying = false;
            this.hasReportedStart = false;
            this.scheduledEndTime = 0;
            this.onPlaybackEnd?.();
          }
        }
      };
    } catch (err) {
      this.onError?.(err);
    }
  }

  public stop(): void {
    this.streamActive = false;
    this.pendingCarryByte = null;
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {}
    }
    this.activeSources.clear();
    this.scheduledEndTime = 0;
    this.isPlaying = false;
    this.hasReportedStart = false;
    this.onPlaybackEnd?.();
  }

  public getIsPlaying(): boolean {
    return this.isPlaying || this.streamActive;
  }
}
