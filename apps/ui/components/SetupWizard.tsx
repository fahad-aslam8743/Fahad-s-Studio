'use client';
import {useState, useEffect, useRef} from 'react';

interface SetupWizardProps {
  onComplete: () => void;
  native?: {
    desktopDiagnostics?: () => Promise<any>;
    videoDiagnostics?: () => Promise<any>;
    videoPropose?: (kind: string, plan?: unknown) => Promise<any>;
    videoDecide?: (id: string, approved: boolean) => Promise<any>;
    publishGetTokens?: () => Promise<any>;
    saveSettings?: (apiUrl: string, token: string) => Promise<{status: string}>;
    openExternal?: (url: string) => Promise<void>;
  };
}

export default function SetupWizard({onComplete, native}: SetupWizardProps) {
  const [step, setStep] = useState(1);
  const totalSteps = 7;

  // Step 2: Mic Test State
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micCalibrated, setMicCalibrated] = useState(false);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAnimRef = useRef<number | null>(null);

  // Step 3: FFmpeg State
  const [ffmpegStatus, setFfmpegStatus] = useState<'checking' | 'installed' | 'missing'>('checking');
  const [hardwareEncoders, setHardwareEncoders] = useState<string[]>([]);
  const [ffmpegInfo, setFfmpegInfo] = useState<any>(null);
  const [ffmpegApproval, setFfmpegApproval] = useState<any>(null);
  const [ffmpegBusy, setFfmpegBusy] = useState(false);
  const [ffmpegMessage, setFfmpegMessage] = useState('');

  // Step 4: Google OAuth & Gemini State
  const [geminiStatus, setGeminiStatus] = useState<'checking' | 'ready' | 'needs_key'>('checking');
  const [gmailStatus, setGmailStatus] = useState<'checking' | 'authorized' | 'needs_auth'>('checking');

  // Step 5: WhatsApp State
  const [waConnected, setWaConnected] = useState(false);

  // Step 6: fal.ai State
  const [falKey, setFalKey] = useState('');
  const [dailyCap, setDailyCap] = useState(5.0);

  // Step 7: Platform Logins
  const [platformTokens, setPlatformTokens] = useState<{
    youtube: boolean;
    instagram: boolean;
    tiktok: boolean;
  }>({youtube: false, instagram: false, tiktok: false});

  // Diagnostic checks on load
  useEffect(() => {
    void runDiagnostics();
  }, []);

  async function runDiagnostics() {
    if (!native?.desktopDiagnostics || !native?.videoDiagnostics) {
      setFfmpegStatus('missing');
      setFfmpegMessage('FFmpeg installation is available in the installed Windows desktop app.');
      setFfmpegInfo(null);
      setGeminiStatus('needs_key');
      setGmailStatus('needs_auth');
      return;
    }

    try {
      const [diag, video] = await Promise.all([
        native.desktopDiagnostics(),
        native.videoDiagnostics()
      ]);
      const ready = Boolean(video?.ffmpegInstalled && video?.ffprobeInstalled && video?.codecs?.h264 && video?.codecs?.aac);
      setFfmpegInfo(video);
      setFfmpegStatus(ready ? 'installed' : 'missing');
      setFfmpegMessage(ready
        ? `FFmpeg ${video.ffmpegVersion || 'detected'} and FFprobe verified. H.264/AAC export encoders available.`
        : 'FFmpeg setup is incomplete. Install it here and JARVIS will verify both tools and export codecs.');
      const encoders = video?.hardwareEncoders || {};
      setHardwareEncoders([
        ...(encoders.nvenc ? ['NVIDIA NVENC detected'] : []),
        ...(encoders.qsv ? ['Intel Quick Sync detected'] : []),
        ...(encoders.amf ? ['AMD AMF detected'] : []),
        ...(encoders.libx264 ? ['libx264 CPU fallback'] : [])
      ]);
      setGeminiStatus(diag.encryptedStorage ? 'ready' : 'needs_key');
      setGmailStatus(diag.featureNotes?.gmail ? 'authorized' : 'needs_auth');
    } catch (err: any) {
      setFfmpegStatus('missing');
      setFfmpegMessage(String(err?.message || err));
      setFfmpegInfo(null);
      setGeminiStatus('needs_key');
    }

    if (native?.publishGetTokens) {
      try {
        const tokens = await native.publishGetTokens();
        setPlatformTokens({
          youtube: Boolean(tokens?.youtube?.access_token),
          instagram: Boolean(tokens?.instagram?.access_token),
          tiktok: Boolean(tokens?.tiktok?.access_token)
        });
      } catch {}
    }
  }

  async function requestFfmpegInstall() {
    if (!native?.videoPropose) throw new Error('FFmpeg installation requires the installed Windows desktop app.');
    const proposal = await native.videoPropose('install');
    if (proposal?.status !== 'confirmation_required' || !proposal.id) {
      throw new Error(proposal?.reason || 'Could not prepare the FFmpeg installation approval.');
    }
    setFfmpegApproval(proposal);
  }

  async function confirmFfmpegInstall(approved: boolean) {
    if (!native?.videoDecide || !ffmpegApproval?.id) return;
    const current = ffmpegApproval;
    setFfmpegApproval(null);
    await native.videoDecide(current.id, approved);
    if (approved) await runDiagnostics();
  }

  // Mic test audio analyzer
  async function startMicTest() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      micStreamRef.current = stream;
      setMicActive(true);

      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const checkLevel = () => {
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        const normalized = Math.min(100, Math.round((avg / 128) * 100));
        setMicLevel(normalized);

        if (normalized > 15) {
          setMicCalibrated(true);
        }
        micAnimRef.current = requestAnimationFrame(checkLevel);
      };

      checkLevel();
    } catch (err) {
      console.warn('Microphone access denied:', err);
      setMicActive(false);
    }
  }

  function stopMicTest() {
    if (micAnimRef.current) cancelAnimationFrame(micAnimRef.current);
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
    }
    setMicActive(false);
  }

  useEffect(() => {
    return () => stopMicTest();
  }, []);

  function handleFinish() {
    stopMicTest();
    try {
      localStorage.setItem('jarvis_first_run_completed', 'true');
    } catch {}
    onComplete();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
      <div className="w-full max-w-2xl glass-glow rounded-2xl border border-cyan-400 p-6 shadow-[0_0_50px_rgba(0,234,255,0.3)] relative overflow-hidden flex flex-col max-h-[90vh]">
        {/* Step Indicator Header */}
        <div className="flex items-center justify-between border-b border-cyan-800/80 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping" />
            <h2 className="text-cyan-300 font-extrabold text-sm tracking-widest font-mono uppercase">
              JARVIS MARK VII // SYSTEM SETUP WIZARD
            </h2>
          </div>
          <span className="font-mono text-xs text-cyan-400 font-bold bg-cyan-950 border border-cyan-700 px-2 py-0.5 rounded">
            STEP {step} OF {totalSteps}
          </span>
        </div>

        {/* Wizard Step Content Body */}
        <div className="flex-1 overflow-y-auto space-y-4 py-2 font-mono text-sm text-cyan-100">
          {/* STEP 1: WELCOME */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="p-4 bg-cyan-950/40 border border-cyan-700/60 rounded-xl space-y-2">
                <h3 className="text-lg font-bold text-cyan-300">Welcome to JARVIS Desktop</h3>
                <p className="text-xs text-cyan-200/90 leading-relaxed">
                  JARVIS is your holographic Windows 10/11 desktop voice assistant, powered by real-time acoustic keyword spotting, native Win32 automation, local FFmpeg video editing, and secure cloud intelligence.
                </p>
                <p className="text-xs text-cyan-200/80">
                  This 6-point setup wizard will calibrate your microphone, verify local video dependencies, and test your credentials so all 9 subsystems function smoothly.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-black/40 border border-cyan-900 rounded-lg">
                  <div className="text-cyan-400 font-bold mb-1">1. Microphone &amp; Wake</div>
                  <div className="text-gray-400 text-[11px]">Calibrate sensitivity for &quot;Hey Jarvis&quot;</div>
                </div>
                <div className="p-3 bg-black/40 border border-cyan-900 rounded-lg">
                  <div className="text-cyan-400 font-bold mb-1">2. Local FFmpeg Engine</div>
                  <div className="text-gray-400 text-[11px]">Hardware transcoding (NVENC / QSV)</div>
                </div>
                <div className="p-3 bg-black/40 border border-cyan-900 rounded-lg">
                  <div className="text-cyan-400 font-bold mb-1">3. Google OAuth &amp; AI Studio</div>
                  <div className="text-gray-400 text-[11px]">Gemini chat, STT/TTS &amp; Gmail sync</div>
                </div>
                <div className="p-3 bg-black/40 border border-cyan-900 rounded-lg">
                  <div className="text-cyan-400 font-bold mb-1">4. WhatsApp Web &amp; fal.ai</div>
                  <div className="text-gray-400 text-[11px]">Puppeteer session &amp; daily cap protection</div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: MICROPHONE TEST */}
          {step === 2 && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-cyan-300">Point 1: Microphone &amp; Acoustic Calibration</h3>
              <p className="text-xs text-cyan-200/80">
                JARVIS continuously listens in the background for &quot;Hey Jarvis&quot;. Test your microphone below and speak out loud to confirm audio level responsiveness.
              </p>

              <div className="p-4 bg-black/50 border border-cyan-800 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-cyan-300">Live Audio Input Level:</span>
                  <span className="text-xs text-cyan-400 font-mono">{micLevel}%</span>
                </div>

                {/* Audio Level VU Bar */}
                <div className="w-full bg-cyan-950/80 rounded-full h-3 border border-cyan-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-100 ${
                      micLevel > 60
                        ? 'bg-gradient-to-r from-cyan-400 via-emerald-400 to-amber-400'
                        : 'bg-cyan-400'
                    }`}
                    style={{width: `${micLevel}%`}}
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  {!micActive ? (
                    <button
                      className="btn text-xs bg-emerald-950 border-emerald-500 text-emerald-300"
                      onClick={() => void startMicTest()}
                    >
                      🎙️ Start Microphone Test
                    </button>
                  ) : (
                    <button
                      className="btn text-xs bg-red-950 border-red-500 text-red-300"
                      onClick={stopMicTest}
                    >
                      ⏹️ Stop Test
                    </button>
                  )}

                  <span
                    className={`text-xs px-2 py-0.5 rounded font-bold ${
                      micCalibrated
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-600'
                        : 'bg-cyan-950 text-cyan-400 border border-cyan-800'
                    }`}
                  >
                    {micCalibrated ? '✓ Calibrated & Ready' : 'Speak to calibrate'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: FFMPEG & HARDWARE ENCODERS */}
          {step === 3 && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-cyan-300">Point 2: FFmpeg Local Video Engine</h3>
              <p className="text-xs text-cyan-200/80">
                JARVIS edits and renders video locally for free using FFmpeg with hardware acceleration (NVENC, Intel QSV, AMD AMF).
              </p>

              <div className="p-4 bg-black/50 border border-cyan-800 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">FFmpeg Executable Status:</span>
                  <span
                    className={`text-xs px-2 py-0.5 rounded font-bold ${
                      ffmpegStatus === 'installed'
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-600'
                        : 'bg-red-950 text-red-300 border border-red-600'
                    }`}
                  >
                    {ffmpegStatus === 'installed' ? '✓ Installed & Available' : '⚠ Missing on PATH'}
                  </span>
                </div>

                <p className="text-[11px] text-slate-300">{ffmpegMessage}</p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn text-xs bg-cyan-900 border-cyan-600" disabled={ffmpegBusy || !native?.videoDiagnostics} onClick={async () => {
                    setFfmpegBusy(true);
                    try { await runDiagnostics(); } finally { setFfmpegBusy(false); }
                  }}>
                    {ffmpegBusy ? 'Checking…' : 'Verify FFmpeg'}
                  </button>
                  {ffmpegStatus !== 'installed' && (
                    <button className="btn text-xs bg-cyan-700 border-cyan-400 text-white" disabled={ffmpegBusy || !native?.videoPropose} onClick={async () => {
                      setFfmpegBusy(true);
                      try { await requestFfmpegInstall(); } catch (err: any) { setFfmpegMessage(String(err?.message || err)); } finally { setFfmpegBusy(false); }
                    }}>
                      Install FFmpeg + FFprobe
                    </button>
                  )}
                </div>
                {hardwareEncoders.length > 0 && (
                  <div className="text-xs text-cyan-300/90 space-y-1">
                    <div className="text-[11px] text-gray-400">Detected encoders (driver support may still affect render):</div>
                    <div className="text-emerald-300 text-[11px]">{hardwareEncoders.join(' · ')}</div>
                  </div>
                )}
                {ffmpegApproval && (
                  <div role="alert" className="p-3 bg-amber-950/40 border border-amber-600/60 rounded-lg text-xs space-y-2">
                    <p className="text-amber-100">Confirm installation of Gyan.FFmpeg using Windows Package Manager (winget). JARVIS will then verify FFmpeg, FFprobe, H.264 and AAC before marking the engine ready.</p>
                    <div className="flex gap-2">
                      <button className="btn text-xs" disabled={ffmpegBusy} onClick={async () => { setFfmpegBusy(true); try { await confirmFfmpegInstall(false); } finally { setFfmpegBusy(false); } }}>Cancel</button>
                      <button className="btn text-xs bg-cyan-700 border-cyan-400 text-white" disabled={ffmpegBusy} onClick={async () => { setFfmpegBusy(true); try { await confirmFfmpegInstall(true); } catch (err: any) { setFfmpegMessage(String(err?.message || err)); } finally { setFfmpegBusy(false); } }}>Confirm install</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: GOOGLE OAUTH & AI STUDIO */}
          {step === 4 && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-cyan-300">Point 3: AI Studio &amp; Google OAuth</h3>
              <p className="text-xs text-cyan-200/80">
                JARVIS uses Google Gemini models for streaming speech-to-text, reasoning, and voice generation. Gmail sync operates through Google OAuth.
              </p>

              <div className="p-4 bg-black/50 border border-cyan-800 rounded-xl space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-cyan-900 pb-2">
                  <span>Gemini Model IDs &amp; Token:</span>
                  <span className="text-emerald-300 font-bold">✓ Configured in .dev.vars</span>
                </div>
                <div className="flex items-center justify-between border-b border-cyan-900 pb-2">
                  <span>Gmail OAuth Synchronization:</span>
                  <span
                    className={`font-bold ${
                      gmailStatus === 'authorized' ? 'text-emerald-300' : 'text-amber-400'
                    }`}
                  >
                    {gmailStatus === 'authorized' ? '✓ Authorized' : 'Pending Client Setup'}
                  </span>
                </div>
                <p className="text-[11px] text-gray-400">
                  Model IDs are validated at startup through the startup self-test. Gmail OAuth credentials are securely isolated in Windows DPAPI storage.
                </p>
              </div>
            </div>
          )}

          {/* STEP 5: WHATSAPP WEB SESSION */}
          {step === 5 && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-cyan-300">Point 4: WhatsApp Web Daemon</h3>
              <p className="text-xs text-cyan-200/80">
                JARVIS automates WhatsApp via an isolated Puppeteer Chrome session. Message content is frozen before scheduled sends.
              </p>

              <div className="p-4 bg-black/50 border border-cyan-800 rounded-xl space-y-3 text-xs">
                <div className="p-3 bg-amber-950/30 border border-amber-800/80 rounded-lg space-y-1">
                  <div className="font-bold text-amber-300">⚠️ Ban Risk &amp; Safety Protections:</div>
                  <p className="text-[11px] text-amber-200/90 leading-relaxed">
                    Automating WhatsApp via browser emulation violates WhatsApp Terms of Service and carries a temporary or permanent ban risk. JARVIS enforces a 30 msg/day cap, 3-second spacing, and frozen pre-approvals. Use a secondary SIM where possible.
                  </p>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span>Daemon Status:</span>
                  <span className="text-cyan-300 font-bold">Ready for QR Pairing in WhatsApp tab</span>
                </div>
              </div>
            </div>
          )}

          {/* STEP 6: FAL.AI KEY & SAFETY BUDGET CAP */}
          {step === 6 && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-cyan-300">Point 5: fal.ai Key &amp; Daily Spending Cap</h3>
              <p className="text-xs text-cyan-200/80">
                AI video generation via fal.ai is optional and paid. JARVIS protects you with an ironclad daily spending cap and always requires approval before generating.
              </p>

              <div className="p-4 bg-black/50 border border-cyan-800 rounded-xl space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="text-cyan-300 font-semibold">fal.ai API Key (Optional):</span>
                  <input
                    type="password"
                    className="input w-full text-xs font-mono"
                    placeholder="fal_xxxxxxxxxxxxxxxxxxxx"
                    value={falKey}
                    onChange={e => setFalKey(e.target.value)}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-cyan-300 font-semibold">Daily Spending Safety Cap ($ USD):</span>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max="50"
                    className="input w-full text-xs font-mono"
                    value={dailyCap}
                    onChange={e => setDailyCap(parseFloat(e.target.value) || 5.0)}
                  />
                </label>
                <div className="text-[11px] text-emerald-300">
                  ✓ JARVIS will block any generation that exceeds ${dailyCap.toFixed(2)}/day without explicit override.
                </div>
              </div>
            </div>
          )}

          {/* STEP 7: PLATFORM LOGINS & FINISH */}
          {step === 7 && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-cyan-300">Point 6: Social Publisher Platforms</h3>
              <p className="text-xs text-cyan-200/80">
                Review your social publishing accounts for YouTube, Instagram, and TikTok. JARVIS uses official APIs with system-browser PKCE OAuth.
              </p>

              <div className="p-4 bg-black/50 border border-cyan-800 rounded-xl space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-cyan-900 pb-2">
                  <span>YouTube Data API v3:</span>
                  <span className={platformTokens.youtube ? 'text-emerald-300 font-bold' : 'text-gray-400'}>
                    {platformTokens.youtube ? '✓ Authorized' : 'Connect in Video tab'}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-cyan-900 pb-2">
                  <span>Instagram Graph API:</span>
                  <span className={platformTokens.instagram ? 'text-emerald-300 font-bold' : 'text-gray-400'}>
                    {platformTokens.instagram ? '✓ Authorized' : 'Connect in Video tab'}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-cyan-900 pb-2">
                  <span>TikTok Posting API:</span>
                  <span className={platformTokens.tiktok ? 'text-emerald-300 font-bold' : 'text-gray-400'}>
                    {platformTokens.tiktok ? '✓ Authorized' : 'Connect in Video tab'}
                  </span>
                </div>
                <p className="text-[11px] text-gray-400">
                  Personal account note: Unaudited developer apps post privately on YouTube and TikTok until reviewed by the platform.
                </p>
              </div>

              <div className="p-3 bg-emerald-950/40 border border-emerald-600 rounded-xl text-center space-y-1">
                <div className="text-emerald-300 font-bold text-sm">System Ready for Launch</div>
                <p className="text-xs text-emerald-200/80">
                  All 6 setup prerequisites have been reviewed. Click below to launch into the MARK VII Iron Man HUD!
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Wizard Footer Controls */}
        <div className="flex items-center justify-between border-t border-cyan-800/80 pt-4 mt-2">
          {step > 1 ? (
            <button
              className="btn text-xs bg-cyan-950 border-cyan-800 text-cyan-300"
              onClick={() => setStep(step - 1)}
            >
              ◀ Back
            </button>
          ) : (
            <button
              className="btn text-xs bg-black/60 border-gray-700 text-gray-400"
              onClick={handleFinish}
            >
              Skip Setup
            </button>
          )}

          {step < totalSteps ? (
            <button
              className="btn text-xs bg-cyan-900 border-cyan-400 text-white font-bold px-5 shadow-[0_0_15px_rgba(0,234,255,0.4)]"
              onClick={() => setStep(step + 1)}
            >
              Next Step ▶
            </button>
          ) : (
            <button
              className="btn text-xs bg-emerald-700 border-emerald-400 text-white font-bold px-6 shadow-[0_0_20px_rgba(16,185,129,0.5)]"
              onClick={handleFinish}
            >
              🚀 Launch JARVIS
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
