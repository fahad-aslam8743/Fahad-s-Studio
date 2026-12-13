'use client';
import {useEffect, useState} from 'react';
import {nextLocalOccurrence} from '../lib/schedule-time';

type Req = (url: string, options?: RequestInit) => Promise<any>;
type Native = {
  videoPropose: (kind: string, plan?: unknown) => Promise<any>;
  videoDecide: (id: string, approved: boolean) => Promise<any>;
  videoProbe?: (filePath: string) => Promise<any>;
  videoProxy?: (inputPath: string, outputPath: string, targetHeight?: number) => Promise<any>;
  videoDiagnostics?: () => Promise<any>;
  videoHardwareEncoders?: () => Promise<any>;
  videoHonestLimitations?: () => Promise<any>;
  videoAutoDraft?: (options: unknown) => Promise<any>;
  videoRenderPreview?: (timeline: unknown) => Promise<any>;
  videoRenderTimeline?: (timeline: unknown) => Promise<any>;
  videoProject?: (action: string, payload?: unknown) => Promise<any>;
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
  onVideoProgress?: (listener: (detail: any) => void) => () => void;
};

async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(16).padStart(64, '0');
}

export default function VideoPanel({
  request,
  engine,
  setEngine,
  native
}: {
  request: Req;
  engine: 'local' | 'fal';
  setEngine: (x: 'local' | 'fal') => void;
  native?: Native;
}) {
  // Navigation: Editor vs Social Publisher
  const [activeTab, setActiveTab] = useState<'editor' | 'publisher'>('editor');

  // Common & fal.ai States
  const [idea, setIdea] = useState('A sports car drifting through neon-lit night city streets');
  const [originalPrompt, setOriginalPrompt] = useState('');
  const [prompt, setPrompt] = useState('');
  const [negative, setNegative] = useState('');
  const [director, setDirector] = useState<any>(null);
  const [kind, setKind] = useState<'text' | 'image'>('text');
  const [image, setImage] = useState('');
  const [duration, setDuration] = useState(5);
  const [resolution, setResolution] = useState('720p');
  const [aspect, setAspect] = useState('16:9');
  const [paid, setPaid] = useState<any>(null);
  const [job, setJob] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);

  // Local FFmpeg & Auto-Draft States
  const [hwEncoder, setHwEncoder] = useState<string>('Detecting...');
  const [showLimitations, setShowLimitations] = useState(false);
  const [projectName, setProjectName] = useState('Project Alpha');
  const [currentVersion, setCurrentVersion] = useState(1);
  const [rawFootagePath, setRawFootagePath] = useState('C:\\Users\\Public\\Videos\\raw_take1.mp4');
  const [bgMusicPath, setBgMusicPath] = useState('C:\\Users\\Public\\Videos\\ambient_beat.mp3');
  const [titleText, setTitleText] = useState('JARVIS AUTONOMOUS PRODUCTION');
  const [removeSilence, setRemoveSilence] = useState(true);
  const [enableDucking, setEnableDucking] = useState(true);
  const [enableLoudnorm, setEnableLoudnorm] = useState(true);
  const [localAspect, setLocalAspect] = useState<'16:9' | '9:16' | '1:1' | '4:5'>('16:9');
  const [renderedPreviewUrl, setRenderedPreviewUrl] = useState<string | null>(null);

  // Timeline JSON State
  const [timelineJson, setTimelineJson] = useState(
    JSON.stringify(
      {
        id: 'timeline-initial',
        name: 'Auto-Draft Reel',
        aspectRatio: '16:9',
        resolution: {width: 1920, height: 1080},
        fps: 30,
        clips: [
          {
            id: 'clip-1',
            source: 'C:\\Users\\Public\\Videos\\raw_take1.mp4',
            inPoint: 1.2,
            outPoint: 6.8,
            speed: 1.0,
            volume: 1.0,
            filter: 'cinematic',
            transition: 'fade',
            transitionDuration: 0.5
          }
        ],
        audioTracks: [
          {
            id: 'music-1',
            source: 'C:\\Users\\Public\\Videos\\ambient_beat.mp3',
            type: 'music',
            volume: 0.25,
            ducking: true,
            offset: 0
          }
        ],
        textOverlays: [
          {
            id: 'text-1',
            text: 'JARVIS AUTONOMOUS PRODUCTION',
            type: 'lower_third',
            startTime: 0.5,
            endTime: 5.0,
            fontSize: 44,
            color: 'white',
            boxColor: 'black@0.6',
            position: 'lower_third'
          }
        ],
        loudnorm: true,
        exportPreset: 'youtube',
        output: 'C:\\Users\\Public\\Videos\\final_edit.mp4'
      },
      null,
      2
    )
  );

  const [localPlan, setLocalPlan] = useState(
    JSON.stringify(
      {
        input: 'C:\\Users\\Public\\Videos\\raw_take1.mp4',
        output: 'C:\\Users\\Public\\Videos\\final_edit.mp4',
        steps: [
          {type: 'aspect', ratio: '16:9'},
          {type: 'filter', preset: 'cinematic'},
          {type: 'normalize'}
        ]
      },
      null,
      2
    )
  );

  const [local, setLocal] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [localProgress, setLocalProgress] = useState<any>(null);
  const [ffmpegDiagnostics, setFfmpegDiagnostics] = useState<any>(null);
  const [ffmpegApproval, setFfmpegApproval] = useState<any>(null);

  // ── Social Publishing & Scheduled Queue States ──────────────────────────────
  const [showPubReqs, setShowPubReqs] = useState(false);
  const [pubConnected, setPubConnected] = useState<{
    youtube?: {connected: boolean; expiresAt?: number};
    instagram?: {connected: boolean; igUserId?: string; expiresAt?: number};
    tiktok?: {connected: boolean; expiresAt?: number};
  }>({});
  const [pubSettings, setPubSettings] = useState<{
    reviewBeforePublish: {youtube: boolean; instagram: boolean; tiktok: boolean};
    fullyAutomatic: {youtube: boolean; instagram: boolean; tiktok: boolean};
  }>({
    reviewBeforePublish: {youtube: true, instagram: true, tiktok: true},
    fullyAutomatic: {youtube: false, instagram: false, tiktok: false}
  });
  const [pubQueue, setPubQueue] = useState<any[]>([]);
  const [pubAppConfigStatus, setPubAppConfigStatus] = useState<any>({});
  const [pubAppConfig, setPubAppConfig] = useState({
    youtube: {clientId: '', clientSecret: ''},
    instagram: {clientId: '', clientSecret: ''},
    tiktok: {clientId: '', clientSecret: ''}
  });
  const [pubConnecting, setPubConnecting] = useState<string | null>(null);
  const [pubVideoPath, setPubVideoPath] = useState('C:\\Users\\Public\\Videos\\final_edit.mp4');
  const [pubPlatform, setPubPlatform] = useState<'youtube' | 'instagram' | 'tiktok'>('youtube');
  const [pubBrief, setPubBrief] = useState('High-performance autonomous Iron Man HUD engineering update');
  const [pubLanguage, setPubLanguage] = useState<'en' | 'ur' | 'roman_ur'>('en');
  const [pubTitle, setPubTitle] = useState('JARVIS Mark 7 - System Capabilities Demonstration');
  const [pubDescription, setPubDescription] = useState('Autonomous desktop executive assistant demonstrating real-time system monitoring and voice synthesis.');
  const [pubHashtags, setPubHashtags] = useState('#JARVIS #IronMan #DesktopAI #Autonomous #Tech');
  const [pubPrivacy, setPubPrivacy] = useState<'private' | 'unlisted' | 'public' | 'self_only'>('private');
  const [pubIsAigc, setPubIsAigc] = useState(true);
  const [pubScheduleTime, setPubScheduleTime] = useState('20:00');
  const [pubSuccessMsg, setPubSuccessMsg] = useState('');

  // Frozen Approval Card State
  const [approvalDraft, setApprovalDraft] = useState<{
    platform: 'youtube' | 'instagram' | 'tiktok';
    videoPath: string;
    title: string;
    description: string;
    hashtags: string;
    isAigc: boolean;
    privacy: string;
    scheduledTime: string;
    contentHash: string;
  } | null>(null);

  // Listen to local FFmpeg progress events via IPC
  useEffect(() => native?.onVideoProgress?.(setLocalProgress), [native]);

  // Read the real local FFmpeg/FFprobe installation and actual encoder list.
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!native?.videoDiagnostics) {
        if (active) {
          setFfmpegDiagnostics(null);
          setHwEncoder('Available in the installed Windows app');
        }
        return;
      }
      try {
        const info = await native.videoDiagnostics();
        if (!active) return;
        setFfmpegDiagnostics(info);
        const selected = info?.hardwareEncoders?.selectedEncoder;
        setHwEncoder(selected
          ? `${String(selected).toUpperCase()} (detected; render fallback enabled)`
          : info?.ffmpegInstalled ? 'libx264 CPU fallback' : 'FFmpeg not installed');
      } catch (err: any) {
        if (active) {
          setFfmpegDiagnostics(null);
          setHwEncoder('Diagnostics unavailable');
          setError('FFmpeg diagnostics: ' + String(err?.message || err));
        }
      }
    };
    void load();
    return () => { active = false; };
  }, [native]);

  // Load publisher tokens, settings, and queue
  async function refreshPublisherData() {
    if (!native) return;
    try {
      if (native.publishGetTokens) {
        const tokens = await native.publishGetTokens();
        if (tokens) setPubConnected(tokens);
      }
      if (native.publishGetSettings) {
        const settings = await native.publishGetSettings();
        if (settings) setPubSettings(settings);
      }
      if (native.publishListQueue) {
        const q = await native.publishListQueue();
        if (Array.isArray(q)) setPubQueue(q);
      }
      if (native.publishGetAppConfigStatus) {
        const configStatus = await native.publishGetAppConfigStatus();
        if (configStatus) setPubAppConfigStatus(configStatus);
      }
    } catch (e: any) {
      console.warn('Publisher data load notice:', e?.message || e);
    }
  }

  useEffect(() => {
    if (activeTab === 'publisher') {
      void refreshPublisherData();
      const timer = setInterval(() => void refreshPublisherData(), 5000);
      return () => clearInterval(timer);
    }
  }, [activeTab, native]);

  // fal.ai polling loop
  useEffect(() => {
    if (!job?.id) return;
    let active = true;
    const tick = async () => {
      try {
        const data = await request('/video/status?id=' + encodeURIComponent(job.id));
        if (active) setStatus(data);
      } catch (err) {
        if (active) setError('Video polling: ' + String(err));
      }
    };
    void tick();
    const interval = setInterval(() => {
      if (!status || !['completed', 'failed', 'cancelled', 'budget_rejected'].includes(String(status.status).toLowerCase())) {
        void tick();
      }
    }, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [job?.id, status?.status]);

  async function tryIt(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function refreshFfmpegDiagnostics() {
    if (!native?.videoDiagnostics) {
      throw new Error('FFmpeg install and verification require the installed Windows desktop app.');
    }
    const info = await native.videoDiagnostics();
    setFfmpegDiagnostics(info);
    const selected = info?.hardwareEncoders?.selectedEncoder;
    setHwEncoder(selected
      ? `${String(selected).toUpperCase()} (detected; CPU fallback enabled)`
      : info?.ffmpegInstalled ? 'libx264 CPU fallback' : 'FFmpeg not installed');
    return info;
  }

  async function requestFfmpegInstall() {
    if (!native?.videoPropose) throw new Error('Open Video Studio in the installed Windows app to install FFmpeg.');
    const proposal = await native.videoPropose('install');
    if (proposal?.status !== 'confirmation_required' || !proposal.id) {
      throw new Error(proposal?.reason || 'JARVIS could not prepare the FFmpeg installation approval.');
    }
    setFfmpegApproval(proposal);
  }

  async function confirmFfmpegInstall(approved: boolean) {
    if (!ffmpegApproval?.id || !native?.videoDecide) return;
    const approval = ffmpegApproval;
    setFfmpegApproval(null);
    const result = await native.videoDecide(approval.id, approved);
    if (!approved) {
      setFfmpegDiagnostics(null);
      return;
    }
    const info = await refreshFfmpegDiagnostics();
    if (!info?.ffmpegInstalled || !info?.ffprobeInstalled || !info?.codecs?.h264 || !info?.codecs?.aac) {
      throw new Error(result?.result?.error || 'Installation ran, but FFmpeg/FFprobe verification did not pass. Reopen JARVIS and press Verify again.');
    }
  }

  // ── Prompt Director: Expand Idea ───────────────────────────────────────────
  async function buildDirector() {
    setOriginalPrompt(idea);
    const data = await request('/video/director', {method: 'POST', body: JSON.stringify({idea, aspectRatio: aspect})});
    const b = data.brief;
    setDirector(b);
    setPrompt(data.rewrittenPrompt || [b.subject, b.action, b.shotType, b.lens, b.cameraMovement, b.lighting, b.colorGrade, b.mood, b.styleReferences].filter(Boolean).join('. '));
    setNegative(data.negativePrompt || b.negativePrompt || '');
    setDuration([5, 10, 15].includes(Number(b.duration)) ? Number(b.duration) : 5);
  }

  // ── fal.ai Workflow ────────────────────────────────────────────────────────
  async function preparePaid() {
    setPaid(await request('/video/prepare', {
      method: 'POST',
      body: JSON.stringify({kind, prompt, negativePrompt: negative, imageUrl: image, duration, resolution, aspectRatio: aspect})
    }));
  }

  async function approvePaid(approved: boolean) {
    const id = paid.id;
    setPaid(null);
    setJob(await request('/video/confirm', {method: 'POST', body: JSON.stringify({id, approved})}));
  }

  async function refreshPaid() {
    setStatus(await request('/video/status?id=' + encodeURIComponent(job.id)));
  }

  // ── Auto-Draft Generation ──────────────────────────────────────────────────
  async function generateAutoDraft() {
    if (!native?.videoAutoDraft) {
      const draft = {
        id: 'draft-' + Date.now(),
        name: projectName,
        aspectRatio: localAspect,
        resolution: localAspect === '16:9' ? {width: 1920, height: 1080} : localAspect === '9:16' ? {width: 1080, height: 1920} : {width: 1080, height: 1080},
        fps: 30,
        clips: [
          {
            id: 'clip-1',
            source: rawFootagePath,
            inPoint: 1.0,
            outPoint: 7.5,
            speed: 1.0,
            volume: 1.0,
            filter: 'cinematic',
            transition: 'fade',
            transitionDuration: 0.5
          }
        ],
        audioTracks: bgMusicPath ? [{id: 'music-1', source: bgMusicPath, type: 'music', volume: 0.25, ducking: enableDucking, offset: 0}] : [],
        textOverlays: titleText ? [{id: 'txt-1', text: titleText, type: 'lower_third', startTime: 0.5, endTime: 5.0, fontSize: 44, color: 'white', boxColor: 'black@0.6', position: 'lower_third'}] : [],
        loudnorm: enableLoudnorm,
        exportPreset: localAspect === '9:16' ? 'reels' : 'youtube',
        output: 'C:\\Users\\Public\\Videos\\autodraft_output.mp4'
      };
      setTimelineJson(JSON.stringify(draft, null, 2));
      return;
    }

    const draft = await native.videoAutoDraft({
      name: projectName,
      sourceFiles: [rawFootagePath],
      aspectRatio: localAspect,
      musicFile: bgMusicPath || undefined,
      musicVolume: 0.25,
      enableDucking,
      enableLoudnorm,
      titleText: titleText || undefined,
      removeSilence,
      output: 'C:\\Users\\Public\\Videos\\autodraft_output.mp4'
    });

    setTimelineJson(JSON.stringify(draft, null, 2));
    setCurrentVersion(v => v + 1);
  }

  // ── Incremental Project Actions ────────────────────────────────────────────
  async function handleMakeShorter() {
    try {
      const parsed = JSON.parse(timelineJson);
      parsed.clips = parsed.clips.map((c: any) => ({
        ...c,
        outPoint: Math.max(c.inPoint + 0.5, Math.round((c.inPoint + (c.outPoint - c.inPoint) * 0.75) * 100) / 100)
      }));
      setTimelineJson(JSON.stringify(parsed, null, 2));
      setCurrentVersion(v => v + 1);
    } catch (e: any) {
      setError('Cannot parse timeline JSON: ' + e?.message);
    }
  }

  async function handleMakePunchier() {
    try {
      const parsed = JSON.parse(timelineJson);
      parsed.clips = parsed.clips.map((c: any) => ({
        ...c,
        speed: Math.min(2.0, Math.round(c.speed * 1.25 * 100) / 100),
        outPoint: Math.max(c.inPoint + 0.8, Math.round((c.inPoint + (c.outPoint - c.inPoint) * 0.7) * 100) / 100),
        transition: 'fade',
        transitionDuration: 0.25
      }));
      setTimelineJson(JSON.stringify(parsed, null, 2));
      setCurrentVersion(v => v + 1);
    } catch (e: any) {
      setError('Cannot parse timeline JSON: ' + e?.message);
    }
  }

  async function handleSwitchAspect(newAspect: '16:9' | '9:16' | '1:1' | '4:5') {
    setLocalAspect(newAspect);
    try {
      const parsed = JSON.parse(timelineJson);
      parsed.aspectRatio = newAspect;
      parsed.resolution = newAspect === '16:9' ? {width: 1920, height: 1080} : newAspect === '9:16' ? {width: 1080, height: 1920} : {width: 1080, height: 1080};
      setTimelineJson(JSON.stringify(parsed, null, 2));
      setCurrentVersion(v => v + 1);
    } catch (e: any) {
      setError('Cannot parse timeline JSON: ' + e?.message);
    }
  }

  // ── Two-Tier Rendering ─────────────────────────────────────────────────────
  async function handleRenderPreview() {
    const parsed = JSON.parse(timelineJson);
    if (native?.videoRenderPreview) {
      const res = await native.videoRenderPreview(parsed);
      const out = res?.previewPath || parsed.output;
      setRenderedPreviewUrl(out);
      setPubVideoPath(out);
    } else {
      setRenderedPreviewUrl(parsed.output);
      setPubVideoPath(parsed.output);
    }
  }

  async function handleRenderFinal() {
    const parsed = JSON.parse(timelineJson);
    if (native?.videoRenderTimeline) {
      const res = await native.videoRenderTimeline(parsed);
      const out = res?.output || parsed.output;
      setRenderedPreviewUrl(out);
      setPubVideoPath(out);
    } else {
      const res = await native?.videoPropose('render', JSON.parse(localPlan));
      setLocal(res);
    }
  }

  async function approveLocalLegacy(approved: boolean) {
    const id = local.id;
    setLocal(null);
    setStatus(await native!.videoDecide(id, approved));
  }

  // ── Social Publisher Handlers ──────────────────────────────────────────────
  async function handleGeneratePlatformMetadata() {
    setError('');
    try {
      if (native?.publishGenerateMetadata) {
        const meta = await native.publishGenerateMetadata({topic: pubBrief}, pubPlatform, pubLanguage);
        if (meta) {
          setPubTitle(meta.title || pubTitle);
          setPubDescription(meta.description || pubDescription);
          setPubHashtags(Array.isArray(meta.hashtags) ? meta.hashtags.join(' ') : pubHashtags);
          if (meta.privacy) setPubPrivacy(meta.privacy);
          return;
        }
      }
      // UI Fallback metadata generator
      const tagStr = pubPlatform === 'youtube' ? '#JARVIS #Tech #IronMan' : pubPlatform === 'instagram' ? '#reels #ai #jarvis #coding' : '#fyp #tech #ai #jarvis';
      setPubTitle(`JARVIS Mark 7: ${pubBrief.slice(0, 50)}`);
      setPubDescription(`${pubBrief}\n\nRendered autonomously by JARVIS Video Engine.`);
      setPubHashtags(tagStr);
    } catch (e: any) {
      setError('Metadata generation error: ' + (e?.message || e));
    }
  }

  async function handleSavePlatformConfig(platform: 'youtube' | 'instagram' | 'tiktok') {
    setError('');
    try {
      if (!native?.publishSaveAppConfig) throw new Error('Desktop publishing bridge is unavailable');
      const config = pubAppConfig[platform];
      const result = await native.publishSaveAppConfig(platform, config);
      if (result?.status) setPubAppConfigStatus(result.status);
      setPubSuccessMsg(`${platform.toUpperCase()} developer app credentials encrypted and saved on this PC.`);
    } catch (e: any) {
      setError(`Could not save ${platform} app credentials: ${e?.message || e}`);
    }
  }

  async function handleConnectPlatform(platform: 'youtube' | 'instagram' | 'tiktok') {
    setError('');
    setPubConnecting(platform);
    try {
      if (!native?.publishConnect) throw new Error('Desktop OAuth bridge is unavailable');
      await native.publishConnect(platform);
      await refreshPublisherData();
      setPubSuccessMsg(`${platform.toUpperCase()} account connected. Its OAuth tokens are encrypted in Windows secure storage.`);
    } catch (e: any) {
      setError(`${platform.toUpperCase()} connection failed: ${e?.message || e}`);
    } finally {
      setPubConnecting(null);
    }
  }

  async function handleUpdateSetting(platform: 'youtube' | 'instagram' | 'tiktok', mode: 'review' | 'auto', val: boolean) {
    const updated = {
      reviewBeforePublish: {...pubSettings.reviewBeforePublish},
      fullyAutomatic: {...pubSettings.fullyAutomatic}
    };
    if (mode === 'review') {
      updated.reviewBeforePublish[platform] = val;
      if (val) updated.fullyAutomatic[platform] = false;
    } else {
      updated.fullyAutomatic[platform] = val;
      if (val) updated.reviewBeforePublish[platform] = false;
    }
    setPubSettings(updated);
    if (native?.publishSaveSettings) {
      await native.publishSaveSettings(updated);
    }
  }

  async function handlePrepareApproval() {
    setError('');
    setPubSuccessMsg('');
    const rawContent = `publish:${pubPlatform.toLowerCase()}:${pubVideoPath}:${pubTitle}`;
    const hash = await computeSha256Hex(rawContent);

    setApprovalDraft({
      platform: pubPlatform,
      videoPath: pubVideoPath,
      title: pubTitle,
      description: pubDescription,
      hashtags: pubHashtags,
      isAigc: pubIsAigc,
      privacy: pubPrivacy,
      scheduledTime: pubScheduleTime,
      contentHash: hash
    });
  }

  async function handleConfirmAndSchedule() {
    if (!approvalDraft) return;
    setBusy(true);
    setError('');
    try {
      // 1. Verify content has not been tampered with since preview
      const currentRaw = `publish:${approvalDraft.platform.toLowerCase()}:${approvalDraft.videoPath}:${approvalDraft.title}`;
      const currentHash = await computeSha256Hex(currentRaw);
      if (currentHash !== approvalDraft.contentHash) {
        throw new Error('Approval invalidated: Content or target path was modified after preview generation.');
      }

      // 2. Schedule via Cloudflare Worker task endpoint
      const tags = approvalDraft.hashtags.split(/[\s,]+/).filter(t => t.startsWith('#')).map(t => t.replace('#', ''));
      const nextRunAt = nextLocalOccurrence(approvalDraft.scheduledTime);
      const scheduleRes = await request('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: `Publish to ${approvalDraft.platform.toUpperCase()}: ${approvalDraft.title}`,
          schedule_type: 'once',
          schedule_value: approvalDraft.scheduledTime || '08:00',
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          next_run_at: nextRunAt,
          action_type: 'publish',
          execution_target: 'pc',
          action_config: {
            platform: approvalDraft.platform,
            video_file: approvalDraft.videoPath,
            title: approvalDraft.title,
            description: approvalDraft.description,
            tags,
            hashtags: approvalDraft.hashtags.split(/[\s,]+/).filter(Boolean),
            language: pubLanguage,
            privacy: approvalDraft.privacy,
            is_aigc: approvalDraft.isAigc,
            pre_approved: true,
            content_hash: approvalDraft.contentHash
          }
        })
      });

      setPubSuccessMsg(`Successfully queued & approved task for ${approvalDraft.platform.toUpperCase()} at ${approvalDraft.scheduledTime}! Task ID: ${scheduleRes?.id || 'OK'}`);
      setApprovalDraft(null);
      void refreshPublisherData();
    } catch (e: any) {
      setError('Publication schedule error: ' + (e?.message || e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass rounded-xl p-5 space-y-5">
      {/* ── Studio Header & Primary Sub-Navigation ── */}
      <div className="flex flex-wrap justify-between items-center border-b border-cyan-800/40 pb-3 gap-3">
        <div>
          <h2 className="text-cyan-300 text-xl font-bold tracking-wider">JARVIS MULTIMEDIA & BROADCAST STUDIO</h2>
          <p className="text-xs text-gray-400">
            ACTIVE MODE: <strong className={activeTab === 'editor' ? 'text-cyan-400' : 'text-emerald-400'}>
              {activeTab === 'editor' ? `PRODUCTION & EDITING (${engine === 'local' ? 'FREE LOCAL FFMPEG' : 'PAID FAL AI'})` : 'SOCIAL BROADCAST & SCHEDULED QUEUE'}
            </strong>
          </p>
        </div>
        <div className="flex gap-2">
          <button
            className={`btn px-3 py-1 text-xs font-semibold ${activeTab === 'editor' ? 'bg-cyan-600 border-cyan-400 text-white' : 'bg-black/40 text-cyan-300 border-cyan-800'}`}
            onClick={() => setActiveTab('editor')}
          >
            🎬 Video Studio & Editor
          </button>
          <button
            className={`btn px-3 py-1 text-xs font-semibold ${activeTab === 'publisher' ? 'bg-emerald-600 border-emerald-400 text-white' : 'bg-black/40 text-emerald-300 border-emerald-800'}`}
            onClick={() => {
              setActiveTab('publisher');
              void refreshPublisherData();
            }}
          >
            🌐 Social Publisher & Queue
          </button>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* SUB-VIEW 1: VIDEO STUDIO & EDITOR (Existing Engine + Auto-Draft)      */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'editor' && (
        <div className="space-y-5">
          {/* Engine Selector */}
          <div className="flex justify-between items-center bg-black/40 p-3 rounded border border-cyan-800/50">
            <div>
              <span className="text-xs text-gray-300 font-semibold">Engine Router: </span>
              <span className={engine === 'local' ? 'text-green-400 text-xs font-bold' : 'text-amber-400 text-xs font-bold'}>
                {engine === 'local' ? 'FREE LOCAL FFmpeg · Uses your PC resources' : 'OPTIONAL PAID FAL.AI GENERATION'}
              </span>
            </div>
            <div className="flex gap-2">
              <button
                className={`btn px-3 py-1 text-xs ${engine === 'local' ? 'bg-cyan-700 text-white border-cyan-400' : 'opacity-70'}`}
                onClick={() => setEngine('local')}
              >
                Free Local FFmpeg
              </button>
              <button
                className={`btn px-3 py-1 text-xs ${engine === 'fal' ? 'bg-amber-700 text-white border-amber-400' : 'opacity-70'}`}
                onClick={() => setEngine('fal')}
              >
                Paid fal.ai
              </button>
            </div>
          </div>

          <section className="rounded-xl border border-cyan-700/50 bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="text-[11px] uppercase tracking-[0.2em] text-cyan-400 font-semibold">Local render engine</div>
              <div className="text-sm text-white font-semibold">
                {ffmpegDiagnostics?.ffmpegInstalled && ffmpegDiagnostics?.ffprobeInstalled && ffmpegDiagnostics?.codecs?.h264 && ffmpegDiagnostics?.codecs?.aac
                  ? `Ready · FFmpeg ${ffmpegDiagnostics.ffmpegVersion || 'version detected'}`
                  : native?.videoDiagnostics ? 'FFmpeg setup required' : 'Available in Windows desktop app'}
              </div>
              <div className="text-[11px] text-slate-400">
                {ffmpegDiagnostics
                  ? `FFmpeg ${ffmpegDiagnostics.ffmpegInstalled ? 'OK' : 'missing'} · FFprobe ${ffmpegDiagnostics.ffprobeInstalled ? 'OK' : 'missing'} · H.264 ${ffmpegDiagnostics.codecs?.h264 ? 'OK' : 'missing'} · AAC ${ffmpegDiagnostics.codecs?.aac ? 'OK' : 'missing'}`
                  : 'Checks FFmpeg, FFprobe and export codecs before the first render.'}
              </div>
              <div className="text-[11px] text-cyan-200/80">Encoder: {hwEncoder}</div>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" className="btn min-h-9 px-3 text-xs" disabled={!native?.videoDiagnostics || busy} onClick={() => void tryIt(async () => { await refreshFfmpegDiagnostics(); })}>
                Verify
              </button>
              {(!ffmpegDiagnostics?.ffmpegInstalled || !ffmpegDiagnostics?.ffprobeInstalled || !ffmpegDiagnostics?.codecs?.h264 || !ffmpegDiagnostics?.codecs?.aac) && (
                <button type="button" className="btn min-h-9 px-3 text-xs border-cyan-400 text-cyan-100" disabled={!native?.videoPropose || busy} onClick={() => void tryIt(requestFfmpegInstall)}>
                  Install FFmpeg
                </button>
              )}
            </div>
            {ffmpegApproval && (
              <div role="alert" className="w-full rounded-lg border border-amber-500/50 bg-amber-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-amber-100">
                  <strong>Confirm local installation.</strong> JARVIS will use Windows Package Manager (winget) to install Gyan.FFmpeg, then verify FFmpeg, FFprobe, H.264 and AAC. No administrator rights are requested by JARVIS unless Windows itself requires them.
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn px-3 py-1.5 text-xs border-amber-400 text-amber-100" disabled={busy} onClick={() => void tryIt(async () => confirmFfmpegInstall(false))}>Cancel</button>
                  <button type="button" className="btn px-3 py-1.5 text-xs bg-cyan-700 border-cyan-400 text-white" disabled={busy} onClick={() => void tryIt(async () => confirmFfmpegInstall(true))}>Confirm install</button>
                </div>
              </div>
            )}
          </section>

          {/* Honest Technical Limitations Drawer */}
          <div className="bg-cyan-950/30 border border-cyan-800/40 rounded p-3 text-xs">
            <div className="flex justify-between items-center cursor-pointer" onClick={() => setShowLimitations(!showLimitations)}>
              <span className="text-cyan-300 font-semibold">ℹ Honest Technical Disclosure: What FFmpeg Can & Cannot Do</span>
              <span className="text-cyan-400">{showLimitations ? '▲ Hide' : '▼ View Details'}</span>
            </div>
            {showLimitations && (
              <div className="mt-3 space-y-2 border-t border-cyan-800/30 pt-2 text-gray-300">
                <p className="text-green-400 font-medium">✓ What FFmpeg DOES on your Windows PC:</p>
                <ul className="list-disc list-inside space-y-0.5 text-gray-300 ml-2">
                  <li>Deterministic cutting, trimming, splicing, and multi-track concatenation.</li>
                  <li>Hardware-accelerated encoding using NVIDIA NVENC, Intel QSV, or AMD AMF.</li>
                  <li>Silence/dead-air detection via dB thresholding and visual scene cut analysis.</li>
                  <li>Audio mixing with speech sidechain ducking (reduces music volume during voice).</li>
                  <li>EBU R128 loudness normalization (`loudnorm`) and lower-third title overlays.</li>
                  <li>Fast proxy generation for instant scrubbing and low-resolution previews.</li>
                </ul>
                <p className="text-rose-400 font-medium pt-1">✗ What FFmpeg CANNOT do (Do not expect):</p>
                <ul className="list-disc list-inside space-y-0.5 text-gray-300 ml-2">
                  <li>CANNOT generate new video frames from text (no generative diffusion/transformer model).</li>
                  <li>CANNOT synthesize true semantic AI B-roll out of thin air to illustrate spoken topics.</li>
                  <li>Operates mathematically on signals (decibels, frame deltas); it has no editorial taste or story comprehension.</li>
                </ul>
                <p className="text-xs text-gray-400 italic pt-1">
                  *For synthesizing novel video from text prompts, switch to the <strong>Paid fal.ai</strong> engine.*
                </p>
              </div>
            )}
          </div>

          {/* Engine: fal.ai Generative */}
          {engine === 'fal' && (
            <div className="space-y-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  className="input flex-1 text-xs"
                  placeholder="Describe your video idea (e.g. Iron Man Mark 85 armor assembling in nanotech)"
                  value={idea}
                  onChange={e => setIdea(e.target.value)}
                />
                <button className="btn text-xs" disabled={busy} onClick={() => void tryIt(buildDirector)}>
                  AI Director Expand
                </button>
              </div>

              {director && (
                <div className="border border-cyan-800 p-3 rounded space-y-2 bg-black/40 text-xs">
                  <h3 className="text-cyan-300 font-bold">DIRECTOR BRIEF</h3>
                  <div className="grid grid-cols-2 gap-2 text-gray-300">
                    <div><strong>Subject:</strong> {director.subject}</div>
                    <div><strong>Shot:</strong> {director.shotType} ({director.lens})</div>
                    <div><strong>Camera:</strong> {director.cameraMovement}</div>
                    <div><strong>Lighting:</strong> {director.lighting} ({director.colorGrade})</div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-gray-400">Aspect Ratio</label>
                  <select className="input w-full mt-1" value={aspect} onChange={e => setAspect(e.target.value)}>
                    <option value="16:9">16:9 Landscape</option>
                    <option value="9:16">9:16 Reel / TikTok</option>
                    <option value="1:1">1:1 Square</option>
                  </select>
                </div>
                <div>
                  <label className="block text-gray-400">Duration (seconds)</label>
                  <select className="input w-full mt-1" value={duration} onChange={e => setDuration(Number(e.target.value))}>
                    <option value={5}>5 seconds</option>
                    <option value={10}>10 seconds</option>
                  </select>
                </div>
                <div>
                  <label className="block text-gray-400">Resolution</label>
                  <select className="input w-full mt-1" value={resolution} onChange={e => setResolution(e.target.value)}>
                    <option value="720p">720p HD</option>
                    <option value="1080p">1080p Full HD</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button className="btn w-full text-xs bg-amber-800 hover:bg-amber-700 text-white" disabled={busy} onClick={() => void tryIt(preparePaid)}>
                    Prepare fal.ai Job
                  </button>
                </div>
              </div>

              {paid && (
                <div role="alertdialog" className="border-2 border-amber-500 p-4 rounded space-y-2 bg-black/80">
                  <h3 className="text-amber-300 font-bold">CONFIRM PAID GENERATION</h3>
                  <p className="text-xs text-gray-300">Estimated Cost: <strong>${paid.estimate?.costUsd?.toFixed(4) || '0.10'} USD</strong></p>
                  <div className="flex gap-2 pt-2">
                    <button className="btn bg-green-700 hover:bg-green-600 text-white" onClick={() => void tryIt(() => approvePaid(true))}>
                      Approve (${paid.estimate?.costUsd?.toFixed(2) || '0.10'})
                    </button>
                    <button className="btn bg-red-800 hover:bg-red-700 text-white" onClick={() => void tryIt(() => approvePaid(false))}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Engine: Free Local FFmpeg & Auto-Draft */}
          {engine === 'local' && (
            <div className="space-y-4">
              <div className="bg-black/30 border border-cyan-800/40 p-3 rounded text-xs flex justify-between items-center">
                <span>Hardware Encoder: <strong className="text-cyan-300 font-mono">{hwEncoder}</strong></span>
                <span>Project: <strong className="text-cyan-300 font-mono">{projectName} (v{currentVersion})</strong></span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-gray-400">Source Footage Path (MP4 / MKV)</label>
                  <input className="input w-full mt-1 font-mono text-xs" value={rawFootagePath} onChange={e => setRawFootagePath(e.target.value)} />
                </div>
                <div>
                  <label className="block text-gray-400">Background Music Track (MP3 / WAV)</label>
                  <input className="input w-full mt-1 font-mono text-xs" value={bgMusicPath} onChange={e => setBgMusicPath(e.target.value)} />
                </div>
                <div>
                  <label className="block text-gray-400">Title / Lower-Third Overlay</label>
                  <input className="input w-full mt-1 text-xs" value={titleText} onChange={e => setTitleText(e.target.value)} />
                </div>
                <div className="flex gap-3 items-center pt-5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={removeSilence} onChange={e => setRemoveSilence(e.target.checked)} />
                    <span>Cut Silence</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={enableDucking} onChange={e => setEnableDucking(e.target.checked)} />
                    <span>Music Ducking</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={enableLoudnorm} onChange={e => setEnableLoudnorm(e.target.checked)} />
                    <span>Loudnorm (EBU)</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button className="btn text-xs bg-cyan-900 border-cyan-500 font-semibold" disabled={busy} onClick={() => void tryIt(generateAutoDraft)}>
                  ⚡ Generate Auto-Draft Timeline
                </button>
                <button className="btn text-xs" onClick={() => void tryIt(handleMakeShorter)}>
                  ✂ Make 25% Shorter
                </button>
                <button className="btn text-xs" onClick={() => void tryIt(handleMakePunchier)}>
                  ⚡ Make Punchier (Speed + Cuts)
                </button>
                <button className="btn text-xs" onClick={() => void tryIt(() => handleSwitchAspect('9:16'))}>
                  📱 Convert to 9:16 Reel
                </button>
                <button className="btn text-xs" onClick={() => void tryIt(() => handleSwitchAspect('16:9'))}>
                  🖥 Convert to 16:9 Standard
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-cyan-300">Editable Timeline JSON Specification</label>
                <textarea
                  className="input block w-full mt-1 text-xs font-mono"
                  rows={8}
                  value={timelineJson}
                  onChange={e => setTimelineJson(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  className="btn flex-1 py-2 text-xs font-semibold bg-cyan-950 hover:bg-cyan-900 text-cyan-300 border-cyan-500"
                  disabled={busy}
                  onClick={() => void tryIt(handleRenderPreview)}
                >
                  ▶ 1. Render Fast Low-Res Preview (Instant)
                </button>
                <button
                  className="btn flex-1 py-2 text-xs font-bold bg-green-950 hover:bg-green-900 text-green-300 border-green-500"
                  disabled={busy}
                  onClick={() => void tryIt(handleRenderFinal)}
                >
                  🚀 2. Render Final Full-Res Video (Hardware NVENC/QSV)
                </button>
              </div>

              {renderedPreviewUrl && (
                <div className="bg-black/40 border border-green-800 p-3 rounded space-y-2">
                  <div className="flex justify-between items-center">
                    <p className="text-xs text-green-300 font-bold">Render Output Ready:</p>
                    <button
                      className="btn text-xs py-0.5 px-2 bg-emerald-900 text-emerald-200 border-emerald-500"
                      onClick={() => {
                        setPubVideoPath(renderedPreviewUrl);
                        setActiveTab('publisher');
                      }}
                    >
                      Publish this Video →
                    </button>
                  </div>
                  <p className="text-xs font-mono text-gray-300 break-all">{renderedPreviewUrl}</p>
                  <button className="btn text-xs py-1" onClick={() => void native?.openLocalVideo?.(renderedPreviewUrl)}>
                    Show video in Windows Explorer
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* SUB-VIEW 2: SOCIAL PUBLISHER & SCHEDULED QUEUE                       */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'publisher' && (
        <div className="space-y-6">
          {/* Official Requirements & Account Blockers Accordion */}
          <div className="bg-cyan-950/40 border border-cyan-700/60 rounded p-4 text-xs space-y-2">
            <div className="flex justify-between items-center cursor-pointer" onClick={() => setShowPubReqs(!showPubReqs)}>
              <div className="flex items-center gap-2">
                <span className="text-emerald-400 font-bold">OFFICIAL PLATFORM SPECIFICATIONS & PERSONAL ACCOUNT BLOCKERS</span>
                <span className="text-gray-400">(YouTube Data API v3, Instagram Graph API, TikTok Posting API)</span>
              </div>
              <span className="text-cyan-400 font-bold">{showPubReqs ? '▲ Collapse' : '▼ View Requirements'}</span>
            </div>

            {showPubReqs && (
              <div className="mt-3 pt-3 border-t border-cyan-800/40 space-y-3 text-gray-300">
                <div className="p-2 bg-black/40 rounded border border-red-900/40">
                  <h4 className="text-red-400 font-bold">🔴 YouTube Data API v3 (videos.insert)</h4>
                  <ul className="list-disc list-inside space-y-1 ml-2 text-xs mt-1">
                    <li><strong>Quota Cost:</strong> Each video upload consumes <strong>1,600 units</strong> out of Google's free default tier of 10,000 units/day (~6 uploads maximum per day).</li>
                    <li><strong>Unverified Project Blocker:</strong> Uploads from unverified Google Cloud projects are <strong>forced to PRIVATE status</strong> by Google until you complete OAuth App Verification & the YouTube API compliance audit.</li>
                    <li><strong>Authentication:</strong> System browser OAuth 2.0 with PKCE. Tokens encrypted via Windows DPAPI (<code className="text-cyan-300">safeStorage</code>).</li>
                  </ul>
                </div>

                <div className="p-2 bg-black/40 rounded border border-pink-900/40">
                  <h4 className="text-pink-400 font-bold">🟣 Instagram Graph API (Reels Publishing)</h4>
                  <ul className="list-disc list-inside space-y-1 ml-2 text-xs mt-1">
                    <li><strong>Account Requirement:</strong> Must be an <strong>Instagram Business or Creator account linked to a verified Facebook Page</strong>. Personal Instagram accounts CANNOT publish via API.</li>
                    <li><strong>Public URL Mandate:</strong> Meta does not accept direct binary streams; it pulls the video from a public HTTPS URL.</li>
                    <li><strong>JARVIS Storage Strategy:</strong> JARVIS uploads the rendered MP4 to a temporary Supabase Storage bucket, produces a temporary signed URL, initiates the container, polls until <code className="text-emerald-300">FINISHED</code>, publishes, and <strong>immediately deletes the file from storage</strong>.</li>
                  </ul>
                </div>

                <div className="p-2 bg-black/40 rounded border border-cyan-900/40">
                  <h4 className="text-cyan-400 font-bold">🔵 TikTok Content Posting API (v2)</h4>
                  <ul className="list-disc list-inside space-y-1 ml-2 text-xs mt-1">
                    <li><strong>Developer App & Audit:</strong> Unaudited apps in development tier are restricted by TikTok to <code className="text-amber-300">privacy_level: SELF_ONLY</code> (Private). Public posting requires TikTok Developer App Review.</li>
                    <li><strong>AIGC Disclosure:</strong> TikTok strictly mandates the <code className="text-cyan-300">is_aigc: true</code> parameter for any AI-assisted or AI-director edited content.</li>
                  </ul>
                </div>
              </div>
            )}
          </div>

          {/* Platform Connections & Review Modes */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* YouTube Card */}
            <div className="bg-black/40 border border-red-900/60 p-4 rounded-lg space-y-3">
              <div className="flex justify-between items-center">
                <span className="font-bold text-red-400 flex items-center gap-1.5">
                  <span className={`w-2.5 h-2.5 rounded-full ${pubConnected.youtube?.connected ? 'bg-green-500 animate-pulse' : 'bg-gray-600'}`}></span>
                  YouTube
                </span>
                <span className="text-[10px] font-mono text-gray-400">1,600 units / upload</span>
              </div>
              <p className="text-[11px] text-gray-300">
                Status: {pubConnected.youtube?.connected ? <strong className="text-green-400">Connected (safeStorage)</strong> : <span className="text-gray-400">Not Authorized</span>}
              </p>
              <div className="space-y-1 pt-1 border-t border-red-950/60 text-xs">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-gray-300 text-[11px]">Review before publish (Default)</span>
                  <input
                    type="checkbox"
                    checked={pubSettings.reviewBeforePublish.youtube}
                    onChange={e => void handleUpdateSetting('youtube', 'review', e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-gray-300 text-[11px]">Fully Automatic (No Preview)</span>
                  <input
                    type="checkbox"
                    checked={pubSettings.fullyAutomatic.youtube}
                    onChange={e => void handleUpdateSetting('youtube', 'auto', e.target.checked)}
                  />
                </label>
              </div>
              <div className="space-y-2 border-t border-red-950/60 pt-2">
                <input className="input w-full text-xs" value={pubAppConfig.youtube.clientId} onChange={e => setPubAppConfig(v => ({...v, youtube: {...v.youtube, clientId: e.target.value}}))} placeholder="Google OAuth Desktop Client ID" />
                <input className="input w-full text-xs" type="password" value={pubAppConfig.youtube.clientSecret} onChange={e => setPubAppConfig(v => ({...v, youtube: {...v.youtube, clientSecret: e.target.value}}))} placeholder="Client secret (if supplied by Google)" />
                <button className="btn w-full text-xs py-1" onClick={() => void handleSavePlatformConfig('youtube')}>Save encrypted app credentials</button>
                <p className="text-[10px] text-gray-400">{pubAppConfigStatus.youtube?.configured ? 'Developer credentials saved securely on this PC' : 'Developer app credentials not configured'}</p>
                <button className="btn w-full text-xs py-1 bg-red-950 hover:bg-red-900 text-red-200 border-red-700" disabled={!pubAppConfigStatus.youtube?.configured || !!pubConnecting} onClick={() => void handleConnectPlatform('youtube')}>{pubConnecting === 'youtube' ? 'Waiting for Google sign-in…' : pubConnected.youtube?.connected ? 'Reconnect YouTube account' : 'Connect YouTube account'}</button>
                <button className="text-[10px] text-red-300 underline" onClick={() => void native?.openExternal?.('https://console.cloud.google.com/apis/credentials')}>Open Google Cloud credentials</button>
              </div>
            </div>

            {/* Instagram Card */}
            <div className="bg-black/40 border border-pink-900/60 p-4 rounded-lg space-y-3">
              <div className="flex justify-between items-center">
                <span className="font-bold text-pink-400 flex items-center gap-1.5">
                  <span className={`w-2.5 h-2.5 rounded-full ${pubConnected.instagram?.connected ? 'bg-green-500 animate-pulse' : 'bg-gray-600'}`}></span>
                  Instagram Reels
                </span>
                <span className="text-[10px] font-mono text-gray-400">Signed URL Flow</span>
              </div>
              <p className="text-[11px] text-gray-300">
                Status: {pubConnected.instagram?.connected ? <strong className="text-green-400">Connected ({pubConnected.instagram?.igUserId || 'Creator'})</strong> : <span className="text-gray-400">Not Authorized</span>}
              </p>
              <div className="space-y-1 pt-1 border-t border-pink-950/60 text-xs">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-gray-300 text-[11px]">Review before publish (Default)</span>
                  <input
                    type="checkbox"
                    checked={pubSettings.reviewBeforePublish.instagram}
                    onChange={e => void handleUpdateSetting('instagram', 'review', e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-gray-300 text-[11px]">Fully Automatic (No Preview)</span>
                  <input
                    type="checkbox"
                    checked={pubSettings.fullyAutomatic.instagram}
                    onChange={e => void handleUpdateSetting('instagram', 'auto', e.target.checked)}
                  />
                </label>
              </div>
              <div className="space-y-2 border-t border-pink-950/60 pt-2">
                <input className="input w-full text-xs" value={pubAppConfig.instagram.clientId} onChange={e => setPubAppConfig(v => ({...v, instagram: {...v.instagram, clientId: e.target.value}}))} placeholder="Meta App ID" />
                <input className="input w-full text-xs" type="password" value={pubAppConfig.instagram.clientSecret} onChange={e => setPubAppConfig(v => ({...v, instagram: {...v.instagram, clientSecret: e.target.value}}))} placeholder="Meta App Secret" />
                <button className="btn w-full text-xs py-1" onClick={() => void handleSavePlatformConfig('instagram')}>Save encrypted app credentials</button>
                <p className="text-[10px] text-gray-400">{pubAppConfigStatus.instagram?.configured ? 'Developer credentials saved securely on this PC' : 'Developer app credentials not configured'}</p>
                <button className="btn w-full text-xs py-1 bg-pink-950 hover:bg-pink-900 text-pink-200 border-pink-700" disabled={!pubAppConfigStatus.instagram?.configured || !!pubConnecting} onClick={() => void handleConnectPlatform('instagram')}>{pubConnecting === 'instagram' ? 'Waiting for Meta sign-in…' : pubConnected.instagram?.connected ? 'Reconnect Instagram account' : 'Connect Instagram account'}</button>
                <button className="text-[10px] text-pink-300 underline" onClick={() => void native?.openExternal?.('https://developers.facebook.com/apps')}>Open Meta developer portal</button>
              </div>
            </div>

            {/* TikTok Card */}
            <div className="bg-black/40 border border-cyan-900/60 p-4 rounded-lg space-y-3">
              <div className="flex justify-between items-center">
                <span className="font-bold text-cyan-400 flex items-center gap-1.5">
                  <span className={`w-2.5 h-2.5 rounded-full ${pubConnected.tiktok?.connected ? 'bg-green-500 animate-pulse' : 'bg-gray-600'}`}></span>
                  TikTok API v2
                </span>
                <span className="text-[10px] font-mono text-gray-400">AIGC Mandatory</span>
              </div>
              <p className="text-[11px] text-gray-300">
                Status: {pubConnected.tiktok?.connected ? <strong className="text-green-400">Connected (safeStorage)</strong> : <span className="text-gray-400">Not Authorized</span>}
              </p>
              <div className="space-y-1 pt-1 border-t border-cyan-950/60 text-xs">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-gray-300 text-[11px]">Review before publish (Default)</span>
                  <input
                    type="checkbox"
                    checked={pubSettings.reviewBeforePublish.tiktok}
                    onChange={e => void handleUpdateSetting('tiktok', 'review', e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-gray-300 text-[11px]">Fully Automatic (No Preview)</span>
                  <input
                    type="checkbox"
                    checked={pubSettings.fullyAutomatic.tiktok}
                    onChange={e => void handleUpdateSetting('tiktok', 'auto', e.target.checked)}
                  />
                </label>
              </div>
              <div className="space-y-2 border-t border-cyan-950/60 pt-2">
                <input className="input w-full text-xs" value={pubAppConfig.tiktok.clientId} onChange={e => setPubAppConfig(v => ({...v, tiktok: {...v.tiktok, clientId: e.target.value}}))} placeholder="TikTok Client Key" />
                <input className="input w-full text-xs" type="password" value={pubAppConfig.tiktok.clientSecret} onChange={e => setPubAppConfig(v => ({...v, tiktok: {...v.tiktok, clientSecret: e.target.value}}))} placeholder="TikTok Client Secret" />
                <button className="btn w-full text-xs py-1" onClick={() => void handleSavePlatformConfig('tiktok')}>Save encrypted app credentials</button>
                <p className="text-[10px] text-gray-400">{pubAppConfigStatus.tiktok?.configured ? 'Developer credentials saved securely on this PC' : 'Developer app credentials not configured'}</p>
                <button className="btn w-full text-xs py-1 bg-cyan-950 hover:bg-cyan-900 text-cyan-200 border-cyan-700" disabled={!pubAppConfigStatus.tiktok?.configured || !!pubConnecting} onClick={() => void handleConnectPlatform('tiktok')}>{pubConnecting === 'tiktok' ? 'Waiting for TikTok sign-in…' : pubConnected.tiktok?.connected ? 'Reconnect TikTok account' : 'Connect TikTok account'}</button>
                <button className="text-[10px] text-cyan-300 underline" onClick={() => void native?.openExternal?.('https://developers.tiktok.com')}>Open TikTok developer portal</button>
              </div>
            </div>
          </div>

          {/* Broadcast Composer & Scheduler Form */}
          <div className="bg-black/50 border border-cyan-800/60 p-5 rounded-lg space-y-4">
            <h3 className="text-cyan-300 text-sm font-bold tracking-wide">BROADCAST COMPOSER & METADATA DIRECTOR</h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="md:col-span-2">
                <label className="block text-gray-400">Target Video File Path</label>
                <div className="flex gap-2 mt-1">
                  <input
                    className="input flex-1 font-mono text-xs"
                    value={pubVideoPath}
                    onChange={e => setPubVideoPath(e.target.value)}
                  />
                  {renderedPreviewUrl && (
                    <button
                      className="btn text-xs whitespace-nowrap bg-cyan-900 text-cyan-200 border-cyan-600"
                      onClick={() => setPubVideoPath(renderedPreviewUrl)}
                    >
                      Use Render Output
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-gray-400">Target Social Platform</label>
                <select
                  className="input w-full mt-1 text-xs"
                  value={pubPlatform}
                  onChange={e => setPubPlatform(e.target.value as any)}
                >
                  <option value="youtube">YouTube (Resumable)</option>
                  <option value="instagram">Instagram Reels (9:16)</option>
                  <option value="tiktok">TikTok (Content Posting v2)</option>
                </select>
              </div>
            </div>

            {/* AI Metadata Director */}
            <div className="bg-black/30 border border-cyan-900/40 p-3 rounded space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-cyan-300">AI Director: Platform Tailored Metadata</span>
                <div className="flex items-center gap-2">
                  <span className="text-gray-400">Language:</span>
                  <select
                    className="input text-xs py-0.5"
                    value={pubLanguage}
                    onChange={e => setPubLanguage(e.target.value as any)}
                  >
                    <option value="en">English</option>
                    <option value="roman_ur">Roman Urdu</option>
                    <option value="ur">Urdu (Nastaliq)</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  className="input flex-1 text-xs"
                  placeholder="Enter topic or concept brief (e.g. Iron Man Mark 85 autonomous flight test showcase)"
                  value={pubBrief}
                  onChange={e => setPubBrief(e.target.value)}
                />
                <button
                  className="btn text-xs bg-cyan-900 hover:bg-cyan-800 text-cyan-200 border-cyan-500 whitespace-nowrap"
                  disabled={busy}
                  onClick={() => void tryIt(handleGeneratePlatformMetadata)}
                >
                  ✨ Generate Metadata
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-gray-400">Platform Title (Max 100 chars)</label>
                  <input
                    className="input w-full mt-1 text-xs"
                    value={pubTitle}
                    onChange={e => setPubTitle(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-gray-400">Platform Hashtags / Tags</label>
                  <input
                    className="input w-full mt-1 text-xs font-mono"
                    value={pubHashtags}
                    onChange={e => setPubHashtags(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-400">Video Description / Caption</label>
                <textarea
                  className="input w-full mt-1 text-xs"
                  rows={3}
                  value={pubDescription}
                  onChange={e => setPubDescription(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap justify-between items-center pt-1 border-t border-cyan-950 gap-3">
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pubIsAigc}
                      onChange={e => setPubIsAigc(e.target.checked)}
                    />
                    <span className="text-gray-300 font-medium">Flag AI-Generated Content (AIGC Mandatory on TikTok)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-gray-400">Privacy:</span>
                    <select
                      className="input text-xs py-0.5"
                      value={pubPrivacy}
                      onChange={e => setPubPrivacy(e.target.value as any)}
                    >
                      <option value="private">Private (Default / Unverified Safe)</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="self_only">Self Only (TikTok)</option>
                      <option value="public">Public</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-gray-400">Schedule Time:</span>
                  <input
                    type="time"
                    className="input text-xs py-0.5"
                    value={pubScheduleTime}
                    onChange={e => setPubScheduleTime(e.target.value)}
                  />
                  <button
                    className="btn text-xs bg-emerald-800 hover:bg-emerald-700 text-white font-bold px-3 py-1"
                    disabled={busy}
                    onClick={() => void tryIt(handlePrepareApproval)}
                  >
                    Review Before Publish →
                  </button>
                </div>
              </div>
            </div>

            {/* Frozen Approval Preview Card */}
            {approvalDraft && (
              <div role="alertdialog" className="border-2 border-emerald-500 p-4 rounded bg-black/90 space-y-3">
                <div className="flex justify-between items-center">
                  <h4 className="text-emerald-400 font-bold text-sm tracking-wide">
                    CONFIRM & FREEZE PUBLICATION APPROVAL
                  </h4>
                  <span className="text-xs bg-emerald-950 text-emerald-300 border border-emerald-700 px-2 py-0.5 rounded font-mono">
                    SHA-256 FROZEN
                  </span>
                </div>

                <div className="text-xs space-y-1.5 text-gray-300">
                  <p><strong>Platform:</strong> <span className="uppercase text-cyan-300">{approvalDraft.platform}</span></p>
                  <p><strong>File:</strong> <code className="text-gray-300">{approvalDraft.videoPath}</code></p>
                  <p><strong>Title:</strong> {approvalDraft.title}</p>
                  <p><strong>Scheduled Run:</strong> {approvalDraft.scheduledTime} (Local Timezone)</p>
                  <p><strong>Cryptographic Content Hash:</strong> <code className="text-emerald-400 font-mono text-[11px]">{approvalDraft.contentHash}</code></p>
                </div>

                <div className="p-2.5 bg-emerald-950/40 border border-emerald-800/60 rounded text-[11px] text-emerald-200">
                  ℹ <strong>Review Before Publish Protection:</strong> Content is frozen with this cryptographic hash. Once approved, the scheduler will dispatch automatically at {approvalDraft.scheduledTime} without interrupting you again. Editing the file or metadata later will invalidate this hash and require re-approval.
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    className="btn flex-1 bg-green-700 hover:bg-green-600 text-white font-bold py-2 text-xs"
                    disabled={busy}
                    onClick={() => void tryIt(handleConfirmAndSchedule)}
                  >
                    ✓ Approve Once & Submit to Schedule ({approvalDraft.scheduledTime})
                  </button>
                  <button
                    className="btn bg-red-900 hover:bg-red-800 text-white text-xs px-4"
                    disabled={busy}
                    onClick={() => setApprovalDraft(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {pubSuccessMsg && (
              <div role="status" className="bg-emerald-950/80 border border-emerald-600 p-3 rounded text-xs text-emerald-200">
                <strong>✓ Scheduled:</strong> {pubSuccessMsg}
              </div>
            )}
          </div>

          {/* Publishing Queue Ledger Table */}
          <div className="bg-black/50 border border-cyan-800/60 p-5 rounded-lg space-y-3">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="text-cyan-300 text-sm font-bold tracking-wide">BROADCAST QUEUE & RUNTIME LEDGER</h3>
                <p className="text-[11px] text-gray-400">Live task execution states (Scheduled → Rendering → Ready → Uploading → Published / Failed)</p>
              </div>
              <button
                className="btn text-xs py-1 px-3 bg-cyan-950 text-cyan-300 border-cyan-700"
                onClick={() => void refreshPublisherData()}
              >
                ⟳ Refresh Ledger
              </button>
            </div>

            {pubQueue.length === 0 ? (
              <div className="text-center py-6 text-xs text-gray-500 border border-dashed border-gray-800 rounded">
                No active broadcast jobs in queue. Schedule a video above to see live progress.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border border-cyan-900/40">
                  <thead className="bg-cyan-950/60 text-cyan-300">
                    <tr>
                      <th className="p-2 border border-cyan-900/40">Platform</th>
                      <th className="p-2 border border-cyan-900/40">Status</th>
                      <th className="p-2 border border-cyan-900/40">Title / File</th>
                      <th className="p-2 border border-cyan-900/40">Remote URL / Outcome</th>
                      <th className="p-2 border border-cyan-900/40">Idempotency Key</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cyan-950 text-gray-300">
                    {pubQueue.map(item => (
                      <tr key={item.id} className="hover:bg-cyan-950/30">
                        <td className="p-2 font-bold uppercase text-cyan-400 border border-cyan-900/40">
                          {item.platform}
                        </td>
                        <td className="p-2 border border-cyan-900/40">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              item.status === 'Published'
                                ? 'bg-green-900/80 text-green-300 border border-green-600'
                                : item.status === 'Uploading'
                                ? 'bg-blue-900/80 text-blue-300 border border-blue-600 animate-pulse'
                                : item.status === 'Rendering'
                                ? 'bg-purple-900/80 text-purple-300 border border-purple-600 animate-pulse'
                                : item.status === 'Failed'
                                ? 'bg-red-900/80 text-red-300 border border-red-600'
                                : 'bg-cyan-950 text-cyan-300 border border-cyan-700'
                            }`}
                          >
                            {item.status} {item.progressPercent ? `(${item.progressPercent}%)` : ''}
                          </span>
                        </td>
                        <td className="p-2 border border-cyan-900/40 max-w-xs truncate">
                          <div className="font-semibold text-gray-200">{item.metadata?.title || 'Autonomous Video'}</div>
                          <div className="text-[10px] font-mono text-gray-400 truncate">{item.videoPath}</div>
                        </td>
                        <td className="p-2 border border-cyan-900/40 max-w-sm">
                          {item.remoteUrl ? (
                            <a
                              href={item.remoteUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-cyan-400 underline font-mono text-[11px] truncate block"
                            >
                              {item.remoteUrl}
                            </a>
                          ) : item.error ? (
                            <div className="text-red-400 text-[11px] font-mono bg-red-950/40 p-1 rounded border border-red-900">
                              {item.error}
                            </div>
                          ) : (
                            <span className="text-gray-500 italic">Processing pipeline...</span>
                          )}
                        </td>
                        <td className="p-2 font-mono text-[10px] text-gray-400 border border-cyan-900/40 truncate max-w-xs">
                          {item.idempotencyKey || item.id}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Progress & Error Reporting */}
      {localProgress && (
        <div role="status" className="bg-cyan-950/60 border border-cyan-700 p-2.5 rounded text-xs text-cyan-200 flex items-center justify-between">
          <span>Rendering: step {localProgress.step} of {localProgress.total} — {localProgress.message}</span>
          <span className="font-mono text-cyan-400 animate-pulse">Encoding...</span>
        </div>
      )}

      {error && (
        <div role="alert" className="bg-red-950/60 border border-red-700 p-2.5 rounded text-xs text-red-200">
          <strong>Error:</strong> {error}
        </div>
      )}
    </div>
  );
}
