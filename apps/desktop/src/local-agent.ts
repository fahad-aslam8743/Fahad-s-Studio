import {randomUUID} from 'node:crypto';
import {appendFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {app, BrowserWindow, globalShortcut} from 'electron';
import {definitions, runNative, specs, type Name} from './local-tools';
import {registerIpcHandler} from './ipc-security';
import {
  LocalEngine,
  installFfmpeg,
  diagnoseFfmpegEnvironment,
  videoEditSchema,
  probeMedia,
  detectHardwareEncoders,
  generateProxy,
  generateAutoDraftTimeline,
  defaultProjectManager,
  FFMPEG_HONEST_LIMITATIONS,
  timelineSchema
} from './video-engine';

type Pending = {name: Name; args: unknown; sourceId: number; expires: number};
const pending = new Map<string, Pending>();
const overrides = new Map<Name, 'SAFE' | 'CONFIRM' | 'BLOCKED'>();
const policyPath = () => path.join(app.getPath('userData'), 'tool-permissions.json');

async function loadPolicies() {
  try {
    const p = JSON.parse(await readFile(policyPath(), 'utf8'));
    for (const d of definitions) {
      const v = p[d.name];
      if (['SAFE', 'CONFIRM', 'BLOCKED'].includes(v)) overrides.set(d.name, v);
    }
  } catch {}
}

const effectiveRisk = (name: Name) => {
  const base = definitions.find(d => d.name === name)!.risk;
  const selected = overrides.get(name) || base;
  return base === 'CONFIRM' && selected === 'SAFE' ? 'CONFIRM' : base === 'BLOCKED' ? 'BLOCKED' : selected;
};

const consequentialBrowserAction = /\\b(send|submit|post|publish|share|buy|purchase|checkout|pay|payment|place order|confirm order|delete|remove|disconnect|revoke|transfer|withdraw|sign out|log out|logout|cancel subscription|book now|apply now|upload|download|save|update|apply|create|invite|accept|decline|install|enable|disable|subscribe|unsubscribe|reset|close account|delete account|change password)\\b/i;
function needsActionConfirmation(name: Name, args: any): boolean {
  if (name === 'browser_click') return consequentialBrowserAction.test(String(args?.target || ''));
  if (name === 'ui_click_button') return consequentialBrowserAction.test(String(args?.name || ''));
  if (name === 'browser_press') return ['enter', 'return'].includes(String(args?.key || '').toLowerCase());
  if (name === 'computer_mouse') return ['click', 'double_click', 'right_click'].includes(String(args?.action || ''));
  if (name === 'computer_keyboard') {
    const key = String(args?.key || '').toLowerCase();
    return args?.action === 'press' && ['enter', 'return'].includes(key) ||
      args?.action === 'hotkey' && /^(alt\\+f4|ctrl\\+w|ctrl\\+enter|ctrl\\+shift\\+w)$/i.test(key);
  }
  return false;
}

const videoPending = new Map<string, {kind: 'render' | 'install'; args: unknown; sourceId: number; expires: number}>();
type LiveControlGrant = {ticket: string; expires: number};
const liveControlGrants = new Map<number, LiveControlGrant>();
const liveEmergencyShortcutCandidates = ['Alt+Shift+J', 'Ctrl+Alt+Shift+J'];
let liveEmergencyShortcutRegistered: string | null = null;
function registerLiveEmergencyShortcut() {
  if (liveEmergencyShortcutRegistered || !app.isReady()) return;
  const emergencyStop = () => {
    const liveRendererIds = new Set(liveControlGrants.keys());
    liveControlGrants.clear();
    for (const [id, item] of pending) {
      if (!liveRendererIds.has(item.sourceId)) continue;
      pending.delete(id);
      void log(item.name, item.args, 'cancelled_by_emergency_stop', null);
    }
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('live:emergency-stop');
    }
  };
  for (const shortcut of liveEmergencyShortcutCandidates) {
    if (globalShortcut.isRegistered(shortcut)) continue;
    if (globalShortcut.register(shortcut, emergencyStop)) {
      liveEmergencyShortcutRegistered = shortcut;
      return;
    }
  }
}

function needsLiveActionConfirmation(name: Name, args: any): boolean {
  // A user explicitly enables live PC control for this short session.
  // Routine pointer movement/clicks become usable without repeated prompts.
  // Semantic browser/UI button labels and risky keyboard submits still stop for approval.
  if (name === 'computer_mouse') return false;
  return needsActionConfirmation(name, args);
}

async function log(name: string, args: unknown, outcome: string, result: unknown) {
  const dir = app.getPath('userData');
  await mkdir(dir, {recursive: true});
  let safeArgs: unknown = args;
  if (name === 'clipboard_write' || name === 'ui_type_text') {
    const value = args as any;
    safeArgs = name === 'clipboard_write' ? {text: '[REDACTED]', length: String(value?.text || '').length} : {text: '[REDACTED]', length: String(value?.text || '').length};
  } else if (name === 'browser_fill') {
    const value = args as any;
    safeArgs = {field: value?.field, value: '[REDACTED]', length: String(value?.value || '').length};
  }
  let safeResult: unknown = result;
  if (name === 'clipboard_read' || name === 'ui_read_window_text') {
    safeResult = {content: '[REDACTED]', actualState: (result as any)?.actualState};
  } else if (name === 'computer_screen') {
    const value = result as any;
    safeResult = {...value, imageBase64: value?.imageBase64 ? '[REDACTED: image retained only in the active agent turn]' : undefined};
  } else if (name === 'browser_page_state') {
    const value = result as any;
    safeResult = {status: value?.status, title: value?.title, url: value?.url, controlCount: Array.isArray(value?.controls) ? value.controls.length : 0, tabCount: Array.isArray(value?.tabs) ? value.tabs.length : 0, content: '[REDACTED]'};
  } else if (name === 'browser_inspect') {
    const value = result as any;
    safeResult = {title: value?.title, url: value?.url, characterCount: value?.characterCount, matchCount: value?.matchCount, content: '[REDACTED]'};
  }
  await appendFile(
    path.join(dir, 'tool-audit.jsonl'),
    JSON.stringify({time: new Date().toISOString(), name, args: safeArgs, outcome, result: safeResult}) + '\n'
  );
}

async function act(name: Name, args: unknown) {
  let result: unknown;
  try {
    result = await runNative(name, args);
    await log(name, args, 'success', result);
    return result;
  } catch (err) {
    await log(name, args, 'error', {message: String(err)});
    throw err;
  }
}

export function attachLocalAgent() {
  void loadPolicies();
  if (app.isReady()) registerLiveEmergencyShortcut();
  else void app.whenReady().then(registerLiveEmergencyShortcut);
  app.once('will-quit', () => {
    if (liveEmergencyShortcutRegistered) globalShortcut.unregister(liveEmergencyShortcutRegistered);
    liveEmergencyShortcutRegistered = false;
  });

  registerIpcHandler('local:policies', () =>
    definitions.map(d => ({name: d.name, risk: effectiveRisk(d.name), minimum: d.risk}))
  );

  registerIpcHandler('local:set-policy', async (_event, {name, risk}: {name: Name; risk: 'SAFE' | 'CONFIRM' | 'BLOCKED'}) => {
    const d = definitions.find(x => x.name === name);
    if (!d || !['SAFE', 'CONFIRM', 'BLOCKED'].includes(risk)) throw Error('Invalid tool policy');
    if ((d.risk === 'CONFIRM' && risk === 'SAFE') || (d.risk === 'BLOCKED' && risk !== 'BLOCKED')) {
      throw Error('Cannot downgrade a sensitive tool');
    }
    overrides.set(name, risk);
    await writeFile(policyPath(), JSON.stringify(Object.fromEntries(overrides), null, 2), {mode: 0o600});
    return {name, risk: effectiveRisk(name)};
  });

  // Legacy Step-based Video Handlers (Preserved for compatibility)
  registerIpcHandler('video:propose', async (event, {kind, plan}: {kind: 'render' | 'install'; plan?: unknown}) => {
    if (kind !== 'render' && kind !== 'install') throw Error('Unknown video action');
    const args = kind === 'render' ? videoEditSchema.parse(plan) : {};
    const id = randomUUID();
    videoPending.set(id, {kind, args, sourceId: event.sender.id, expires: Date.now() + 300000});
    await log('video_' + kind, {plan: kind === 'render' ? args : null}, 'pending', null);
    return {status: 'confirmation_required', id, kind, preview: args, expiresInSeconds: 300};
  });

  registerIpcHandler('video:decide', async (event, {id, approved}: {id: string; approved: boolean}) => {
    const item = videoPending.get(id);
    videoPending.delete(id);
    if (!item || item.sourceId !== event.sender.id || item.expires < Date.now()) {
      throw Error('Invalid or expired video approval');
    }
    if (!approved) {
      await log('video_' + item.kind, {}, 'rejected', null);
      return {status: 'rejected'};
    }
    try {
      const result =
        item.kind === 'install'
          ? await installFfmpeg()
          : await new LocalEngine().render(item.args as any, info => {
              if (!event.sender.isDestroyed()) event.sender.send('video:progress', info);
            });
      await log('video_' + item.kind, item.args, 'success', result);
      return {status: 'completed', result};
    } catch (error) {
      await log('video_' + item.kind, item.args, 'error', {message: String(error)});
      throw error;
    }
  });

  // ── P5 Video IPC Handlers ──────────────────────────────────────────────────
  registerIpcHandler('video:diagnostics', async () => diagnoseFfmpegEnvironment());



  registerIpcHandler('video:probe', async (_event, {filePath}: {filePath: string}) => {
    return probeMedia(filePath);
  });

  registerIpcHandler('video:proxy', async (_event, {inputPath, outputPath, targetHeight}: {inputPath: string; outputPath: string; targetHeight?: number}) => {
    return generateProxy(inputPath, outputPath, targetHeight);
  });

  registerIpcHandler('video:hardware-encoders', async () => {
    return detectHardwareEncoders();
  });

  registerIpcHandler('video:honest-limitations', () => {
    return FFMPEG_HONEST_LIMITATIONS;
  });

  registerIpcHandler('video:auto-draft', async (_event, options) => {
    return generateAutoDraftTimeline(options);
  });

  registerIpcHandler('video:render-preview', async (event, {timeline}: {timeline: unknown}) => {
    const parsed = timelineSchema.parse(timeline);
    return new LocalEngine().renderPreview(parsed, info => {
      if (!event.sender.isDestroyed()) event.sender.send('video:progress', info);
    });
  });

  registerIpcHandler('video:render-timeline', async (event, {timeline}: {timeline: unknown}) => {
    const parsed = timelineSchema.parse(timeline);
    return new LocalEngine().renderTimeline(parsed, info => {
      if (!event.sender.isDestroyed()) event.sender.send('video:progress', info);
    });
  });

  registerIpcHandler('video:project', async (_event, {action, payload}: {action: string; payload: any}) => {
    switch (action) {
      case 'create':
        return defaultProjectManager.createProject(payload.name, payload.timeline);
      case 'get':
        return defaultProjectManager.getProject(payload.id);
      case 'list':
        return defaultProjectManager.listProjects();
      case 'update':
        return defaultProjectManager.updateTimeline(payload.id, payload.timeline, payload.note);
      case 'undo':
        return defaultProjectManager.undo(payload.id);
      case 'makeShorter':
        return defaultProjectManager.makeShorter(payload.id, payload.reductionFactor);
      case 'makePunchier':
        return defaultProjectManager.makePunchier(payload.id);
      case 'switchAspect':
        return defaultProjectManager.switchAspect(payload.id, payload.newAspect);
      default:
        throw new Error(`Unknown project action: ${action}`);
    }
  });

  // Live PC control is granted only by an explicit in-app user action and is short-lived.
  registerIpcHandler('live:grant', (event) => {
    if (process.platform !== 'win32') throw Error('Live PC control is currently supported only by the Windows desktop client.');
    const ticket = randomUUID();
    liveControlGrants.set(event.sender.id, {ticket, expires: Date.now() + 20 * 60 * 1000});
    return {ticket, expiresInSeconds: 1200, emergencyStopShortcut: liveEmergencyShortcutRegistered};
  });

  registerIpcHandler('live:revoke', (event) => {
    liveControlGrants.delete(event.sender.id);
    return {revoked: true};
  });

  // Native Tools Dispatcher
  registerIpcHandler('local:list-tools', () =>
    definitions.map(x => ({
      name: x.name,
      description: x.description,
      risk: effectiveRisk(x.name),
      executor: x.executor,
      inputSchema: x.inputSchema
    }))
  );

  registerIpcHandler('local:propose-live', async (event, input: {grant: string; name: Name; args: unknown}) => {
    const grant = liveControlGrants.get(event.sender.id);
    if (!grant || grant.ticket !== input?.grant || grant.expires <= Date.now()) {
      liveControlGrants.delete(event.sender.id);
      throw Error('Live PC control permission expired. Enable live control again.');
    }
    const d = definitions.find(x => x.name === input?.name);
    if (!d) throw Error('Unknown live computer tool');
    const args = specs[input.name].parse(input.args);
    const configured = effectiveRisk(input.name);
    if (configured === 'BLOCKED') {
      await log(input.name, args, 'blocked', null);
      return {status: 'blocked', reason: 'This action is disabled by the local safety policy.'};
    }
    const actionNeedsApproval = needsLiveActionConfirmation(input.name, args);
    if (configured === 'CONFIRM' || actionNeedsApproval) {
      const id = randomUUID();
      pending.set(id, {name: input.name, args, sourceId: event.sender.id, expires: Date.now() + 60000});
      await log(input.name, args, 'pending', null);
      return {status: 'confirmation_required', id, tool: input.name, args, expiresInSeconds: 60};
    }
    return {status: 'completed', result: await act(input.name, args)};
  });

  registerIpcHandler('local:propose', async (event, input: {name: Name; args: unknown}) => {
    const d = definitions.find(x => x.name === input?.name);
    if (!d) throw Error('Unknown tool');
    const args = specs[input.name].parse(input.args);
    const configured = effectiveRisk(input.name);
    const actionNeedsApproval = needsActionConfirmation(input.name, args);
    if (configured === 'BLOCKED') {
      await log(input.name, args, 'blocked', null);
      return {status: 'blocked', reason: 'UI automation requires explicit implementation approval'};
    }
    if (configured === 'CONFIRM' || actionNeedsApproval) {
      const id = randomUUID();
      pending.set(id, {name: input.name, args, sourceId: event.sender.id, expires: Date.now() + 60000});
      await log(input.name, args, 'pending', null);
      return {status: 'confirmation_required', id, tool: input.name, args, expiresInSeconds: 60};
    }
    return {status: 'completed', result: await act(input.name, args)};
  });

  registerIpcHandler('local:decide', async (event, {id, approved}: {id: string; approved: boolean}) => {
    const item = pending.get(id);
    pending.delete(id);
    if (!item || item.sourceId !== event.sender.id || Date.now() > item.expires) {
      throw Error('Confirmation expired or invalid');
    }
    if (!approved) {
      await log(item.name, item.args, 'rejected', null);
      return {status: 'rejected'};
    }
    return {status: 'completed', result: await act(item.name, item.args)};
  });
}
