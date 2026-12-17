'use client';

import {useCallback, useEffect, useRef, useState} from 'react';

type WakeState = 'initializing' | 'listening' | 'capturing' | 'suspended' | 'disabled' | 'unavailable';

type NativeWakeBridge = {
  wakeStart?: (options?: {threshold?: number}) => Promise<any>;
  wakePause?: () => Promise<any>;
  wakeResume?: () => Promise<any>;
  wakeSetThreshold?: (threshold: number) => Promise<any>;
  wakeStop?: () => Promise<any>;
  wakeStatus?: () => Promise<{running?: boolean; starting?: boolean}>;
  wakeInstall?: () => Promise<{success: boolean; error?: string}>;
  onWakeEvent?: (handler: (event: any) => void) => () => void;
};

function nativeThreshold(sensitivity: number): number {
  const value = Math.min(0.9, Math.max(0.1, sensitivity));
  // Keep the default sensitivity usable in ordinary rooms while retaining a
  // higher threshold at the low-sensitivity end to avoid casual false wakes.
  return Math.max(0.45, Math.min(0.95, 0.8 - ((value - 0.1) / 0.8) * 0.5));
}

export default function WakeWord({
  onCommandAudio,
  onGreeting,
  currentPhrase = 'Hey Jarvis',
  onPhraseChange,
  paused = false,
  lastAssistantUtterance = '',
  liveReady = false,
  onLiveWake
}: {
  onCommand: (command: string) => void;
  onCommandAudio?: (blob: Blob) => void;
  onGreeting: (startCapture?: () => void, opts?: {immediate?: boolean}) => void;
  language?: string;
  currentPhrase?: string;
  onPhraseChange?: (phrase: string) => void;
  paused?: boolean;
  lastAssistantUtterance?: string;
  liveReady?: boolean;
  onLiveWake?: (event: any) => void;
}) {
  const [state, setState] = useState<WakeState>('initializing');
  const [problem, setProblem] = useState('');
  const [sensitivity, setSensitivity] = useState(0.5);
  const [muted, setMuted] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const nativeRef = useRef<NativeWakeBridge | null>(null);
  const greetingRef = useRef(onGreeting);
  const audioHandlerRef = useRef(onCommandAudio);
  const liveWakeRef = useRef(onLiveWake);
  const liveReadyRef = useRef(liveReady);
  const liveStartingRef = useRef(false);
  const liveWakeWatchdogRef = useRef<number | null>(null);
  const pausedRef = useRef(paused);
  const mutedRef = useRef(muted);
  const capturingRef = useRef(false);
  const intentionalStopRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const captureTimerRef = useRef<number | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const stopCaptureRef = useRef<() => void>(() => {});

  greetingRef.current = onGreeting;
  audioHandlerRef.current = onCommandAudio;
  liveWakeRef.current = onLiveWake;
  liveReadyRef.current = liveReady;
  pausedRef.current = paused;
  mutedRef.current = muted;

  const startCommandCapture = useCallback(async () => {
    const bridge = nativeRef.current;
    if (capturingRef.current || mutedRef.current) return;
    capturingRef.current = true;
    setState('capturing');
    setProblem('');
    void bridge?.wakePause?.();

    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('This Windows installation does not expose microphone recording. Check Windows microphone privacy permissions.');
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}
      });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType ? new MediaRecorder(stream, {mimeType}) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: BlobPart[] = [];
      let speechDetected = false;
      let lastVoiceAt = 0;
      const startedAt = Date.now();

      try {
        context = new AudioContext();
        audioContextRef.current = context;
        await context.resume();
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        vadTimerRef.current = window.setInterval(() => {
          if (!recorderRef.current || recorderRef.current.state === 'inactive') return;
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
          const rms = Math.sqrt(sum / samples.length);
          const now = Date.now();
          if (rms > 0.022) {
            speechDetected = true;
            lastVoiceAt = now;
          }
          if ((speechDetected && now - lastVoiceAt > 1300 && now - startedAt > 700) || now - startedAt > 15000) {
            stopCaptureRef.current();
          }
        }, 120);
      } catch {
        // The hard 15-second cap remains active if the browser audio analyser is unavailable.
      }

      recorder.ondataavailable = event => {
        if (event.data?.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        setProblem('Microphone recording failed. Check Windows microphone permissions and the selected input device.');
        stopCaptureRef.current();
      };
      recorder.onstop = () => {
        if (captureTimerRef.current !== null) window.clearTimeout(captureTimerRef.current);
        if (vadTimerRef.current !== null) window.clearInterval(vadTimerRef.current);
        captureTimerRef.current = null;
        vadTimerRef.current = null;
        stream?.getTracks().forEach(track => track.stop());
        if (context && context.state !== 'closed') void context.close();
        recorderRef.current = null;
        streamRef.current = null;
        audioContextRef.current = null;
        capturingRef.current = false;

        const blob = new Blob(chunks, {type: recorder.mimeType || 'audio/webm'});
        if (blob.size > 700) {
          audioHandlerRef.current?.(blob);
        } else {
          setProblem('I did not hear a command. Say “Hey Jarvis” and speak after the acknowledgement.');
        }
        if (!pausedRef.current && !mutedRef.current) {
          window.setTimeout(() => void bridge?.wakeResume?.(), 900);
        } else {
          setState('suspended');
        }
      };

      recorder.start(200);
      captureTimerRef.current = window.setTimeout(() => stopCaptureRef.current(), 15000);
      stopCaptureRef.current = () => {
        const active = recorderRef.current;
        if (active && active.state !== 'inactive') {
          try { active.stop(); } catch {}
        }
      };
    } catch (error: any) {
      capturingRef.current = false;
      stream?.getTracks().forEach(track => track.stop());
      if (context && context.state !== 'closed') void context.close();
      streamRef.current = null;
      audioContextRef.current = null;
      setState(pausedRef.current || mutedRef.current ? 'suspended' : 'listening');
      setProblem(String(error?.message || error));
      if (!pausedRef.current && !mutedRef.current) void bridge?.wakeResume?.();
    }
  }, []);

  useEffect(() => {
    const bridge = ((window as any).jarvis || (window as any).irfan) as NativeWakeBridge | undefined;
    if (!bridge?.wakeStart || !bridge?.wakeStatus || !bridge?.onWakeEvent) {
      setState('unavailable');
      setProblem('Native wake-word service is available only in the installed Windows desktop app.');
      return;
    }

    nativeRef.current = bridge;
    let active = true;
    let initialSensitivity = sensitivity;
    try {
      const saved = localStorage.getItem('jarvis_wake_sensitivity');
      if (saved) {
        const value = Number(saved);
        if (Number.isFinite(value)) initialSensitivity = Math.min(0.9, Math.max(0.1, value));
      }
    } catch {}
    setSensitivity(initialSensitivity);
    // Persisted sensitivity is applied before the service starts (or resumes).
    void bridge.wakeSetThreshold?.(nativeThreshold(initialSensitivity));

    const unsubscribe = bridge.onWakeEvent(event => {
      if (!active || !event) return;
      if (event.event === 'ready') {
        setProblem('');
        setState(pausedRef.current || mutedRef.current ? 'suspended' : 'listening');
      } else if (event.event === 'wake') {
        if (pausedRef.current || mutedRef.current || capturingRef.current || liveStartingRef.current) return;
        void bridge.wakePause?.();
        if (liveReadyRef.current && liveWakeRef.current) {
          // Preserve the local wake detector's PCM pre-roll. A live session can
          // hear the tail of "Hey Jarvis, ..." instead of waiting for another turn.
          liveStartingRef.current = true;
          setState('suspended');
          try {
            liveWakeRef.current(event);
          } catch (error: any) {
            setProblem(String(error?.message || error));
            liveStartingRef.current = false;
          }
          if (liveWakeWatchdogRef.current !== null) window.clearTimeout(liveWakeWatchdogRef.current);
          // A failed launch must not leave the local detector paused forever.
          // A successful launch flips paused through liveActive before this fires.
          liveWakeWatchdogRef.current = window.setTimeout(() => {
            liveWakeWatchdogRef.current = null;
            liveStartingRef.current = false;
            if (!pausedRef.current && !mutedRef.current && !capturingRef.current) {
              setState('listening');
              void nativeRef.current?.wakeResume?.();
            }
          }, 12000);
          return;
        }
        greetingRef.current(() => void startCommandCapture(), {immediate: false});
      } else if (event.event === 'paused') {
        setState('suspended');
      } else if (event.event === 'resumed') {
        if (!capturingRef.current) setState('listening');
      } else if (event.event === 'restarting') {
        setState('initializing');
      } else if (event.event === 'error' || event.event === 'stopped') {
        if (intentionalStopRef.current && event.event === 'stopped') {
          setState('disabled');
          return;
        }
        setState('unavailable');
        setProblem(String(event.message || 'The local wake-word service stopped. Install or restart the local engine.'));
      }
    });

    void (async () => {
      try {
        const status = await bridge.wakeStatus?.();
        if (!active) return;
        if (status?.running || status?.starting) {
          setState(status.running ? (pausedRef.current || mutedRef.current ? 'suspended' : 'listening') : 'initializing');
          return;
        }
        const result = await bridge.wakeStart?.({threshold: nativeThreshold(initialSensitivity)});
        if (!active) return;
        if (!result?.success) {
          setState('unavailable');
          setProblem(String(result?.error || 'JARVIS could not start the local wake service.'));
        }
      } catch (error: any) {
        if (active) {
          setState('unavailable');
          setProblem(String(error?.message || error));
        }
      }
    })();

    return () => {
      active = false;
      unsubscribe?.();
      if (liveWakeWatchdogRef.current !== null) window.clearTimeout(liveWakeWatchdogRef.current);
      liveWakeWatchdogRef.current = null;
      liveStartingRef.current = false;
      stopCaptureRef.current();
      void bridge.wakeStop?.();
      nativeRef.current = null;
    };
  }, [startCommandCapture]);

  useEffect(() => {
    const bridge = nativeRef.current;
    if (!bridge || capturingRef.current) return;
    if (paused || muted) {
      // Live mode has taken ownership of the microphone; keep local detection paused.
      if (liveStartingRef.current) {
        liveStartingRef.current = false;
        if (liveWakeWatchdogRef.current !== null) window.clearTimeout(liveWakeWatchdogRef.current);
        liveWakeWatchdogRef.current = null;
      }
      setState('suspended');
      void bridge.wakePause?.();
    } else if (liveStartingRef.current) {
      // Do not let the state update to suspended undo wakePause while Gemini connects.
      setState('suspended');
      void bridge.wakePause?.();
    } else if (state !== 'disabled' && state !== 'unavailable' && state !== 'initializing') {
      void bridge.wakeResume?.();
    }
  }, [paused, muted, state]);

  async function installWakeEngine() {
    const bridge = nativeRef.current;
    if (!bridge?.wakeInstall || installing) return;
    setInstalling(true);
    setProblem('Installing the local Hey Jarvis model and Python runtime. Windows may ask for permission.');
    try {
      const result = await bridge.wakeInstall();
      if (!result?.success) throw new Error(result?.error || 'Wake engine installation did not complete.');
      setProblem('Installed. Starting the microphone wake service…');
      const started = await bridge.wakeStart?.({threshold: nativeThreshold(sensitivity)});
      if (!started?.success) throw new Error(started?.error || 'Wake engine did not start.');
      setState('initializing');
    } catch (error: any) {
      setState('unavailable');
      setProblem(String(error?.message || error));
    } finally {
      setInstalling(false);
    }
  }

  async function toggleWake() {
    const bridge = nativeRef.current;
    if (!bridge) return;
    if (state === 'listening' || state === 'capturing' || state === 'suspended' || state === 'initializing') {
      intentionalStopRef.current = true;
      stopCaptureRef.current();
      await bridge.wakeStop?.();
      setState('disabled');
    } else {
      intentionalStopRef.current = false;
      setProblem('');
      setState('initializing');
      const result = await bridge.wakeStart?.({threshold: nativeThreshold(sensitivity)});
      if (!result?.success) {
        setState('unavailable');
        setProblem(String(result?.error || 'Wake engine could not start.'));
      }
    }
  }

  async function toggleMute() {
    const next = !muted;
    setMuted(next);
    if (next) await nativeRef.current?.wakePause?.();
    else if (!paused) await nativeRef.current?.wakeResume?.();
  }

  async function updateSensitivity(value: number) {
    const clamped = Math.min(0.9, Math.max(0.1, value));
    setSensitivity(clamped);
    try { localStorage.setItem('jarvis_wake_sensitivity', String(clamped)); } catch {}
    await nativeRef.current?.wakeSetThreshold?.(nativeThreshold(clamped));
  }

  function triggerPushToTalk() {
    if (muted || paused) return;
    void nativeRef.current?.wakePause?.();
    greetingRef.current(() => void startCommandCapture(), {immediate: true});
  }

  void currentPhrase;
  void onPhraseChange;
  void lastAssistantUtterance;

  const statusLabel = state === 'listening' ? 'LOCAL · READY'
    : state === 'capturing' ? 'LISTENING TO COMMAND'
    : state === 'suspended' ? (muted ? 'MIC MUTED' : 'PAUSED')
    : state === 'initializing' ? 'STARTING LOCAL MODEL'
    : state === 'disabled' ? 'WAKE OFF'
    : 'WAKE SETUP REQUIRED';

  return (
    <section className="w-full rounded-xl border border-cyan-700/40 bg-slate-950/70 px-3 py-2 shadow-[0_0_18px_rgba(0,210,255,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${state === 'listening' ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]' : state === 'capturing' ? 'bg-amber-400 animate-pulse' : state === 'unavailable' ? 'bg-rose-500' : 'bg-cyan-500'}`} />
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-cyan-300">Voice Sentinel · Hey Jarvis</div>
            <div className="text-[10px] text-slate-400">{statusLabel} · Audio wake detection runs locally; command transcription uses your configured JARVIS backend.</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {(state === 'unavailable') && (
            <button type="button" className="btn px-2.5 py-1 text-[10px] border-cyan-500 text-cyan-100" disabled={installing} onClick={() => void installWakeEngine()}>
              {installing ? 'Installing…' : 'Install wake'}
            </button>
          )}
          <button type="button" className="btn px-2.5 py-1 text-[10px]" onClick={triggerPushToTalk} disabled={muted || paused || state === 'disabled'}>PTT</button>
          <button type="button" className={`btn px-2.5 py-1 text-[10px] ${muted ? 'border-rose-500 text-rose-200' : ''}`} onClick={() => void toggleMute()}>{muted ? 'Unmute' : 'Mute'}</button>
          <button type="button" className="btn px-2.5 py-1 text-[10px]" onClick={() => void toggleWake()}>{state === 'disabled' ? 'Arm' : 'Stop'}</button>
          <button type="button" className="btn px-2.5 py-1 text-[10px]" onClick={() => setShowConfig(v => !v)}>{showConfig ? 'Close' : 'Tune'}</button>
        </div>
      </div>
      {problem && <div role="status" className="mt-2 rounded border border-amber-700/50 bg-amber-950/30 px-2 py-1.5 text-[11px] text-amber-200">{problem}</div>}
      {showConfig && (
        <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-cyan-900/60 pt-2">
          <label className="flex min-w-[220px] flex-1 items-center gap-2 text-[11px] text-slate-300">
            Sensitivity <input aria-label="Wake word sensitivity" className="min-w-0 flex-1 accent-cyan-400" type="range" min="0.1" max="0.9" step="0.05" value={sensitivity} onChange={event => void updateSensitivity(Number(event.target.value))} />
            <strong className="w-10 text-right text-cyan-200">{Math.round(sensitivity * 100)}%</strong>
          </label>
          <span className="text-[10px] text-slate-500">Fixed local model: “Hey Jarvis” · 2.5s anti-repeat cooldown</span>
        </div>
      )}
    </section>
  );
}
