import test from 'node:test';
import assert from 'node:assert/strict';
import {isTrustedRendererUrl} from '../src/ipc-origin.ts';

test('bundled renderer origin is trusted', () => {
  assert.equal(isTrustedRendererUrl('irfan://studio/index.html'), true);
});
test('only explicit localhost development origins are trusted in dev', () => {
  assert.equal(isTrustedRendererUrl('http://localhost:3001/', true), true);
  assert.equal(isTrustedRendererUrl('http://127.0.0.1:3000/', true), true);
  assert.equal(isTrustedRendererUrl('http://localhost:3001/', false), false);
});
test('remote, file, malformed, and lookalike origins are rejected', () => {
  for (const url of ['https://evil.example/', 'file:///tmp/index.html', 'irfan://evil/index.html', 'http://localhost.evil:3001/', 'not a url']) {
    assert.equal(isTrustedRendererUrl(url, true), false, url);
  }
});
test('unapproved local ports are rejected', () => {
  assert.equal(isTrustedRendererUrl('http://localhost:8787/', true), false);
});
