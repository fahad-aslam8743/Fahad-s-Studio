import {spawn, spawnSync, type ChildProcessWithoutNullStreams} from 'node:child_process';
import {autoUpdater} from 'electron-updater';
import {app,BrowserWindow,ipcMain,protocol,net,session,shell,safeStorage,globalShortcut,Tray,Menu,nativeImage,powerMonitor,dialog,desktopCapturer,screen} from 'electron';
import {attachLocalAgent} from './local-agent';
import {WakeRestartPolicy, clampWakeThreshold, WAKE_DEFAULT_THRESHOLD} from './wake-supervisor';
import {attachWhatsApp} from './whatsapp';
import {getBrowserService} from './browser-service';
import {DurableOutbox, type OutboxPayload} from './scheduler-outbox';
import {getTaskRunId, getTaskAttemptId} from './scheduler-identity';
import path from 'node:path';
import {existsSync} from 'node:fs';
import fs from 'node:fs/promises';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {registerIpcHandler, assertTrustedIpcSender} from './ipc-security';
import {getAllowedExternalUrl} from './external-url';

// Enforce single instance across Windows to prevent duplicate microphone capture and conflicts
const isSingleInstance = app.requestSingleInstanceLock();
if (!isSingleInstance) {
  console.log('[JARVIS] Another instance is already active. Exiting.');
  app.quit();
}

let tray: Tray | null = null;
let isQuitting = false;
let backgroundMode = true;
let micEnabled = true;
let currentVoiceStatus = 'Listening';
let wakeEngine: ChildProcessWithoutNullStreams | null = null;
let wakeEngineStarting = false;
let wakeEngineReady = false;
let wakeStopRequested = false;
let wakePaused = false;
let wakeThreshold = WAKE_DEFAULT_THRESHOLD;
let wakeRestartTimer: ReturnType<typeof setTimeout> | null = null;
const wakeRestartPolicy = new WakeRestartPolicy();

const diagnosticLog = async (kind: string, message: string) => {
  const safe = message.replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]').replace(/(?:key|token|secret|password)\s*[:=]\s*[^\s,]+/gi, 'credential=[REDACTED]').slice(0, 500);
  try {
    const file = path.join(app.getPath('userData'), 'desktop-errors.jsonl');
    await fs.appendFile(file, JSON.stringify({time: new Date().toISOString(), kind, message: safe}) + '\n', {mode: 0o600});
  } catch {}
};

const lifecycleFile = path.join(app.getPath('userData'), 'lifecycle-settings.json');
async function loadLifecycleSettings() {
  try {
    const raw = await fs.readFile(lifecycleFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed.backgroundMode === 'boolean') backgroundMode = parsed.backgroundMode;
    if (typeof parsed.micEnabled === 'boolean') micEnabled = parsed.micEnabled;
  } catch {}
}
async function saveLifecycleSettings() {
  try {
    await fs.mkdir(path.dirname(lifecycleFile), {recursive: true});
    await fs.writeFile(lifecycleFile, JSON.stringify({backgroundMode, micEnabled}), {mode: 0o600});
  } catch {}
}

function getTrayIcon() {
  const candidate = path.join(__dirname, '../assets/tray-icon.png');
  const img = nativeImage.createFromPath(candidate);
  if (!img.isEmpty()) return img;
  return nativeImage.createEmpty();
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const win = BrowserWindow.getAllWindows()[0];
  const isVisible = Boolean(win && !win.isDestroyed() && win.isVisible());

  const contextMenu = Menu.buildFromTemplate([
    {
      label: isVisible ? 'Hide JARVIS' : 'Open JARVIS',
      click: () => {
        if (!win || win.isDestroyed()) {
          createWindow();
        } else if (win.isVisible()) {
          win.hide();
        } else {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        }
        updateTrayMenu();
      }
    },
    { type: 'separator' },
    {
      label: `Status: ${micEnabled ? currentVoiceStatus : 'Microphone Muted'}`,
      enabled: false
    },
    {
      label: micEnabled ? 'Mute Microphone' : 'Enable Microphone',
      click: () => {
        micEnabled = !micEnabled;
        void saveLifecycleSettings();
        BrowserWindow.getAllWindows().forEach(w => {
          if (!w.isDestroyed()) w.webContents.send('lifecycle:mic-toggled', {enabled: micEnabled});
        });
        updateTrayMenu();
      }
    },
    {
      label: 'Run in Background (Minimize to Tray)',
      type: 'checkbox',
      checked: backgroundMode,
      click: (item) => {
        backgroundMode = item.checked;
        void saveLifecycleSettings();
      }
    },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({
          openAtLogin: item.checked,
          path: process.execPath,
          args: ['--hidden']
        });
      }
    },
    { type: 'separator' },
    {
      label: 'Quit JARVIS',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
  tray.setToolTip(`JARVIS Assistant — ${micEnabled ? currentVoiceStatus : 'Muted'}`);
}

process.on('uncaughtException', error => {
  void diagnosticLog('uncaughtException', error.message).finally(() => app.exit(1));
});
process.on('unhandledRejection', reason => {
  void diagnosticLog('unhandledRejection', String((reason as Error)?.message || reason));
});

const dev = process.env.IRFAN_DEV === '1';
protocol.registerSchemesAsPrivileged([{scheme: 'irfan', privileges: {standard: true, secure: true, supportFetchAPI: true, stream: true}}]);

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 650,
    backgroundColor: '#030815',
    title: "Irfan's Studio - JARVIS",
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  window.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  window.webContents.on('will-navigate', (event, url) => {
    if (!(dev ? (url.startsWith('http://localhost:3001') || url.startsWith('http://127.0.0.1:3001') || url.startsWith('http://localhost:3000')) : url.startsWith('irfan://studio/'))) {
      event.preventDefault();
    }
  });

  // Windows application lifecycle: hide to tray on close if backgroundMode enabled
  window.on('close', (event) => {
    if (!isQuitting && backgroundMode) {
      event.preventDefault();
      window.hide();
      updateTrayMenu();
      return false;
    }
  });
  window.on('show', () => updateTrayMenu());
  window.on('hide', () => updateTrayMenu());

  if (dev) void window.loadURL('http://localhost:3001');
  else void window.loadURL('irfan://studio/index.html');

  // Live performance monitor with low-idle-CPU window visibility gating
  import('./system-info').then(({startPerformanceMonitor}) => {
    startPerformanceMonitor(
      () => window,
      (stats) => {
        if (!window.isDestroyed()) {
          window.webContents.send('system:performance-update', stats);
        }
      }
    );
  }).catch(() => {});
}

// ── Scheduler Poller ──────────────────────────────────────────────────────────
// Polls the backend every 60 seconds for tasks that are due for execution on this PC.
// Features:
// 1. Single in-flight polling guard (isPolling) prevents overlapping poll cycles.
// 2. Stable execution IDs (taskId + scheduled run timestamp).
// 3. Atomic claiming via backend RPC with lease timeout and crash recovery.
// 4. Strict action registry: reminder, app_launch, browser_open, tool, chat.
//    Unknown action types fail safely and are NEVER marked as successful reminders.
// 5. Explicit Notification.isSupported() verification before reporting success.
// 6. Sensitive tools (delete_file, close_app) require interactive confirmation and
//    refuse silent background execution.
// 7. Full IPC chain support: sends scheduler:execute-action and correlates results.
async function startSchedulerPoller(credentialsFile: string): Promise<void> {
  const POLL_INTERVAL_MS = 60_000;
  const DEVICE_ID = 'pc';
  let isPolling = false;

  // Durable completion outbox: persists pending completion records to disk before attempting
  // network delivery, recovers on crash, and retries with exponential backoff.
  const outboxFile = path.join(app.getPath('userData'), 'scheduler-outbox.json');
  const outbox = new DurableOutbox(outboxFile);
  await outbox.load();

  async function loadCredentials(): Promise<{apiUrl: string; token: string} | null> {
    try {
      if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) return null;
      const bytes = await fs.readFile(credentialsFile);
      return JSON.parse(safeStorage.decryptString(bytes));
    } catch {
      return null;
    }
  }

  async function flushPendingCompletions(baseUrl: string, headers: any): Promise<void> {
    const pending = outbox.getPending();
    for (const item of pending) {
      try {
        const res = await net.fetch(baseUrl + '/tasks/' + item.taskId + '/complete', {
          method: 'POST',
          headers,
          body: JSON.stringify(item.payload)
        } as any);

        let compData: any = null;
        try {
          compData = await res.json();
        } catch {}

        if (res.ok && compData?.ok === true) {
          await outbox.remove(item.id);
          void diagnosticLog('scheduler', `Reconciled completion report for task ${item.taskId} attempt ${item.attemptId}`);
        } else if (res.status === 400 || res.status === 404 || res.status === 409) {
          // Check if server indicated a permanent final rejection
          const permanent = compData?.already_completed || compData?.reason === 'stale_execution' || compData?.reason === 'device_mismatch' || compData?.reason === 'execution_not_found';
          if (permanent) {
            await outbox.remove(item.id);
            void diagnosticLog('scheduler', `Permanent completion outcome for task ${item.taskId}: ${compData?.reason || 'already completed'}`);
          } else {
            await outbox.recordFailure(item.id, `Server rejected (${res.status}): ${compData?.reason || 'unknown'}`);
          }
        } else {
          await outbox.recordFailure(item.id, `HTTP ${res.status}: ${compData?.error || 'Server error'}`);
        }
      } catch (err: any) {
        await outbox.recordFailure(item.id, `Network error: ${err?.message || err}`);
        void diagnosticLog('scheduler', `Retry completion reporting failed for ${item.taskId}: ${err?.message}`);
      }
    }
  }

  async function pollOnce(): Promise<void> {
    if (isPolling) return; // In-flight guard: prevent concurrent polling cycles
    isPolling = true;

    try {
      const creds = await loadCredentials();
      if (!creds?.apiUrl || !creds?.token) return; // Credential setup pending

      const baseUrl = creds.apiUrl.replace(/\/$/, '');
      const headers = {'Authorization': 'Bearer ' + creds.token, 'Content-Type': 'application/json'};

      // 0. Flush any pending un-reported completions from prior network failures
      await flushPendingCompletions(baseUrl, headers);

      let dueTasks: any[];
      try {
        const res = await net.fetch(baseUrl + '/tasks/due?target=pc', {headers} as any);
        if (!res.ok) return;
        dueTasks = await res.json() as any[];
      } catch {
        return; // Worker unreachable — retry next cycle
      }

      if (!Array.isArray(dueTasks) || dueTasks.length === 0) return;

      for (const task of dueTasks) {
        if (!task?.id || typeof task.id !== 'string') continue;

        // Stable execution identifier: run identity + attempt identity
        const runId = getTaskRunId(task);
        const attemptId = getTaskAttemptId(task);

        // If execution is already locally completed and pending reconciliation, do NOT re-execute!
        if (outbox.has(attemptId)) {
          void diagnosticLog('scheduler', `Attempt ${attemptId} already completed locally; awaiting reconciliation`);
          continue;
        }

        // 1. Claim task atomically via backend RPC
        try {
          const claimRes = await net.fetch(baseUrl + '/tasks/' + task.id + '/claim', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              idempotency_key: attemptId,
              run_id: runId,
              attempt_id: attemptId,
              device_id: DEVICE_ID
            })
          } as any);

          let claimData: any = null;
          try { claimData = await claimRes.json(); } catch {}

          if (!claimRes.ok || !claimData?.claimed) {
            void diagnosticLog('scheduler', `Task ${task.id} claim rejected (${claimRes.status}): ${claimData?.reason || 'unknown'}`);
            continue;
          }
        } catch (err: any) {
          void diagnosticLog('scheduler', `Task claim network error: ${err?.message}`);
          continue;
        }

        // 2. Execute task based on strict action registry
        let success = false;
        let outcomeMsg = '';
        const actionType: string = String(task.action_type || '').toLowerCase();
        const config = task.action_config || {};
        const title: string = task.title || 'Scheduled Task';

        // 2a. Missed-Run Policy Evaluator (PC was asleep or turned off)
        const scheduledIso = task.next_run_at || new Date().toISOString();
        const missedPolicy = config.missed_policy || 'send_late';
        const graceMinutes = Number(config.grace_window_minutes || 60);
        const {evaluateMissedRunPolicy} = await import('./whatsapp-core');
        const missedDecision = evaluateMissedRunPolicy(scheduledIso, Date.now(), missedPolicy, graceMinutes);

        if (missedDecision.action === 'skip') {
          success = true;
          outcomeMsg = missedDecision.reason || `Skipped: PC offline during scheduled window (${missedDecision.delayMinutes}m delay)`;
          void diagnosticLog('scheduler', outcomeMsg);
          const completionPayload: OutboxPayload = {
            idempotency_key: attemptId,
            run_id: runId,
            attempt_id: attemptId,
            device_id: DEVICE_ID,
            success,
            outcome: outcomeMsg,
            error: null
          };
          await outbox.enqueue(attemptId, task.id, runId, DEVICE_ID, completionPayload);
          try {
            await net.fetch(baseUrl + '/tasks/' + task.id + '/complete', {
              method: 'POST',
              headers,
              body: JSON.stringify(completionPayload)
            } as any);
            await outbox.remove(attemptId);
          } catch {}
          continue;
        }

        if (missedDecision.action === 'ask_user') {
          // Missed run beyond grace window: do NOT send silently! Ask user via notification/IPC
          const activeWindows = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed());
          activeWindows.forEach(w => {
            w.webContents.send('scheduler:missed-run-decision', {
              task,
              delayMinutes: missedDecision.delayMinutes,
              reason: missedDecision.reason
            });
          });
          void diagnosticLog('scheduler', `Task ${task.id} delayed by ${missedDecision.delayMinutes}m. Prompting user.`);
          continue;
        }

        try {
          if (actionType === 'reminder') {
            const {Notification} = await import('electron');
            if (!Notification.isSupported()) {
              success = false;
              outcomeMsg = 'Windows desktop notifications are not supported on this host';
            } else {
              try {
                const notif = new Notification({
                  title: 'JARVIS Reminder',
                  body: config.message ? String(config.message).slice(0, 200) : title,
                  icon: path.join(__dirname, '../assets/tray-icon.png'),
                  silent: false
                });
                notif.show();
                success = true;
                outcomeMsg = 'Desktop notification shown';
              } catch (notifErr: any) {
                success = false;
                outcomeMsg = 'Notification display failed: ' + String(notifErr?.message || notifErr);
              }
            }

            // Also broadcast to any open UI window for the chat history
            BrowserWindow.getAllWindows().forEach(w => {
              if (!w.isDestroyed()) w.webContents.send('scheduler:reminder', {task});
            });

          } else if (actionType === 'app_launch') {
            const appName = String(config.name || config.app || config.details || 'calc');
            const {runNative} = await import('./local-tools');
            try {
              await runNative('open_app', {name: appName});
              success = true;
              outcomeMsg = `Launched application: ${appName}`;
            } catch (err: any) {
              success = false;
              outcomeMsg = `Application launch failed: ${String(err?.message || err)}`;
            }

          } else if (actionType === 'browser_open') {
            const url = String(config.url || '');
            if (/^https?:\/\//i.test(url)) {
              const {runNative} = await import('./local-tools');
              try {
                await runNative('browser_open', {url});
                success = true;
                outcomeMsg = `Opened URL in Chrome: ${url}`;
              } catch (err: any) {
                success = false;
                outcomeMsg = `Browser open failed: ${String(err?.message || err)}`;
              }
            } else {
              success = false;
              outcomeMsg = 'Invalid or non-HTTPS URL specified in task config';
            }

          } else if (actionType === 'tool') {
            const toolName = String(config.tool || config.name || '') as any;
            const {runNative, specs} = await import('./local-tools');

            if (!(specs as Record<string, any>)[toolName]) {
              success = false;
              outcomeMsg = `Unknown or unsupported desktop tool: '${toolName}'`;
            } else {
              // Safety policy: sensitive tools cannot run silently in background without interactive user approval
              const isSensitive = ['delete_file', 'move_file', 'ui_automation', 'close_app'].includes(toolName);
              if (isSensitive) {
                success = false;
                outcomeMsg = `Tool '${toolName}' requires interactive confirmation and cannot run silently in background`;
              } else {
                try {
                  await runNative(toolName, config.args || {});
                  success = true;
                  outcomeMsg = `Tool '${toolName}' executed successfully`;
                } catch (err: any) {
                  success = false;
                  outcomeMsg = `Tool execution failed: ${String(err?.message || err)}`;
                }
              }
            }

          } else if (actionType === 'chat') {
            // Forward to renderer window
            const activeWindows = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed());
            if (activeWindows.length === 0) {
              success = false;
              outcomeMsg = 'Renderer window not available to receive scheduled chat directive';
            } else {
              const executed = await new Promise<boolean>((resolve) => {
                const timeout = setTimeout(() => resolve(false), 12_000);
                ipcMain.once('scheduler:execute-result:' + task.id, (_e, result) => {
                  try { assertTrustedIpcSender(_e); } catch { return; }
                  clearTimeout(timeout);
                  resolve(Boolean(result?.success));
                });
                activeWindows.forEach(w => {
                  w.webContents.send('scheduler:execute-action', {task, executionId: attemptId});
                });
              });
              success = executed;
              outcomeMsg = executed ? 'Scheduled chat directive processed by renderer' : 'Renderer dispatch timed out';
            }

          } else if (actionType === 'whatsapp_send') {
            const {hashWhatsAppContent} = await import('./whatsapp-core');
            const {sendWhatsAppDirect, getWhatsAppQuotaStatus} = await import('./whatsapp');
            const to = String(config.to || config.recipient || '');
            const body = String(config.body || config.message || '');
            const expectedHash = hashWhatsAppContent(to, body);

            // 1. Verify content freezing: hash must match
            if (!config.pre_approved || config.content_hash !== expectedHash) {
              success = false;
              outcomeMsg = `Pre-approval verification failed: content hash mismatch or approval missing (Frozen: ${config.content_hash ? String(config.content_hash).slice(0, 8) : 'none'}, Current: ${expectedHash.slice(0, 8)})`;
            } else {
              // 2. Verify daily send quota
              const quota = getWhatsAppQuotaStatus();
              if (quota.remaining <= 0) {
                success = false;
                outcomeMsg = `Daily WhatsApp sending limit reached (${quota.count}/${quota.limit}). Task aborted safely.`;
              } else {
                try {
                  const sent = await sendWhatsAppDirect(to, body);
                  success = true;
                  const lateNotice = missedDecision.notice ? ` [${missedDecision.notice}]` : '';
                  outcomeMsg = `WhatsApp message sent to ${sent.recipient} (msgId: ${sent.messageId}). Content hash verified: ${expectedHash.slice(0, 8)}.${lateNotice}`;
                } catch (waErr: any) {
                  success = false;
                  outcomeMsg = `WhatsApp send failed: ${waErr?.message || waErr}`;
                }
              }
            }

          } else if (actionType === 'gmail_send') {
            const {hashGmailContent} = await import('./whatsapp-core');
            const to = String(config.to || config.recipient || '');
            const subject = String(config.subject || 'Scheduled Message');
            const body = String(config.body || config.message || '');
            const expectedHash = hashGmailContent(to, subject, body);

            // 1. Verify content freezing: hash must match
            if (!config.pre_approved || config.content_hash !== expectedHash) {
              success = false;
              outcomeMsg = `Pre-approval verification failed: email content hash mismatch or approval missing (Frozen: ${config.content_hash ? String(config.content_hash).slice(0, 8) : 'none'}, Current: ${expectedHash.slice(0, 8)})`;
            } else {
              try {
                const res = await net.fetch(baseUrl + '/email/send-preapproved', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({
                    to,
                    subject,
                    body,
                    content_hash: expectedHash,
                    run_id: runId
                  })
                } as any);

                let data: any = null;
                try { data = await res.json(); } catch {}

                if (res.ok && data?.status === 'sent') {
                  success = true;
                  const lateNotice = missedDecision.notice ? ` [${missedDecision.notice}]` : '';
                  outcomeMsg = `Gmail sent to ${to} with subject "${subject}". Content hash verified: ${expectedHash.slice(0, 8)}.${lateNotice}`;
                } else {
                  success = false;
                  outcomeMsg = `Gmail send failed (${res.status}): ${data?.error || 'Worker error'}`;
                }
              } catch (mailErr: any) {
                success = false;
                outcomeMsg = `Gmail dispatch network error: ${mailErr?.message || mailErr}`;
              }
            }

          } else if (actionType === 'video_pipeline') {
            const {defaultProjectManager, LocalEngine} = await import('./video-engine');
            const projectId = String(config.project_id || config.projectId || '');
            const project = defaultProjectManager.getProject(projectId);
            const timeline = config.timeline || (project ? project.history[project.history.length - 1].timeline : null);

            if (!timeline) {
              success = false;
              outcomeMsg = `Video pipeline failed: project '${projectId}' or inline timeline not found.`;
            } else {
              try {
                const engine = new LocalEngine();
                const renderRes = await engine.renderTimeline(timeline, (info) => {
                  BrowserWindow.getAllWindows().forEach(w => {
                    if (!w.isDestroyed()) w.webContents.send('video:progress', info);
                  });
                });
                success = true;
                outcomeMsg = `Video pipeline rendered successfully to: ${renderRes.output} (Duration: ${renderRes.duration}s)`;
              } catch (renderErr: any) {
                success = false;
                outcomeMsg = `Video pipeline render failed: ${renderErr?.message || renderErr}`;
              }
            }

          } else if (actionType === 'publish') {
            const {
              hashPublishContent,
              getUsablePlatformTokens,
              getPublishingSettings,
              uploadToYouTube,
              uploadToInstagram,
              uploadToTikTok,
              defaultPublishQueue
            } = await import('./publisher');

            const platform = String(config.platform || 'youtube').toLowerCase() as any;
            const videoPath = String(config.video_file || config.videoPath || config.file || '');
            const title = String(config.title || config.metadata?.title || 'Autonomous Video Upload');
            const expectedHash = hashPublishContent(platform, videoPath, title);

            // 1. Check settings: "review before publish" (default) requires pre_approved = true and matching hash
            const pubSettings = await getPublishingSettings();
            const reviewRequired = pubSettings.reviewBeforePublish[platform as 'youtube'] ?? true;
            const fullyAutomatic = pubSettings.fullyAutomatic[platform as 'youtube'] ?? false;

            if (reviewRequired && !fullyAutomatic) {
              if (!config.pre_approved || config.content_hash !== expectedHash) {
                success = false;
                outcomeMsg = `Publish approval required: pre-approval missing or content modified (Platform: ${platform}, Frozen: ${config.content_hash ? String(config.content_hash).slice(0, 8) : 'none'}, Expected: ${expectedHash.slice(0, 8)})`;
              }
            }

            if (success) {
              // 2. Retrieve secure tokens from safeStorage
              const tokens = await getUsablePlatformTokens(platform);
              if (!tokens?.accessToken) {
                success = false;
                outcomeMsg = `Publish failed: No valid OAuth access token configured in safeStorage for platform '${platform}'. Please authenticate via JARVIS settings.`;
              } else {
                let publishQueueItemId: string | null = null;
                try {
                  const qItem = await defaultPublishQueue.enqueue(task.id, platform, videoPath, {
                    title,
                    description: String(config.description || config.metadata?.description || ''),
                    tags: Array.isArray(config.tags) ? config.tags : [],
                    hashtags: Array.isArray(config.hashtags) ? config.hashtags : [],
                    language: String(config.language || 'en'),
                    privacy: config.privacy || 'private',
                    isAigc: config.is_aigc ?? true
                  });
                  publishQueueItemId = qItem.id;
                  await defaultPublishQueue.updateStatus(qItem.id, 'Uploading', {progressPercent: 10});

                  let pubRes: any = null;
                  if (platform === 'youtube') {
                    pubRes = await uploadToYouTube(tokens, videoPath, qItem.metadata, pct => {
                      void defaultPublishQueue.updateStatus(qItem.id, 'Uploading', {progressPercent: pct});
                    });
                  } else if (platform === 'instagram') {
                    const backend = await loadCredentials();
                    if (!backend) throw new Error('Save the JARVIS backend URL and owner token in Settings before publishing Instagram Reels');
                    pubRes = await uploadToInstagram(tokens, videoPath, qItem.metadata, {apiUrl: backend.apiUrl, token: backend.token}, pct => {
                      void defaultPublishQueue.updateStatus(qItem.id, 'Uploading', {progressPercent: pct});
                    });
                  } else if (platform === 'tiktok') {
                    pubRes = await uploadToTikTok(tokens, videoPath, qItem.metadata, pct => {
                      void defaultPublishQueue.updateStatus(qItem.id, 'Uploading', {progressPercent: pct});
                    });
                  }

                  if (pubRes?.success) {
                    success = true;
                    await defaultPublishQueue.updateStatus(qItem.id, 'Published', {
                      progressPercent: 100,
                      remoteMediaId: pubRes.remoteMediaId,
                      remoteUrl: pubRes.remoteUrl
                    });
                    const notice = pubRes.notice ? ` [${pubRes.notice}]` : '';
                    outcomeMsg = `Published to ${platform.toUpperCase()} successfully (ID: ${pubRes.remoteMediaId || 'N/A'}, Privacy: ${pubRes.privacy}). URL: ${pubRes.remoteUrl || 'N/A'}${notice}`;
                  } else {
                    success = false;
                    const errDetail = pubRes?.realPlatformError || pubRes?.error || 'Platform upload rejected';
                    await defaultPublishQueue.updateStatus(qItem.id, 'Failed', {error: errDetail});
                    outcomeMsg = `Publish to ${platform.toUpperCase()} failed: ${pubRes?.error || 'Unknown error'}. Real platform error: ${String(errDetail).slice(0, 200)}`;
                  }
                } catch (pubErr: any) {
                  success = false;
                  outcomeMsg = `Publish exception (${platform}): ${pubErr?.message || pubErr}`;
                  if (publishQueueItemId) {
                    await defaultPublishQueue.updateStatus(publishQueueItemId, 'Failed', {error: String(pubErr?.message || pubErr).slice(0, 300)}).catch(() => {});
                  }
                }
              }
            }

          } else {
            // Unknown or unsupported action type -> FAIL SAFELY (never pretend it succeeded)
            success = false;
            outcomeMsg = `Unsupported action_type: '${actionType}'. Task rejected safely.`;
          }
        } catch (execErr: any) {
          success = false;
          outcomeMsg = `Execution error: ${String(execErr?.message || execErr).slice(0, 200)}`;
          void diagnosticLog('scheduler', outcomeMsg);
        }

        // 3. Persist completion record to durable outbox BEFORE network delivery
        const completionPayload: OutboxPayload = {
          idempotency_key: attemptId,
          run_id: runId,
          attempt_id: attemptId,
          device_id: DEVICE_ID,
          success,
          outcome: outcomeMsg,
          error: success ? null : outcomeMsg
        };
        await outbox.enqueue(attemptId, task.id, runId, DEVICE_ID, completionPayload);

        // 4. Attempt immediate delivery to worker
        try {
          const compRes = await net.fetch(baseUrl + '/tasks/' + task.id + '/complete', {
            method: 'POST',
            headers,
            body: JSON.stringify(completionPayload)
          } as any);

          let compData: any = null;
          try { compData = await compRes.json(); } catch {}

          if (compRes.ok && compData?.ok === true) {
            await outbox.remove(attemptId);
            void diagnosticLog('scheduler', `Task ${task.id} attempt ${attemptId} completion acknowledged by worker`);
          } else if (compRes.status === 400 || compRes.status === 404 || compRes.status === 409) {
            const permanent = compData?.already_completed || compData?.reason === 'stale_execution' || compData?.reason === 'device_mismatch';
            if (permanent) {
              await outbox.remove(attemptId);
            } else {
              await outbox.recordFailure(attemptId, `Worker rejected: ${compData?.reason || compRes.status}`);
            }
          } else {
            await outbox.recordFailure(attemptId, `Worker error (${compRes.status})`);
          }
        } catch (repErr: any) {
          await outbox.recordFailure(attemptId, `Network delivery error: ${repErr?.message}`);
          void diagnosticLog('scheduler', `Completion reporting network error for ${task.id}: ${repErr?.message}; saved to durable outbox`);
        }
      }
    } finally {
      isPolling = false;
    }
  }

  // Start polling after a boot delay to allow application initialization
  setTimeout(() => {
    void pollOnce();
    setInterval(() => void pollOnce(), POLL_INTERVAL_MS);
  }, 8_000);
}

app.whenReady().then(() => {
  const broadcast = (status: string, payload: unknown = {}) =>
    BrowserWindow.getAllWindows().forEach(w => {
      if (!w.isDestroyed()) w.webContents.send('updates:status', {status, payload});
    });

  if (app.isPackaged && process.platform === 'win32') {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on('update-available', info => broadcast('available', {version: info.version}));
    autoUpdater.on('update-not-available', () => broadcast('latest'));
    autoUpdater.on('download-progress', progress => broadcast('downloading', {percent: Math.round(progress.percent)}));
    autoUpdater.on('update-downloaded', info => broadcast('downloaded', {version: info.version}));
    autoUpdater.on('error', err => broadcast('error', {message: String(err.message).slice(0, 180)}));
    registerIpcHandler('updates:check', async () => {
      try {
        await autoUpdater.checkForUpdates();
        return {status: 'checking'};
      } catch (e) {
        return {status: 'error', message: String(e)};
      }
    });
    registerIpcHandler('updates:download', async () => {
      await autoUpdater.downloadUpdate();
      return {status: 'downloading'};
    });
    registerIpcHandler('updates:install', () => {
      autoUpdater.quitAndInstall(false, true);
      return {status: 'installing'};
    });
  } else {
    registerIpcHandler('updates:check', () => ({status: 'unavailable', message: 'Updates are enabled only in a packaged Windows installer'}));
  }

  if (!dev) {
    protocol.handle('irfan', request => {
      const url = new URL(request.url);
      if (url.hostname !== 'studio') return new Response('Forbidden', {status: 403});
      const root = path.resolve(process.resourcesPath, 'ui');
      let requested = decodeURIComponent(url.pathname);
      if (requested.endsWith('/')) requested += 'index.html';
      const target = path.resolve(root, '.' + requested);
      if (target !== root && !target.startsWith(root + path.sep)) return new Response('Forbidden', {status: 403});
      return net.fetch(pathToFileURL(target).toString());
    });
  }

  const isTrustedCaptureOrigin = (value: string) =>
    dev
      ? value.startsWith('http://localhost:3001') || value.startsWith('http://127.0.0.1:3001') || value.startsWith('http://localhost:3000')
      : value === 'irfan://studio';
  session.defaultSession.setPermissionRequestHandler((webContents, permission, cb) => {
    const trusted = isTrustedCaptureOrigin(webContents.getURL());
    if (permission === 'media' || permission === 'display-capture') {
      cb(trusted);
      return;
    }
    cb(false);
  });

  // Electron does not provide a Windows system picker for getDisplayMedia.
  // Use a native dialog and require the user to choose a monitor every time.
  // Never auto-select a screen and never grant capture to an untrusted frame.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!request.userGesture || !request.videoRequested || !isTrustedCaptureOrigin(request.securityOrigin || '')) {
      callback(null as any);
      return;
    }
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {width: 0, height: 0}
      });
      if (!sources.length) {
        callback(null as any);
        return;
      }
      const buttons = sources.map((source, index) =>
        `Monitor ${index + 1} · ${source.name || 'Display'}`
      );
      buttons.push('Cancel');
      const parent = BrowserWindow.getAllWindows().find(item =>
        !item.isDestroyed() && isTrustedCaptureOrigin(item.webContents.getURL())
      );
      const options = {
        type: 'question' as const,
        title: 'Share your screen with JARVIS?',
        message: 'Choose the monitor JARVIS may observe.',
        detail: 'The desktop is sent to Gemini only while Live PC control is active. You can stop sharing at any time.',
        buttons,
        defaultId: 0,
        cancelId: sources.length,
        noLink: true
      };
      const choice = parent
        ? await dialog.showMessageBox(parent, options)
        : await dialog.showMessageBox(options);
      if (choice.response < 0 || choice.response >= sources.length) {
        callback(null as any);
        return;
      }
      const selectedSource = sources[choice.response];
      const selectedDisplay = screen.getAllDisplays().find(display => String(display.id) === String(selectedSource.display_id));
      if (!selectedDisplay) {
        void dialog.showMessageBox({
          type: 'warning',
          title: 'Monitor mapping unavailable',
          message: 'JARVIS could not map the selected monitor to Windows coordinates.',
          detail: 'Please retry and select a monitor again.'
        });
        callback(null as any);
        return;
      }
      const physicalOrigin = process.platform === 'win32'
        ? screen.dipToScreenPoint({x: selectedDisplay.bounds.x, y: selectedDisplay.bounds.y})
        : {x: selectedDisplay.bounds.x, y: selectedDisplay.bounds.y};
      const selectedWindow = BrowserWindow.getAllWindows().find(item =>
        !item.isDestroyed() && isTrustedCaptureOrigin(item.webContents.getURL())
      );
      selectedWindow?.webContents.send('live:display-selected', {
        displayId: String(selectedDisplay.id),
        x: Math.round(physicalOrigin.x),
        y: Math.round(physicalOrigin.y),
        scaleFactor: selectedDisplay.scaleFactor,
        widthDip: selectedDisplay.bounds.width,
        heightDip: selectedDisplay.bounds.height
      });
      callback({video: selectedSource});
    } catch (error) {
      void diagnosticLog('displayCapture', String((error as Error)?.message || error));
      callback(null as any);
    }
  });

  const credentialsFile = path.join(app.getPath('userData'), 'credentials.enc');
  const encryptionReady = () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');

  // Dedicated local-only openWakeWord sidecar. No idle microphone audio is sent to a cloud API.
  registerIpcHandler('wake:status', () => ({running: wakeEngineReady, starting: wakeEngineStarting || Boolean(wakeEngine && !wakeEngineReady) || Boolean(wakeRestartTimer)}));

  const sendWakeEvent = (message: Record<string, unknown>) => {
    BrowserWindow.getAllWindows().forEach(win => { if (!win.isDestroyed()) win.webContents.send('wake:event', message); });
  };
  const wakeWrite = (command: Record<string, unknown>) => {
    if (wakeEngine && !wakeEngine.killed && wakeEngine.stdin.writable) {
      try { wakeEngine.stdin.write(JSON.stringify(command) + '\n'); return true; } catch { return false; }
    }
    return false;
  };
  const localPython311 = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python311', 'python.exe');
  const localPython312 = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python312', 'python.exe');
  const localPython310 = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python310', 'python.exe');
  const corePython311 = path.join(process.env.LOCALAPPDATA || '', 'Python', 'pythoncore-3.11-64', 'python.exe');
  const corePython312 = path.join(process.env.LOCALAPPDATA || '', 'Python', 'pythoncore-3.12-64', 'python.exe');
  const corePython310 = path.join(process.env.LOCALAPPDATA || '', 'Python', 'pythoncore-3.10-64', 'python.exe');
  let wakeInstallPromise: Promise<{success: boolean; error?: string}> | null = null;
  const resolveWakePython = (): string | null => {
    const localRoot = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'JARVIS', 'wake-engine');
    const venvPython = path.join(localRoot, '.venv', 'Scripts', 'python.exe');
    const directCandidates = [venvPython, process.env.JARVIS_WAKE_PYTHON, corePython311, localPython311, corePython312, localPython312, corePython310, localPython310, 'python']
      .filter((candidate): candidate is string => Boolean(candidate && candidate.trim()));
    const seen = new Set<string>();
    for (const candidate of directCandidates) {
      if (seen.has(candidate.toLowerCase())) continue;
      seen.add(candidate.toLowerCase());
      if (candidate.toLowerCase() !== 'python' && !existsSync(candidate)) continue;
      // A stale or partially-created venv must not block healthy Python installations.
      const check = spawnSync(candidate, ['-c', 'import numpy, openwakeword, sounddevice'], {timeout: 5000, windowsHide: true});
      if (check.status === 0) return candidate;
    }
    return null;
  };
  const spawnWakeEngine = () => {
    wakeEngineStarting = true;
    wakeEngineReady = false;
    const bundledRoot = app.isPackaged ? path.join(process.resourcesPath, 'wake-engine') : path.resolve(__dirname, '../../../scripts/wake-engine');
    const python = resolveWakePython();
    if (!python) {
      wakeEngineStarting = false;
      sendWakeEvent({
        event: 'stopped',
        code: 2,
        fatal: true,
        reason: 'not_installed',
        message: 'Local Hey Jarvis wake engine is not installed yet. Click "Install Local Wake" to set up Python 3.11 + wake models, or use Push-to-Talk (Alt+M).'
      });
      return;
    }
    const script = path.join(bundledRoot, 'openwakeword_service.py');
    if (!existsSync(script)) {
      wakeEngineStarting = false;
      wakeEngineReady = false;
      const message = `Wake engine script is missing from this installation: ${script}`;
      void diagnosticLog('wake-engine', message);
      sendWakeEvent({event: 'stopped', code: 3, fatal: true, reason: 'script_missing', message});
      return;
    }
    const startedAt = Date.now();
    const child = spawn(python, [script, '--model', 'hey_jarvis', '--threshold', String(wakeThreshold)], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: bundledRoot, env: {...process.env, PYTHONUNBUFFERED: '1'}
    });
    wakeEngine = child;
    let buffer = '';
    let finished = false;
    const handleEnd = (code: number | null, spawnError?: string) => {
      if (finished) return;
      finished = true;
      if (wakeEngine === child) wakeEngine = null;
      wakeEngineReady = false;
      wakeEngineStarting = false;
      const decision = wakeRestartPolicy.onExit({code, intentional: wakeStopRequested, uptimeMs: Date.now() - startedAt});
      if (decision.action === 'restart') {
        void diagnosticLog('wake-engine', `Engine exited (code ${code}); restarting in ${decision.delayMs} ms (attempt ${decision.attempt})`);
        sendWakeEvent({event: 'restarting', attempt: decision.attempt, delayMs: decision.delayMs, code});
        wakeRestartTimer = setTimeout(() => {
          wakeRestartTimer = null;
          if (wakeStopRequested) return;
          try { spawnWakeEngine(); } catch (error: any) { handleEnd(null, String(error?.message || error)); }
        }, decision.delayMs);
      } else {
        sendWakeEvent({event: 'stopped', code, fatal: decision.reason !== 'intentional', reason: decision.reason, message: spawnError ? `${decision.message} (${spawnError})` : decision.message});
      }
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        try {
          const message = JSON.parse(line);
          if (message.event === 'ready') {
            wakeEngineStarting = false;
            wakeEngineReady = true;
            if (wakePaused) wakeWrite({command: 'pause'}); // a restart must not forget we are paused while JARVIS speaks
          }
          sendWakeEvent(message);
        } catch { void diagnosticLog('wake-engine', 'Ignored malformed local engine output'); }
      }
    });
    child.stderr.on('data', chunk => void diagnosticLog('wake-engine-stderr', String(chunk).slice(0, 500)));
    child.on('error', error => handleEnd(null, error.message));
    child.on('exit', code => handleEnd(code));
  };

  registerIpcHandler('wake:start', async (_event, options?: {threshold?: number}) => {
    if (wakeInstallPromise) return {success: true, starting: true};
    if (wakeEngine && !wakeEngine.killed) return {success: true, running: wakeEngineReady, starting: !wakeEngineReady};
    if (wakeEngineStarting || wakeRestartTimer) return {success: true, starting: true};
    wakeThreshold = clampWakeThreshold(options?.threshold);
    wakeStopRequested = false;
    wakePaused = false;
    wakeRestartPolicy.reset();
    try {
      spawnWakeEngine();
      return {success: true, starting: true};
    } catch (error: any) {
      wakeEngineStarting = false;
      return {success: false, error: String(error?.message || error)};
    }
  });
  registerIpcHandler('wake:pause', () => {
    wakePaused = true;
    wakeWrite({command: 'pause'});
    return {success: true};
  });
  registerIpcHandler('wake:set-threshold', (_event, threshold: number) => {
    const value = clampWakeThreshold(threshold, wakeThreshold);
    wakeThreshold = value;
    wakeWrite({command: 'set_threshold', threshold: value});
    return {success: true, threshold: value};
  });
  registerIpcHandler('wake:resume', () => {
    wakePaused = false;
    wakeWrite({command: 'resume'});
    return {success: true};
  });
  registerIpcHandler('wake:stop', () => {
    wakeStopRequested = true;
    wakeEngineReady = false;
    if (wakeRestartTimer) { clearTimeout(wakeRestartTimer); wakeRestartTimer = null; }
    if (wakeEngine && !wakeEngine.killed) {
      try { wakeEngine.stdin.write(JSON.stringify({command: 'stop'}) + '\n'); } catch {}
      setTimeout(() => { if (wakeEngine && !wakeEngine.killed) wakeEngine.kill(); }, 1500);
    }
    return {success: true};
  });
  registerIpcHandler('wake:install', async () => {
    if (wakeInstallPromise) return wakeInstallPromise;
    wakeInstallPromise = (async () => {
      const bundledRoot = app.isPackaged ? path.join(process.resourcesPath, 'wake-engine') : path.resolve(__dirname, '../../../scripts/wake-engine');
      const installerPath = path.join(bundledRoot, 'install-wake-engine.ps1');
      if (!existsSync(installerPath)) {
        return {success: false, error: `Installer script not found at ${installerPath}`};
      }
      // Halt any in-flight wake engine process or restart timer before recreating venv
      wakeStopRequested = true;
      if (wakeRestartTimer) { clearTimeout(wakeRestartTimer); wakeRestartTimer = null; }
      if (wakeEngine && !wakeEngine.killed) {
        wakeEngineReady = false;
        try { wakeEngine.stdin.write(JSON.stringify({command: 'stop'}) + '\n'); } catch {}
        try { wakeEngine.kill(); } catch {}
        wakeEngine = null;
      }
      wakeEngineStarting = false;
      sendWakeEvent({event: 'restarting', attempt: 1, delayMs: 0, code: null});
      return new Promise<{success: boolean; error?: string}>(resolve => {
        const ps = spawn(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', installerPath],
          {windowsHide: true, cwd: bundledRoot, env: {...process.env}}
        );
        let output = '';
        let errOutput = '';
        const timer = setTimeout(() => {
          try { ps.kill(); } catch {}
          resolve({success: false, error: 'Wake engine installer timed out. Ensure internet access and Python 3.10-3.12.'});
        }, 10 * 60 * 1000);
        ps.stdout.on('data', chunk => { output += String(chunk); });
        ps.stderr.on('data', chunk => { errOutput += String(chunk); });
        ps.on('error', err => {
          clearTimeout(timer);
          resolve({success: false, error: err.message});
        });
        ps.on('exit', code => {
          clearTimeout(timer);
          if (code === 0) {
            wakeStopRequested = false;
            wakeRestartPolicy.reset();
            void diagnosticLog('wake-engine', 'Local wake engine installed successfully.');
            resolve({success: true});
          } else {
            const combined = (errOutput || output).trim().split(/\r?\n/).filter(Boolean);
            const reason = combined.slice(-3).join(' ') || `Installer exited with code ${code}`;
            void diagnosticLog('wake-engine', `Wake installer failed: ${reason}`);
            resolve({success: false, error: reason});
          }
        });
      });
    })().finally(() => {
      wakeInstallPromise = null;
    });
    return wakeInstallPromise;
  });

  registerIpcHandler('diagnostics:desktop', async () => {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter((x): x is string => Boolean(x));
    const exists = async (file: string) => fs.access(file).then(() => true).catch(() => false);
    const browserCandidates = roots.flatMap(r => [
      path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')
    ]);
    const present = await Promise.all(browserCandidates.map(exists));
    let ffmpeg = false;
    try {
      const r = spawnSync('ffmpeg', ['-version'], {timeout: 5000, windowsHide: true, encoding: 'utf8'});
      ffmpeg = r.status === 0;
    } catch {}
    const uiPresent = dev || await exists(path.join(process.resourcesPath, 'ui', 'index.html'));
    return {
      platform: process.platform,
      packaged: app.isPackaged,
      uiPresent,
      encryptedStorage: encryptionReady(),
      browserAvailable: present.some(Boolean),
      ffmpegAvailable: ffmpeg,
      featureNotes: {
        whatsapp: 'Runs in a user-approved Windows browser session; scan QR from the Jarvis-only WhatsApp number',
        gmail: 'Requires Google OAuth configured on the backend and an authorized client account',
        mobile: 'Requires deployed backend plus one-time secure pairing to the phone',
        voice: 'Idle wake phrase uses local openWakeWord (Hey Jarvis); command audio is transcribed by the JARVIS backend; local speech synthesis active'
      }
    };
  });

  registerIpcHandler('diagnostics:export-bundle', async () => {
    try {
      const {defaultNotificationManager} = await import('./notifications');
      const {generateDiagnosticsBundle} = await import('./diagnostics-bundle');
      return await generateDiagnosticsBundle({dndMode: defaultNotificationManager.getDnd()});
    } catch (err: any) {
      return {success: false, error: String(err?.message || err)};
    }
  });

  registerIpcHandler('settings:load', async () => {
    const isDev = process.env.IRFAN_DEV === '1';
    let devToken = '';
    if (isDev) {
      try {
        const devVarsPath = path.resolve(__dirname, '../../../services/worker/.dev.vars');
        const content = await fs.readFile(devVarsPath, 'utf8');
        const match = content.match(/APP_TOKEN=([a-f0-9]+)/i);
        if (match) devToken = match[1];
      } catch {}
    }
    if (!encryptionReady()) return {status: 'unavailable', isDev, defaultDevApi: 'http://127.0.0.1:8787', token: devToken};
    try {
      const bytes = await fs.readFile(credentialsFile);
      const data = JSON.parse(safeStorage.decryptString(bytes));
      return {status: 'loaded', apiUrl: data.apiUrl || '', token: data.token || devToken, isDev, defaultDevApi: 'http://127.0.0.1:8787'};
    } catch {
      return {status: 'empty', isDev, defaultDevApi: 'http://127.0.0.1:8787', token: devToken};
    }
  });

  registerIpcHandler('settings:save', async (_event, {apiUrl, token}: {apiUrl: string; token: string}) => {
    if (!encryptionReady()) throw Error('OS-backed secure credential storage is unavailable; settings remain session-only');
    if (typeof apiUrl !== 'string' || apiUrl.length > 300 || (!/^https:\/\//i.test(apiUrl) && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(apiUrl))) {
      throw Error('Backend URL must be HTTPS or local development');
    }
    if (typeof token !== 'string' || token.length < 32 || token.length > 1024) throw Error('Access token must be at least 32 characters');
    await fs.mkdir(path.dirname(credentialsFile), {recursive: true});
    await fs.writeFile(credentialsFile, safeStorage.encryptString(JSON.stringify({apiUrl, token})), {mode: 0o600});
    return {status: 'saved'};
  });

  registerIpcHandler('external:open', async (_event, link: string) => {
    const safeUrl = getAllowedExternalUrl(String(link || ''));
    if (!safeUrl) throw Error('External URL is not allowlisted');
    return shell.openExternal(safeUrl);
  });

  registerIpcHandler('media:open-local-video', async (_event, rawPath: string) => {
    const input = String(rawPath || '').trim();
    if (!input) throw Error('No video file path was provided');
    const resolved = path.resolve(input.startsWith('file://') ? fileURLToPath(input) : input);
    const allowedExtensions = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);
    if (!allowedExtensions.has(path.extname(resolved).toLowerCase())) throw Error('Only known video file types can be opened from this action');
    const stat = await fs.stat(resolved).catch(() => null);
    if (!stat?.isFile()) throw Error('Video file does not exist');
    shell.showItemInFolder(resolved);
    return {ok: true};
  });

  // ── Publishing IPC Handlers ────────────────────────────────────────────────
  registerIpcHandler('publish:get-settings', async () => {
    const {getPublishingSettings} = await import('./publisher');
    return getPublishingSettings();
  });

  registerIpcHandler('publish:save-settings', async (_e, settings) => {
    const {savePublishingSettings} = await import('./publisher');
    return savePublishingSettings(settings);
  });

  registerIpcHandler('publish:get-tokens', async () => {
    const {getPlatformTokens} = await import('./publisher');
    const yt = await getPlatformTokens('youtube');
    const ig = await getPlatformTokens('instagram');
    const tt = await getPlatformTokens('tiktok');
    return {
      youtube: {connected: Boolean(yt?.accessToken && (yt.expiresAt > Date.now() || yt.refreshToken)), expiresAt: yt?.expiresAt},
      instagram: {connected: Boolean(ig?.accessToken && ig.expiresAt > Date.now()), igUserId: ig?.igUserId, expiresAt: ig?.expiresAt},
      tiktok: {connected: Boolean(tt?.accessToken && (tt.expiresAt > Date.now() || tt.refreshToken)), expiresAt: tt?.expiresAt}
    };
  });

  registerIpcHandler('publish:get-app-config-status', async () => {
    const {getPlatformAppConfigStatus} = await import('./publisher');
    return getPlatformAppConfigStatus();
  });

  registerIpcHandler('publish:save-app-config', async (_e, {platform, config}) => {
    const {savePlatformAppConfig, getPlatformAppConfigStatus} = await import('./publisher');
    if (!['youtube', 'instagram', 'tiktok'].includes(platform)) throw Error('Unsupported publishing platform');
    await savePlatformAppConfig(platform, config);
    return {ok: true, status: await getPlatformAppConfigStatus()};
  });

  registerIpcHandler('publish:connect', async (_e, {platform}) => {
    const {connectPlatform} = await import('./publisher');
    if (!['youtube', 'instagram', 'tiktok'].includes(platform)) throw Error('Unsupported publishing platform');
    return connectPlatform(platform);
  });

  registerIpcHandler('publish:list-queue', async () => {
    const {defaultPublishQueue} = await import('./publisher');
    return defaultPublishQueue.list();
  });

  registerIpcHandler('publish:honest-requirements', async () => {
    const {OFFICIAL_PLATFORM_REQUIREMENTS} = await import('./publisher');
    return OFFICIAL_PLATFORM_REQUIREMENTS;
  });

  registerIpcHandler('publish:generate-metadata', async (_e, {brief, platform, language}) => {
    const {generatePlatformMetadata} = await import('./publisher');
    return generatePlatformMetadata(brief, platform, language);
  });

  // ── System Performance IPC Handlers ───────────────────────────────────────
  registerIpcHandler('system:performance', async () => {
    const {getLiveSystemPerformance} = await import('./system-info');
    return getLiveSystemPerformance();
  });

  // ── Smart Notifications IPC Handlers ──────────────────────────────────────
  registerIpcHandler('notifications:list', async (_e, filter) => {
    const {defaultNotificationManager} = await import('./notifications');
    return defaultNotificationManager.list(filter);
  });

  registerIpcHandler('notifications:add', async (_e, {source, sender, title, body, metadata}) => {
    const {defaultNotificationManager} = await import('./notifications');
    const item = await defaultNotificationManager.addNotification(source, sender, title, body, metadata);
    const win = BrowserWindow.getAllWindows()[0];
    if (win && !win.isDestroyed()) {
      win.webContents.send('notifications:new', item);
    }
    return item;
  });

  registerIpcHandler('notifications:dismiss', async (_e, {id}) => {
    const {defaultNotificationManager} = await import('./notifications');
    return defaultNotificationManager.dismiss(id);
  });

  registerIpcHandler('notifications:mark-read', async (_e, {id}) => {
    const {defaultNotificationManager} = await import('./notifications');
    return defaultNotificationManager.markRead(id);
  });

  registerIpcHandler('notifications:mark-all-read', async () => {
    const {defaultNotificationManager} = await import('./notifications');
    await defaultNotificationManager.markAllRead();
    return {ok: true};
  });

  registerIpcHandler('notifications:get-dnd', async () => {
    const {defaultNotificationManager} = await import('./notifications');
    return defaultNotificationManager.getDnd();
  });

  registerIpcHandler('notifications:set-dnd', async (_e, {enabled}) => {
    const {defaultNotificationManager} = await import('./notifications');
    return defaultNotificationManager.setDnd(enabled);
  });

  registerIpcHandler('notifications:digest', async () => {
    const {defaultNotificationManager} = await import('./notifications');
    return defaultNotificationManager.generateSpokenDigest();
  });

  registerIpcHandler('window:showAndFocus', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      win.setAlwaysOnTop(true);
      setTimeout(() => {
        if (!win.isDestroyed()) win.setAlwaysOnTop(false);
      }, 500);
      return {ok: true};
    }
    return {ok: false};
  });

  registerIpcHandler('window:maximize', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.maximize();
      win.show();
      win.focus();
      return {ok: true};
    }
    return {ok: false};
  });

  registerIpcHandler('window:minimize', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      win.minimize();
      return {ok: true};
    }
    return {ok: false};
  });

  // Windows Application Lifecycle & Tray IPC Handlers
  registerIpcHandler('lifecycle:get-settings', () => ({
    backgroundMode,
    micEnabled,
    startWithWindows: app.getLoginItemSettings().openAtLogin,
    currentStatus: currentVoiceStatus
  }));

  registerIpcHandler('lifecycle:set-background-mode', (_e, {enabled}: {enabled: boolean}) => {
    backgroundMode = Boolean(enabled);
    void saveLifecycleSettings();
    updateTrayMenu();
    return {ok: true, backgroundMode};
  });

  registerIpcHandler('lifecycle:set-mic-enabled', (_e, {enabled}: {enabled: boolean}) => {
    micEnabled = Boolean(enabled);
    void saveLifecycleSettings();
    updateTrayMenu();
    BrowserWindow.getAllWindows().forEach(w => {
      if (!w.isDestroyed()) w.webContents.send('lifecycle:mic-toggled', {enabled: micEnabled});
    });
    return {ok: true, micEnabled};
  });

  registerIpcHandler('lifecycle:set-autolaunch', (_e, {enabled}: {enabled: boolean}) => {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args: ['--hidden']
    });
    updateTrayMenu();
    return {ok: true, startWithWindows: app.getLoginItemSettings().openAtLogin};
  });

  registerIpcHandler('lifecycle:update-status', (_e, {status}: {status: string}) => {
    if (typeof status === 'string' && status.length < 50) {
      currentVoiceStatus = status;
      updateTrayMenu();
    }
    return {ok: true};
  });

  registerIpcHandler('lifecycle:quit', () => {
    isQuitting = true;
    app.quit();
    return {ok: true};
  });

  // Power Monitor: Windows Sleep and Wake Handlers
  powerMonitor.on('suspend', () => {
    void diagnosticLog('power', 'System suspending; pausing audio capture and wake detection');
    BrowserWindow.getAllWindows().forEach(w => {
      if (!w.isDestroyed()) w.webContents.send('power:suspend');
    });
  });

  powerMonitor.on('resume', () => {
    void diagnosticLog('power', 'System resumed; reinitializing wake detector safely');
    BrowserWindow.getAllWindows().forEach(w => {
      if (!w.isDestroyed()) w.webContents.send('power:resume');
    });
  });

  // Priority 8: Register Global Push-to-Talk shortcut across Windows
  try {
    const registeredAltM = globalShortcut.register('Alt+M', () => {
      BrowserWindow.getAllWindows().forEach(w => {
        if (!w.isDestroyed()) {
          if (w.isMinimized()) w.restore();
          w.show();
          w.focus();
          w.webContents.send('irfan:global-ptt');
        }
      });
    });
    const registeredCtrlSpace = globalShortcut.register('CommandOrControl+Space', () => {
      BrowserWindow.getAllWindows().forEach(w => {
        if (!w.isDestroyed()) {
          if (w.isMinimized()) w.restore();
          w.show();
          w.focus();
          w.webContents.send('irfan:global-ptt');
        }
      });
    });
    console.log('[JARVIS] Global Push-to-Talk shortcuts registered:', {altM: registeredAltM, ctrlSpace: registeredCtrlSpace});
  } catch (err) {
    console.warn('[JARVIS] Global shortcut registration error:', err);
  }

  // Second-instance: restore and focus window when user attempts to launch second copy
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
    }
  });

  // Initialize System Tray and Load Settings
  void loadLifecycleSettings().then(() => {
    try {
      tray = new Tray(getTrayIcon());
      tray.on('click', () => {
        const win = BrowserWindow.getAllWindows()[0];
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          if (!win.isVisible()) win.show();
          win.focus();
          updateTrayMenu();
        } else {
          createWindow();
        }
      });
      tray.on('double-click', () => {
        const win = BrowserWindow.getAllWindows()[0];
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          if (!win.isVisible()) win.show();
          win.focus();
          updateTrayMenu();
        }
      });
      updateTrayMenu();
    } catch (e) {
      console.warn('[JARVIS] System tray initialization error:', e);
    }
  });

  attachLocalAgent();
  attachWhatsApp();
  createWindow();

  // ── Scheduler: Poll worker for due tasks every 60 seconds ──────────────────
  // The desktop app is the execution target for tasks with execution_target 'any' or 'pc'.
  // When a task is due, we claim it (idempotent) then dispatch it to the renderer
  // via IPC, which executes the action using the local-tools IPC handlers.
  void startSchedulerPoller(credentialsFile);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  wakeStopRequested = true; if (wakeRestartTimer) { clearTimeout(wakeRestartTimer); wakeRestartTimer = null; }
  if (wakeEngine && !wakeEngine.killed) { try { wakeEngine.stdin.write(JSON.stringify({command: 'stop'}) + '\n'); } catch {} wakeEngine.kill(); wakeEngine = null; }
  void getBrowserService().close();
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
    tray = null;
  }
});

app.on('window-all-closed', () => {
  if (!backgroundMode || isQuitting) {
    if (process.platform !== 'darwin') app.quit();
  }
});