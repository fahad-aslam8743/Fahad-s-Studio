const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');

// Mock electron for importing compiled desktop modules cleanly in Node tests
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

const {
  chooseTabForTarget,
  parseDefaultBrowserProgId,
  orderBrowserCandidates,
  probeCdpEndpoint
} = require('../dist/browser-routing.js');
const {definitions, specs} = require('../dist/local-tools.js');
const {toolInputSchemas} = require('../dist/tool-schemas.js');
const {BrowserService} = require('../dist/browser-service.js');

test.describe('Browser Tab Reuse & Persistent Profile Logic', () => {
  test('reuses open WhatsApp Web tab without reloading or duplicating even when other tabs exist', () => {
    const tabs = [
      {index: 0, url: 'https://www.youtube.com/watch?v=123', title: 'YouTube'},
      {index: 1, url: 'https://web.whatsapp.com/', title: 'WhatsApp'},
      {index: 2, url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Gmail'}
    ];

    const waDecision = chooseTabForTarget(tabs, 'https://web.whatsapp.com');
    assert.equal(waDecision.action, 'focus_existing');
    assert.equal(waDecision.tabIndex, 1);

    const gmailDecision = chooseTabForTarget(tabs, 'https://mail.google.com');
    assert.equal(gmailDecision.action, 'focus_existing');
    assert.equal(gmailDecision.tabIndex, 2);
  });

  test('never overwrites open WhatsApp or Gmail tabs when opening a new website (opens new tab)', () => {
    const tabs = [
      {index: 0, url: 'https://web.whatsapp.com/', title: 'WhatsApp'},
      {index: 1, url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Gmail'}
    ];

    const ytDecision = chooseTabForTarget(tabs, 'https://www.youtube.com');
    assert.equal(ytDecision.action, 'open_new');
    assert.equal(ytDecision.tabIndex, null);
  });

  test('reuses idle about:blank or newtab before spawning extra tabs', () => {
    const tabs = [
      {index: 0, url: 'https://web.whatsapp.com/', title: 'WhatsApp'},
      {index: 1, url: 'chrome://newtab/', title: 'New Tab'}
    ];
    const ghDecision = chooseTabForTarget(tabs, 'https://github.com');
    assert.equal(ghDecision.action, 'use_blank');
    assert.equal(ghDecision.tabIndex, 1);
  });

  test('focuses already-open matching site tab when opening root site again', () => {
    const tabs = [
      {index: 0, url: 'https://web.whatsapp.com/', title: 'WhatsApp'},
      {index: 1, url: 'https://www.youtube.com/watch?v=abc', title: 'Video - YouTube'}
    ];
    const ytOpenDecision = chooseTabForTarget(tabs, 'https://www.youtube.com', {preserveExactPath: true});
    assert.equal(ytOpenDecision.action, 'focus_existing');
    assert.equal(ytOpenDecision.tabIndex, 1);
  });

  test('detects Windows default browser preference (Chrome vs Edge) and orders fallback', () => {
    assert.equal(parseDefaultBrowserProgId('    ProgId    REG_SZ    MSEdgeHTM'), 'edge');
    assert.equal(parseDefaultBrowserProgId('    ProgId    REG_SZ    ChromeHTML'), 'chrome');
    assert.equal(parseDefaultBrowserProgId('FirefoxURL-308046B0AF4A39CB'), null);

    const installed = [
      {brand: 'chrome', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'},
      {brand: 'edge', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'}
    ];
    const edgeFirst = orderBrowserCandidates(installed, 'edge');
    assert.equal(edgeFirst[0].brand, 'edge');
    assert.equal(edgeFirst[1].brand, 'chrome');
  });

  test('CDP probe attaches when debug endpoint responds and falls back cleanly when unreachable', async () => {
    const hit = await probeCdpEndpoint(
      ['http://127.0.0.1:9222'],
      async () =>
        new Response(
          JSON.stringify({Browser: 'Chrome/132.0', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/browser/1'}),
          {status: 200}
        )
    );
    assert.ok(hit);
    assert.equal(hit.browserURL, 'http://127.0.0.1:9222');

    const miss = await probeCdpEndpoint(['http://127.0.0.1:9222'], async () => {
      throw new Error('ECONNREFUSED');
    });
    assert.equal(miss, null);
  });
});

test.describe('New Tool Schemas & Risk Gates Sync', () => {
  test('whatsapp_find_chat and browser_switch_tab are SAFE with matching JSON schemas', () => {
    const map = new Map(definitions.map(d => [d.name, d]));
    assert.equal(map.get('whatsapp_find_chat')?.risk, 'SAFE');
    assert.equal(map.get('browser_switch_tab')?.risk, 'SAFE');
    assert.ok(toolInputSchemas.whatsapp_find_chat);
    assert.ok(toolInputSchemas.browser_switch_tab);
    assert.equal(specs.open_app.parse({name: 'vs code', workspace: 'C:\\Projects\\J2'}).workspace, 'C:\\Projects\\J2');
  });

  test('safeNavigate avoids internal chrome:// newtab detaches and recovers cleanly when target URL already opened', async () => {
    const svc = new BrowserService();
    let freshPageCreated = false;
    const liveYoutubePage = {
      isClosed: () => false,
      url: () => 'https://www.youtube.com/',
      goto: async () => {
        throw new Error('TimeoutError: Navigation timeout of 30000 ms exceeded');
      }
    };
    const fakeBrowser = {
      newPage: async () => {
        freshPageCreated = true;
        return liveYoutubePage;
      },
      pages: async () => [liveYoutubePage]
    };
    const chromeNewTab = {
      isClosed: () => false,
      url: () => 'chrome://newtab/'
    };

    const resultPage = await svc.safeNavigate(fakeBrowser, chromeNewTab, 'https://www.youtube.com');
    assert.equal(freshPageCreated, true, 'must allocate a clean page instead of navigating chrome://newtab/');
    assert.equal(resultPage, liveYoutubePage, 'must return already-committed YouTube page instead of throwing timeout');
  });

  test('safeNavigate NEVER spawns a duplicate second tab when domcontentloaded times out on Gmail/YouTube', async () => {
    const svc = new BrowserService();
    let newPageCalls = 0;
    let gotoCalls = 0;
    let closedOldNewTab = false;
    let currentUrl = 'about:blank';

    const singleTab = {
      isClosed: () => false,
      url: () => currentUrl,
      goto: async (_url, opts) => {
        gotoCalls++;
        if (gotoCalls === 1) {
          throw new Error('TimeoutError: Navigation timeout of 18000 ms exceeded');
        }
        assert.equal(opts.waitUntil, 'domcontentloaded');
        currentUrl = 'https://mail.google.com/mail/u/0/#inbox';
      }
    };

    const chromeNewTab = {
      isClosed: () => false,
      url: () => 'chrome://newtab/',
      close: async () => {
        closedOldNewTab = true;
      }
    };

    const fakeBrowser = {
      newPage: async () => {
        newPageCalls++;
        return singleTab;
      },
      pages: async () => [singleTab]
    };

    const resultPage = await svc.safeNavigate(fakeBrowser, chromeNewTab, 'https://mail.google.com', 18000);
    assert.equal(closedOldNewTab, true, 'must close replaced chrome://newtab/ so only one tab exists');
    assert.equal(newPageCalls, 1, 'must allocate at most ONE clean tab and NEVER spawn a 2nd tab inside catch');
    assert.equal(gotoCalls, 2, 'must retry on the SAME tab instead of spawning another tab');
    assert.equal(resultPage, singleTab);
  });

  test('switchTab normalizes "the WhatsApp tab" and matches by domain alias or title', async () => {
    const svc = new BrowserService();
    let broughtToFront = '';
    const waPage = {
      isClosed: () => false,
      url: () => 'https://web.whatsapp.com/',
      title: async () => '(2) WhatsApp',
      bringToFront: async () => { broughtToFront = 'whatsapp'; }
    };
    const ytPage = {
      isClosed: () => false,
      url: () => 'https://www.youtube.com/watch?v=abc',
      title: async () => 'React Tutorial - YouTube',
      bringToFront: async () => { broughtToFront = 'youtube'; }
    };
    svc.browser = {connected: true, pages: async () => [ytPage, waPage]};
    svc.connectionMode = 'cdp-attached';

    const res = await svc.switchTab('the WhatsApp tab');
    assert.equal(res.found, true);
    assert.equal(broughtToFront, 'whatsapp');
    assert.equal(res.connectionMode, 'cdp-attached');

    const byTitle = await svc.switchTab('React Tutorial');
    assert.equal(byTitle.found, true);
    assert.equal(broughtToFront, 'youtube');
  });

  test('openOrFocusGmail and openOrFocusWhatsApp report loginRequired truthfully', async () => {
    const svc = new BrowserService();
    const gmailLoginPage = {
      isClosed: () => false,
      url: () => 'https://accounts.google.com/v3/signin/identifier?service=mail',
      title: async () => 'Sign in - Google Accounts',
      bringToFront: async () => {}
    };
    svc.resolveTabForTarget = async () => ({
      page: gmailLoginPage,
      decision: {action: 'open_new', tabIndex: null, reason: 'test'},
      browser: {}
    });
    svc.connectionMode = 'managed-profile';

    const gmailRes = await svc.openOrFocusGmail();
    assert.equal(gmailRes.loginRequired, true);
    assert.equal(gmailRes.status, 'login_required');
    assert.equal(gmailRes.connectionMode, 'managed-profile');
  });
});
