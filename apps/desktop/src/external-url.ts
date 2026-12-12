const ALLOWED_HOSTS = new Set([
  'accounts.google.com',
  'console.cloud.google.com',
  'www.youtube.com',
  'youtu.be',
  'fal.media',
  'www.facebook.com',
  'developers.facebook.com',
  'www.instagram.com',
  'developers.tiktok.com',
  'www.tiktok.com',
  'open.tiktokapis.com'
]);

export function getAllowedExternalUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    const hostAllowed = ALLOWED_HOSTS.has(url.hostname) || (url.hostname.endsWith('.fal.media') && url.hostname.length > '.fal.media'.length);
    return hostAllowed ? url.toString() : null;
  } catch {
    return null;
  }
}
