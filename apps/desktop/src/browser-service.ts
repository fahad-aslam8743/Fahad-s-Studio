import path from 'node:path';
import fs from 'node:fs';
import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {app} from 'electron';
import puppeteer, {Browser, Page} from 'puppeteer-core';
import {
  chooseTabForTarget,
  isBlankOrNewTabUrl,
  normalizeHostname,
  normalizeUrlInput,
  orderBrowserCandidates,
  parseDefaultBrowserProgId,
  probeCdpEndpoint,
  type BrowserBrand,
  type TabCandidate
} from './browser-routing';

const execFileAsync = promisify(execFile);

export interface BrowserSearchResult {
  title: string;
  url: string;
  status: 'opened' | 'playing' | 'searched' | 'focused';
  playbackTime?: number;
  snippet?: string;
  error?: string;
  reusedTab?: boolean;
  reloaded?: boolean;
  actualState?: string;
}

export interface BrowserEnvironmentStatus {
  installed: Array<{brand: BrowserBrand; path: string}>;
  preferredBrand: BrowserBrand | null;
  connectionMode: 'cdp-attached' | 'managed-profile' | 'disconnected';
  browserBrand: BrowserBrand | null;
  cdpEndpoint: string | null;
  limitationNote: string;
}

export class BrowserService {
  private browser: Browser | null = null;
  private activePage: Page | null = null;
  private persistentProfileDir: string;
  private connectionMode: 'cdp-attached' | 'managed-profile' | 'disconnected' = 'disconnected';
  private activeBrand: BrowserBrand | null = null;
  private cdpEndpoint: string | null = null;
  private limitationNote = '';
  private browserPromise: Promise<Browser> | null = null;

  constructor() {
    this.persistentProfileDir = path.join(app.getPath('userData'), 'jarvis-chrome-profile');
    try {
      fs.mkdirSync(this.persistentProfileDir, {recursive: true});
    } catch {}
  }

  public detectInstalledBrowsers(): Array<{brand: BrowserBrand; path: string}> {
    if (process.platform !== 'win32') return [];
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(
      (v): v is string => Boolean(v)
    );
    const chromePath = roots.map(r => path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')).find(p => fs.existsSync(p));
    const edgePath = roots.map(r => path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(p => fs.existsSync(p));

    const found: Array<{brand: BrowserBrand; path: string}> = [];
    if (chromePath) found.push({brand: 'chrome', path: chromePath});
    if (edgePath) found.push({brand: 'edge', path: edgePath});
    return found;
  }

  private async detectDefaultBrowserBrand(): Promise<BrowserBrand | null> {
    if (process.platform !== 'win32') return null;
    try {
      const {stdout} = await execFileAsync(
        'reg.exe',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId'],
        {timeout: 1500, windowsHide: true}
      );
      return parseDefaultBrowserProgId(stdout);
    } catch {
      return null;
    }
  }

  private async isAnyDesktopBrowserRunningWithoutCdp(): Promise<boolean> {
    if (process.platform !== 'win32') return false;
    try {
      const {stdout} = await execFileAsync('tasklist.exe', ['/NH', '/FO', 'CSV'], {timeout: 1500, windowsHide: true});
      const lower = stdout.toLowerCase();
      return lower.includes('"chrome.exe"') || lower.includes('"msedge.exe"');
    } catch {
      return false;
    }
  }

  public async getEnvironmentStatus(): Promise<BrowserEnvironmentStatus> {
    const installed = this.detectInstalledBrowsers();
    const preferredBrand = await this.detectDefaultBrowserBrand();
    return {
      installed,
      preferredBrand,
      connectionMode: this.browser?.connected ? this.connectionMode : 'disconnected',
      browserBrand: this.activeBrand,
      cdpEndpoint: this.cdpEndpoint,
      limitationNote: this.limitationNote
    };
  }

  private async focusBrowserOsWindow(): Promise<void> {
    if (process.platform !== 'win32') return;
    const procFilter = this.activeBrand === 'edge' ? 'msedge' : this.activeBrand === 'chrome' ? 'chrome' : 'chrome|msedge';
    const psScript = `
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WinBring { [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }' -ErrorAction SilentlyContinue
$p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.ProcessName -match '^(?:${procFilter})$' } | Select-Object -First 1
if ($p) { [WinBring]::ShowWindow($p.MainWindowHandle, 9) | Out-Null; [WinBring]::SetForegroundWindow($p.MainWindowHandle) | Out-Null }
`;
    try {
      const proc = spawn(
        'powershell.exe',
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', psScript],
        {windowsHide: true, stdio: 'ignore'}
      );
      proc.unref();
    } catch {}
  }

  private async getBrowser(): Promise<Browser> {
    if (this.browser && this.browser.connected) {
      return this.browser;
    }
    if (this.browserPromise) {
      return this.browserPromise;
    }

    this.browserPromise = (async () => {
      try {
        // 1. Try attaching to an existing debug-enabled Chrome/Edge session via CDP
        const customCdp = process.env.JARVIS_BROWSER_CDP_URL;
        const cdpCandidates = [
          ...(customCdp ? [customCdp] : []),
          'http://127.0.0.1:9222',
          'http://127.0.0.1:9229'
        ];
        const discovered = await probeCdpEndpoint(cdpCandidates);
        if (discovered) {
          try {
            const attached = await puppeteer.connect({
              browserURL: discovered.browserURL,
              defaultViewport: null
            });
            this.browser = attached;
            this.connectionMode = 'cdp-attached';
            this.cdpEndpoint = discovered.browserURL;
            this.activeBrand = /edg/i.test(discovered.browser || '') ? 'edge' : 'chrome';
            this.limitationNote = '';
            attached.on('disconnected', () => {
              this.browser = null;
              this.activePage = null;
              this.connectionMode = 'disconnected';
            });
            return attached;
          } catch {
            // Fall through cleanly to persistent managed profile
          }
        }

        // 2. Determine installed browsers preferring user's Windows default browser
        const installed = this.detectInstalledBrowsers();
        if (installed.length === 0) {
          throw new Error(
            'Neither Google Chrome nor Microsoft Edge was found on this Windows PC. Please install Chrome or Edge to use browser automation.'
          );
        }

        const runningNormalBrowser = await this.isAnyDesktopBrowserRunningWithoutCdp();
        this.limitationNote = runningNormalBrowser
          ? 'Detected an existing browser session running without a CDP remote-debugging port (9222/9229). Standard Chrome/Edge windows cannot be inspected externally unless launched with remote debugging, so JARVIS attached its persistent session profile to preserve your logins cleanly.'
          : '';

        const preferredBrand = await this.detectDefaultBrowserBrand();
        const ordered = orderBrowserCandidates(installed, preferredBrand);

        let lastLaunchError: unknown = null;
        for (const candidate of ordered) {
          try {
            const launched = await puppeteer.launch({
              executablePath: candidate.path,
              headless: false,
              defaultViewport: null,
              userDataDir: this.persistentProfileDir,
              args: [
                '--no-first-run',
                '--no-default-browser-check',
                '--start-maximized',
                '--remote-debugging-port=9222',
                '--disable-blink-features=AutomationControlled'
              ],
              ignoreDefaultArgs: ['--enable-automation']
            });

            this.browser = launched;
            this.activeBrand = candidate.brand;
            this.connectionMode = 'managed-profile';
            this.cdpEndpoint = 'http://127.0.0.1:9222';
            launched.on('disconnected', () => {
              this.browser = null;
              this.activePage = null;
              this.connectionMode = 'disconnected';
            });
            return launched;
          } catch (err) {
            lastLaunchError = err;
          }
        }

        throw new Error(
          `Failed to start ${ordered.map(c => c.brand).join(' or ')}: ${String((lastLaunchError as Error)?.message || lastLaunchError)}`
        );
      } finally {
        this.browserPromise = null;
      }
    })();

    return this.browserPromise;
  }

  private async safeNavigate(browser: Browser, targetPage: Page, rawUrl: string, timeoutMs = 18000): Promise<Page> {
    const targetUrl = normalizeUrlInput(rawUrl);
    const wantedHost = normalizeHostname(targetUrl);
    const isInternalNewTab = (u: string) => /^(?:chrome|edge|devtools|chrome-extension):/i.test(String(u || ''));

    // Navigating away from internal pages (chrome://newtab, edge://newtab) swaps renderer processes in Chromium
    // and can raise "Navigating frame was detached" in Puppeteer. Replace with one clean tab and close the old internal tab.
    let active: Page = targetPage;
    const currentUrl = active.isClosed() ? '' : active.url();
    if (active.isClosed() || isInternalNewTab(currentUrl)) {
      const oldInternalPage = !active.isClosed() ? active : null;
      active = await browser.newPage();
      if (oldInternalPage && oldInternalPage !== active) {
        await oldInternalPage.close?.().catch(() => {});
      }
    }

    const matchesTargetHost = (urlStr: string) => {
      const curHost = normalizeHostname(urlStr);
      return Boolean(
        curHost &&
          wantedHost &&
          (curHost === wantedHost || curHost.endsWith('.' + wantedHost) || wantedHost.endsWith('.' + curHost))
      );
    };

    try {
      await active.goto(targetUrl, {waitUntil: 'domcontentloaded', timeout: Math.max(timeoutMs, 15000)});
      return active;
    } catch (err: any) {
      const msg = String(err?.message || err);
      const isSoftNavFailure = /timeout|detached|execution context was destroyed|target closed|session closed/i.test(msg);
      if (!isSoftNavFailure) throw err;

      // Allow any in-flight redirect or renderer swap a brief settle window, then check real URL state.
      await new Promise(r => setTimeout(r, 350));

      if (!active.isClosed()) {
        if (matchesTargetHost(active.url()) || /^https?:\/\//i.test(active.url())) {
          return active;
        }
      }

      const livePages = (await browser.pages().catch(() => [])).filter(p => !p.isClosed());
      const committed = livePages.find(p => matchesTargetHost(p.url()));
      if (committed) {
        if (committed !== active && !active.isClosed() && isBlankOrNewTabUrl(active.url())) {
          await active.close?.().catch(() => {});
        }
        return committed;
      }

      // If the original tab is still alive on about:blank, retry navigation on THAT SAME tab
      // so we NEVER spawn a duplicate second tab for Gmail or YouTube.
      if (!active.isClosed() && !/detached|target closed|session closed/i.test(msg)) {
        try {
          await active.goto(targetUrl, {waitUntil: 'domcontentloaded', timeout: Math.max(timeoutMs, 15000)});
          return active;
        } catch (err2: any) {
          await new Promise(r => setTimeout(r, 350));
          if (!active.isClosed() && /^https?:\/\//i.test(active.url())) {
            return active;
          }
          throw err2;
        }
      }

      // Only allocate a replacement tab if the original tab actually closed or detached.
      const replacement = await browser.newPage();
      try {
        await replacement.goto(targetUrl, {waitUntil: 'domcontentloaded', timeout: Math.max(timeoutMs, 15000)});
        return replacement;
      } catch (err2: any) {
        await new Promise(r => setTimeout(r, 350));
        if (!replacement.isClosed() && /^https?:\/\//i.test(replacement.url())) {
          return replacement;
        }
        throw err2;
      }
    }
  }

  private async resolveTabForTarget(
    targetUrl: string,
    options: {allowNavigateSameHost?: boolean; preserveExactPath?: boolean} = {}
  ): Promise<{page: Page; decision: ReturnType<typeof chooseTabForTarget>; browser: Browser}> {
    const browser = await this.getBrowser();
    const pages = (await browser.pages()).filter(p => !p.isClosed());

    const tabMeta: TabCandidate[] = await Promise.all(
      pages.map(async (p, index) => ({
        index,
        url: p.url(),
        title: await p.title().catch(() => '')
      }))
    );

    const decision = chooseTabForTarget(tabMeta, targetUrl, options);

    if (decision.tabIndex !== null && pages[decision.tabIndex]) {
      let targetPage = pages[decision.tabIndex];
      if (decision.action === 'navigate_existing' || decision.action === 'use_blank') {
        targetPage = await this.safeNavigate(browser, targetPage, targetUrl, 18000);
      }
      this.activePage = targetPage;
      await targetPage.bringToFront().catch(() => {});
      void this.focusBrowserOsWindow();
      return {page: targetPage, decision, browser};
    }

    const newPage = await browser.newPage();
    const navigatedPage = await this.safeNavigate(browser, newPage, targetUrl, 18000);
    this.activePage = navigatedPage;
    await navigatedPage.bringToFront().catch(() => {});
    void this.focusBrowserOsWindow();
    return {page: navigatedPage, decision, browser};
  }

  private async getActiveOrBlankPage(): Promise<Page> {
    const browser = await this.getBrowser();
    const pages = (await browser.pages()).filter(p => !p.isClosed());
    if (this.activePage && !this.activePage.isClosed()) {
      return this.activePage;
    }
    const page = pages[pages.length - 1] || (await browser.newPage());
    this.activePage = page;
    return page;
  }

  public async openWebsite(url: string): Promise<{
    status: string;
    url: string;
    title: string;
    reusedTab: boolean;
    reloaded: boolean;
    connectionMode: string;
    actualState: string;
  }> {
    const targetUrl = normalizeUrlInput(url);
    const {page, decision} = await this.resolveTabForTarget(targetUrl, {
      allowNavigateSameHost: false,
      preserveExactPath: true
    });
    const title = await page.title().catch(() => targetUrl);
    const reusedTab = decision.action === 'focus_existing' || decision.action === 'navigate_existing';
    const reloaded = decision.action === 'navigate_existing';
    const host = normalizeHostname(page.url()) || normalizeHostname(targetUrl);

    return {
      status: decision.action === 'focus_existing' ? 'focused' : 'opened',
      url: page.url(),
      title,
      reusedTab,
      reloaded,
      connectionMode: this.connectionMode,
      actualState:
        decision.action === 'focus_existing'
          ? `Switched to existing ${host} tab (${title || host})`
          : `Opened ${host} in ${this.activeBrand || 'browser'} (${title || host})`
    };
  }

  public async openOrFocusWhatsApp(): Promise<{
    status: string;
    url: string;
    title: string;
    reusedTab: boolean;
    reloaded: boolean;
    loginRequired: boolean;
    connectionMode: string;
    actualState: string;
  }> {
    const {page, decision} = await this.resolveTabForTarget('https://web.whatsapp.com', {
      preserveExactPath: true
    });
    const reusedTab = decision.action === 'focus_existing';
    const loginRequired = await page
      .evaluate(() => Boolean(document.querySelector('canvas[aria-label*="Scan"], [data-testid="qrcode"]')))
      .catch(() => false);
    return {
      status: loginRequired ? 'login_required' : reusedTab ? 'focused' : 'opened',
      url: page.url(),
      title: (await page.title().catch(() => '')) || 'WhatsApp Web',
      reusedTab,
      reloaded: false,
      loginRequired,
      connectionMode: this.connectionMode,
      actualState: loginRequired
        ? 'WhatsApp Web is open, but QR code sign-in is required.'
        : reusedTab
        ? 'WhatsApp Web is already open. Switched to that tab without reloading.'
        : 'Opened WhatsApp Web in a new browser tab.'
    };
  }

  public async findWhatsAppChat(contact: string): Promise<{
    status: 'found' | 'searched' | 'login_required';
    contact: string;
    reusedTab: boolean;
    url: string;
    actualState: string;
  }> {
    const wa = await this.openOrFocusWhatsApp();
    const page = this.activePage!;

    // Brief settle wait so WhatsApp Web DOM is ready if just opened
    await page
      .waitForSelector('div[contenteditable="true"], canvas[aria-label*="Scan"], [data-testid="qrcode"]', {
        timeout: 8000
      })
      .catch(() => {});

    const qrPresent = await page
      .evaluate(() => Boolean(document.querySelector('canvas[aria-label*="Scan"], [data-testid="qrcode"]')))
      .catch(() => false);

    if (qrPresent) {
      return {
        status: 'login_required',
        contact,
        reusedTab: wa.reusedTab,
        url: page.url(),
        actualState: 'WhatsApp Web is open, but QR code login is required before searching chats.'
      };
    }

    const searchSelectors = [
      'div[contenteditable="true"][data-tab="3"]',
      'div[role="textbox"][aria-label*="Search"]',
      'div[contenteditable="true"][title*="Search"]',
      'div[contenteditable="true"]'
    ];

    let searchInput = null;
    for (const sel of searchSelectors) {
      searchInput = await page.$(sel);
      if (searchInput) break;
    }

    if (!searchInput) {
      return {
        status: 'searched',
        contact,
        reusedTab: wa.reusedTab,
        url: page.url(),
        actualState: 'Switched to WhatsApp Web tab, but chat search box is not yet interactive.'
      };
    }

    await searchInput.click().catch(() => {});
    await page.keyboard.down('Control').catch(() => {});
    await page.keyboard.press('KeyA').catch(() => {});
    await page.keyboard.up('Control').catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
    await page.keyboard.type(contact, {delay: 20});

    await new Promise(r => setTimeout(r, 900));

    const matchedTitle = await page
      .evaluate((query: string) => {
        const lower = query.toLowerCase();
        const spans = Array.from(document.querySelectorAll('#pane-side span[title], [data-testid="cell-frame-title"] span[title]'));
        const hit = spans.find(el => (el.getAttribute('title') || el.textContent || '').toLowerCase().includes(lower));
        if (hit) {
          (hit as HTMLElement).click();
          return hit.getAttribute('title') || hit.textContent || query;
        }
        return null;
      }, contact)
      .catch(() => null);

    return {
      status: matchedTitle ? 'found' : 'searched',
      contact: matchedTitle || contact,
      reusedTab: wa.reusedTab,
      url: page.url(),
      actualState: matchedTitle
        ? `Opened WhatsApp Web tab and selected chat with ${matchedTitle}.`
        : `Opened WhatsApp Web tab and filtered chat search for "${contact}".`
    };
  }

  public async openOrFocusGmail(): Promise<{
    status: string;
    url: string;
    title: string;
    reusedTab: boolean;
    reloaded: boolean;
    loginRequired: boolean;
    connectionMode: string;
    actualState: string;
  }> {
    const {page, decision} = await this.resolveTabForTarget('https://mail.google.com', {
      preserveExactPath: true
    });
    const reusedTab = decision.action === 'focus_existing';
    const curUrl = page.url();
    const title = (await page.title().catch(() => '')) || 'Gmail';
    const loginRequired = /accounts\.google\.com/i.test(curUrl) || /\bsign\s+in\b/i.test(title);
    return {
      status: loginRequired ? 'login_required' : reusedTab ? 'focused' : 'opened',
      url: curUrl,
      title,
      reusedTab,
      reloaded: false,
      loginRequired,
      connectionMode: this.connectionMode,
      actualState: loginRequired
        ? 'Gmail tab is open, but Google account sign-in is required.'
        : reusedTab
        ? 'Gmail is already open. Switched to that tab without reloading.'
        : 'Opened Gmail in a new browser tab.'
    };
  }

  public async searchGoogle(query: string): Promise<{
    status: string;
    query: string;
    title: string;
    reusedTab: boolean;
    topResults: Array<{title: string; url: string}>;
  }> {
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    const {page, decision} = await this.resolveTabForTarget(searchUrl, {allowNavigateSameHost: true});
    const title = await page.title().catch(() => query);

    const topResults = await page
      .evaluate(() => {
        const links = Array.from(document.querySelectorAll('h3')).slice(0, 5);
        return links
          .map(h3 => {
            const anchor = h3.closest('a');
            return {
              title: h3.innerText || '',
              url: anchor ? anchor.href : ''
            };
          })
          .filter(r => Boolean(r.title && r.url));
      })
      .catch(() => []);

    return {
      status: 'searched',
      query,
      title,
      reusedTab: decision.action === 'navigate_existing',
      topResults
    };
  }

  public async searchYouTube(query: string): Promise<{
    status: string;
    query: string;
    reusedTab: boolean;
    results: Array<{title: string; url: string}>;
  }> {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const {page, decision} = await this.resolveTabForTarget(searchUrl, {allowNavigateSameHost: true});

    await page.waitForSelector('ytd-video-renderer a#video-title', {timeout: 5500}).catch(() => {});

    const results = await page
      .evaluate(() => {
        const items = Array.from(document.querySelectorAll('ytd-video-renderer a#video-title, #contents ytd-video-renderer a#video-title')).slice(0, 6);
        return items
          .map(a => ({
            title: ((a as HTMLElement).innerText || a.getAttribute('title') || '').trim(),
            url: (a as HTMLAnchorElement).href || ''
          }))
          .filter(x => Boolean(x.title && x.url));
      })
      .catch(() => []);

    return {
      status: 'searched',
      query,
      reusedTab: decision.action === 'navigate_existing',
      results
    };
  }

  public async playYouTube(songOrQuery: string): Promise<BrowserSearchResult> {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(songOrQuery)}`;
    const {page, decision} = await this.resolveTabForTarget(searchUrl, {allowNavigateSameHost: true});

    await page.waitForSelector('ytd-video-renderer a#video-title', {timeout: 6000}).catch(() => {});

    const targetVideo = await page
      .evaluate(() => {
        const items = Array.from(document.querySelectorAll('ytd-video-renderer a#video-title')) as HTMLAnchorElement[];
        const realVideo = items.find(a => a.href && /\/watch\?v=/i.test(a.href)) || items[0];
        if (realVideo && realVideo.href) {
          return {title: (realVideo.innerText || realVideo.getAttribute('title') || 'YouTube Video').trim(), url: realVideo.href};
        }
        return null;
      })
      .catch(() => null);

    if (!targetVideo) {
      return {
        title: songOrQuery,
        url: page.url(),
        status: 'searched',
        reusedTab: decision.action === 'navigate_existing',
        error: `Could not identify a playable video result for "${songOrQuery}". Search results page remains open.`
      };
    }

    const browser = await this.getBrowser();
    const watchPage = await this.safeNavigate(browser, page, targetVideo.url, 15000);
    this.activePage = watchPage;
    await watchPage.bringToFront().catch(() => {});
    void this.focusBrowserOsWindow();

    await watchPage.waitForSelector('video', {timeout: 5000}).catch(() => {});
    await new Promise(r => setTimeout(r, 600));

    const playback = await watchPage
      .evaluate(async () => {
        const v = document.querySelector('video') as HTMLVideoElement | null;
        if (!v) return {hasVideo: false, paused: true, currentTime: 0};
        if (v.paused) {
          try {
            await v.play();
          } catch {}
        }
        return {
          hasVideo: true,
          paused: v.paused,
          currentTime: Math.round(v.currentTime),
          duration: Math.round(v.duration || 0)
        };
      })
      .catch(() => ({hasVideo: false, paused: true, currentTime: 0}));

    const finalTitle = await watchPage.title().catch(() => targetVideo.title);

    return {
      title: finalTitle.replace(/- YouTube$/i, '').trim() || targetVideo.title,
      url: watchPage.url(),
      status: playback.hasVideo && !playback.paused ? 'playing' : 'opened',
      playbackTime: playback.currentTime,
      reusedTab: decision.action === 'navigate_existing'
    };
  }

  public async playYouTubeMusic(songOrQuery: string): Promise<BrowserSearchResult> {
    const searchUrl = `https://music.youtube.com/search?q=${encodeURIComponent(songOrQuery)}`;
    const {page, decision} = await this.resolveTabForTarget(searchUrl, {allowNavigateSameHost: true});

    await page
      .waitForSelector('ytmusic-responsive-list-item-renderer #play-button, ytmusic-card-shelf-renderer #play-button, ytmusic-responsive-list-item-renderer a', {
        timeout: 6000
      })
      .catch(() => {});

    await page
      .evaluate(() => {
        const playBtn = document.querySelector(
          'ytmusic-responsive-list-item-renderer #play-button, ytmusic-card-shelf-renderer #play-button, ytd-video-renderer a#video-title, ytmusic-responsive-list-item-renderer a'
        ) as HTMLElement | null;
        if (playBtn) {
          playBtn.click();
          return true;
        }
        return false;
      })
      .catch(() => false);

    await page.waitForSelector('video', {timeout: 4500}).catch(() => {});
    await new Promise(r => setTimeout(r, 700));

    const playback = await page
      .evaluate(async () => {
        const v = document.querySelector('video') as HTMLVideoElement | null;
        if (!v) return {hasVideo: false, paused: true, currentTime: 0};
        if (v.paused) {
          try {
            await v.play();
          } catch {}
        }
        return {
          hasVideo: true,
          paused: v.paused,
          currentTime: Math.round(v.currentTime),
          duration: Math.round(v.duration || 0)
        };
      })
      .catch(() => ({hasVideo: false, paused: true, currentTime: 0}));

    const title = await page.title().catch(() => songOrQuery);

    return {
      title: title.replace(/- YouTube Music$/i, '').trim() || songOrQuery,
      url: page.url(),
      status: playback.hasVideo && !playback.paused ? 'playing' : 'opened',
      playbackTime: playback.currentTime,
      reusedTab: decision.action === 'navigate_existing'
    };
  }

  public async switchTab(query: string): Promise<{
    found: boolean;
    title?: string;
    url?: string;
    connectionMode: string;
    actualState: string;
  }> {
    const browser = await this.getBrowser();
    const pages = (await browser.pages()).filter(p => !p.isClosed());
    const cleaned = String(query || '')
      .trim()
      .replace(/^(?:the|my)\s+/i, '')
      .replace(/\s+tab$/i, '')
      .trim()
      .toLowerCase();

    const hostHints: Record<string, string[]> = {
      whatsapp: ['web.whatsapp.com', 'whatsapp'],
      'whatsapp web': ['web.whatsapp.com', 'whatsapp'],
      gmail: ['mail.google.com', 'gmail'],
      youtube: ['youtube.com', 'youtube'],
      google: ['google.com', 'google'],
      github: ['github.com', 'github']
    };
    const needles = hostHints[cleaned] || [cleaned];

    for (const p of pages) {
      const url = p.url();
      const title = await p.title().catch(() => '');
      const hayUrl = url.toLowerCase();
      const hayTitle = title.toLowerCase();
      if (needles.some(n => n && (hayUrl.includes(n) || hayTitle.includes(n)))) {
        this.activePage = p;
        await p.bringToFront().catch(() => {});
        void this.focusBrowserOsWindow();
        return {
          found: true,
          title,
          url,
          connectionMode: this.connectionMode,
          actualState: `Switched to open tab: ${title || url}`
        };
      }
    }

    return {
      found: false,
      connectionMode: this.connectionMode,
      actualState: `No open browser tab matched "${query}".`
    };
  }

  public async inspectPage(mode: 'summary' | 'search' | 'tabs', searchPhrase?: string): Promise<Record<string, unknown>> {
    const page = await this.getActiveOrBlankPage();
    const title = await page.title().catch(() => '');
    const url = page.url();

    if (mode === 'tabs') {
      const browser = await this.getBrowser();
      const pages = (await browser.pages()).filter(p => !p.isClosed());
      const tabList = await Promise.all(
        pages.map(async (p, idx) => ({
          index: idx,
          title: await p.title().catch(() => 'Untitled'),
          url: p.url(),
          active: p === page
        }))
      );
      return {title, url, tabs: tabList, connectionMode: this.connectionMode};
    }

    if (mode === 'search' && searchPhrase) {
      const occurrences = await page
        .evaluate((term: string) => {
          const text = document.body ? document.body.innerText : '';
          const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(escaped, 'gi');
          const matches = text.match(regex);
          return {
            term,
            matchCount: matches ? matches.length : 0,
            sample: text.slice(0, 800)
          };
        }, searchPhrase)
        .catch(() => ({term: searchPhrase, matchCount: 0, sample: ''}));
      return {title, url, ...occurrences};
    }

    const textSnippet = await page
      .evaluate(() => {
        if (!document.body) return '';
        const clone = document.body.cloneNode(true) as HTMLElement;
        const scripts = clone.querySelectorAll('script, style, noscript, svg');
        scripts.forEach(s => s.remove());
        const raw = clone.innerText || '';
        return raw.replace(/\s+/g, ' ').trim().slice(0, 2500);
      })
      .catch(() => '');

    return {
      title,
      url,
      summary: textSnippet.slice(0, 1500),
      characterCount: textSnippet.length
    };
  }

  public async navigate(
    action: 'back' | 'forward' | 'reload' | 'new_tab' | 'close_tab',
    url?: string
  ): Promise<{status: string; currentUrl: string}> {
    const browser = await this.getBrowser();
    const page = await this.getActiveOrBlankPage();

    switch (action) {
      case 'back':
        await page.goBack().catch(() => {});
        break;
      case 'forward':
        await page.goForward().catch(() => {});
        break;
      case 'reload':
        await page.reload().catch(() => {});
        break;
      case 'new_tab': {
        let newP = await browser.newPage();
        if (url) {
          newP = await this.safeNavigate(browser, newP, url, 12000);
        }
        this.activePage = newP;
        await newP.bringToFront().catch(() => {});
        void this.focusBrowserOsWindow();
        break;
      }
      case 'close_tab': {
        await page.close().catch(() => {});
        const remaining = (await browser.pages()).filter(p => !p.isClosed());
        this.activePage = remaining[remaining.length - 1] || null;
        break;
      }
    }

    const cur = this.activePage && !this.activePage.isClosed() ? this.activePage.url() : 'about:blank';
    return {status: 'ok', currentUrl: cur};
  }

  public async close(): Promise<void> {
    if (this.browser) {
      try {
        if (this.connectionMode === 'cdp-attached') {
          await this.browser.disconnect();
        } else {
          await this.browser.close();
        }
      } catch {}
      this.browser = null;
      this.activePage = null;
      this.connectionMode = 'disconnected';
    }
  }
}

let browserServiceInstance: BrowserService | null = null;
export function getBrowserService(): BrowserService {
  if (!browserServiceInstance) {
    browserServiceInstance = new BrowserService();
  }
  return browserServiceInstance;
}
