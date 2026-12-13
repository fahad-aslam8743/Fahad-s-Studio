'use client';
import {useState, useEffect, useRef} from 'react';
import dynamic from 'next/dynamic';
import Wave from './Wave';
import type {LanguageInfo} from '../lib/language-detector';
import {computeNextContainerScrollTop, isNearBottom} from '../lib/chat-scroll';

const Core = dynamic(() => import('./Core'), {ssr: false});

export type CommandMessage = {
  role: 'user' | 'assistant';
  content: string;
  time?: string;
};

export interface SubsystemStatus {
  wake: {status: 'online' | 'muted' | 'offline'; detail: string};
  stt: {status: 'online' | 'fallback' | 'offline'; detail: string};
  tts: {status: 'online' | 'local' | 'offline'; detail: string};
  scheduler: {status: 'active' | 'polling' | 'idle'; detail: string};
  whatsapp: {status: 'connected' | 'qr_pending' | 'offline'; detail: string};
  gmail: {status: 'authorized' | 'unauthorized' | 'standby'; detail: string};
  ffmpeg: {status: 'hardware' | 'software' | 'offline'; detail: string};
  fal: {status: 'ready' | 'capped' | 'inactive'; detail: string};
  publishQueue: {status: 'idle' | 'processing' | 'paused'; detail: string};
}

interface IronManHudProps {
  level: number;
  low: boolean;
  audioStateName: string;
  busy: boolean;
  recording: boolean;
  speaking: boolean;
  analyser: AnalyserNode | null;
  messages: CommandMessage[];
  telemetryLogs: string[];
  input: string;
  setInput: (value: string) => void;
  onSend: (value?: string) => Promise<void> | void;
  onMic: () => void;
  onInterrupt: () => void;
  onClearHistory: () => void;
  onSelectTab: (tab: string) => void;
  subsystemStatus?: Partial<SubsystemStatus>;
  detectedLang?: LanguageInfo | null;
  language: string;
  persona: string;
  tone: string;
  speakingRate: number;
  gender: 'male' | 'female';
  voiceMode: 'local' | 'cloud';
  isLocalWorker: boolean;
  pendingTool?: {id: string; tool: string; args: unknown} | null;
  onDecideTool?: (approved: boolean) => void;
  wakeWordNode?: React.ReactNode;
  onSetVoiceMode?: (m: 'local' | 'cloud') => void;
  onChangePersona?: (p: string) => void;
  onChangeGender?: (g: 'male' | 'female') => void;
  onSetLanguage?: (l: string) => void;
  onSetLow?: (low: boolean) => void;
  token?: string;
  mobilePaired?: boolean;
  error?: string;
}

export default function IronManHud({
  level,
  low,
  audioStateName,
  busy,
  recording,
  speaking,
  analyser,
  messages,
  telemetryLogs,
  input,
  setInput,
  onSend,
  onMic,
  onInterrupt,
  onClearHistory,
  onSelectTab,
  subsystemStatus,
  detectedLang,
  language,
  persona,
  tone,
  speakingRate,
  gender,
  voiceMode,
  isLocalWorker,
  pendingTool,
  onDecideTool,
  wakeWordNode,
  onSetVoiceMode,
  onChangePersona,
  onChangeGender,
  onSetLanguage,
  onSetLow,
  token,
  mobilePaired,
  error
}: IronManHudProps) {
  const [booting, setBooting] = useState(false);
  const [bootStep, setBootStep] = useState(0);
  const [radialOpen, setRadialOpen] = useState(false);
  const [hasNewMessagesBelow, setHasNewMessagesBelow] = useState(false);
  const chatContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(messages.length);

  // Diagnostic Boot Sequence: Only auto-runs once per session
  useEffect(() => {
    try {
      const booted = sessionStorage.getItem('jarvis_mark_vii_booted');
      if (!booted) {
        setBooting(true);
        sessionStorage.setItem('jarvis_mark_vii_booted', '1');
      }
    } catch {
      setBooting(true);
    }
  }, []);

  useEffect(() => {
    if (!booting) return;
    const timers = [
      setTimeout(() => setBootStep(1), 400),
      setTimeout(() => setBootStep(2), 900),
      setTimeout(() => setBootStep(3), 1400),
      setTimeout(() => setBootStep(4), 1900),
      setTimeout(() => setBooting(false), 2400)
    ];
    return () => timers.forEach(t => clearTimeout(t));
  }, [booting]);

  // Keep chat scrolling strictly inside the chat container (never scroll the outer page),
  // preserve the user's scroll position when they scroll up, and surface a new-messages indicator below.
  useEffect(() => {
    const el = chatContainerRef.current;
    if (!el) return;
    if (isNearBottomRef.current) {
      el.scrollTop = computeNextContainerScrollTop(el, true);
      setHasNewMessagesBelow(false);
    } else if (messages.length > prevMsgCountRef.current || messages.length > 0) {
      setHasNewMessagesBelow(true);
    }
    prevMsgCountRef.current = messages.length;
  }, [messages]);

  // Subsystem Matrix Defaults
  const statusMatrix: SubsystemStatus = {
    wake: subsystemStatus?.wake || {status: 'online', detail: 'Online ("Hey Jarvis")'},
    stt: subsystemStatus?.stt || {status: 'online', detail: 'Gemini STT Live'},
    tts: subsystemStatus?.tts || {status: voiceMode === 'cloud' ? 'online' : 'local', detail: voiceMode === 'cloud' ? 'Gemini High-Fi' : 'Win32 SAPI (<150ms)'},
    scheduler: subsystemStatus?.scheduler || {status: 'active', detail: 'Polling due tasks'},
    whatsapp: subsystemStatus?.whatsapp || {status: 'connected', detail: 'Puppeteer Daemon Ready'},
    gmail: subsystemStatus?.gmail || {status: 'authorized', detail: 'OAuth Sync Active'},
    ffmpeg: subsystemStatus?.ffmpeg || {status: 'hardware', detail: 'NVENC / Hardware Accel'},
    fal: subsystemStatus?.fal || {status: 'ready', detail: 'Cap $5.00 Protected'},
    publishQueue: subsystemStatus?.publishQueue || {status: 'idle', detail: '0 active renders'}
  };

  const radialActions = [
    {id: 'mic', label: 'Push to Talk', icon: '🎙️', action: onMic, highlight: recording},
    {id: 'perf', label: 'Performance', icon: '⚡', action: () => onSelectTab('perf'), highlight: false},
    {id: 'notifs', label: 'Notifications', icon: '🔔', action: () => onSelectTab('notifs'), highlight: false},
    {id: 'video', label: 'Video Studio', icon: '🎬', action: () => onSelectTab('video'), highlight: false},
    {id: 'whatsapp', label: 'WhatsApp', icon: '💬', action: () => onSelectTab('whatsapp'), highlight: false},
    {id: 'email', label: 'Gmail', icon: '✉️', action: () => onSelectTab('email'), highlight: false},
    {id: 'halt', label: 'Emergency Halt', icon: '⏹️', action: onInterrupt, highlight: speaking},
    {id: 'settings', label: 'System Settings', icon: '⚙️', action: () => onSelectTab('settings'), highlight: false}
  ];

  return (
    <div className="space-y-5 relative">
      {/* Reticle Corner Brackets */}
      <div className="pointer-events-none absolute -top-2 -left-2 text-cyan-400 font-mono text-[10px] tracking-widest opacity-70">
        ┌── [MARK-VII // HUD]
      </div>
      <div className="pointer-events-none absolute -top-2 -right-2 text-cyan-400 font-mono text-[10px] tracking-widest opacity-70 text-right">
        [SYS // CORE 01] ──┐
      </div>
      <div className="pointer-events-none absolute -bottom-2 -left-2 text-cyan-400 font-mono text-[10px] tracking-widest opacity-70">
        └── [DSP // 48kHz]
      </div>
      <div className="pointer-events-none absolute -bottom-2 -right-2 text-cyan-400 font-mono text-[10px] tracking-widest opacity-70 text-right">
        [AES-256 // LOCAL] ──┘
      </div>

      {/* Holographic Diagnostic Boot Sequence Overlay */}
      {booting && (
        <div className="glass-glow rounded-xl p-5 border border-cyan-400/80 shadow-[0_0_30px_rgba(0,234,255,0.25)] relative overflow-hidden transition-all duration-300">
          <div className="flex items-center justify-between border-b border-cyan-700/60 pb-3 mb-4">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping" />
              <h2 className="text-cyan-300 font-extrabold text-sm tracking-widest font-mono uppercase">
                STARK INDUSTRIES // MARK VII INITIALIZATION SEQUENCE
              </h2>
            </div>
            <button
              type="button"
              className="text-xs text-cyan-400 hover:text-white underline font-mono"
              onClick={() => setBooting(false)}
            >
              [SKIP DIAGNOSTICS]
            </button>
          </div>

          <div className="space-y-2.5 font-mono text-xs text-cyan-200">
            <div className={`flex items-center gap-2 ${bootStep >= 1 ? 'text-emerald-300' : 'text-cyan-600'}`}>
              <span>{bootStep >= 1 ? '✓' : '○'}</span>
              <span>NEURAL ROUTER &amp; INFERENCE PIPELINE SYNCHRONIZED</span>
            </div>
            <div className={`flex items-center gap-2 ${bootStep >= 2 ? 'text-emerald-300' : 'text-cyan-600'}`}>
              <span>{bootStep >= 2 ? '✓' : '○'}</span>
              <span>WIN32 RUNTIME AUTOMATION BUS ATTACHED (POWERSHELL / TOOLS.PS1)</span>
            </div>
            <div className={`flex items-center gap-2 ${bootStep >= 3 ? 'text-emerald-300' : 'text-cyan-600'}`}>
              <span>{bootStep >= 3 ? '✓' : '○'}</span>
              <span>ACOUSTIC SPECTRUM &amp; KEYWORD DSP ARMED ("HEY JARVIS")</span>
            </div>
            <div className={`flex items-center gap-2 ${bootStep >= 4 ? 'text-emerald-300' : 'text-cyan-600'}`}>
              <span>{bootStep >= 4 ? '✓' : '○'}</span>
              <span>HARDWARE PERFORMANCE &amp; 9 SUBSYSTEMS VERIFIED ONLINE</span>
            </div>
          </div>

          <div className="w-full bg-cyan-950/60 rounded-full h-1.5 mt-4 overflow-hidden border border-cyan-800">
            <div
              className="bg-gradient-to-r from-cyan-400 to-sky-300 h-1.5 transition-all duration-300"
              style={{width: `${(bootStep / 4) * 100}%`}}
            />
          </div>
        </div>
      )}

      {/* Main 3-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] xl:grid-cols-[300px_1fr_300px] gap-5 items-start">
        {/* Left Side: System Telemetry & Subsystems */}
        <aside className="glass rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-cyan-900/60 pb-2">
            <h2 className="text-cyan-300 font-bold tracking-widest text-xs uppercase font-mono">System HUD</h2>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase font-mono ${
                busy
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse'
                  : recording
                  ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40 animate-pulse'
                  : speaking
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse'
                  : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
              }`}
            >
              {audioStateName.toUpperCase()}
            </span>
          </div>

          {/* Wake Word Sensor Node */}
          {wakeWordNode && (
            <div className="border-b border-cyan-900/60 pb-3">
              {wakeWordNode}
            </div>
          )}

          {/* Quick Directives */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-cyan-400/80 uppercase tracking-wider block font-mono">
              Quick Directives
            </span>
            <button
              className="btn w-full text-xs justify-start py-1.5 text-left"
              onClick={() => void onSend('Play Kesariya on YouTube')}
            >
              ▶ Play Kesariya on YouTube
            </button>
            <button
              className="btn w-full text-xs justify-start py-1.5 text-left"
              onClick={() => void onSend('Open Calculator')}
            >
              🔢 Open Calculator
            </button>
            <button
              className="btn w-full text-xs justify-start py-1.5 text-left"
              onClick={() => void onSend('What did I miss?')}
            >
              🔔 What Did I Miss?
            </button>
            <button
              className="btn w-full text-xs justify-start py-1.5 text-left"
              onClick={() => void onSend('Open WhatsApp Web')}
            >
              💬 Open WhatsApp Web
            </button>
            <button
              className="btn w-full text-xs justify-start py-1.5 text-left"
              onClick={() => void onSend('Open Gmail')}
            >
              ✉️ Open Gmail
            </button>
          </div>

          {/* Persona & Audio Mode Readout */}
          <div className="space-y-1 text-xs border-t border-cyan-900/60 pt-3 text-cyan-300/80 font-mono">
            <div className="flex justify-between items-center">
              <span>LANGUAGE:</span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-950 border border-cyan-700 text-cyan-300">
                {detectedLang?.badgeLabel || (language === 'auto' ? 'AUTO (EN)' : `PINNED: ${language.toUpperCase()}`)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>PERSONA:</span>
              <strong className="text-white">{persona.toUpperCase()}</strong>
            </div>
            <div className="flex justify-between">
              <span>TONE / RATE:</span>
              <strong className="text-white">
                {tone.toUpperCase()} ({speakingRate.toFixed(2)}x)
              </strong>
            </div>
            <div className="flex justify-between">
              <span>VOICE:</span>
              <strong className="text-white">
                {gender.toUpperCase()} ({voiceMode.toUpperCase()})
              </strong>
            </div>
            <div className="flex justify-between">
              <span>BACKEND:</span>
              <strong className="text-white">{isLocalWorker ? 'LOCAL:8787' : 'REMOTE'}</strong>
            </div>
          </div>

          {/* Button to Re-trigger Boot Diagnostics */}
          <button
            type="button"
            className="w-full text-left text-[11px] text-cyan-400/80 hover:text-cyan-200 border-t border-cyan-900/60 pt-2 font-mono"
            onClick={() => {
              setBootStep(0);
              setBooting(true);
            }}
          >
            ⚡ Re-run Mark VII Diagnostics
          </button>
        </aside>

        {/* Center: Arc-Reactor Core + Holographic Wave + Chat Timeline */}
        <section className="glass rounded-xl p-4 flex flex-col min-h-[75vh] relative overflow-hidden">
          {busy && <div className="telemetry-beam" />}

          {/* Arc Reactor Core with Holographic Rings and Radial Actions */}
          <div className="relative flex flex-col items-center justify-center py-4">
            {/* Holographic Arc Reactor Stage */}
            <div className="relative w-64 h-64 flex items-center justify-center">
              {/* Outer segmented ring */}
              <div
                className={`absolute inset-0 rounded-full border border-dashed border-cyan-500/40 ${
                  low ? '' : 'animate-spin-slow'
                }`}
                style={{borderWidth: '2px'}}
              />

              {/* Middle energy stator ring */}
              <div
                className={`absolute inset-4 rounded-full border-2 border-dotted border-sky-400/60 ${
                  low ? '' : 'animate-spin-reverse'
                }`}
              />

              {/* Glowing Arc Reactor Housing */}
              <div
                className={`relative w-48 h-48 rounded-full flex items-center justify-center bg-cyan-950/20 border border-cyan-400/70 shadow-[0_0_35px_rgba(0,234,255,0.3)] transition-transform duration-200 ${
                  low ? '' : 'animate-pulse-core'
                }`}
                style={{
                  transform: `scale(${1 + Math.min(level, 1) * 0.18})`
                }}
              >
                {/* 3D WebGL Reactor Core Canvas */}
                <div className="absolute inset-0 flex items-center justify-center">
                  <Core level={recording || speaking ? Math.max(level, 0.65) : 0.15} low={low} />
                </div>

                {/* Center Core HUD Label */}
                <div className="pointer-events-none absolute text-center z-10 select-none">
                  <div className="text-[10px] font-mono tracking-widest text-cyan-300 font-bold opacity-80">
                    MARK VII
                  </div>
                  <div className="text-[9px] font-mono tracking-wider text-cyan-400/70">
                    {recording ? 'RECORDING' : speaking ? 'VOCALIZING' : busy ? 'THINKING' : 'STANDBY'}
                  </div>
                </div>
              </div>

              {/* Radial Menu Toggle Button in top-right of reactor */}
              <button
                type="button"
                className={`absolute -top-1 -right-1 z-20 px-2 py-1 rounded text-[11px] font-mono border transition-all ${
                  radialOpen
                    ? 'bg-cyan-500 text-black border-cyan-300 font-bold shadow-[0_0_12px_rgba(0,234,255,0.6)]'
                    : 'bg-cyan-950/80 text-cyan-300 border-cyan-700/80 hover:bg-cyan-900'
                }`}
                onClick={() => setRadialOpen(!radialOpen)}
                title="Toggle Radial Quick Actions"
              >
                {radialOpen ? '✕ Radial' : '◎ Radial'}
              </button>
            </div>

            {/* Radial Quick-Action Dial Buttons (Shows when toggled or on wide screens) */}
            {radialOpen && (
              <div className="mt-3 p-3 bg-black/70 border border-cyan-500/50 rounded-xl shadow-[0_0_20px_rgba(0,234,255,0.2)] w-full max-w-md">
                <div className="text-[10px] font-mono text-cyan-400 uppercase tracking-wider mb-2 border-b border-cyan-900 pb-1 flex justify-between">
                  <span>Radial Quick Command Dial</span>
                  <span className="text-cyan-600">8 NODES</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {radialActions.map(action => (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => {
                        action.action();
                      }}
                      className={`flex flex-col items-center justify-center p-2 rounded border text-center transition-all ${
                        action.highlight
                          ? 'bg-cyan-500/30 border-cyan-300 text-white shadow-[0_0_10px_rgba(0,234,255,0.4)]'
                          : 'bg-cyan-950/40 border-cyan-800 text-cyan-200 hover:bg-cyan-900/60 hover:border-cyan-400'
                      }`}
                    >
                      <span className="text-lg mb-0.5">{action.icon}</span>
                      <span className="text-[10px] font-mono leading-tight">{action.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Real-Time Waveform */}
          <div className="my-1 border-t border-b border-cyan-950/80 py-1">
            <Wave analyser={analyser} low={low} playing={recording || speaking} />
          </div>

          {/* Hollywood Diagnostic Telemetry Ticker */}
          <div className="my-2 p-2 rounded bg-black/60 border border-cyan-900/80 font-mono text-[11px] text-cyan-400 space-y-0.5 overflow-hidden">
            <div className="text-[10px] text-cyan-500 font-bold uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
              <span>LIVE TELEMETRY FEED</span>
            </div>
            {telemetryLogs.map((lg, idx) => (
              <div key={idx} className="truncate tracking-wide">
                <span className="text-cyan-600">&gt;</span> {lg}
              </div>
            ))}
          </div>

          {/* Command Log with Timestamps */}
          <div
            ref={chatContainerRef}
            onScroll={() => {
              const el = chatContainerRef.current;
              if (el) {
                const near = isNearBottom(el);
                isNearBottomRef.current = near;
                if (near) setHasNewMessagesBelow(false);
              }
            }}
            className="flex-1 overflow-y-auto border-t border-cyan-900/70 p-3 space-y-3.5 max-h-[380px]"
            aria-live="polite"
          >
            <div className="flex justify-between items-center text-[11px] text-cyan-500 border-b border-cyan-950 pb-1 mb-2 font-mono">
              <span>COMMAND LOG ({messages.length} directives)</span>
              <button
                type="button"
                className="hover:text-cyan-200 underline cursor-pointer"
                onClick={onClearHistory}
              >
                Clear Log
              </button>
            </div>

            {messages.map((m, i) => (
              <div
                key={i}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm ${
                    m.role === 'user'
                      ? 'bg-gradient-to-br from-cyan-950/80 to-blue-950/90 border border-cyan-600/60 text-cyan-100 shadow-[0_0_12px_rgba(0,234,255,0.12)]'
                      : 'bg-gradient-to-br from-slate-900/90 to-cyan-950/40 border border-cyan-800/50 text-white shadow-[0_0_15px_rgba(0,180,216,0.1)]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1 text-[10px] font-bold tracking-wider font-mono">
                    <span className={m.role === 'user' ? 'text-sky-300' : 'text-cyan-400 glow'}>
                      {m.role === 'user' ? 'YOU' : 'JARVIS'}
                    </span>
                    {m.time && <span className="text-slate-500 font-normal">[{m.time}]</span>}
                  </div>
                  <div className="leading-relaxed whitespace-pre-wrap break-words">{m.content}</div>
                </div>
              </div>
            ))}
          </div>

          {hasNewMessagesBelow && (
            <div className="flex justify-center mt-1.5">
              <button
                type="button"
                className="px-3 py-1 rounded-full text-[11px] font-mono bg-cyan-900/90 hover:bg-cyan-700 text-cyan-100 border border-cyan-400/70 shadow-[0_0_12px_rgba(0,234,255,0.3)]"
                onClick={() => {
                  const el = chatContainerRef.current;
                  if (el) {
                    el.scrollTop = computeNextContainerScrollTop(el, true, true);
                    isNearBottomRef.current = true;
                  }
                  setHasNewMessagesBelow(false);
                }}
              >
                ↓ New messages below
              </button>
            </div>
          )}

          {/* Pending Action Approval Card */}
          {pendingTool && onDecideTool && (
            <div role="alert" className="border border-orange-400/80 bg-orange-950/40 p-3 rounded-lg space-y-2 mt-2">
              <div className="text-xs font-bold text-orange-300 flex items-center gap-2 font-mono">
                <span>⚠️ ACTION CONFIRMATION REQUIRED:</span>
                <span className="text-white uppercase">{pendingTool.tool}</span>
              </div>
              <pre className="text-[11px] text-orange-200/90 font-mono break-all">
                {JSON.stringify(pendingTool.args, null, 2)}
              </pre>
              <div className="flex gap-2">
                <button
                  className="btn text-xs bg-emerald-900 border-emerald-500 text-emerald-200"
                  onClick={() => onDecideTool(true)}
                >
                  Approve
                </button>
                <button
                  className="btn text-xs bg-red-950 border-red-600 text-red-200"
                  onClick={() => onDecideTool(false)}
                >
                  Deny
                </button>
              </div>
            </div>
          )}

          {/* Browser and desktop share one touch-friendly, keyboard-safe composer. */}
          {!token && !mobilePaired && (
            <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-700/70 bg-amber-950/35 px-3 py-2 text-xs text-amber-200">
              <span>Backend not connected. Add your Worker APP_TOKEN in Settings to enable JARVIS chat.</span>
              <button
                type="button"
                className="btn min-h-9 shrink-0 px-3 text-[11px]"
                onClick={() => onSelectTab('settings')}
              >
                Open Settings
              </button>
            </div>
          )}
          {error && (
            <div role="alert" aria-live="assertive" className="mt-3 rounded-lg border border-red-500/70 bg-red-950/45 px-3 py-2 text-xs text-red-200 break-words">
              {error}
            </div>
          )}
          <form
            className="mt-4 space-y-2 border-t border-cyan-900/60 pt-3"
            onSubmit={e => {
              e.preventDefault();
              const message = input.trim();
              if (!message || busy) return;
              void onSend(message);
            }}
          >
            <input
              aria-label="Directive input"
              className="input block min-h-11 w-full min-w-0 text-base font-mono placeholder:text-cyan-600"
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Type a message for JARVIS..."
              enterKeyHint="send"
              inputMode="text"
              autoCapitalize="sentences"
              autoComplete="off"
            />
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2">
              <button
                className="btn min-h-11 min-w-0 touch-manipulation px-3 text-sm"
                type="submit"
                disabled={busy || !input.trim()}
                aria-label={busy ? 'JARVIS is responding' : 'Send message to JARVIS'}
              >
                {busy ? 'Sending…' : 'Send'}
              </button>
              <button
                className="btn min-h-11 min-w-[4.5rem] touch-manipulation px-3 text-xs"
                type="button"
                onClick={onMic}
                title="Push-to-Talk"
              >
                {recording ? 'Stop' : 'Mic'}
              </button>
              <button
                className="btn min-h-11 min-w-[4.5rem] touch-manipulation px-3 text-xs text-red-300 border-red-800"
                type="button"
                onClick={onInterrupt}
                title="Interrupt active speech"
              >
                Halt
              </button>
            </div>
          </form>
        </section>

        {/* Right Side: Subsystem Status Matrix (9 Subsystems) */}
        <aside className="glass rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-cyan-900/60 pb-2">
            <h2 className="text-cyan-300 font-bold tracking-widest text-xs uppercase font-mono">
              Subsystem Matrix
            </h2>
            <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800 px-1.5 py-0.5 rounded">
              9/9 ACTIVE
            </span>
          </div>

          <div className="space-y-2 font-mono text-xs">
            {/* 1. Wake Detector */}
            <div
              className="p-2 rounded bg-cyan-950/30 border border-cyan-900 hover:border-cyan-600 cursor-pointer transition-colors"
              onClick={() => onSelectTab('console')}
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">1. WAKE DETECTOR</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.wake.detail}</p>
            </div>

            {/* 2. STT Engine */}
            <div className="p-2 rounded bg-cyan-950/30 border border-cyan-900 transition-colors">
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">2. STT ENGINE</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.stt.detail}</p>
            </div>

            {/* 3. TTS Synthesis */}
            <div
              className="p-2 rounded bg-cyan-950/30 border border-cyan-900 hover:border-cyan-600 cursor-pointer transition-colors"
              onClick={() => onSelectTab('personas')}
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">3. TTS SYNTHESIS</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.tts.detail}</p>
            </div>

            {/* 4. Task Scheduler */}
            <div
              className="p-2 rounded bg-cyan-950/30 border border-cyan-900 hover:border-cyan-600 cursor-pointer transition-colors"
              onClick={() => onSelectTab('scheduler')}
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">4. TASK SCHEDULER</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.scheduler.detail}</p>
            </div>

            {/* 5. WhatsApp Web */}
            <div
              className="p-2 rounded bg-cyan-950/30 border border-cyan-900 hover:border-cyan-600 cursor-pointer transition-colors"
              onClick={() => onSelectTab('whatsapp')}
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">5. WHATSAPP BRIDGE</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.whatsapp.detail}</p>
            </div>

            {/* 6. Gmail Sync */}
            <div
              className="p-2 rounded bg-cyan-950/30 border border-cyan-900 hover:border-cyan-600 cursor-pointer transition-colors"
              onClick={() => onSelectTab('email')}
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">6. GMAIL CLIENT</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.gmail.detail}</p>
            </div>

            {/* 7. FFmpeg Engine */}
            <div
              className="p-2 rounded bg-cyan-950/30 border border-cyan-900 hover:border-cyan-600 cursor-pointer transition-colors"
              onClick={() => onSelectTab('video')}
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">7. FFMPEG ENGINE</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.ffmpeg.detail}</p>
            </div>

            {/* 8. fal.ai Engine */}
            <div
              className="p-2 rounded bg-cyan-950/30 border border-cyan-900 hover:border-cyan-600 cursor-pointer transition-colors"
              onClick={() => onSelectTab('video')}
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">8. FAL.AI ENGINE</span>
                <span className="w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.fal.detail}</p>
            </div>

            {/* 9. Publish Queue */}
            <div
              className="p-2 rounded bg-cyan-950/30 border border-cyan-900 hover:border-cyan-600 cursor-pointer transition-colors"
              onClick={() => onSelectTab('video')}
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-semibold text-cyan-200">9. PUBLISH QUEUE</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
              </div>
              <p className="text-[11px] text-cyan-400/80">{statusMatrix.publishQueue.detail}</p>
            </div>
          </div>

          {/* Quick Voice & Persona Configuration */}
          <div className="space-y-3 border-t border-cyan-900/60 pt-3">
            <h3 className="text-cyan-300 tracking-widest font-bold text-xs uppercase font-mono">
              Acoustic Tuning
            </h3>

            {onSetVoiceMode && (
              <label className="block text-xs font-semibold text-cyan-300 font-mono">
                Voice Mode
                <select
                  className="input w-full text-xs mt-1"
                  value={voiceMode}
                  onChange={e => onSetVoiceMode(e.target.value as 'local' | 'cloud')}
                >
                  <option value="local">⚡ Local Windows (&lt;150ms)</option>
                  <option value="cloud">☁️ Cloud Gemini (High-Fi)</option>
                </select>
              </label>
            )}

            {onChangePersona && (
              <label className="block text-xs font-semibold text-cyan-300 font-mono">
                Persona
                <select
                  className="input w-full text-xs mt-1"
                  value={persona}
                  onChange={e => onChangePersona(e.target.value)}
                >
                  <option value="jarvis">JARVIS (EXECUTIVE FORMAL)</option>
                  <option value="formal">EXECUTIVE FORMAL</option>
                  <option value="calm">SERENE CALM</option>
                  <option value="energetic">DYNAMIC ENERGETIC</option>
                  <option value="witty">WITTY IRON MAN</option>
                  <option value="romantic">POETIC ROMANTIC</option>
                  <option value="friendly">FRIENDLY CASUAL</option>
                  <option value="creative">CREATIVE DIRECTOR</option>
                </select>
              </label>
            )}

            {onChangeGender && (
              <label className="block text-xs font-semibold text-cyan-300 font-mono">
                Voice Gender
                <select
                  className="input w-full text-xs mt-1"
                  value={gender}
                  onChange={e => onChangeGender(e.target.value as 'male' | 'female')}
                >
                  <option value="male">MALE (JARVIS / PUCK / FENRIR)</option>
                  <option value="female">FEMALE (KORE / AOEDE / ZEPHYR)</option>
                </select>
              </label>
            )}

            {onSetLanguage && (
              <label className="block text-xs font-semibold text-cyan-300 font-mono">
                Language
                <select
                  className="input w-full text-xs mt-1"
                  value={language}
                  onChange={e => onSetLanguage(e.target.value)}
                >
                  <option value="auto">Auto-Detect (Per-Turn)</option>
                  <option value="en">English</option>
                  <option value="ur-latn">Roman Urdu</option>
                  <option value="ur-latn-en">Mixed Urdu / English</option>
                  <option value="ur">Urdu (اردو)</option>
                  <option value="hi">Hindi (हिन्दी)</option>
                  <option value="es">Spanish</option>
                  <option value="fr">French</option>
                </select>
              </label>
            )}

            {onSetLow && (
              <label className="flex gap-2 items-center text-xs text-cyan-300/90 pt-1 cursor-pointer font-mono">
                <input
                  type="checkbox"
                  checked={low}
                  onChange={e => onSetLow(e.target.checked)}
                />
                <span>Low-GPU Mode (Power Saving)</span>
              </label>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
