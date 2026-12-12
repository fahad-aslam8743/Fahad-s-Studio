export type BrowserBrand = 'chrome' | 'edge';

export interface TabCandidate {
  index: number;
  url: string;
  title?: string;
}

export interface TabSelectionDecision {
  action: 'focus_existing' | 'navigate_existing' | 'use_blank' | 'open_new';
  tabIndex: number | null;
  reason: string;
}

export function normalizeUrlInput(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'about:blank';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return 'https://' + trimmed;
}

export function normalizeHostname(urlStr: string): string {
  try {
    const parsed = new URL(normalizeUrlInput(urlStr));
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isBlankOrNewTabUrl(urlStr: string): boolean {
  const u = String(urlStr || '').trim().toLowerCase();
  return (
    !u ||
    u === 'about:blank' ||
    u.startsWith('chrome://newtab') ||
    u.startsWith('edge://newtab') ||
    u.startsWith('chrome://new-tab-page')
  );
}

export function isStatefulWebAppUrl(urlStr: string): boolean {
  const host = normalizeHostname(urlStr);
  return host === 'web.whatsapp.com' || host === 'mail.google.com';
}

export function parseDefaultBrowserProgId(rawOutput: string): BrowserBrand | null {
  const text = String(rawOutput || '').toLowerCase();
  if (text.includes('chromehtml')) return 'chrome';
  if (text.includes('msedgehtm')) return 'edge';
  return null;
}

export function orderBrowserCandidates(
  installed: Array<{brand: BrowserBrand; path: string}>,
  preferredBrand: BrowserBrand | null
): Array<{brand: BrowserBrand; path: string}> {
  if (!preferredBrand) return [...installed];
  const preferred = installed.filter(b => b.brand === preferredBrand);
  const others = installed.filter(b => b.brand !== preferredBrand);
  return [...preferred, ...others];
}

export function chooseTabForTarget(
  tabs: TabCandidate[],
  targetUrl: string,
  options: {allowNavigateSameHost?: boolean; preserveExactPath?: boolean} = {}
): TabSelectionDecision {
  const normalizedTarget = normalizeUrlInput(targetUrl);
  const targetHost = normalizeHostname(normalizedTarget);
  let targetParsed: URL | null = null;
  try {
    targetParsed = new URL(normalizedTarget);
  } catch {}

  const targetIsRoot =
    Boolean(targetParsed) &&
    (targetParsed!.pathname === '/' || targetParsed!.pathname === '') &&
    !targetParsed!.search &&
    !targetParsed!.hash;

  // 1. Always preserve and focus stateful apps (WhatsApp Web / Gmail) without reloading
  if (targetHost === 'web.whatsapp.com' || targetHost === 'mail.google.com') {
    const existingStateful = tabs.find(t => normalizeHostname(t.url) === targetHost);
    if (existingStateful) {
      return {
        action: 'focus_existing',
        tabIndex: existingStateful.index,
        reason: `Reusing active ${targetHost} tab without reloading`
      };
    }
  }

  // 2. Check existing non-blank tabs matching the target hostname
  if (targetHost) {
    const sameHostTabs = tabs.filter(t => normalizeHostname(t.url) === targetHost);
    if (sameHostTabs.length > 0) {
      // Exact URL match?
      const exact = sameHostTabs.find(t => {
        try {
          const cur = new URL(normalizeUrlInput(t.url));
          return (
            cur.hostname.replace(/^www\./, '') === targetHost &&
            cur.pathname.replace(/\/+$/, '') === (targetParsed?.pathname || '').replace(/\/+$/, '') &&
            cur.search === (targetParsed?.search || '')
          );
        } catch {
          return false;
        }
      });
      if (exact) {
        return {
          action: 'focus_existing',
          tabIndex: exact.index,
          reason: `Focused already-open tab for ${targetHost}`
        };
      }

      // Root open request ("open youtube", "open google") when a tab on that domain is already open
      if (targetIsRoot || options.preserveExactPath) {
        return {
          action: 'focus_existing',
          tabIndex: sameHostTabs[0].index,
          reason: `Focused existing ${targetHost} tab`
        };
      }

      // Specific query/action on non-stateful site (e.g., searching YouTube or Google)
      if (options.allowNavigateSameHost !== false && !isStatefulWebAppUrl(normalizedTarget)) {
        return {
          action: 'navigate_existing',
          tabIndex: sameHostTabs[0].index,
          reason: `Reusing existing ${targetHost} tab for navigation`
        };
      }
    }
  }

  // 3. Reuse an idle blank/new-tab page before spawning another tab
  const blankTab = tabs.find(t => isBlankOrNewTabUrl(t.url));
  if (blankTab) {
    return {
      action: 'use_blank',
      tabIndex: blankTab.index,
      reason: 'Reusing open blank tab'
    };
  }

  // 4. Open a fresh tab so active tabs (WhatsApp/Gmail/other sites) are never overwritten
  return {
    action: 'open_new',
    tabIndex: null,
    reason: 'Opening new browser tab to preserve existing open tabs'
  };
}

export async function probeCdpEndpoint(
  candidates: string[],
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 350
): Promise<{browserURL: string; webSocketDebuggerUrl?: string; browser?: string} | null> {
  for (const base of candidates) {
    const clean = String(base || '').replace(/\/+$/, '');
    if (!clean) continue;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetchImpl(`${clean}/json/version`, {signal: controller.signal});
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = (await res.json().catch(() => ({}))) as {
        webSocketDebuggerUrl?: string;
        Browser?: string;
      };
      if (data?.webSocketDebuggerUrl || data?.Browser) {
        return {
          browserURL: clean,
          webSocketDebuggerUrl: data.webSocketDebuggerUrl,
          browser: data.Browser
        };
      }
    } catch {
      // Port not listening — continue probing
    }
  }
  return null;
}
