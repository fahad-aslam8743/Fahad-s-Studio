#!/usr/bin/env node
// Compiles apps/desktop/src -> apps/desktop/dist. Desktop tests load ../dist/*.js, so run this first.
import {spawnSync} from 'node:child_process';
import {existsSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'desktop');
const win = process.platform === 'win32';
const local = path.join(desktop, 'node_modules', '.bin', win ? 'tsc.cmd' : 'tsc');
const cmd = existsSync(local) ? local : (win ? 'tsc.cmd' : 'tsc');

rmSync(path.join(desktop, 'dist'), {recursive: true, force: true});
const r = spawnSync(cmd, ['-p', 'tsconfig.json'], {cwd: desktop, stdio: 'inherit', shell: win});
if (r.error || r.status !== 0) {
  console.error('\n[build-desktop] TypeScript compile failed. Run `pnpm install` first so electron, zod and @types/node are present.');
  process.exit(r.status || 1);
}
console.log('[build-desktop] OK -> apps/desktop/dist');
