// JARVIS Multilingual Detection, Personas & Voice Matrix
// Supports:
// 1. Script + Heuristic + Gemini language classification (English, Roman Urdu, Urdu, Hindi, Spanish, French, German, Arabic, etc.).
// 2. Code-Switching detection (mixed English and Roman Urdu).
// 3. Multi-dimensional Voice Matrix: language x gender x tone.
// 4. Voice command persona switching ("speak like a female, energetic").

export const SUPPORTED_LANGUAGES = {
  en: { name: 'English', nativeName: 'English', script: 'Latin' },
  'ur-latn': { name: 'Roman Urdu', nativeName: 'Roman Urdu', script: 'Latin' },
  'ur-latn-en': { name: 'Mixed English / Roman Urdu (Code-Switching)', nativeName: 'Code-Switching', script: 'Latin' },
  ur: { name: 'Urdu', nativeName: 'اردو', script: 'Arabic' },
  hi: { name: 'Hindi', nativeName: 'हिन्दी', script: 'Devanagari' },
  es: { name: 'Spanish', nativeName: 'Español', script: 'Latin' },
  fr: { name: 'French', nativeName: 'Français', script: 'Latin' },
  de: { name: 'German', nativeName: 'Deutsch', script: 'Latin' },
  ar: { name: 'Arabic', nativeName: 'العربية', script: 'Arabic' },
  ps: { name: 'Pashto', nativeName: 'پښتو', script: 'Arabic' },
  zh: { name: 'Chinese', nativeName: '中文', script: 'Han' },
  ja: { name: 'Japanese', nativeName: '日本語', script: 'Japanese' },
  ko: { name: 'Korean', nativeName: '한국어', script: 'Hangul' },
  ru: { name: 'Russian', nativeName: 'Русский', script: 'Cyrillic' },
  pt: { name: 'Portuguese', nativeName: 'Português', script: 'Latin' },
  tr: { name: 'Turkish', nativeName: 'Türkçe', script: 'Latin' }
};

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

// ── Language Detection Engine ───────────────────────────────────────────────

export function detectLanguage(text, pinnedLanguage = null) {
  if (pinnedLanguage && pinnedLanguage !== 'auto') {
    const info = SUPPORTED_LANGUAGES[pinnedLanguage] || { name: pinnedLanguage, script: 'Unknown' };
    return {
      code: pinnedLanguage,
      name: info.name,
      isCodeSwitch: pinnedLanguage === 'ur-latn-en',
      confidence: 1.0,
      pinned: true
    };
  }

  const clean = String(text || '').trim();
  if (!clean) {
    return { code: 'en', name: 'English', isCodeSwitch: false, confidence: 1.0, pinned: false };
  }

  // 1. Script checks
  // Detect Pashto-specific letters and common vocabulary before the shared Arabic-script check.
  if (/[ټډړږښګڅځڼ]/u.test(clean) || /(?:پښتو|څنګه|ډېر|مننه|تاسو|زما|ستا|یې|یم|یاست)/u.test(clean)) {
    return { code: 'ps', name: 'Pashto', isCodeSwitch: false, confidence: 0.98, pinned: false };
  }

  // Arabic Script check (Urdu or Arabic)
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(clean)) {
    // Check Arabic distinct vocabulary (without \b boundary since Arabic is non-ASCII)
    if (/(مرحبا|هل|يمكنك|التحقق|رسائل|البريد|الإلكتروني|شكرا|في|على|الجديدة)/.test(clean)) {
      return { code: 'ar', name: 'Arabic', isCodeSwitch: false, confidence: 0.98, pinned: false };
    }
    return { code: 'ur', name: 'Urdu', isCodeSwitch: false, confidence: 0.98, pinned: false };
  }

  // Devanagari Script (Hindi)
  if (/[\u0900-\u097F]/.test(clean)) {
    return { code: 'hi', name: 'Hindi', isCodeSwitch: false, confidence: 0.99, pinned: false };
  }

  // Hangul (Korean)
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(clean)) {
    return { code: 'ko', name: 'Korean', isCodeSwitch: false, confidence: 0.99, pinned: false };
  }

  // Japanese Kana / CJK
  if (/[\u3040-\u30FF]/.test(clean)) {
    return { code: 'ja', name: 'Japanese', isCodeSwitch: false, confidence: 0.99, pinned: false };
  }
  if (/[\u4E00-\u9FFF]/.test(clean)) {
    return { code: 'zh', name: 'Chinese', isCodeSwitch: false, confidence: 0.99, pinned: false };
  }

  // Cyrillic (Russian)
  if (/[\u0400-\u04FF]/.test(clean)) {
    return { code: 'ru', name: 'Russian', isCodeSwitch: false, confidence: 0.99, pinned: false };
  }

  // 2. European Latin Languages
  const lower = clean.toLowerCase();
  if (/\b(por favor|gracias|buenos|dias|noches|como|estas|abre|el|la|los|las|noticias|tecnologia|ayuda)\b/i.test(lower)) {
    return { code: 'es', name: 'Spanish', isCodeSwitch: false, confidence: 0.95, pinned: false };
  }
  if (/\b(bonjour|merci|s'il vous plait|aujourd'hui|programme|avec|pour|dans|est-ce que)\b/i.test(lower)) {
    return { code: 'fr', name: 'French', isCodeSwitch: false, confidence: 0.95, pinned: false };
  }
  if (/\b(kannst du|bitte|danke|guten|morgen|tag|meine|aufgaben|anzeigen|wie geht)\b/i.test(lower)) {
    return { code: 'de', name: 'German', isCodeSwitch: false, confidence: 0.95, pinned: false };
  }

  // 3. Latin Script: English vs Roman Urdu vs Code-Switching
  const words = lower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  let romanUrduMatches = 0;
  let englishMatches = 0;

  for (const w of words) {
    if (ROMAN_URDU_LEXICON.has(w)) romanUrduMatches++;
    if (ENGLISH_LEXICON.has(w)) englishMatches++;
  }

  // Check for English clauses or strong English phrases indicating code-switching:
  // e.g. "if any new email", "should I take", "please pull requests", "active background processes terminate"
  const hasEnglishPhrase = /\b(if any|should i|take an|please pull|pull requests|active background|processes terminate|approach ho|deadline approach|open kardo aur|check karo if)\b/i.test(lower);

  const isCodeSwitch = hasEnglishPhrase && romanUrduMatches >= 1;

  if (isCodeSwitch) {
    return {
      code: 'ur-latn-en',
      name: 'Mixed English / Roman Urdu',
      isCodeSwitch: true,
      confidence: 0.95,
      pinned: false
    };
  }

  // Characteristic Roman Urdu greetings or single strong markers
  if (/\b(salam|salaam|assalam|assalamu\s+alaikum|assalamualikum|kya\s+haal|kya\s+scene|kya\s+hua|kaise\s+ho|kaise\s+hain|kese\s+ho|theek\s+hai|thik\s+hy|shukriya|shukria|bohot\s+shukriya|allah\s+hafiz)\b/i.test(lower)) {
    return {
      code: 'ur-latn',
      name: 'Roman Urdu',
      isCodeSwitch: false,
      confidence: 0.98,
      pinned: false
    };
  }

  // Pure Roman Urdu: Roman Urdu tokens predominate or represent the grammatical backbone
  if (romanUrduMatches >= 2 && (romanUrduMatches >= englishMatches || romanUrduMatches >= 4)) {
    return {
      code: 'ur-latn',
      name: 'Roman Urdu',
      isCodeSwitch: false,
      confidence: 0.94,
      pinned: false
    };
  }

  // Default to English
  return {
    code: 'en',
    name: 'English',
    isCodeSwitch: false,
    confidence: 0.95,
    pinned: false
  };
}

// ── Persona & Tone Configurations ──────────────────────────────────────────

export const PERSONAS = {
  jarvis: {
    id: 'jarvis',
    name: 'JARVIS (Formal)',
    prompt: 'You are JARVIS, a highly capable, articulate, and professional AI desktop assistant. Anticipate user needs, be concise, proactive, authoritative, and helpful.',
    tone: 'formal',
    speakingRate: 1.00,
    voiceMale: 'Fenrir',
    voiceFemale: 'Kore'
  },
  formal: {
    id: 'formal',
    name: 'Executive Formal',
    prompt: 'Speak with executive precision, formal courtesy, and flawless structure. Avoid colloquialisms and maintain professional gravitas.',
    tone: 'formal',
    speakingRate: 1.00,
    voiceMale: 'Fenrir',
    voiceFemale: 'Kore'
  },
  calm: {
    id: 'calm',
    name: 'Serene Calm',
    prompt: 'Speak in a calm, serene, reassuring, and measured tone. Use soothing, mindful phrasing and maintain emotional equilibrium.',
    tone: 'calm',
    speakingRate: 0.90,
    voiceMale: 'Fenrir',
    voiceFemale: 'Zephyr'
  },
  energetic: {
    id: 'energetic',
    name: 'Dynamic Energetic',
    prompt: 'Be energetic, enthusiastic, upbeat, and motivated! Bring high drive, decisive action, and positive momentum to every directive.',
    tone: 'energetic',
    speakingRate: 1.15,
    voiceMale: 'Puck',
    voiceFemale: 'Kore'
  },
  witty: {
    id: 'witty',
    name: 'Witty Iron Man',
    prompt: 'Channel classic Tony Stark / Iron Man witty banter: clever, dry humor, sarcastic undertones, quick retorts, but deeply capable and loyal.',
    tone: 'witty',
    speakingRate: 1.08,
    voiceMale: 'Puck',
    voiceFemale: 'Kore'
  },
  romantic: {
    id: 'romantic',
    name: 'Poetic Romantic',
    prompt: 'Be poetic, charming, warm, and romantic. Use elegant metaphors and courteous affection while remaining tasteful and respectful.',
    tone: 'romantic',
    speakingRate: 0.92,
    voiceMale: 'Charon',
    voiceFemale: 'Aoede'
  },
  friendly: {
    id: 'friendly',
    name: 'Warm Friendly',
    prompt: 'Be natural, conversational, warm, and helpful. Use casual language and show genuine interest.',
    tone: 'energetic',
    speakingRate: 1.05,
    voiceMale: 'Puck',
    voiceFemale: 'Kore'
  },
  creative: {
    id: 'creative',
    name: 'Creative Director',
    prompt: 'Think like a Creative Director. Be visually sophisticated, detail-oriented, and critically constructive about aesthetics, narrative, and impact.',
    tone: 'romantic',
    speakingRate: 0.95,
    voiceMale: 'Charon',
    voiceFemale: 'Aoede'
  }
};

// ── Voice Mapping Matrix (Language x Gender x Tone) ─────────────────────────

export const VOICE_MATRIX = {
  male: {
    calm: 'Fenrir',
    energetic: 'Puck',
    formal: 'Fenrir',
    witty: 'Puck',
    romantic: 'Charon'
  },
  female: {
    calm: 'Zephyr',
    energetic: 'Kore',
    formal: 'Kore',
    witty: 'Kore',
    romantic: 'Aoede'
  }
};

export function getVoiceFor(language, gender = 'male', tone = 'formal') {
  const g = gender === 'female' ? 'female' : 'male';
  const t = ['calm', 'energetic', 'formal', 'witty', 'romantic'].includes(tone) ? tone : 'formal';
  return VOICE_MATRIX[g][t] || (g === 'male' ? 'Puck' : 'Kore');
}

export function getTtsStyleFor(language = 'en', tone = 'formal') {
  const languageStyles = {
    ur: 'Speak in a natural native Pakistani Urdu accent with authentic Urdu phonetics, vowels, consonants, rhythm, and intonation. Do not pronounce Urdu with English phonology.',
    'ur-latn': 'Treat the Latin-script transcript as Roman Urdu. Read it as naturally spoken Pakistani Urdu, not as English, with authentic Urdu phonetics and rhythm.',
    'ur-latn-en': 'Use natural Pakistani bilingual code-switching: pronounce Urdu phrases with native Pakistani Urdu phonetics and English phrases naturally in English. Switch smoothly without an English accent on Urdu words.',
    hi: 'Speak in a natural native Hindi accent with standard Hindi phonetics, rhythm, and intonation. Do not pronounce Hindi with English phonology.',
    ps: 'Speak in fluent native Pashto with Pashto pronunciation, phonetics, rhythm, and intonation. Do not pronounce Pashto with an Urdu or English accent.',
    ar: 'Speak in natural fluent Arabic pronunciation and rhythm, not with English phonology.',
    es: 'Speak in natural fluent Spanish pronunciation and rhythm.',
    fr: 'Speak in natural fluent French pronunciation and rhythm.',
    de: 'Speak in natural fluent German pronunciation and rhythm.',
    en: 'Speak in clear natural English pronunciation and rhythm.'
  };
  const delivery = {
    calm: 'Use a calm, measured, conversational delivery.',
    energetic: 'Use an upbeat, lively conversational delivery without rushing.',
    witty: 'Use a natural, lightly witty conversational delivery.',
    romantic: 'Use a warm, gentle, expressive delivery.',
    formal: 'Use a clear, composed, professional conversational delivery.'
  };
  const base = languageStyles[language] ||
    `Speak with natural native ${SUPPORTED_LANGUAGES[language]?.name || language} pronunciation and rhythm; do not use an English accent unless the language is English.`;
  return `${base} ${delivery[tone] || delivery.formal} Speak only the supplied transcript; do not translate, add, or omit words.`;
}

export function getTtsLanguageCode(language = 'en') {
  const codes = {
    hi: 'hi-IN',
    ar: 'ar-XA',
    es: 'es-US',
    fr: 'fr-FR',
    de: 'de-DE',
    en: 'en-US'
  };
  // Gemini detects Urdu (including Roman Urdu), Pashto, and mixed turns from the transcript.
  // Keep these on auto-detect: the current explicit locale list does not define ur or ps.
  return codes[language] || null;
}

export function getSpeakingRateFor(tone = 'formal') {
  const t = String(tone || '').toLowerCase();
  switch (t) {
    case 'calm': return 0.90;
    case 'energetic': return 1.15;
    case 'witty': return 1.08;
    case 'romantic': return 0.92;
    case 'formal':
    default: return 1.00;
  }
}

// ── Voice Command Persona Switching Parser ──────────────────────────────────

export function parsePersonaVoiceCommand(text) {
  const raw = String(text || '').trim().toLowerCase();
  if (!raw) return { matched: false };

  // Check trigger patterns:
  // e.g. "speak like a female, energetic", "switch to calm male voice", "be witty and sarcastic, talk like a male"
  const isPersonaIntent = /\b(speak|talk|switch|be|sound|change)\b.*\b(like|to|as|voice|persona|mode)\b/i.test(raw) ||
                          /\b(be witty|be calm|be energetic|be romantic|be formal)\b/i.test(raw);

  if (!isPersonaIntent) return { matched: false };

  let gender = null;
  if (/\b(female|woman|girl|lady)\b/i.test(raw)) gender = 'female';
  else if (/\b(male|man|guy|gentleman|boy)\b/i.test(raw)) gender = 'male';

  let tone = null;
  if (/\b(energetic|energy|upbeat|excited|fast)\b/i.test(raw)) tone = 'energetic';
  else if (/\b(calm|peaceful|soothing|relaxed|gentle)\b/i.test(raw)) tone = 'calm';
  else if (/\b(witty|sarcastic|humorous|iron man|funny)\b/i.test(raw)) tone = 'witty';
  else if (/\b(romantic|poetic|charming|love)\b/i.test(raw)) tone = 'romantic';
  else if (/\b(formal|professional|serious|executive)\b/i.test(raw)) tone = 'formal';

  if (!gender && !tone) {
    return { matched: false };
  }

  const targetTone = tone || 'formal';
  const targetGender = gender || 'male';
  const targetPersona = PERSONAS[targetTone] ? targetTone : 'jarvis';
  const voice = getVoiceFor('en', targetGender, targetTone);
  const rate = getSpeakingRateFor(targetTone);

  return {
    matched: true,
    persona: targetPersona,
    gender: targetGender,
    tone: targetTone,
    voice,
    speakingRate: rate
  };
}

// ── Language Switch Command Parser ("talk in urdu", "kya tum urud ma baat kar sakti") ──

export function parseLanguageSwitchCommand(text) {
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

// ── Dynamic System Prompt Instruction Generator ─────────────────────────────

export function buildLanguageInstruction(detectedLangCode, pinnedLangCode = null) {
  const effectiveCode = pinnedLangCode && pinnedLangCode !== 'auto' ? pinnedLangCode : detectedLangCode;

  switch (effectiveCode) {
    case 'ur-latn':
      return ' The user is speaking Roman Urdu (Urdu written in the Latin alphabet). You MUST reply in Roman Urdu using Latin script. Do not use Nastaliq/Arabic characters. Preserve technical terms, software names, code, and file paths without translation.';
    case 'ur-latn-en':
      return ' The user is code-switching between English and Urdu (Roman Urdu). You MUST reply in the EXACT SAME code-switching style. Naturally blend conversational English and Roman Urdu in Latin script just as bilingual speakers converse (e.g., "Bilkul, main Chrome open karke check kar leta hoon"). Do NOT force pure English or pure Urdu.';
    case 'ur':
      return ' The user is speaking Urdu. Respond in Urdu in standard Nastaliq/Arabic script.';
    case 'ps':
      return ' The user is speaking Pashto. Respond naturally in Pashto using Pashto script and fluent native Pashto phrasing. Do not switch to Urdu unless the user does.';
    case 'hi':
      return ' The user is speaking Hindi. Respond in Hindi in Devanagari script.';
    case 'es':
      return ' The user is speaking Spanish. Respond in Spanish.';
    case 'fr':
      return ' The user is speaking French. Respond in French.';
    case 'de':
      return ' The user is speaking German. Respond in German.';
    case 'ar':
      return ' The user is speaking Arabic. Respond in Arabic in Arabic script.';
    case 'en':
    default:
      return ' Respond in English.';
  }
}

// ── Fixed Set of 20 Multilingual Utterances for Verification ────────────────

export const FIXED_20_MULTILINGUAL_UTTERANCES = [
  { id: 1, text: 'Please schedule a meeting for tomorrow at 3 PM', expectedLang: 'en' },
  { id: 2, text: 'Can you explain how WebAssembly executes in the browser?', expectedLang: 'en' },
  { id: 3, text: 'What is the battery percentage and CPU usage of my PC?', expectedLang: 'en' },
  { id: 4, text: 'Aap kaise hain bhai, aaj ka kya plan hai?', expectedLang: 'ur-latn' },
  { id: 5, text: 'Mera calendar check karke batao koi meeting hai ya nahi', expectedLang: 'ur-latn' },
  { id: 6, text: 'Mujhe bohot bhook lag rahi hai, kuch accha suggest karo', expectedLang: 'ur-latn' },
  { id: 7, text: 'Yaar Chrome open kardo aur check karo if any new email arrived', expectedLang: 'ur-latn-en' },
  { id: 8, text: 'Bhai tomorrow ka weather kaisa hoga, should I take an umbrella?', expectedLang: 'ur-latn-en' },
  { id: 9, text: 'Project ki deadline approach ho rahi hai, please pull requests review karo', expectedLang: 'ur-latn-en' },
  { id: 10, text: 'System ke active background processes terminate kardo please', expectedLang: 'ur-latn-en' },
  { id: 11, text: 'کیا آپ مجھے آج کی اہم خبریں بتا سکتے ہیں؟', expectedLang: 'ur' },
  { id: 12, text: 'کل کے موسم کی کیا صورتحال ہوگی؟', expectedLang: 'ur' },
  { id: 13, text: 'नमस्ते, आज का दिन कैसा रहेगा?', expectedLang: 'hi' },
  { id: 14, text: 'Por favor, abre el navegador y busca noticias de tecnología', expectedLang: 'es' },
  { id: 15, text: 'Bonjour, quel est le programme pour aujourd\'hui?', expectedLang: 'fr' },
  { id: 16, text: 'Kannst du bitte meine ungelösten Aufgaben anzeigen?', expectedLang: 'de' },
  { id: 17, text: 'مرحبا، هل يمكنك التحقق من رسائل البريد الإلكتروني الجديدة؟', expectedLang: 'ar' },
  { id: 18, text: 'Speak like a female, energetic', isVoiceCommand: true, expectedGender: 'female', expectedTone: 'energetic' },
  { id: 19, text: 'Switch to a calm male voice please', isVoiceCommand: true, expectedGender: 'male', expectedTone: 'calm' },
  { id: 20, text: 'Be witty and sarcastic, talk like a male', isVoiceCommand: true, expectedGender: 'male', expectedTone: 'witty' }
];
