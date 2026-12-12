import {ipcMain, type WebContents, type WebFrameMain} from 'electron';
import {isTrustedRendererUrl} from './ipc-origin';

type SenderEvent = {sender: WebContents; senderFrame: WebFrameMain | null};
type Handler = (event: any, ...args: any[]) => any;

export function assertTrustedIpcSender(event: SenderEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame ||
      !isTrustedRendererUrl(frame.url, process.env.IRFAN_DEV === '1')) {
    throw new Error('Blocked IPC request from an untrusted renderer frame');
  }
}

export function registerIpcHandler(channel: string, handler: Handler): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedIpcSender(event);
    return handler(event, ...args);
  });
}
