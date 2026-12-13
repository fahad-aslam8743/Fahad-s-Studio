// Single Authoritative Gemini Model Configuration for JARVIS Worker & Doctor
// All model defaults, fallbacks, and dimensionality constants live here so Worker,
// Doctor, and tests can never drift into contradictory defaults.

export const GEMINI_DEFAULTS = Object.freeze({
  chat: 'gemini-3.6-flash',
  chatFallback: 'gemini-3.5-flash-lite',
  embed: 'gemini-embedding-001',
  embedDimensions: 768,
  stt: 'gemini-3.1-flash-lite',
  tts: 'gemini-3.8-flash-tts',
  ttsFallback: 'gemini-3.8-flash-lite-tts',
  // Gemini 3.1 Flash TTS Preview was retired in November 2026.
  // Keep fallback on the current Gemini 3.8 TTS model and its supported GenerateContent API.
  ttsGenerateContentFallbacks: Object.freeze([
    'gemini-3.8-flash-lite-tts'
  ])
});

export const OBSOLETE_EMBED_MODELS = new Set(['text-embedding-004']);

export const OBSOLETE_TTS_MODELS = new Set([
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts'
]);

function cleanModelId(value) {
  const s = String(value || '').trim();
  return s || null;
}

export function resolveChatCandidates(env = {}, requestedModel = null) {
  const primary = cleanModelId(requestedModel) || cleanModelId(env?.GEMINI_MODEL) || GEMINI_DEFAULTS.chat;
  let fallback = cleanModelId(env?.GEMINI_FALLBACK_MODEL);
  if (!fallback || fallback === primary) {
    fallback = primary === GEMINI_DEFAULTS.chat ? GEMINI_DEFAULTS.chatFallback : GEMINI_DEFAULTS.chat;
  }
  return [...new Set([primary, fallback].filter(Boolean))];
}

export function resolveGeminiModels(env = {}) {
  const chatCandidates = resolveChatCandidates(env);
  const chat = chatCandidates[0];
  const chatFallback = chatCandidates[1] || GEMINI_DEFAULTS.chatFallback;

  const rawEmbed = cleanModelId(env?.GEMINI_EMBED_MODEL);
  const embed = rawEmbed || GEMINI_DEFAULTS.embed;
  const embedIsObsolete = Boolean(rawEmbed && OBSOLETE_EMBED_MODELS.has(rawEmbed.toLowerCase()));

  const stt = cleanModelId(env?.GEMINI_STT_MODEL) || GEMINI_DEFAULTS.stt;

  const configuredTts = cleanModelId(env?.GEMINI_TTS_MODEL);
  const ttsPrimary = !configuredTts || OBSOLETE_TTS_MODELS.has(configuredTts.toLowerCase())
    ? GEMINI_DEFAULTS.tts
    : configuredTts;
  const ttsInteractionCandidates = [...new Set([ttsPrimary, GEMINI_DEFAULTS.ttsFallback].filter(Boolean))];
  const ttsGenerateContentFallbacks = [...GEMINI_DEFAULTS.ttsGenerateContentFallbacks];

  return {
    chat,
    chatFallback,
    chatCandidates,
    embed,
    embedIsObsolete,
    embedDimensions: GEMINI_DEFAULTS.embedDimensions,
    stt,
    tts: ttsPrimary,
    ttsInteractionCandidates,
    ttsGenerateContentFallbacks
  };
}
