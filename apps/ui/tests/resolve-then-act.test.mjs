// Unit & integration tests for JARVIS P3 Resolve-Then-Act Loop,
// OS Automation, Multilingual App Launching, Power CONFIRM Gates, Media Keys & UI Automation.

import test from 'node:test';
import assert from 'node:assert/strict';
import {runAgentLoop, cleanSpeech} from '../lib/agent-loop.ts';

function createMockContext(message, overrides = {}) {
  const proposals = [];
  const diagnostics = [];

  const propose = overrides.propose || (async (name, args) => {
    proposals.push({name, args});
    return {
      status: 'ok',
      verified: true,
      actualState: `Executed ${name} successfully`
    };
  });

  const requestBackend = overrides.requestBackend || (async () => ({reply: 'Acknowledged'}));

  const ctx = {
    message,
    tools: [
      {name: 'open_app', risk: 'SAFE', description: 'Launch an app'},
      {name: 'focus_app', risk: 'SAFE', description: 'Focus an app'},
      {name: 'window_control', risk: 'SAFE', description: 'Window controls'},
      {name: 'media_control', risk: 'SAFE', description: 'Media keys'},
      {name: 'mic_mute', risk: 'SAFE', description: 'Mute microphone'},
      {name: 'lock_screen', risk: 'SAFE', description: 'Lock workstation'},
      {name: 'sleep_pc', risk: 'CONFIRM', description: 'Sleep PC'},
      {name: 'shutdown_pc', risk: 'CONFIRM', description: 'Shutdown PC'},
      {name: 'restart_pc', risk: 'CONFIRM', description: 'Restart PC'},
      {name: 'abort_shutdown', risk: 'SAFE', description: 'Abort shutdown'},
      {name: 'ui_click_button', risk: 'SAFE', description: 'Click button'},
      {name: 'ui_type_text', risk: 'SAFE', description: 'Type text'},
      {name: 'ui_read_window_text', risk: 'SAFE', description: 'Read window text'},
      {name: 'youtube_music_play', risk: 'SAFE', description: 'Play YouTube Music'},
      {name: 'youtube_play', risk: 'SAFE', description: 'Play YouTube'},
      {name: 'browser_search', risk: 'SAFE', description: 'Search browser'},
      {name: 'browser_open', risk: 'SAFE', description: 'Open browser'},
      {name: 'browser_page_state', risk: 'SAFE', description: 'Inspect webpage controls and content'},
      {name: 'browser_click', risk: 'SAFE', description: 'Click a named webpage control'},
      {name: 'browser_fill', risk: 'SAFE', description: 'Fill a webpage field'},
      {name: 'browser_press', risk: 'SAFE', description: 'Press a browser key'},
      {name: 'browser_scroll', risk: 'SAFE', description: 'Scroll a webpage'},
      {name: 'computer_screen', risk: 'CONFIRM', description: 'Capture desktop screenshot'},
      {name: 'computer_mouse', risk: 'SAFE', description: 'Use desktop pointer'},
      {name: 'computer_keyboard', risk: 'SAFE', description: 'Use desktop keyboard'}
    ],
    propose,
    requestBackend,
    onDiagnostic: (line) => diagnostics.push(line)
  };

  return {ctx, proposals, diagnostics};
}

test.describe('P3 Resolve-Then-Act: App Resolution & Truthful Reporting', () => {
  test('successful app launch verifies foreground state and returns verified confirmation', async () => {
    const {ctx, proposals} = createMockContext('open calculator', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          status: 'ok',
          verified: true,
          app: 'Calculator',
          actualState: 'Process running with active window in foreground (Calculator)'
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'open_app');
    assert.deepEqual(proposals[0], {name: 'open_app', args: {name: 'calculator'}});
    assert.ok(res.finalReply.includes('Calculator'));
    assert.ok(res.finalReply.includes('brought it to the front'));
  });

  test('truthful reporting: when app is not found, reports failure instead of claiming success', async () => {
    const {ctx, proposals} = createMockContext('launch nonexistent_app_xyz', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          status: 'not_found',
          verified: false,
          actualState: 'No application matching nonexistent_app_xyz found in index',
          message: 'Could not find an application matching "nonexistent_app_xyz".'
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'open_app');
    assert.ok(res.finalReply.includes('Could not find an application matching "nonexistent_app_xyz"'));
    assert.ok(res.spokenReply.includes("couldn't find an application"));
  });

  test('ambiguous matches ask user for clarification with candidate list', async () => {
    const {ctx, proposals} = createMockContext('open studio', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          status: 'ambiguous',
          verified: false,
          choices: [{name: 'Visual Studio'}, {name: 'OBS Studio'}, {name: 'Android Studio'}]
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'open_app');
    assert.ok(res.finalReply.includes('Multiple applications matched'));
    assert.ok(res.finalReply.includes('Visual Studio, OBS Studio, Android Studio'));
  });

  test('truthful reporting: focus_app reports failure truthfully when window is not found', async () => {
    const {ctx, proposals} = createMockContext('switch to blender', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          focused: false,
          error: 'No running window found for blender'
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'focus_app');
    assert.ok(res.finalReply.includes('Could not find an open window for "blender"'));
    assert.ok(res.spokenReply.includes("couldn't find a running window"));
  });
});

test.describe('P3 Multilingual App Directives', () => {
  test('Roman Urdu directive "calculator kholo" routes to open_app with calculator', async () => {
    const {ctx, proposals} = createMockContext('calculator kholo', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {status: 'ok', verified: true, app: 'calc.exe', actualState: 'Active in foreground'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'open_app');
    assert.equal(proposals[0].name, 'open_app');
    assert.equal(proposals[0].args.name.toLowerCase(), 'calculator');
  });

  test('Urdu Nastaliq directive "کیلکولیٹر کھولو" routes to open_app', async () => {
    const {ctx, proposals} = createMockContext('کیلکولیٹر کھولو', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {status: 'ok', verified: true, app: 'calc.exe', actualState: 'Active in foreground'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'open_app');
    assert.equal(proposals[0].name, 'open_app');
  });

  test('Hindi Devanagari directive "कैलकुलेटर खोलो" routes to open_app', async () => {
    const {ctx, proposals} = createMockContext('कैलकुलेटर खोलो', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {status: 'ok', verified: true, app: 'calc.exe', actualState: 'Active in foreground'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'open_app');
    assert.equal(proposals[0].name, 'open_app');
  });
});

test.describe('P3 Window Controls: Snap, Layout, Always-on-Top & Monitor', () => {
  test('snap window left routes to window_control with action: "left"', async () => {
    const {ctx, proposals} = createMockContext('snap window left', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {ok: true, actualState: 'Window snapped to left half (X:0, Y:0, W:960, H:1040)'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'window_control');
    assert.deepEqual(proposals[0], {name: 'window_control', args: {action: 'left'}});
    assert.ok(res.finalReply.includes('Window snapped to left half'));
  });

  test('snap window right routes to window_control with action: "right"', async () => {
    const {ctx, proposals} = createMockContext('snap right', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {ok: true, actualState: 'Window snapped to right half (X:960, Y:0, W:960, H:1040)'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'window_control');
    assert.deepEqual(proposals[0], {name: 'window_control', args: {action: 'right'}});
  });

  test('minimize all windows routes to window_control with action: "minimize_all"', async () => {
    const {ctx, proposals} = createMockContext('minimize all windows');
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'window_control');
    assert.deepEqual(proposals[0], {name: 'window_control', args: {action: 'minimize_all'}});
  });

  test('restore all windows routes to window_control with action: "restore_all"', async () => {
    const {ctx, proposals} = createMockContext('restore all windows');
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'window_control');
    assert.deepEqual(proposals[0], {name: 'window_control', args: {action: 'restore_all'}});
  });

  test('pin window always on top routes to window_control with action: "always_on_top"', async () => {
    const {ctx, proposals} = createMockContext('always on top', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {ok: true, actualState: 'Window HWND_TOPMOST applied'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'window_control');
    assert.deepEqual(proposals[0], {name: 'window_control', args: {action: 'always_on_top', alwaysOnTop: true}});
  });

  test('move to next monitor routes to window_control with action: "monitor_next"', async () => {
    const {ctx, proposals} = createMockContext('move window to next monitor', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {ok: true, actualState: 'Window moved to monitor 1'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'window_control');
    assert.deepEqual(proposals[0], {name: 'window_control', args: {action: 'monitor_next'}});
  });
});

test.describe('P3 Media Keys, Microphone & Security Lock', () => {
  test('media controls route to media_control with respective action', async () => {
    const checks = [
      {phrase: 'pause music', action: 'play_pause'},
      {phrase: 'next track', action: 'next'},
      {phrase: 'previous song', action: 'previous'},
      {phrase: 'stop music', action: 'stop'}
    ];

    for (const {phrase, action} of checks) {
      const {ctx, proposals} = createMockContext(phrase, {
        propose: async (name, args) => {
          proposals.push({name, args});
          return {ok: true, actualState: `Dispatched media key ${action}`};
        }
      });

      const res = await runAgentLoop(ctx);
      assert.equal(res.done, true);
      assert.equal(res.toolExecuted, 'media_control');
      assert.deepEqual(proposals[0], {name: 'media_control', args: {action}});
    }
  });

  test('mute mic and unmute microphone route to mic_mute with boolean value', async () => {
    const {ctx: ctxMute, proposals: propMute} = createMockContext('mute mic', {
      propose: async (name, args) => {
        propMute.push({name, args});
        return {ok: true, actualState: 'Microphone muted'};
      }
    });
    const resMute = await runAgentLoop(ctxMute);
    assert.equal(resMute.done, true);
    assert.equal(resMute.toolExecuted, 'mic_mute');
    assert.deepEqual(propMute[0], {name: 'mic_mute', args: {mute: true}});

    const {ctx: ctxUnmute, proposals: propUnmute} = createMockContext('unmute microphone', {
      propose: async (name, args) => {
        propUnmute.push({name, args});
        return {ok: true, actualState: 'Microphone unmuted'};
      }
    });
    const resUnmute = await runAgentLoop(ctxUnmute);
    assert.equal(resUnmute.done, true);
    assert.equal(resUnmute.toolExecuted, 'mic_mute');
    assert.deepEqual(propUnmute[0], {name: 'mic_mute', args: {mute: false}});
  });

  test('lock screen routes to lock_screen as SAFE tool', async () => {
    const {ctx, proposals} = createMockContext('lock pc');
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'lock_screen');
    assert.deepEqual(proposals[0], {name: 'lock_screen', args: {}});
    assert.ok(res.finalReply.includes('workstation locked'));
  });
});

test.describe('P3 Power Management & CONFIRM Gates', () => {
  test('sleep pc requires confirmation and surfaces confirmation card', async () => {
    const {ctx, proposals} = createMockContext('sleep pc', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          status: 'confirmation_required',
          id: 'confirm-sleep-123',
          tool: 'sleep_pc',
          args: {}
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, false);
    assert.ok(res.confirmationRequired);
    assert.equal(res.confirmationRequired.id, 'confirm-sleep-123');
    assert.equal(res.confirmationRequired.tool, 'sleep_pc');
    assert.ok(res.finalReply.includes('confirm putting your PC to sleep'));
  });

  test('shutdown pc requires confirmation and sets 30-second countdown', async () => {
    const {ctx, proposals} = createMockContext('shutdown pc', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          status: 'confirmation_required',
          id: 'confirm-shutdown-456',
          tool: 'shutdown_pc',
          args
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, false);
    assert.ok(res.confirmationRequired);
    assert.equal(res.confirmationRequired.tool, 'shutdown_pc');
    assert.equal(proposals[0].args.countdownSeconds, 30);
    assert.ok(res.finalReply.includes('30-second countdown'));
  });

  test('abort shutdown cancels pending shutdown without confirmation', async () => {
    const {ctx, proposals} = createMockContext('abort shutdown');
    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'abort_shutdown');
    assert.deepEqual(proposals[0], {name: 'abort_shutdown', args: {}});
    assert.ok(res.finalReply.includes('cancelled'));
  });
});

test.describe('P3 UI Automation & YouTube Music', () => {
  test('click button by name routes to ui_click_button', async () => {
    const {ctx, proposals} = createMockContext('click button Submit', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {ok: true, actualState: 'Invoked button Submit via UI Automation'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'ui_click_button');
    assert.deepEqual(proposals[0], {name: 'ui_click_button', args: {name: 'Submit'}});
  });

  test('type text routes to ui_type_text', async () => {
    const {ctx, proposals} = createMockContext('type Hello JARVIS', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {ok: true, actualState: 'Typed "Hello JARVIS" into focused element'};
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'ui_type_text');
    assert.deepEqual(proposals[0], {name: 'ui_type_text', args: {text: 'Hello JARVIS'}});
  });

  test('read window text routes to ui_read_window_text', async () => {
    const {ctx, proposals} = createMockContext('read window text', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          windowTitle: 'System Settings',
          elementCount: 14,
          text: 'Display, Sound, Notifications, Focus assist, Power & sleep'
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'ui_read_window_text');
    assert.deepEqual(proposals[0], {name: 'ui_read_window_text', args: {}});
    assert.ok(res.finalReply.includes('Display, Sound'));
  });

  test('YouTube Music playback routes to youtube_music_play', async () => {
    const {ctx, proposals} = createMockContext('play Hans Zimmer Time on YouTube Music', {
      propose: async (name, args) => {
        proposals.push({name, args});
        return {
          status: 'playing',
          title: 'Time - Hans Zimmer',
          actualState: 'Streaming on music.youtube.com'
        };
      }
    });

    const res = await runAgentLoop(ctx);
    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'youtube_music_play');
    assert.deepEqual(proposals[0], {name: 'youtube_music_play', args: {query: 'Hans Zimmer Time'}});
    assert.ok(res.finalReply.includes('Now streaming "Time - Hans Zimmer" on YouTube Music.'));
  });
});


test.describe('Universal computer operator: observe, act, approve, and resume', () => {
  test('plans multiple actions using observations and resumes after a sensitive click is approved', async () => {
    const proposals = [];
    const plannerRequests = [];
    let plannerTurn = 0;
    const ctx = createMockContext('Use the current browser to research the requested topic and finish the task', {
      propose: async (name, args) => {
        proposals.push({name, args});
        if (name === 'browser_page_state') {
          return {
            status: 'observed',
            title: 'Research page',
            url: 'https://example.com',
            visibleText: 'Search results are visible',
            controls: [{label: 'Search'}, {label: 'Send'}]
          };
        }
        if (name === 'browser_click') {
          return {
            status: 'confirmation_required',
            id: 'confirm-send-001',
            tool: 'browser_click',
            args
          };
        }
        return {status: 'ok', actualState: 'Completed'};
      },
      requestBackend: async (route, init) => {
        assert.equal(route, '/tools/plan');
        const body = JSON.parse(init.body);
        plannerRequests.push(body);
        plannerTurn += 1;
        if (plannerTurn === 1) return {action: 'tool', name: 'browser_page_state', args: {}};
        if (plannerTurn === 2) return {action: 'tool', name: 'browser_click', args: {target: 'Send'}};
        return {action: 'done', reply: 'The requested browser task is complete.'};
      }
    });

    const paused = await runAgentLoop(ctx);
    assert.equal(paused.done, false);
    assert.equal(paused.confirmationRequired.id, 'confirm-send-001');
    assert.equal(paused.confirmationRequired.resume.message, ctx.message);
    assert.equal(paused.confirmationRequired.resume.history.length, 1);
    assert.equal(paused.confirmationRequired.resume.history[0].name, 'browser_page_state');
    assert.equal(proposals.length, 2);
    assert.equal(plannerRequests[1].history[0].observation.visibleText, 'Search results are visible');

    const resumed = await runAgentLoop({
      ...ctx,
      _history: [
        ...paused.confirmationRequired.resume.history,
        {name: 'browser_click', args: {target: 'Send'}, result: {status: 'clicked', label: 'Send'}}
      ]
    });
    assert.equal(resumed.done, true);
    assert.equal(resumed.finalReply, 'The requested browser task is complete.');
    assert.equal(plannerRequests[2].history.length, 2);
    assert.equal(plannerRequests[2].history[1].result.status, 'clicked');
  });

  test('passes the latest compressed desktop screenshot to the next planner step', async () => {
    const plannerRequests = [];
    let plannerTurn = 0;
    const ctx = createMockContext('Inspect the desktop and report the active application', {
      propose: async name => {
        assert.equal(name, 'computer_screen');
        return {
          status: 'captured',
          mimeType: 'image/jpeg',
          imageBase64: 'aGVsbG8=',
          screen: {left: 0, top: 0, width: 1920, height: 1080, imageWidth: 1280, imageHeight: 720},
          activeWindowTitle: 'Notepad'
        };
      },
      requestBackend: async (_route, init) => {
        const body = JSON.parse(init.body);
        plannerRequests.push(body);
        plannerTurn += 1;
        return plannerTurn === 1
          ? {action: 'tool', name: 'computer_screen', args: {}}
          : {action: 'done', reply: 'The active application is Notepad.'};
      }
    });

    const result = await runAgentLoop(ctx);
    assert.equal(result.done, true);
    assert.equal(plannerRequests[1].history[0].observation.screenshotAttached, true);
    assert.equal(plannerRequests[1].history[0].result.imageBase64, 'aGVsbG8=');
  });
});
