const test = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const path = require('node:path');

test.describe('Windows app-command normalization', {skip: process.platform !== 'win32'}, () => {
  const scriptPath = path.resolve(__dirname, '../scripts/tools.ps1');

  function invoke(name, args) {
    return new Promise((resolve, reject) => {
      const child = spawn('powershell.exe', [
        '-NoLogo', '-NoProfile', '-NonInteractive',
        '-ExecutionPolicy', 'Bypass', '-File', scriptPath
      ], {windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => child.kill(), 10000);
      child.stdout.on('data', chunk => { stdout += chunk.toString(); });
      child.stderr.on('data', chunk => { stderr += chunk.toString(); });
      child.on('error', error => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', code => {
        clearTimeout(timer);
        try {
          const result = JSON.parse(stdout.trim());
          if (code !== 0) {
            reject(new Error(result.error || stderr || 'PowerShell command failed'));
          } else {
            resolve(result);
          }
        } catch (error) {
          reject(new Error('Invalid PowerShell JSON (exit ' + code + '): ' + (stdout || stderr || error.message)));
        }
      });
      child.stdin.write(JSON.stringify({name, args}) + '\n');
      child.stdin.end();
    });
  }

  async function normalize(query) {
    const result = await invoke('normalize_app_query', {query});
    if (result.status !== 'ok') throw new Error(result.message || 'PowerShell normalization failed');
    return result.query;
  }

  test('strips polite lead-ins, wake phrase, launch verbs and app suffixes', async () => {
    const cases = [
      ['open Calculator app', 'calculator'],
      ['Hey Jarvis, could you please open Google Chrome application?', 'google chrome'],
      ['launch VS Code for me', 'vs code'],
      ['Notepad please', 'notepad'],
      ['khol do Paint app', 'paint'],
      ['Calculator kholo', 'calculator']
    ];
    for (const [input, expected] of cases) {
      assert.equal(await normalize(input), expected, 'Failed to normalize: ' + input);
    }
  });

  test('keeps an executable name intact after removing only command wording', async () => {
    assert.equal(await normalize('please launch Spotify program now'), 'spotify');
  });

  test('does not match or launch an arbitrary app when the target is unspecified', async () => {
    for (const name of ['open app', 'open application', 'open desktop app', 'open program']) {
      const result = await invoke('open_app', {name});
      assert.equal(result.status, 'not_found', 'Unexpectedly matched target: ' + name);
      assert.equal(result.verified, false);
      assert.match(result.message, /specify which application/i);
    }
  });
});
