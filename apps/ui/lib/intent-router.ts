export interface WebsiteAlias {
  url: string;
  name: string;
  host: string;
  tool?: 'whatsapp_open' | 'gmail_open' | 'browser_open';
}

export const WEBSITE_ALIASES: Record<string, WebsiteAlias> = {
  youtube: {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  youtuube: {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  youtbe: {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  yt: {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  'یوٹیوب': {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  'یو ٹیوب': {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  'یوٹوب': {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  'یوٹیوب پر': {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  'यूट्यूब': {url: 'https://www.youtube.com', name: 'YouTube', host: 'youtube.com', tool: 'browser_open'},
  'youtube music': {url: 'https://music.youtube.com', name: 'YouTube Music', host: 'music.youtube.com', tool: 'browser_open'},
  'yt music': {url: 'https://music.youtube.com', name: 'YouTube Music', host: 'music.youtube.com', tool: 'browser_open'},
  'یوٹیوب میوزک': {url: 'https://music.youtube.com', name: 'YouTube Music', host: 'music.youtube.com', tool: 'browser_open'},
  whatsapp: {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  watsapp: {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  whatapp: {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  'whatsapp web': {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  'web whatsapp': {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  'wa web': {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  'واٹس ایپ': {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  'واٹس ایپ ویب': {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  'وٹس ایپ': {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  'व्हाट्सएप': {url: 'https://web.whatsapp.com', name: 'WhatsApp Web', host: 'web.whatsapp.com', tool: 'whatsapp_open'},
  gmail: {url: 'https://mail.google.com', name: 'Gmail', host: 'mail.google.com', tool: 'gmail_open'},
  gamil: {url: 'https://mail.google.com', name: 'Gmail', host: 'mail.google.com', tool: 'gmail_open'},
  'google mail': {url: 'https://mail.google.com', name: 'Gmail', host: 'mail.google.com', tool: 'gmail_open'},
  mail: {url: 'https://mail.google.com', name: 'Gmail', host: 'mail.google.com', tool: 'gmail_open'},
  email: {url: 'https://mail.google.com', name: 'Gmail', host: 'mail.google.com', tool: 'gmail_open'},
  'جی میل': {url: 'https://mail.google.com', name: 'Gmail', host: 'mail.google.com', tool: 'gmail_open'},
  'ای میل': {url: 'https://mail.google.com', name: 'Gmail', host: 'mail.google.com', tool: 'gmail_open'},
  'जीमेल': {url: 'https://mail.google.com', name: 'Gmail', host: 'mail.google.com', tool: 'gmail_open'},
  google: {url: 'https://www.google.com', name: 'Google', host: 'google.com', tool: 'browser_open'},
  goggle: {url: 'https://www.google.com', name: 'Google', host: 'google.com', tool: 'browser_open'},
  'گوگل': {url: 'https://www.google.com', name: 'Google', host: 'google.com', tool: 'browser_open'},
  'गूगल': {url: 'https://www.google.com', name: 'Google', host: 'google.com', tool: 'browser_open'},
  facebook: {url: 'https://www.facebook.com', name: 'Facebook', host: 'facebook.com', tool: 'browser_open'},
  fb: {url: 'https://www.facebook.com', name: 'Facebook', host: 'facebook.com', tool: 'browser_open'},
  'فیس بک': {url: 'https://www.facebook.com', name: 'Facebook', host: 'facebook.com', tool: 'browser_open'},
  instagram: {url: 'https://www.instagram.com', name: 'Instagram', host: 'instagram.com', tool: 'browser_open'},
  insta: {url: 'https://www.instagram.com', name: 'Instagram', host: 'instagram.com', tool: 'browser_open'},
  ig: {url: 'https://www.instagram.com', name: 'Instagram', host: 'instagram.com', tool: 'browser_open'},
  'انسٹاگرام': {url: 'https://www.instagram.com', name: 'Instagram', host: 'instagram.com', tool: 'browser_open'},
  twitter: {url: 'https://x.com', name: 'X (Twitter)', host: 'x.com', tool: 'browser_open'},
  'x.com': {url: 'https://x.com', name: 'X (Twitter)', host: 'x.com', tool: 'browser_open'},
  github: {url: 'https://github.com', name: 'GitHub', host: 'github.com', tool: 'browser_open'},
  'گٹ ہب': {url: 'https://github.com', name: 'GitHub', host: 'github.com', tool: 'browser_open'},
  linkedin: {url: 'https://www.linkedin.com', name: 'LinkedIn', host: 'linkedin.com', tool: 'browser_open'},
  chatgpt: {url: 'https://chatgpt.com', name: 'ChatGPT', host: 'chatgpt.com', tool: 'browser_open'},
  'چیٹ جی پی ٹی': {url: 'https://chatgpt.com', name: 'ChatGPT', host: 'chatgpt.com', tool: 'browser_open'},
  gemini: {url: 'https://gemini.google.com', name: 'Gemini', host: 'gemini.google.com', tool: 'browser_open'},
  netflix: {url: 'https://www.netflix.com', name: 'Netflix', host: 'netflix.com', tool: 'browser_open'},
  'نیٹ فلکس': {url: 'https://www.netflix.com', name: 'Netflix', host: 'netflix.com', tool: 'browser_open'},
  reddit: {url: 'https://www.reddit.com', name: 'Reddit', host: 'reddit.com', tool: 'browser_open'},
  stackoverflow: {url: 'https://stackoverflow.com', name: 'Stack Overflow', host: 'stackoverflow.com', tool: 'browser_open'},
  'stack overflow': {url: 'https://stackoverflow.com', name: 'Stack Overflow', host: 'stackoverflow.com', tool: 'browser_open'},
  wikipedia: {url: 'https://www.wikipedia.org', name: 'Wikipedia', host: 'wikipedia.org', tool: 'browser_open'},
  'ویکیپیڈیا': {url: 'https://www.wikipedia.org', name: 'Wikipedia', host: 'wikipedia.org', tool: 'browser_open'},
  'spotify web': {url: 'https://open.spotify.com', name: 'Spotify Web', host: 'open.spotify.com', tool: 'browser_open'}
};

export const DESKTOP_APP_ALIASES: Record<string, string> = {
  'vs code': 'vs code',
  'vs cod': 'vs code',
  vscod: 'vs code',
  'vs-code': 'vs code',
  vscode: 'vs code',
  'visual studio code': 'vs code',
  'visual studio cod': 'vs code',
  'vs studio code': 'vs code',
  'code editor': 'vs code',
  code: 'vs code',
  'وی ایس کوڈ': 'vs code',
  'ویژول اسٹوڈیو کوڈ': 'vs code',
  chrome: 'google chrome',
  'google chrome': 'google chrome',
  'کروم': 'google chrome',
  'گوگل کروم': 'google chrome',
  edge: 'microsoft edge',
  'microsoft edge': 'microsoft edge',
  msedge: 'microsoft edge',
  notepad: 'notepad',
  note: 'notepad',
  'نوٹ پیڈ': 'notepad',
  calculator: 'calculator',
  calc: 'calculator',
  'کیلکولیٹر': 'calculator',
  explorer: 'file explorer',
  'file explorer': 'file explorer',
  files: 'file explorer',
  'فائل ایکسپلورر': 'file explorer',
  terminal: 'terminal',
  'windows terminal': 'terminal',
  'ٹرمینل': 'terminal',
  cmd: 'cmd',
  'command prompt': 'cmd',
  powershell: 'powershell',
  'task manager': 'task manager',
  taskmgr: 'task manager',
  paint: 'paint',
  mspaint: 'paint',
  settings: 'settings',
  'سیٹنگز': 'settings',
  'control panel': 'control panel',
  camera: 'camera',
  'کیمرہ': 'camera'
};

export type ResolvedIntent =
  | {kind: 'website_open'; url: string; siteName: string; tool: 'whatsapp_open' | 'gmail_open' | 'browser_open'}
  | {kind: 'desktop_app'; appName: string; workspaceQuery?: string}
  | {kind: 'find_or_focus_app'; appName: string}
  | {
      kind: 'window_control';
      action: 'maximize' | 'minimize' | 'restore' | 'focus' | 'close' | 'left' | 'right' | 'minimize_all' | 'restore_all' | 'always_on_top' | 'monitor_next';
      target?: string;
    }
  | {kind: 'youtube_play'; query: string; openFirst?: boolean}
  | {kind: 'youtube_music_play'; query: string}
  | {kind: 'youtube_search'; query: string}
  | {kind: 'google_search'; query: string}
  | {kind: 'whatsapp_find_chat'; contact: string}
  | {kind: 'whatsapp_compose'; contact: string; body?: string}
  | {kind: 'gmail_find_email'; query?: string; unread?: boolean}
  | {kind: 'browser_switch_tab'; query: string}
  | {kind: 'browser_list_tabs'}
  | {kind: 'browser_nav'; action: 'close_tab' | 'new_tab' | 'back' | 'forward' | 'reload'}
  | {kind: 'create_reminder'; title: string; timePhrase: string}
  | {kind: 'cancel_stop'}
  | {kind: 'compound_steps'; steps: string[]}
  | {kind: 'none'};

const STRIP_WEB_SUFFIX_RE = /\s+(?:on\s+(?:the\s+)?web|in\s+(?:the\s+)?(?:web\s+)?browser|on\s+(?:google\s+)?chrome|on\s+edge|in\s+(?:a\s+)?(?:new\s+)?tab|tab|website|site|page)\s*$/i;

export function normalizeWebsiteTarget(rawTarget: string): WebsiteAlias | null {
  let cleaned = String(rawTarget || '')
    .trim()
    .replace(/^(?:the|my|mera|meri|mere|ذرا|میرا|میری)\s+/iu, '')
    .replace(/\s+(?:ko|ka|ki|ke|par|pe|کو|کا|کی|کے|پر)\s*$/iu, '')
    .replace(/[.!?؟۔,]+$/u, '')
    .trim()
    .toLowerCase();

  if (!cleaned) return null;

  // Explicit desktop override ("whatsapp desktop app") must not hijack as website
  if (/\b(?:desktop\s+app|desktop|pc\s+app)\b/i.test(cleaned) || /(?:ڈیسک\s*ٹاپ\s*ایپ|ڈیسک\s*ٹاپ)/u.test(cleaned)) {
    return null;
  }

  if (WEBSITE_ALIASES[cleaned]) {
    return WEBSITE_ALIASES[cleaned];
  }

  cleaned = cleaned
    .replace(STRIP_WEB_SUFFIX_RE, '')
    .replace(/\s+(?:ko|ka|ki|ke|par|pe|کو|کا|کی|کے|پر|ویب\s+سائٹ|ویب|ٹیب|ایپ)\s*$/iu, '')
    .replace(/[.!?؟۔,]+$/u, '')
    .trim()
    .toLowerCase();

  if (!cleaned) return null;

  if (WEBSITE_ALIASES[cleaned]) {
    return WEBSITE_ALIASES[cleaned];
  }

  // Full URL
  if (/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(rawTarget.trim())) {
    const rawUrl = rawTarget.trim();
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
      if (host === 'web.whatsapp.com') return WEBSITE_ALIASES['whatsapp web'];
      if (host === 'mail.google.com') return WEBSITE_ALIASES.gmail;
      return {url: rawUrl, name: host, host, tool: 'browser_open'};
    } catch {
      return null;
    }
  }

  // Bare domain like "youtube.com", "github.com/trending", "openai.com"
  const domainMatch = /^([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|ai|dev|edu|gov|co|pk|uk|app)(?:\/[^\s]*)?)$/i.exec(cleaned);
  if (domainMatch) {
    const domain = domainMatch[1];
    const host = domain.split('/')[0].replace(/^www\./, '').toLowerCase();
    if (host === 'web.whatsapp.com') return WEBSITE_ALIASES['whatsapp web'];
    if (host === 'mail.google.com') return WEBSITE_ALIASES.gmail;
    return {
      url: 'https://' + domain,
      name: host,
      host,
      tool: 'browser_open'
    };
  }

  return null;
}

export function normalizeDesktopAppName(rawTarget: string): string | null {
  const cleaned = String(rawTarget || '')
    .trim()
    .replace(/^(?:the|my|mera|meri|mere|ذرا|میرا|میری)\s+/iu, '')
    .replace(/\s+(?:desktop\s+app|application|app|ko|window|کو|ونڈو|ایپ)\s*$/iu, '')
    .replace(/[.!?؟۔,]+$/u, '')
    .trim()
    .toLowerCase();

  if (!cleaned) return null;
  if (DESKTOP_APP_ALIASES[cleaned]) {
    return DESKTOP_APP_ALIASES[cleaned];
  }
  return null;
}

export function stripConversationalLead(rawMessage: string): string {
  let s = String(rawMessage || '').trim().replace(/[.!?؟۔,]+$/u, '').trim();
  if (!s) return '';

  // Never strip pure greetings like "hi jarvis" or "hey jarvis" into empty text
  const pureGreetingRe = /^(?:hi+|hello+|hey+|yo+|ok(?:ay)?|greetings|salam|salaam|سلام)\s+(?:jarvis|جاروس)$/iu;
  if (pureGreetingRe.test(s)) return s;

  const leadPatterns = [
    /^(?:(?:hey|hi+|hello+|yo+|ok(?:ay)?)\s*,?\s*)?(?:jarvis|جاروس)[\s,:،-]+(.+)$/iu,
    /^i\s+(?:said|told\s+you|asked(?:\s+you)?)(?:\s+to)?[\s,:-]+(.+)$/i,
    /^(?:please|pls|kindly|plz|پلیز|براہ\s+کرم|مہربانی\s+کر\s+کے|مہربانی\s+فرما\s+کر)[\s,:،-]+(.+)$/iu,
    /^(?:can\s+you|could\s+you|would\s+you|will\s+you)(?:\s+please)?[\s,:-]+(.+)$/i,
    /^(?:just|go\s+ahead\s+and|zara|bhai|yaar|yar|dost|mere\s+liye|meray\s+liye|ذرا|بھائی|یار|میرے\s+لیے)[\s,:،-]+(.+)$/iu,
    /^(?:kya\s+(?:tum|aap|ap)|کیا\s+(?:تم|آپ))\s+(?:mere\s+liye\s+|میرے\s+لیے\s+|ذرا\s+)?(.+)$/iu
  ];

  for (let i = 0; i < 5; i++) {
    let changed = false;
    for (const re of leadPatterns) {
      const match = re.exec(s);
      if (match && match[1] && match[1].trim()) {
        s = match[1].trim();
        changed = true;
      }
    }
    if (!changed) break;
  }

  if (/^(?:type|enter|write\s+text)\s+/i.test(s)) {
    return s;
  }

  return s
    .replace(/\s+(?:please|pls|plz|bhai|yaar|yar|jarvis|پلیز|بھائی|یار|جاروس)$/iu, '')
    .replace(/\s+(?:kar\s+sakte\s+(?:ho|hain|hen)|sakte\s+(?:ho|hain|hen)|kar\s+sakti\s+(?:ho|hain)|sakti\s+(?:ho|hain)|کر\s+سکتے\s+(?:ہو|ہیں)|سکتے\s+(?:ہو|ہیں)|کر\s+سکتی\s+(?:ہو|ہیں))$/iu, '')
    .trim();
}

const YT_OPEN_CONNECTOR_PATTERN =
  '(?:open\\s+(?:kar\\s+kay|karke|kar\\s+ke|krke|kr\\s+kay|kr\\s+k|kar\\s+k)|khol\\s+(?:kar|ke|kr|k|kar\\s+ke)|اوپن\\s+(?:کر\\s+کے|کرکے|کر\\s+ک)|کھول\\s+(?:کر|کے|ک)|کھولکر)';

const YT_PLAY_VERB_PATTERN =
  '(?:play\\s*(?:karo|kar\\s+do|krdo|kar\\s+dein|kr|kijiye|kijye)?|laga\\s+do|laga\\s+dena|laga\\s+dein|lagao|lagaiye|chala\\s+do|chala\\s+dena|chala\\s+dein|chalao|chalaiye|sunao|suna\\s+do|suna\\s+dein|suna\\s+dena|لگا\\s+دو|لگاؤ|لگا\\s+دیں|لگا\\s+دینا|لگائیے|چلا\\s+دو|چلاؤ|چلا\\s+دیں|چلائیے|سناؤ|سنا\\s+دو|سنا\\s+دیں|پلے\\s+کرو|پلے\\s+کر\\s+دو|پلے\\s+کر\\s+دیں)';

const MEDIA_DESCRIPTOR_PATTERN =
  '(?:naat|tilawat|surah|surat|qawwali|gana|gaana|geet|song|tarana|noha|marsiya|kalam|bayan|video|nasheed|bhajan|نعت|تلاوت|سورہ|سورت|قوالی|گانا|ترانہ|نوحہ|مرثیہ|کلام|بیان|ویڈیو|گیت|نعتیں|گانے)';

function cleanMediaPlayQuery(rawQuery: string): string {
  let q = String(rawQuery || '').trim();
  q = q
    .replace(new RegExp(`^${YT_PLAY_VERB_PATTERN}\\s+`, 'iu'), '')
    .replace(new RegExp(`\\s+${YT_PLAY_VERB_PATTERN}$`, 'iu'), '')
    .replace(/\s+(?:bhai|yaar|yar|zara|please|pls|plz|dost|ذرا|بھائی|یار|پلیز)$/iu, '')
    .trim();
  return q;
}

export function resolveIntent(rawMessage: string): ResolvedIntent {
  const m = stripConversationalLead(rawMessage);
  if (!m) return {kind: 'none'};

  // 0. Immediate stop / cancel directives
  if (/^(?:stop|cancel(?:\s+(?:that|it|this))?|never\s*mind|abort|ruk\s+jao|bas\s+karo|cancel\s+karo|رک\s+جاؤ|بس\s+کرو|منسوخ\s+کرو)$/iu.test(m)) {
    return {kind: 'cancel_stop'};
  }

  // 0.5. Natural-language reminders ("Remind me tomorrow to finish my project", "Remind me at 5 pm to call Ali")
  const reminderMatch =
    /^remind\s+me\s+(tomorrow(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?|today(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|in\s+\d+\s+(?:minute|minutes|min|mins|hour|hours|hr|hrs))\s+(?:to\s+)?(.+)$/i.exec(
      m
    ) ||
    /^remind\s+me\s+to\s+(.+?)\s+(tomorrow(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?|today(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|in\s+\d+\s+(?:minute|minutes|min|mins|hour|hours|hr|hrs))$/i.exec(
      m
    );
  if (reminderMatch) {
    const firstIsTime = /^(?:tomorrow|today|at\s+|in\s+)/i.test(reminderMatch[1].trim());
    const timePhrase = (firstIsTime ? reminderMatch[1] : reminderMatch[2]).trim();
    const title = (firstIsTime ? reminderMatch[2] : reminderMatch[1]).trim();
    if (title) {
      return {kind: 'create_reminder', title, timePhrase};
    }
  }

  // 1. Compound YouTube Play:
  // English: "open youtube [on web/in browser/chrome] and play <song>"
  // Urdu / Roman Urdu:
  // - "youtube open kar kay / karke / kar ke / khol kar / khol ke <song> laga do / chala do / sunao"
  // - "youtube kholo aur <song> lagao / chalao"
  // - "youtube par/pe <song> chalao/lagao", "یوٹیوب پر <song> چلاؤ/لگاؤ"
  // - "<song> laga do youtube par"
  // - Direct media requests: "koi achi si naat laga do", "naat chala do", "surah rahman laga do", "gana chala do"
  const openYtAndPlay =
    /^(?:open|go\s+to|switch\s+to|launch|visit)\s+(?:the\s+)?(?:youtube|yt|youtube\.com)(?:\s+(?:on\s+(?:the\s+)?web|in\s+(?:the\s+)?browser|in\s+chrome|in\s+edge|tab))?\s*(?:,|\s+and(?:\s+then)?|\s+then)\s+(?:play|stream|put\s+on)\s+(?:the\s+song\s+|video\s+)?(.+?)(?:\s+on\s+youtube)?$/i.exec(
      m
    );
  if (openYtAndPlay) {
    const q = cleanMediaPlayQuery(openYtAndPlay[1]);
    if (q) return {kind: 'youtube_play', query: q, openFirst: true};
  }

  // 1a. Urdu SOV with open connector ("youtube open kar kay koi achi si naat laga do")
  const ytConnectorPlay = new RegExp(
    `^(?:youtube|yt|یوٹیوب|یو\\s*ٹیوب)\\s+${YT_OPEN_CONNECTOR_PATTERN}\\s+(.+)$`,
    'iu'
  ).exec(m);
  if (ytConnectorPlay) {
    const q = cleanMediaPlayQuery(ytConnectorPlay[1]);
    if (q) return {kind: 'youtube_play', query: q, openFirst: true};
  }

  // 1b. Urdu with "kholo aur" / "open karo aur" ("youtube kholo aur koi achi si naat lagao")
  const ytKholoAurPlay = new RegExp(
    `^(?:youtube|yt|یوٹیوب|یو\\s*ٹیوب)\\s+(?:kholo|khol\\s+do|open\\s+karo|open\\s+krdo|کھولو|کھول\\s+دو|اوپن\\s+کرو)\\s+(?:aur|phir|اور|پھر)\\s+(.+)$`,
    'iu'
  ).exec(m);
  if (ytKholoAurPlay) {
    const q = cleanMediaPlayQuery(ytKholoAurPlay[1]);
    if (q) return {kind: 'youtube_play', query: q, openFirst: true};
  }

  // 1c. Urdu with "par/pe/mein" ("youtube par koi achi si naat laga do / chala do")
  const ytParPlay = new RegExp(
    `^(?:youtube|yt|یوٹیوب|یو\\s*ٹیوب)\\s+(?:par|pe|pay|mein|me|پر|پہ|میں)\\s+(.+)$`,
    'iu'
  ).exec(m);
  if (ytParPlay) {
    const q = cleanMediaPlayQuery(ytParPlay[1]);
    if (q) return {kind: 'youtube_play', query: q, openFirst: true};
  }

  // 1d. Query followed by "on youtube" / "youtube par/pe" ("koi achi si naat laga do youtube par")
  const ytPostTargetPlay =
    new RegExp(
      `^(.+?)\\s+${YT_PLAY_VERB_PATTERN}\\s+(?:on\\s+youtube|youtube\\s+(?:par|pe|pay|mein|me)|یوٹیوب\\s+(?:پر|پہ|میں))$`,
      'iu'
    ).exec(m) ||
    new RegExp(
      `^(.+?)\\s+(?:on\\s+youtube|youtube\\s+(?:par|pe|pay|mein|me)|یوٹیوب\\s+(?:پر|پہ|میں))\\s+${YT_PLAY_VERB_PATTERN}$`,
      'iu'
    ).exec(m);
  if (ytPostTargetPlay) {
    const q = cleanMediaPlayQuery(ytPostTargetPlay[1]);
    if (q) return {kind: 'youtube_play', query: q, openFirst: true};
  }

  // 1e. Direct media play without mentioning youtube ("koi achi si naat laga do", "naat chala do", "surah rahman sunao", "gana laga do")
  const directMediaPlay = new RegExp(`^(.+?)\\s+${YT_PLAY_VERB_PATTERN}$`, 'iu').exec(m);
  if (directMediaPlay) {
    const cand = directMediaPlay[1].trim();
    if (
      new RegExp(`\\b${MEDIA_DESCRIPTOR_PATTERN}\\b`, 'iu').test(cand) ||
      /^(?:koi\s+(?:achi|achhi|acha|achha)\s+si?\s+|کوئی\s+)/iu.test(cand)
    ) {
      const q = cleanMediaPlayQuery(cand);
      if (q) return {kind: 'youtube_play', query: q, openFirst: true};
    }
  }

  // 1f. Reverse direct media ("play/chalao naat", "chalao koi achi si naat", "lagao surah rahman")
  const reverseMediaPlay = new RegExp(
    `^(?:play|stream|chalao|chala\\s+do|lagao|laga\\s+do|sunao|suna\\s+do|چلائیے|لگائیے|سنائیے)\\s+(?:the\\s+)?(.+)$`,
    'iu'
  ).exec(m);
  if (reverseMediaPlay) {
    const cand = reverseMediaPlay[1].trim();
    if (
      new RegExp(`\\b${MEDIA_DESCRIPTOR_PATTERN}\\b`, 'iu').test(cand) ||
      /^(?:koi\s+(?:achi|achhi|acha|achha)\s+si?\s+|کوئی\s+)/iu.test(cand)
    ) {
      const q = cleanMediaPlayQuery(cand);
      if (q) return {kind: 'youtube_play', query: q, openFirst: true};
    }
  }

  // 1g. YouTube Music Play in Urdu / Roman Urdu
  const urduYtMusic =
    /^(?:youtube\s+music|yt\s+music|یوٹیوب\s+میوزک)\s+(?:par|pe|pay|mein|پر|میں)\s+(.+?)\s+(?:play\s+(?:karo|kar\s+do)|chalao|chala\s+do|lagao|sunao|چلاؤ|لگاؤ|پلے\s+کرو)$/iu.exec(
      m
    ) ||
    new RegExp(
      `^(?:youtube\\s+music|yt\\s+music|یوٹیوب\\s+میوزک)\\s+${YT_OPEN_CONNECTOR_PATTERN}\\s+(.+)$`,
      'iu'
    ).exec(m);
  if (urduYtMusic) {
    const q = cleanMediaPlayQuery(urduYtMusic[1]);
    if (q) return {kind: 'youtube_music_play', query: q};
  }

  // 2. Compound YouTube Search: "open youtube [...] and search [for] <query>", "Search [for] <query> on YouTube", or Urdu SOV
  const openYtAndSearch =
    /^(?:open|go\s+to|switch\s+to|visit)\s+(?:the\s+)?(?:youtube|yt|youtube\.com)(?:\s+(?:on\s+(?:the\s+)?web|in\s+(?:the\s+)?browser|in\s+chrome|tab))?\s*(?:,|\s+and(?:\s+then)?|\s+then)\s+search(?:\s+for)?\s+(.+)$/i.exec(
      m
    ) ||
    /^search(?:\s+for)?\s+(.+?)\s+on\s+(?:youtube|yt)$/i.exec(m) ||
    /^(?:search\s+youtube\s+for|youtube\s+search(?:\s+for)?)\s+(.+)$/i.exec(m) ||
    /^(?:youtube|yt|یوٹیوب|یو\s*ٹیوب)\s+(?:par|pe|pay|mein|پر|میں)\s+(.+?)\s+(?:search\s+(?:karo|krdo|kar\s+do)|dhoondo|talash\s+karo|سرچ\s+کرو|تلاش\s+کرو)$/iu.exec(
      m
    ) ||
    new RegExp(
      `^(?:youtube|yt|یوٹیوب|یو\\s*ٹیوب)\\s+${YT_OPEN_CONNECTOR_PATTERN}\\s+(.+?)\\s+(?:search\\s+(?:karo|krdo|kar\\s+do)|dhoondo|talash\\s+karo|سرچ\\s+کرو|تلاش\\s+کرو)$`,
      'iu'
    ).exec(m);
  if (openYtAndSearch) {
    return {kind: 'youtube_search', query: openYtAndSearch[1].trim()};
  }

  // 3. Compound Google Search: "open google [...] and search [for] <query>" or Urdu SOV
  const openGoogleAndSearch =
    /^(?:open|go\s+to|switch\s+to|visit)\s+(?:the\s+)?(?:google|google\.com)(?:\s+(?:on\s+(?:the\s+)?web|in\s+(?:the\s+)?browser|in\s+chrome|tab))?\s*(?:,|\s+and(?:\s+then)?|\s+then)\s+search(?:\s+for)?\s+(.+)$/i.exec(
      m
    ) ||
    /^(?:google|گوگل)\s+(?:par|pe|pay|mein|پر|میں)\s+(.+?)\s+(?:search\s+(?:karo|krdo|kar\s+do)|dhoondo|talash\s+karo|سرچ\s+کرو|تلاش\s+کرو)$/iu.exec(
      m
    ) ||
    new RegExp(
      `^(?:google|گوگل)\\s+${YT_OPEN_CONNECTOR_PATTERN}\\s+(.+?)\\s+(?:search\\s+(?:karo|krdo|kar\\s+do)|dhoondo|talash\\s+karo|سرچ\\s+کرو|تلاش\\s+کرو)$`,
      'iu'
    ).exec(m);
  if (openGoogleAndSearch) {
    return {kind: 'google_search', query: openGoogleAndSearch[1].trim()};
  }

  // 4. Compound WhatsApp Web compose ("Open WhatsApp and send a message to Ali [saying hi]") & chat lookup
  const openWaAndSend =
    /^(?:open|go\s+to|switch\s+to)\s+(?:my\s+)?(?:whatsapp(?:\s+web)?|web\s+whatsapp|web\.whatsapp\.com)(?:\s+tab)?\s*(?:,|\s+and(?:\s+then)?|\s+then)\s+(?:send|write|compose)\s+(?:a\s+)?(?:whatsapp\s+)?message\s+to\s+(.+?)(?:\s+(?:saying|that\s+says|:)\s+([\s\S]+))?$/i.exec(
      m
    );
  if (openWaAndSend) {
    const contact = openWaAndSend[1].trim();
    const body = openWaAndSend[2]?.trim();
    if (contact) {
      return {kind: 'whatsapp_compose', contact, ...(body ? {body} : {})};
    }
  }

  const openWaAndFind =
    /^(?:open|go\s+to|switch\s+to)\s+(?:whatsapp(?:\s+web)?|web\s+whatsapp|web\.whatsapp\.com)(?:\s+tab)?\s*(?:,|\s+and(?:\s+then)?|\s+then)\s+(?:find|search(?:\s+for)?|open|look\s+up)\s+(?:the\s+)?(?:chat\s+(?:with\s+)?)?(.+)$/i.exec(
      m
    ) ||
    /^(?:find|open|search(?:\s+for)?)\s+(?:the\s+)?whatsapp\s+(?:chat|contact)\s+(?:with\s+)?(.+)$/i.exec(m) ||
    /^(?:whatsapp|واٹس\s*ایپ)\s+(?:par|pe|mein|پر|میں)\s+(.+?)\s+(?:ki\s+chat|ka\s+chat|chat|کی\s+چیٹ|چیٹ)\s+(?:kholo|khol\s+do|dhoondo|open\s+karo|کھولو|تلاش\s+کرو)$/iu.exec(
      m
    ) ||
    new RegExp(
      `^(?:whatsapp|واٹس\\s*ایپ)\\s+${YT_OPEN_CONNECTOR_PATTERN}\\s+(.+?)\\s+(?:ki\\s+chat|ka\\s+chat|chat|کی\\s+چیٹ|چیٹ)\\s+(?:kholo|khol\\s+do|dhoondo|open\\s+karo|کھولو|تلاش\\s+کرو)$`,
      'iu'
    ).exec(m);
  if (openWaAndFind) {
    const contact = openWaAndFind[1].replace(/^(?:with|for)\s+/i, '').trim();
    if (contact) {
      return {kind: 'whatsapp_find_chat', contact};
    }
  }

  // 5. Compound Gmail inspect/search
  const openGmailAndUnread =
    /^(?:open|go\s+to|switch\s+to)\s+(?:gmail|mail\.google\.com)(?:\s+tab)?\s*(?:,|\s+and(?:\s+then)?|\s+then)\s+(?:check|read|summarize|show)(?:\s+my)?(?:\s+unread|\s+new|\s+latest)?\s+emails?$/i.exec(
      m
    );
  if (openGmailAndUnread) {
    return {kind: 'gmail_find_email', unread: true};
  }

  const openGmailAndSearch =
    /^(?:open|go\s+to|switch\s+to)\s+(?:gmail|mail\.google\.com)(?:\s+tab)?\s*(?:,|\s+and(?:\s+then)?|\s+then)\s+(?:find|search(?:\s+for)?|look\s+for|get)\s+(?:the\s+)?(?:latest\s+|recent\s+)?emails?(?:\s+(?:from|about|with)\s+|\s+)(.+)$/i.exec(
      m
    );
  if (openGmailAndSearch) {
    return {kind: 'gmail_find_email', query: openGmailAndSearch[1].trim()};
  }

  // 6. Compound VS Code + project folder ("open vs code and open X", "open my project in vs code", "open JARVIS in vs code")
  const openVsCodeProject =
    /^(?:open|launch|start)\s+(?:vs\s*code|vs\s*cod|vscod|visual\s+studio\s+code|visual\s+studio\s+cod)\s+(?:and\s+(?:open|load)|with|in)\s+(?:my\s+|the\s+)?(.+?)(?:\s+(?:project|repo|folder|directory|workspace))?$/i.exec(
      m
    ) ||
    /^(?:open|launch|load)\s+(?:my\s+|the\s+)?(.+?)\s+in\s+(?:vs\s*code|vs\s*cod|vscod|visual\s+studio\s+code|visual\s+studio\s+cod)$/i.exec(
      m
    );
  if (openVsCodeProject && openVsCodeProject[1].trim()) {
    const proj = openVsCodeProject[1]
      .trim()
      .replace(/\s+(?:project|repo|folder|directory|workspace)$/i, '')
      .trim() || openVsCodeProject[1].trim();
    if (!/^(?:app|desktop|window)$/i.test(proj)) {
      return {kind: 'desktop_app', appName: 'vs code', workspaceQuery: proj};
    }
  }

  // 6.5. Find / locate a desktop app ("Find Chrome", "Find VS Code")
  const findAppMatch = /^find\s+(?:the\s+|my\s+)?(.+?)(?:\s+app|\s+window)?$/i.exec(m);
  if (findAppMatch) {
    const appTarget = normalizeDesktopAppName(findAppMatch[1].trim());
    if (appTarget) {
      return {kind: 'find_or_focus_app', appName: appTarget};
    }
  }

  // 7. Browser tab navigation, switching & listing
  if (/^(?:close\s+(?:the\s+|this\s+)?(?:current\s+|active\s+)?(?:browser\s+)?tab|tab\s+band\s+karo|ٹیب\s+بند\s+کرو)$/iu.test(m)) {
    return {kind: 'browser_nav', action: 'close_tab'};
  }
  if (/^(?:open\s+(?:a\s+)?new\s+(?:browser\s+)?tab|new\s+tab)$/i.test(m)) {
    return {kind: 'browser_nav', action: 'new_tab'};
  }
  if (/^(?:go\s+back(?:\s+in\s+browser)?|browser\s+back)$/i.test(m)) {
    return {kind: 'browser_nav', action: 'back'};
  }
  if (/^(?:go\s+forward(?:\s+in\s+browser)?|browser\s+forward)$/i.test(m)) {
    return {kind: 'browser_nav', action: 'forward'};
  }
  if (/^(?:reload|refresh)\s+(?:the\s+|this\s+)?(?:current\s+)?(?:page|tab)$/i.test(m)) {
    return {kind: 'browser_nav', action: 'reload'};
  }

  if (/^(?:list|show|what\s+are)\s+(?:my\s+|the\s+)?(?:open\s+)?(?:browser\s+)?tabs\??$/i.test(m)) {
    return {kind: 'browser_list_tabs'};
  }

  const switchTabMatch =
    /^(?:switch\s+(?:to\s+)?(?:the\s+)?tab\s+(?:for\s+|with\s+)?(.+)|(?:focus|switch\s+to|go\s+to)\s+(?:the\s+|my\s+)?(.+?)\s+tab)$/i.exec(m);
  if (switchTabMatch) {
    const tabQuery = (switchTabMatch[1] || switchTabMatch[2] || '')
      .replace(/^(?:the|my)\s+/i, '')
      .replace(/\s+tab$/i, '')
      .trim();
    if (tabQuery) {
      return {kind: 'browser_switch_tab', query: tabQuery};
    }
  }

  // 7.5. Explicit Window Control intents (English + Urdu / Roman Urdu SOV)
  if (/^(?:minimize\s+all|minimize\s+all\s+windows|show\s+desktop|sab\s+windows\s+minimize\s+karo|سب\s+ونڈوز\s+منیمائز\s+کرو)$/iu.test(m)) {
    return {kind: 'window_control', action: 'minimize_all'};
  }
  if (/^(?:restore\s+all|restore\s+all\s+windows|undo\s+minimize\s+all|sab\s+windows\s+wapas\s+lao)$/i.test(m)) {
    return {kind: 'window_control', action: 'restore_all'};
  }
  const snapWindowMatch = /^(?:snap\s+(?:(?:the\s+)?(.+?)\s+)?(left|right)|(left|right)\s+half)$/i.exec(m);
  if (snapWindowMatch) {
    const dir = (snapWindowMatch[2] || snapWindowMatch[3] || 'left').toLowerCase() as 'left' | 'right';
    const rawTarget = (snapWindowMatch[1] || '').replace(/\s+window$/i, '').trim();
    const cleanTarget = rawTarget && !/^(?:window|this|active|current)$/i.test(rawTarget) ? (normalizeDesktopAppName(rawTarget) || rawTarget) : undefined;
    return {kind: 'window_control', action: dir, target: cleanTarget};
  }
  const winActionMatch = /^(maximize|minimize|restore|close)\s+(?:the\s+)?(.+?)(?:\s+window)?$/i.exec(m);
  if (winActionMatch) {
    const action = winActionMatch[1].toLowerCase() as 'maximize' | 'minimize' | 'restore' | 'close';
    const rawTarget = winActionMatch[2].trim();
    if (!/^(?:all|all\s+windows)$/i.test(rawTarget)) {
      const target = normalizeDesktopAppName(rawTarget) || rawTarget;
      return {kind: 'window_control', action, target};
    }
  }
  const urduWinActionMatch =
    /^(.+?)\s+(?:ko\s+|کو\s+)?(maximize|minimize|restore|close|band|میکسمائز|منیمائز|بند|کلوز|ری\s*اسٹور|بڑا|چھوٹا)\s*(?:karo|kar\s+do|krdo|kar\s+dein|kar|کرو|کر\s+دو|کر\s+دیں)?$/iu.exec(
      m
    );
  if (urduWinActionMatch) {
    const rawTarget = urduWinActionMatch[1].trim();
    const rawAct = urduWinActionMatch[2].toLowerCase();
    const action: 'maximize' | 'minimize' | 'restore' | 'close' =
      rawAct === 'maximize' || rawAct === 'میکسمائز' || rawAct === 'بڑا'
        ? 'maximize'
        : rawAct === 'minimize' || rawAct === 'منیمائز' || rawAct === 'چھوٹا'
        ? 'minimize'
        : rawAct === 'restore' || /ری\s*اسٹور/u.test(rawAct)
        ? 'restore'
        : 'close';
    const target = normalizeDesktopAppName(rawTarget) || rawTarget;
    if (target) {
      return {kind: 'window_control', action, target};
    }
  }

  // 8. Generic open / go to / visit / launch / Urdu & Roman Urdu SOV ("youtube khol do", "youtube open karo", "یوٹیوب کھولو")
  const URDU_OPEN_VERB =
    '(?:khol(?:o|\\s+do|\\s+dein|\\s+dena|na|iye)?|open\\s*(?:karo|kar\\s+do|krdo|kar\\s+dein|kar)?|on\\s+(?:karo|kar\\s+do|krdo)|chalao|chala\\s+do|chala\\s+dein|chalu\\s+(?:karo|kar\\s+do)|start\\s+(?:karo|kar\\s+do)|launch\\s+(?:karo|kar\\s+do)|lagao|laga\\s+do|دکھاؤ|کھولو|کھول\\s+دو|کھول\\s+دیں|کھول\\s+دینا|کھولنا|کھولیں|کھولئے|کھول|اوپن\\s+کرو|اوپن\\s+کر\\s+دو|اوپن\\s+کر\\s+دیں|آن\\s+کرو|آن\\s+کر\\s+دو|چلاؤ|چلا\\s+دو|چالو\\s+کرو|لگاؤ|खोलो|खोलें)';
  const openMatch =
    new RegExp(`^(?:open|go\\s+to|visit|browse(?:\\s+to)?|navigate\\s+to|launch|start|${URDU_OPEN_VERB})\\s+(?:the\\s+)?(.+)$`, 'iu').exec(m) ||
    new RegExp(`^(.+?)\\s+(?:ko\\s+|کو\\s+)?${URDU_OPEN_VERB}$`, 'iu').exec(m);

  if (openMatch) {
    const rawTarget = openMatch[1].trim().replace(/\s+(?:ko|کو)$/iu, '').trim();

    // Check if explicit multi-step command using " and then " / " then " / " aur phir "
    const multiSplit = rawTarget.split(/\s+(?:and\s+then|then|aur\s+phir|پھر)\s+/iu);
    if (multiSplit.length > 1) {
      const steps = [
        'open ' + multiSplit[0].trim(),
        ...multiSplit.slice(1).map(s => s.trim()).filter(Boolean)
      ];
      return {kind: 'compound_steps', steps};
    }

    // Check website BEFORE desktop app so "open youtube", "youtube kholo", "یوٹیوب کھولو", "جی میل اوپن کرو" route cleanly
    const website = normalizeWebsiteTarget(rawTarget);
    if (website) {
      return {
        kind: 'website_open',
        url: website.url,
        siteName: website.name,
        tool: website.tool || 'browser_open'
      };
    }

    const desktopApp = normalizeDesktopAppName(rawTarget);
    if (desktopApp) {
      return {kind: 'desktop_app', appName: desktopApp};
    }
  }

  // Bare domain typed directly (e.g. "youtube.com")
  const bareSite = normalizeWebsiteTarget(m);
  if (bareSite && (m.includes('.') || /\b(?:on\s+web|in\s+browser)\b/i.test(m))) {
    return {
      kind: 'website_open',
      url: bareSite.url,
      siteName: bareSite.name,
      tool: bareSite.tool || 'browser_open'
    };
  }

  return {kind: 'none'};
}

export function isActionOrToolRequest(message: string): boolean {
  const raw = String(message || '').trim();
  if (!raw) return false;

  const m = stripConversationalLead(raw) || raw;

  if (
    /^(?:hi+|hello+|hey+|yo+|greetings|good\s+(?:morning|afternoon|evening)|thanks+|thank\s+you|thx|salam|salaam|assalamu?\s+alaikum|assalamualikum|kya\s+haal(?:\s+hai|\s+hy)?|aap\s+kaise\s+hain|kaise\s+ho|kese\s+ho|shukriya|shukria|who\s+are\s+you|what\s+is\s+your\s+name|are\s+you\s+(?:there|online|listening)|status\s+check|ping|سلام|السلام\s+علیکم|شکریہ)(?:[\s,]+(?:jarvis|جاروس))?[.!?؟۔\s]*$/iu.test(
      m
    )
  ) {
    return false;
  }

  const resolved = resolveIntent(raw);
  if (resolved.kind !== 'none') {
    return true;
  }

  if (/^(?:what|why|how|who|when|where|can\s+you\s+explain|tell\s+me\s+about|explain|kya|kia|kaise|kese|kesy|kyun|kyu|kaun|kon|kahan|kidhar|kitna|kitni|aap\s+batao|batao|btaiye|کیا|کیوں|کیسے|کون|کہاں|بتاؤ)\b/iu.test(m)) {
    // Allow explicit "what did I miss" / "what's on my screen" / "what are open tabs"
    if (!/^(?:what\s+did\s+i\s+miss|what(?:'s|\s+is)\s+on\s+my\s+screen|what\s+are\s+(?:my\s+|the\s+)?(?:open\s+)?(?:browser\s+)?tabs)\b/i.test(m)) {
      // Only treat as a tool request if an explicit desktop/app target is named
      if (!/(?:youtube|whatsapp|gmail|chrome|edge|vs\s*code|vscode|notepad|calculator|terminal|powershell|chatgpt|openai|browser|website|computer|desktop|screen|screenshot|tab|window|kholo|khol\s+do|chalao|یوٹیوب|واٹس\s*ایپ|جی\s*میل|گوگل|وی\s*ایس\s*کوڈ|کھولو|اوپن|چلاؤ)/iu.test(m)) {
        return false;
      }
    }
  }

  const actionVerbs =
    /(?:open|launch|start|run|close|kill|terminate|switch\s+to|go\s+to|visit|browse|navigate|login|log\s+in|sign\s+in|sign\s+up|fill|enter|submit|send|download|upload|scroll|research|compare|select|choose|save|attach|reply|message|form|turn\s+on|turn\s+off|set|adjust|increase|decrease|mute|unmute|volume|brightness|dark\s+mode|light\s+mode|lock|sleep|shutdown|shut\s*down|restart|reboot|abort|screenshot|capture|clipboard|copy|paste|search|play|stream|google|find|move|delete|remove|inspect|summarize|read\s+(?:this|the)\s+(?:page|window)|click|press|type|snap|maximize|minimize|restore|focus|whatsapp|gmail|email|youtube|khol|kholo|khol\s+do|kholna|chalao|chala\s+do|lagao|band\s+karo|खोलो|کھولو|کھول\s+دو|کھولیں|اوپن\s+کرو|آن\s+کرو|چلاؤ|لگاؤ|بند\s+کرو|میکسمائز|منیمائز|یوٹیوب|واٹس\s*ایپ|جی\s*میل)/iu;
  return actionVerbs.test(m);
}
