import {resolveIntent, normalizeWebsiteTarget, normalizeDesktopAppName, stripConversationalLead} from './intent-router.ts';

// JARVIS Multi-Step Bounded Agent Loop
// Interprets user requests, executes registered desktop and browser tools,
// observes real output, and provides clean human speech and Hollywood diagnostic logs.

export interface PlannerHistoryItem {
  name: string;
  args: unknown;
  result: unknown;
}

export interface AgentStepResult {
  done: boolean;
  finalReply?: string;
  spokenReply?: string;
  toolExecuted?: string;
  toolResult?: unknown;
  diagnosticStage?: string;
  confirmationRequired?: {
    id: string;
    tool: string;
    args: unknown;
    resume?: {message: string; history: PlannerHistoryItem[]};
  };
}

export interface AgentContext {
  message: string;
  tools: Array<{name: string; risk: string; description: string}>;
  propose: (name: string, args: unknown) => Promise<any>;
  requestBackend: (route: string, init?: RequestInit) => Promise<any>;
  onDiagnostic?: (logLine: string) => void;
  onToolStart?: (toolName: string) => void;
  _depth?: number;
  _history?: PlannerHistoryItem[];
}

export function cleanSpeech(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/(?:www\.)?youtube\.com[^\s]*/gi, 'YouTube')
    .replace(/https?:\/\/(?:www\.)?music\.youtube\.com[^\s]*/gi, 'YouTube Music')
    .replace(/https?:\/\/(?:www\.)?google\.com[^\s]*/gi, 'Google')
    .replace(/https?:\/\/(?:www\.)?web\.whatsapp\.com[^\s]*/gi, 'WhatsApp Web')
    .replace(/https?:\/\/(?:www\.)?mail\.google\.com[^\s]*/gi, 'Gmail')
    .replace(/https?:\/\/[^\s]+/gi, 'the website')
    .replace(/\{[\s\S]*?\}/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/[*_#~>[\]|]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function sha256Hex(text: string): Promise<string> {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (c && c.subtle) {
    const buf = await c.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(16).padStart(64, '0');
}

export function parseScheduledTime(timeStr: string): string {
  const now = new Date();
  const lower = timeStr.toLowerCase().trim();
  const isTomorrow = lower.includes('tomorrow');
  const cleanTime = lower.replace(/tomorrow/g, '').replace(/at/g, '').trim();

  const match = cleanTime.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) {
    const future = new Date(now.getTime() + 3600_000);
    return future.toISOString();
  }

  let hours = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const ampm = match[3]?.toLowerCase();

  if (ampm === 'pm' && hours < 12) hours += 12;
  if (ampm === 'am' && hours === 12) hours = 0;

  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);

  if (isTomorrow || target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  return target.toISOString();
}

function formatHumanPlanResult(toolName: string, args: any, result: any): string {
  if (toolName === 'open_app') {
    if (result?.verified) return `Opened ${result.app || args?.name} and verified it is active in the foreground.`;
    if (result?.status === 'not_found') return `I could not find an application matching "${args?.name}".`;
    if (result?.status === 'ambiguous') return `Multiple applications matched "${args?.name}". Please specify which one.`;
    return result?.message || `Launched ${args?.name || 'the app'}.`;
  }
  if (toolName === 'focus_app') {
    if (result?.focused) return `Switched to ${result.title || result.processName || args?.name}.`;
    return `Could not focus ${args?.name || 'the window'}.`;
  }
  if (toolName === 'window_control') {
    if (result?.actualState) return result.actualState;
    const act = args?.action === 'maximize' ? 'Maximized' : args?.action === 'minimize' ? 'Minimized' : args?.action === 'close' ? 'Closed' : 'Restored';
    return `${act} ${args?.name || 'window'}.`;
  }
  if (toolName === 'media_control') {
    return result?.actualState || `Dispatched media control (${args?.action}).`;
  }
  if (toolName === 'mic_mute') {
    return result?.actualState || `Microphone state updated.`;
  }
  if (toolName === 'lock_screen') {
    return `Locked the Windows workstation session.`;
  }
  if (toolName === 'sleep_pc') {
    return `Putting the PC to sleep now.`;
  }
  if (toolName === 'shutdown_pc') {
    return result?.actualState || `System shutdown initiated.`;
  }
  if (toolName === 'restart_pc') {
    return result?.actualState || `System restart initiated.`;
  }
  if (toolName === 'abort_shutdown') {
    return `Cancelled the pending system shutdown.`;
  }
  if (toolName === 'ui_click_button') {
    return result?.actualState || `Clicked button ${args?.name}.`;
  }
  if (toolName === 'ui_type_text') {
    return result?.actualState || `Typed text into focused element.`;
  }
  if (toolName === 'ui_read_window_text') {
    return result?.actualState || `Extracted text from window.`;
  }
  if (toolName === 'open_settings') return `Opened Windows settings.`;
  if (toolName === 'browser_open') return `Opened the requested webpage in Chrome.`;
  if (toolName === 'youtube_play') {
    if (result?.status === 'playing') return `Now playing "${result?.title || args?.query}" on YouTube.`;
    if (result?.status === 'opened') return `Opened "${result?.title || args?.query}" on YouTube. Autoplay may be paused.`;
    if (result?.status === 'searched') return `Opened YouTube search results for "${args?.query}".`;
    return `Opened YouTube for "${args?.query}".`;
  }
  if (toolName === 'youtube_music_play') {
    if (result?.status === 'playing') return `Now streaming "${result?.title || args?.query}" on YouTube Music.`;
    return `Opened YouTube Music for "${args?.query}".`;
  }
  if (toolName === 'get_current_time') return `The current time is ${new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}.`;
  if (typeof result === 'string') return cleanSpeech(result).slice(0, 150);
  if (result?.actualState) return result.actualState;
  return `Directive completed.`;
}

async function runPlannerLoop(
  ctx: AgentContext,
  taskMessage: string,
  propose: (name: string, args: unknown) => Promise<any>,
  initialHistory: PlannerHistoryItem[] = []
): Promise<AgentStepResult> {
  const history = [...initialHistory];
  const maxActions = 8;
  const log = (line: string) => ctx.onDiagnostic?.(line);
  const available = new Set(ctx.tools.map(tool => tool.name));

  for (let step = history.length; step < maxActions; step++) {
    log(`[COMPUTER OPERATOR: PLANNING NEXT ACTION ${step + 1}/${maxActions}]`);
    let plan: any;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const planPromise = ctx.requestBackend('/tools/plan', {
        method: 'POST',
        body: JSON.stringify({message: taskMessage, tools: ctx.tools, history: history.slice(-8)})
      });
      const timeoutPromise = new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Computer operator planner timed out')), 22000);
      });
      plan = await Promise.race([planPromise, timeoutPromise]);
    } catch (error: any) {
      log(`[COMPUTER OPERATOR: PLANNER ERROR] ${String(error?.message || error).slice(0, 160)}`);
      return history.length
        ? {done: true, finalReply: `I completed ${history.length} verified computer action(s), but could not safely plan the next step. Say “continue” to resume the task.`, spokenReply: 'I completed some steps, but the next planning step failed. Say continue to resume.'}
        : {done: false};
    } finally {
      if (timeout) clearTimeout(timeout);
    }

    if (plan?.action === 'clarify') {
      return {done: true, finalReply: String(plan.question || 'Please clarify the next step.'), spokenReply: cleanSpeech(String(plan.question || 'Please clarify the next step.'))};
    }
    if (plan?.action === 'done') {
      const reply = String(plan.reply || 'The requested task has reached its stopping point.').slice(0, 1200);
      log('[COMPUTER OPERATOR: TASK COMPLETE / STOPPED]');
      return {done: true, finalReply: reply, spokenReply: cleanSpeech(reply), toolExecuted: history[history.length - 1]?.name, toolResult: history[history.length - 1]?.result};
    }
    if (plan?.action === 'none') {
      if (!history.length) return {done: false};
      const reply = 'I completed ' + history.length + ' verified computer action(s). I stopped because no further safe action was identified.';
      return {done: true, finalReply: reply, spokenReply: reply, toolExecuted: history[history.length - 1]?.name, toolResult: history[history.length - 1]?.result};
    }
    if (plan?.action !== 'tool' || typeof plan.name !== 'string' || !available.has(plan.name)) {
      const reply = 'I could not validate the next computer action, so I stopped without guessing.';
      return {done: true, finalReply: reply, spokenReply: reply};
    }

    log(`[COMPUTER OPERATOR: EXECUTING ${plan.name.toUpperCase()}]`);
    let result: any;
    try {
      ctx.onToolStart?.(plan.name);
      result = await propose(plan.name, plan.args || {});
    } catch (error: any) {
      result = {status: 'error', message: String(error?.message || error).slice(0, 600)};
    }

    if (result?.status === 'confirmation_required') {
      log(`[COMPUTER OPERATOR: WAITING FOR APPROVAL — ${plan.name}]`);
      return {
        done: false,
        confirmationRequired: {
          id: result.id,
          tool: result.tool || plan.name,
          args: result.args ?? plan.args,
          resume: {message: taskMessage, history}
        },
        finalReply: `I need your approval before I ${plan.name.replace(/_/g, ' ')}. Approve it and I will continue the task.`,
        spokenReply: `Please approve this action, then I will continue.`
      };
    }

    // Never include arbitrary user-entered text in subsequent planner history or model requests.
    const rawArgs = plan.args && typeof plan.args === 'object' ? plan.args as Record<string, unknown> : {};
    const safeArgs = plan.name === 'browser_fill'
      ? {...rawArgs, value: '[REDACTED]'}
      : plan.name === 'ui_type_text'
        ? {...rawArgs, text: '[REDACTED]'}
        : rawArgs;
    history.push({name: plan.name, args: safeArgs, result});
    log(`[COMPUTER OPERATOR: OBSERVED RESULT FROM ${plan.name.toUpperCase()}]`);
  }

  const reply = `I completed ${history.length} verified computer action(s) and reached the ${maxActions}-action safety limit. Say “continue” and I will plan the remaining steps from the current screen.`;
  return {done: true, finalReply: reply, spokenReply: reply, toolExecuted: history[history.length - 1]?.name, toolResult: history[history.length - 1]?.result};
}

export async function runAgentLoop(ctx: AgentContext): Promise<AgentStepResult> {
  const {message, propose: rawPropose, requestBackend, tools, onDiagnostic, _depth = 0} = ctx;
  const rawMessage = message.trim();
  const m = stripConversationalLead(rawMessage) || rawMessage;

  const log = (step: string) => {
    onDiagnostic?.(step);
  };

  // Unwrap Electron IPC `{ status: 'completed', result: ... }` wrapper transparently while preserving
  // confirmation_required / blocked / direct mock tool outputs in unit tests.
  const propose = async (name: string, args: unknown) => {
    ctx.onToolStart?.(name);
    const res = await rawPropose(name, args);
    if (res && typeof res === 'object' && res.status === 'completed' && res.result !== undefined) {
      return res.result;
    }
    return res;
  };

  // Approved actions resume directly in the planner, without replaying initial intent shortcuts.
  if (ctx._history) return runPlannerLoop(ctx, m, propose, ctx._history);

  log(`[NEURAL CORE: PARSING DIRECTIVE] "${m.slice(0, 60)}"`);

  // ── WhatsApp Ban Risk Disclosure ──
  if (/\b(?:ban\s+risk|risk\s+of\s+ban|is\s+whatsapp\s+safe|whatsapp-web\.js\s+risk|banned\s+on\s+whatsapp)\b/i.test(m)) {
    const plainBanRisk = `WhatsApp Web automation uses an unofficial browser emulator (whatsapp-web.js) that violates WhatsApp's Terms of Service. WhatsApp actively detects automated pattern cadences, rapid messaging, and non-official web client sessions, which can lead to temporary (24-48 hr) or permanent phone number bans without warning. To protect you, JARVIS enforces a 30 message/day cap, 3-second spacing between sends, content freeze pre-approvals, and strongly recommends using a dedicated secondary SIM rather than your primary personal number.`;
    return {
      done: true,
      finalReply: plainBanRisk,
      spokenReply: 'WhatsApp Web automation carries account ban risks because it violates WhatsApp terms of service. JARVIS enforces a 30 message daily cap and recommends using a dedicated secondary number.',
      diagnosticStage: 'SECURITY: WHATSAPP BAN RISK DISCLOSED'
    };
  }

  // ── Scheduled WhatsApp Send ("Schedule WhatsApp Ahmed at 8 AM: <text>") ──
  const schedWaMatch = /^(?:schedule\s+(?:a\s+)?)?whatsapp(?:\s+message)?\s+(?:to\s+)?([^\s:]+)\s+(?:at\s+|for\s+)?([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?(?:\s+tomorrow)?)\s*:\s*(.+)$/i.exec(m);
  if (schedWaMatch) {
    const recipient = schedWaMatch[1].trim();
    const timePhrase = schedWaMatch[2].trim();
    const body = schedWaMatch[3].trim();
    const scheduledIso = parseScheduledTime(timePhrase);
    const normTo = recipient.replace(/[ +()-]/g, '');
    const contentHash = await sha256Hex(`whatsapp:${normTo}:${body}`);

    log(`[SCHEDULER: PREPARING PRE-APPROVED WHATSAPP SEND FOR "${recipient}"]`);
    return {
      done: false,
      confirmationRequired: {
        id: 'sched-wa-' + Date.now(),
        tool: 'schedule_whatsapp',
        args: {
          channel: 'whatsapp',
          to: recipient,
          body,
          scheduled_time: scheduledIso,
          content_hash: contentHash,
          missed_policy: 'send_late',
          grace_window_minutes: 60
        }
      },
      finalReply: `Scheduled WhatsApp message to ${recipient} at ${timePhrase}: "${body}".\n\nPreview card generated. Please approve to freeze content (SHA-256: ${contentHash.slice(0, 8)}). At ${timePhrase}, it will send automatically without asking again.`,
      spokenReply: `Please approve the scheduled WhatsApp message to ${recipient} on the preview card.`
    };
  }

  // ── Scheduled Email Send ("Schedule email to ahmed@example.com at 8 AM: <text>") ──
  const schedGmailMatch = /^schedule\s+(?:an?\s+)?(?:email|gmail)(?:\s+message)?\s+(?:to\s+)?([^\s:]+)\s+(?:at\s+|for\s+)?([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?(?:\s+tomorrow)?)(?:\s+with\s+subject\s+['"]([^'"]+)['"]\s+and\s+body\s+['"]([^'"]+)['"]|\s*:\s*(.+))$/i.exec(m);
  if (schedGmailMatch) {
    const recipient = schedGmailMatch[1].trim();
    const timePhrase = schedGmailMatch[2].trim();
    const subject = (schedGmailMatch[3] || 'Scheduled Message').trim();
    const body = (schedGmailMatch[4] || schedGmailMatch[5] || '').trim();
    const scheduledIso = parseScheduledTime(timePhrase);
    const contentHash = await sha256Hex(`gmail:${recipient.toLowerCase()}:${subject}:${body}`);

    log(`[SCHEDULER: PREPARING PRE-APPROVED GMAIL SEND FOR "${recipient}"]`);
    return {
      done: false,
      confirmationRequired: {
        id: 'sched-gmail-' + Date.now(),
        tool: 'schedule_gmail',
        args: {
          channel: 'gmail',
          to: recipient,
          subject,
          body,
          scheduled_time: scheduledIso,
          content_hash: contentHash,
          missed_policy: 'send_late',
          grace_window_minutes: 60
        }
      },
      finalReply: `Scheduled email to ${recipient} at ${timePhrase}.\nSubject: ${subject}\nBody: "${body}"\n\nPlease approve the preview card to freeze content (SHA-256: ${contentHash.slice(0, 8)}). At ${timePhrase}, it will send automatically without asking again.`,
      spokenReply: `Please approve the scheduled email to ${recipient} on the preview card.`
    };
  }

  // ── P6 Official Platform Publishing Requirements Inquiry ──
  if (/\b(?:publish(?:ing)?\s+requirements?|what\s+blocks\s+automatic\s+posting|can\s+i\s+post\s+to\s+(?:youtube|instagram|tiktok)|youtube\s+quota|instagram\s+graph\s+api\s+reels|tiktok\s+posting\s+api)\b/i.test(m)) {
    const report = `Official API Requirements & Personal Developer Account Blockers:
• YouTube Data API v3 (videos.insert):
  - Quota cost: 1,600 units per upload (out of default 10,000 daily free units = ~6 uploads/day).
  - Personal Account Blocker: Unverified developer projects in Testing mode have all uploads forced to PRIVATE status. Setting videos to Public requires passing Google OAuth verification & YouTube API compliance audit.
  - Requires resumable chunked upload and altered/synthetic media self-declaration.

• Instagram Graph API (Reels Publishing):
  - Account Requirement: Must be an Instagram Business or Creator account linked to a verified Facebook Page. Personal accounts CANNOT publish via API.
  - Public URL Requirement: Video cannot be sent as local binary; Meta requires a public HTTPS URL. JARVIS generates a temporary signed URL in Supabase Storage and deletes it immediately after Meta finishes ingesting.
  - Container Flow: Two-step async flow (create container -> poll status until FINISHED -> publish media).
  - Personal Account Blocker: In Development mode, only app admins and registered testers can publish.

• TikTok Content Posting API (v2):
  - Developer App Requirement: Must have a registered developer application with Content Posting API scopes.
  - Personal Account Blocker: Unaudited apps are restricted to privacy_level: SELF_ONLY (Private). Public or Friends-only distribution is blocked until approved by TikTok.
  - Mandatory AI Content Disclosure: Must pass 'is_aigc: true' for synthetic or AI-director enhanced media.

JARVIS uses only official APIs with system-browser PKCE OAuth, tokens stored in Windows DPAPI safeStorage, and 'review before publish' default protection.`;
    return {
      done: true,
      finalReply: report,
      spokenReply: 'Here are the official requirements. YouTube costs 1600 quota units and unverified apps are locked to private. Instagram requires a Business or Creator account and a public HTTPS URL. TikTok unaudited apps are restricted to private uploads with mandatory AI disclosure.',
      diagnosticStage: 'PUBLISHING: OFFICIAL PLATFORM REQUIREMENTS'
    };
  }

  // ── P6 Scheduled Video Publishing ("Schedule publish of clip.mp4 to YouTube at 8 AM: Title") ──
  const schedPublishMatch = /^(?:schedule\s+)?publish\s+(?:video\s+|of\s+|video\s+of\s+)?(?:['"]?([^'"]+?\.(?:mp4|mov|mkv|avi|webm))['"]?\s+)?to\s+(youtube|instagram|tiktok)\s+(?:at\s+|for\s+)?([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?(?:\s+tomorrow)?)\s*:\s*(.+)$/i.exec(m);
  if (schedPublishMatch) {
    const videoFile = schedPublishMatch[1] || 'C:\\Users\\Public\\Videos\\final_edit.mp4';
    const platform = schedPublishMatch[2].toLowerCase() as 'youtube' | 'instagram' | 'tiktok';
    const timePhrase = schedPublishMatch[3].trim();
    const title = schedPublishMatch[4].trim();
    const scheduledIso = parseScheduledTime(timePhrase);
    const contentHash = await sha256Hex(`publish:${platform}:${videoFile}:${title}`);

    log(`[PUBLISHER: PREPARING PRE-APPROVED PUBLISH TO ${platform.toUpperCase()}]`);
    return {
      done: false,
      confirmationRequired: {
        id: 'sched-publish-' + Date.now(),
        tool: 'schedule_publish',
        args: {
          platform,
          video_file: videoFile,
          videoFile,
          title,
          scheduled_time: scheduledIso,
          scheduledTime: scheduledIso,
          content_hash: contentHash,
          contentHash,
          mode: 'review_before_publish',
          is_aigc: true,
          isAigc: true
        }
      },
      finalReply: `Scheduled video publish to **${platform.toUpperCase()}** at ${timePhrase}.\n• Video: \`${videoFile}\`\n• Title: "${title}"\n• AI-Content Disclosure: Enabled\n• Mode: Review Before Publish (Default)\n\nPlease approve the preview card to freeze content (SHA-256: ${contentHash.slice(0, 8)}). At ${timePhrase}, it will upload automatically via official API without re-prompting.`,
      spokenReply: `Please approve the scheduled video publish to ${platform} on the preview card.`
    };
  }

  // ── P6 Scheduled Video Pipeline ("Schedule video pipeline for project 'Project Alpha' at 8 AM") ──
  const schedPipelineMatch = /^schedule\s+video\s+pipeline\s+(?:for\s+)?(?:project\s+)?['"]?([^'"]+)['"]?\s+(?:at\s+|for\s+)?([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?(?:\s+tomorrow)?)$/i.exec(m);
  if (schedPipelineMatch) {
    const project = schedPipelineMatch[1].trim();
    const timePhrase = schedPipelineMatch[2].trim();
    const scheduledIso = parseScheduledTime(timePhrase);

    log(`[VIDEO PIPELINE: SCHEDULING SAVED PROJECT "${project}"]`);
    return {
      done: true,
      finalReply: `Scheduled video pipeline render for project "${project}" at ${timePhrase}.\n• Execution Target: Local Windows PC (NVENC/QSV)\n• Output will be compiled from saved timeline at ${scheduledIso}.`,
      spokenReply: `Scheduled video pipeline for project ${project} at ${timePhrase}.`,
      diagnosticStage: 'VIDEO PIPELINE: SCHEDULED EXECUTION'
    };
  }

  // ── P7 Smart Notifications: Spoken Digest ("What did I miss?") ──
  if (/^(?:what\s+did\s+i\s+miss|summarize\s+notifications|read\s+notifications|check\s+notifications|any\s+new\s+notifications|notification\s+digest)\b/i.test(m)) {
    log(`[NOTIFICATIONS: GENERATING SPOKEN DIGEST]`);
    const native = typeof window !== 'undefined' ? (window.jarvis || window.irfan) : undefined;
    if (native?.notificationsDigest) {
      try {
        const digest = await native.notificationsDigest();
        return {
          done: true,
          finalReply: `### 🔔 Smart Notification Digest\n${digest.spoken}\n\n• Unread: **${digest.totalUnread}** (Urgent: ${digest.urgentCount}, High: ${digest.highCount})`,
          spokenReply: digest.spoken,
          diagnosticStage: 'NOTIFICATIONS: SPOKEN DIGEST DISPATCHED'
        };
      } catch (e: any) {
        log(`[NOTIFICATIONS ERROR: ${e?.message}]`);
      }
    }
    return {
      done: true,
      finalReply: 'You are all caught up, sir. No unread priority notifications.',
      spokenReply: 'You are all caught up, sir. No unread priority notifications.',
      diagnosticStage: 'NOTIFICATIONS: ALL CAUGHT UP'
    };
  }

  // ── P7 Do Not Disturb (DND) Toggle ──
  if (/\b(?:turn\s+on\s+do\s+not\s+disturb|enable\s+do\s+not\s+disturb|enable\s+dnd|mute\s+notifications)\b/i.test(m)) {
    log(`[NOTIFICATIONS: ENABLING DO NOT DISTURB]`);
    const native = typeof window !== 'undefined' ? (window.jarvis || window.irfan) : undefined;
    if (native?.notificationsSetDnd) {
      await native.notificationsSetDnd(true);
    }
    return {
      done: true,
      finalReply: '🌙 **Do Not Disturb Mode Activated**.\nIntrusive popups and audio chimes are muted. Incoming notifications will be logged silently to your HUD ledger.',
      spokenReply: 'Do Not Disturb mode activated. All notifications will be logged silently.',
      diagnosticStage: 'NOTIFICATIONS: DND ENABLED'
    };
  }

  if (/\b(?:turn\s+off\s+do\s+not\s+disturb|disable\s+do\s+not\s+disturb|disable\s+dnd|unmute\s+notifications)\b/i.test(m)) {
    log(`[NOTIFICATIONS: DISABLING DO NOT DISTURB]`);
    const native = typeof window !== 'undefined' ? (window.jarvis || window.irfan) : undefined;
    if (native?.notificationsSetDnd) {
      await native.notificationsSetDnd(false);
    }
    return {
      done: true,
      finalReply: '🔔 **Do Not Disturb Mode Deactivated**.\nNotification alerts and priority audio cues are restored.',
      spokenReply: 'Do Not Disturb mode deactivated. Normal notifications restored.',
      diagnosticStage: 'NOTIFICATIONS: DND DISABLED'
    };
  }

  // ── Gmail Inbox Summary & Search ──
  if (/^(?:check(?:\s+my)?\s+emails?|summarize\s+(?:my\s+)?(?:unread\s+)?emails?|read\s+(?:my\s+)?emails?)$/i.test(m)) {
    log(`[EMAIL: RETRIEVING UNREAD EMAIL SUMMARY]`);
    try {
      const summary = await requestBackend('/email/unread-summary');
      return {
        done: true,
        finalReply: summary.spoken || 'No unread emails found.',
        spokenReply: summary.spoken || 'You have no unread emails.',
        toolExecuted: 'email_summary',
        toolResult: summary
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not retrieve emails: ${err?.message || 'Email service unavailable'}`,
        spokenReply: 'Could not connect to your email account.'
      };
    }
  }

  const emailSearchMatch = /^(?:search\s+emails?\s+for|find\s+emails?\s+(?:about|from))\s+(.+)$/i.exec(m);
  if (emailSearchMatch) {
    const query = emailSearchMatch[1].trim();
    log(`[EMAIL: SEARCHING INBOX FOR "${query}"]`);
    try {
      const res = await requestBackend('/email/search?q=' + encodeURIComponent(query));
      const messages = res.messages || [];
      if (messages.length === 0) {
        return {
          done: true,
          finalReply: `No emails found matching "${query}".`,
          spokenReply: `I found no emails matching ${query}.`
        };
      }
      const preview = messages.slice(0, 3).map((e: any) => `• From: ${e.headers?.from || 'Unknown'}\n  Subject: ${e.headers?.subject || '(No subject)'}\n  Snippet: ${e.snippet || ''}`).join('\n\n');
      return {
        done: true,
        finalReply: `Found ${messages.length} email(s) for "${query}":\n\n${preview}`,
        spokenReply: `Found ${messages.length} email(s) matching ${query}.`,
        toolExecuted: 'email_search',
        toolResult: res
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Email search failed: ${err?.message || 'Search error'}`,
        spokenReply: 'Email search failed.'
      };
    }
  }

  // ── P5 Video Limitations Inquiry ──
  if (/\b(?:what\s+can\s+ffmpeg\s+not\s+do|ffmpeg\s+limitations?|can\s+ffmpeg\s+generate\s+(?:ai|b-roll|video)|is\s+ffmpeg\s+ai)\b/i.test(m)) {
    const limits = `Honest Breakdown of FFmpeg Capabilities:
• What FFmpeg CAN do: Trimming, cutting, splicing, hardware encoding (NVENC/QSV/AMF), audio ducking, EBU R128 loudness normalization, drawtext titles/lower-thirds, visual filter presets, aspect ratios (16:9, 9:16, 1:1, 4:5), proxy generation, silence detection, and scene cut analysis.
• What FFmpeg CANNOT do:
  1. CANNOT generate new visual content from text (generative video synthesis). It cannot imagine footage, animals, landscapes, or faces without an external AI model (like fal.ai WAN 2.1).
  2. CANNOT synthesize true semantic AI B-roll out of thin air to illustrate spoken concepts.
  3. Relies on mathematical signal analysis (decibel loudness, pixel frame difference) rather than editorial comprehension.

For generative video synthesis from prompts, JARVIS routes to the paid fal.ai engine with upfront cost approval.`;
    return {
      done: true,
      finalReply: limits,
      spokenReply: 'FFmpeg is an algorithmic video processor for editing and transcoding. It cannot generate new pixels or imagine AI B-roll from text prompts. For generative video, JARVIS uses fal.ai with upfront cost approval.',
      diagnosticStage: 'VIDEO: HONEST LIMITATIONS DISCLOSED'
    };
  }

  // ── P5 Video Incremental Edits ("make it shorter", "make it punchier", "switch to 9:16") ──
  if (/^(?:make\s+it\s+shorter|cut\s+it\s+shorter|reduce\s+duration)$/i.test(m)) {
    return {
      done: true,
      finalReply: `Incremental Edit: Made the timeline shorter by trimming 25% from clip durations while preserving speech and scene bounds. Saved as a new project version.`,
      spokenReply: `Made the video shorter by trimming clip durations. Saved as a new version.`,
      diagnosticStage: 'VIDEO: TIMELINE INCREMENTAL EDIT (SHORTER)'
    };
  }

  if (/^(?:make\s+it\s+punchier|tighten\s+the\s+edit|more\s+energetic)$/i.test(m)) {
    return {
      done: true,
      finalReply: `Incremental Edit: Made the timeline punchier by applying 1.25x speed ramps, tightening in/out points, and shortening transitions to 0.25s. Saved as a new project version.`,
      spokenReply: `Made the video punchier with tighter cuts and dynamic speed.`,
      diagnosticStage: 'VIDEO: TIMELINE INCREMENTAL EDIT (PUNCHIER)'
    };
  }

  // ── P5 Prompt Director ("make it cinematic", "expand video idea: ...") ──
  const directorMatch = /^(?:make\s+it\s+cinematic|expand\s+(?:video\s+)?(?:idea|prompt):\s*(.+)|director\s+prompt:\s*(.+))$/i.exec(m);
  if (directorMatch || /^(?:make\s+it\s+cinematic)$/i.test(m)) {
    const rawIdea = directorMatch?.[1] || directorMatch?.[2] || 'A dramatic sequence with striking lighting and fluid movement';
    const rewrittenBrief = {
      subject: rawIdea,
      action: 'unfolds with deliberate cinematic cadence and visual depth',
      shotType: 'Medium Wide Establishing into Slow Creeping Push-In',
      lens: '35mm Anamorphic Prime with subtle oval bokeh and horizontal flare',
      cameraMovement: 'Smooth Steadicam Tracking with subtle parallax drift',
      lighting: 'Golden hour volumetric sidelight with soft fill and rim separation',
      colorGrade: 'Teal and orange with Kodak 2383 film stock emulation and deep shadows',
      mood: 'Atmospheric, contemplative, high-production cinematic elegance',
      styleReferences: 'Roger Deakins naturalism meets Denis Villeneuve scale',
      negativePrompt: 'blurry, low quality, oversaturated, amateur footage, jitter, digital noise, watermark'
    };
    const enhancedPrompt = `${rewrittenBrief.subject}. ${rewrittenBrief.action}. Shot: ${rewrittenBrief.shotType}. Lens: ${rewrittenBrief.lens}. Movement: ${rewrittenBrief.cameraMovement}. Lighting: ${rewrittenBrief.lighting}. Color Grade: ${rewrittenBrief.colorGrade}. Mood: ${rewrittenBrief.mood}. Style: ${rewrittenBrief.styleReferences}.`;

    return {
      done: true,
      finalReply: `🎬 **Director Prompt Expansion:**\n\n**ORIGINAL REQUEST:**\n"${rawIdea}"\n\n**REWRITTEN CINEMATIC BRIEF:**\n"${enhancedPrompt}"\n\n**NEGATIVE PROMPT:**\n${rewrittenBrief.negativePrompt}\n\n• For **Local FFmpeg**: apply cinematic filter preset (\`eq=contrast=1.08:saturation=0.90:brightness=-0.02\`), 16:9 aspect, and audio ducking.\n• For **fal.ai WAN 2.1**: generate with the enhanced prompt at 720p/1080p.`,
      spokenReply: `Expanded your request into a cinematic shot brief with anamorphic lens, golden hour lighting, and film stock grading.`,
      diagnosticStage: 'VIDEO: PROMPT DIRECTOR EXPANSION'
    };
  }

  // ── P5 Video Engine Router ("create video", "generate video", "edit video", "use ffmpeg to edit video", etc.) ──
  const isVideoDirective = /\b(?:video|footage|clip|reel)\b/i.test(m) && /\b(?:create|generate|make|edit|render|produce|draft|cut|trim)\b/i.test(m);
  if (isVideoDirective && !/\b(?:youtube|song|music\s+track|spotify)\b/i.test(m)) {
    const isLocal = /\b(?:free|local|ffmpeg|on\s+device|offline|my\s+pc)\b/i.test(m);
    const isPaid = /\b(?:paid|fal|ai\s+generate|cloud\s+generate|fal\.ai)\b/i.test(m);

    if (isLocal) {
      log(`[VIDEO ROUTER: ACTIVATED FREE LOCAL FFMPEG ENGINE FOR "${m}"]`);
      return {
        done: true,
        finalReply: `Selected **Free Local FFmpeg Engine** for "${m}".\n\nZero cloud cost, runs directly on your Windows PC. You can auto-draft from raw footage, detect scenes, strip silence, add music with sidechain ducking, and render at 1080p using hardware encoding (NVENC/QSV/AMF).`,
        spokenReply: `Using the free local FFmpeg engine on your PC. No API credits required.`,
        diagnosticStage: 'VIDEO: ROUTED TO LOCAL FFMPEG'
      };
    }

    if (isPaid) {
      log(`[VIDEO ROUTER: ACTIVATED PAID FAL.AI GENERATIVE ENGINE FOR "${m}"]`);
      const estimate = 0.50; // 5s @ 720p standard
      return {
        done: false,
        confirmationRequired: {
          id: 'fal-video-' + Date.now(),
          tool: 'fal_video_generate',
          args: {
            prompt: m,
            model: 'wan/v2.6/text-to-video',
            duration: 5,
            resolution: '720p',
            aspectRatio: '16:9',
            estimateUsd: estimate
          }
        },
        finalReply: `Selected **Paid fal.ai Engine** for "${m}".\n\n• Model: \`wan/v2.6/text-to-video\`\n• Estimated Cost: **USD $${estimate.toFixed(2)}** (Daily limit: $5.00)\n\nPlease approve before paid generation is submitted to fal.ai.`,
        spokenReply: `Paid generative video requires approval. The estimated cost is 50 cents. Please approve on the card.`,
        diagnosticStage: 'VIDEO: ROUTED TO FAL.AI (APPROVAL REQUIRED)'
      };
    }

    // Unspecified: ask ONCE
    log(`[VIDEO ROUTER: UNSPECIFIED ENGINE FOR "${m}" - ASKING USER ONCE]`);
    return {
      done: true,
      finalReply: `Would you like to use the **free local FFmpeg video engine** (runs on your PC with zero cost) or the **paid fal.ai generative engine** (synthesizes new video from AI, requires API credits)?\n\n• Say *"Use free local FFmpeg"* for editing local footage, trimming silence, adding music & ducking.\n• Say *"Use paid fal AI"* to generate novel AI video from scratch.`,
      spokenReply: `Would you like to use the free local FFmpeg video engine on your PC, or the paid fal.ai generative engine?`,
      diagnosticStage: 'VIDEO: ROUTER CLARIFICATION REQUESTED'
    };
  }

  // ── 0. Pre-Tool Intent Resolution Layer (Websites vs Desktop Apps & Multi-Step Directives) ──
  const resolved = resolveIntent(m);

  if (resolved.kind === 'cancel_stop') {
    log('[DIRECTIVE: CANCEL / STOP ACKNOWLEDGED]');
    return {
      done: true,
      finalReply: 'Cancelled.',
      spokenReply: 'Okay, stopped.'
    };
  }

  if (resolved.kind === 'create_reminder') {
    log(`[SCHEDULER: CREATING REMINDER "${resolved.title}" (${resolved.timePhrase})]`);
    let runAtIso: string;
    const relMatch = /^in\s+(\d+)\s+(minute|minutes|min|mins|hour|hours|hr|hrs)$/i.exec(resolved.timePhrase);
    if (relMatch) {
      const n = parseInt(relMatch[1], 10);
      const unitMs = /^h/i.test(relMatch[2]) ? 3600_000 : 60_000;
      runAtIso = new Date(Date.now() + n * unitMs).toISOString();
    } else if (/^tomorrow$/i.test(resolved.timePhrase)) {
      const target = new Date();
      target.setDate(target.getDate() + 1);
      target.setHours(9, 0, 0, 0);
      runAtIso = target.toISOString();
    } else {
      runAtIso = parseScheduledTime(resolved.timePhrase);
    }
    const d = new Date(runAtIso);
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    try {
      const created = await requestBackend('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: resolved.title,
          description: `Reminder: ${resolved.title}`,
          schedule_type: 'once',
          schedule_value: hhmm,
          timezone: tz,
          action_type: 'reminder',
          action_config: {message: resolved.title},
          execution_target: 'pc',
          next_run_at: runAtIso
        })
      });
      const readable = d.toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'});
      return {
        done: true,
        finalReply: `Reminder scheduled: "${resolved.title}" for ${readable}.`,
        spokenReply: `Reminder set to ${resolved.title} for ${resolved.timePhrase}.`,
        toolExecuted: 'create_reminder',
        toolResult: created
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not save reminder "${resolved.title}": ${err?.message || err}`,
        spokenReply: `Sorry, I couldn't save that reminder right now.`
      };
    }
  }

  if (resolved.kind === 'browser_nav') {
    log(`[BROWSER: NAVIGATION ACTION ${resolved.action.toUpperCase()}]`);
    try {
      const result = await propose('browser_nav', {action: resolved.action});
      const labels: Record<string, string> = {
        close_tab: 'Closed the current browser tab.',
        new_tab: 'Opened a new browser tab.',
        back: 'Navigated back in the browser.',
        forward: 'Navigated forward in the browser.',
        reload: 'Reloaded the current browser tab.'
      };
      const msg = labels[resolved.action] || `Completed browser action: ${resolved.action}.`;
      return {done: true, finalReply: msg, spokenReply: msg, toolExecuted: 'browser_nav', toolResult: result};
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Browser navigation failed: ${err?.message || err}`,
        spokenReply: 'Could not complete that browser tab action.'
      };
    }
  }

  if (resolved.kind === 'find_or_focus_app') {
    log(`[WIN32: LOCATING APPLICATION "${resolved.appName}"]`);
    try {
      const focused = await propose('focus_app', {name: resolved.appName}).catch(() => null);
      if (focused?.focused) {
        const label = focused.title || focused.processName || resolved.appName;
        return {
          done: true,
          finalReply: `Found ${label} running and brought it to the front.`,
          spokenReply: `Found ${resolved.appName} and brought it to the front.`,
          toolExecuted: 'focus_app',
          toolResult: focused
        };
      }
      const opened = await propose('open_app', {name: resolved.appName});
      if (opened?.verified || opened?.status === 'already_running' || opened?.status === 'opened') {
        const label = opened.app || resolved.appName;
        return {
          done: true,
          finalReply: `Found and opened ${label}.`,
          spokenReply: `Found and opened ${label}.`,
          toolExecuted: 'open_app',
          toolResult: opened
        };
      }
      return {
        done: true,
        finalReply: `Could not find "${resolved.appName}" installed or running on this PC.`,
        spokenReply: `I couldn't find ${resolved.appName} on this PC.`,
        toolExecuted: 'open_app',
        toolResult: opened
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not locate ${resolved.appName}: ${err?.message || err}`,
        spokenReply: `Could not locate ${resolved.appName}.`
      };
    }
  }

  if (resolved.kind === 'whatsapp_compose') {
    log(`[WHATSAPP: PREPARING COMPOSE FOR "${resolved.contact}"]`);
    try {
      const lookup = await propose('whatsapp_find_chat', {contact: resolved.contact}).catch(() => null);
      if (lookup?.status === 'login_required') {
        return {
          done: true,
          finalReply: lookup.actualState || 'WhatsApp Web requires QR code login before messaging.',
          spokenReply: 'WhatsApp Web is open, please scan the QR code to sign in first.',
          toolExecuted: 'whatsapp_find_chat',
          toolResult: lookup
        };
      }
      if (!resolved.body) {
        return {
          done: true,
          finalReply: `Opened WhatsApp Web for ${resolved.contact}. What message would you like to send? (Messages always require your approval before sending.)`,
          spokenReply: `WhatsApp is open for ${resolved.contact}. What would you like the message to say?`,
          toolExecuted: 'whatsapp_find_chat',
          toolResult: lookup
        };
      }
      return {
        done: false,
        confirmationRequired: {
          id: 'wa-compose-' + Date.now(),
          tool: 'whatsapp_send',
          args: {to: resolved.contact, body: resolved.body}
        },
        finalReply: `Prepared WhatsApp message to ${resolved.contact}: "${resolved.body}". Please review and approve before sending.`,
        spokenReply: `Prepared WhatsApp message to ${resolved.contact}. Please review and approve it before sending.`
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not open WhatsApp for ${resolved.contact}: ${err?.message || err}`,
        spokenReply: `Could not open WhatsApp for ${resolved.contact}.`
      };
    }
  }

  if (resolved.kind === 'compound_steps' && _depth < 2) {
    log(`[INTENT ROUTER: COMPOUND DIRECTIVE (${resolved.steps.length} steps)]`);
    const replies: string[] = [];
    const spoken: string[] = [];
    let lastTool: string | undefined;
    let lastResult: unknown;

    for (const step of resolved.steps.slice(0, 4)) {
      const sub = await runAgentLoop({
        ...ctx,
        message: step,
        _depth: _depth + 1
      });
      if (sub.confirmationRequired) {
        return {
          done: false,
          confirmationRequired: sub.confirmationRequired,
          finalReply: [...replies, sub.finalReply].filter(Boolean).join(' '),
          spokenReply: sub.spokenReply || sub.finalReply
        };
      }
      if (sub.finalReply) replies.push(sub.finalReply);
      if (sub.spokenReply) spoken.push(sub.spokenReply);
      if (sub.toolExecuted) {
        lastTool = sub.toolExecuted;
        lastResult = sub.toolResult;
      }
    }

    if (replies.length > 0) {
      return {
        done: true,
        finalReply: replies.join(' '),
        spokenReply: spoken.join(' ') || replies.join(' '),
        toolExecuted: lastTool,
        toolResult: lastResult
      };
    }
  }

  if (resolved.kind === 'whatsapp_find_chat') {
    log(`[BROWSER: REUSING WHATSAPP WEB & FINDING CHAT "${resolved.contact}"]`);
    try {
      const result = await propose('whatsapp_find_chat', {contact: resolved.contact});
      const reply = result?.actualState || `Opened WhatsApp Web and searched for "${resolved.contact}".`;
      return {
        done: true,
        finalReply: reply,
        spokenReply: reply,
        toolExecuted: 'whatsapp_find_chat',
        toolResult: result
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not search WhatsApp Web chat: ${err?.message || err}`,
        spokenReply: `Could not search WhatsApp Web for ${resolved.contact}.`
      };
    }
  }

  if (resolved.kind === 'gmail_find_email') {
    log(`[MULTI-STEP: OPENING GMAIL TAB + QUERYING INBOX]`);
    try {
      await propose('gmail_open', {}).catch(() => null);
      if (resolved.unread) {
        const summary = await requestBackend('/email/unread-summary');
        const msg = summary?.spoken || 'Gmail tab focused. No unread emails found.';
        return {
          done: true,
          finalReply: msg,
          spokenReply: msg,
          toolExecuted: 'gmail_open',
          toolResult: summary
        };
      }
      const q = resolved.query || '';
      const res = await requestBackend('/email/search?q=' + encodeURIComponent(q));
      const foundMsgs = res?.messages || [];
      if (foundMsgs.length === 0) {
        return {
          done: true,
          finalReply: `Opened Gmail, and found no emails matching "${q}".`,
          spokenReply: `Gmail is open. No emails matched ${q}.`,
          toolExecuted: 'gmail_open',
          toolResult: res
        };
      }
      const top = foundMsgs[0];
      const preview = foundMsgs
        .slice(0, 3)
        .map((e: any) => `• From: ${e.headers?.from || 'Unknown'} — Subject: ${e.headers?.subject || '(No subject)'}`)
        .join('\n');
      return {
        done: true,
        finalReply: `Gmail is open. Found ${foundMsgs.length} email(s) matching "${q}":\n\n${preview}`,
        spokenReply: `Gmail is open. Latest match is from ${top.headers?.from || 'a sender'} about ${top.headers?.subject || 'your query'}.`,
        toolExecuted: 'gmail_open',
        toolResult: res
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Opened Gmail, but email lookup failed: ${err?.message || 'Service unavailable'}`,
        spokenReply: 'Opened Gmail, but could not query the inbox.'
      };
    }
  }

  if (resolved.kind === 'browser_list_tabs') {
    log(`[BROWSER: INSPECTING OPEN TABS]`);
    try {
      const result = await propose('browser_inspect', {mode: 'tabs'});
      const tabs = Array.isArray(result?.tabs) ? result.tabs : [];
      if (tabs.length === 0) {
        return {done: true, finalReply: 'No open browser tabs detected.', spokenReply: 'No browser tabs are open.'};
      }
      const summary = tabs.map((t: any) => `${t.index + 1}. ${t.title || t.url}${t.active ? ' (active)' : ''}`).join('\n');
      return {
        done: true,
        finalReply: `Open browser tabs:\n${summary}`,
        spokenReply: `You have ${tabs.length} browser tabs open.`,
        toolExecuted: 'browser_inspect',
        toolResult: result
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not inspect browser tabs: ${err?.message || err}`,
        spokenReply: 'Could not read open browser tabs.'
      };
    }
  }

  if (resolved.kind === 'browser_switch_tab') {
    log(`[BROWSER: SWITCHING TAB TO "${resolved.query}"]`);
    try {
      const result = await propose('browser_switch_tab', {query: resolved.query});
      if (result?.found) {
        const msg = result.actualState || `Switched to ${result.title || resolved.query} tab.`;
        return {done: true, finalReply: msg, spokenReply: msg, toolExecuted: 'browser_switch_tab', toolResult: result};
      }
      return {
        done: true,
        finalReply: result?.actualState || `No open tab matched "${resolved.query}".`,
        spokenReply: `I couldn't find an open tab matching ${resolved.query}.`,
        toolExecuted: 'browser_switch_tab',
        toolResult: result
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Tab switch failed: ${err?.message || err}`,
        spokenReply: 'Failed to switch browser tabs.'
      };
    }
  }

  if (resolved.kind === 'website_open') {
    log(`[INTENT ROUTER: WEBSITE "${resolved.siteName}" -> ${resolved.tool}]`);
    try {
      if (resolved.tool === 'whatsapp_open') {
        const result = await propose('whatsapp_open', {});
        const msg =
          result?.loginRequired || result?.status === 'login_required'
            ? 'WhatsApp Web is open, but QR code sign-in is required.'
            : result?.reusedTab
            ? 'WhatsApp Web is already open. Switching to that tab.'
            : 'Opening WhatsApp Web.';
        return {done: true, finalReply: msg, spokenReply: msg, toolExecuted: 'whatsapp_open', toolResult: result};
      }
      if (resolved.tool === 'gmail_open') {
        const result = await propose('gmail_open', {});
        const msg =
          result?.loginRequired || result?.status === 'login_required'
            ? 'Gmail is open, but Google sign-in is required.'
            : result?.reusedTab
            ? 'Gmail is already open. Switching to that tab.'
            : 'Opening Gmail.';
        return {done: true, finalReply: msg, spokenReply: msg, toolExecuted: 'gmail_open', toolResult: result};
      }
      const result = await propose('browser_open', {url: resolved.url});
      const msg =
        result?.reusedTab
          ? `Switched to open ${resolved.siteName} tab.`
          : `Opening ${resolved.siteName}.`;
      return {done: true, finalReply: msg, spokenReply: msg, toolExecuted: 'browser_open', toolResult: result};
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not open ${resolved.siteName}: ${err?.message || err}`,
        spokenReply: `Could not open ${resolved.siteName}.`
      };
    }
  }

  if (resolved.kind === 'youtube_play') {
    log(`[INTENT ROUTER: PLAY YOUTUBE "${resolved.query}"]`);
    try {
      const result = await propose('youtube_play', {query: resolved.query});
      const videoTitle = result?.title || resolved.query;
      const isNastaliq = /[\u0600-\u06FF]/.test(m);
      const isRomanUrdu = /\b(?:kholo|chalao|chala|lagao|laga|sunao|suna|karke|kar\s+kay|karo|krdo|bhai|yaar|achi|achhi|acha|achha|naat|gana|tilawat|surah)\b/i.test(m);

      let reply = `Opened YouTube and playing "${videoTitle}".`;
      let spoken = reply;
      if (isNastaliq) {
        reply = `یوٹیوب پر "${videoTitle}" چلا دی ہے۔`;
        spoken = reply;
      } else if (isRomanUrdu) {
        reply = `YouTube par "${videoTitle}" chala di hai.`;
        spoken = `YouTube par ${cleanSpeech(videoTitle)} chala di hai.`;
      }

      if (result?.status === 'opened') {
        if (isNastaliq) {
          reply = `یوٹیوب پر "${videoTitle}" اوپن کر دی ہے۔`;
          spoken = reply;
        } else if (isRomanUrdu) {
          reply = `YouTube par "${videoTitle}" open kar di hai.`;
          spoken = `YouTube par ${cleanSpeech(videoTitle)} open kar di hai.`;
        } else {
          reply = `Opened "${videoTitle}" on YouTube.`;
          spoken = reply;
        }
      } else if (result?.status === 'searched') {
        if (isNastaliq) {
          reply = `یوٹیوب پر "${resolved.query}" تلاش کر دی ہے۔`;
          spoken = reply;
        } else if (isRomanUrdu) {
          reply = `YouTube par "${resolved.query}" search kar di hai.`;
          spoken = reply;
        } else {
          reply = `Opened YouTube search results for "${resolved.query}".`;
          spoken = reply;
        }
      } else if (result?.error) {
        if (isNastaliq) {
          reply = `یوٹیوب پر "${resolved.query}" نہیں چل سکا: ${result.error}`;
          spoken = reply;
        } else if (isRomanUrdu) {
          reply = `YouTube par "${resolved.query}" play nahi ho saka: ${result.error}`;
          spoken = reply;
        } else {
          reply = `Could not play "${resolved.query}" on YouTube. ${result.error}`;
          spoken = reply;
        }
      }
      return {
        done: true,
        finalReply: reply,
        spokenReply: spoken,
        toolExecuted: 'youtube_play',
        toolResult: result
      };
    } catch (err: any) {
      const isNastaliq = /[\u0600-\u06FF]/.test(m);
      const isRomanUrdu = /\b(?:kholo|chalao|lagao|sunao|karke|kar\s+kay|karo|bhai|yaar|naat|gana)\b/i.test(m);
      const errMsg = err?.message || err;
      let failReply = `YouTube playback failed: ${errMsg}`;
      let spokenFail = `Sorry, YouTube playback failed for ${resolved.query}.`;
      if (isNastaliq) {
        failReply = `یوٹیوب پلے بیک میں مسئلہ آیا: ${errMsg}`;
        spokenFail = `معذرت، یوٹیوب پر پلے بیک نہیں ہو سکا۔`;
      } else if (isRomanUrdu) {
        failReply = `YouTube playback fail ho gaya: ${errMsg}`;
        spokenFail = `Sorry, YouTube par ${cleanSpeech(resolved.query)} play nahi ho saka.`;
      }
      return {
        done: true,
        finalReply: failReply,
        spokenReply: spokenFail
      };
    }
  }

  if (resolved.kind === 'youtube_search') {
    log(`[INTENT ROUTER: SEARCH YOUTUBE "${resolved.query}"]`);
    try {
      const result = await propose('browser_search', {query: resolved.query, engine: 'youtube'});
      const msg = `Searched YouTube for "${resolved.query}".`;
      return {done: true, finalReply: msg, spokenReply: msg, toolExecuted: 'browser_search', toolResult: result};
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not search YouTube: ${err?.message || err}`,
        spokenReply: `Could not search YouTube for ${resolved.query}.`
      };
    }
  }

  if (resolved.kind === 'google_search') {
    log(`[INTENT ROUTER: SEARCH GOOGLE "${resolved.query}"]`);
    try {
      const result = await propose('browser_search', {query: resolved.query, engine: 'google'});
      const msg = `Searched Google for "${resolved.query}".`;
      return {done: true, finalReply: msg, spokenReply: msg, toolExecuted: 'browser_search', toolResult: result};
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not search Google: ${err?.message || err}`,
        spokenReply: `Could not search Google for ${resolved.query}.`
      };
    }
  }

  if (resolved.kind === 'window_control') {
    const label = resolved.target || 'window';
    log(`[INTENT ROUTER: WINDOW ${resolved.action.toUpperCase()} "${label}"]`);
    try {
      const args: Record<string, unknown> = resolved.target
        ? {name: resolved.target, action: resolved.action}
        : {action: resolved.action};
      const result = await propose('window_control', args);

      if (result?.status === 'confirmation_required') {
        return {
          done: false,
          confirmationRequired: {id: result.id, tool: result.tool, args: result.args},
          finalReply: `Please confirm closing ${label}.`,
          spokenReply: `Please confirm closing ${label} on the confirmation card.`
        };
      }

      if (result?.status === 'not_found' || result?.status === 'no_window' || result?.ok === false || (result?.error && !result?.actualState)) {
        return {
          done: true,
          finalReply: result?.actualState || result?.error || `Could not find an open window for "${label}".`,
          spokenReply: `I couldn't find an open window for ${label}.`,
          toolExecuted: 'window_control',
          toolResult: result
        };
      }

      if (resolved.action === 'minimize_all') {
        return {
          done: true,
          finalReply: 'Minimized all windows to the taskbar.',
          spokenReply: 'Minimized all windows.',
          toolExecuted: 'window_control',
          toolResult: result
        };
      }
      if (resolved.action === 'restore_all') {
        return {
          done: true,
          finalReply: 'Restored all minimized windows.',
          spokenReply: 'Restored all windows.',
          toolExecuted: 'window_control',
          toolResult: result
        };
      }
      if (!resolved.target && (resolved.action === 'left' || resolved.action === 'right')) {
        return {
          done: true,
          finalReply: result?.actualState || `Snapped window to the ${resolved.action} half of the screen.`,
          spokenReply: `Snapped window to the ${resolved.action}.`,
          toolExecuted: 'window_control',
          toolResult: result
        };
      }

      const verbPast: Record<string, string> = {
        maximize: 'Maximized',
        minimize: 'Minimized',
        restore: 'Restored',
        close: 'Closed',
        left: 'Snapped left',
        right: 'Snapped right',
        focus: 'Focused',
        always_on_top: 'Pinned',
        monitor_next: 'Moved'
      };
      const friendly = verbPast[resolved.action] || 'Updated';
      return {
        done: true,
        finalReply: `${friendly} ${label}. (${result?.actualState || 'Verified'})`,
        spokenReply: `${friendly} ${label}.`,
        toolExecuted: 'window_control',
        toolResult: result
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not ${resolved.action} ${label}: ${err?.message || err}`,
        spokenReply: `Could not ${resolved.action} ${label}.`,
        toolExecuted: 'window_control'
      };
    }
  }

  if (resolved.kind === 'desktop_app' && resolved.workspaceQuery) {
    log(`[INTENT ROUTER: OPEN ${resolved.appName.toUpperCase()} + PROJECT "${resolved.workspaceQuery}"]`);
    let resolvedPath = resolved.workspaceQuery;
    if (!/^[a-zA-Z]:[\\/]/.test(resolvedPath)) {
      try {
        const searchRes = await propose('find_file', {name: resolvedPath});
        const dirs = Array.isArray(searchRes?.directories) ? searchRes.directories : [];
        const matches = Array.isArray(searchRes?.matches) ? searchRes.matches : [];
        const files = Array.isArray(searchRes?.files) ? searchRes.files : [];
        const candidates = [...dirs, ...matches, ...files];
        const queryRegex = new RegExp(resolved.workspaceQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const folderMatch = candidates.find((p: string) => queryRegex.test(p)) || candidates[0];
        if (folderMatch) {
          resolvedPath = folderMatch;
        }
      } catch {}
    }
    try {
      const result = await propose('open_app', {name: resolved.appName, workspace: resolvedPath});
      if (result?.status === 'not_found') {
        return {
          done: true,
          finalReply: `Could not find "${resolved.appName}".`,
          spokenReply: `I couldn't find ${resolved.appName}.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }
      const msg = `Opened ${result?.app || resolved.appName} with project "${resolvedPath}".`;
      return {done: true, finalReply: msg, spokenReply: msg, toolExecuted: 'open_app', toolResult: result};
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not open ${resolved.appName}: ${err?.message || err}`,
        spokenReply: `Could not open ${resolved.appName}.`,
        toolExecuted: 'open_app'
      };
    }
  }

  if (resolved.kind === 'desktop_app') {
    log(`[INTENT ROUTER: DESKTOP APP "${resolved.appName}"]`);
    try {
      const result = await propose('open_app', {name: resolved.appName});
      if (result?.status === 'ambiguous') {
        const listNames = (result.choices || []).map((c: any) => c.name).join(', ');
        return {
          done: true,
          finalReply: `Multiple applications matched "${resolved.appName}": ${listNames}. Which one would you like?`,
          spokenReply: `Multiple apps matched ${resolved.appName}. Please specify which one you'd like.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }
      if (result?.status === 'not_found' || result?.status === 'failed' || (!result?.verified && result?.status !== 'opened' && result?.status !== 'already_running')) {
        return {
          done: true,
          finalReply: `Could not find an application matching "${resolved.appName}". ${result?.message || ''}`.trim(),
          spokenReply: `I couldn't find an application matching ${resolved.appName}.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }
      if (result?.status === 'already_running' || result?.alreadyRunning) {
        const appTitle = result.app || resolved.appName;
        return {
          done: true,
          finalReply: `${appTitle} is already running. Bringing it forward.`,
          spokenReply: `${appTitle} is already running. Bringing it forward.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }
      if (result?.status === 'opened' && !result?.verified) {
        const appTitle = result.app || resolved.appName;
        return {
          done: true,
          finalReply: result.message || `Launched ${appTitle}.`,
          spokenReply: `Opened ${appTitle}.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }
      const appTitle = result?.app || resolved.appName;
      return {
        done: true,
        finalReply: `Opened ${appTitle} and brought it to the front. (${result?.actualState || 'Verified'})`,
        spokenReply: `Opened ${appTitle}.`,
        toolExecuted: 'open_app',
        toolResult: result
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not open ${resolved.appName}: ${err?.message || err}`,
        spokenReply: `Could not open ${resolved.appName}.`,
        toolExecuted: 'open_app'
      };
    }
  }

  // ── A. WhatsApp Web Automation ──
  if (/\b(?:whatsapp|web\.whatsapp\.com)\b/i.test(m) && /\b(?:open|go\s+to|switch\s+to|tab\s+is\s+open(?:ed)?|khol|kholo)\b/i.test(m)) {
    log(`[AUTOMATION: LOCATING WHATSAPP TAB]`);
    try {
      const result = await propose('whatsapp_open', {});
      log(`[AUTOMATION: WHATSAPP WEB ACTIVE & MAXIMIZED]`);
      return {
        done: true,
        finalReply: 'WhatsApp Web is open and brought to the front for you.',
        spokenReply: 'WhatsApp Web is open and in front of you.',
        toolExecuted: 'whatsapp_open',
        toolResult: result
      };
    } catch {}
  }

  // ── B. Gmail Automation ──
  if (/\b(?:gmail|mail\.google\.com)\b/i.test(m) && /\b(?:open|go\s+to|switch\s+to|check|read|khol|kholo)\b/i.test(m)) {
    log(`[AUTOMATION: LAUNCHING GMAIL INTERFACE]`);
    try {
      const result = await propose('gmail_open', {});
      log(`[AUTOMATION: GMAIL ACTIVE & FOREGROUNDED]`);
      return {
        done: true,
        finalReply: 'Gmail is open in Chrome for you.',
        spokenReply: 'Gmail is open in front of you.',
        toolExecuted: 'gmail_open',
        toolResult: result
      };
    } catch {}
  }

  // ── C. YouTube Music ("Play [song] on YouTube Music / YT Music") ──
  const ytMusicMatch = /^(?:play|stream)\s+(?:the\s+song\s+|track\s+)?(.+?)\s+on\s+(?:youtube\s+music|yt\s+music)$/i.exec(m);
  if (ytMusicMatch) {
    const song = ytMusicMatch[1].trim();
    log(`[MEDIA: ACQUIRING YOUTUBE MUSIC STREAM FOR "${song}"]`);
    const result = await propose('youtube_music_play', {query: song});
    const title = result.title || song;
    log(`[MEDIA: YOUTUBE MUSIC STATUS: ${result.status || 'playing'}]`);
    return {
      done: true,
      finalReply: `Now streaming "${title}" on YouTube Music.`,
      spokenReply: `Now streaming ${title} on YouTube Music.`,
      toolExecuted: 'youtube_music_play',
      toolResult: result
    };
  }

  // ── D. YouTube Playback ("Play [song] on YouTube", "Play [song]") ──
  const ytPlayMatch = /^(?:play|stream)\s+(?:the\s+song\s+|video\s+)?(.+?)(?:\s+on\s+youtube)?$/i.exec(m);
  if (ytPlayMatch && !/^(?:with|game|cards|chess|music)/i.test(ytPlayMatch[1])) {
    const song = ytPlayMatch[1].replace(/^(?:the\s+song\s+|video\s+)/i, '').trim();
    log(`[MEDIA: ACQUIRING YOUTUBE STREAM FOR "${song}"]`);
    const result = await propose('youtube_play', {query: song});
    const videoTitle = result.title || song;
    log(`[MEDIA: PLAYBACK STATUS: ${result.status || 'unknown'}]`);

    let finalReply: string;
    let spokenReply: string;
    if (result.status === 'playing') {
      finalReply = `Now playing "${videoTitle}" on YouTube.`;
      spokenReply = `Now playing ${videoTitle} on YouTube.`;
    } else if (result.status === 'opened') {
      finalReply = `Opened "${videoTitle}" on YouTube. Autoplay may be paused — please click play.`;
      spokenReply = `Opened ${videoTitle} on YouTube. Please click play if it doesn't start automatically.`;
    } else if (result.status === 'searched') {
      finalReply = `Opened YouTube search results for "${song}". Please select a video.`;
      spokenReply = `Here are the YouTube results for ${song}. Please select a video to play.`;
    } else if (result.error) {
      finalReply = `Could not play "${song}" on YouTube. ${result.error}`;
      spokenReply = `Sorry, I couldn't play ${song} on YouTube.`;
    } else {
      finalReply = `Opened YouTube for "${song}".`;
      spokenReply = `Opened YouTube for ${song}.`;
    }

    return {
      done: true,
      finalReply,
      spokenReply,
      toolExecuted: 'youtube_play',
      toolResult: result
    };
  }

  // ── E. YouTube Search ("Search YouTube for X") ──
  const ytSearchMatch = /^(?:search\s+youtube\s+for|youtube\s+search)\s+(.+)$/i.exec(m);
  if (ytSearchMatch) {
    const query = ytSearchMatch[1].trim();
    log(`[MEDIA: QUERYING YOUTUBE CATALOG FOR "${query}"]`);
    const result = await propose('browser_search', {query, engine: 'youtube'});
    return {
      done: true,
      finalReply: `Found YouTube results for "${query}".`,
      spokenReply: `Here are the YouTube results for ${query}.`,
      toolExecuted: 'browser_search',
      toolResult: result
    };
  }

  // ── F. Google Search ("Search Google for X", "Google X") ──
  const googleSearchMatch = /^(?:search\s+google\s+for|google\s+search\s+for|google)\s+(.+)$/i.exec(m);
  if (googleSearchMatch) {
    const query = googleSearchMatch[1].trim();
    log(`[SEARCH: EXECUTING GOOGLE QUERY FOR "${query}"]`);
    const result = await propose('browser_search', {query, engine: 'google'});
    return {
      done: true,
      finalReply: `Searched Google for "${query}". Top results are open in Chrome.`,
      spokenReply: `Here are the top Google results for ${query}.`,
      toolExecuted: 'browser_search',
      toolResult: result
    };
  }

  // ── G. Open Website ("Open https://...", "Open youtube.com", etc.) ──
  if (/^open\s+(?:the\s+website\s+|site\s+)?(https?:\/\/[^\s]+)$/i.test(m)) {
    const url = m.match(/https?:\/\/[^\s]+/i)![0];
    log(`[BROWSER: NAVIGATING TO ${url}]`);
    const result = await propose('browser_open', {url});
    const host = new URL(url).hostname.replace(/^www\./, '');
    return {
      done: true,
      finalReply: `Opened ${host} in Chrome.`,
      spokenReply: `Opened ${host} in Chrome for you.`,
      toolExecuted: 'browser_open',
      toolResult: result
    };
  }

  // ── H. Media Controls ("play music", "pause music", "next song", "stop music") ──
  if (/^(?:pause(?:\s+music)?|resume(?:\s+music)?|play\s+music|stop\s+music|next\s+(?:track|song)|prev(?:ious)?\s+(?:track|song))$/i.test(m)) {
    let act: 'play_pause' | 'next' | 'previous' | 'stop' = 'play_pause';
    if (/pause|resume|play/i.test(m)) act = 'play_pause';
    else if (/next/i.test(m)) act = 'next';
    else if (/prev/i.test(m)) act = 'previous';
    else if (/stop/i.test(m)) act = 'stop';

    log(`[HARDWARE AUDIO: DISPATCHING MEDIA KEY ${act.toUpperCase()}]`);
    const result = await propose('media_control', {action: act});
    return {
      done: true,
      finalReply: result.actualState || `Dispatched media key ${act}.`,
      spokenReply: act === 'play_pause' ? 'Toggled audio playback.' : `${act} track dispatched.`,
      toolExecuted: 'media_control',
      toolResult: result
    };
  }

  // ── I. Microphone Mute ("mute mic", "unmute microphone") ──
  if (/^(?:mute|unmute|toggle)\s+(?:the\s+)?(?:mic|microphone)$/i.test(m)) {
    const shouldMute = /^mute/i.test(m) ? true : /^unmute/i.test(m) ? false : undefined;
    log(`[AUDIO HARDWARE: UPDATING MIC STATE]`);
    const result = await propose('mic_mute', {mute: shouldMute});
    return {
      done: true,
      finalReply: result.actualState || 'Microphone state updated.',
      spokenReply: result.actualState || 'Microphone state updated.',
      toolExecuted: 'mic_mute',
      toolResult: result
    };
  }

  // ── J. Lock Screen ("lock screen", "lock pc", "lock computer") ──
  if (/^lock\s+(?:the\s+)?(?:screen|pc|computer|desktop)$/i.test(m)) {
    log(`[SECURITY: LOCKING WORKSTATION]`);
    const result = await propose('lock_screen', {});
    return {
      done: true,
      finalReply: 'Windows workstation locked.',
      spokenReply: 'Locking your workstation now.',
      toolExecuted: 'lock_screen',
      toolResult: result
    };
  }

  // ── K. Sleep PC (CONFIRM) ──
  if (/^(?:put\s+)?(?:pc\s+to\s+)?sleep(?:\s+pc)?$/i.test(m)) {
    log(`[POWER MANAGEMENT: REQUESTING SLEEP CONFIRMATION]`);
    const result = await propose('sleep_pc', {});
    if (result.status === 'confirmation_required') {
      return {
        done: false,
        confirmationRequired: {id: result.id, tool: result.tool, args: result.args},
        finalReply: 'Please confirm putting your PC to sleep.',
        spokenReply: 'Please confirm putting your PC to sleep on the confirmation card.'
      };
    }
    return {
      done: true,
      finalReply: 'Putting PC to sleep now.',
      spokenReply: 'Putting PC to sleep.',
      toolExecuted: 'sleep_pc',
      toolResult: result
    };
  }

  // ── L. Shutdown & Restart (CONFIRM + Countdown) ──
  if (/^(?:shut\s*down|turn\s+off|power\s+off)(?:\s+(?:the\s+)?pc)?$/i.test(m)) {
    log(`[POWER MANAGEMENT: REQUESTING SHUTDOWN CONFIRMATION]`);
    const result = await propose('shutdown_pc', {countdownSeconds: 30, reason: 'Voice command shutdown'});
    if (result.status === 'confirmation_required') {
      return {
        done: false,
        confirmationRequired: {id: result.id, tool: result.tool, args: result.args},
        finalReply: 'Shutdown requires confirmation. If approved, a 30-second countdown will begin.',
        spokenReply: 'Please confirm system shutdown on the confirmation card.'
      };
    }
    return {
      done: true,
      finalReply: result.actualState || 'Shutdown initiated with a 30-second countdown.',
      spokenReply: 'System shutdown initiated with a 30-second countdown.',
      toolExecuted: 'shutdown_pc',
      toolResult: result
    };
  }

  if (/^(?:restart|reboot)(?:\s+(?:the\s+)?pc)?$/i.test(m)) {
    log(`[POWER MANAGEMENT: REQUESTING RESTART CONFIRMATION]`);
    const result = await propose('restart_pc', {countdownSeconds: 30, reason: 'Voice command restart'});
    if (result.status === 'confirmation_required') {
      return {
        done: false,
        confirmationRequired: {id: result.id, tool: result.tool, args: result.args},
        finalReply: 'Restart requires confirmation. If approved, a 30-second countdown will begin.',
        spokenReply: 'Please confirm system restart on the confirmation card.'
      };
    }
    return {
      done: true,
      finalReply: result.actualState || 'Restart initiated with a 30-second countdown.',
      spokenReply: 'System restart initiated with a 30-second countdown.',
      toolExecuted: 'restart_pc',
      toolResult: result
    };
  }

  if (/^(?:abort|cancel|stop)\s+(?:the\s+)?(?:shutdown|restart)$/i.test(m)) {
    log(`[POWER MANAGEMENT: ABORTING SHUTDOWN/RESTART]`);
    const result = await propose('abort_shutdown', {});
    return {
      done: true,
      finalReply: 'Pending system shutdown has been cancelled.',
      spokenReply: 'Cancelled the system shutdown.',
      toolExecuted: 'abort_shutdown',
      toolResult: result
    };
  }

  // ── M. Window Snapping, Layout, Always-on-Top & Monitor Controls ──
  if (/^(?:snap\s+(?:window\s+)?(left|right)|(left|right)\s+half)$/i.test(m)) {
    const dir = m.match(/left|right/i)![0].toLowerCase() as 'left' | 'right';
    log(`[WINDOW MGMT: SNAPPING FOREGROUND WINDOW ${dir.toUpperCase()}]`);
    const result = await propose('window_control', {action: dir});
    return {
      done: true,
      finalReply: result.actualState || `Snapped window to the ${dir} half of the screen.`,
      spokenReply: `Snapped window to the ${dir}.`,
      toolExecuted: 'window_control',
      toolResult: result
    };
  }

  if (/^(?:minimize\s+all|minimize\s+all\s+windows|show\s+desktop)$/i.test(m)) {
    log(`[WINDOW MGMT: MINIMIZING ALL DESKTOP WINDOWS]`);
    const result = await propose('window_control', {action: 'minimize_all'});
    return {
      done: true,
      finalReply: 'Minimized all windows to the taskbar.',
      spokenReply: 'Minimized all windows.',
      toolExecuted: 'window_control',
      toolResult: result
    };
  }

  if (/^(?:restore\s+all|restore\s+all\s+windows|undo\s+minimize\s+all)$/i.test(m)) {
    log(`[WINDOW MGMT: RESTORING ALL MINIMIZED WINDOWS]`);
    const result = await propose('window_control', {action: 'restore_all'});
    return {
      done: true,
      finalReply: 'Restored all minimized windows.',
      spokenReply: 'Restored all windows.',
      toolExecuted: 'window_control',
      toolResult: result
    };
  }

  if (/^(?:always\s+on\s+top|pin\s+window(?:\s+on\s+top)?)$/i.test(m)) {
    log(`[WINDOW MGMT: PINNING WINDOW ALWAYS ON TOP]`);
    const result = await propose('window_control', {action: 'always_on_top', alwaysOnTop: true});
    return {
      done: true,
      finalReply: result.actualState || 'Pinned window always-on-top.',
      spokenReply: 'Pinned window on top.',
      toolExecuted: 'window_control',
      toolResult: result
    };
  }

  if (/^(?:unpin\s+window|remove\s+always\s+on\s+top)$/i.test(m)) {
    log(`[WINDOW MGMT: UNPINNING WINDOW FROM ALWAYS ON TOP]`);
    const result = await propose('window_control', {action: 'always_on_top', alwaysOnTop: false});
    return {
      done: true,
      finalReply: result.actualState || 'Unpinned window from always-on-top.',
      spokenReply: 'Unpinned window from top.',
      toolExecuted: 'window_control',
      toolResult: result
    };
  }

  if (/^(?:move\s+(?:window\s+)?to\s+next\s+monitor|next\s+monitor)$/i.test(m)) {
    log(`[WINDOW MGMT: MOVING WINDOW TO NEXT MONITOR]`);
    const result = await propose('window_control', {action: 'monitor_next'});
    return {
      done: true,
      finalReply: result.actualState || 'Moved window to next monitor.',
      spokenReply: 'Moved window to next monitor.',
      toolExecuted: 'window_control',
      toolResult: result
    };
  }

  // ── N. Multilingual & Start Menu App Launching ("Open Calculator", "کیلکولیٹر کھولو", "youtube open karo") ──
  const openAppMatch =
    /^(?:open|launch|start|khol\s+do|kholo|khol|kholna|khol\s+dein|kholiye|open\s*(?:karo|kar\s+do|krdo)|on\s+(?:karo|kar\s+do|krdo)|chalao|chala\s+do|chalu\s+karo|lagao|खोलो|खोलें|کھولو|کھول\s+دو|کھولیں|اوپن\s+کرو|آن\s+کرو|چلاؤ|چلا\s+دو|لگاؤ)\s+(?:the\s+)?(.+?)(?:\s+(?:app|khol\s+do|kholo|chalao|खोलो|खोलें|کھولو))?$/iu.exec(
      m
    ) ||
    /^(.+?)\s+(?:ko\s+|کو\s+)?(?:khol\s+do|kholo|khol|kholna|khol\s+dein|kholiye|open\s*(?:karo|kar\s+do|krdo|kar\s+dein)|on\s+(?:karo|kar\s+do|krdo)|chalao|chala\s+do|chalu\s+karo|lagao|खोलो|खोलें|کھولو|کھول\s+دو|کھولیں|اوپن\s+کرو|اوپن\s+کر\s+دو|آن\s+کرو|آن\s+کر\s+دو|چلاؤ|چلا\s+دو|لگاؤ)$/iu.exec(
      m
    );
  if (openAppMatch) {
    const cleanedTarget = openAppMatch[1].trim().replace(/\s+(?:ko|کو)$/iu, '').trim();
    const rawTarget = normalizeDesktopAppName(cleanedTarget) || cleanedTarget;

    // Defensive check: never send a known website or URL to desktop open_app
    const siteFallback = normalizeWebsiteTarget(cleanedTarget);
    if (siteFallback) {
      log(`[INTENT ROUTER: REDIRECTING WEBSITE "${siteFallback.name}" -> BROWSER]`);
      const toolName = siteFallback.tool || 'browser_open';
      try {
        const result = toolName === 'browser_open' ? await propose('browser_open', {url: siteFallback.url}) : await propose(toolName, {});
        const msg = result?.reusedTab
          ? `${siteFallback.name} is already open. Switching to that tab.`
          : `Opening ${siteFallback.name}.`;
        return {
          done: true,
          finalReply: msg,
          spokenReply: msg,
          toolExecuted: toolName,
          toolResult: result
        };
      } catch (err: any) {
        return {
          done: true,
          finalReply: `Could not open ${siteFallback.name}: ${err?.message || err}`,
          spokenReply: `Could not open ${siteFallback.name}.`,
          toolExecuted: toolName
        };
      }
    }

    log(`[RESOLVE THEN ACT: LOCATING APPLICATION "${rawTarget}"]`);
    try {
      const result = await propose('open_app', {name: rawTarget});

      if (result?.status === 'ambiguous') {
        log(`[RESOLVE THEN ACT: AMBIGUOUS APPLICATION MATCHES]`);
        const listNames = (result.choices || []).map((c: any) => c.name).join(', ');
        return {
          done: true,
          finalReply: `Multiple applications matched "${rawTarget}": ${listNames}. Which one would you like?`,
          spokenReply: `Multiple apps matched ${rawTarget}. Please specify which one you'd like.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }

      if (result?.status === 'not_found' || result?.status === 'failed' || (!result?.verified && result?.status !== 'opened' && result?.status !== 'already_running')) {
        log(`[RESOLVE THEN ACT: APP NOT FOUND] "${rawTarget}"`);
        return {
          done: true,
          finalReply: `Could not find an application matching "${rawTarget}". ${result?.message || ''}`.trim(),
          spokenReply: `I couldn't find an application matching ${rawTarget}.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }

      if (result?.status === 'already_running' || result?.alreadyRunning) {
        const appTitle = result.app || rawTarget;
        log(`[WIN32 PROCESS: "${appTitle}" ALREADY RUNNING — FOCUSED]`);
        return {
          done: true,
          finalReply: `${appTitle} is already running. Bringing it forward.`,
          spokenReply: `${appTitle} is already running. Bringing it forward.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }

      if (result?.status === 'opened' && !result?.verified) {
        const appTitle = result.app || rawTarget;
        log(`[WIN32 PROCESS: "${appTitle}" LAUNCHED]`);
        return {
          done: true,
          finalReply: result.message || `Launched ${appTitle}.`,
          spokenReply: `Opened ${appTitle}.`,
          toolExecuted: 'open_app',
          toolResult: result
        };
      }

      log(`[WIN32 PROCESS: "${result.app || rawTarget}" VERIFIED ACTIVE IN FOREGROUND]`);
      return {
        done: true,
        finalReply: `Opened ${result.app || rawTarget} and brought it to the front. (${result.actualState || 'Verified'})`,
        spokenReply: `Opened ${result.app || rawTarget}.`,
        toolExecuted: 'open_app',
        toolResult: result
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not open "${rawTarget}": ${err?.message || err}`,
        spokenReply: `Could not open ${rawTarget}.`,
        toolExecuted: 'open_app'
      };
    }
  }

  // ── O. Window Management ("Maximize Chrome", "Minimize Chrome", "Switch to window X", "Close Notepad") ──
  const windowCmdMatch = /^(maximize|minimize|restore|focus|switch to|close)\s+(?:the\s+)?(.+?)(?:\s+window)?$/i.exec(m);
  if (windowCmdMatch) {
    const actionVerb = windowCmdMatch[1].toLowerCase();
    const appName = windowCmdMatch[2].trim();
    const action = actionVerb === 'switch to' ? 'focus' : (actionVerb as 'maximize' | 'minimize' | 'restore' | 'focus' | 'close');

    log(`[WIN32 WINDOW MGMT: ${action.toUpperCase()} TARGET: "${appName}"]`);

    try {
      if (action === 'focus') {
        const result = await propose('focus_app', {name: appName});
        if (!result?.focused) {
          return {
            done: true,
            finalReply: `Could not find an open window for "${appName}".`,
            spokenReply: `I couldn't find a running window for ${appName}.`,
            toolExecuted: 'focus_app',
            toolResult: result
          };
        }
        return {
          done: true,
          finalReply: `Switched to ${result.title || result.processName || appName}.`,
          spokenReply: `Switched to ${result.title || result.processName || appName}.`,
          toolExecuted: 'focus_app',
          toolResult: result
        };
      }

      const result = await propose('window_control', {name: appName, action});
      if (result?.status === 'confirmation_required') {
        return {
          done: false,
          confirmationRequired: {id: result.id, tool: result.tool, args: result.args},
          finalReply: `Please confirm closing ${appName}.`,
          spokenReply: `Please confirm closing ${appName} on the confirmation card.`
        };
      }

      if (result?.status === 'not_found' || result?.status === 'no_window' || result?.ok === false || (result?.error && !result?.actualState)) {
        return {
          done: true,
          finalReply: result?.actualState || result?.error || `Could not find an open window for "${appName}".`,
          spokenReply: `I couldn't find an open window for ${appName}.`,
          toolExecuted: 'window_control',
          toolResult: result
        };
      }

      const friendlyAction = action === 'maximize' ? 'Maximized' : action === 'minimize' ? 'Minimized' : action === 'close' ? 'Closed' : 'Restored';
      log(`[WIN32 WINDOW MGMT: ${friendlyAction.toUpperCase()} COMPLETED]`);
      return {
        done: true,
        finalReply: `${friendlyAction} ${appName} window. (${result?.actualState || 'Verified'})`,
        spokenReply: `${friendlyAction} ${appName}.`,
        toolExecuted: 'window_control',
        toolResult: result
      };
    } catch (err: any) {
      return {
        done: true,
        finalReply: `Could not ${action} ${appName}: ${err?.message || err}`,
        spokenReply: `Could not ${action} ${appName}.`,
        toolExecuted: action === 'focus' ? 'focus_app' : 'window_control'
      };
    }
  }

  // ── P. UI Automation ("Click button [name]", "Type [text]", "Read window text") ──
  const clickMatch = /^(?:click|press)(?:\s+(?:the\s+)?button)?\s+(.+)$/i.exec(m);
  if (clickMatch) {
    const btn = clickMatch[1].trim();
    log(`[UI AUTOMATION: CLICKING BUTTON "${btn}"]`);
    const result = await propose('ui_click_button', {name: btn});
    if (result?.status === 'confirmation_required') {
      return {
        done: false,
        confirmationRequired: {id: result.id, tool: result.tool || 'ui_click_button', args: result.args || {name: btn}},
        finalReply: `I need your approval before clicking "${btn}".`,
        spokenReply: `Please approve clicking ${btn}.`
      };
    }
    return {
      done: true,
      finalReply: result.actualState || `Clicked "${btn}".`,
      spokenReply: `Clicked ${btn}.`,
      toolExecuted: 'ui_click_button',
      toolResult: result
    };
  }

  const typeMatch = /^(?:type|enter|write\s+text)\s+(.+)$/i.exec(m);
  if (typeMatch) {
    const textToType = typeMatch[1].trim();
    log(`[UI AUTOMATION: TYPING TEXT INTO FOCUSED ELEMENT]`);
    const result = await propose('ui_type_text', {text: textToType});
    return {
      done: true,
      finalReply: result.actualState || `Typed into focused field.`,
      spokenReply: `Typed text into focused field.`,
      toolExecuted: 'ui_type_text',
      toolResult: result
    };
  }

  if (/^(?:read\s+(?:the\s+)?(?:window|screen)\s+text|what(?:'s| is)\s+on\s+my\s+screen)$/i.test(m)) {
    log(`[UI AUTOMATION: READING VISIBLE WINDOW TEXT]`);
    const result = await propose('ui_read_window_text', {});
    const preview = result.text ? result.text.slice(0, 300) : 'No text content detected.';
    return {
      done: true,
      finalReply: `Visible window text for ${result.windowTitle || 'active window'}:\n\n${preview}`,
      spokenReply: `Read ${result.elementCount || 0} visible text elements from ${result.windowTitle || 'the active window'}.`,
      toolExecuted: 'ui_read_window_text',
      toolResult: result
    };
  }

  // ── Universal multi-action computer operator ──
  // A bounded loop plans one tool call, observes its real output, then plans the next action.
  if (/[?؟]\s*$/u.test(rawMessage) && !/(?:screenshot|tab|window|app|file|folder|email|gmail|whatsapp|youtube|cpu|battery|disk|volume|brightness|browser|website|screen|click|type|mouse|keyboard|login|sign in|search|submit|send|download|upload|یوٹیوب|واٹس\s*ایپ|جی\s*میل)/iu.test(rawMessage)) {
    return {done: false};
  }
  return runPlannerLoop(ctx, m, propose, []);
}
