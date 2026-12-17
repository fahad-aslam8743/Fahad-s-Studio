// Unit & integration tests for JARVIS P3 OS Automation, Tool Schemas, Risk Gates & PowerShell Execution
// Tests SAFE vs CONFIRM risk gates, schema validation, BrowserService routing, and resolve-then-act PowerShell results.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');

// Mock electron in require.cache so Node tests can run outside the Electron binary
try {
  const electronPath = require.resolve('electron');
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: {
      app: {
        isPackaged: false,
        getPath: name => path.join(os.tmpdir(), 'jarvis-test', name)
      }
    }
  };
} catch {}

// Require transpiled definitions and schemas from dist
const {specs, definitions} = require('../dist/local-tools.js');
const {toolInputSchemas} = require('../dist/tool-schemas.js');

test.describe('P3 Tool Definitions & SAFE vs CONFIRM Risk Gates', () => {
  const definitionsMap = new Map(definitions.map(d => [d.name, d]));

  test('all critical destructive tools are gated under CONFIRM', () => {
    const requiredConfirmTools = [
      'close_app',
      'sleep_pc',
      'shutdown_pc',
      'restart_pc',
      'system_radio',
      'move_file',
      'delete_file',
      'screenshot',
      'clipboard_read',
      'clipboard_write',
      'ui_inspect',
      'ui_automation',
      'computer_screen'
    ];

    for (const toolName of requiredConfirmTools) {
      const def = definitionsMap.get(toolName);
      assert.ok(def, `Expected tool "${toolName}" to be registered in definitions`);
      assert.equal(def.risk, 'CONFIRM', `Tool "${toolName}" must have risk level CONFIRM`);
    }
  });

  test('all non-destructive window, media, lock, search, and reading tools are SAFE', () => {
    const requiredSafeTools = [
      'list_installed_apps',
      'open_app',
      'focus_app',
      'open_settings',
      'list_running_apps',
      'window_control',
      'open_website',
      'browser_open',
      'browser_search',
      'youtube_play',
      'youtube_music_play',
      'browser_inspect',
      'browser_page_state',
      'browser_click',
      'browser_fill',
      'browser_press',
      'browser_scroll',
      'computer_mouse',
      'computer_keyboard',
      'browser_nav',
      'whatsapp_open',
      'gmail_open',
      'youtube_search',
      'media_control',
      'system_volume',
      'mic_mute',
      'screen_brightness',
      'dark_mode',
      'lock_screen',
      'abort_shutdown',
      'open_folder',
      'find_file',
      'open_file',
      'ui_click_button',
      'ui_type_text',
      'ui_read_window_text'
    ];

    for (const toolName of requiredSafeTools) {
      const def = definitionsMap.get(toolName);
      assert.ok(def, `Expected tool "${toolName}" to be registered in definitions`);
      assert.equal(def.risk, 'SAFE', `Tool "${toolName}" must have risk level SAFE`);
    }
  });

  test('every tool in specs has a matching JSON schema in toolInputSchemas', () => {
    for (const toolName of Object.keys(specs)) {
      assert.ok(
        toolInputSchemas[toolName],
        `toolInputSchemas missing JSON schema definition for "${toolName}"`
      );
      assert.equal(toolInputSchemas[toolName].type, 'object');
    }
  });
});

test.describe('P3 Schema Validation via Zod specs', () => {
  test('window_control accepts left, right, always_on_top, minimize_all, restore_all, monitor_next, move_to_monitor', () => {
    const validActions = [
      'minimize',
      'maximize',
      'restore',
      'close',
      'focus',
      'left',
      'right',
      'monitor_next',
      'move_to_monitor',
      'minimize_all',
      'restore_all',
      'always_on_top'
    ];

    for (const action of validActions) {
      const parsed = specs.window_control.parse({action});
      assert.equal(parsed.action, action);
    }

    const snapLeft = specs.window_control.parse({name: 'Notepad', action: 'left'});
    assert.equal(snapLeft.action, 'left');
    assert.equal(snapLeft.name, 'Notepad');

    const pinTop = specs.window_control.parse({action: 'always_on_top', alwaysOnTop: true});
    assert.equal(pinTop.alwaysOnTop, true);

    const moveToMon = specs.window_control.parse({action: 'move_to_monitor', monitorIndex: 1});
    assert.equal(moveToMon.monitorIndex, 1);

    // Rejects invalid action
    assert.throws(() => {
      specs.window_control.parse({action: 'teleport'});
    });
  });

  test('media_control validates play_pause, next, previous, stop and rejects invalid actions', () => {
    const actions = ['play_pause', 'next', 'previous', 'stop'];
    for (const action of actions) {
      const parsed = specs.media_control.parse({action});
      assert.equal(parsed.action, action);
    }

    assert.throws(() => {
      specs.media_control.parse({action: 'fast_forward'});
    });
  });

  test('mic_mute accepts optional boolean mute flag', () => {
    assert.deepEqual(specs.mic_mute.parse({}), {});
    assert.deepEqual(specs.mic_mute.parse({mute: true}), {mute: true});
    assert.deepEqual(specs.mic_mute.parse({mute: false}), {mute: false});
    assert.throws(() => {
      specs.mic_mute.parse({mute: 'invalid'});
    });
  });

  test('shutdown_pc & restart_pc validate countdownSeconds and reason', () => {
    const parsedShutdown = specs.shutdown_pc.parse({countdownSeconds: 45, reason: 'Maintenance'});
    assert.equal(parsedShutdown.countdownSeconds, 45);
    assert.equal(parsedShutdown.reason, 'Maintenance');

    const defaultShutdown = specs.shutdown_pc.parse({});
    assert.equal(defaultShutdown.countdownSeconds, 30);

    const parsedRestart = specs.restart_pc.parse({countdownSeconds: 60});
    assert.equal(parsedRestart.countdownSeconds, 60);

    assert.throws(() => {
      specs.shutdown_pc.parse({countdownSeconds: -5});
    });
    assert.throws(() => {
      specs.shutdown_pc.parse({countdownSeconds: 50000});
    });
  });

  test('UI Automation tools validate inputs', () => {
    const btn = specs.ui_click_button.parse({name: 'Save', windowTitle: 'Untitled - Notepad'});
    assert.equal(btn.name, 'Save');
    assert.equal(btn.windowTitle, 'Untitled - Notepad');

    const textInput = specs.ui_type_text.parse({text: 'System status normal'});
    assert.equal(textInput.text, 'System status normal');

    const readText = specs.ui_read_window_text.parse({name: 'Calculator', limit: 50});
    assert.equal(readText.name, 'Calculator');
    assert.equal(readText.limit, 50);

    assert.throws(() => {
      specs.ui_click_button.parse({});
    });
    assert.throws(() => {
      specs.ui_type_text.parse({});
    });
  });

  test('browser and computer interaction tools validate bounded inputs', () => {
    assert.deepEqual(specs.browser_page_state.parse({}), {});
    assert.equal(specs.browser_click.parse({target: 'Search'}).target, 'Search');
    assert.deepEqual(specs.browser_fill.parse({field: 'Search', value: 'Next.js'}), {field: 'Search', value: 'Next.js'});
    assert.equal(specs.browser_press.parse({key: 'Enter'}).key, 'Enter');
    assert.equal(specs.browser_scroll.parse({direction: 'down'}).amount, 650);
    assert.deepEqual(specs.computer_screen.parse({}), {});

    const click = specs.computer_mouse.parse({action: 'click', x: 640, y: 360});
    assert.equal(click.action, 'click');
    assert.equal(click.x, 640);
    assert.equal(click.y, 360);
    const shortcut = specs.computer_keyboard.parse({action: 'hotkey', key: 'CTRL+SHIFT+T'});
    assert.equal(shortcut.key, 'CTRL+SHIFT+T');
    assert.throws(() => specs.browser_click.parse({target: ''}));
    assert.throws(() => specs.browser_fill.parse({field: 'Password', value: 'x'.repeat(10001)}));
    assert.equal(specs.computer_mouse.parse({action: 'click', x: 30000, y: 1}).x, 30000);
    assert.throws(() => specs.computer_mouse.parse({action: 'click', x: 100001, y: 1}));
    assert.throws(() => specs.computer_mouse.parse({action: 'click'}));
    assert.deepEqual(specs.computer_mouse.parse({action: 'scroll', direction: 'down'}).action, 'scroll');
    assert.throws(() => specs.computer_keyboard.parse({action: 'type', key: 'arbitrary'}));
  });

  test('youtube_music_play validates query length and presence', () => {
    const music = specs.youtube_music_play.parse({query: 'Interstellar Main Theme'});
    assert.equal(music.query, 'Interstellar Main Theme');

    assert.throws(() => {
      specs.youtube_music_play.parse({query: ''});
    });
  });
});

test.describe('P3 Windows PowerShell tools.ps1 Resolve-Then-Act Execution', {skip: process.platform !== 'win32'}, () => {
  const scriptPath = path.resolve(__dirname, '../scripts/tools.ps1');

  function invokePsTool(name, args) {
    return new Promise((resolve, reject) => {
      const proc = spawn('powershell.exe', [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath
      ], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      });

      let stdout = '';
      let stderr = '';
      const timeout = setTimeout(() => proc.kill(), 35000);

      proc.stdout.on('data', b => {stdout += b.toString();});
      proc.stderr.on('data', b => {stderr += b.toString();});

      proc.on('close', code => {
        clearTimeout(timeout);
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve(parsed);
        } catch (err) {
          reject(new Error(`Failed to parse PowerShell JSON: ${stdout || stderr || err.message}`));
        }
      });

      proc.stdin.write(JSON.stringify({name, args}) + '\n');
      proc.stdin.end();
    });
  }

  test('list_installed_apps returns Start Menu and UWP applications with names and types', async () => {
    const result = await invokePsTool('list_installed_apps', {});
    assert.equal(result.status, 'ok');
    assert.ok(Array.isArray(result.apps));
    assert.ok(result.count > 0);

    const hasStartMenu = result.apps.some(a => a.type === 'start_menu');
    const hasUwp = result.apps.some(a => a.type === 'uwp');
    assert.ok(hasStartMenu || hasUwp, 'Expected at least one start menu or UWP app');
  });

  test('open_app for nonexistent target returns truthful status "not_found" and verified: false', async () => {
    const result = await invokePsTool('open_app', {name: 'xyz_nonexistent_application_99999'});
    assert.equal(result.status, 'not_found');
    assert.equal(result.verified, false);
    assert.ok(result.message.includes('Could not find an application matching') || result.actualState.includes('No application matching'));
  });

  test('window_control without matching window returns truthful status "not_found"', async () => {
    const result = await invokePsTool('window_control', {name: 'XYZ_Nonexistent_Window_99999', action: 'maximize'});
    assert.equal(result.status, 'not_found');
    assert.equal(result.verified, false);
  });
});
