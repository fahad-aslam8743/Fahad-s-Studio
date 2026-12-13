import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {z} from 'zod';

const file = z.string().min(1).max(1024);
const positive = z.number().min(0).max(360000);

// ── Legacy Step-based Edit Schema (Preserved for backward compatibility) ─────
const step = z.discriminatedUnion('type', [
  z.object({type: z.literal('trim'), start: positive, end: positive}),
  z.object({type: z.literal('cut'), start: positive, end: positive}),
  z.object({type: z.literal('merge'), files: z.array(file).min(1).max(15)}),
  z.object({type: z.literal('crop'), width: z.number().int().min(32).max(7680), height: z.number().int().min(32).max(7680)}),
  z.object({type: z.literal('resize'), width: z.number().int().min(32).max(7680), height: z.number().int().min(32).max(7680)}),
  z.object({type: z.literal('aspect'), ratio: z.enum(['9:16', '16:9', '1:1', '4:5'])}),
  z.object({type: z.literal('speed'), factor: z.number().min(0.25).max(4)}),
  z.object({type: z.literal('music'), file, volume: z.number().min(0).max(2).default(0.25)}),
  z.object({type: z.literal('normalize')}),
  z.object({type: z.literal('subtitles'), srt: file.optional(), autoWhisper: z.boolean().default(false), model: file.optional()}),
  z.object({type: z.literal('text'), text: z.string().min(1).max(300), size: z.number().int().min(12).max(96).default(46)}),
  z.object({type: z.literal('fade'), inSeconds: z.number().min(0).max(10).default(0.5), outSeconds: z.number().min(0).max(10).default(0), durationSeconds: z.number().min(0).max(360000).optional()}),
  z.object({type: z.literal('transition'), file, duration: z.number().min(0.2).max(5).default(1), offset: positive}),
  z.object({type: z.literal('filter'), preset: z.enum(['cinematic', 'warm', 'cool', 'vintage', 'grayscale', 'vivid'])}),
  z.object({type: z.literal('export'), preset: z.enum(['youtube', 'reels', 'tiktok', 'shorts'])})
]);

export const videoEditSchema = z.object({input: file, output: file, steps: z.array(step).min(1).max(30)});
export type LocalEdit = z.infer<typeof videoEditSchema>;

// ── P5 Structured Timeline Model ─────────────────────────────────────────────
export const timelineClipSchema = z.object({
  id: z.string().min(1),
  source: file,
  inPoint: positive,
  outPoint: positive,
  speed: z.number().min(0.25).max(4.0).default(1.0),
  volume: z.number().min(0).max(2.0).default(1.0),
  filter: z.enum(['cinematic', 'warm', 'cool', 'vintage', 'grayscale', 'vivid', 'none']).default('none'),
  transition: z.enum(['fade', 'wipe', 'none']).default('none'),
  transitionDuration: z.number().min(0.1).max(3.0).default(0.5)
});

export const timelineAudioTrackSchema = z.object({
  id: z.string().min(1),
  source: file,
  type: z.enum(['voice', 'music', 'sfx']),
  volume: z.number().min(0).max(2.0).default(1.0),
  ducking: z.boolean().default(false),
  offset: positive.default(0)
});

export const timelineTextOverlaySchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1).max(200),
  type: z.enum(['title', 'lower_third', 'caption']),
  startTime: positive,
  endTime: positive,
  fontSize: z.number().int().min(12).max(120).default(42),
  color: z.string().default('white'),
  boxColor: z.string().default('black@0.6'),
  position: z.enum(['bottom', 'top', 'center', 'lower_third']).default('lower_third')
});

export const timelineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5']),
  resolution: z.object({
    width: z.number().int().min(128).max(3840),
    height: z.number().int().min(128).max(3840)
  }),
  fps: z.number().min(15).max(60).default(30),
  clips: z.array(timelineClipSchema).min(1).max(50),
  audioTracks: z.array(timelineAudioTrackSchema).default([]),
  textOverlays: z.array(timelineTextOverlaySchema).default([]),
  loudnorm: z.boolean().default(true),
  exportPreset: z.enum(['youtube', 'reels', 'tiktok', 'shorts', 'custom']).default('custom'),
  output: file
}).superRefine((timeline, ctx) => {
  const ids = new Set<string>();
  for (const [index, clip] of timeline.clips.entries()) {
    if (clip.outPoint <= clip.inPoint) ctx.addIssue({code: z.ZodIssueCode.custom, path: ['clips', index, 'outPoint'], message: 'Clip outPoint must be greater than inPoint'});
    if (ids.has(clip.id)) ctx.addIssue({code: z.ZodIssueCode.custom, path: ['clips', index, 'id'], message: 'Clip IDs must be unique'});
    ids.add(clip.id);
  }
  for (const [index, overlay] of timeline.textOverlays.entries()) {
    if (overlay.endTime <= overlay.startTime) ctx.addIssue({code: z.ZodIssueCode.custom, path: ['textOverlays', index, 'endTime'], message: 'Overlay endTime must be greater than startTime'});
    if (!/^(white|black|yellow|red|green|blue|#[0-9a-fA-F]{6}|[a-zA-Z]+(?:@[0-9.]+)?)$/.test(overlay.color)) ctx.addIssue({code: z.ZodIssueCode.custom, path: ['textOverlays', index, 'color'], message: 'Unsupported text color'});
    if (!/^(white|black|yellow|red|green|blue|#[0-9a-fA-F]{6}|[a-zA-Z]+(?:@[0-9.]+)?)$/.test(overlay.boxColor)) ctx.addIssue({code: z.ZodIssueCode.custom, path: ['textOverlays', index, 'boxColor'], message: 'Unsupported box color'});
  }
});

export type Timeline = z.infer<typeof timelineSchema>;
export type TimelineClip = z.infer<typeof timelineClipSchema>;
export type TimelineAudioTrack = z.infer<typeof timelineAudioTrackSchema>;
export type TimelineTextOverlay = z.infer<typeof timelineTextOverlaySchema>;

// ── Aspect Ratio Resolution Map ──────────────────────────────────────────────
export const ASPECT_RESOLUTIONS = Object.freeze({
  '16:9': {width: 1920, height: 1080, previewWidth: 960, previewHeight: 540},
  '9:16': {width: 1080, height: 1920, previewWidth: 540, previewHeight: 960},
  '1:1': {width: 1080, height: 1080, previewWidth: 540, previewHeight: 540},
  '4:5': {width: 1080, height: 1350, previewWidth: 432, previewHeight: 540}
});

// ── Honest Limitations of FFmpeg ─────────────────────────────────────────────
export const FFMPEG_HONEST_LIMITATIONS = Object.freeze({
  whatFfmpegCanDo: [
    'Deterministic video processing, cutting, trimming, merging, and splicing',
    'Hardware-accelerated encoding (NVIDIA NVENC, Intel QSV, AMD AMF) and CPU libx264',
    'Silence and dead-air detection based on audio decibel thresholds',
    'Visual scene cut detection using frame difference mathematical analysis',
    'Proxy generation for fast scrubbing and instant low-resolution previews',
    'Audio mixing with sidechain compression / speech ducking',
    'EBU R128 loudness normalization (loudnorm)',
    'Dynamic text rendering (titles, lower-thirds, captions) via drawtext',
    'Color grading and visual filter presets (cinematic, warm, cool, vintage, vivid)',
    'Aspect ratio conversions (16:9, 9:16, 1:1, 4:5) with smart crop/pad'
  ],
  whatFfmpegCannotDo: [
    'CANNOT generate novel imagery or synthesize video from text prompts (generative AI)',
    'CANNOT create semantic AI B-roll out of thin air (cannot "imagine" clips to match dialogue)',
    'CANNOT understand subjective story meaning, emotional narrative, or creative comedic timing without explicit human or AI Director rules',
    'CANNOT transcode missing assets — all media must exist locally on disk or be rendered first via fal.ai cloud generators'
  ],
  plainWordsSummary: 'FFmpeg is a world-class video engine for assembling, cutting, enhancing, and exporting your footage with zero subscription cost. However, it is an algorithmic media processor, not a generative diffusion model. It cannot synthesize new video pixels from a text idea alone — for generative text-to-video synthesis, JARVIS routes to fal.ai.'
});

export interface VideoEngine {
  readonly name: 'local' | 'fal';
  execute(plan: LocalEdit, onProgress?: (p: {step: number; total: number; message: string}) => void): Promise<unknown>;
  render(plan: LocalEdit, onProgress?: (p: {step: number; total: number; message: string}) => void): Promise<{output: string}>;
}

function invoke(command: string, args: string[], timeoutMs = 1200000): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(command, args, {windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe']});
    let stderr = '', stdout = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', x => {
      stdout += String(x).slice(-20000);
      if (stdout.length > 20000) stdout = stdout.slice(-20000);
    });
    child.stderr.on('data', x => {
      stderr += String(x);
      if (stderr.length > 15000) stderr = stderr.slice(-15000);
    });
    child.on('error', e => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(command + ' exit ' + code + ': ' + stderr.slice(-1200)));
      else resolve(stdout || stderr);
    });
  });
}

function invokeWithProgress(command: string, args: string[], durationSeconds: number, onProgress?: (fraction: number) => void, timeoutMs = 1200000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe']});
    let stderr = '', pending = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', chunk => {
      pending += String(chunk);
      const lines = pending.split(/\r?\n/); pending = lines.pop() || '';
      for (const line of lines) {
        const match = /^out_time_ms=(\d+)/.exec(line.trim());
        if (match && durationSeconds > 0) onProgress?.(Math.min(0.99, Number(match[1]) / 1_000_000 / durationSeconds));
      }
    });
    child.stderr.on('data', chunk => { stderr += String(chunk); if (stderr.length > 12000) stderr = stderr.slice(-12000); });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(command + ' exit ' + code + ': ' + stderr.slice(-1800)));
      else { onProgress?.(1); resolve(); }
    });
  });
}

function atempoChain(speed: number): string {
  const parts: number[] = []; let remaining = speed;
  while (remaining > 2) { parts.push(2); remaining /= 2; }
  while (remaining < 0.5) { parts.push(0.5); remaining /= 0.5; }
  parts.push(remaining);
  return parts.map(x => 'atempo=' + Number(x.toFixed(5))).join(',');
}

function escapeDrawtext(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/,/g, '\\,').replace(/%/g, '\\%').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

const filters = {
  cinematic: 'eq=contrast=1.08:saturation=0.90:brightness=-0.02',
  warm: 'eq=saturation=1.12:gamma_r=1.06:gamma_b=0.97',
  cool: 'eq=saturation=1.06:gamma_b=1.08:gamma_r=0.97',
  vintage: 'eq=contrast=0.93:saturation=0.68,curves=vintage',
  grayscale: 'hue=s=0',
  vivid: 'eq=contrast=1.06:saturation=1.3',
  none: 'null'
} as const;

function filterPath(p: string) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/,/g, '\\,').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

async function probe(fileName: string) {
  const customFfprobe = process.env.JARVIS_FFPROBE_PATH || process.env.IRFAN_FFPROBE_PATH || 'ffprobe';
  const result = await invoke(customFfprobe, ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', fileName], 12000);
  const info = JSON.parse(result);
  return {
    audio: info.streams?.some((s: {codec_type: string}) => s.codec_type === 'audio') === true,
    duration: Number(info.format?.duration || 0)
  };
}

function standard(o: string[]) {
  return [...o, '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
}

// ── Ingest: Comprehensive Media Probe ────────────────────────────────────────
export interface MediaProbeResult {
  path: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  hasAudio: boolean;
  sampleRate: number;
  channels: number;
  bitrate: number;
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
}

export async function probeMedia(filePath: string): Promise<MediaProbeResult> {
  const customFfprobe = process.env.JARVIS_FFPROBE_PATH || process.env.IRFAN_FFPROBE_PATH || 'ffprobe';
  const raw = await invoke(customFfprobe, [
    '-v', 'error',
    '-show_format',
    '-show_streams',
    '-of', 'json',
    filePath
  ], 15000);

  const info = JSON.parse(raw);
  const vStream = info.streams?.find((s: any) => s.codec_type === 'video');
  const aStream = info.streams?.find((s: any) => s.codec_type === 'audio');

  const width = Number(vStream?.width || 0);
  const height = Number(vStream?.height || 0);
  const duration = Number(info.format?.duration || vStream?.duration || 0);

  // Compute FPS
  let fps = 30;
  if (vStream?.r_frame_rate) {
    const [num, den] = vStream.r_frame_rate.split('/').map(Number);
    if (den > 0) fps = Math.round((num / den) * 100) / 100;
  }

  // Compute Aspect Ratio
  let aspectRatio: '16:9' | '9:16' | '1:1' | '4:5' | 'custom' = 'custom';
  if (width > 0 && height > 0) {
    const ratio = width / height;
    if (Math.abs(ratio - 16 / 9) < 0.05) aspectRatio = '16:9';
    else if (Math.abs(ratio - 9 / 16) < 0.05) aspectRatio = '9:16';
    else if (Math.abs(ratio - 1.0) < 0.05) aspectRatio = '1:1';
    else if (Math.abs(ratio - 4 / 5) < 0.05) aspectRatio = '4:5';
  }

  return {
    path: filePath,
    duration,
    width,
    height,
    fps,
    videoCodec: vStream?.codec_name || 'unknown',
    audioCodec: aStream?.codec_name || null,
    hasAudio: Boolean(aStream),
    sampleRate: Number(aStream?.sample_rate || 0),
    channels: Number(aStream?.channels || 0),
    bitrate: Number(info.format?.bit_rate || 0),
    aspectRatio
  };
}

// ── Ingest: Hardware Encoder Detection ───────────────────────────────────────
export interface HardwareEncoderInfo {
  nvenc: boolean;
  qsv: boolean;
  amf: boolean;
  selectedEncoder: 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'libx264';
  encoderArgs: string[];
}

export async function detectHardwareEncoders(ffmpegPath?: string): Promise<HardwareEncoderInfo> {
  const customFfmpeg = ffmpegPath || process.env.JARVIS_FFMPEG_PATH || process.env.IRFAN_FFMPEG_PATH || 'ffmpeg';
  let nvenc = false;
  let qsv = false;
  let amf = false;

  try {
    const out = await invoke(customFfmpeg, ['-encoders'], 5000);
    nvenc = /h264_nvenc/i.test(out);
    qsv = /h264_qsv/i.test(out);
    amf = /h264_amf/i.test(out);
  } catch {}

  let selectedEncoder: 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'libx264' = 'libx264';
  let encoderArgs: string[] = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '21'];

  if (nvenc) {
    selectedEncoder = 'h264_nvenc';
    encoderArgs = ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '23'];
  } else if (qsv) {
    selectedEncoder = 'h264_qsv';
    encoderArgs = ['-c:v', 'h264_qsv', '-global_quality', '23'];
  } else if (amf) {
    selectedEncoder = 'h264_amf';
    encoderArgs = ['-c:v', 'h264_amf', '-quality', 'balanced'];
  }

  return {nvenc, qsv, amf, selectedEncoder, encoderArgs};
}

// ── Ingest: Proxy File Generator ─────────────────────────────────────────────
export async function generateProxy(
  inputPath: string,
  outputPath: string,
  targetHeight = 540
): Promise<{proxyPath: string; duration: number}> {
  const customFfmpeg = process.env.JARVIS_FFMPEG_PATH || process.env.IRFAN_FFMPEG_PATH || 'ffmpeg';
  await fs.access(inputPath);
  await fs.mkdir(path.dirname(outputPath), {recursive: true});

  // Calculate proxy dimensions maintaining aspect ratio with even dimensions
  const scaleFilter = `scale=-2:${targetHeight}:force_original_aspect_ratio=decrease`;

  await invoke(customFfmpeg, [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-i', inputPath,
    '-vf', scaleFilter,
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-crf', '28',
    '-c:a', 'aac',
    '-b:a', '96k',
    '-movflags', '+faststart',
    outputPath
  ], 60000);

  const meta = await probe(outputPath);
  return {proxyPath: outputPath, duration: meta.duration};
}

// ── Auto-Draft: Silence & Dead-Air Removal ───────────────────────────────────
export interface SilenceInterval {
  start: number;
  end: number;
  duration: number;
}

export async function detectSilence(
  inputPath: string,
  noiseFloorDb = -30,
  minDurationSec = 0.5
): Promise<SilenceInterval[]> {
  const customFfmpeg = process.env.JARVIS_FFMPEG_PATH || process.env.IRFAN_FFMPEG_PATH || 'ffmpeg';
  const silences: SilenceInterval[] = [];

  try {
    const output = await invoke(customFfmpeg, [
      '-hide_banner',
      '-nostdin',
      '-i', inputPath,
      '-af', `silencedetect=noise=${noiseFloorDb}dB:d=${minDurationSec}`,
      '-f', 'null',
      '-'
    ], 60000);

    const lines = output.split('\n');
    let currentStart: number | null = null;

    for (const line of lines) {
      const startMatch = /silence_start:\s*([0-9.]+)/i.exec(line);
      if (startMatch) {
        currentStart = Number(startMatch[1]);
      }
      const endMatch = /silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/i.exec(line);
      if (endMatch && currentStart !== null) {
        const end = Number(endMatch[1]);
        const duration = Number(endMatch[2]);
        silences.push({start: currentStart, end, duration});
        currentStart = null;
      }
    }
  } catch (error) {
    throw new Error(`Silence detection failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  return silences;
}

export function calculateActiveSegments(
  totalDuration: number,
  silences: SilenceInterval[],
  paddingSec = 0.15
): Array<{start: number; end: number}> {
  if (silences.length === 0) return [{start: 0, end: totalDuration}];

  const active: Array<{start: number; end: number}> = [];
  let cursor = 0;

  for (const s of silences) {
    const segEnd = Math.max(cursor, s.start - paddingSec);
    if (segEnd - cursor > 0.3) {
      active.push({start: Math.round(cursor * 100) / 100, end: Math.round(segEnd * 100) / 100});
    }
    cursor = s.end + paddingSec;
  }

  if (totalDuration - cursor > 0.3) {
    active.push({start: Math.round(cursor * 100) / 100, end: Math.round(totalDuration * 100) / 100});
  }

  return active.length > 0 ? active : [{start: 0, end: totalDuration}];
}

// ── Auto-Draft: Scene Cut Detection ──────────────────────────────────────────
export interface SceneCut {
  timestamp: number;
  score: number;
}

export async function detectScenes(inputPath: string, threshold = 0.3): Promise<SceneCut[]> {
  const customFfmpeg = process.env.JARVIS_FFMPEG_PATH || process.env.IRFAN_FFMPEG_PATH || 'ffmpeg';
  const cuts: SceneCut[] = [];

  try {
    const output = await invoke(customFfmpeg, [
      '-hide_banner',
      '-nostdin',
      '-i', inputPath,
      '-filter:v', `select='gt(scene,${threshold})',showinfo`,
      '-f', 'null',
      '-'
    ], 60000);

    const matches = output.matchAll(/pts_time:([0-9.]+)/gi);
    for (const m of matches) {
      cuts.push({timestamp: Number(m[1]), score: threshold});
    }
  } catch (error) {
    throw new Error(`Scene detection failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  return cuts;
}

// ── Auto-Draft: Best-Take Selection Heuristics ────────────────────────────────
export function selectBestTakes(
  segments: Array<{start: number; end: number; energy?: number; motionScore?: number}>,
  targetDurationSec = 60
): Array<{start: number; end: number}> {
  // 1. Exclude false starts: segments shorter than 1.2 seconds
  const viable = segments.filter(s => (s.end - s.start) >= 1.2);
  if (viable.length === 0) return segments.slice(0, 3);

  // 2. Score segments: prefer balanced duration (3s - 12s) and higher energy
  const scored = viable.map(s => {
    const dur = s.end - s.start;
    const durationScore = dur >= 3 && dur <= 12 ? 1.0 : dur < 3 ? 0.6 : 0.8;
    const energyScore = s.energy !== undefined ? s.energy : 0.8;
    return {segment: s, score: durationScore * 0.5 + energyScore * 0.5};
  });

  // Sort descending by score
  scored.sort((a, b) => b.score - a.score);

  // 3. Accumulate up to targetDurationSec
  const chosen: Array<{start: number; end: number}> = [];
  let accumulated = 0;

  for (const item of scored) {
    const dur = item.segment.end - item.segment.start;
    if (accumulated + dur <= targetDurationSec || chosen.length === 0) {
      chosen.push(item.segment);
      accumulated += dur;
    }
    if (accumulated >= targetDurationSec) break;
  }

  // Re-sort chronologically by start time
  chosen.sort((a, b) => a.start - b.start);
  return chosen;
}

// ── Auto-Draft Pipeline ──────────────────────────────────────────────────────
export interface AutoDraftOptions {
  name: string;
  sourceFiles: string[];
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5';
  musicFile?: string;
  musicVolume?: number;
  enableDucking?: boolean;
  enableLoudnorm?: boolean;
  titleText?: string;
  removeSilence?: boolean;
  targetDurationSec?: number;
  exportPreset?: 'youtube' | 'reels' | 'tiktok' | 'shorts' | 'custom';
  output: string;
}

export async function generateAutoDraftTimeline(options: AutoDraftOptions): Promise<Timeline> {
  const aspect = options.aspectRatio || '16:9';
  const res = ASPECT_RESOLUTIONS[aspect];
  const clips: TimelineClip[] = [];

  for (let i = 0; i < options.sourceFiles.length; i++) {
    const file = options.sourceFiles[i];
    let meta = {duration: 10};
    try {
      meta = await probe(file);
    } catch {}

    let segments = [{start: 0, end: meta.duration}];
    if (options.removeSilence) {
      const silences = await detectSilence(file);
      const active = calculateActiveSegments(meta.duration, silences);
      segments = selectBestTakes(active, options.targetDurationSec || 60);
    }

    for (let j = 0; j < segments.length; j++) {
      const seg = segments[j];
      clips.push({
        id: `clip-${i + 1}-${j + 1}`,
        source: file,
        inPoint: seg.start,
        outPoint: seg.end,
        speed: 1.0,
        volume: 1.0,
        filter: 'cinematic',
        transition: i > 0 && j === 0 ? 'fade' : 'none',
        transitionDuration: 0.5
      });
    }
  }

  const audioTracks: TimelineAudioTrack[] = [];
  if (options.musicFile) {
    audioTracks.push({
      id: 'music-bed-1',
      source: options.musicFile,
      type: 'music',
      volume: options.musicVolume ?? 0.25,
      ducking: options.enableDucking ?? true,
      offset: 0
    });
  }

  const textOverlays: TimelineTextOverlay[] = [];
  if (options.titleText) {
    textOverlays.push({
      id: 'title-overlay-1',
      text: options.titleText,
      type: 'lower_third',
      startTime: 0.5,
      endTime: 5.5,
      fontSize: 44,
      color: 'white',
      boxColor: 'black@0.6',
      position: 'lower_third'
    });
  }

  return timelineSchema.parse({
    id: 'draft-' + Date.now(),
    name: options.name,
    aspectRatio: aspect,
    resolution: {width: res.width, height: res.height},
    fps: 30,
    clips: clips.length > 0 ? clips : [{
      id: 'clip-1',
      source: options.sourceFiles[0],
      inPoint: 0,
      outPoint: 5,
      speed: 1.0,
      volume: 1.0,
      filter: 'none',
      transition: 'none',
      transitionDuration: 0.5
    }],
    audioTracks,
    textOverlays,
    loudnorm: options.enableLoudnorm ?? true,
    exportPreset: options.exportPreset || (aspect === '9:16' ? 'reels' : 'youtube'),
    output: options.output
  });
}

// ── Thumbnail Frame Extraction ───────────────────────────────────────────────
export async function extractThumbnail(
  inputPath: string,
  outputPath: string,
  timestampSec = 1.0
): Promise<{thumbnailPath: string}> {
  const customFfmpeg = process.env.JARVIS_FFMPEG_PATH || process.env.IRFAN_FFMPEG_PATH || 'ffmpeg';
  await fs.access(inputPath);
  await fs.mkdir(path.dirname(outputPath), {recursive: true});

  await invoke(customFfmpeg, [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-ss', String(timestampSec),
    '-i', inputPath,
    '-vframes', '1',
    '-q:v', '2',
    outputPath
  ], 15000);

  return {thumbnailPath: outputPath};
}

// ── Two-Tier Timeline Compiler & Renderer ────────────────────────────────────
export function compileTimelineArgs(timeline: Timeline, isPreview = false, encoder: HardwareEncoderInfo['selectedEncoder'] = 'libx264', overlayTextFiles: string[] = []): string[] {
  const presetAspect = timeline.exportPreset === 'youtube' ? '16:9'
    : ['reels', 'tiktok', 'shorts'].includes(timeline.exportPreset) ? '9:16'
    : timeline.aspectRatio;
  const presetResolution = ASPECT_RESOLUTIONS[presetAspect];
  const targetW = isPreview ? presetResolution.previewWidth
    : timeline.exportPreset === 'custom' ? timeline.resolution.width : presetResolution.width;
  const targetH = isPreview ? presetResolution.previewHeight
    : timeline.exportPreset === 'custom' ? timeline.resolution.height : presetResolution.height;
  const args: string[] = ['-hide_banner', '-nostdin', '-y'];
  const filterParts: string[] = [];
  const totalDuration = timeline.clips.reduce((sum, c, index) => sum + (c.outPoint - c.inPoint) / c.speed - (index > 0 && c.transition !== 'none' ? Math.min(c.transitionDuration, (c.outPoint - c.inPoint) / c.speed / 2) : 0), 0);

  timeline.clips.forEach(c => args.push('-ss', String(c.inPoint), '-t', String(c.outPoint - c.inPoint), '-i', c.source));
  const trackInputIndexes: number[] = [];
  for (const track of timeline.audioTracks) {
    const index = timeline.clips.length + trackInputIndexes.length;
    trackInputIndexes.push(index);
    if (track.type === 'music') args.push('-stream_loop', '-1');
    args.push('-i', track.source);
  }

  for (let i = 0; i < timeline.clips.length; i++) {
    const c = timeline.clips[i];
    const preset = filters[c.filter] || 'null';
    filterParts.push(`[${i}:v:0]setpts=PTS/${c.speed},fps=${timeline.fps},setpts=PTS-STARTPTS,settb=AVTB,scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1,${preset},format=yuv420p[v${i}]`);
    const audioSpeed = atempoChain(c.speed);
    filterParts.push(`[${i}:a:0]${audioSpeed},volume=${c.volume},aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a${i}]`);
  }

  let finalVTag = 'v0';
  let accumulatedVideoDuration = (timeline.clips[0].outPoint - timeline.clips[0].inPoint) / timeline.clips[0].speed;
  for (let i = 1; i < timeline.clips.length; i++) {
    const clip = timeline.clips[i];
    const clipDuration = (clip.outPoint - clip.inPoint) / clip.speed;
    const next = `v_join_${i}`;
    if (clip.transition !== 'none') {
      const transitionDuration = Math.min(clip.transitionDuration, clipDuration / 2, accumulatedVideoDuration / 2);
      const transitionName = clip.transition === 'wipe' ? 'wipeleft' : 'fade';
      const offset = Math.max(0, accumulatedVideoDuration - transitionDuration);
      filterParts.push(`[${finalVTag}][v${i}]xfade=transition=${transitionName}:duration=${transitionDuration}:offset=${offset}[${next}]`);
      accumulatedVideoDuration += clipDuration - transitionDuration;
    } else {
      filterParts.push(`[${finalVTag}][v${i}]concat=n=2:v=1:a=0[${next}]`);
      accumulatedVideoDuration += clipDuration;
    }
    finalVTag = next;
  }
  for (let i = 0; i < timeline.textOverlays.length; i++) {
    const overlay = timeline.textOverlays[i];
    const next = `v_text_${i}`;
    const y = overlay.position === 'top' ? 'h*0.1' : overlay.position === 'center' ? '(h-text_h)/2' : 'h*0.82';
    const textOption = overlayTextFiles[i] ? `textfile='${filterPath(overlayTextFiles[i])}'` : `text='${escapeDrawtext(overlay.text)}'`;
    filterParts.push(`[${finalVTag}]drawtext=${textOption}:expansion=none:fontsize=${overlay.fontSize}:fontcolor=${overlay.color}:box=1:boxcolor=${overlay.boxColor}:x=(w-text_w)/2:y=${y}:enable='between(t,${overlay.startTime},${overlay.endTime})'[${next}]`);
    finalVTag = next;
  }

  let finalATag = 'a0';
  let accumulatedAudioDuration = (timeline.clips[0].outPoint - timeline.clips[0].inPoint) / timeline.clips[0].speed;
  for (let i = 1; i < timeline.clips.length; i++) {
    const clip = timeline.clips[i];
    const clipDuration = (clip.outPoint - clip.inPoint) / clip.speed;
    const next = `a_join_${i}`;
    if (clip.transition !== 'none') {
      const transitionDuration = Math.min(clip.transitionDuration, clipDuration / 2, accumulatedAudioDuration / 2);
      filterParts.push(`[${finalATag}][a${i}]acrossfade=d=${transitionDuration}:c1=tri:c2=tri[${next}]`);
      accumulatedAudioDuration += clipDuration - transitionDuration;
    } else {
      filterParts.push(`[${finalATag}][a${i}]concat=n=2:v=0:a=1[${next}]`);
      accumulatedAudioDuration += clipDuration;
    }
    finalATag = next;
  }
  const duckingIndexes = timeline.audioTracks.map((t, i) => t.type === 'music' && t.ducking ? i : -1).filter(i => i >= 0);
  const trackRawLabels: string[] = [];
  timeline.audioTracks.forEach((track, i) => {
    const inputIndex = trackInputIndexes[i];
    const label = `a_track_${i}_raw`;
    const delay = Math.round(track.offset * 1000);
    const trim = `atrim=duration=${Math.max(0.1, totalDuration)},asetpts=PTS-STARTPTS`;
    filterParts.push(`[${inputIndex}:a:0]${trim},volume=${track.volume}${delay > 0 ? `,adelay=${delay}|${delay}` : ''},aresample=48000,aformat=channel_layouts=stereo[${label}]`);
    trackRawLabels.push(label);
  });

  let baseMixTag = finalATag;
  const trackMixLabels = trackRawLabels.slice();
  if (duckingIndexes.length) {
    const voiceIndexes = timeline.audioTracks.map((t, i) => t.type === 'voice' ? i : -1).filter(i => i >= 0);
    const sidechainParts: string[] = [];
    filterParts.push(`[${finalATag}]asplit=2[a_base_mix][a_base_sc]`);
    baseMixTag = 'a_base_mix';
    sidechainParts.push('[a_base_sc]');
    for (const i of voiceIndexes) {
      const mixLabel = `a_track_${i}_mix`;
      const scLabel = `a_track_${i}_sc`;
      filterParts.push(`[${trackRawLabels[i]}]asplit=2[${mixLabel}][${scLabel}]`);
      trackMixLabels[i] = mixLabel;
      sidechainParts.push(`[${scLabel}]`);
    }
    if (sidechainParts.length === 1) {
      filterParts.push(`[a_base_sc]anull[a_voice_bus]`);
    } else {
      filterParts.push(`${sidechainParts.join('')}amix=inputs=${sidechainParts.length}:duration=first:dropout_transition=0[a_voice_bus]`);
    }
    if (duckingIndexes.length === 1) {
      filterParts.push(`[a_voice_bus]anull[a_sidechain_${duckingIndexes[0]}]`);
    } else {
      const splitLabels = duckingIndexes.map(i => `[a_sidechain_${i}]`).join('');
      filterParts.push(`[a_voice_bus]asplit=${duckingIndexes.length}${splitLabels}`);
    }
  }

  const trackLabels: string[] = [];
  timeline.audioTracks.forEach((track, i) => {
    const label = `a_track_${i}`;
    if (track.type === 'music' && track.ducking) {
      filterParts.push(`[${trackRawLabels[i]}][a_sidechain_${i}]sidechaincompress=threshold=0.035:ratio=8:attack=20:release=350[${label}]`);
      trackLabels.push(`[${label}]`);
    } else {
      trackLabels.push(`[${trackMixLabels[i]}]`);
    }
  });
  if (trackLabels.length) {
    const all = [`[${baseMixTag}]`, ...trackLabels].join('');
    filterParts.push(`${all}amix=inputs=${trackLabels.length + 1}:duration=first:dropout_transition=2[a_mixed]`);
    finalATag = 'a_mixed';
  } else {
    finalATag = baseMixTag;
  }
  if (timeline.loudnorm) {
    filterParts.push(`[${finalATag}]loudnorm=I=-16:TP=-1.5:LRA=11[a_norm]`);
    finalATag = 'a_norm';
  }
  args.push('-filter_complex', filterParts.join(';'), '-map', `[${finalVTag}]`, '-map', `[${finalATag}]`);
  if (isPreview) {
    args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-threads', '2', '-c:a', 'aac', '-b:a', '96k', '-shortest');
  } else if (encoder === 'h264_nvenc') {
    args.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest');
  } else if (encoder === 'h264_qsv') {
    args.push('-c:v', 'h264_qsv', '-global_quality', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest');
  } else if (encoder === 'h264_amf') {
    args.push('-c:v', 'h264_amf', '-quality', 'balanced', '-qp_i', '22', '-qp_p', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest');
  } else {
    args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-threads', '2', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest');
  }
  return args;
}

// ── Project Management: Named Projects, Versions, & Undo ─────────────────────
export interface ProjectVersion {
  version: number;
  timestamp: string;
  note: string;
  timeline: Timeline;
}

export interface VideoProject {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  currentVersion: number;
  history: ProjectVersion[];
}

export class VideoProjectManager {
  private projects = new Map<string, VideoProject>();

  createProject(name: string, initialTimeline: Timeline): VideoProject {
    const id = 'proj_' + Math.random().toString(36).slice(2, 10);
    const now = new Date().toISOString();
    const project: VideoProject = {
      id,
      name,
      createdAt: now,
      updatedAt: now,
      currentVersion: 1,
      history: [
        {
          version: 1,
          timestamp: now,
          note: 'Initial timeline creation',
          timeline: JSON.parse(JSON.stringify(initialTimeline))
        }
      ]
    };
    this.projects.set(id, project);
    return project;
  }

  getProject(id: string): VideoProject | null {
    return this.projects.get(id) || null;
  }

  listProjects(): VideoProject[] {
    return Array.from(this.projects.values());
  }

  updateTimeline(id: string, newTimeline: Timeline, note: string): VideoProject {
    const p = this.projects.get(id);
    if (!p) throw new Error('Project not found: ' + id);

    const validated = timelineSchema.parse(newTimeline);
    const newVersion = p.currentVersion + 1;
    const now = new Date().toISOString();

    p.currentVersion = newVersion;
    p.updatedAt = now;
    p.history.push({
      version: newVersion,
      timestamp: now,
      note,
      timeline: JSON.parse(JSON.stringify(validated))
    });

    return p;
  }

  undo(id: string): VideoProject | null {
    const p = this.projects.get(id);
    if (!p || p.history.length <= 1) return null;

    p.history.pop();
    const prev = p.history[p.history.length - 1];
    p.currentVersion = prev.version;
    p.updatedAt = new Date().toISOString();
    return p;
  }

  makeShorter(id: string, reductionFactor = 0.25): VideoProject {
    const p = this.projects.get(id);
    if (!p) throw new Error('Project not found: ' + id);

    const latest = JSON.parse(JSON.stringify(p.history[p.history.length - 1].timeline)) as Timeline;
    latest.clips = latest.clips.map(c => {
      const dur = c.outPoint - c.inPoint;
      const cut = dur * reductionFactor;
      return {
        ...c,
        outPoint: Math.max(c.inPoint + 0.5, Math.round((c.outPoint - cut) * 100) / 100)
      };
    });

    return this.updateTimeline(id, latest, `Made shorter (reduced clip durations by ${Math.round(reductionFactor * 100)}%)`);
  }

  makePunchier(id: string): VideoProject {
    const p = this.projects.get(id);
    if (!p) throw new Error('Project not found: ' + id);

    const latest = JSON.parse(JSON.stringify(p.history[p.history.length - 1].timeline)) as Timeline;
    latest.clips = latest.clips.map(c => {
      const dur = c.outPoint - c.inPoint;
      return {
        ...c,
        speed: Math.min(2.0, Math.round(c.speed * 1.25 * 100) / 100),
        outPoint: Math.max(c.inPoint + 0.8, Math.round((c.inPoint + dur * 0.75) * 100) / 100),
        transition: 'fade',
        transitionDuration: 0.25
      };
    });

    return this.updateTimeline(id, latest, 'Made punchier (tightened cuts, 1.25x speed ramp, fast transitions)');
  }

  switchAspect(id: string, newAspect: '16:9' | '9:16' | '1:1' | '4:5'): VideoProject {
    const p = this.projects.get(id);
    if (!p) throw new Error('Project not found: ' + id);

    const latest = JSON.parse(JSON.stringify(p.history[p.history.length - 1].timeline)) as Timeline;
    const res = ASPECT_RESOLUTIONS[newAspect];
    latest.aspectRatio = newAspect;
    latest.resolution = {width: res.width, height: res.height};

    return this.updateTimeline(id, latest, `Switched aspect ratio to ${newAspect} (${res.width}x${res.height})`);
  }
}

export const defaultProjectManager = new VideoProjectManager();

// ── Diagnostics ──────────────────────────────────────────────────────────────
export interface FfmpegDiagnostics {
  ffmpegInstalled: boolean;
  ffprobeInstalled: boolean;
  ffmpegPath: string;
  ffprobePath: string;
  ffmpegVersion?: string;
  codecs: {
    h264: boolean;
    aac: boolean;
  };
  hardwareEncoders?: HardwareEncoderInfo;
  installationGuidance?: string;
}

export async function diagnoseFfmpegEnvironment(ffmpegPath?: string): Promise<FfmpegDiagnostics> {
  const customFfmpeg = ffmpegPath || process.env.JARVIS_FFMPEG_PATH || process.env.IRFAN_FFMPEG_PATH || 'ffmpeg';
  const customFfprobe = process.env.JARVIS_FFPROBE_PATH || process.env.IRFAN_FFPROBE_PATH || 'ffprobe';

  let ffmpegInstalled = false;
  let ffprobeInstalled = false;
  let ffmpegVersion: string | undefined;
  let h264 = false;
  let aac = false;

  try {
    const res = await invoke(customFfmpeg, ['-version'], 4000);
    ffmpegInstalled = true;
    const match = res.match(/ffmpeg version\s+([^\s]+)/i);
    ffmpegVersion = match ? match[1] : 'unknown';
  } catch {}

  try {
    const probeRes = await invoke(customFfprobe, ['-version'], 4000);
    ffprobeInstalled = Boolean(probeRes);
  } catch {}

  if (ffmpegInstalled) {
    try {
      const encodersRes = await invoke(customFfmpeg, ['-encoders'], 8000);
      h264 = /\\b(?:libx264|h264_nvenc|h264_qsv|h264_amf)\\b/i.test(encodersRes);
      aac = /\\baac\\b/i.test(encodersRes);
    } catch {}
  }

  let hardwareEncoders: HardwareEncoderInfo | undefined;
  if (ffmpegInstalled) {
    try {
      hardwareEncoders = await detectHardwareEncoders(customFfmpeg);
    } catch {}
  }

  let installationGuidance: string | undefined;
  if (!ffmpegInstalled || !ffprobeInstalled) {
    installationGuidance = 'FFmpeg and FFprobe are required for local video production.\nInstallation Guide:\n1. Download Windows release from https://www.gyan.dev/ffmpeg/builds/ (or run "winget install Gyan.FFmpeg")\n2. Add the bin folder to System PATH or configure JARVIS_FFMPEG_PATH and JARVIS_FFPROBE_PATH environment variables.';
  }

  return {
    ffmpegInstalled,
    ffprobeInstalled,
    ffmpegPath: customFfmpeg,
    ffprobePath: customFfprobe,
    ffmpegVersion,
    codecs: {h264, aac},
    hardwareEncoders,
    installationGuidance
  };
}

async function prepareTimelineForRender(timeline: Timeline, ffmpeg: string): Promise<{timeline: Timeline; overlayTextFiles: string[]; cleanup: () => Promise<void>}> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-video-assets-'));
  try {
    const clips: TimelineClip[] = [];
    for (let i = 0; i < timeline.clips.length; i++) {
      const clip = timeline.clips[i];
      const meta = await probeMedia(clip.source);
      if (clip.outPoint > meta.duration + 0.05) throw new Error(`Clip ${clip.id} ends after its source duration (${meta.duration.toFixed(2)}s).`);
      if (meta.hasAudio) { clips.push(clip); continue; }
      const silentMux = path.join(tempDir, `silent-${i}.mp4`);
      await invoke(ffmpeg, [
        '-hide_banner', '-nostdin', '-y', '-i', clip.source,
        '-f', 'lavfi', '-t', String(meta.duration), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
        '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', silentMux
      ], 120000);
      clips.push({...clip, source: silentMux});
    }
    const overlayTextFiles: string[] = [];
    for (let i = 0; i < timeline.textOverlays.length; i++) {
      const textPath = path.join(tempDir, `overlay-${i}.txt`);
      await fs.writeFile(textPath, timeline.textOverlays[i].text, 'utf8');
      overlayTextFiles.push(textPath);
    }
    return {timeline: {...timeline, clips}, overlayTextFiles, cleanup: () => fs.rm(tempDir, {recursive: true, force: true})};
  } catch (error) {
    await fs.rm(tempDir, {recursive: true, force: true}).catch(() => {});
    throw error;
  }
}

export class LocalEngine implements VideoEngine {
  readonly name = 'local' as const;
  readonly ffmpeg: string;
  readonly whisper: string;
  private verifiedFfmpeg = false;

  constructor(ffmpeg?: string, whisper?: string) {
    this.ffmpeg = ffmpeg || process.env.JARVIS_FFMPEG_PATH || process.env.IRFAN_FFMPEG_PATH || 'ffmpeg';
    this.whisper = whisper || process.env.JARVIS_WHISPER_PATH || process.env.IRFAN_WHISPER_PATH || 'whisper-cli';
  }

  async execute(plan: LocalEdit, onProgress?: (p: {step: number; total: number; message: string}) => void) {
    return this.render(plan, onProgress);
  }

  async render(raw: LocalEdit, onProgress?: (p: {step: number; total: number; message: string}) => void) {
    const plan = videoEditSchema.parse(raw);
    if (process.platform !== 'win32') throw new Error('Local video rendering is supported on Windows desktop only; this environment cannot perform a Windows desktop render.');
    if (!path.isAbsolute(plan.input) || !path.isAbsolute(plan.output)) {
      throw new Error('Input and output must use absolute paths');
    }
    await fs.access(plan.input);
    await fs.access(path.dirname(plan.output));
    if (path.resolve(plan.input).toLowerCase() === path.resolve(plan.output).toLowerCase()) {
      throw new Error('Refusing to overwrite source media');
    }
    if (!this.verifiedFfmpeg) {
      const diag = await diagnoseFfmpegEnvironment(this.ffmpeg);
      if (!diag.ffmpegInstalled) {
        throw new Error('FFmpeg binary not found at "' + this.ffmpeg + '". ' + diag.installationGuidance);
      }
      this.verifiedFfmpeg = true;
    }
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-video-'));
    let current = plan.input;
    try {
      for (let i = 0; i < plan.steps.length; i++) {
        const item = plan.steps[i];
        const last = i === plan.steps.length - 1;
        const output = last ? plan.output : path.join(temp, 'step-' + i + '.mp4');
        if (path.resolve(current).toLowerCase() === path.resolve(output).toLowerCase()) {
          throw new Error('Cannot overwrite input');
        }
        onProgress?.({step: i + 1, total: plan.steps.length, message: 'Rendering ' + item.type});
        const args: string[] = ['-hide_banner', '-nostdin', '-n'];
        const v = (filterStr: string) => standard(['-i', current, '-vf', filterStr]);
        const metadata = await probe(current);
        let cmdArgs: string[];
        switch (item.type) {
          case 'trim':
          case 'cut':
            if (item.end <= item.start) throw new Error('End must be after start');
            cmdArgs = standard(['-ss', String(item.start), '-i', current, '-t', String(item.end - item.start)]);
            break;
          case 'merge': {
            for (const f of item.files) {
              if (!path.isAbsolute(f)) throw new Error('Merge files must be absolute');
              await fs.access(f);
            }
            const inputs = [current, ...item.files];
            const tracks = await Promise.all(inputs.map(probe));
            if (tracks.some(t => t.duration <= 0)) throw new Error('Cannot merge media without a measurable duration');
            const segments = inputs.flatMap(f => ['-i', f]);
            const parts: string[] = [];
            for (let j = 0; j < inputs.length; j++) {
              parts.push('[' + j + ':v:0]fps=30,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,setpts=PTS-STARTPTS[v' + j + ']');
              parts.push(tracks[j].audio ? '[' + j + ':a:0]aresample=async=1:first_pts=0,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[a' + j + ']' : 'anullsrc=r=48000:cl=stereo,atrim=duration=' + tracks[j].duration + ',asetpts=PTS-STARTPTS[a' + j + ']');
            }
            parts.push(inputs.map((_, j) => '[v' + j + '][a' + j + ']').join('') + 'concat=n=' + inputs.length + ':v=1:a=1[v][a]');
            cmdArgs = standard([...segments, '-filter_complex', parts.join(';'), '-map', '[v]', '-map', '[a]']);
            break;
          }
          case 'crop':
            cmdArgs = v('crop=' + item.width + ':' + item.height);
            break;
          case 'resize':
            cmdArgs = v('scale=' + item.width + ':' + item.height + ':flags=lanczos,setsar=1');
            break;
          case 'aspect': {
            const [a, b] = item.ratio.split(':').map(Number);
            const width = a > b ? 1920 : 1080;
            const height = Math.round(width * b / a / 2) * 2;
            cmdArgs = v('scale=' + width + ':' + height + ':force_original_aspect_ratio=increase,crop=' + width + ':' + height + ',setsar=1');
            break;
          }
          case 'speed': {
            const atempo = item.factor < 0.5 ? 'atempo=0.5,atempo=' + item.factor * 2 : item.factor > 2 ? 'atempo=2,atempo=' + item.factor / 2 : 'atempo=' + item.factor;
            cmdArgs = standard(metadata.audio ? ['-i', current, '-filter:v', 'setpts=PTS/' + item.factor, '-filter:a', atempo] : ['-i', current, '-filter:v', 'setpts=PTS/' + item.factor, '-an']);
            break;
          }
          case 'music': {
            if (!path.isAbsolute(item.file)) throw new Error('Music path must be absolute');
            await fs.access(item.file);
            cmdArgs = metadata.audio ? standard(['-i', current, '-stream_loop', '-1', '-i', item.file, '-filter_complex', '[0:a]volume=1[a];[1:a]volume=' + item.volume + '[m];[a][m]amix=inputs=2:duration=first[o]', '-map', '0:v:0', '-map', '[o]', '-shortest']) : standard(['-i', current, '-stream_loop', '-1', '-i', item.file, '-map', '0:v:0', '-map', '1:a:0', '-af', 'volume=' + item.volume, '-shortest']);
            break;
          }
          case 'normalize':
            if (!metadata.audio) throw new Error('Cannot normalize audio: input video has no audio stream');
            cmdArgs = standard(['-i', current, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11']);
            break;
          case 'subtitles': {
            let srt = item.srt;
            if (item.autoWhisper) {
              if (!item.model || !path.isAbsolute(item.model)) throw new Error('Local Whisper model path must be provided');
              await fs.access(item.model);
              const wav = path.join(temp, 'whisper-' + i + '.wav');
              const stem = path.join(temp, 'whisper-' + i);
              await invoke(this.ffmpeg, ['-nostdin', '-y', '-i', current, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
              await invoke(this.whisper, ['-m', item.model, '-f', wav, '-osrt', '-of', stem]);
              srt = stem + '.srt';
            }
            if (!srt || !path.isAbsolute(srt)) throw new Error('Absolute .srt file path required');
            await fs.access(srt);
            cmdArgs = v("subtitles='" + filterPath(srt) + "'");
            break;
          }
          case 'text': {
            const textFile = path.join(temp, 'text-' + i + '.txt');
            await fs.writeFile(textFile, item.text);
            cmdArgs = v("drawtext=textfile='" + filterPath(textFile) + "':fontcolor=white:fontsize=" + item.size + ":x=(w-text_w)/2:y=h*0.78:box=1:boxcolor=black@0.5");
            break;
          }
          case 'fade': {
            const filterList = ['fade=t=in:st=0:d=' + item.inSeconds];
            if (item.outSeconds > 0) {
              if (!item.durationSeconds || item.durationSeconds <= item.outSeconds) {
                throw new Error('durationSeconds required for fade-out');
              }
              filterList.push('fade=t=out:st=' + (item.durationSeconds - item.outSeconds) + ':d=' + item.outSeconds);
            }
            cmdArgs = v(filterList.join(','));
            break;
          }
          case 'transition': {
            if (!path.isAbsolute(item.file)) throw new Error('Transition clip path must be absolute');
            await fs.access(item.file);
            const next = await probe(item.file);
            if (metadata.duration <= item.duration || next.duration <= item.duration) {
              throw new Error('Clips too short for transition');
            }
            const offset = metadata.duration - item.duration;
            const videoFilter = 'fps=30,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p';
            const chain = ['[0:v]' + videoFilter + '[v0]', '[1:v]' + videoFilter + '[v1]', '[v0][v1]xfade=transition=fade:duration=' + item.duration + ':offset=' + offset + '[v]'];
            if (metadata.audio && next.audio) {
              chain.push('[0:a][1:a]acrossfade=d=' + item.duration + ':c1=tri:c2=tri[a]');
              cmdArgs = standard(['-i', current, '-i', item.file, '-filter_complex', chain.join(';'), '-map', '[v]', '-map', '[a]']);
            } else {
              cmdArgs = standard(['-i', current, '-i', item.file, '-filter_complex', chain.join(';'), '-map', '[v]', '-an']);
            }
            break;
          }
          case 'filter':
            cmdArgs = v(filters[item.preset]);
            break;
          case 'export': {
            const vertical = ['reels', 'tiktok', 'shorts'].includes(item.preset);
            const w = vertical ? 1080 : 1920;
            const h = vertical ? 1920 : 1080;
            cmdArgs = standard(['-i', current, '-vf', 'scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h, '-r', '30']);
            break;
          }
        }
        await invoke(this.ffmpeg, [...args, ...cmdArgs, output]);
        current = output;
      }
      return {output: plan.output};
    } finally {
      await fs.rm(temp, {recursive: true, force: true}).catch(() => {});
    }
  }

  async renderPreview(raw: Timeline, onProgress?: (p: {step: number; total: number; message: string}) => void): Promise<{previewPath: string}> {
    const timeline = timelineSchema.parse(raw);
    const previewDir = path.join(path.dirname(path.resolve(timeline.output)), '.preview');
    await fs.mkdir(previewDir, {recursive: true});
    const previewPath = path.join(previewDir, 'preview_' + path.basename(timeline.output));
    const prepared = await prepareTimelineForRender(timeline, this.ffmpeg);
    try {
      onProgress?.({step: 1, total: 1, message: 'Rendering low-resolution preview'});
      const args = compileTimelineArgs(prepared.timeline, true, 'libx264', prepared.overlayTextFiles);
      await invoke(this.ffmpeg, [...args, previewPath]);
      const meta = await probeMedia(previewPath);
      if (meta.duration <= 0) throw new Error('Preview render could not be verified.');
      return {previewPath};
    } finally { await prepared.cleanup(); }
  }

  async renderTimeline(raw: Timeline, onProgress?: (p: {step: number; total: number; message: string}) => void): Promise<{output: string; duration: number}> {
    const timeline = timelineSchema.parse(raw);
    const rawPaths = [timeline.output, ...timeline.clips.map(c => c.source), ...timeline.audioTracks.map(t => t.source)];
    if (rawPaths.some(p => !path.isAbsolute(p))) throw new Error('All source and output paths must be absolute.');
    const outputPath = path.resolve(timeline.output);
    const sourcePaths = [...timeline.clips.map(c => path.resolve(c.source)), ...timeline.audioTracks.map(t => path.resolve(t.source))];
    if (sourcePaths.some(p => p.toLowerCase() === outputPath.toLowerCase())) throw new Error('Output must not overwrite any source video or audio asset.');
    for (const source of sourcePaths) await fs.access(source);
    await fs.mkdir(path.dirname(outputPath), {recursive: true});
    const diag = await diagnoseFfmpegEnvironment(this.ffmpeg);
    if (!diag.ffmpegInstalled || !diag.ffprobeInstalled) throw new Error(diag.installationGuidance || 'FFmpeg and FFprobe are required.');
    const duration = timeline.clips.reduce((sum, c, index) => sum + (c.outPoint - c.inPoint) / c.speed - (index > 0 && c.transition !== 'none' ? Math.min(c.transitionDuration, (c.outPoint - c.inPoint) / c.speed / 2) : 0), 0);
    if (!(duration > 0)) throw new Error('Timeline has no positive duration.');
    const hw = await detectHardwareEncoders(this.ffmpeg);
    const preferred = hw.selectedEncoder;
    const attempts: HardwareEncoderInfo['selectedEncoder'][] = preferred === 'libx264' ? ['libx264'] : [preferred, 'libx264'];
    const prepared = await prepareTimelineForRender(timeline, this.ffmpeg);
    let lastError: unknown;
    try {
      for (const encoder of attempts) {
        try {
          onProgress?.({step: 1, total: 2, message: `Rendering locally with ${encoder} (${Math.round(duration)}s timeline)`});
          const args = compileTimelineArgs(prepared.timeline, false, encoder, prepared.overlayTextFiles);
          await invokeWithProgress(this.ffmpeg, [...args, '-progress', 'pipe:1', '-nostats', outputPath], duration, fraction => {
            onProgress?.({step: 2, total: 2, message: `Rendering ${encoder}: ${Math.round(fraction * 100)}%`});
          });
          const meta = await probeMedia(outputPath);
          if (meta.duration <= 0 || meta.width <= 0 || meta.height <= 0) throw new Error('FFmpeg completed but FFprobe could not verify a valid video output.');
          return {output: outputPath, duration: meta.duration};
        } catch (error) {
          lastError = error;
          if (encoder !== 'libx264') {
            await fs.rm(outputPath, {force: true}).catch(() => {});
            continue;
          }
        }
      }
      await fs.rm(outputPath, {force: true}).catch(() => {});
      throw lastError instanceof Error ? lastError : new Error('Video render failed.');
    } finally { await prepared.cleanup(); }
  }
}

function refreshWindowsSearchPath(): void {
  if (process.platform !== 'win32') return;
  const probe = spawnSync('powershell.exe', [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
    '[Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")'
  ], {encoding: 'utf8', windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024});
  if (probe.status === 0 && probe.stdout.trim()) {
    const existing = (process.env.PATH || '').split(path.delimiter);
    const refreshed = probe.stdout.trim().split(';');
    const seen = new Set<string>();
    process.env.PATH = [...existing, ...refreshed].filter(entry => {
      const value = entry.trim();
      const key = value.toLowerCase();
      if (!value || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).join(path.delimiter);
  }
}

export async function installFfmpeg(onProgress?: (message: string) => void) {
  if (process.platform !== 'win32') {
    throw new Error('Automatic FFmpeg installation is supported on Windows only.');
  }
  onProgress?.('Installing FFmpeg and FFprobe through Windows Package Manager.');
  const result = await invoke('winget.exe', [
    'install', '--id', 'Gyan.FFmpeg', '--exact',
    '--accept-package-agreements', '--accept-source-agreements'
  ], 300000);
  refreshWindowsSearchPath();

  // Resolve the package in this running JARVIS process so the user does not have to restart
  // Windows or manually edit PATH after installation.
  const where = spawnSync('where.exe', ['ffmpeg.exe'], {
    encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 256 * 1024
  });
  const ffmpegPath = where.status === 0
    ? where.stdout.split(/\\r?\\n/).map(value => value.trim()).find(value => value && /ffmpeg\\.exe$/i.test(value))
    : undefined;
  if (ffmpegPath) {
    const ffprobePath = path.join(path.dirname(ffmpegPath), 'ffprobe.exe');
    process.env.JARVIS_FFMPEG_PATH = ffmpegPath;
    process.env.JARVIS_FFPROBE_PATH = ffprobePath;
  }

  const diagnostics = await diagnoseFfmpegEnvironment();
  if (!diagnostics.ffmpegInstalled || !diagnostics.ffprobeInstalled || !diagnostics.codecs.h264 || !diagnostics.codecs.aac) {
    throw new Error('FFmpeg installation finished, but verification failed. FFmpeg, FFprobe, H.264 and AAC are required. Close and reopen JARVIS, then run Verify again.');
  }
  onProgress?.('FFmpeg and FFprobe verified. H.264 and AAC encoders are available.');
  return {installed: true, ffmpegPath: diagnostics.ffmpegPath, ffprobePath: diagnostics.ffprobePath, version: diagnostics.ffmpegVersion, codecs: diagnostics.codecs, hardwareEncoders: diagnostics.hardwareEncoders, installerOutput: result.slice(-1200)};
}
