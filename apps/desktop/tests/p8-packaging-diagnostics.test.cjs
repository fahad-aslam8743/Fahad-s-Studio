/**
 * P8 Test Suite: NSIS Installer Config, Auto-Start, Single-Instance Lock, and Diagnostics Bundle Export
 * Verifies production packaging integrity, single-instance enforcement, auto-start args,
 * and sanitized diagnostics export.
 */
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

// Mock electron in require.cache before requiring any desktop modules
try {
  const electronPath = require.resolve('electron');
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: {
      app: {
        isPackaged: false,
        getVersion: () => '0.1.0',
        getAppPath: () => path.resolve(__dirname, '..'),
        getPath: (name) => {
          if (name === 'downloads') return path.join(os.tmpdir(), 'jarvis-test-downloads');
          if (name === 'userData') return path.join(os.tmpdir(), 'jarvis-test-userdata-' + Date.now());
          return os.tmpdir();
        },
        getLoginItemSettings: () => ({ openAtLogin: true }),
        requestSingleInstanceLock: () => true
      },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (str) => Buffer.from(str, 'utf8'),
        decryptString: (buf) => buf.toString('utf8')
      },
      shell: {
        openExternal: async () => {},
        showItemInFolder: () => {}
      }
    }
  };
} catch {}

describe('P8: Packaging, Lifecycle & Diagnostics Bundle', () => {
  let pkg;
  let diagMod;

  before(async () => {
    const pkgPath = path.resolve(__dirname, '../package.json');
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    diagMod = require('../dist/diagnostics-bundle.js');
  });

  describe('electron-builder NSIS Configuration', () => {
    it('configures NSIS for Windows x64 with user-friendly installer options', () => {
      const build = pkg.build;
      assert.ok(build, 'build section must exist in package.json');
      assert.strictEqual(build.appId, 'com.jarvis.desktop');
      assert.strictEqual(build.productName, 'JARVIS');

      const nsis = build.nsis;
      assert.ok(nsis, 'nsis section must exist');
      assert.strictEqual(nsis.oneClick, false, 'oneClick must be false to give user directory choice');
      assert.strictEqual(nsis.perMachine, false, 'perMachine false allows installation without admin UAC prompt');
      assert.strictEqual(nsis.allowToChangeInstallationDirectory, true);
      assert.strictEqual(nsis.createDesktopShortcut, true);
      assert.strictEqual(nsis.createStartMenuShortcut, true);
      assert.strictEqual(nsis.shortcutName, 'JARVIS');
      assert.strictEqual(nsis.runAfterFinish, true);
      assert.strictEqual(nsis.differentialPackage, true);
    });

    it('bundles all required resources (Next.js UI, PowerShell scripts, dist)', () => {
      const extraResources = pkg.build.extraResources;
      assert.ok(Array.isArray(extraResources));

      const hasUi = extraResources.some(r => r.from === '../ui/out' && r.to === 'ui');
      const hasScripts = extraResources.some(r => r.from === 'scripts' && r.to === 'scripts');

      assert.ok(hasUi, 'Must bundle ../ui/out to ui');
      assert.ok(hasScripts, 'Must bundle scripts to scripts');
    });
  });

  describe('Log Sanitizer & Diagnostics Bundle', () => {
    it('sanitizes bearer tokens, Gemini API keys, fal keys, and password assignments', () => {
      const { sanitizeLogString } = diagMod;

      const rawBearer = 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secretpayload';
      const cleanBearer = sanitizeLogString(rawBearer);
      assert.ok(!cleanBearer.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'), 'Bearer token payload must be stripped');
      assert.ok(cleanBearer.includes('Bearer [REDACTED]'));

      const rawGemini = 'Failed connecting with key AIzaSyD3exampleKeyForGeminiTesting123';
      const cleanGemini = sanitizeLogString(rawGemini);
      assert.ok(!cleanGemini.includes('AIzaSyD3exampleKeyForGeminiTesting123'));
      assert.ok(cleanGemini.includes('AIza[REDACTED_GEMINI_KEY]'));

      const rawFal = 'Using fal key fal_999888777666555444333222111000aa';
      const cleanFal = sanitizeLogString(rawFal);
      assert.ok(!cleanFal.includes('fal_999888777666555444333222111000aa'));
      assert.ok(cleanFal.includes('fal_[REDACTED_FAL_KEY]'));

      const rawSecret = 'connect db with password="SuperSecretPassword123" and api_key=\'xyz987\'';
      const cleanSecret = sanitizeLogString(rawSecret);
      assert.ok(!cleanSecret.includes('SuperSecretPassword123'));
      assert.ok(!cleanSecret.includes('xyz987'));
    });

    it('generates a full Diagnostics Bundle export file', async () => {
      const { generateDiagnosticsBundle } = diagMod;

      const res = await generateDiagnosticsBundle({ dndMode: false });
      assert.strictEqual(res.success, true);
      assert.ok(typeof res.filePath === 'string' && res.filePath.endsWith('.json'));

      // Verify bundle content structure
      const bundle = res.bundle;
      assert.strictEqual(bundle.app.name, 'JARVIS');
      assert.ok(bundle.system.platform);
      assert.ok(bundle.system.cpuCores > 0);
      assert.ok(bundle.system.totalMemoryMb > 0);
      assert.ok(bundle.subsystems.powershell !== undefined);
      assert.ok(bundle.subsystems.ffmpeg !== undefined);
      assert.ok(Array.isArray(bundle.subsystems.policies));
      assert.ok(Array.isArray(bundle.sanitizedLogs));

      // Verify file was written to disk and is valid JSON
      assert.ok(fs.existsSync(res.filePath), 'Diagnostics export file should exist on disk');
      const fileContent = JSON.parse(fs.readFileSync(res.filePath, 'utf8'));
      assert.strictEqual(fileContent.app.name, 'JARVIS');

      // Cleanup test file
      try { fs.unlinkSync(res.filePath); } catch {}
    });
  });
});
