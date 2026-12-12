import {createHash, randomUUID} from 'node:crypto';

export type WaRisk = 'CONFIRM' | 'BLOCKED';
export type WaDraft = {to: string; body: string; quotedMessageId?: string};
export type WaPending = {
  id: string;
  sourceId: number;
  expires: number;
  draft: WaDraft;
  preview: {recipient: string; to: string; body: string; replyTo?: string};
};

export const PHONE = /^[1-9]\d{6,15}$/;
export const CHAT = /^(?:[1-9]\d{6,15}@c\.us|[0-9]+(?:-[0-9]+)?@g\.us)$/;
export const MESSAGE_ID = /^[A-Za-z0-9_@.:-]{8,250}$/;
export const MAX_MESSAGE = 4000;

export function cleanDraft(to: unknown, body: unknown, quotedMessageId?: unknown): WaDraft {
  if (typeof to !== 'string' || /[\r\n\u0000-\u001f]/.test(to) || (!PHONE.test(to.replace(/[ +()-]/g, '')) && !CHAT.test(to))) {
    throw Error('Choose an exact saved chat or enter a valid international phone number');
  }
  if (typeof body !== 'string' || !body.trim() || body.length > MAX_MESSAGE || /\u0000/.test(body)) {
    throw Error('Message must contain 1–4000 characters');
  }
  if (quotedMessageId !== undefined && (typeof quotedMessageId !== 'string' || !MESSAGE_ID.test(quotedMessageId))) {
    throw Error('Invalid reply message ID');
  }
  return {
    to: CHAT.test(to) ? to : to.replace(/[ +()-]/g, ''),
    body: body.trim(),
    ...(quotedMessageId ? {quotedMessageId} : {})
  };
}

export function cleanChatId(id: unknown): string {
  if (typeof id !== 'string' || !CHAT.test(id)) throw Error('Invalid WhatsApp chat identifier');
  return id;
}

export function bounded(s: unknown, max = 300): string {
  return typeof s === 'string' ? s.slice(0, max) : '';
}

// ── SHA-256 Content Freezing for Scheduled Sends ──
export function hashWhatsAppContent(to: string, body: string): string {
  const normTo = String(to || '').trim().replace(/[ +()-]/g, '');
  const normBody = String(body || '').trim();
  return createHash('sha256').update(`whatsapp:${normTo}:${normBody}`).digest('hex');
}

export function hashGmailContent(to: string, subject: string, body: string): string {
  const normTo = String(to || '').trim().toLowerCase();
  const normSubject = String(subject || '').trim();
  const normBody = String(body || '').trim();
  return createHash('sha256').update(`gmail:${normTo}:${normSubject}:${normBody}`).digest('hex');
}

// ── Missed-Run Policy Evaluator ──
export type MissedRunPolicy = 'send_late' | 'skip' | 'ask';

export interface MissedRunDecision {
  action: 'execute_normal' | 'execute_late' | 'skip' | 'ask_user';
  delayMinutes: number;
  notice?: string;
  reason?: string;
}

export function evaluateMissedRunPolicy(
  scheduledTimeIso: string,
  currentTimeMs: number = Date.now(),
  policy: MissedRunPolicy = 'send_late',
  graceWindowMinutes: number = 60
): MissedRunDecision {
  const scheduledTime = new Date(scheduledTimeIso).getTime();
  const delayMs = currentTimeMs - scheduledTime;
  const delayMinutes = Math.max(0, Math.floor(delayMs / 60_000));

  // If on time or within 5 minute standard jitter window
  if (delayMinutes <= 5) {
    return {action: 'execute_normal', delayMinutes};
  }

  // If policy is explicitly skip
  if (policy === 'skip') {
    return {
      action: 'skip',
      delayMinutes,
      reason: `Skipped: PC was offline during scheduled window (${delayMinutes}m delay)`
    };
  }

  // If policy is ask, or if delay exceeds the grace window (Default: send late within grace window, then ask)
  if (policy === 'ask' || delayMinutes > graceWindowMinutes) {
    return {
      action: 'ask_user',
      delayMinutes,
      reason: `Task delayed by ${delayMinutes} minutes (exceeds ${graceWindowMinutes}m grace window); user confirmation required.`
    };
  }

  // Default: send late within grace window
  return {
    action: 'execute_late',
    delayMinutes,
    notice: `Executed late (+${delayMinutes}m delay after system sleep/offline; within ${graceWindowMinutes}m grace window)`
  };
}

// ── Plain Words Ban Risk Notice ──
export const WHATSAPP_BAN_RISK_NOTICE = `WhatsApp Web automation uses an unofficial browser emulator (whatsapp-web.js) that violates WhatsApp's Terms of Service. WhatsApp detects automated patterns, rapid messaging, and unofficial web sessions, which can result in temporary (24-48 hr) or permanent phone number bans without warning. To protect you, JARVIS enforces a 30 message/day cap, 3-second spacing between sends, content freeze pre-approvals, and recommends using a dedicated secondary number.`;

export class WhatsAppApprovals {
  private pending = new Map<string, WaPending>();

  prepare(sourceId: number, draft: WaDraft, recipient: string) {
    if (!Number.isInteger(sourceId) || sourceId < 0) throw Error('Invalid requester');
    const id = randomUUID();
    const p: WaPending = {
      id,
      sourceId,
      expires: Date.now() + 90_000,
      draft,
      preview: {
        recipient: bounded(recipient, 250),
        to: draft.to,
        body: draft.body,
        ...(draft.quotedMessageId ? {replyTo: draft.quotedMessageId} : {})
      }
    };
    this.pending.set(id, p);
    return {status: 'confirmation_required', id, preview: p.preview, expiresInSeconds: 90};
  }

  consume(sourceId: number, id: string, approved: boolean): {status: 'rejected'} | {status: 'approved'; draft: WaDraft} {
    const p = this.pending.get(id);
    this.pending.delete(id);
    if (!p || p.sourceId !== sourceId || Date.now() > p.expires) throw Error('WhatsApp confirmation expired or invalid');
    if (approved !== true) return {status: 'rejected'};
    return {status: 'approved', draft: p.draft};
  }

  clear() {
    this.pending.clear();
  }

  get count() {
    return this.pending.size;
  }
}
