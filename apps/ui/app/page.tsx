'use client';
import {useState, useRef, useEffect} from 'react';
import dynamic from 'next/dynamic';
import Wave from '../components/Wave';
import EmailPanel from '../components/EmailPanel';
import VideoPanel from '../components/VideoPanel';
import WakeWord from '../components/WakeWord';
import LiveComputerOperator from '../components/LiveComputerOperator';
import DevicesPanel from '../components/DevicesPanel';
import DesktopPermissions from '../components/DesktopPermissions';
import RemoteInbox from '../components/RemoteInbox';
import WhatsAppPanel, {type WhatsAppNative} from '../components/WhatsAppPanel';
import DiagnosticsPanel from '../components/DiagnosticsPanel';
import PersonaManager from '../components/PersonaManager';
import SchedulerPanel from '../components/SchedulerPanel';
import IronManHud from '../components/IronManHud';
import PerformancePanel from '../components/PerformancePanel';
import NotificationsPanel from '../components/NotificationsPanel';
import DevToolsPanel from '../components/DevToolsPanel';
import SettingsPanel from '../components/SettingsPanel';
import SetupWizard from '../components/SetupWizard';
import {AudioStreamer} from '../lib/audio-streamer';
import {SpeechChunker, formatTextForFastSpeech} from '../lib/speech-chunker';
import {runAgentLoop, cleanSpeech} from '../lib/agent-loop';
import {isActionOrToolRequest, resolveIntent} from '../lib/intent-router';
import {AudioStateMachine} from '../lib/audio-state-machine';
import {
  detectClientLanguage,
  resolveInteractiveLanguage,
  parseLanguageSwitchCommand,
  type LanguageInfo
} from '../lib/language-detector';

const Core = dynamic(() => import('../components/Core'), {ssr: false});
type Line = {role: 'user' | 'assistant'; content: string; time?: string};
type TimingMetrics = {
  firstTextMs?: number;
  firstSentenceMs?: number;
  firstAudioMs?: number;
  playStartMs?: number;
  totalMs?: number;
  ttsEngine?: string;
  fastPath?: boolean;
  utteranceIntervalMs?: number;
  voiceName?: string;
};

declare global {
  interface Window {
    jarvis?: WhatsAppNative & {
      platform: string;
      version: string;
      desktopDiagnostics?: () => Promise<any>;
      listTools: () => Promise<Array<{name: string; risk: string; description: string}>>;
      listPolicies?: () => Promise<Array<{name: string; risk: string; minimum: string}>>;
      setPolicy?: (name: string, risk: string) => Promise<any>;
      checkUpdates?: () => Promise<any>;
      downloadUpdate?: () => Promise<any>;
      installUpdate?: () => Promise<any>;
      onUpdateStatus?: (fn: (update: any) => void) => () => void;
      propose: (name: string, args: unknown) => Promise<any>;
      decide: (id: string, approved: boolean) => Promise<any>;
      videoPropose: (kind: string, plan?: unknown) => Promise<any>;
      videoDecide: (id: string, approved: boolean) => Promise<any>;
      publishGetSettings?: () => Promise<any>;
      publishSaveSettings?: (settings: unknown) => Promise<any>;
      publishGetTokens?: () => Promise<any>;
      publishGetAppConfigStatus?: () => Promise<any>;
      publishSaveAppConfig?: (platform: string, config: unknown) => Promise<any>;
      publishConnect?: (platform: string) => Promise<any>;
      publishListQueue?: () => Promise<any>;
      publishHonestRequirements?: () => Promise<any>;
      publishGenerateMetadata?: (brief: unknown, platform: string, language?: string) => Promise<any>;
      openExternal: (url: string) => Promise<void>;
      openLocalVideo?: (filePath: string) => Promise<any>;
      loadSettings?: () => Promise<{status: string; apiUrl?: string; token?: string; isDev?: boolean; defaultDevApi?: string}>;
      saveSettings?: (apiUrl: string, token: string) => Promise<{status: string}>;
      onVideoProgress?: (listener: (detail: any) => void) => () => void;
      onGlobalPtt?: (handler: () => void) => () => void;
      showAndFocus?: () => Promise<any>;
      maximizeWindow?: () => Promise<any>;
      minimizeWindow?: () => Promise<any>;
      systemPerformance?: () => Promise<any>;
      onPerformanceUpdate?: (listener: (stats: any) => void) => () => void;
      notificationsList?: (filter?: unknown) => Promise<any>;
      notificationsAdd?: (source: string, sender: string, title: string, body: string, metadata?: unknown) => Promise<any>;
      notificationsDismiss?: (id: string) => Promise<any>;
      notificationsMarkRead?: (id: string) => Promise<any>;
      notificationsMarkAllRead?: () => Promise<any>;
      notificationsGetDnd?: () => Promise<any>;
      notificationsSetDnd?: (enabled: boolean) => Promise<any>;
      notificationsDigest?: () => Promise<any>;
      onNotificationNew?: (handler: (item: any) => void) => () => void;
    };
    irfan?: WhatsAppNative & {
      platform: string;
      version: string;
      desktopDiagnostics?: () => Promise<any>;
      listTools: () => Promise<Array<{name: string; risk: string; description: string}>>;
      listPolicies?: () => Promise<Array<{name: string; risk: string; minimum: string}>>;
      setPolicy?: (name: string, risk: string) => Promise<any>;
      checkUpdates?: () => Promise<any>;
      downloadUpdate?: () => Promise<any>;
      installUpdate?: () => Promise<any>;
      onUpdateStatus?: (fn: (update: any) => void) => () => void;
      propose: (name: string, args: unknown) => Promise<any>;
      decide: (id: string, approved: boolean) => Promise<any>;
      videoPropose: (kind: string, plan?: unknown) => Promise<any>;
      videoDecide: (id: string, approved: boolean) => Promise<any>;
      publishGetSettings?: () => Promise<any>;
      publishSaveSettings?: (settings: unknown) => Promise<any>;
      publishGetTokens?: () => Promise<any>;
      publishGetAppConfigStatus?: () => Promise<any>;
      publishSaveAppConfig?: (platform: string, config: unknown) => Promise<any>;
      publishConnect?: (platform: string) => Promise<any>;
      publishListQueue?: () => Promise<any>;
      publishHonestRequirements?: () => Promise<any>;
      publishGenerateMetadata?: (brief: unknown, platform: string, language?: string) => Promise<any>;
      openExternal: (url: string) => Promise<void>;
      openLocalVideo?: (filePath: string) => Promise<any>;
      loadSettings?: () => Promise<{status: string; apiUrl?: string; token?: string; isDev?: boolean; defaultDevApi?: string}>;
      saveSettings?: (apiUrl: string, token: string) => Promise<{status: string}>;
      onVideoProgress?: (listener: (detail: any) => void) => () => void;
      onGlobalPtt?: (handler: () => void) => () => void;
      showAndFocus?: () => Promise<any>;
      maximizeWindow?: () => Promise<any>;
      minimizeWindow?: () => Promise<any>;
      systemPerformance?: () => Promise<any>;
      onPerformanceUpdate?: (listener: (stats: any) => void) => () => void;
      notificationsList?: (filter?: unknown) => Promise<any>;
      notificationsAdd?: (source: string, sender: string, title: string, body: string, metadata?: unknown) => Promise<any>;
      notificationsDismiss?: (id: string) => Promise<any>;
      notificationsMarkRead?: (id: string) => Promise<any>;
      notificationsMarkAllRead?: () => Promise<any>;
      notificationsGetDnd?: () => Promise<any>;
      notificationsSetDnd?: (enabled: boolean) => Promise<any>;
      notificationsDigest?: () => Promise<any>;
      onNotificationNew?: (handler: (item: any) => void) => () => void;
    };
  }
}

const DEFAULT_API = process.env.NEXT_PUBLIC_JARVIS_API_URL || process.env.NEXT_PUBLIC_IRFAN_API_URL || 'http://127.0.0.1:8787';

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = reader.result as string;
      const base64 = dataUrl.split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = () => {
      try {
        blob.arrayBuffer().then(buf => {
          const bytes = new Uint8Array(buf);
          let binary = '';
          const chunk = 8192;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
          }
          resolve(btoa(binary));
        }).catch(reject);
      } catch (err) {
        reject(err);
      }
    };
    reader.readAsDataURL(blob);
  });
}

export default function Home() {
  const [waDraft, setWaDraft] = useState<{nonce: number; recipient: string; body: string} | null>(null);
  const [toolName, setToolName] = useState('list_running_apps');
  const [toolArgs, setToolArgs] = useState('{}');
  const [toolList, setToolList] = useState<Array<{name: string; risk: string; description: string}>>([]);
  const [pending, setPending] = useState<{
    id: string;
    tool: string;
    args: unknown;
    resume?: {message: string; history: Array<{name: string; args: unknown; result: unknown}>};
  } | null>(null);
  const [toolResult, setToolResult] = useState('');
  const [apiUrl, setApiUrl] = useState(DEFAULT_API);
  const [isDevMode, setIsDevMode] = useState(false);
  const [mobilePaired, setMobilePaired] = useState(false);
  const [isMobileApp, setIsMobileApp] = useState(false);
  const [engine, setEngine] = useState<'local' | 'fal'>('local');
  const [unreadIds, setUnreadIds] = useState<string[]>([]);
  const [tab, setTab] = useState<'console' | 'perf' | 'notifs' | 'personas' | 'scheduler' | 'email' | 'video' | 'devices' | 'whatsapp' | 'settings' | 'devtools'>('console');
  const [policies, setPolicies] = useState<Array<{name: string; risk: string; minimum: string}>>([]);
  const [showSetup, setShowSetup] = useState(false);
  const [liveReady, setLiveReady] = useState(false);
  const [liveActive, setLiveActive] = useState(false);
  const [liveLaunch, setLiveLaunch] = useState<{id: number; event: any} | null>(null);
  const liveLaunchCounterRef = useRef(0);
  const [voiceMode, setVoiceMode] = useState<'local' | 'cloud'>('local');
  const speechQueueRef = useRef<Array<{
    text: string;
    onFirstAudio?: () => void;
    prefetchPromise?: Promise<Response>;
    prefetchAbort?: AbortController;
    useCloud?: boolean;
    spokenLang?: string;
  }>>([]);
  const isSpeakingChunkRef = useRef(false);
  const activeUtterancesRef = useRef(0);
  const lastChunkEndRef = useRef(0);
  const [metaVoices, setMetaVoices] = useState<{male?: string; female?: string}>({});
  
  // Persistent Conversation History
  const [messages, setMessages] = useState<Line[]>([]);

  // Real-Time Hollywood Telemetry Logs
  const [telemetryLogs, setTelemetryLogs] = useState<string[]>([
    'JARVIS KERNEL v3.0 ONLINE',
    'ACOUSTIC RECOGNITION ARMED',
    'WIN32 RUNTIME AUTOMATION READY'
  ]);

  const [input, setInput] = useState('');
  const [persona, setPersona] = useState('jarvis');
  const [tone, setTone] = useState('formal');
  const [speakingRate, setSpeakingRate] = useState(1.0);
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [language, setLanguage] = useState('auto');
  const [detectedLang, setDetectedLang] = useState<LanguageInfo | null>(null);
  const detectedLangRef = useRef<LanguageInfo | null>(null);
  function updateDetectedLang(info: LanguageInfo | null) {
    detectedLangRef.current = info;
    setDetectedLang(info);
  }
  const [low, setLow] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [memories, setMemories] = useState<Array<{id: string; fact: string; importance: number}>>([]);
  const [fact, setFact] = useState('');
  const [error, setError] = useState('');
  const [metrics, setMetrics] = useState<TimingMetrics | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const audioCtx = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const utterance = useRef<HTMLAudioElement | null>(null);
  const stop = useRef<AbortController | null>(null);
  const streamerRef = useRef<AudioStreamer | null>(null);
  const liveAudioStreamStartedRef = useRef(false);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const lastSpokenUtteranceRef = useRef<string>('');
  const recentSpokenPhrasesRef = useRef<string[]>([]);
  const isAudioPlayingRef = useRef<boolean>(false);
  const lastSpeechEndTimeRef = useRef<number>(0);
  const [audioStateName, setAudioStateName] = useState<string>('Listening');
  const [wakePhrase, setWakePhrase] = useState<string>('Hey Jarvis');
  const audioStateMachineRef = useRef<AudioStateMachine | null>(null);
  if (!audioStateMachineRef.current) {
    audioStateMachineRef.current = new AudioStateMachine({
      commandTimeoutMs: 6000,
      drainDurationMs: 900,
      cooldownMs: 2000,
      onStateTransition: (from, to, turnId) => {
        setAudioStateName(audioStateMachineRef.current?.getHumanStatus(to) || to);
        addTelemetry(`[AUDIO STATE: ${from} -> ${to} (${turnId.slice(-6)})]`);
        if (typeof window !== 'undefined' && (window as any).irfan?.lifecycleUpdateStatus) {
          void (window as any).irfan.lifecycleUpdateStatus(audioStateMachineRef.current?.getHumanStatus(to) || to);
        }
      },
      onTimeout: (turnId) => {
        addTelemetry(`[WAKE SENSOR: COMMAND WINDOW TIMED OUT (${turnId.slice(-6)})]`);
      }
    });
  }

  function changePersona(p: string) {
    setPersona(p);
    try { localStorage.setItem('jarvis_persona', p); } catch {}
  }

  function changeGender(g: 'male' | 'female') {
    setGender(g);
    try { localStorage.setItem('jarvis_gender', g); } catch {}
  }

  const auth = () => ({Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'});
  const isLocalWorker = apiUrl.includes('127.0.0.1:8787') || apiUrl.includes('localhost:8787');

  function addTelemetry(text: string) {
    const time = new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'});
    setTelemetryLogs(prev => [...prev.slice(-7), `${time} ${text}`]);
  }

  // Restore conversation history, persona, and voice gender from localStorage on load
  useEffect(() => {
    try {
      const savedPersona = localStorage.getItem('jarvis_persona');
      if (savedPersona) setPersona(savedPersona);
      const savedGender = localStorage.getItem('jarvis_gender');
      if (savedGender === 'male' || savedGender === 'female') setGender(savedGender);
      const hasDesktopBridge = Boolean((window as any).jarvis || (window as any).irfan);
      if (!hasDesktopBridge) {
        const savedToken = sessionStorage.getItem('jarvis_token');
        try {
          localStorage.removeItem('jarvis_token');
          localStorage.removeItem('jarvis_api_url');
        } catch {}
        setApiUrl('https://fahad-s-studio.notxfahad.workers.dev');
        if (savedToken) setToken(savedToken);
        setShowSetup(false);
      } else {
        const firstRunDone = localStorage.getItem('jarvis_first_run_completed');
        if (!firstRunDone) {
          setShowSetup(true);
        }
      }
      const saved = localStorage.getItem('jarvis_chat_history');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
          return;
        }
      }
    } catch {}
    // Initial welcome if history was empty
    setMessages([{
      role: 'assistant',
      content: 'JARVIS online and ready. Say "Hey Jarvis" or type a command.',
      time: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})
    }]);
  }, []);

  // Persist conversation history cleanly (scroll stays scoped inside IronManHud)
  useEffect(() => {
    if (messages.length > 0) {
      try {
        localStorage.setItem('jarvis_chat_history', JSON.stringify(messages.slice(-50)));
      } catch {}
    }
  }, [messages]);

  function clearChatHistory() {
    setMessages([{
      role: 'assistant',
      content: 'Conversation history reset. System ready for directives.',
      time: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})
    }]);
    try {
      localStorage.removeItem('jarvis_chat_history');
    } catch {}
    addTelemetry('[TELEMETRY: CHAT HISTORY RESET]');
  }

  const request = async (route: string, init: RequestInit = {}) => {
    const r = await fetch((apiUrl.endsWith('/') ? apiUrl.slice(0, -1) : apiUrl) + route, {
      ...init,
      headers: {...auth(), ...(init.headers || {})}
    });
    if (!r.ok) throw Error('API ' + r.status + ' ' + (await r.text()));
    return r.json();
  };

  const reload = async () => {
    try {
      setMemories(await request('/memories'));
      setError('');
    } catch (e) {
      setError(String(e));
    }
  };

  // Initialize Web Audio streamer for low-latency PCM chunks
  function getStreamer(): AudioStreamer {
    if (!streamerRef.current) {
      streamerRef.current = new AudioStreamer({
        sampleRate: 24000,
        onPlaybackStart: () => {
          isAudioPlayingRef.current = true;
          setSpeaking(true);
        },
        onPlaybackEnd: () => {
          if (isSpeakingChunkRef.current || speechQueueRef.current.length > 0) {
            return;
          }
          isAudioPlayingRef.current = false;
          lastSpeechEndTimeRef.current = Date.now();
          setSpeaking(false);
          audioStateMachineRef.current?.onSpeakingComplete();
        },
        onError: (err) => console.warn('[AudioStreamer error]', err)
      });
    }
    return streamerRef.current;
  }

  const activeTtsAbortsRef = useRef<Set<AbortController>>(new Set());

  function resolveSpokenLanguage(text: string): string {
    if (language && language !== 'auto' && language !== 'en') return language;
    const textLang = detectClientLanguage(text, null).code;
    if (textLang !== 'en') return textLang;
    const turnLang = detectedLangRef.current?.code;
    if (turnLang && turnLang !== 'en') return turnLang;
    return 'en';
  }

  function hasLocalVoiceForLanguage(langCode: string): boolean {
    if (!langCode || langCode === 'en') return true;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return false;
    const lowerCode = langCode.toLowerCase();
    if (lowerCode === 'ur' || lowerCode === 'ur-latn' || lowerCode === 'ur-latn-en') {
      return voices.some(v => v.lang.toLowerCase().startsWith('ur'));
    }
    const prefix = lowerCode.split('-')[0];
    return voices.some(v => v.lang.toLowerCase().startsWith(prefix));
  }

  function shouldRouteToCloudTts(spokenLang: string): boolean {
    if (voiceMode === 'cloud') return true;
    // Non-English accent quality must not depend on whichever speech packs the device has installed.
    if (spokenLang !== 'en' && (token || mobilePaired)) return true;
    return false;
  }

  function startCloudTtsFetch(cleanText: string, ttsCtrl: AbortController, spokenLangOverride?: string): Promise<Response> {
    const preferredVoice = gender === 'male' ? metaVoices.male || 'Puck' : metaVoices.female || 'Kore';
    const effectiveLang = spokenLangOverride || resolveSpokenLanguage(cleanText);
    activeTtsAbortsRef.current.add(ttsCtrl);
    return fetch(apiUrl.replace(/\/$/, '') + '/tts/stream', {
      method: 'POST',
      headers: auth(),
      body: JSON.stringify({
        text: cleanText,
        persona,
        gender,
        tone,
        speakingRate,
        voice: preferredVoice,
        language: effectiveLang
      }),
      signal: ttsCtrl.signal
    });
  }

  function enqueueSpeech(text: string, onFirstAudio?: () => void, spokenLangOverride?: string, speechOverrideText?: string) {
    const rawClean = cleanSpeech(speechOverrideText || text);
    if (!rawClean) return;
    const spokenLang = spokenLangOverride || resolveSpokenLanguage(rawClean);
    const useCloud = shouldRouteToCloudTts(spokenLang);
    const clean = formatTextForFastSpeech(rawClean, {aggressivePunctuationSmoothing: !useCloud});
    if (!clean) return;
    isAudioPlayingRef.current = true;
    setSpeaking(true);
    const norm = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm) {
      recentSpokenPhrasesRef.current.push(norm);
      if (recentSpokenPhrasesRef.current.length > 30) recentSpokenPhrasesRef.current.shift();
    }

    let prefetchAbort: AbortController | undefined;
    let prefetchPromise: Promise<Response> | undefined;
    if (useCloud) {
      prefetchAbort = new AbortController();
      prefetchPromise = startCloudTtsFetch(clean, prefetchAbort, spokenLang);
    }

    speechQueueRef.current.push({text: clean, onFirstAudio, prefetchPromise, prefetchAbort, useCloud, spokenLang});
    void processSpeechQueue();
  }

  async function processSpeechQueue() {
    if (isSpeakingChunkRef.current || speechQueueRef.current.length === 0) return;
    const item = speechQueueRef.current.shift();
    if (!item) return;

    // In local SpeechSynthesis mode, coalesce queued local chunks into a continuous utterance
    // so Windows SAPI5 does not insert dead audio gaps at sentence boundaries.
    let spokenText = item.text;
    let firstAudioCb = item.onFirstAudio;
    if (!item.useCloud && speechQueueRef.current.length > 0 && !speechQueueRef.current[0].useCloud) {
      const merged = [item.text];
      while (speechQueueRef.current.length > 0 && !speechQueueRef.current[0].useCloud) {
        const next = speechQueueRef.current.shift()!;
        merged.push(next.text);
        if (!firstAudioCb && next.onFirstAudio) firstAudioCb = next.onFirstAudio;
      }
      spokenText = merged.join(' ');
    }

    isSpeakingChunkRef.current = true;
    try {
      await speakChunk(spokenText, firstAudioCb, item.prefetchPromise, item.prefetchAbort, item.spokenLang, item.useCloud);
    } finally {
      isSpeakingChunkRef.current = false;
      if (speechQueueRef.current.length > 0) {
        void processSpeechQueue();
      } else if (!streamerRef.current?.getIsPlaying() && (voiceMode !== 'local' || item.useCloud || activeUtterancesRef.current <= 0)) {
        isAudioPlayingRef.current = false;
        lastSpeechEndTimeRef.current = Date.now();
        setSpeaking(false);
        audioStateMachineRef.current?.onSpeakingComplete();
      }
    }
  }

  async function speakChunk(
    text: string,
    onFirstAudio?: () => void,
    prefetchedResponse?: Promise<Response>,
    prefetchedCtrl?: AbortController,
    spokenLangOverride?: string,
    forceCloud?: boolean
  ) {
    const rawClean = cleanSpeech(text);
    if (!rawClean) return;
    const spokenLang = spokenLangOverride || resolveSpokenLanguage(rawClean);
    const useCloud = typeof forceCloud === 'boolean' ? forceCloud : shouldRouteToCloudTts(spokenLang);
    const clean = formatTextForFastSpeech(rawClean, {aggressivePunctuationSmoothing: !useCloud});
    if (!clean) return;

    lastSpokenUtteranceRef.current = clean;
    isAudioPlayingRef.current = true;
    setSpeaking(true);
    const norm = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm) {
      recentSpokenPhrasesRef.current.push(norm);
      if (recentSpokenPhrasesRef.current.length > 30) recentSpokenPhrasesRef.current.shift();
    }

    if (!useCloud) {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

      return new Promise<void>(resolve => {
        const utter = new SpeechSynthesisUtterance(clean);
        utter.rate = speakingRate || 1.0;
        const voices = window.speechSynthesis.getVoices();
        let selectedVoiceName = 'Default Windows Voice';
        const effectiveLang = spokenLang;

        if (voices && voices.length) {
          let match: SpeechSynthesisVoice | undefined;
          if (effectiveLang === 'ur-latn' || effectiveLang === 'ur-latn-en' || effectiveLang === 'ur') {
            match = voices.find(v => v.lang.startsWith('ur') || v.lang.startsWith('hi'));
            if (!match) {
              addTelemetry('[TTS NOTICE: Windows SpeechSynthesis has no installed Roman Urdu voice pack. Falling back to English voice.]');
            }
          } else if (effectiveLang === 'hi') {
            match = voices.find(v => v.lang.startsWith('hi'));
            if (!match) {
              addTelemetry('[TTS NOTICE: Windows SpeechSynthesis has no installed Hindi voice pack. Falling back to English voice.]');
            }
          } else if (effectiveLang === 'ar') {
            match = voices.find(v => v.lang.startsWith('ar'));
            if (!match) {
              addTelemetry('[TTS NOTICE: Windows SpeechSynthesis has no installed Arabic voice pack. Falling back to English voice.]');
            }
          }

          if (!match) {
            if (gender === 'male') {
              match =
                voices.find(v => v.lang.startsWith('en') && v.localService && /david|mark|george|guy|christopher|eric|stefan/i.test(v.name)) ||
                voices.find(v => v.lang.startsWith('en') && /david|mark|george|guy|christopher|eric|stefan/i.test(v.name)) ||
                voices.find(v => v.lang.startsWith('en') && !/zira|susan|hazel|jenny|aria|elena|catherine|linda/i.test(v.name)) ||
                voices[0];
            } else {
              match =
                voices.find(v => v.lang.startsWith('en') && v.localService && /zira|susan|hazel|jenny|aria|elena|catherine|linda/i.test(v.name)) ||
                voices.find(v => v.lang.startsWith('en') && /zira|susan|hazel|jenny|aria|elena|catherine|linda/i.test(v.name)) ||
                voices.find(v => v.lang.startsWith('en') && !/david|mark|george|guy|christopher|eric|stefan/i.test(v.name)) ||
                voices[0];
            }
          }

          if (match) {
            utter.voice = match;
            selectedVoiceName = `${match.name}${match.localService ? ' (localService)' : ''}`;
          }
        }

        let settled = false;
        const safetyTimer = setTimeout(() => {
          if (!settled) {
            settled = true;
            activeUtterancesRef.current = Math.max(0, activeUtterancesRef.current - 1);
            resolve();
          }
        }, Math.max(8000, clean.length * 140));

        activeUtterancesRef.current++;
        utter.onstart = () => {
          isAudioPlayingRef.current = true;
          setSpeaking(true);
          onFirstAudio?.();
          const now = performance.now();
          const gap = lastChunkEndRef.current > 0 ? Math.round(now - lastChunkEndRef.current) : 0;
          setMetrics(m => ({
            ...m,
            ttsEngine: 'local-speech-synthesis',
            voiceName: selectedVoiceName,
            utteranceIntervalMs: gap
          }));
        };

        const finalize = () => {
          if (settled) return;
          settled = true;
          clearTimeout(safetyTimer);
          lastChunkEndRef.current = performance.now();
          activeUtterancesRef.current = Math.max(0, activeUtterancesRef.current - 1);
          if (activeUtterancesRef.current <= 0 && speechQueueRef.current.length === 0) {
            activeUtterancesRef.current = 0;
            isAudioPlayingRef.current = false;
            lastSpeechEndTimeRef.current = Date.now();
            setSpeaking(false);
            audioStateMachineRef.current?.onSpeakingComplete();
          }
          resolve();
        };

        utter.onend = finalize;
        utter.onerror = finalize;
        window.speechSynthesis.speak(utter);
      });
    }

    // Cloud Streaming via Gemini Interactions (supports pipelined prefetch response for 0ms chunk gap)
    const st = getStreamer();
    const ttsCtrl = prefetchedCtrl || new AbortController();
    ttsAbortRef.current = ttsCtrl;
    activeTtsAbortsRef.current.add(ttsCtrl);
    st.beginStream();

    try {
      const res = await (prefetchedResponse || startCloudTtsFetch(clean, ttsCtrl, spokenLang));

      if (!res.ok || !res.body) throw new Error('TTS HTTP ' + res.status);

      const rd = res.body.getReader(),
        decoder = new TextDecoder();
      let buf = '',
        firstChunk = false,
        streamErr = '';

      const handleSseBlock = (block: string) => {
        const kind = block.match(/^event:\s*(.*)$/m)?.[1]?.trim();
        const lines = block.split('\n');
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) return;
        try {
          const ev = JSON.parse(dataLine);
          if (kind === 'error' || (ev.message && !ev.audio && !ev.sampleRate)) {
            streamErr = String(ev.message || 'TTS stream error');
            return;
          }
          if (ev.audio) {
            if (!firstChunk) {
              firstChunk = true;
              const now = performance.now();
              const gap = lastChunkEndRef.current > 0 ? Math.round(now - lastChunkEndRef.current) : 0;
              onFirstAudio?.();
              setMetrics(m => (m ? {...m, ttsEngine: 'cloud-stream', utteranceIntervalMs: gap} : null));
            }
            st.queuePcmBase64(ev.audio);
          }
        } catch {}
      };

      while (true) {
        const {done, value} = await rd.read();
        if (done) {
          buf += decoder.decode();
          break;
        }
        buf += decoder.decode(value, {stream: true});
        const blocks = buf.split('\n\n');
        buf = blocks.pop() || '';
        for (const block of blocks) {
          handleSseBlock(block);
        }
      }
      if (buf.trim()) {
        handleSseBlock(buf);
      }

      // If /tts/stream produced 0 audio chunks without user abort, fall back to unary /tts before local SAPI5
      if (!firstChunk && !ttsCtrl.signal.aborted) {
        const preferredVoice = gender === 'male' ? metaVoices.male || 'Puck' : metaVoices.female || 'Kore';
        const unaryResp = await fetch(apiUrl.replace(/\/$/, '') + '/tts', {
          method: 'POST',
          headers: auth(),
          body: JSON.stringify({
            text: clean,
            persona,
            gender,
            tone,
            speakingRate,
            voice: preferredVoice,
            language: spokenLang
          }),
          signal: ttsCtrl.signal
        });
        if (unaryResp.ok) {
          const unaryData = await unaryResp.json().catch(() => null);
          if (unaryData?.pcm) {
            firstChunk = true;
            onFirstAudio?.();
            setMetrics(m => (m ? {...m, ttsEngine: 'cloud-unary'} : null));
            st.queuePcmBase64(unaryData.pcm);
          }
        }
      }

      if (!firstChunk) {
        throw new Error(streamErr || 'Cloud TTS returned no audio');
      }
      lastChunkEndRef.current = performance.now();
    } catch (err) {
      if (ttsCtrl.signal.aborted) return;
      console.warn('[Cloud TTS Fallback]', err);
      const activeLang = spokenLang || resolveSpokenLanguage(clean);
      const textLang = detectClientLanguage(clean).code;
      const isNonEnglishPayload = /[^\x00-\x7F]/.test(clean) || textLang !== 'en' || activeLang === 'ur-latn' || activeLang === 'ur-latn-en';
      const hasNativeVoice = hasLocalVoiceForLanguage(isNonEnglishPayload ? (textLang !== 'en' ? textLang : activeLang) : 'en');
      if (isNonEnglishPayload && !hasNativeVoice) {
        addTelemetry(`[TTS NOTICE: Cloud Urdu/multilingual voice failed and no local ${activeLang} voice pack is installed.]`);
        return;
      }
      return new Promise<void>(resolve => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          resolve();
          return;
        }
        setMetrics(m => (m ? {...m, ttsEngine: 'cloud-fallback-to-local'} : null));
        const utter = new SpeechSynthesisUtterance(formatTextForFastSpeech(clean, {aggressivePunctuationSmoothing: true}));
        utter.rate = speakingRate || 1.0;
        const voices = window.speechSynthesis.getVoices();
        const activeLang = spokenLang || resolveSpokenLanguage(clean);
        let match: SpeechSynthesisVoice | undefined;

        if (voices && voices.length) {
          if (activeLang === 'ur-latn' || activeLang === 'ur-latn-en' || activeLang === 'ur') {
            match = voices.find(v => v.lang.startsWith('ur') || v.lang.startsWith('hi'));
            if (!match) {
              addTelemetry('[TTS NOTICE: Windows SpeechSynthesis has no installed Roman Urdu voice pack. Falling back to English voice.]');
            }
          } else if (activeLang === 'hi') {
            match = voices.find(v => v.lang.startsWith('hi'));
            if (!match) {
              addTelemetry('[TTS NOTICE: Windows SpeechSynthesis has no installed Hindi voice pack. Falling back to English voice.]');
            }
          } else if (activeLang === 'ar') {
            match = voices.find(v => v.lang.startsWith('ar'));
            if (!match) {
              addTelemetry('[TTS NOTICE: Windows SpeechSynthesis has no installed Arabic voice pack. Falling back to English voice.]');
            }
          }

          if (!match) {
            match =
              voices.find(v => v.lang.startsWith('en') && (gender === 'male' ? /david|mark|george/i.test(v.name) : /zira|susan|hazel/i.test(v.name))) ||
              voices.find(v => v.lang.startsWith('en')) ||
              voices[0];
          }
          if (match) utter.voice = match;
        }
        utter.onstart = () => {
          setSpeaking(true);
          onFirstAudio?.();
        };
        utter.onend = () => resolve();
        utter.onerror = () => resolve();
        window.speechSynthesis.speak(utter);
      });
    } finally {
      st.endStream();
      activeTtsAbortsRef.current.delete(ttsCtrl);
    }
  }

  async function play(text: string, spokenLangOverride?: string, speechOverrideText?: string) {
    const clean = cleanSpeech(speechOverrideText || text);
    if (!clean) return;
    isAudioPlayingRef.current = true;
    setSpeaking(true);
    getStreamer().ensureContext();
    enqueueSpeech(clean, undefined, spokenLangOverride, speechOverrideText);
  }

  async function playWithCallback(text: string, onEnd?: () => void) {
    const clean = cleanSpeech(text);
    if (!clean) {
      onEnd?.();
      return;
    }
    const spokenLang = resolveSpokenLanguage(clean);
    const useCloud = shouldRouteToCloudTts(spokenLang);
    isAudioPlayingRef.current = true;
    setSpeaking(true);
    const norm = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm) {
      recentSpokenPhrasesRef.current.push(norm);
      if (recentSpokenPhrasesRef.current.length > 30) recentSpokenPhrasesRef.current.shift();
    }

    if (!useCloud && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(formatTextForFastSpeech(clean, {aggressivePunctuationSmoothing: true}));
      const voices = window.speechSynthesis.getVoices();
      if (voices && voices.length) {
        let match: SpeechSynthesisVoice | undefined;
        if (gender === 'male') {
          match =
            voices.find(v => v.lang.startsWith('en') && v.localService && /david|mark|george|guy|christopher|eric|stefan/i.test(v.name)) ||
            voices.find(v => v.lang.startsWith('en') && /david|mark|george|guy|christopher|eric|stefan/i.test(v.name)) ||
            voices.find(v => v.lang.startsWith('en') && !/zira|susan|hazel|jenny|aria|elena|catherine|linda/i.test(v.name)) ||
            voices[0];
        } else {
          match =
            voices.find(v => v.lang.startsWith('en') && v.localService && /zira|susan|hazel|jenny|aria|elena|catherine|linda/i.test(v.name)) ||
            voices.find(v => v.lang.startsWith('en') && /zira|susan|hazel|jenny|aria|elena|catherine|linda/i.test(v.name)) ||
            voices.find(v => v.lang.startsWith('en') && !/david|mark|george|guy|christopher|eric|stefan/i.test(v.name)) ||
            voices[0];
        }
        if (match) utter.voice = match;
      }

      utter.onstart = () => {
        isAudioPlayingRef.current = true;
        setSpeaking(true);
      };

      const finish = () => {
        isAudioPlayingRef.current = false;
        lastSpeechEndTimeRef.current = Date.now();
        setSpeaking(false);
        audioStateMachineRef.current?.onSpeakingComplete();
        onEnd?.();
      };

      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
      return;
    }

    try {
      const st = getStreamer();
      st.ensureContext();
      await speakChunk(clean, undefined, undefined, undefined, spokenLang, useCloud);
      const waitDeadline = Date.now() + 15000;
      while (st.getIsPlaying() && Date.now() < waitDeadline) {
        await new Promise(r => setTimeout(r, 60));
      }
    } finally {
      isAudioPlayingRef.current = false;
      lastSpeechEndTimeRef.current = Date.now();
      setSpeaking(false);
      audioStateMachineRef.current?.onSpeakingComplete();
      onEnd?.();
    }
  }

  function interrupt() {
    for (const qItem of speechQueueRef.current) {
      try {
        qItem.prefetchAbort?.abort();
      } catch {}
    }
    for (const ctrl of activeTtsAbortsRef.current) {
      try {
        ctrl.abort();
      } catch {}
    }
    activeTtsAbortsRef.current.clear();
    speechQueueRef.current = [];
    isSpeakingChunkRef.current = false;
    activeUtterancesRef.current = 0;
    lastChunkEndRef.current = 0;
    isAudioPlayingRef.current = false;
    lastSpeechEndTimeRef.current = Date.now();
    stop.current?.abort();
    ttsAbortRef.current?.abort();
    streamerRef.current?.stop();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    utterance.current?.pause();
    utterance.current = null;
    audioStateMachineRef.current?.interrupt();
    setSpeaking(false);
    setBusy(false);
    addTelemetry('[SPEECH INTERRUPTED]');
  }

  async function send(value = input) {
    getStreamer().ensureContext();
    const message = value.trim();
    if (!message) return;
    if (!token && !mobilePaired) {
      setError('Jarvis is not connected to a backend. Open Settings and enter an APP_TOKEN matching your Worker.');
      return;
    }
    interrupt();
    setInput('');
    setError('');

    const timeStr = new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
    const history = messages.slice(-12);

    // Immediate local stop/cancel handling: halts speech and dismisses any pending confirmation
    if (resolveIntent(message).kind === 'cancel_stop') {
      if (pending) {
        setPending(null);
      }
      setMessages(prev => [...prev, {role: 'user', content: message, time: timeStr}, {role: 'assistant', content: 'Cancelled.', time: timeStr}]);
      addTelemetry('[ACTION CANCELLED / STOPPED BY USER]');
      return;
    }

    // ── Instant Optimistic UI Update (adapts immediately if user sends Urdu/Hindi/mixed even when English mode is selected) ──
    const langSwitch = parseLanguageSwitchCommand(message);
    if (langSwitch.matched && langSwitch.language) {
      setLanguage(langSwitch.language);
      const effectiveDetectedCode = langSwitch.language === 'auto' ? 'en' : langSwitch.language;
      updateDetectedLang({
        code: effectiveDetectedCode,
        name: langSwitch.languageName || effectiveDetectedCode,
        isCodeSwitch: Boolean(langSwitch.isCodeSwitch),
        confidence: 1.0,
        badgeLabel:
          langSwitch.language === 'auto'
            ? 'LANG: AUTO-DETECT'
            : `PINNED: ${(langSwitch.languageName || langSwitch.language).toUpperCase()}`
      });
      setMessages(prev => [...prev, {role: 'user', content: message, time: timeStr}, {role: 'assistant', content: langSwitch.reply || '', time: timeStr}]);
      addTelemetry(`[DIRECTIVE RECEIVED: "${message.slice(0, 40)}"]`);
      addTelemetry(`[LANGUAGE SWITCHED: ${(langSwitch.languageName || langSwitch.language).toUpperCase()}]`);
      if (langSwitch.reply) {
        void play(langSwitch.reply, effectiveDetectedCode, langSwitch.speechReply || langSwitch.reply);
      }
      return;
    }

    const clientLang = resolveInteractiveLanguage(message, language);
    updateDetectedLang(clientLang);
    setMessages(prev => [...prev, {role: 'user', content: message, time: timeStr}]);
    addTelemetry(`[DIRECTIVE RECEIVED: "${message.slice(0, 40)}"]`);
    addTelemetry(`[LANGUAGE DETECTED: ${clientLang.badgeLabel}]`);

    const isToolAction = isActionOrToolRequest(message);
    let slowAckTimer: ReturnType<typeof setTimeout> | null = null;
    const armSlowAck = () => {
      if (slowAckTimer) return;
      slowAckTimer = setTimeout(() => {
        if (clientLang.code === 'ur') {
          void play('ابھی کر رہا ہوں۔', 'ur');
        } else if (clientLang.code === 'ur-latn' || clientLang.code === 'ur-latn-en') {
          void play('Ji, abhi kar raha hoon.', clientLang.code);
        } else {
          void play('On it.');
        }
      }, 1800);
    };
    const clearSlowAck = () => {
      if (slowAckTimer) {
        clearTimeout(slowAckTimer);
        slowAckTimer = null;
      }
    };

    const desktop = typeof window !== 'undefined' ? (window.jarvis || window.irfan) : undefined;
    if (desktop) {
      const waSend = /^(?:send|write|compose)\s+(?:a\s+)?(?:whatsapp|wa)(?:\s+message)?\s+to\s+(.+?)\s+(?:saying|that\s+says|message)\s+([\s\S]+)$/i.exec(message);
      if (waSend) {
        clearSlowAck();
        setWaDraft({nonce: Date.now(), recipient: waSend[1].trim(), body: waSend[2].trim()});
        setTab('whatsapp');
        setMessages(prev => [...prev, {role: 'assistant', content: 'Prepared WhatsApp message. Review and approve before sending.', time: timeStr}]);
        return;
      }
    }

    if (/^(use (free )?local (tools|engine)|switch to local)$/i.test(message)) {
      clearSlowAck();
      setEngine('local');
      setTab('video');
      setMessages(prev => [...prev, {role: 'assistant', content: 'Free local video engine is active.', time: timeStr}]);
      return;
    }
    if (/^(use fal( ai)?|switch to fal( ai)?)$/i.test(message)) {
      clearSlowAck();
      setEngine('fal');
      setTab('video');
      setMessages(prev => [...prev, {role: 'assistant', content: 'fal.ai paid video engine selected.', time: timeStr}]);
      return;
    }
    if (/^(read my (new|unread) emails|any new emails\??)$/i.test(message)) {
      try {
        const data = await request('/email/unread-summary');
        clearSlowAck();
        setUnreadIds(data.emails.map((e: {id: string}) => e.id));
        setMessages(prev => [...prev, {role: 'assistant', content: data.spoken, time: timeStr}]);
        await play(data.spoken);
      } catch (e) {
        clearSlowAck();
        setError(String(e));
      }
      return;
    }

    // ── Multi-Step Bounded Agent Loop for Desktop & Browser Automation ──
    if (desktop && (isToolAction || resolveIntent(message).kind !== 'none')) {
      setBusy(true);
      try {
        const agentResult = await runAgentLoop({
          message,
          tools: toolList,
          propose: desktop.propose,
          requestBackend: request,
          onToolStart: () => armSlowAck(),
          onDiagnostic: (line) => addTelemetry(line)
        });

        clearSlowAck();

        if (agentResult.done && agentResult.finalReply) {
          setMessages(prev => [...prev, {role: 'assistant', content: agentResult.finalReply!, time: timeStr}]);
          await play(agentResult.spokenReply || agentResult.finalReply, clientLang.code);
          setBusy(false);
          return;
        }

        if (agentResult.confirmationRequired) {
          setPending(agentResult.confirmationRequired);
          setMessages(prev => [
            ...prev,
            {role: 'assistant', content: agentResult.finalReply || 'Please approve or deny this action on the confirmation card.', time: timeStr}
          ]);
          setBusy(false);
          return;
        }
      } catch (err) {
        clearSlowAck();
        console.warn('[Agent loop error, falling back to chat]', err);
      } finally {
        clearSlowAck();
        setBusy(false);
      }
    }
    clearSlowAck();

    // ── Desktop Streaming Conversational Pipeline ──
    setMessages(prev => [...prev, {role: 'assistant', content: '', time: timeStr}]);
    setBusy(true);

    const t0 = performance.now();
    let tFirstToken: number | undefined;
    let tFirstText: number | undefined;
    let tFirstSentence: number | undefined;
    let tFirstTtsRequest: number | undefined;
    let tFirstAudio: number | undefined;
    let tPlayStart: number | undefined;

    const controller = new AbortController();
    stop.current = controller;
    const preferCloudVoice = voiceMode === 'cloud' || clientLang.code !== 'en';
    // Speak the first complete 2+ word sentence immediately (including short 2-6 word sentences),
    // while keeping bare 1-word greetings ("Hello.") combined with the next sentence and grouping subsequent chunks cleanly.
    const chunker = new SpeechChunker(
      preferCloudVoice
        ? {firstMinWords: 2, firstMinChars: 12, minWords: 12, minChars: 100, maxChars: 400}
        : {firstMinWords: 2, firstMinChars: 12, minWords: 10, minChars: 90, maxChars: 340}
    );
    let replyText = '';
    let speechOverrideText: string | undefined;
    let speechOverrideLang: string | undefined;
    let timedOut = false;
    let timeoutPhase: 'connect' | 'stream' | null = null;

    // Safety timeout for slow Worker/Gemini handshakes.
    const networkTimeout = setTimeout(() => {
      timedOut = true;
      timeoutPhase = 'connect';
      controller.abort();
    }, 32000);

    const processSseBlock = (block: string) => {
      const kind = block.match(/^event: (.*)$/m)?.[1],
        data = block.match(/^data: (.*)$/m)?.[1];
      if (!data) return;
      const payload = JSON.parse(data);
      if (kind === 'meta') {
        if (payload.voiceMale || payload.voiceFemale) setMetaVoices({male: payload.voiceMale, female: payload.voiceFemale});
        if (payload.speechText) speechOverrideText = String(payload.speechText);
        if (payload.languageSwitched && payload.switchedLanguage) {
          setLanguage(String(payload.switchedLanguage));
        }
        if (payload.personaSwitched) {
          if (payload.persona) {
            setPersona(payload.persona);
            try { localStorage.setItem('jarvis_persona', payload.persona); } catch {}
          }
          if (payload.gender) {
            setGender(payload.gender);
            try { localStorage.setItem('jarvis_gender', payload.gender); } catch {}
          }
          if (payload.tone) setTone(payload.tone);
          if (payload.speakingRate) setSpeakingRate(payload.speakingRate);
          addTelemetry(`[PERSONA SWITCHED: ${String(payload.persona || '').toUpperCase()} / ${String(payload.gender || '').toUpperCase()} / ${String(payload.tone || '').toUpperCase()}]`);
        }
        if (payload.detectedLanguage) {
          speechOverrideLang = payload.detectedLanguage;
          updateDetectedLang({
            code: payload.detectedLanguage,
            name: payload.languageName || payload.detectedLanguage,
            isCodeSwitch: Boolean(payload.isCodeSwitch),
            confidence: 1.0,
            badgeLabel: payload.isCodeSwitch ? 'LANG: EN / ROMAN URDU' : `LANG: ${(payload.languageName || payload.detectedLanguage).toUpperCase()}`
          });
        }
      }
      if (kind === 'done') {
        if (payload.speechText) speechOverrideText = String(payload.speechText);
        if (payload.languageSwitched && payload.switchedLanguage) {
          setLanguage(String(payload.switchedLanguage));
        }
        if (payload.detectedLanguage) {
          speechOverrideLang = payload.detectedLanguage;
          updateDetectedLang({
            code: payload.detectedLanguage,
            name: payload.languageName || payload.detectedLanguage,
            isCodeSwitch: Boolean(payload.isCodeSwitch),
            confidence: 1.0,
            badgeLabel: payload.isCodeSwitch ? 'LANG: EN / ROMAN URDU' : `LANG: ${(payload.languageName || payload.detectedLanguage).toUpperCase()}`
          });
        }
      }
      if (kind === 'error') throw Error(payload.message);
      if (kind === 'delta') {
        if (tFirstToken === undefined) {
          tFirstToken = Math.round(performance.now() - t0);
        }
        replyText += payload.text;
        if (tFirstText === undefined && replyText.trim().length > 0) {
          tFirstText = Math.round(performance.now() - t0);
        }
        setMessages(old => old.map((m, i) => (i === old.length - 1 ? {...m, content: replyText} : m)));

        const chunks = chunker.push(payload.text);
        for (const chunk of chunks) {
          if (chunk.length > 0 && !controller.signal.aborted) {
            if (!tFirstSentence) {
              tFirstSentence = Math.round(performance.now() - t0);
            }
            if (!tFirstTtsRequest) {
              tFirstTtsRequest = Math.round(performance.now() - t0);
            }
            const overrideNow = speechOverrideText;
            speechOverrideText = undefined;
            enqueueSpeech(chunk, () => {
              if (!tFirstAudio) {
                tFirstAudio = Math.round(performance.now() - t0);
                tPlayStart = tFirstAudio;
                setMetrics(m => ({
                  ...m,
                  firstTextMs: tFirstText,
                  firstSentenceMs: tFirstSentence,
                  firstAudioMs: tFirstAudio,
                  playStartMs: tPlayStart,
                  ttsEngine: voiceMode === 'local' ? 'local-speech-synthesis' : 'cloud-stream'
                }));
              }
            }, speechOverrideLang, overrideNow);
          }
        }
      }
    };

    try {
      const res = await fetch(apiUrl.replace(/\/$/, '') + '/chat', {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({
          message,
          persona,
          gender,
          tone,
          speakingRate,
          language: (language === 'auto' || language === 'en') ? '' : language,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          history
        }),
        signal: controller.signal
      });

      clearTimeout(networkTimeout);
      if (!res.ok) {
        const detail = (await res.text()).replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]').replace(/(api[_-]?key|token|secret|password)\s*[:=]\s*[^,\s]+/gi, '$1=[REDACTED]').slice(0, 600);
        throw Error('Chat failed with HTTP ' + res.status + (detail ? ': ' + detail : ''));
      }
      if (!res.body) throw Error('Chat connection succeeded but the server returned no response stream.');

      const rd = res.body.getReader(),
        decoder = new TextDecoder();
      let buffer = '';

      // Keep Send recoverable if a network drops after HTTP 200 but before the SSE stream finishes.
      const readWithTimeout = async () => {
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            rd.read(),
            new Promise<never>((_, reject) => {
              idleTimer = setTimeout(() => {
                timedOut = true;
                timeoutPhase = 'stream';
                controller.abort();
                reject(new Error('Chat stream stopped sending data.'));
              }, 35000);
            })
          ]);
        } finally {
          if (idleTimer) clearTimeout(idleTimer);
        }
      };

      while (true) {
        const {done, value} = await readWithTimeout();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, {stream: true});
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() || '';
        for (const block of blocks) {
          processSseBlock(block);
        }
      }
      if (buffer.trim()) {
        processSseBlock(buffer);
      }

      const remainingChunks = chunker.flush();
      for (const chunk of remainingChunks) {
        if (chunk.length > 0 && !controller.signal.aborted) {
          if (!tFirstTtsRequest) {
            tFirstTtsRequest = Math.round(performance.now() - t0);
          }
          const overrideNow = speechOverrideText;
          speechOverrideText = undefined;
          enqueueSpeech(chunk, () => {
            if (!tFirstAudio) {
              tFirstAudio = Math.round(performance.now() - t0);
              tPlayStart = tFirstAudio;
            }
          }, speechOverrideLang, overrideNow);
        }
      }

      if (!replyText.trim()) {
        const fallback = 'No response received from JARVIS backend. Please check your connection and try again.';
        setMessages(old => old.map((m, i) => (i === old.length - 1 ? {...m, content: fallback} : m)));
      }

      const totalMs = Math.round(performance.now() - t0);
      addTelemetry(
        `[TIMING] token=${tFirstToken ?? '-'}ms text=${tFirstText ?? '-'}ms ttsReq=${tFirstTtsRequest ?? '-'}ms audio=${tFirstAudio ?? '-'}ms total=${totalMs}ms`
      );
      setMetrics(m => ({
        ...m,
        firstTextMs: tFirstText,
        firstSentenceMs: tFirstSentence,
        firstAudioMs: tFirstAudio,
        playStartMs: tPlayStart,
        totalMs,
        ttsEngine: m?.ttsEngine || (voiceMode === 'local' ? 'local-speech-synthesis' : 'cloud-stream')
      }));
    } catch (e: any) {
      clearTimeout(networkTimeout);
      if (timedOut) {
        const timeoutMsg = timeoutPhase === 'stream'
          ? 'Chat stream stopped responding for 35 seconds. Please retry your message.'
          : 'Chat connection timed out after 32 seconds. Please try again.';
        setError(timeoutMsg);
        setMessages(old => old.map((m, i) => (i === old.length - 1 ? {...m, content: m.content || timeoutMsg} : m)));
      } else if (!controller.signal.aborted) {
        const errMsg = String(e?.message || e);
        const cleanedErr = errMsg.replace(/^Chat response unavailable:\s*/i, '').trim();
        setError(cleanedErr);
        setMessages(old => old.map((m, i) => (i === old.length - 1 ? {...m, content: `Chat response unavailable: ${cleanedErr}. Please try again.`} : m)));
      } else if (!replyText.trim()) {
        setMessages(old => (old.length > 0 && !old[old.length - 1].content ? old.slice(0, -1) : old));
      }
    } finally {
      setBusy(false);
    }
  }

  // Handle command speech recorded after browser-based wake phrase detection
  async function handleWakeCommandAudio(blob: Blob) {
    if (!token && !mobilePaired) return;
    const sm = audioStateMachineRef.current;
    // Hard Echo Gate: Never transcribe if audio playing or in audio drain
    if (sm && !sm.canAcceptMicrophoneInput()) {
      console.warn('[ECHO GATE: Discarded audio recorded during or immediately after assistant speech]');
      return;
    }
    if (isAudioPlayingRef.current || Date.now() - lastSpeechEndTimeRef.current < 900) {
      console.warn('[ECHO GATE: Discarded audio recorded during or immediately after assistant speech]');
      return;
    }

    try {
      setBusy(true);
      const base64 = await blobToBase64(blob);
      const res = await request('/stt', {
        method: 'POST',
        body: JSON.stringify({
          audio: base64,
          mime: blob.type.split(';')[0],
          language: (language === 'auto' || language === 'en') ? undefined : language
        })
      });
      if (res?.language) {
        updateDetectedLang({
          code: res.language,
          name: res.languageName || res.language,
          isCodeSwitch: Boolean(res.isCodeSwitch),
          confidence: res.confidence || 0.95,
          badgeLabel: res.isCodeSwitch ? 'LANG: EN / ROMAN URDU' : `LANG: ${(res.languageName || res.language).toUpperCase()}`
        });
        addTelemetry(`[STT DETECTED LANG: ${res.languageName || res.language}]`);
      }
      if (res?.text) {
        const heard = res.text.trim();
        if (!heard || heard.length < 2) return;

        // 1. Rigorous State Machine Echo Defense
        if (sm?.isEcho(heard)) {
          console.warn('[ECHO GATE: Rejected echo of assistant speech or acknowledgment]', heard);
          return;
        }

        // 2. Extract directive and parse wake phrase
        const parsed = sm ? sm.parseTranscript(heard, wakePhrase) : {hasWakeWord: false, cleanCommand: heard, isWakeOnly: false};

        if (parsed.isWakeOnly) {
          // User said wake phrase only; remain in standby for instruction
          addTelemetry('[WAKE SENSOR: LISTENING FOR DIRECTIVE]');
          return;
        }

        const cleanDirective = parsed.cleanCommand;
        if (!cleanDirective || cleanDirective.length < 2) {
          addTelemetry('[WAKE SENSOR: LISTENING FOR DIRECTIVE]');
          return;
        }

        if (sm) {
          sm.onCommandSubmitted(cleanDirective);
        }

        // User spoke a valid directive
        addTelemetry(`[VOICE DIRECTIVE DISPATCHED: "${cleanDirective}"]`);
        void send(cleanDirective);
      }
    } catch (err) {
      console.warn('[Wake command transcription error]', err);
    } finally {
      setBusy(false);
    }
  }

  async function startMic() {
    if (!token) {
      setError('Configure APP_TOKEN in Settings before microphone transcription.');
      return;
    }
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw Error('Microphone not supported');
      stream = await navigator.mediaDevices.getUserMedia({audio: true});
      ctx = new AudioContext();
      audioCtx.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const node = ctx.createAnalyser();
      node.fftSize = 64;
      src.connect(node);
      analyser.current = node;

      const rec = new MediaRecorder(stream, {mimeType: MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg'});
      recorder.current = rec;
      chunks.current = [];
      rec.ondataavailable = e => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };
      rec.onstop = async () => {
        setRecording(false);
        const blob = new Blob(chunks.current, {type: rec.mimeType});
        try {
          const base64 = await blobToBase64(blob);
          const result = await request('/stt', {
            method: 'POST',
            body: JSON.stringify({
              audio: base64,
              mime: blob.type.split(';')[0],
              language: (language === 'auto' || language === 'en') ? undefined : language
            })
          });
          if (result?.language) {
            updateDetectedLang({
              code: result.language,
              name: result.languageName || result.language,
              isCodeSwitch: Boolean(result.isCodeSwitch),
              confidence: result.confidence || 0.95,
              badgeLabel: result.isCodeSwitch ? 'LANG: EN / ROMAN URDU' : `LANG: ${(result.languageName || result.language).toUpperCase()}`
            });
            addTelemetry(`[STT DETECTED LANG: ${result.languageName || result.language}]`);
          }
          if (result?.text) void send(result.text);
        } catch (e) {
          setError(String(e));
        } finally {
          stream?.getTracks().forEach(t => t.stop());
          void ctx?.close();
        }
      };
      rec.start();
      setRecording(true);
      setError('');
    } catch (e) {
      setRecording(false);
      setError(String(e));
    }
  }

  function mic() {
    if (recording) {
      if (recorder.current?.state === 'recording') recorder.current.stop();
    } else void startMic();
  }

  useEffect(() => {
    const desktop = typeof window !== 'undefined' ? (window.jarvis || window.irfan) : undefined;
    void desktop?.listTools().then(setToolList).catch(() => {});
    void desktop?.listPolicies?.().then(setPolicies).catch(() => {});
    void desktop
      ?.loadSettings?.()
      .then(v => {
        if (v.isDev) setIsDevMode(true);
        if (v.status === 'loaded' || v.token) {
          if (v.token) setToken(v.token);
          if (v.isDev) {
            setApiUrl(DEFAULT_API);
          } else if (v.apiUrl) {
            setApiUrl(v.apiUrl);
          }
        }
      })
      .catch(() => {});

    // In-window keyboard shortcut
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.altKey && e.key.toLowerCase() === 'm') || (e.ctrlKey && e.code === 'Space')) {
        e.preventDefault();
        mic();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    // Electron Global Push-to-Talk shortcut listener across all of Windows
    const cleanupGlobalPtt = window.irfan?.onGlobalPtt?.(() => {
      mic();
    });

    // Windows Power and Hardware Microphone Lifecycle Listeners
    const cleanupSuspend = (window as any).irfan?.onPowerSuspend?.(() => {
      audioStateMachineRef.current?.onSystemSuspend();
      addTelemetry('[WINDOWS: SLEEP DETECTED - SUSPENDING AUDIO]');
    });
    const cleanupResume = (window as any).irfan?.onPowerResume?.(() => {
      audioStateMachineRef.current?.onSystemResume();
      addTelemetry('[WINDOWS: WAKE DETECTED - REARMING AUDIO]');
    });
    const cleanupMicToggled = (window as any).irfan?.onMicToggled?.((d: {enabled: boolean}) => {
      audioStateMachineRef.current?.setMuted(!d.enabled);
      addTelemetry(`[HARDWARE MIC: ${d.enabled ? 'ACTIVE' : 'MUTED'}]`);
    });

    // Scheduler IPC listeners: display reminders in HUD and report action execution
    const cleanupSchedulerReminder = (window as any).irfan?.onSchedulerReminder?.((task: any) => {
      const reminderTitle = task?.title || 'Scheduled Reminder';
      const msg = task?.action_config?.message || reminderTitle;
      addTelemetry(`[SCHEDULER REMINDER] ${reminderTitle}`);
      setMessages((prev) => [
        ...prev,
        {
          id: 'rem_' + Date.now(),
          role: 'assistant',
          content: `⏰ **Scheduled Reminder:** ${msg}`,
          timestamp: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})
        }
      ]);
    });

    const cleanupSchedulerAction = (window as any).irfan?.onSchedulerAction?.(async (data: any) => {
      const task = data?.task;
      const executionId = data?.executionId || '';
      if (!task?.id) return;
      try {
        const prompt = task.action_config?.prompt || task.action_config?.message || task.title;
        addTelemetry(`[SCHEDULER ACTION] Processing: "${prompt}"`);
        if (prompt) {
          await send(prompt);
        }
        (window as any).irfan?.reportSchedulerResult?.(task.id, executionId, true, 'Directive executed in HUD');
      } catch (err: any) {
        (window as any).irfan?.reportSchedulerResult?.(task.id, executionId, false, undefined, String(err?.message || err));
      }
    });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      cleanupGlobalPtt?.();
      cleanupSuspend?.();
      cleanupResume?.();
      cleanupMicToggled?.();
      cleanupSchedulerReminder?.();
      cleanupSchedulerAction?.();
      stop.current?.abort();
      streamerRef.current?.stop();
    };
  }, []);

  async function tryTool() {
    try {
      if (!window.irfan) throw Error('Local tools require Electron');
      const out = await window.irfan.propose(toolName, JSON.parse(toolArgs));
      if (out.status === 'confirmation_required') setPending({id: out.id, tool: out.tool, args: out.args});
      else setToolResult(JSON.stringify(out));
      setError('');
    } catch (e) {
      setError(String(e));
    }
  }

  async function decideTool(approved: boolean) {
    if (!pending) return;
    let nextPending: {
      id: string;
      tool: string;
      args: unknown;
      resume?: {message: string; history: Array<{name: string; args: unknown; result: unknown}>};
    } | null = null;
    try {
      if (pending.tool === 'schedule_whatsapp' || pending.tool === 'schedule_gmail') {
        if (!approved) {
          setMessages(prev => [...prev, {role: 'assistant', content: 'Scheduled send cancelled.', time: new Date().toLocaleTimeString()}]);
        } else {
          const args: any = pending.args;
          const isWa = pending.tool === 'schedule_whatsapp';
          const taskPayload = {
            title: `Scheduled ${isWa ? 'WhatsApp' : 'Gmail'} to ${args.to}`,
            description: `Pre-approved scheduled send (Content SHA-256: ${String(args.content_hash).slice(0, 8)})`,
            schedule_type: 'once',
            schedule_value: args.scheduled_time,
            next_run_at: args.scheduled_time,
            action_type: isWa ? 'whatsapp_send' : 'gmail_send',
            action_config: {
              channel: isWa ? 'whatsapp' : 'gmail',
              to: args.to,
              body: args.body,
              subject: args.subject,
              content_hash: args.content_hash,
              pre_approved: true,
              approved_at: new Date().toISOString(),
              missed_policy: args.missed_policy || 'send_late',
              grace_window_minutes: args.grace_window_minutes || 60
            },
            execution_target: isWa ? 'pc' : 'any',
            status: 'active'
          };
          await request('/tasks', {
            method: 'POST',
            body: JSON.stringify(taskPayload)
          });
          const timeFormatted = new Date(args.scheduled_time).toLocaleString();
          setMessages(prev => [
            ...prev,
            {
              role: 'assistant',
              content: `Scheduled ${isWa ? 'WhatsApp message' : 'email'} to ${args.to} for ${timeFormatted}. Content is frozen (SHA-256: ${args.content_hash.slice(0, 8)}). At ${new Date(args.scheduled_time).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}, it will send automatically without asking again.`,
              time: new Date().toLocaleTimeString()
            }
          ]);
        }
      } else if (window.irfan) {
        const decision: any = await window.irfan.decide(pending.id, approved);
        setToolResult(JSON.stringify(decision));
        if (approved && pending.resume && decision?.status === 'completed') {
          addTelemetry('[COMPUTER OPERATOR: APPROVAL RECEIVED — RESUMING TASK]');
          const resumed = await runAgentLoop({
            message: pending.resume.message,
            tools: toolList,
            propose: window.irfan.propose,
            requestBackend: request,
            onToolStart: (toolName) => addTelemetry('[COMPUTER OPERATOR: ' + toolName + ']'),
            onDiagnostic: (line) => addTelemetry(line),
            _history: [
              ...pending.resume.history,
              {name: pending.tool, args: pending.args, result: decision.result}
            ]
          });
          if (resumed.confirmationRequired) {
            nextPending = resumed.confirmationRequired;
            setMessages(prev => [...prev, {
              role: 'assistant',
              content: resumed.finalReply || 'Another approval is required before the next action.',
              time: new Date().toLocaleTimeString()
            }]);
          } else if (resumed.done && resumed.finalReply) {
            setMessages(prev => [...prev, {
              role: 'assistant',
              content: resumed.finalReply!,
              time: new Date().toLocaleTimeString()
            }]);
            await play(resumed.spokenReply || resumed.finalReply);
          } else {
            setMessages(prev => [...prev, {
              role: 'assistant',
              content: 'The approved action completed. I could not safely determine the next step, so the task is paused.',
              time: new Date().toLocaleTimeString()
            }]);
          }
        } else if (!approved) {
          setMessages(prev => [...prev, {
            role: 'assistant',
            content: 'Action declined. I stopped the computer task.',
            time: new Date().toLocaleTimeString()
          }]);
        } else if (decision?.status === 'completed') {
          setMessages(prev => [...prev, {
            role: 'assistant',
            content: `Approved action completed: ${pending.tool.replace(/_/g, ' ')}.`,
            time: new Date().toLocaleTimeString()
          }]);
        }
      }
      setError('');
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(nextPending);
    }
  }

  function maximizeDesktop() {
    if (typeof window !== 'undefined' && window.irfan?.maximizeWindow) {
      void window.irfan.maximizeWindow();
    }
  }

  function minimizeDesktop() {
    if (typeof window !== 'undefined' && window.irfan?.minimizeWindow) {
      void window.irfan.minimizeWindow();
    }
  }

  return (
    <main className={low ? 'low min-h-screen gridbg relative p-4 lg:p-6 w-full max-w-full overflow-x-hidden' : 'min-h-screen gridbg relative p-4 lg:p-6 w-full max-w-full overflow-x-hidden'}>
      {typeof window !== 'undefined' && !(window.jarvis || window.irfan) && (
        <div role="status" className="mb-4 rounded-lg border border-amber-700/60 bg-amber-950/35 px-4 py-3 text-xs text-amber-100">
          <strong className="tracking-wider text-amber-300">JARVIS WEB TEST MODE</strong>
          <span className="ml-2">Cloud AI and browser audio can be tested here. Windows app control, local FFmpeg, WhatsApp desktop session, native wake-word service, and Windows secure credential storage require the installed desktop app.</span>
        </div>
      )}
      <div className="scan absolute inset-0" />
      
      {/* Header bar */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-emerald-300/20 bg-emerald-300/[0.08]">
            <span className="text-lg font-semibold tracking-tight text-emerald-200">J</span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-white">JARVIS</h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/15 bg-emerald-300/[0.07] px-2 py-0.5 text-[10px] font-medium text-emerald-200/85">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                Desktop assistant
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">Your computer, ready when you are.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {typeof window !== 'undefined' && (window.jarvis || window.irfan) && (
            <div className="flex gap-1 border-r border-white/10 pr-3">
              <button className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-400 transition hover:bg-white/5 hover:text-white" onClick={minimizeDesktop} title="Minimize JARVIS Window" aria-label="Minimize JARVIS">−</button>
              <button className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-400 transition hover:bg-white/5 hover:text-white" onClick={maximizeDesktop} title="Maximize JARVIS Window" aria-label="Maximize JARVIS">□</button>
            </div>
          )}

          <nav className="flex flex-wrap gap-1.5" aria-label="JARVIS workspaces">
            {[
              {id: 'console', label: 'Home', active: tab === 'console', action: () => setTab('console')},
              {id: 'studio', label: 'Studio', active: tab === 'video', action: () => setTab('video')},
              {id: 'connect', label: 'Connect', active: ['email', 'whatsapp', 'devices'].includes(tab), action: () => setTab('email')},
              {id: 'activity', label: 'Activity', active: ['perf', 'notifs', 'scheduler'].includes(tab), action: () => setTab('perf')},
              {id: 'system', label: 'Settings', active: ['settings', 'personas', 'devtools'].includes(tab), action: () => { setTab('settings'); void reload(); }}
            ].map(item => (
              <button key={item.id} type="button" className={`btn min-h-9 px-3 text-xs ${item.active ? 'border-emerald-300/30 bg-emerald-300/10 text-emerald-100' : 'text-slate-400'}`} onClick={item.action}>
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Native wake service lives at shell level so workspace changes never unmount the microphone supervisor. */}
      {!isMobileApp && typeof window !== 'undefined' && Boolean(window.jarvis || window.irfan) && (
        <div className="mb-4">
          <WakeWord
            paused={speaking || liveActive || Boolean(audioStateMachineRef.current?.isSpeakingOrDraining())}
            liveReady={liveReady}
            onLiveWake={event => {
              const native = (window as any).jarvis || (window as any).irfan;
              void native?.maximizeWindow?.();
              void native?.showAndFocus?.();
              liveLaunchCounterRef.current += 1;
              setLiveLaunch({id: liveLaunchCounterRef.current, event});
            }}
            currentPhrase={wakePhrase}
            lastAssistantUtterance={lastSpokenUtteranceRef.current}
            onPhraseChange={value => setWakePhrase(value)}
            onCommand={command => void send(command)}
            onCommandAudio={blob => void handleWakeCommandAudio(blob)}
            onGreeting={(startCapture, opts) => {
              const sm = audioStateMachineRef.current;
              const wakeRes = sm?.onWakeDetected();
              if (wakeRes && !wakeRes.accepted) {
                console.warn('[WAKE REJECTED BY STATE MACHINE: ALREADY ACTIVE, COOLDOWN, OR DRAINING]');
                return;
              }
              addTelemetry(`[WAKE SENSOR TRIGGERED: "${wakePhrase.toUpperCase()}" (${wakeRes?.turnId.slice(-6) || 'turn'})]`);
              const native = (window as any).jarvis || (window as any).irfan;
              void native?.maximizeWindow?.();
              void native?.showAndFocus?.();
              if (opts?.immediate) {
                sm?.onAcknowledgmentComplete(wakeRes?.turnId);
                startCapture?.();
                return;
              }
              const greetings = ['Yes, sir?', 'Online, sir.', 'Yes, I am listening.'];
              const acknowledgement = greetings[Math.floor(Math.random() * greetings.length)];
              sm?.onSpeakingStart(acknowledgement, wakeRes?.turnId);
              void playWithCallback(acknowledgement, () => {
                sm?.onAcknowledgmentComplete(wakeRes?.turnId);
                window.setTimeout(() => startCapture?.(), 200);
              });
            }}
            language={language === 'ur' ? 'ur-PK' : language === 'hi' ? 'hi-IN' : 'en-US'}
          />
          <LiveComputerOperator
            apiUrl={apiUrl}
            token={token}
            gender={gender}
            launch={liveLaunch}
            onReadyChange={setLiveReady}
            onActiveChange={active => {
              setLiveActive(active);
              if (active) interrupt();
            }}
            onAudioChunk={base64 => {
              const audio = getStreamer();
              if (!liveAudioStreamStartedRef.current) {
                liveAudioStreamStartedRef.current = true;
                audio.beginStream();
              }
              audio.queuePcmBase64(base64);
            }}
            onAudioEnd={() => {
              if (liveAudioStreamStartedRef.current) {
                liveAudioStreamStartedRef.current = false;
                getStreamer().endStream();
              }
            }}
            onInterruptAudio={() => {
              liveAudioStreamStartedRef.current = false;
              getStreamer().stop();
            }}
            onTranscript={(role, content) => {
              // Keep raw voice transcripts in the local live panel only; do not
              // duplicate potentially sensitive speech in general telemetry.
              addTelemetry('[LIVE ' + role.toUpperCase() + '] transcript received (' + content.length + ' chars)');
            }}
            onTelemetry={addTelemetry}
          />
        </div>
      )}

      {['email', 'whatsapp', 'devices'].includes(tab) && (
        <nav className="mb-4 flex flex-wrap gap-2 border-b border-cyan-900/50 pb-2" aria-label="Connect">
          {([['email', 'Email'], ['whatsapp', 'WhatsApp'], ['devices', 'Devices']] as const).map(([id, label]) => (
            <button key={id} type="button" className={`px-2.5 py-1.5 text-xs ${tab === id ? 'text-cyan-100 border-b-2 border-cyan-400' : 'text-slate-500 hover:text-cyan-200'}`} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
      )}
      {['perf', 'notifs', 'scheduler'].includes(tab) && (
        <nav className="mb-4 flex flex-wrap gap-2 border-b border-cyan-900/50 pb-2" aria-label="Activity">
          {([['perf', 'Performance'], ['notifs', 'Notifications'], ['scheduler', 'Tasks']] as const).map(([id, label]) => (
            <button key={id} type="button" className={`px-2.5 py-1.5 text-xs ${tab === id ? 'text-cyan-100 border-b-2 border-cyan-400' : 'text-slate-500 hover:text-cyan-200'}`} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
      )}
      {['settings', 'personas', 'devtools'].includes(tab) && (
        <nav className="mb-4 flex flex-wrap gap-2 border-b border-cyan-900/50 pb-2" aria-label="System">
          {([['settings', 'Settings'], ['personas', 'Personas'], ['devtools', 'Advanced tools']] as const).map(([id, label]) => (
            <button key={id} type="button" className={`px-2.5 py-1.5 text-xs ${tab === id ? 'text-cyan-100 border-b-2 border-cyan-400' : 'text-slate-500 hover:text-cyan-200'}`} onClick={() => { setTab(id); if(id === 'settings') void reload(); }}>{label}</button>
          ))}
        </nav>
      )}

      {/* Latency & diagnostics banner */}
      {metrics && tab === 'console' && (
        <div className="mb-4 p-2.5 bg-cyan-950/40 border border-cyan-800/60 rounded-lg text-xs font-mono flex flex-wrap gap-4 text-cyan-200">
          <span className="text-cyan-400 font-semibold">⚡ TELEMETRY:</span>
          {metrics.firstTextMs !== undefined && (
            <span>First Text: <strong className="text-white">{metrics.firstTextMs}ms</strong></span>
          )}
          {metrics.firstAudioMs !== undefined && (
            <span>First Audio: <strong className="text-white">{metrics.firstAudioMs}ms</strong></span>
          )}
          {metrics.utteranceIntervalMs !== undefined && (
            <span>Utterance Gap: <strong className="text-emerald-400">{metrics.utteranceIntervalMs}ms</strong></span>
          )}
          {metrics.totalMs !== undefined && (
            <span>Total: <strong className="text-white">{(metrics.totalMs / 1000).toFixed(2)}s</strong></span>
          )}
          <span className="text-cyan-400">Engine: <strong className="text-white">{metrics.ttsEngine}</strong></span>
          {metrics.voiceName && <span className="text-cyan-400">Voice: <strong className="text-white">{metrics.voiceName}</strong></span>}
        </div>
      )}

      {/* Main content body */}
      {tab === 'personas' ? (
        <PersonaManager request={request} currentPersona={persona} onSelectPersona={id => setPersona(id)} />
      ) : tab === 'scheduler' ? (
        <SchedulerPanel request={request} />
      ) : tab === 'whatsapp' ? (
        <WhatsAppPanel native={typeof window === 'undefined' ? undefined : (window.jarvis || window.irfan)} onSpeak={s => void play(s)} draft={waDraft} />
      ) : tab === 'devices' ? (
        <DevicesPanel request={request} desktop={typeof window === 'undefined' ? undefined : (window.jarvis || window.irfan)} />
      ) : tab === 'email' ? (
        <EmailPanel
          request={request}
          openExternal={url => {
            const d = typeof window !== 'undefined' ? (window.jarvis || window.irfan) : undefined;
            if (d) void d.openExternal(url);
            else window.open(url, '_blank', 'noopener,noreferrer');
          }}
          onSpeak={s => void play(s)}
        />
      ) : tab === 'video' ? (
        <VideoPanel request={request} engine={engine} setEngine={setEngine} native={typeof window === 'undefined' ? undefined : (window.jarvis || window.irfan)} />
      ) : tab === 'perf' ? (
        <PerformancePanel native={typeof window === 'undefined' ? undefined : (window.jarvis || window.irfan)} />
      ) : tab === 'notifs' ? (
        <NotificationsPanel native={typeof window === 'undefined' ? undefined : (window.jarvis || window.irfan)} onSpeak={s => void play(s)} />
      ) : tab === 'devtools' ? (
        <DevToolsPanel
          toolList={toolList}
          policies={policies}
          onSetPolicy={async (name, risk) => {
            const d = typeof window !== 'undefined' ? (window.jarvis || window.irfan) : undefined;
            return d?.setPolicy?.(name, risk);
          }}
          native={typeof window === 'undefined' ? undefined : (window.jarvis || window.irfan)}
        />
      ) : tab === 'settings' ? (
        <SettingsPanel
          apiUrl={apiUrl}
          setApiUrl={setApiUrl}
          token={token}
          setToken={setToken}
          memories={memories}
          fact={fact}
          setFact={setFact}
          reloadMemories={() => void reload()}
          request={request}
          native={typeof window === 'undefined' ? undefined : (window.jarvis || window.irfan)}
          onOpenSetupWizard={() => setShowSetup(true)}
          setError={setError}
        />
      ) : (
        <IronManHud
          level={recording || speaking ? 0.65 : 0.15}
          low={low}
          audioStateName={audioStateName}
          busy={busy}
          recording={recording}
          speaking={speaking}
          analyser={streamerRef.current?.getAnalyser() || analyser.current}
          messages={messages}
          telemetryLogs={telemetryLogs}
          input={input}
          setInput={setInput}
          onSend={v => void send(v)}
          onMic={mic}
          onInterrupt={interrupt}
          onClearHistory={clearChatHistory}
          onSelectTab={t => setTab(t as any)}
          detectedLang={detectedLang}
          language={language}
          persona={persona}
          tone={tone}
          speakingRate={speakingRate}
          gender={gender}
          voiceMode={voiceMode}
          isLocalWorker={isLocalWorker}
          pendingTool={pending}
          onDecideTool={approved => void decideTool(approved)}
          onSetVoiceMode={m => {
            setVoiceMode(m);
            try { localStorage.setItem('irfan_voice_mode', m); } catch {}
          }}
          onChangePersona={p => changePersona(p)}
          onChangeGender={g => changeGender(g)}
          onSetLanguage={l => setLanguage(l)}
          onSetLow={l => setLow(l)}
          token={token}
          mobilePaired={mobilePaired}
          error={error}

        />
      )}

      {error && tab !== 'console' && (
        <div role="alert" aria-live="assertive" className="mt-4 p-3 border border-red-500/80 bg-red-950/40 rounded-lg text-sm text-red-200 break-words">
          {error}
        </div>
      )}

      {showSetup && (
        <SetupWizard
          onComplete={() => setShowSetup(false)}
          native={typeof window === 'undefined' ? undefined : (window.jarvis || window.irfan)}
        />
      )}
    </main>
  );
}
