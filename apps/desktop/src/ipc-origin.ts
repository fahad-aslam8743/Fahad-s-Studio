/** Allow IPC only from the bundled JARVIS renderer or the explicit local dev server. */
export function isTrustedRendererUrl(rawUrl: string, dev = false): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === 'irfan:' && url.hostname === 'studio') return true;
    if (!dev || url.protocol !== 'http:') return false;
    return (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
      (url.port === '3000' || url.port === '3001');
  } catch {
    return false;
  }
}
