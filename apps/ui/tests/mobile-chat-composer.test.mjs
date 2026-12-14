import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const hudUrl = new URL('../components/IronManHud.tsx', import.meta.url);
const pageUrl = new URL('../app/page.tsx', import.meta.url);
const languageDetectorUrl = new URL('../lib/language-detector.ts', import.meta.url);

test('mobile chat composer remains usable without hiding missing backend configuration', async () => {
  const hud = await readFile(hudUrl, 'utf8');
  assert.match(hud, /onSubmit=\{e => \{/);
  assert.match(hud, /void onSend\(message\)/);
  assert.match(hud, /disabled=\{busy \|\| !input\.trim\(\)\}/);
  assert.doesNotMatch(hud, /disabled=\{busy \|\| !input\.trim\(\) \|\| \(!token && !mobilePaired\)\}/);
  assert.match(hud, /Backend not connected/);
  assert.match(hud, /Open Settings/);
  assert.match(hud, /min-h-11 w-full min-w-0/);
  assert.match(hud, /enterKeyHint="send"/);
});

test('voice dictation is available from the message field and sends its transcript', async () => {
  const hud = await readFile(hudUrl, 'utf8');
  const page = await readFile(pageUrl, 'utf8');
  assert.match(hud, /relative flex min-w-0 items-center/);
  assert.match(hud, /pr-14/);
  assert.match(hud, /onClick=\{onMic\}/);
  assert.match(hud, /aria-label=\{recording \? 'Stop voice recording and send' : 'Record a voice message'\}/);
  assert.match(hud, /aria-pressed=\{recording\}/);
  assert.match(page, /if \(result\?\.text\) void send\(result\.text\)/);
  assert.doesNotMatch(hud, /title="Push-to-Talk"/);
});

test('chat errors are visible beside the composer and wake-word listening is desktop-only', async () => {
  const hud = await readFile(hudUrl, 'utf8');
  const page = await readFile(pageUrl, 'utf8');
  assert.match(hud, /\{error && \(/);
  assert.match(page, /error=\{error\}/);
  assert.match(page, /Boolean\(window\.jarvis \|\| window\.irfan\)/);
  assert.match(page, /readWithTimeout/);
  assert.match(page, /Chat stream stopped responding for 35 seconds/);
  assert.ok(page.includes("setApiUrl('https://fahad-s-studio.notxfahad.workers.dev');"));
  const settings = await readFile(new URL('../components/SettingsPanel.tsx', import.meta.url), 'utf8');
  assert.match(settings, /readOnly=\{!native\}/);
  assert.ok(settings.includes('{native && ('));
  assert.ok(settings.includes('Local Worker (127.0.0.1:8787)'));
});


test('spoken reply language uses accent-aware cloud TTS and detects Pashto', async () => {
  const page = await readFile(pageUrl, 'utf8');
  const detector = await readFile(languageDetectorUrl, 'utf8');
  assert.match(page, /spokenLang !== 'en' && \(token \|\| mobilePaired\)\) return true/);
  assert.match(page, /language: effectiveLang/);
  assert.match(detector, /code: 'ps', name: 'Pashto'/);
  assert.match(detector, /LANG: PASHTO/);
});
