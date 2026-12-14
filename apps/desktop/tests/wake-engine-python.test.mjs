import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'scripts', 'wake-engine');

function findPython() {
  for (const cmd of [['python'], ['python3'], ['py', '-3']]) {
    const r = spawnSync(cmd[0], [...cmd.slice(1), '--version'], {encoding: 'utf8'});
    if (r.status === 0) return cmd;
  }
  return null;
}

test('wake engine trigger logic (Python unit tests: 2-frame rule, threshold floor, cooldown)', t => {
  const py = findPython();
  if (!py) { t.skip('Python not installed on this machine'); return; }
  const r = spawnSync(py[0], [...py.slice(1), '-m', 'unittest', 'discover', '-s', '.', '-p', 'test_*.py'], {cwd: dir, encoding: 'utf8'});
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('installer downloads the model files and self-tests before declaring success', async () => {
  const fs = await import('node:fs/promises');
  const ps = await fs.readFile(path.join(dir, 'install-wake-engine.ps1'), 'utf8');
  const download = ps.indexOf('download_models()');
  const selfTest = ps.indexOf('--self-test');
  const success = ps.indexOf('local wake model installed and self-tested');
  assert.ok(download > 0, 'installer must call openwakeword.utils.download_models()');
  assert.ok(selfTest > download, 'self-test must run after the download');
  assert.ok(success > selfTest, 'success message must come after the self-test');
  assert.doesNotMatch(ps, /Model\(wakeword_models=\['hey_jarvis'\][^\n]*print\('Hey Jarvis model ready'\)/, 'old check that crashes before download must be gone');
  assert.match(ps, /\$ErrorActionPreference\s*=\s*'Continue'/, 'installer must not terminate on native py launcher stderr warnings');
  assert.match(ps, /py\s+install\s+3\.11/, 'installer must attempt py install 3.11 for Python 3.15 install manager');
  assert.match(ps, /pythoncore-3\.11-64/, 'installer must discover pythoncore-3.11-64 path');
});


test('runtime opens an available microphone before declaring the wake engine ready', async () => {
  const fs = await import('node:fs/promises');
  const service = await fs.readFile(path.join(dir, 'openwakeword_service.py'), 'utf8');
  assert.match(service, /def input_device_candidates\(/);
  assert.match(service, /sd\.InputStream\(\s*device=device_index/s);
  const streamOpen = service.indexOf('with sd.InputStream(');
  const ready = service.indexOf('"ready"', streamOpen);
  assert.ok(streamOpen >= 0 && ready > streamOpen, 'ready must only be emitted after entering the microphone stream');
  assert.match(service, /MICROPHONE_OPEN_FAILED/);
  assert.match(service, /MICROPHONE_NO_DEVICE/);
});
