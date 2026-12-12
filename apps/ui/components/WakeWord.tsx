'use client';
import {useEffect, useRef, useState} from 'react';
import {WakePhraseDetector, type WakeDetectorState} from '../lib/offline-wake-detector';

export default function WakeWord({
  onCommand,
  onCommandAudio,
  onGreeting,
  currentPhrase = 'Hey Jarvis',
  onPhraseChange,
  paused = false,
  lastAssistantUtterance = ''
}: {
  onCommand: (command: string) => void;
  onCommandAudio?: (blob: Blob) => void;
  onGreeting: (startCapture?: () => void, opts?: {immediate?: boolean}) => void;
  language?: string;
  currentPhrase?: string;
  onPhraseChange?: (phrase: string) => void;
  paused?: boolean;
  lastAssistantUtterance?: string;
}) {
  const [state, setState] = useState<WakeDetectorState>('disabled');
  const [problem, setProblem] = useState('');
  const [phrase, setPhrase] = useState(currentPhrase);
  const [sensitivityVal, setSensitivityVal] = useState<number>(0.50);
  const [cooldownVal, setCooldownVal] = useState<number>(2500);
  const [isMuted, setIsMuted] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [installing, setInstalling] = useState(false);

  const detectorRef = useRef<WakePhraseDetector | null>(null);
  const commandRef = useRef(onCommand);
  const commandAudioRef = useRef(onCommandAudio);
  const greetRef = useRef(onGreeting);

  commandRef.current = onCommand;
  commandAudioRef.current = onCommandAudio;
  greetRef.current = onGreeting;

  // Auto-start listener on mount for zero-click "always listening" experience
  useEffect(() => {
    const hasLocalDesktopWake = Boolean((window as any).jarvis?.wakeStart || (window as any).irfan?.wakeStart);
    let savedPhrase = hasLocalDesktopWake ? 'Hey Jarvis' : currentPhrase;
    let savedSens = 0.50;
    let savedCooldown = 2500;
    try {
      const saved = localStorage.getItem('jarvis_wake_phrase') || localStorage.getItem('irfan_wake_phrase');
      if (saved && !hasLocalDesktopWake) {
        savedPhrase = saved;
        setPhrase(saved);
        onPhraseChange?.(saved);
      }
      const sens = localStorage.getItem('jarvis_wake_sensitivity');
      if (sens) {
        const parsedSens = parseFloat(sens);
        if (!isNaN(parsedSens)) {
          savedSens = parsedSens;
          setSensitivityVal(parsedSens);
        }
      }
      const cd = localStorage.getItem('jarvis_wake_cooldown');
      if (cd) {
        const parsedCd = parseInt(cd, 10);
        if (!isNaN(parsedCd)) {
          savedCooldown = parsedCd;
          setCooldownVal(parsedCd);
        }
      }
    } catch {}

    const detector = new WakePhraseDetector({
      wakePhrase: savedPhrase,
      sensitivity: savedSens,
      cooldownMs: savedCooldown,
      onWakeDetected: (_detectedPhrase, startCapture, opts) => {
        greetRef.current(startCapture, opts);
      },
      onCommandCaptured: (audioBlob) => {
        if (commandAudioRef.current) {
          commandAudioRef.current(audioBlob);
        }
      },
      onCommandText: (text) => {
        commandRef.current(text);
      },
      onStateChange: (s) => setState(s),
      onError: (err) => {
        setProblem(err);
        setState('unavailable');
      }
    });
    detectorRef.current = detector;

    void detector.start();

    return () => {
      detector.stop();
      detectorRef.current = null;
    };
  }, []);

  // Prime Echo Shield Layer 4 whenever JARVIS completes an utterance
  useEffect(() => {
    if (lastAssistantUtterance && detectorRef.current) {
      detectorRef.current.recordAssistantUtterance(lastAssistantUtterance);
    }
  }, [lastAssistantUtterance]);

  // Suspend/resume detector based on speech playback (Echo Prevention Layers 1 & 2)
  useEffect(() => {
    if (!detectorRef.current) return;
    if (paused) {
      detectorRef.current.suspend();
    } else {
      detectorRef.current.resumeWithGrace(1200);
    }
  }, [paused]);

  function updatePhrase(newPhrase: string) {
    const hasLocalDesktopWake = typeof window !== 'undefined' && Boolean((window as any).jarvis?.wakeStart || (window as any).irfan?.wakeStart);
    const clean = hasLocalDesktopWake ? 'Hey Jarvis' : newPhrase.slice(0, 50);
    setPhrase(clean);
    try {
      localStorage.setItem('jarvis_wake_phrase', clean);
      localStorage.setItem('irfan_wake_phrase', clean);
    } catch {}
    detectorRef.current?.setWakePhrase(clean);
    onPhraseChange?.(clean);
  }

  function updateSensitivity(newVal: number) {
    const clamped = Math.min(0.90, Math.max(0.10, newVal));
    setSensitivityVal(clamped);
    try {
      localStorage.setItem('jarvis_wake_sensitivity', clamped.toString());
    } catch {}
    detectorRef.current?.setSensitivity(clamped);
  }

  function updateCooldown(newMs: number) {
    const clamped = Math.min(6000, Math.max(800, newMs));
    setCooldownVal(clamped);
    try {
      localStorage.setItem('jarvis_wake_cooldown', clamped.toString());
    } catch {}
    detectorRef.current?.setCooldown(clamped);
  }

  function toggleMute() {
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    detectorRef.current?.setMuted(nextMute);
  }

  function triggerPushToTalk() {
    if (!detectorRef.current) return;
    detectorRef.current.triggerWakeDetected('');
  }

  function startDetector(customPhrase = phrase, customSens = sensitivityVal, customCd = cooldownVal) {
    detectorRef.current?.stop();
    detectorRef.current = null;
    setProblem('');
    const detector = new WakePhraseDetector({
      wakePhrase: customPhrase,
      sensitivity: customSens,
      cooldownMs: customCd,
      onWakeDetected: (_detectedPhrase, startCapture, opts) => {
        greetRef.current(startCapture, opts);
      },
      onCommandCaptured: (audioBlob) => {
        if (commandAudioRef.current) {
          commandAudioRef.current(audioBlob);
        }
      },
      onCommandText: (text) => {
        commandRef.current(text);
      },
      onStateChange: (s) => setState(s),
      onError: (err) => {
        setProblem(err);
        setState('unavailable');
      }
    });
    detectorRef.current = detector;
    void detector.start();
  }

  async function handleInstallWakeEngine() {
    const bridge = (window as any).jarvis || (window as any).irfan;
    if (!bridge?.wakeInstall || installing) return;
    setInstalling(true);
    setProblem('Installing local "Hey Jarvis" wake engine (setting up Python 3.11 + wake models)... This may take 1-2 minutes.');
    try {
      const res = await bridge.wakeInstall();
      if (res?.success) {
        setProblem('');
        startDetector();
      } else {
        setProblem(res?.error || 'Local Python engine setup did not complete. Web Audio hands-free wake detection is active.');
        startDetector();
      }
    } catch (err: any) {
      setProblem(String(err?.message || err));
      startDetector();
    } finally {
      setInstalling(false);
    }
  }

  function toggleStart() {
    if (detectorRef.current && (state === 'listening' || state === 'capturing' || state === 'suspended')) {
      detectorRef.current.stop();
      detectorRef.current = null;
      setState('disabled');
    } else {
      startDetector();
    }
  }

  return (
    <div className="space-y-2">
      <div
        className={`p-2.5 rounded-lg border transition-all cursor-pointer flex items-center justify-between ${
          state === 'listening'
            ? 'bg-emerald-950/30 border-emerald-500/50 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.15)]'
            : state === 'capturing'
            ? 'bg-orange-950/40 border-orange-500 text-orange-200 animate-pulse shadow-[0_0_15px_rgba(249,115,22,0.3)]'
            : state === 'suspended'
            ? 'bg-cyan-950/20 border-cyan-800 text-cyan-400'
            : state === 'api_unavailable'
            ? 'bg-yellow-950/30 border-yellow-700 text-yellow-300'
            : 'bg-slate-900/40 border-slate-700 text-slate-400'
        }`}
        onClick={toggleStart}
        title="Click to toggle always-listening mode"
      >
        <div className="flex items-center gap-2">
          {state === 'listening' && <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />}
          {state === 'capturing' && <span className="w-2.5 h-2.5 rounded-full bg-orange-400 animate-pulse" />}
          {state === 'suspended' && <span className="w-2.5 h-2.5 rounded-full bg-cyan-500" />}
          {state === 'disabled' && <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />}
          {state === 'api_unavailable' && <span className="w-2.5 h-2.5 rounded-full bg-yellow-500" />}
          <div className="text-left">
            <div className="text-xs font-semibold tracking-wide">
              {isMuted
                ? 'MICROPHONE MUTED (ALT+M)'
                : state === 'listening'
                ? `LOCAL WAKE ENGINE: "HEY JARVIS"`
                : state === 'capturing'
                ? 'RECORDING UNTIL SILENCE (VAD)...'
                : state === 'suspended'
                ? 'HALF-DUPLEX ECHO SHIELD (SPEAKING)'
                : state === 'api_unavailable'
                ? 'WAKE ENGINE UNAVAILABLE'
                : state === 'unavailable'
                ? 'LOCAL WAKE ENGINE ERROR'
                : 'SENSOR MUTED (CLICK TO ARM)'}
            </div>
            <div className="text-[10px] opacity-75">
              {state === 'listening'
                ? `Sens: ${Math.round(sensitivityVal * 100)}% • Cooldown: ${(cooldownVal / 1000).toFixed(1)}s • Push-to-Talk: Alt+M`
                : state === 'capturing'
                ? 'Speaking directive... Silence triggers auto-execute'
                : state === 'api_unavailable'
                ? 'Use Push-to-Talk (Alt+M) or text input instead'
                : state === 'unavailable'
                ? 'Push-to-Talk (Alt+M) ready • Click Install Wake to setup hands-free mode'
                : 'Local openWakeWord detection • Audio stays on this PC' }
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={`text-[10px] px-2 py-0.5 rounded border transition-colors ${
              isMuted
                ? 'bg-rose-950 border-rose-600 text-rose-300'
                : 'bg-cyan-950/60 hover:bg-cyan-900 border-cyan-700/60 text-cyan-300'
            }`}
            onClick={toggleMute}
            title="Mute/Unmute Microphone (Alt+M)"
          >
            {isMuted ? 'Unmute' : 'Mute'}
          </button>
          <button
            type="button"
            className="text-[10px] px-2 py-0.5 rounded bg-amber-950/60 hover:bg-amber-900 border border-amber-700/60 text-amber-300"
            onClick={triggerPushToTalk}
            title="Push-to-Talk Manual Wake"
          >
            PTT
          </button>
          <button
            type="button"
            className="text-[10px] px-2 py-0.5 rounded bg-cyan-950 hover:bg-cyan-900 border border-cyan-700 text-cyan-300"
            onClick={() => setShowConfig(!showConfig)}
          >
            {showConfig ? 'Close' : 'Config'}
          </button>
        </div>
      </div>

      {showConfig && (
        <div className="p-3 border border-cyan-800/80 rounded-lg bg-cyan-950/80 space-y-3 text-xs">
          <div className="flex justify-between items-center">
            <span className="text-cyan-300 font-semibold">Wake-Word Setup</span>
            <span className="text-emerald-300 text-[10px]">Local wake detection</span>
            <span className="text-[11px] text-cyan-400 font-mono">Sensitivity: {Math.round(sensitivityVal * 100)}%</span>
          </div>

          {/* Sensitivity Slider with Presets */}
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-slate-400">Strict (0.10)</span>
              <input
                type="range"
                min="0.10"
                max="0.90"
                step="0.05"
                value={sensitivityVal}
                onChange={(e) => updateSensitivity(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-cyan-950 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
              <span className="text-[10px] text-slate-400">Eager (0.90)</span>
            </div>
            <div className="flex justify-between items-center pt-1">
              <div className="flex gap-1">
                {[
                  {label: 'Strict (35%)', val: 0.35},
                  {label: 'Normal (50%)', val: 0.50},
                  {label: 'High (70%)', val: 0.70}
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className={`px-1.5 py-0.5 rounded text-[10px] border ${
                      Math.abs(sensitivityVal - item.val) < 0.04
                        ? 'bg-cyan-500 text-black font-bold border-cyan-400'
                        : 'bg-cyan-950 text-cyan-300 border-cyan-800'
                    }`}
                    onClick={() => updateSensitivity(item.val)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <span className="text-[10px] text-slate-400">Default: 50%</span>
            </div>
          </div>

          {/* Cooldown Setting */}
          <div className="flex items-center justify-between pt-1 border-t border-cyan-900/60">
            <span className="text-cyan-300 text-[11px]">Activation Cooldown:</span>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min="1000"
                max="5000"
                step="250"
                value={cooldownVal}
                onChange={(e) => updateCooldown(parseInt(e.target.value, 10))}
                className="w-24 h-1.5 bg-cyan-950 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
              <span className="text-[11px] font-mono text-cyan-200">{(cooldownVal / 1000).toFixed(1)}s</span>
            </div>
          </div>

          {/* Wake Phrase Input */}
          <div className="space-y-1 pt-1 border-t border-cyan-900/60">
            <label className="text-[11px] text-cyan-300">Wake Phrase (local model):</label>
            <input
              className="input w-full text-xs py-1"
              value={phrase}
              onChange={(e) => updatePhrase(e.target.value)}
              placeholder="Hey Jarvis (fixed local model)"
            />
            <div className="flex flex-wrap gap-1 text-[10px] pt-1">
              {['Hey Jarvis'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="px-2 py-0.5 rounded bg-cyan-900 hover:bg-cyan-800 text-cyan-200 border border-cyan-700/50"
                  onClick={() => updatePhrase(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {(state === 'api_unavailable' || state === 'unavailable') && (
            <div className="text-yellow-300 text-[10px] bg-yellow-950/40 p-1.5 rounded border border-yellow-800 flex items-center justify-between gap-2">
              <span>
                Local Hey Jarvis engine is not installed yet. Push-to-Talk (Alt+M) and text input remain active.
              </span>
              {typeof window !== 'undefined' && Boolean((window as any).jarvis?.wakeInstall || (window as any).irfan?.wakeInstall) && (
                <button
                  type="button"
                  disabled={installing}
                  onClick={() => void handleInstallWakeEngine()}
                  className="shrink-0 px-2 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-black font-bold"
                >
                  {installing ? 'Installing...' : 'Install Local Wake'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {problem && (
        <div role="status" className="text-xs text-amber-300 bg-amber-950/50 p-2 rounded border border-amber-800 flex items-center justify-between gap-2">
          <span>{problem}</span>
          {state === 'unavailable' &&
            typeof window !== 'undefined' &&
            Boolean((window as any).jarvis?.wakeInstall || (window as any).irfan?.wakeInstall) && (
              <button
                type="button"
                disabled={installing}
                onClick={() => void handleInstallWakeEngine()}
                className="shrink-0 text-[11px] px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-black font-semibold"
              >
                {installing ? 'Installing...' : 'Install Local Wake'}
              </button>
            )}
        </div>
      )}
    </div>
  );
}
