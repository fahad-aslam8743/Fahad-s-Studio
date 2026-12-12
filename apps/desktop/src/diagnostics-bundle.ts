import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {app, shell} from 'electron';
import {getLiveSystemPerformance} from './system-info';
import {definitions} from './local-tools';

export interface DiagnosticsBundle {
  timestamp: string;
  app: {
    name: string;
    version: string;
    electronVersion: string;
    nodeVersion: string;
    chromeVersion: string;
    isPackaged: boolean;
    appPath: string;
    userDataPath: string;
  };
  system: {
    platform: string;
    osRelease: string;
    osType: string;
    arch: string;
    totalMemoryMb: number;
    freeMemoryMb: number;
    cpuModel: string;
    cpuCores: number;
  };
  performanceSnapshot?: any;
  subsystems: {
    ffmpeg: {
      installed: boolean;
      version?: string;
      encoders?: string[];
    };
    powershell: {
      available: boolean;
      version?: string;
    };
    policies: Array<{name: string; risk: string; minimum: string}>;
    startWithWindows: boolean;
    dndMode?: boolean;
  };
  sanitizedLogs: Array<{time?: string; kind?: string; message: string}>;
}

/**
 * Redacts secrets, bearer tokens, API keys, and sensitive parameters from logs.
 */
export function sanitizeLogString(input: string): string {
  if (!input) return '';
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z-_]{20,}/g, 'AIza[REDACTED_GEMINI_KEY]')
    .replace(/fal_[0-9a-zA-Z]{20,}/g, 'fal_[REDACTED_FAL_KEY]')
    .replace(/(?:api[_-]?key|token|secret|password|credential|access_token|refresh_token)\s*[:=]\s*["']?[^"',\s}]+/gi, (match) => {
      const parts = match.split(/[:=]/);
      return `${parts[0]}=[REDACTED]`;
    })
    .slice(0, 1000);
}

/**
 * Detects FFmpeg on Windows PATH and probes available hardware encoders.
 */
function probeFFmpeg(): {installed: boolean; version?: string; encoders?: string[]} {
  try {
    const res = spawnSync('ffmpeg', ['-version'], {windowsHide: true, encoding: 'utf8', timeout: 3000});
    if (res.status === 0 && res.stdout) {
      const firstLine = res.stdout.split('\n')[0].trim();
      
      // Probe hardware encoders
      const encRes = spawnSync('ffmpeg', ['-encoders'], {windowsHide: true, encoding: 'utf8', timeout: 3000});
      const encoders: string[] = [];
      const encOut = encRes.stdout || '';
      if (encOut.includes('h264_nvenc')) encoders.push('NVENC (NVIDIA)');
      if (encOut.includes('h264_qsv')) encoders.push('QSV (Intel)');
      if (encOut.includes('h264_amf')) encoders.push('AMF (AMD)');
      if (encOut.includes('libx264')) encoders.push('libx264 (CPU)');

      return {installed: true, version: firstLine, encoders};
    }
  } catch {}
  return {installed: false};
}

/**
 * Checks Windows PowerShell availability.
 */
function probePowerShell(): {available: boolean; version?: string} {
  try {
    const res = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'], {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 3000
    });
    if (res.status === 0 && res.stdout) {
      return {available: true, version: res.stdout.trim()};
    }
  } catch {}
  return {available: false};
}

/**
 * Reads and sanitizes the recent desktop error logs.
 */
async function getSanitizedRecentLogs(): Promise<Array<{time?: string; kind?: string; message: string}>> {
  try {
    const logFile = path.join(app.getPath('userData'), 'desktop-errors.jsonl');
    if (!existsSync(logFile)) return [];
    const content = await fs.readFile(logFile, 'utf8');
    const lines = content.trim().split('\n').filter(Boolean).slice(-60);
    return lines.map(line => {
      try {
        const parsed = JSON.parse(line);
        return {
          time: parsed.time,
          kind: parsed.kind,
          message: sanitizeLogString(parsed.message || '')
        };
      } catch {
        return {message: sanitizeLogString(line)};
      }
    });
  } catch {
    return [];
  }
}

/**
 * Generates and saves a complete Diagnostics Bundle to the user's Downloads directory.
 */
export async function generateDiagnosticsBundle(options?: {
  dndMode?: boolean;
}): Promise<{
  success: boolean;
  filePath: string;
  bundle: DiagnosticsBundle;
}> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const downloadsDir = app.getPath('downloads') || app.getPath('userData');
  const fileName = `jarvis-diagnostics-${timestamp}.json`;
  const filePath = path.join(downloadsDir, fileName);

  const [perfSnapshot, logs] = await Promise.all([
    getLiveSystemPerformance().catch(() => undefined),
    getSanitizedRecentLogs()
  ]);

  const ffmpegInfo = probeFFmpeg();
  const psInfo = probePowerShell();
  const policies = definitions.map(d => ({name: d.name, risk: d.risk, minimum: d.risk}));

  const bundle: DiagnosticsBundle = {
    timestamp: new Date().toISOString(),
    app: {
      name: 'JARVIS',
      version: app.getVersion() || '0.1.0',
      electronVersion: process.versions.electron || 'unknown',
      nodeVersion: process.versions.node || 'unknown',
      chromeVersion: process.versions.chrome || 'unknown',
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      userDataPath: app.getPath('userData')
    },
    system: {
      platform: os.platform(),
      osRelease: os.release(),
      osType: os.type(),
      arch: os.arch(),
      totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
      freeMemoryMb: Math.round(os.freemem() / (1024 * 1024)),
      cpuModel: os.cpus()[0]?.model || 'Unknown CPU',
      cpuCores: os.cpus().length
    },
    performanceSnapshot: perfSnapshot,
    subsystems: {
      ffmpeg: ffmpegInfo,
      powershell: psInfo,
      policies,
      startWithWindows: app.getLoginItemSettings().openAtLogin,
      dndMode: options?.dndMode
    },
    sanitizedLogs: logs
  };

  await fs.mkdir(path.dirname(filePath), {recursive: true});
  await fs.writeFile(filePath, JSON.stringify(bundle, null, 2), {encoding: 'utf8', mode: 0o600});

  // Attempt to reveal in Windows Explorer
  try {
    shell.showItemInFolder(filePath);
  } catch {}

  return {
    success: true,
    filePath,
    bundle
  };
}
