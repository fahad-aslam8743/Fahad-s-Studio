import {contextBridge, ipcRenderer} from 'electron';

const api = Object.freeze({
  platform: process.platform,
  version: '0.2.0',
  whatsappStatus: () => ipcRenderer.invoke('whatsapp:status'),
  whatsappConnect: () => ipcRenderer.invoke('whatsapp:connect'),
  whatsappDisconnect: () => ipcRenderer.invoke('whatsapp:disconnect'),
  whatsappReconnect: () => ipcRenderer.invoke('whatsapp:reconnect'),
  whatsappLogout: () => ipcRenderer.invoke('whatsapp:logout'),
  whatsappChats: () => ipcRenderer.invoke('whatsapp:chats'),
  whatsappMessages: (chatId: string, limit = 20) => ipcRenderer.invoke('whatsapp:messages', {chatId, limit}),
  whatsappPrepare: (to: string, body: string, quotedMessageId?: string) => ipcRenderer.invoke('whatsapp:prepare', {to, body, quotedMessageId}),
  whatsappDecide: (id: string, approved: boolean) => ipcRenderer.invoke('whatsapp:decide', {id, approved}),
  whatsappOnEvent: (handler: (event: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => handler(payload);
    ipcRenderer.on('whatsapp:event', listener);
    return () => ipcRenderer.removeListener('whatsapp:event', listener);
  },
  listTools: () => ipcRenderer.invoke('local:list-tools'),
  checkUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  onUpdateStatus: (handler: (info: unknown) => void) => {
    const callback = (_event: Electron.IpcRendererEvent, info: unknown) => handler(info);
    ipcRenderer.on('updates:status', callback);
    return () => ipcRenderer.removeListener('updates:status', callback);
  },
  listPolicies: () => ipcRenderer.invoke('local:policies'),
  setPolicy: (name: string, risk: string) => ipcRenderer.invoke('local:set-policy', {name, risk}),
  propose: (name: string, args: unknown) => ipcRenderer.invoke('local:propose', {name, args}),
  proposeLive: (grant: string, name: string, args: unknown) => ipcRenderer.invoke('local:propose-live', {grant, name, args}),
  grantLiveControl: () => ipcRenderer.invoke('live:grant'),
  revokeLiveControl: () => ipcRenderer.invoke('live:revoke'),
  decide: (id: string, approved: boolean) => ipcRenderer.invoke('local:decide', {id, approved}),
  videoPropose: (kind: string, plan?: unknown) => ipcRenderer.invoke('video:propose', {kind, plan}),
  videoDecide: (id: string, approved: boolean) => ipcRenderer.invoke('video:decide', {id, approved}),
  videoProbe: (filePath: string) => ipcRenderer.invoke('video:probe', {filePath}),
  videoProxy: (inputPath: string, outputPath: string, targetHeight?: number) => ipcRenderer.invoke('video:proxy', {inputPath, outputPath, targetHeight}),
  videoDiagnostics: () => ipcRenderer.invoke('video:diagnostics'),
  videoHardwareEncoders: () => ipcRenderer.invoke('video:hardware-encoders'),
  videoHonestLimitations: () => ipcRenderer.invoke('video:honest-limitations'),
  videoAutoDraft: (options: unknown) => ipcRenderer.invoke('video:auto-draft', options),
  videoRenderPreview: (timeline: unknown) => ipcRenderer.invoke('video:render-preview', {timeline}),
  videoRenderTimeline: (timeline: unknown) => ipcRenderer.invoke('video:render-timeline', {timeline}),
  videoProject: (action: string, payload?: unknown) => ipcRenderer.invoke('video:project', {action, payload}),
  publishGetSettings: () => ipcRenderer.invoke('publish:get-settings'),
  publishSaveSettings: (settings: unknown) => ipcRenderer.invoke('publish:save-settings', settings),
  publishGetTokens: () => ipcRenderer.invoke('publish:get-tokens'),
  publishGetAppConfigStatus: () => ipcRenderer.invoke('publish:get-app-config-status'),
  publishSaveAppConfig: (platform: string, config: unknown) => ipcRenderer.invoke('publish:save-app-config', {platform, config}),
  publishConnect: (platform: string) => ipcRenderer.invoke('publish:connect', {platform}),
  publishListQueue: () => ipcRenderer.invoke('publish:list-queue'),
  publishHonestRequirements: () => ipcRenderer.invoke('publish:honest-requirements'),
  publishGenerateMetadata: (brief: unknown, platform: string, language?: string) => ipcRenderer.invoke('publish:generate-metadata', {brief, platform, language}),
  systemPerformance: () => ipcRenderer.invoke('system:performance'),
  onPerformanceUpdate: (handler: (stats: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, stats: unknown) => handler(stats);
    ipcRenderer.on('system:performance-update', listener);
    return () => ipcRenderer.removeListener('system:performance-update', listener);
  },
  notificationsList: (filter?: unknown) => ipcRenderer.invoke('notifications:list', filter),
  notificationsAdd: (source: string, sender: string, title: string, body: string, metadata?: unknown) =>
    ipcRenderer.invoke('notifications:add', {source, sender, title, body, metadata}),
  notificationsDismiss: (id: string) => ipcRenderer.invoke('notifications:dismiss', {id}),
  notificationsMarkRead: (id: string) => ipcRenderer.invoke('notifications:mark-read', {id}),
  notificationsMarkAllRead: () => ipcRenderer.invoke('notifications:mark-all-read'),
  notificationsGetDnd: () => ipcRenderer.invoke('notifications:get-dnd'),
  notificationsSetDnd: (enabled: boolean) => ipcRenderer.invoke('notifications:set-dnd', {enabled}),
  notificationsDigest: () => ipcRenderer.invoke('notifications:digest'),
  onNotificationNew: (handler: (item: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, item: unknown) => handler(item);
    ipcRenderer.on('notifications:new', listener);
    return () => ipcRenderer.removeListener('notifications:new', listener);
  },
  openExternal: (url: string) => ipcRenderer.invoke('external:open', url),
  openLocalVideo: (filePath: string) => ipcRenderer.invoke('media:open-local-video', filePath),
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  desktopDiagnostics: () => ipcRenderer.invoke('diagnostics:desktop'),
  exportDiagnosticsBundle: () => ipcRenderer.invoke('diagnostics:export-bundle'),
  saveSettings: (apiUrl: string, token: string) => ipcRenderer.invoke('settings:save', {apiUrl, token}),
  onVideoProgress: (handler: (detail: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, detail: unknown) => handler(detail);
    ipcRenderer.on('video:progress', listener);
    return () => ipcRenderer.removeListener('video:progress', listener);
  },
  wakeStart: (options?: {threshold?: number}) => ipcRenderer.invoke('wake:start', options),
  wakePause: () => ipcRenderer.invoke('wake:pause'),
  wakeResume: () => ipcRenderer.invoke('wake:resume'),
  wakeSetThreshold: (threshold: number) => ipcRenderer.invoke('wake:set-threshold', threshold),
  wakeStop: () => ipcRenderer.invoke('wake:stop'),
  wakeStatus: () => ipcRenderer.invoke('wake:status'),
  wakeInstall: () => ipcRenderer.invoke('wake:install'),
  onWakeEvent: (handler: (event: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => handler(payload);
    ipcRenderer.on('wake:event', listener);
    return () => ipcRenderer.removeListener('wake:event', listener);
  },
  onLiveEmergencyStop: (handler: () => void) => {
    const listener = () => handler();
    ipcRenderer.on('live:emergency-stop', listener);
    return () => ipcRenderer.removeListener('live:emergency-stop', listener);
  },
  onLiveDisplaySelected: (handler: (display: {displayId: string; x: number; y: number; scaleFactor: number; widthDip: number; heightDip: number}) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: {displayId: string; x: number; y: number; scaleFactor: number; widthDip: number; heightDip: number}) => handler(payload);
    ipcRenderer.on('live:display-selected', listener);
    return () => ipcRenderer.removeListener('live:display-selected', listener);
  },
  onGlobalPtt: (handler: () => void) => {
    const listener = () => handler();
    ipcRenderer.on('jarvis:global-ptt', listener);
    ipcRenderer.on('irfan:global-ptt', listener);
    return () => {
      ipcRenderer.removeListener('jarvis:global-ptt', listener);
      ipcRenderer.removeListener('irfan:global-ptt', listener);
    };
  },
  showAndFocus: () => ipcRenderer.invoke('window:showAndFocus'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  lifecycleGetSettings: () => ipcRenderer.invoke('lifecycle:get-settings'),
  lifecycleSetBackgroundMode: (enabled: boolean) => ipcRenderer.invoke('lifecycle:set-background-mode', {enabled}),
  lifecycleSetMicEnabled: (enabled: boolean) => ipcRenderer.invoke('lifecycle:set-mic-enabled', {enabled}),
  lifecycleSetAutoLaunch: (enabled: boolean) => ipcRenderer.invoke('lifecycle:set-autolaunch', {enabled}),
  lifecycleUpdateStatus: (status: string) => ipcRenderer.invoke('lifecycle:update-status', {status}),
  lifecycleQuit: () => ipcRenderer.invoke('lifecycle:quit'),
  onPowerSuspend: (handler: () => void) => {
    const listener = () => handler();
    ipcRenderer.on('power:suspend', listener);
    return () => ipcRenderer.removeListener('power:suspend', listener);
  },
  onPowerResume: (handler: () => void) => {
    const listener = () => handler();
    ipcRenderer.on('power:resume', listener);
    return () => ipcRenderer.removeListener('power:resume', listener);
  },
  onMicToggled: (handler: (data: {enabled: boolean}) => void) => {
    const listener = (_e: any, d: any) => handler(d);
    ipcRenderer.on('lifecycle:mic-toggled', listener);
    return () => ipcRenderer.removeListener('lifecycle:mic-toggled', listener);
  },
  onSchedulerReminder: (handler: (task: unknown) => void) => {
    const listener = (_e: any, data: any) => handler(data?.task);
    ipcRenderer.on('scheduler:reminder', listener);
    return () => ipcRenderer.removeListener('scheduler:reminder', listener);
  },
  onSchedulerAction: (handler: (data: {task: unknown; executionId: string}) => void) => {
    const listener = (_e: any, data: any) => handler(data);
    ipcRenderer.on('scheduler:execute-action', listener);
    return () => ipcRenderer.removeListener('scheduler:execute-action', listener);
  },
  reportSchedulerResult: (taskId: string, executionId: string, success: boolean, outcome?: string, error?: string) => {
    ipcRenderer.send('scheduler:execute-result:' + taskId, {taskId, executionId, success, outcome, error});
  }
});

contextBridge.exposeInMainWorld('jarvis', api);
contextBridge.exposeInMainWorld('irfan', api);
