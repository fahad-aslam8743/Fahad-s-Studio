// JARVIS Environment & Compliance Diagnostic Core
// Uses the single authoritative model configuration (services/worker/src/model-config.js)
// and read-only Supabase schema readiness verification (scripts/supabase-preflight-lib.mjs).
// Distinguishes strictly between READY (exit 0), READY WITH OPTIONAL WARNINGS (exit 0), and BLOCKED (exit 1).
// Never prints any characters of secret values and never places API keys in URLs.

import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {resolveGeminiModels} from '../services/worker/src/model-config.js';
import {runMemoryMigrationPreflight} from './supabase-preflight-lib.mjs';

export function parseEnvFile(filePath) {
  const env = {};
  if (!filePath || !fs.existsSync(filePath)) return env;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      env[key] = val.replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

export function isPlaceholderValue(val) {
  const s = String(val || '').trim();
  if (!s) return true;
  return /^(?:your[_-]|replace[_-]|changeme|example|placeholder|xxx+|todo)/i.test(s) ||
    s.includes('your-project') ||
    s.includes('replace-with');
}

export function validateMandatoryEnv(env) {
  const results = [];
  const memoryDisabled = String(env?.JARVIS_MEMORY_DISABLED || '').trim().toLowerCase() === 'true';
  const mandatory = [
    {
      key: 'APP_TOKEN',
      desc: 'Master desktop-to-worker token (min 32 chars)',
      validate: (v) => (v.length >= 32 ? null : 'INVALID (must be at least 32 characters)')
    },
    {
      key: 'GEMINI_API_KEY',
      desc: 'Google AI Studio API Key',
      validate: (v) => (v.length >= 16 ? null : 'INVALID (key appears too short)')
    },
    {
      key: 'SUPABASE_URL',
      desc: 'Supabase Postgres database HTTPS URL',
      validate: (v) => {
        try {
          const u = new URL(v);
          return u.protocol === 'https:' ? null : 'INVALID (must use https://)';
        } catch {
          return 'INVALID (malformed URL)';
        }
      }
    },
    {
      key: 'SUPABASE_SERVICE_ROLE_KEY',
      desc: 'Supabase service role secret',
      validate: (v) => (v.length >= 16 ? null : 'INVALID (secret appears too short)')
    }
  ];

  if (!memoryDisabled) {
    mandatory.push({
      key: 'JARVIS_OWNER_ID',
      desc: 'Canonical single-owner memory ID (must match database owner_id / jarvis.canonical_owner_id)',
      validate: (v) => (v.length >= 1 && v.length <= 80 && !/^<.+>$/.test(v) ? null : 'INVALID (must be 1..80 non-placeholder chars)')
    });
  }

  for (const item of mandatory) {
    const raw = env[item.key];
    if (!raw || isPlaceholderValue(raw)) {
      results.push({key: item.key, mandatory: true, status: 'MISSING', ok: false, desc: item.desc});
    } else {
      const invalidReason = item.validate(String(raw).trim());
      if (invalidReason) {
        results.push({key: item.key, mandatory: true, status: invalidReason, ok: false, desc: item.desc});
      } else {
        results.push({key: item.key, mandatory: true, status: 'PRESENT', ok: true, desc: item.desc});
      }
    }
  }

  const optional = [
    {key: 'GOOGLE_CLIENT_SECRET', desc: 'Gmail OAuth client secret (optional)'},
    {key: 'OAUTH_ENCRYPTION_KEY', desc: 'OAuth token encryption key (optional)'},
    {key: 'FAL_KEY', desc: 'fal.ai paid video API key (optional)'},
    {key: 'YOUTUBE_API_KEY', desc: 'YouTube Data API v3 key (optional)'}
  ];

  for (const item of optional) {
    const raw = env[item.key];
    const present = Boolean(raw && !isPlaceholderValue(raw));
    results.push({
      key: item.key,
      mandatory: false,
      status: present ? 'PRESENT' : 'MISSING',
      ok: true,
      warning: !present,
      desc: item.desc
    });
  }

  return results;
}

function safeErrSummary(text) {
  return String(text || '')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._~-]{16,}/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

async function probeGenerateOperation(fetchImpl, apiKey, modelId) {
  const res = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
    {
      method: 'POST',
      headers: {'content-type': 'application/json', 'x-goog-api-key': apiKey},
      body: JSON.stringify({contents: [{parts: [{text: 'ping'}]}], generationConfig: {maxOutputTokens: 1}}),
      signal: AbortSignal.timeout(8000)
    }
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    let msg = txt;
    try { msg = JSON.parse(txt)?.error?.message || txt; } catch {}
    throw new Error(`HTTP ${res.status}: ${safeErrSummary(msg)}`);
  }
  return res.json().catch(() => ({}));
}

async function probeEmbedOperation(fetchImpl, apiKey, modelId, expectedDims) {
  const res = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:embedContent`,
    {
      method: 'POST',
      headers: {'content-type': 'application/json', 'x-goog-api-key': apiKey},
      body: JSON.stringify({content: {parts: [{text: 'ping'}]}, outputDimensionality: expectedDims}),
      signal: AbortSignal.timeout(8000)
    }
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    let msg = txt;
    try { msg = JSON.parse(txt)?.error?.message || txt; } catch {}
    throw new Error(`HTTP ${res.status}: ${safeErrSummary(msg)}`);
  }
  const data = await res.json().catch(() => ({}));
  const values = data?.embedding?.values;
  if (Array.isArray(values) && values.length !== expectedDims) {
    throw new Error(`unexpected embedding dimensionality ${values.length} (expected ${expectedDims})`);
  }
  return {dimensions: Array.isArray(values) ? values.length : expectedDims};
}

async function probeTtsOperation(fetchImpl, apiKey, modelId) {
  if (/(?:preview-tts|tts-preview)$/i.test(modelId)) {
    const res = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
      {
        method: 'POST',
        headers: {'content-type': 'application/json', 'x-goog-api-key': apiKey},
        body: JSON.stringify({
          contents: [{parts: [{text: 'ping'}]}],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {voiceConfig: {prebuiltVoiceConfig: {voiceName: 'Puck'}}}
          }
        }),
        signal: AbortSignal.timeout(8000)
      }
    );
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      let msg = txt;
      try { msg = JSON.parse(txt)?.error?.message || txt; } catch {}
      throw new Error(`HTTP ${res.status}: ${safeErrSummary(msg)}`);
    }
    return true;
  }

  if (/tts/i.test(modelId)) {
    const res = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {'content-type': 'application/json', 'x-goog-api-key': apiKey, 'Api-Revision': '2026-05-20'},
      body: JSON.stringify({
        model: modelId,
        input: 'ping',
        response_format: {type: 'audio'},
        generation_config: {speech_config: [{voice: 'Puck'}]}
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      let msg = txt;
      try { msg = JSON.parse(txt)?.error?.message || txt; } catch {}
      throw new Error(`HTTP ${res.status}: ${safeErrSummary(msg)}`);
    }
    return true;
  }

  await probeGenerateOperation(fetchImpl, apiKey, modelId);
  return true;
}

export async function runDoctorChecks(options = {}) {
  const cwd = options.cwd || process.cwd();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nodeVersion = options.nodeVersion || process.version;
  const checkBinaries = options.checkBinaries !== false;
  const skipNetwork = Boolean(options.skipNetwork);

  const rootEnv = options.envOverride ? {} : parseEnvFile(path.resolve(cwd, '.env'));
  const workerVars = options.envOverride ? {} : parseEnvFile(path.resolve(cwd, 'services/worker/.dev.vars'));
  const mergedEnv = options.envOverride ? {...options.envOverride} : {...process.env, ...rootEnv, ...workerVars};

  const mandatoryFailures = [];
  const optionalWarnings = [];
  const lines = [];

  const addPass = (msg) => lines.push({level: 'PASS', message: msg});
  const addWarn = (msg) => {
    optionalWarnings.push(msg);
    lines.push({level: 'WARN', message: msg});
  };
  const addFail = (msg) => {
    mandatoryFailures.push(msg);
    lines.push({level: 'FAIL', message: msg});
  };
  const addInfo = (msg) => lines.push({level: 'INFO', message: msg});

  // 1. Node.js Runtime (Mandatory >= 20)
  const majorNode = parseInt(String(nodeVersion).replace(/^v/i, '').split('.')[0], 10);
  if (majorNode >= 22) {
    addPass(`Node.js Runtime: ${nodeVersion} (Recommended Node 22+)`);
  } else if (majorNode >= 20) {
    addWarn(`Node.js Runtime: ${nodeVersion} (Compatible, Node 22+ recommended)`);
  } else {
    addFail(`Node.js Runtime: ${nodeVersion} (Requires Node 20+)`);
  }

  if (checkBinaries) {
    try {
      const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd --version' : 'pnpm --version';
      const pnpmRes = spawnSync(pnpmCmd, {shell: true, encoding: 'utf8', timeout: 5000, windowsHide: true});
      if (pnpmRes.status === 0 && pnpmRes.stdout?.trim()) {
        addPass(`pnpm Package Manager: v${pnpmRes.stdout.trim()}`);
      } else {
        addFail('pnpm Package Manager: MISSING (Install via "npm i -g pnpm@10")');
      }
    } catch (err) {
      addFail(`pnpm execution check failed: ${err.message}`);
    }

    if (process.platform === 'win32') {
      const browserRoots = [
        process.env.PROGRAMFILES,
        process.env['PROGRAMFILES(X86)'],
        process.env.LOCALAPPDATA
      ].filter(Boolean);
      const browserCandidates = browserRoots.flatMap(r => [
        {name: 'Google Chrome', path: path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')},
        {name: 'Microsoft Edge', path: path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')}
      ]);
      const installedBrowser = browserCandidates.find(b => fs.existsSync(b.path));
      if (installedBrowser) {
        addPass(`Windows Browser: ${installedBrowser.name} found at ${installedBrowser.path}`);
      } else {
        addFail('No supported browser found (Google Chrome or Microsoft Edge required)');
      }
    }

    const ffmpegBin = mergedEnv.JARVIS_FFMPEG_PATH || mergedEnv.IRFAN_FFMPEG_PATH || 'ffmpeg';
    const ffprobeBin = mergedEnv.JARVIS_FFPROBE_PATH || mergedEnv.IRFAN_FFPROBE_PATH || 'ffprobe';
    let ffmpegOk = false;
    let ffprobeOk = false;
    try {
      const r = spawnSync(`"${ffmpegBin}" -version`, {shell: true, encoding: 'utf8', timeout: 5000, windowsHide: true});
      ffmpegOk = r.status === 0;
      if (ffmpegOk) {
        const m = r.stdout.match(/ffmpeg version\s+([^\s]+)/i);
        addPass(`FFmpeg Transcoder: ${m ? m[1] : 'detected'} (${ffmpegBin})`);
      }
    } catch {}
    try {
      const r = spawnSync(`"${ffprobeBin}" -version`, {shell: true, encoding: 'utf8', timeout: 5000, windowsHide: true});
      ffprobeOk = r.status === 0;
      if (ffprobeOk) addPass(`FFprobe Media Analyzer: verified (${ffprobeBin})`);
    } catch {}
    if (!ffmpegOk || !ffprobeOk) {
      addWarn('Optional Local Media Transcoding: FFmpeg or FFprobe missing from PATH (install via "winget install Gyan.FFmpeg" or scripts/setup-ffmpeg.ps1)');
    }

    const whisperBin = mergedEnv.JARVIS_WHISPER_PATH || mergedEnv.IRFAN_WHISPER_PATH || 'whisper-cli';
    let whisperOk = false;
    try {
      const r = spawnSync(`"${whisperBin}" -h`, {shell: true, encoding: 'utf8', timeout: 4000, windowsHide: true});
      whisperOk = r.status === 0 || Boolean(r.stdout && r.stdout.includes('usage'));
      if (whisperOk) addPass(`Whisper Subtitle Engine: verified (${whisperBin})`);
    } catch {}
    if (!whisperOk) {
      addInfo('Optional Local Whisper Engine: not in PATH');
    }
  }

  // 2. Mandatory & Optional Configuration Variables (strictly PRESENT / MISSING / INVALID — NEVER print secrets)
  const envChecks = validateMandatoryEnv(mergedEnv);
  for (const check of envChecks) {
    if (check.mandatory) {
      if (check.ok) {
        addPass(`[MANDATORY] ${check.key}: PRESENT`);
      } else {
        addFail(`[MANDATORY] ${check.key}: ${check.status} — ${check.desc}`);
      }
    } else if (check.status === 'PRESENT') {
      addPass(`[OPTIONAL] ${check.key}: PRESENT`);
    } else {
      addWarn(`[OPTIONAL] ${check.key}: MISSING — ${check.desc}`);
    }
  }

  // 3. Authoritative Model Config Validation (aligned with services/worker/src/model-config.js)
  const models = resolveGeminiModels(mergedEnv);
  if (models.embedIsObsolete) {
    addFail(`[MANDATORY] GEMINI_EMBED_MODEL: "${models.embed}" is obsolete — use "gemini-embedding-001"`);
  }

  const memoryDisabled = String(mergedEnv.JARVIS_MEMORY_DISABLED || '').trim().toLowerCase() === 'true';
  const supabaseUrlCheck = envChecks.find(c => c.key === 'SUPABASE_URL');
  const supabaseKeyCheck = envChecks.find(c => c.key === 'SUPABASE_SERVICE_ROLE_KEY');
  const geminiKeyCheck = envChecks.find(c => c.key === 'GEMINI_API_KEY');
  let databaseReadiness = null;

  // 4. Mandatory Live Service & Read-Only Database Readiness Probes
  if (!skipNetwork) {
    if (supabaseUrlCheck?.ok && supabaseKeyCheck?.ok) {
      databaseReadiness = await runMemoryMigrationPreflight({
        supabaseUrl: mergedEnv.SUPABASE_URL,
        serviceRoleKey: mergedEnv.SUPABASE_SERVICE_ROLE_KEY,
        configuredOwnerId: mergedEnv.JARVIS_OWNER_ID,
        fetchImpl
      });

      if (!databaseReadiness.connected) {
        addFail(`[MANDATORY] Supabase Connectivity: ${databaseReadiness.blockingReasons[0] || 'unreachable'}`);
      } else {
        addPass('[MANDATORY] Supabase Connectivity: HTTP 200 OK (read-only check)');
        if (memoryDisabled) {
          addWarn('[DEGRADED MODE] Memory subsystem is explicitly disabled (JARVIS_MEMORY_DISABLED=true); skipping memory schema enforcement.');
        } else if (databaseReadiness.hardenedSchemaReady) {
          addPass('[MANDATORY] Supabase Hardened Memory Schema: tables, canonical owner_id, fact_norm, RLS, indexes & RPCs verified (read-only)');
        } else {
          for (const reason of databaseReadiness.readinessFailures || []) {
            addFail(`[MANDATORY] Supabase Memory Readiness: ${reason}`);
          }
        }
      }
    }

    if (geminiKeyCheck?.ok) {
      const apiKey = mergedEnv.GEMINI_API_KEY;

      // 4a. Chat operation probe (+ fallback reporting)
      try {
        await probeGenerateOperation(fetchImpl, apiKey, models.chat);
        addPass(`[MANDATORY] Chat [GEMINI_MODEL]: "${models.chat}" generateContent verified`);
      } catch (primaryErr) {
        if (models.chatFallback && models.chatFallback !== models.chat) {
          try {
            await probeGenerateOperation(fetchImpl, apiKey, models.chatFallback);
            addWarn(`[DEGRADED] Chat primary "${models.chat}" failed (${primaryErr.message}); fallback "${models.chatFallback}" verified`);
          } catch {
            addFail(`[MANDATORY] Chat [GEMINI_MODEL]: "${models.chat}" failed (${primaryErr.message})`);
          }
        } else {
          addFail(`[MANDATORY] Chat [GEMINI_MODEL]: "${models.chat}" failed (${primaryErr.message})`);
        }
      }

      // 4b. Embeddings operation probe (+ 768-dim verification)
      if (!models.embedIsObsolete) {
        try {
          const emb = await probeEmbedOperation(fetchImpl, apiKey, models.embed, models.embedDimensions);
          addPass(`[MANDATORY] Embeddings [GEMINI_EMBED_MODEL]: "${models.embed}" embedContent verified (${emb.dimensions}d)`);
        } catch (err) {
          addFail(`[MANDATORY] Embeddings [GEMINI_EMBED_MODEL]: "${models.embed}" failed (${err.message})`);
        }
      }

      // 4c. STT operation probe (exact configured STT model, not chat model)
      try {
        await probeGenerateOperation(fetchImpl, apiKey, models.stt);
        addPass(`[MANDATORY] Speech-to-Text [GEMINI_STT_MODEL]: "${models.stt}" generateContent verified`);
      } catch (err) {
        addFail(`[MANDATORY] Speech-to-Text [GEMINI_STT_MODEL]: "${models.stt}" failed (${err.message})`);
      }

      // 4d. TTS operation probe (exact configured TTS model + explicit fallback reporting)
      try {
        await probeTtsOperation(fetchImpl, apiKey, models.tts);
        addPass(`[MANDATORY] Text-to-Speech [GEMINI_TTS_MODEL]: "${models.tts}" speech generation verified`);
      } catch (primaryErr) {
        const ttsFallbacks = [...new Set([...models.ttsInteractionCandidates.slice(1), ...models.ttsGenerateContentFallbacks])].filter(m => m !== models.tts);
        let fallbackOk = null;
        for (const fb of ttsFallbacks) {
          try {
            await probeTtsOperation(fetchImpl, apiKey, fb);
            fallbackOk = fb;
            break;
          } catch {}
        }
        if (fallbackOk) {
          addWarn(`[DEGRADED] Text-to-Speech primary "${models.tts}" failed (${primaryErr.message}); fallback "${fallbackOk}" verified`);
        } else {
          addFail(`[MANDATORY] Text-to-Speech [GEMINI_TTS_MODEL]: "${models.tts}" failed (${primaryErr.message})`);
        }
      }
    }
  }

  let status = 'READY';
  let exitCode = 0;
  if (mandatoryFailures.length > 0) {
    status = 'BLOCKED';
    exitCode = 1;
  } else if (optionalWarnings.length > 0) {
    status = 'READY WITH OPTIONAL WARNINGS';
    exitCode = 0;
  }

  return {
    status,
    exitCode,
    models,
    databaseReadiness,
    mandatoryFailures,
    optionalWarnings,
    lines
  };
}
