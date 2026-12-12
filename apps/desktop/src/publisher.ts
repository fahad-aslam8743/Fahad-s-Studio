import {createHash, randomBytes} from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {app, safeStorage, shell} from 'electron';
import {z} from 'zod';

export type Platform = 'youtube' | 'instagram' | 'tiktok';
export type QueueStatus = 'Scheduled' | 'Rendering' | 'Ready' | 'Uploading' | 'Published' | 'Failed';

// ── Official Platform Requirements & Limitations ─────────────────────────────
export const OFFICIAL_PLATFORM_REQUIREMENTS = Object.freeze({
  youtube: {
    platform: 'YouTube Data API v3 (videos.insert)',
    apiEndpoint: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable',
    oauthScopes: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube'],
    quotaCostPerUpload: 1600, // Out of default 10,000 units/day free tier
    maxUploadsPerDay: 6, // 10,000 / 1600 = ~6 uploads before quota exhaustion
    unverifiedAppPolicy: 'Uploads from unverified Google Cloud projects (in Testing or External status prior to completing YouTube API Compliance Audit) are automatically forced to PRIVATE status. Only test users registered in the developer console can view them or authenticate.',
    aiContentDisclosure: 'YouTube requires self-declaration of altered or synthetic media (selfDeclaredMadeForKids flag and synthetic media disclosure in Studio).',
    resumableProtocol: 'Google Resumable Media Upload protocol using initial metadata POST and subsequent binary chunked PUT requests with Content-Range headers.'
  },
  instagram: {
    platform: 'Instagram Graph API (Reels Publishing)',
    apiEndpoint: 'https://graph.facebook.com/v22.0/{ig-user-id}/media',
    accountTypeRequirement: 'Must be an Instagram Business or Creator account linked to a verified Facebook Page. Personal Instagram accounts CANNOT publish via API.',
    oauthScopes: ['instagram_basic', 'instagram_content_publish', 'pages_show_list', 'pages_read_engagement'],
    publicUrlRequirement: 'The video MUST be hosted at a publicly accessible HTTPS URL. Meta downloads the video asynchronously from this URL.',
    publicUrlStrategy: 'JARVIS requests a one-time upload URL from the authenticated Worker for the private jarvis-temp-reels Supabase Storage bucket, uploads the rendered video directly to storage, obtains a one-hour signed read URL, submits it to the Reels container, and deletes the temporary object after the publish attempt. The Worker alone holds the Supabase service-role key.',
    containerFlow: 'Two-step async publishing: (1) POST /{ig-user-id}/media with media_type=REELS -> returns container ID. (2) Poll GET /{container-id}?fields=status_code until FINISHED. (3) POST /{ig-user-id}/media_publish with creation_id -> returns published media ID.',
    unverifiedAppPolicy: 'In Development mode, only admins and testers added to the Meta Developer App can publish. Publishing to public feeds requires Meta App Review and Business Verification.'
  },
  tiktok: {
    platform: 'TikTok Content Posting API (v2)',
    apiEndpoint: 'https://open.tiktokapis.com/v2/post/publish/video/init/',
    developerAppRequirement: 'Requires a TikTok for Developers registered application with the Content Posting API product enabled.',
    oauthScopes: ['user.info.basic', 'video.publish', 'video.upload'],
    unverifiedAppPolicy: 'Unaudited applications in development tier are restricted to privacy_level: SELF_ONLY (Private to creator). Public or Friends-only distribution is blocked until the app passes TikTok Developer Review.',
    aiContentDisclosure: 'TikTok mandates explicit AI-generated content (AIGC) labeling via the parameter `is_aigc: true`. Violations risk video removal or account restriction.',
    resumableProtocol: 'Two-step chunked upload: (1) POST /v2/post/publish/video/init/ with video size and chunk count. (2) PUT chunks to the returned upload_url. (3) Poll POST /v2/post/publish/status/fetch/.'
  }
});

// ── Schemas ──────────────────────────────────────────────────────────────────
export const publishMetadataSchema = z.object({
  title: z.string().min(1).max(100),
  description: z.string().max(5000).default(''),
  tags: z.array(z.string()).default([]),
  hashtags: z.array(z.string()).default([]),
  language: z.string().default('en'),
  privacy: z.enum(['public', 'unlisted', 'private', 'self_only']).default('private'),
  isAigc: z.boolean().default(true),
  coverImage: z.string().optional()
});

export const publishTaskConfigSchema = z.object({
  platform: z.enum(['youtube', 'instagram', 'tiktok']),
  videoPath: z.string().min(1),
  metadata: publishMetadataSchema,
  idempotencyKey: z.string().min(1),
  preApproved: z.boolean().default(false),
  contentHash: z.string().length(64).optional(),
  scheduledTime: z.string().optional()
});

export type PublishMetadata = z.infer<typeof publishMetadataSchema>;
export type PublishTaskConfig = z.infer<typeof publishTaskConfigSchema>;

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  tokenType?: string;
  scope?: string;
  igUserId?: string; // For Instagram Graph API
}

export interface PublishResult {
  success: boolean;
  platform: Platform;
  remoteMediaId: string | null;
  remoteUrl: string | null;
  privacy: string;
  realPlatformStatus?: any;
  error?: string | null;
  realPlatformError?: string | null;
  notice?: string;
}

export interface QueueItem {
  id: string;
  taskId: string;
  platform: Platform;
  videoPath: string;
  metadata: PublishMetadata;
  status: QueueStatus;
  progressPercent: number;
  scheduledTime: string;
  createdAt: string;
  updatedAt: string;
  idempotencyKey: string;
  remoteMediaId?: string;
  remoteUrl?: string;
  error?: string;
}

// ── Hash & Content Freezing for Publishing ────────────────────────────────────
export function hashPublishContent(platform: Platform, videoPath: string, title: string): string {
  const norm = `publish:${platform.toLowerCase().trim()}:${videoPath.trim()}:${title.trim()}`;
  return createHash('sha256').update(norm).digest('hex');
}

// ── Secure Token & Settings Storage via safeStorage ──────────────────────────
const tokenFilePath = () => path.join(app.getPath('userData'), 'publisher-tokens.json');
const settingsFilePath = () => path.join(app.getPath('userData'), 'publisher-settings.json');
const queueFilePath = () => path.join(app.getPath('userData'), 'publish-queue.json');
const secureStorageAvailable = () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');

export interface PublishingSettings {
  reviewBeforePublish: Record<Platform, boolean>;
  fullyAutomatic: Record<Platform, boolean>;
  privacyDefaults: Record<Platform, 'private' | 'unlisted' | 'public'>;
}

export const defaultPublishingSettings: PublishingSettings = {
  reviewBeforePublish: {youtube: true, instagram: true, tiktok: true},
  fullyAutomatic: {youtube: false, instagram: false, tiktok: false},
  privacyDefaults: {youtube: 'private', instagram: 'private', tiktok: 'private'}
};

export async function getPublishingSettings(): Promise<PublishingSettings> {
  try {
    const raw = await fs.readFile(settingsFilePath(), 'utf8');
    return {...defaultPublishingSettings, ...JSON.parse(raw)};
  } catch {
    return defaultPublishingSettings;
  }
}

export async function savePublishingSettings(settings: Partial<PublishingSettings>): Promise<PublishingSettings> {
  const current = await getPublishingSettings();
  const updated: PublishingSettings = {
    reviewBeforePublish: {...current.reviewBeforePublish, ...settings.reviewBeforePublish},
    fullyAutomatic: {...current.fullyAutomatic, ...settings.fullyAutomatic},
    privacyDefaults: {...current.privacyDefaults, ...settings.privacyDefaults}
  };
  await fs.mkdir(path.dirname(settingsFilePath()), {recursive: true});
  await fs.writeFile(settingsFilePath(), JSON.stringify(updated, null, 2), {mode: 0o600});
  return updated;
}

export async function getPlatformTokens(platform: Platform): Promise<OAuthTokens | null> {
  if (!secureStorageAvailable()) {
    return null;
  }
  try {
    const bytes = await fs.readFile(tokenFilePath());
    const decrypted = safeStorage.decryptString(bytes);
    const map = JSON.parse(decrypted);
    return map[platform] || null;
  } catch {
    return null;
  }
}

export async function savePlatformTokens(platform: Platform, tokens: OAuthTokens): Promise<void> {
  if (!secureStorageAvailable()) {
    throw new Error('OS-level secure credential storage (safeStorage) is unavailable on this system');
  }
  let map: Record<string, OAuthTokens> = {};
  try {
    const bytes = await fs.readFile(tokenFilePath());
    map = JSON.parse(safeStorage.decryptString(bytes));
  } catch {}

  map[platform] = tokens;
  const encrypted = safeStorage.encryptString(JSON.stringify(map));
  await fs.mkdir(path.dirname(tokenFilePath()), {recursive: true});
  await fs.writeFile(tokenFilePath(), encrypted, {mode: 0o600});
}


export interface PlatformAppConfig {
  clientId: string;
  clientSecret?: string;
}

const appConfigPath = () => path.join(app.getPath('userData'), 'publisher-app-config.enc');

async function readPlatformAppConfigs(): Promise<Partial<Record<Platform, PlatformAppConfig>>> {
  if (!secureStorageAvailable()) return {};
  try {
    const encrypted = await fs.readFile(appConfigPath());
    const value = JSON.parse(safeStorage.decryptString(encrypted));
    return value && typeof value === 'object' ? value : {};
  } catch { return {}; }
}

export async function savePlatformAppConfig(platform: Platform, config: PlatformAppConfig): Promise<void> {
  if (!['youtube', 'instagram', 'tiktok'].includes(platform)) throw new Error('Unsupported publishing platform');
  if (!secureStorageAvailable()) throw new Error('OS-level secure credential storage is unavailable');
  const clientId = String(config?.clientId || '').trim();
  const clientSecret = String(config?.clientSecret || '').trim();
  if (clientId.length < 5 || clientId.length > 300) throw new Error('A valid platform App ID / Client ID is required');
  if (clientSecret.length > 500 || (clientSecret && clientSecret.length < 8)) throw new Error('Client Secret must contain 8–500 characters');
  const all = await readPlatformAppConfigs();
  const existing = all[platform];
  if (platform !== 'youtube' && !clientSecret && !existing?.clientSecret) {
    throw new Error('This platform requires its developer App Secret / Client Secret');
  }
  all[platform] = {clientId, ...(clientSecret ? {clientSecret} : existing?.clientSecret ? {clientSecret: existing.clientSecret} : {})};
  await fs.mkdir(path.dirname(appConfigPath()), {recursive: true});
  await fs.writeFile(appConfigPath(), safeStorage.encryptString(JSON.stringify(all)), {mode: 0o600});
}

export async function getPlatformAppConfigStatus(): Promise<Record<Platform, {configured: boolean; hasClientSecret: boolean}>> {
  const all = await readPlatformAppConfigs();
  return Object.fromEntries((['youtube', 'instagram', 'tiktok'] as Platform[]).map(platform => [platform, {
    configured: Boolean(all[platform]?.clientId),
    hasClientSecret: Boolean(all[platform]?.clientSecret)
  }])) as Record<Platform, {configured: boolean; hasClientSecret: boolean}>;
}

async function providerJson(response: Response, provider: string): Promise<any> {
  const raw = await response.text();
  let value: any = {};
  try { value = raw ? JSON.parse(raw) : {}; } catch { throw new Error(`${provider} returned an unreadable response (HTTP ${response.status})`); }
  if (!response.ok) {
    const message = String(value?.error_description || value?.error?.message || value?.message || value?.error || '').replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9._-]{20,}\b/g, '[redacted-token]').replace(/(access_token|refresh_token|client_secret|api_key)=([^&\s]+)/gi, '$1=[redacted]').replace(/[\r\n\t]/g, ' ').slice(0, 180);
    throw new Error(`${provider} OAuth failed (HTTP ${response.status})${message ? `: ${message}` : ''}`);
  }
  return value;
}

async function exchangeForm(url: string, form: URLSearchParams, provider: string): Promise<any> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json'},
    body: form,
    signal: AbortSignal.timeout(20000)
  });
  return providerJson(response, provider);
}

// ── OAuth with PKCE in System Browser ────────────────────────────────────────
export function generatePkcePair(): {verifier: string; challenge: string} {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return {verifier, challenge};
}

export async function startPlatformOAuth(
  clientId: string,
  authEndpoint: string,
  scopes: string[],
  options: {clientIdParam?: string; extraParams?: Record<string, string>; pkce?: boolean} = {}
): Promise<{code: string; verifier: string; redirectUri: string}> {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(24).toString('hex');

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (u.pathname !== '/callback') {
        res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
        res.end('Not found');
        return;
      }
      const returnedState = u.searchParams.get('state');
      const code = u.searchParams.get('code');
      const error = u.searchParams.get('error');
      if (returnedState !== state) {
        res.writeHead(400, {'Content-Type': 'text/plain; charset=utf-8'});
        res.end('Authorization state validation failed. Return to JARVIS.');
        return;
      }
      if (error || !code) {
        res.writeHead(400, {'Content-Type': 'text/plain; charset=utf-8'});
        res.end('Authorization was not completed. Return to JARVIS.');
        cleanup();
        reject(new Error(`OAuth authorization was not completed${error ? ` (${String(error).slice(0, 80)})` : ''}`));
        return;
      }
      res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end('<!doctype html><html><body style="font-family:system-ui;background:#08111f;color:#e5f4ff;text-align:center;padding:48px"><h2>JARVIS connected</h2><p>You can close this window and return to JARVIS.</p></body></html>');
      cleanup();
      resolve({code, verifier, redirectUri});
    });

    let redirectUri = '';
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      if (server.listening) server.close();
    };
    server.on('error', error => {
      cleanup();
      reject(new Error(`Could not start the local OAuth callback listener: ${error.message.slice(0, 120)}`));
    });
    server.listen(43821, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        cleanup();
        reject(new Error('Could not determine local OAuth callback address'));
        return;
      }
      redirectUri = `http://127.0.0.1:${address.port}/callback`;
      const params = new URLSearchParams({
        [options.clientIdParam || 'client_id']: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: scopes.join(options.clientIdParam === 'client_key' ? ',' : ' '),
        state
      });
      for (const [key, value] of Object.entries(options.extraParams || {})) {
        if (!['client_id', 'client_key', 'redirect_uri', 'response_type', 'scope', 'state', 'code_challenge', 'code_challenge_method'].includes(key)) params.set(key, value);
      }
      if (options.pkce !== false) {
        params.set('code_challenge', challenge);
        params.set('code_challenge_method', 'S256');
      }
      if (authEndpoint.includes('accounts.google.com')) {
        params.set('access_type', 'offline');
        params.set('prompt', 'consent');
      }
      timeout = setTimeout(() => {
        cleanup();
        reject(new Error('OAuth authorization timed out after 180 seconds'));
      }, 180000);
      void shell.openExternal(`${authEndpoint}?${params.toString()}`).catch(error => {
        cleanup();
        reject(new Error(`Could not open the system browser for OAuth: ${String(error?.message || error).slice(0, 120)}`));
      });
    });
  });
}

export async function connectPlatform(platform: Platform): Promise<{connected: true; platform: Platform; expiresAt: number; igUserId?: string}> {
  const configs = await readPlatformAppConfigs();
  const config = configs[platform];
  if (!config?.clientId) throw new Error(`Save the ${platform} developer App Client ID first`);
  if (platform !== 'youtube' && !config.clientSecret) throw new Error(`Save the ${platform} developer App Secret first`);

  let tokens: OAuthTokens;
  if (platform === 'youtube') {
    const auth = await startPlatformOAuth(config.clientId, 'https://accounts.google.com/o/oauth2/v2/auth', [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube'
    ], {pkce: true, extraParams: {include_granted_scopes: 'true'}});
    const form = new URLSearchParams({client_id: config.clientId, code: auth.code, code_verifier: auth.verifier, grant_type: 'authorization_code', redirect_uri: auth.redirectUri});
    if (config.clientSecret) form.set('client_secret', config.clientSecret);
    const data = await exchangeForm('https://oauth2.googleapis.com/token', form, 'Google');
    if (!data.access_token) throw new Error('Google OAuth did not return an access token');
    const old = await getPlatformTokens('youtube');
    tokens = {accessToken: data.access_token, refreshToken: data.refresh_token || old?.refreshToken, expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000, tokenType: data.token_type, scope: data.scope};
  } else if (platform === 'instagram') {
    const auth = await startPlatformOAuth(config.clientId, 'https://www.facebook.com/v22.0/dialog/oauth', [
      'instagram_basic', 'instagram_content_publish', 'pages_show_list', 'pages_read_engagement'
    ], {pkce: false, extraParams: {response_mode: 'query'}});
    const shortParams = new URLSearchParams({client_id: config.clientId, client_secret: config.clientSecret!, redirect_uri: auth.redirectUri, code: auth.code});
    const short = await providerJson(await fetch('https://graph.facebook.com/v22.0/oauth/access_token?' + shortParams.toString(), {signal: AbortSignal.timeout(20000)}), 'Meta');
    const longParams = new URLSearchParams({grant_type: 'fb_exchange_token', client_id: config.clientId, client_secret: config.clientSecret!, fb_exchange_token: short.access_token});
    const long = await providerJson(await fetch('https://graph.facebook.com/v22.0/oauth/access_token?' + longParams.toString(), {signal: AbortSignal.timeout(20000)}), 'Meta long-lived token exchange');
    const accessToken = long.access_token || short.access_token;
    const accounts = await providerJson(await fetch('https://graph.facebook.com/v22.0/me/accounts?fields=id,name,instagram_business_account{id,username}&access_token=' + encodeURIComponent(accessToken), {signal: AbortSignal.timeout(20000)}), 'Instagram account discovery');
    const linked = (accounts.data || []).find((page: any) => page.instagram_business_account?.id);
    if (!linked?.instagram_business_account?.id) throw new Error('No Instagram Business/Creator account linked to the authorized Facebook Page. Link one in Meta Business settings and reconnect.');
    tokens = {accessToken: linked.access_token || accessToken, expiresAt: Date.now() + Number(long.expires_in || short.expires_in || 5184000) * 1000, tokenType: 'bearer', scope: 'instagram_content_publish', igUserId: String(linked.instagram_business_account.id)};
  } else {
    const auth = await startPlatformOAuth(config.clientId, 'https://www.tiktok.com/v2/auth/authorize/', [
      'user.info.basic', 'video.publish', 'video.upload'
    ], {clientIdParam: 'client_key', pkce: true});
    const form = new URLSearchParams({client_key: config.clientId, client_secret: config.clientSecret!, code: auth.code, code_verifier: auth.verifier, grant_type: 'authorization_code', redirect_uri: auth.redirectUri});
    const response = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json'}, body: form, signal: AbortSignal.timeout(20000)});
    const payload = await providerJson(response, 'TikTok');
    const data = payload.data || payload;
    if (!data.access_token) throw new Error('TikTok OAuth did not return an access token');
    tokens = {accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: Date.now() + Number(data.expires_in || 86400) * 1000, tokenType: data.token_type, scope: data.scope};
  }

  await savePlatformTokens(platform, tokens);
  return {connected: true, platform, expiresAt: tokens.expiresAt, ...(tokens.igUserId ? {igUserId: tokens.igUserId} : {})};
}

export async function getUsablePlatformTokens(platform: Platform): Promise<OAuthTokens | null> {
  const tokens = await getPlatformTokens(platform);
  if (!tokens?.accessToken) return null;
  if (tokens.expiresAt > Date.now() + 120000) return tokens;
  if (!tokens.refreshToken) throw new Error(`${platform} authorization has expired. Reconnect this account in JARVIS.`);
  const configs = await readPlatformAppConfigs();
  const config = configs[platform];
  if (!config?.clientId) throw new Error(`${platform} OAuth Client ID is missing; reconnect this account.`);

  let refreshed: OAuthTokens;
  if (platform === 'youtube') {
    const form = new URLSearchParams({client_id: config.clientId, refresh_token: tokens.refreshToken, grant_type: 'refresh_token'});
    if (config.clientSecret) form.set('client_secret', config.clientSecret);
    const data = await exchangeForm('https://oauth2.googleapis.com/token', form, 'Google token refresh');
    if (!data.access_token) throw new Error('Google token refresh returned no access token; reconnect the account.');
    refreshed = {...tokens, accessToken: data.access_token, refreshToken: data.refresh_token || tokens.refreshToken, expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000};
  } else if (platform === 'tiktok') {
    if (!config.clientSecret) throw new Error('TikTok Client Secret is missing; reconnect this account.');
    const form = new URLSearchParams({client_key: config.clientId, client_secret: config.clientSecret, grant_type: 'refresh_token', refresh_token: tokens.refreshToken});
    const response = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json'}, body: form, signal: AbortSignal.timeout(20000)});
    const payload = await providerJson(response, 'TikTok token refresh');
    const data = payload.data || payload;
    if (!data.access_token) throw new Error('TikTok token refresh returned no access token; reconnect the account.');
    refreshed = {...tokens, accessToken: data.access_token, refreshToken: data.refresh_token || tokens.refreshToken, expiresAt: Date.now() + Number(data.expires_in || 86400) * 1000};
  } else {
    throw new Error('Meta long-lived access token requires account reconnection when it expires.');
  }
  await savePlatformTokens(platform, refreshed);
  return refreshed;
}

// ── Official YouTube Resumable Upload ─────────────────────────────────────────
export async function uploadToYouTube(
  tokens: OAuthTokens,
  videoPath: string,
  metadata: PublishMetadata,
  onProgress?: (percent: number) => void
): Promise<PublishResult> {
  const stats = await fs.stat(videoPath);
  const totalBytes = stats.size;
  if (!stats.isFile() || totalBytes <= 0 || totalBytes > 256 * 1024 * 1024) throw new Error('Select a non-empty local video file no larger than 256 MB before publishing');

  // 1. Initiate Resumable Upload Session
  const initUrl = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
  const initBody = {
    snippet: {
      title: metadata.title.slice(0, 100),
      description: metadata.description.slice(0, 5000),
      tags: metadata.tags,
      defaultLanguage: metadata.language
    },
    status: {
      // Unverified API projects are forced to private by Google
      privacyStatus: metadata.privacy === 'public' ? 'private' : metadata.privacy,
      selfDeclaredMadeForKids: false
    }
  };

  const initRes = await fetch(initUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokens.accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(totalBytes),
      'X-Upload-Content-Type': 'video/mp4'
    },
    body: JSON.stringify(initBody)
  });

  if (!initRes.ok) {
    let errBody = '';
    try { errBody = await initRes.text(); } catch {}
    const parsed = (() => { try { return JSON.parse(errBody); } catch { return null; } })();
    const errMsg = parsed?.error?.message || `YouTube API initiation failed (HTTP ${initRes.status})`;
    return {
      success: false,
      platform: 'youtube',
      remoteMediaId: null,
      remoteUrl: null,
      privacy: 'private',
      error: errMsg,
      realPlatformError: errBody || errMsg
    };
  }

  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) {
    return {
      success: false,
      platform: 'youtube',
      remoteMediaId: null,
      remoteUrl: null,
      privacy: 'private',
      error: 'Missing resumable upload URL header from YouTube API'
    };
  }

  // 2. Upload file in chunks (5MB chunk size for reliable transfer)
  const chunkSize = 5 * 1024 * 1024;
  let offset = 0;
  const fileBuffer = await fs.readFile(videoPath);

  while (offset < totalBytes) {
    const end = Math.min(offset + chunkSize, totalBytes);
    const chunk = fileBuffer.subarray(offset, end);

    const chunkRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Range': `bytes ${offset}-${end - 1}/${totalBytes}`,
        'Content-Type': 'video/mp4'
      },
      body: chunk
    });

    offset = end;
    const pct = Math.round((offset / totalBytes) * 100);
    onProgress?.(pct);

    if (chunkRes.status === 200 || chunkRes.status === 201) {
      const resultData = await chunkRes.json();
      return {
        success: true,
        platform: 'youtube',
        remoteMediaId: resultData.id,
        remoteUrl: `https://youtu.be/${resultData.id}`,
        privacy: resultData.status?.privacyStatus || 'private',
        notice: 'Uploaded successfully. Note: unverified developer API projects lock uploads to private status until audited by Google.',
        realPlatformStatus: resultData
      };
    }

    if (chunkRes.status !== 308) {
      const errTxt = await chunkRes.text();
      return {
        success: false,
        platform: 'youtube',
        remoteMediaId: null,
        remoteUrl: null,
        privacy: 'private',
        error: `YouTube chunk upload failed (HTTP ${chunkRes.status})`,
        realPlatformError: errTxt
      };
    }
  }

  return {
    success: false,
    platform: 'youtube',
    remoteMediaId: null,
    remoteUrl: null,
    privacy: 'private',
    error: 'Upload completed chunks without final video confirmation'
  };
}

// ── Official Instagram Graph API (Reels Publishing) ──────────────────────────
export async function uploadToInstagram(
  tokens: OAuthTokens,
  videoPath: string,
  metadata: PublishMetadata,
  workerConfig?: {apiUrl: string; token: string},
  onProgress?: (percent: number) => void
): Promise<PublishResult> {
  const igUserId = tokens.igUserId;
  if (!igUserId) {
    return {
      success: false,
      platform: 'instagram',
      remoteMediaId: null,
      remoteUrl: null,
      privacy: 'private',
      error: 'Instagram Business User ID (igUserId) not configured in OAuth tokens'
    };
  }

  onProgress?.(10);

  // 1. Ask the authenticated Worker for a one-time signed upload URL. The
  // Supabase service-role key remains exclusively on the Worker.
  if (!workerConfig?.apiUrl || !workerConfig?.token) throw new Error('Instagram publishing requires a saved authenticated JARVIS backend connection');
  const apiUrl = workerConfig.apiUrl.replace(/\/+$/, '');
  const authHeaders = {Authorization: `Bearer ${workerConfig.token}`, 'Content-Type': 'application/json'};
  const stats = await fs.stat(videoPath);
  if (!stats.isFile() || stats.size <= 0 || stats.size > 200 * 1024 * 1024) throw new Error('Instagram video must be a non-empty local MP4 no larger than 200 MB');
  const ticketRes = await fetch(`${apiUrl}/publish/instagram/upload-ticket`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({fileName: path.basename(videoPath)}),
    signal: AbortSignal.timeout(20000)
  });
  const ticket = await ticketRes.json().catch(() => ({}));
  if (!ticketRes.ok || typeof ticket.uploadUrl !== 'string' || typeof ticket.objectPath !== 'string') {
    throw new Error(`Could not prepare secure Instagram upload (HTTP ${ticketRes.status}): ${String(ticket.error || 'Worker did not return an upload ticket').slice(0, 180)}`);
  }
  const objectPath = ticket.objectPath;
  let publicVideoUrl = '';
  try {
    const fileBytes = await fs.readFile(videoPath);
    const uploadRes = await fetch(ticket.uploadUrl, {
      method: 'PUT', headers: {'Content-Type': 'video/mp4', 'x-upsert': 'false'}, body: fileBytes,
      signal: AbortSignal.timeout(180000)
    });
    if (!uploadRes.ok) throw new Error(`Temporary Instagram storage upload failed (HTTP ${uploadRes.status})`);
    const finishRes = await fetch(`${apiUrl}/publish/instagram/finish-upload`, {
      method: 'POST', headers: authHeaders, body: JSON.stringify({objectPath}),
      signal: AbortSignal.timeout(20000)
    });
    const finish = await finishRes.json().catch(() => ({}));
    if (!finishRes.ok || typeof finish.signedUrl !== 'string' || !/^https:\/\//i.test(finish.signedUrl)) {
      throw new Error(`Could not create Instagram media read URL (HTTP ${finishRes.status})`);
    }
    publicVideoUrl = finish.signedUrl;
  } catch (error) {
    await fetch(`${apiUrl}/publish/instagram/delete-temp`, {method: 'POST', headers: authHeaders, body: JSON.stringify({objectPath})}).catch(() => {});
    throw error;
  }

  onProgress?.(35);

  const caption = `${metadata.title}\n\n${metadata.description}\n\n${metadata.hashtags.map(h => (h.startsWith('#') ? h : '#' + h)).join(' ')}`.trim();

  try {
    // 2. Create Reels Container
    const containerUrl = `https://graph.facebook.com/v22.0/${igUserId}/media`;
    const containerParams = new URLSearchParams({
      media_type: 'REELS',
      video_url: publicVideoUrl,
      caption,
      share_to_feed: 'true',
      access_token: tokens.accessToken
    });

    const containerRes = await fetch(`${containerUrl}?${containerParams.toString()}`, {method: 'POST'});
    const containerData = await containerRes.json();

    if (!containerRes.ok || !containerData.id) {
      return {
        success: false,
        platform: 'instagram',
        remoteMediaId: null,
        remoteUrl: null,
        privacy: 'private',
        error: `Instagram container creation failed: ${containerData?.error?.message || 'Meta API error'}`,
        realPlatformError: JSON.stringify(containerData)
      };
    }

    const containerId = containerData.id;
    onProgress?.(55);

    // 3. Poll Container Status until FINISHED
    let attempts = 0;
    let finished = false;
    while (attempts < 30 && !finished) {
      await new Promise(r => setTimeout(r, 4000));
      attempts++;

      const statusRes = await fetch(`https://graph.facebook.com/v22.0/${containerId}?fields=status_code&access_token=${tokens.accessToken}`);
      const statusData = await statusRes.json();

      if (statusData.status_code === 'FINISHED') {
        finished = true;
      } else if (statusData.status_code === 'ERROR' || statusData.status_code === 'EXPIRED') {
        return {
          success: false,
          platform: 'instagram',
          remoteMediaId: null,
          remoteUrl: null,
          privacy: 'private',
          error: `Instagram video processing failed with status: ${statusData.status_code}`,
          realPlatformError: JSON.stringify(statusData)
        };
      }
      onProgress?.(Math.min(85, 55 + attempts));
    }

    // 4. Publish Container
    const publishUrl = `https://graph.facebook.com/v22.0/${igUserId}/media_publish`;
    const publishParams = new URLSearchParams({
      creation_id: containerId,
      access_token: tokens.accessToken
    });

    const publishRes = await fetch(`${publishUrl}?${publishParams.toString()}`, {method: 'POST'});
    const publishData = await publishRes.json();

    if (!publishRes.ok || !publishData.id) {
      return {
        success: false,
        platform: 'instagram',
        remoteMediaId: null,
        remoteUrl: null,
        privacy: 'private',
        error: `Instagram media_publish failed: ${publishData?.error?.message || 'Publish error'}`,
        realPlatformError: JSON.stringify(publishData)
      };
    }

    onProgress?.(100);
    return {
      success: true,
      platform: 'instagram',
      remoteMediaId: publishData.id,
      remoteUrl: `https://www.instagram.com/p/${publishData.id}/`,
      privacy: 'public',
      realPlatformStatus: publishData
    };
  } finally {
    // 5. Always ask the authenticated Worker to delete the temporary private object.
    await fetch(`${apiUrl}/publish/instagram/delete-temp`, {
      method: 'POST', headers: authHeaders, body: JSON.stringify({objectPath}),
      signal: AbortSignal.timeout(15000)
    }).catch(() => {});
  }
}

// ── Official TikTok Content Posting API ──────────────────────────────────────
export async function uploadToTikTok(
  tokens: OAuthTokens,
  videoPath: string,
  metadata: PublishMetadata,
  onProgress?: (percent: number) => void
): Promise<PublishResult> {
  const stats = await fs.stat(videoPath);
  const totalBytes = stats.size;
  if (!stats.isFile() || totalBytes <= 0 || totalBytes > 256 * 1024 * 1024) throw new Error('Select a non-empty local video file no larger than 256 MB before publishing');
  onProgress?.(10);

  // 1. Initialize Direct Upload
  const initUrl = 'https://open.tiktokapis.com/v2/post/publish/video/init/';
  const initBody = {
    post_info: {
      title: metadata.title.slice(0, 150),
      privacy_level: metadata.privacy === 'public' ? 'PUBLIC_TO_EVERYONE' : 'SELF_ONLY',
      disable_duet: false,
      disable_stitch: false,
      disable_comment: false,
      video_cover_timestamp_ms: 1000,
      is_aigc: metadata.isAigc ?? true // AI Content Disclosure Flag
    },
    source_info: {
      source: 'FILE_UPLOAD',
      video_size: totalBytes,
      chunk_size: totalBytes <= 5 * 1024 * 1024 ? totalBytes : 10 * 1024 * 1024,
      total_chunk_count: Math.ceil(totalBytes / (totalBytes <= 5 * 1024 * 1024 ? totalBytes : 10 * 1024 * 1024))
    }
  };

  const initRes = await fetch(initUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokens.accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8'
    },
    body: JSON.stringify(initBody)
  });

  const initData = await initRes.json();
  if (!initRes.ok || initData.error?.code !== 'ok') {
    return {
      success: false,
      platform: 'tiktok',
      remoteMediaId: null,
      remoteUrl: null,
      privacy: 'private',
      error: `TikTok initiation failed: ${initData?.error?.message || 'API error'}`,
      realPlatformError: JSON.stringify(initData)
    };
  }

  const publishId = initData.data?.publish_id;
  const uploadUrl = initData.data?.upload_url;
  onProgress?.(30);

  // 2. Upload the file in bounded 10 MB chunks (TikTok's direct-upload protocol).
  const fileBytes = await fs.readFile(videoPath);
  const chunkSize = totalBytes <= 5 * 1024 * 1024 ? totalBytes : 10 * 1024 * 1024;
  const totalChunks = Math.ceil(totalBytes / chunkSize);
  for (let index = 0; index < totalChunks; index++) {
    const start = index * chunkSize;
    const endExclusive = Math.min(start + chunkSize, totalBytes);
    const chunk = fileBytes.subarray(start, endExclusive);
    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Range': `bytes ${start}-${endExclusive - 1}/${totalBytes}`,
        'Content-Length': String(chunk.length),
        'Content-Type': 'video/mp4'
      },
      body: chunk,
      signal: AbortSignal.timeout(120000)
    });
    if (!uploadRes.ok) {
      return {
        success: false,
        platform: 'tiktok',
        remoteMediaId: null,
        remoteUrl: null,
        privacy: 'private',
        error: `TikTok file chunk ${index + 1}/${totalChunks} failed (HTTP ${uploadRes.status})`
      };
    }
    onProgress?.(30 + Math.round((endExclusive / totalBytes) * 40));
  }

  onProgress?.(70);

  // 3. Poll Status
  let attempts = 0;
  while (attempts < 20) {
    await new Promise(r => setTimeout(r, 3000));
    attempts++;

    const statusRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokens.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8'
      },
      body: JSON.stringify({publish_id: publishId})
    });
    const statusData = await statusRes.json();

    if (statusData.data?.status === 'SUCCESS') {
      onProgress?.(100);
      return {
        success: true,
        platform: 'tiktok',
        remoteMediaId: publishId,
        remoteUrl: `https://www.tiktok.com/@creator/video/${publishId}`,
        privacy: metadata.privacy === 'public' ? 'public' : 'self_only',
        notice: 'Uploaded to TikTok. Unaudited apps are restricted to private (SELF_ONLY) viewing until developer review.',
        realPlatformStatus: statusData
      };
    }

    if (statusData.data?.status === 'FAILED') {
      return {
        success: false,
        platform: 'tiktok',
        remoteMediaId: null,
        remoteUrl: null,
        privacy: 'private',
        error: `TikTok processing failed: ${statusData.data?.fail_reason || 'Processing error'}`,
        realPlatformError: JSON.stringify(statusData)
      };
    }
  }

  return {
    success: true,
    platform: 'tiktok',
    remoteMediaId: publishId,
    remoteUrl: null,
    privacy: 'self_only',
    notice: 'TikTok direct upload accepted; pending async encoding completion'
  };
}

// ── Director Per-Platform Metadata Generator ─────────────────────────────────
export function generatePlatformMetadata(
  brief: {title: string; concept: string; hashtags?: string[]; isAigc?: boolean},
  platform: Platform,
  language = 'en'
): PublishMetadata {
  const isAigc = brief.isAigc ?? true;
  const rawTags = brief.hashtags || ['JARVIS', 'Tech', 'AI', 'Video'];

  if (platform === 'youtube') {
    return {
      title: brief.title.slice(0, 95),
      description: `${brief.concept}\n\nProduced autonomously with JARVIS.\n\nChapters:\n0:00 Introduction\n0:30 Key Sequence\n1:00 Final Breakdown\n\n#${rawTags.join(' #')}`,
      tags: rawTags,
      hashtags: rawTags,
      language,
      privacy: 'private',
      isAigc
    };
  }

  if (platform === 'instagram') {
    return {
      title: brief.title.slice(0, 60),
      description: `⚡ ${brief.concept}\n\n• Shot and produced via JARVIS.\n• Sound on 🎧`,
      tags: rawTags,
      hashtags: [...rawTags, 'Reels', 'InstaReels', 'ExplorePage', 'ViralReel'],
      language,
      privacy: 'private',
      isAigc
    };
  }

  // TikTok
  return {
    title: `${brief.title.slice(0, 80)} #${rawTags.slice(0, 4).join(' #')} #AI`,
    description: brief.concept.slice(0, 150),
    tags: rawTags,
    hashtags: [...rawTags, 'fyp', 'foryou', 'ai'],
    language,
    privacy: 'self_only',
    isAigc
  };
}

// ── Publishing Queue Manager ─────────────────────────────────────────────────
export class PublishQueueManager {
  private queue: QueueItem[] = [];

  async load(): Promise<QueueItem[]> {
    try {
      const raw = await fs.readFile(queueFilePath(), 'utf8');
      this.queue = JSON.parse(raw);
    } catch {
      this.queue = [];
    }
    return this.queue;
  }

  async save(): Promise<void> {
    await fs.mkdir(path.dirname(queueFilePath()), {recursive: true});
    await fs.writeFile(queueFilePath(), JSON.stringify(this.queue, null, 2), {mode: 0o600});
  }

  async enqueue(
    taskId: string,
    platform: Platform,
    videoPath: string,
    metadata: PublishMetadata,
    scheduledTime = new Date().toISOString()
  ): Promise<QueueItem> {
    await this.load();
    const id = `pub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const idempotencyKey = hashPublishContent(platform, videoPath, metadata.title);

    // Idempotency: avoid enqueuing exact duplicate if already pending
    const existing = this.queue.find(q => q.idempotencyKey === idempotencyKey && ['Scheduled', 'Rendering', 'Uploading'].includes(q.status));
    if (existing) return existing;

    const item: QueueItem = {
      id,
      taskId,
      platform,
      videoPath,
      metadata,
      status: 'Scheduled',
      progressPercent: 0,
      scheduledTime,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      idempotencyKey
    };

    this.queue.push(item);
    await this.save();
    return item;
  }

  async updateStatus(
    id: string,
    status: QueueStatus,
    patch?: {progressPercent?: number; remoteMediaId?: string; remoteUrl?: string; error?: string}
  ): Promise<QueueItem | null> {
    await this.load();
    const item = this.queue.find(q => q.id === id);
    if (!item) return null;

    item.status = status;
    item.updatedAt = new Date().toISOString();
    if (patch?.progressPercent !== undefined) item.progressPercent = patch.progressPercent;
    if (patch?.remoteMediaId) item.remoteMediaId = patch.remoteMediaId;
    if (patch?.remoteUrl) item.remoteUrl = patch.remoteUrl;
    if (patch?.error) item.error = patch.error;

    await this.save();
    return item;
  }

  async list(): Promise<QueueItem[]> {
    return this.load();
  }
}

export const defaultPublishQueue = new PublishQueueManager();
