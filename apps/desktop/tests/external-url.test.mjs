import test from 'node:test';
import assert from 'node:assert/strict';
import {getAllowedExternalUrl} from '../src/external-url.ts';

test('allows the exact platform developer and publishing portals used by JARVIS', () => {
  for (const url of [
    'https://console.cloud.google.com/apis/credentials',
    'https://accounts.google.com/o/oauth2/v2/auth',
    'https://developers.facebook.com/apps',
    'https://www.instagram.com/',
    'https://developers.tiktok.com/',
    'https://open.tiktokapis.com/v2/oauth/token/',
    'https://fal.media/'
  ]) assert.equal(getAllowedExternalUrl(url), new URL(url).toString());
});

test('rejects non-HTTPS, lookalike, credential-bearing, and arbitrary external URLs', () => {
  for (const url of [
    'http://console.cloud.google.com/',
    'https://console.cloud.google.com.evil.example/',
    'https://developers.facebook.com.evil.example/',
    'https://evil.example/',
    'javascript:alert(1)',
    'https://user:pass@www.youtube.com/',
    'https://www.youtube.com:444/'
  ]) assert.equal(getAllowedExternalUrl(url), null, url);
});
