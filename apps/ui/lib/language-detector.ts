// JARVIS Client-Side Language & Code-Switching Detector
// Provides zero-latency language classification and HUD badge formatting.

export interface LanguageInfo {
  code: string;
  name: string;
  isCodeSwitch: boolean;
  confidence: number;
  badgeLabel: string;
}

export const ROMAN_URDU_LEXICON = new Set([
  'kya', 'kia', 'hai', 'hy', 'hain', 'ho', 'hoon', 'hun', 'kaise', 'kese', 'kesy', 'kesay', 'kahan', 'kidhar', 'kab', 'kyun', 'kyu', 'kon', 'kaun', 'kis', 'kisko',
  'bhai', 'yaar', 'yar', 'aap', 'ap', 'tum', 'mera', 'meri', 'mere', 'tera', 'teri', 'tere', 'apna', 'apni', 'apne', 'mujhe', 'mujh', 'aapko', 'apko', 'hum', 'ham', 'hamara', 'humara',
  'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'ma', 'par', 'pe', 'nahi', 'nahin', 'ni', 'nhi', 'nai', 'nhn', 'na', 'ha', 'haan', 'han', 'hn', 'ji', 'jee', 'janab', 'theek', 'thik', 'thek',
  'shukriya', 'shukria', 'shukar', 'bohot', 'bahut', 'boht', 'bht', 'accha', 'acha', 'achha', 'bura', 'karo', 'kro', 'karna', 'krna', 'kardo', 'krdo', 'krdia', 'krle', 'karke', 'kar', 'kr', 'chahiye',
  'batao', 'btao', 'bta', 'btaiye', 'btaya', 'sunao', 'samajh', 'samjho', 'smjho', 'raha', 'rahi', 'rahe', 'tha', 'thi', 'the', 'gaya', 'gayi', 'gaye', 'jana',
  'aana', 'wala', 'wali', 'wale', 'kuch', 'koi', 'sab', 'log', 'dost', 'baat', 'bat', 'baatcheet', 'waqt', 'shuru', 'khatam', 'yeh', 'ye', 'woh', 'wo',
  'kam', 'kaam', 'ziyada', 'zyada', 'lekin', 'magar', 'aur', 'bhi', 'toh', 'to', 'ab', 'abhi', 'kal', 'aaj', 'parson', 'sirf', 'bas', 'phir', 'fir', 'matlab',
  'aao', 'jao', 'dekho', 'dekhna', 'dekha', 'sunna', 'suna', 'bhejo', 'bheja', 'bhej', 'rakho', 'rakhna', 'rakha', 'dedo', 'dedena', 'bol', 'bolo', 'bolna', 'bolta', 'bolti', 'bolte', 'pooch', 'puch',
  'chalo', 'chalain', 'chalte', 'karen', 'karein', 'karta', 'karti', 'karte', 'krty', 'aata', 'aati', 'aate', 'jaata', 'jaati', 'jaate', 'hoga',
  'hogi', 'honge', 'hoge', 'sakta', 'sakti', 'sakte', 'hua', 'hui', 'hue', 'diya', 'liya', 'kiya',
  'paas', 'dur', 'bhook', 'lag', 'khana', 'peena', 'mausam', 'khabar', 'khabrain', 'subah', 'shaam', 'raat', 'masla', 'maslay', 'jawab', 'sawal', 'sahi', 'galat', 'ghalat', 'scene',
  'zaroor', 'bilkul', 'yahan', 'wahan', 'idhar', 'udhar', 'andar', 'bahar', 'upar', 'neeche', 'urdu', 'urud',
  'paani', 'roti', 'salam', 'salaam', 'assalam', 'assalamu', 'assalamualikum', 'alaikum', 'walekum', 'walaikum', 'haal', 'madad', 'allah', 'khuda', 'hafiz'
]);

export const ENGLISH_LEXICON = new Set([
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on', 'with',
  'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say', 'her', 'she',
  'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up', 'out', 'if',
  'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make', 'can', 'like', 'time', 'no', 'just', 'him',
  'know', 'take', 'people', 'into', 'year', 'your', 'good', 'some', 'could', 'them', 'see', 'other', 'than',
  'then', 'now', 'look', 'only', 'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two',
  'how', 'our', 'work', 'first', 'well', 'way', 'even', 'new', 'want', 'because', 'any', 'these', 'give',
  'day', 'most', 'us', 'please', 'schedule', 'meeting', 'weather', 'tomorrow', 'calendar', 'chrome',
  'browser', 'open', 'check', 'summary', 'files', 'processes', 'system', 'active', 'terminate', 'review',
  'pull', 'requests', 'deadline', 'approach', 'should', 'umbrella', 'arrived'
]);

export function detectClientLanguage(text: string, pinnedLanguage: string | null = null): LanguageInfo {
  if (pinnedLanguage && pinnedLanguage !== 'auto') {
    const labels: Record<string, string> = {
      en: 'PINNED: ENGLISH',
      'ur-latn': 'PINNED: ROMAN URDU',
      'ur-latn-en': 'PINNED: CODE-SWITCH',
      ur: 'PINNED: URDU',
      hi: 'PINNED: HINDI',
      es: 'PINNED: SPANISH',
      fr: 'PINNED: FRENCH',
      de: 'PINNED: GERMAN',
      ar: 'PINNED: ARABIC',
      ps: 'PINNED: PASHTO'
    };
    return {
      code: pinnedLanguage,
      name: pinnedLanguage,
      isCodeSwitch: pinnedLanguage === 'ur-latn-en',
      confidence: 1.0,
      badgeLabel: labels[pinnedLanguage] || `PINNED: ${pinnedLanguage.toUpperCase()}`
    };
  }

  const clean = String(text || '').trim();
  if (!clean) {
    return {
      code: 'en',
      name: 'English',
      isCodeSwitch: false,
      confidence: 1.0,
      badgeLabel: 'LANG: EN'
    };
  }

  // 1. Script checks
  // Pashto uses distinct Arabic-script letters and vocabulary; check it before generic Urdu detection.
  if (/[ټډړږښګڅځڼ]/u.test(clean) || /(?:پښتو|څنګه|ډېر|مننه|تاسو|زما|ستا|یې|یم|یاست)/u.test(clean)) {
    return { code: 'ps', name: 'Pashto', isCodeSwitch: false, confidence: 0.98, badgeLabel: 'LANG: PASHTO' };
  }

  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(clean)) {
    if (/(مرحبا|هل|يمكنك|التحقق|رسائل|البريد|الإلكتروني|شكرا|في|على|الجديدة)/.test(clean)) {
      return { code: 'ar', name: 'Arabic', isCodeSwitch: false, confidence: 0.98, badgeLabel: 'LANG: ARABIC' };
    }
    return { code: 'ur', name: 'Urdu', isCodeSwitch: false, confidence: 0.98, badgeLabel: 'LANG: URDU' };
  }

  if (/[\u0900-\u097F]/.test(clean)) {
    return { code: 'hi', name: 'Hindi', isCodeSwitch: false, confidence: 0.99, badgeLabel: 'LANG: HINDI' };
  }

  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(clean)) {
    return { code: 'ko', name: 'Korean', isCodeSwitch: false, confidence: 0.99, badgeLabel: 'LANG: KOREAN' };
  }

  if (/[\u3040-\u30FF]/.test(clean)) {
    return { code: 'ja', name: 'Japanese', isCodeSwitch: false, confidence: 0.99, badgeLabel: 'LANG: JAPANESE' };
  }

  if (/[\u4E00-\u9FFF]/.test(clean)) {
    return { code: 'zh', name: 'Chinese', isCodeSwitch: false, confidence: 0.99, badgeLabel: 'LANG: CHINESE' };
  }

  if (/[\u0400-\u04FF]/.test(clean)) {
    return { code: 'ru', name: 'Russian', isCodeSwitch: false, confidence: 0.99, badgeLabel: 'LANG: RUSSIAN' };
  }

  // 2. European Latin Languages
  const lower = clean.toLowerCase();
  if (/\b(por favor|gracias|buenos|dias|noches|como|estas|abre|el|la|los|las|noticias|tecnologia|ayuda)\b/i.test(lower)) {
    return { code: 'es', name: 'Spanish', isCodeSwitch: false, confidence: 0.95, badgeLabel: 'LANG: SPANISH' };
  }
  if (/\b(bonjour|merci|s'il vous plait|aujourd'hui|programme|avec|pour|dans|est-ce que)\b/i.test(lower)) {
    return { code: 'fr', name: 'French', isCodeSwitch: false, confidence: 0.95, badgeLabel: 'LANG: FRENCH' };
  }
  if (/\b(kannst du|bitte|danke|guten|morgen|tag|meine|aufgaben|anzeigen|wie geht)\b/i.test(lower)) {
    return { code: 'de', name: 'German', isCodeSwitch: false, confidence: 0.95, badgeLabel: 'LANG: GERMAN' };
  }

  // 3. Latin Script: English vs Roman Urdu vs Code-Switching
  const words = lower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  let romanUrduMatches = 0;
  let englishMatches = 0;

  for (const w of words) {
    if (ROMAN_URDU_LEXICON.has(w)) romanUrduMatches++;
    if (ENGLISH_LEXICON.has(w)) englishMatches++;
  }

  const hasEnglishPhrase = /\b(if any|should i|take an|please pull|pull requests|active background|processes terminate|approach ho|deadline approach|open kardo aur|check karo if)\b/i.test(lower);
  const isCodeSwitch = hasEnglishPhrase && romanUrduMatches >= 1;

  if (isCodeSwitch) {
    return {
      code: 'ur-latn-en',
      name: 'Mixed English / Roman Urdu',
      isCodeSwitch: true,
      confidence: 0.95,
      badgeLabel: 'LANG: EN / ROMAN URDU'
    };
  }

  // Characteristic Roman Urdu greetings or single strong markers
  if (/\b(salam|salaam|assalam|assalamu\s+alaikum|assalamualikum|kya\s+haal|kya\s+scene|kya\s+hua|kaise\s+ho|kaise\s+hain|kese\s+ho|theek\s+hai|thik\s+hy|shukriya|shukria|bohot\s+shukriya|allah\s+hafiz)\b/i.test(lower)) {
    return {
      code: 'ur-latn',
      name: 'Roman Urdu',
      isCodeSwitch: false,
      confidence: 0.98,
      badgeLabel: 'LANG: ROMAN URDU'
    };
  }

  if (romanUrduMatches >= 2 && (romanUrduMatches >= englishMatches || romanUrduMatches >= 4)) {
    return {
      code: 'ur-latn',
      name: 'Roman Urdu',
      isCodeSwitch: false,
      confidence: 0.94,
      badgeLabel: 'LANG: ROMAN URDU'
    };
  }

  return {
    code: 'en',
    name: 'English',
    isCodeSwitch: false,
    confidence: 0.95,
    badgeLabel: 'LANG: ENGLISH'
  };
}

/**
 * Fast live language resolution for interactive turns:
 * - Explicitly pinned non-English modes (ur, ur-latn, hi, es, etc.) stay pinned.
 * - Default 'en' or 'auto' adapts immediately if the user writes or speaks Urdu / Hindi / Arabic / mixed.
 */
export function resolveInteractiveLanguage(text: string, selectedLanguage: string | null = 'auto'): LanguageInfo {
  const auto = detectClientLanguage(text, null);
  if (!selectedLanguage || selectedLanguage === 'auto') {
    return auto;
  }
  if (selectedLanguage === 'en') {
    return auto.code !== 'en' ? auto : auto;
  }
  return detectClientLanguage(text, selectedLanguage);
}

export interface LanguageSwitchResult {
  matched: boolean;
  language?: string;
  languageName?: string;
  isCodeSwitch?: boolean;
  reply?: string;
  speechReply?: string;
}

export function parseLanguageSwitchCommand(text: string): LanguageSwitchResult {
  const clean = String(text || '').trim();
  if (!clean || clean.length > 96) return { matched: false };

  const normalized = clean
    .toLowerCase()
    .replace(/^(?:hey\s+|hi\s+|hello\s+)?(?:jarvis|irfan)[,:\s-]+/i, '')
    .replace(/[.!?؟]+$/u, '')
    .trim();

  if (
    /^(?:(?:please|can\s+you|could\s+you|will\s+you|would\s+you)\s+)?(?:talk|speak|reply|respond|chat|converse)\s+(?:to\s+me\s+)?in\s+roman\s+urdu(?:\s+please)?$/i.test(normalized) ||
    /^(?:switch|change(?:\s+language)?|set\s+language)\s+(?:to\s+)?roman\s+urdu$/i.test(normalized) ||
    /^roman\s+urdu\s+(?:mein|me|ma)\s+baat\s+(?:karo|kro|karein|karen|karna)$/i.test(normalized)
  ) {
    return {
      matched: true,
      language: 'ur-latn',
      languageName: 'Roman Urdu',
      isCodeSwitch: false,
      reply: 'Ji bilkul! Ab main aap se Roman Urdu mein baat karunga. Batayein, main aap ki kya madad kar sakta hoon?',
      speechReply: 'جی بالکل! اب میں آپ سے رومن اردو میں بات کروں گا۔ بتائیں، میں آپ کی کیا مدد کر سکتا ہوں؟'
    };
  }

  if (
    /^(?:(?:please|can\s+you|could\s+you|will\s+you|would\s+you)\s+)?(?:talk|speak|reply|respond|chat|converse)\s+(?:to\s+me\s+)?in\s+(?:urdu|urud)(?:\s+please)?$/i.test(normalized) ||
    /^(?:switch|change(?:\s+language)?|set\s+language)\s+(?:to\s+)?(?:urdu|urud)$/i.test(normalized) ||
    /^(?:use\s+)?(?:urdu|urud)(?:\s+mode|\s+language)?$/i.test(normalized) ||
    /^(?:kya\s+(?:tum|aap|ap)\s+)?(?:ab\s+)?(?:mere\s+saath\s+|mery\s+sath\s+)?(?:urdu|urud)\s+(?:mein|me|ma)\s+baat\s+(?:karo|kro|karein|karen|karna|kar\s+(?:sakte|sakti|sakta)(?:\s+(?:ho|hain|hen))?)(?:\s+jarvis)?$/i.test(normalized) ||
    /^(?:ab\s+)?(?:urdu|urud)\s+bol(?:o|na|iye)$/i.test(normalized) ||
    /^(?:کیا\s+(?:تم|آپ)\s+)?اردو\s+میں\s+بات\s+(?:کرو|کریں|کر\s+سکتے\s+(?:ہو|ہیں)|کر\s+سکتی\s+(?:ہو|ہیں))$/u.test(clean.replace(/[.!?؟]+$/u, '').trim())
  ) {
    return {
      matched: true,
      language: 'ur',
      languageName: 'Urdu',
      isCodeSwitch: false,
      reply: 'جی بالکل! اب میں آپ سے اردو میں بات کروں گا۔ بتائیں، میں آپ کی کیا مدد کر سکتا ہوں؟',
      speechReply: 'جی بالکل! اب میں آپ سے اردو میں بات کروں گا۔ بتائیں، میں آپ کی کیا مدد کر سکتا ہوں؟'
    };
  }

  if (
    /^(?:(?:please|can\s+you|could\s+you|will\s+you|would\s+you)\s+)?(?:talk|speak|reply|respond|chat)\s+(?:to\s+me\s+)?in\s+english(?:\s+please)?$/i.test(normalized) ||
    /^(?:switch|change(?:\s+language)?|set\s+language)\s+(?:to\s+)?english$/i.test(normalized) ||
    /^(?:english)\s+(?:mein|me|ma)\s+baat\s+(?:karo|kro|karein|karen)$/i.test(normalized)
  ) {
    return {
      matched: true,
      language: 'en',
      languageName: 'English',
      isCodeSwitch: false,
      reply: 'Of course! I have switched back to English. How can I assist you?',
      speechReply: 'Of course! I have switched back to English. How can I assist you?'
    };
  }

  if (
    /^(?:(?:please|can\s+you|could\s+you|will\s+you|would\s+you)\s+)?(?:talk|speak|reply|respond|chat)\s+(?:to\s+me\s+)?in\s+hindi(?:\s+please)?$/i.test(normalized) ||
    /^(?:switch|change(?:\s+language)?|set\s+language)\s+(?:to\s+)?hindi$/i.test(normalized) ||
    /^(?:hindi)\s+(?:mein|me|ma)\s+baat\s+(?:karo|kro|karein|karen)$/i.test(normalized)
  ) {
    return {
      matched: true,
      language: 'hi',
      languageName: 'Hindi',
      isCodeSwitch: false,
      reply: 'जी बिल्कुल! अब मैं आपसे हिंदी में बात करूँगा। बताइए, मैं आपकी क्या मदद कर सकता हूँ?',
      speechReply: 'जी बिल्कुल! अब मैं आपसे हिंदी में बात करूँगा। बताइए, मैं आपकी क्या मदद कर सकता हूँ?'
    };
  }

  if (
    /^(?:switch|change(?:\s+language)?|set\s+language)\s+(?:to\s+)?auto(?:-?detect)?$/i.test(normalized) ||
    /^auto(?:-?detect)?\s+language$/i.test(normalized)
  ) {
    return {
      matched: true,
      language: 'auto',
      languageName: 'Auto-Detect',
      isCodeSwitch: false,
      reply: 'Language detection is set to automatic. Speak or write in English, Urdu, or Roman Urdu anytime.',
      speechReply: 'Language detection is set to automatic.'
    };
  }

  return { matched: false };
}
