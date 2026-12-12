import fs from 'node:fs/promises';
import path from 'node:path';
import {app} from 'electron';

export type NotificationSource = 'toast' | 'gmail' | 'whatsapp' | 'system';
export type NotificationPriority = 'urgent' | 'high' | 'medium' | 'low';

export interface NotificationItem {
  id: string;
  source: NotificationSource;
  sender: string;
  title: string;
  body: string;
  timestamp: string;
  priority: NotificationPriority;
  read: boolean;
  metadata?: Record<string, any>;
}

function getStorePath(): string {
  try {
    return path.join(app.getPath('userData'), 'smart-notifications.json');
  } catch {
    return path.join(process.cwd(), 'smart-notifications.json');
  }
}

/**
 * Classifies notification priority based on urgency keywords, sender prominence, and event semantics.
 */
export function classifyNotificationPriority(
  source: NotificationSource,
  sender: string,
  title: string,
  body: string
): NotificationPriority {
  const text = `${sender} ${title} ${body}`.toLowerCase();

  // 1. Urgent keywords (Security, System Failure, Critical Alerts)
  if (/\b(?:urgent|asap|emergency|critical|fatal|security alert|account breach|unauthorized|failed to send|immediately|code red)\b/i.test(text)) {
    return 'urgent';
  }

  // 2. High priority (Direct WhatsApp, Scheduled Task Reminders, Direct Inquiries)
  if (source === 'whatsapp' || /\b(?:meeting|deadline|schedule|reminder|important|action required|approval needed|invoice|payment)\b/i.test(text)) {
    return 'high';
  }

  // 3. Low priority (Promotions, Social Updates, Newsletters, Low-risk system diagnostics)
  if (/\b(?:newsletter|unsubscribe|promo|discount|digest|marketing|sale|weekly update|no-reply|noreply|notification only)\b/i.test(text)) {
    return 'low';
  }

  // 4. Default: Medium priority
  return 'medium';
}

export class SmartNotificationManager {
  private notifications: NotificationItem[] = [];
  private dndEnabled = false;
  private maxItems = 100;

  private loaded = false;

  async load(): Promise<void> {
    // Load from disk once. After that memory is the source of truth, so a missing or
    // unreadable file can never wipe notifications that were just added.
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await fs.readFile(getStorePath(), 'utf8');
      const data = JSON.parse(raw);
      if (Array.isArray(data.notifications)) this.notifications = data.notifications;
      if (typeof data.dndEnabled === 'boolean') this.dndEnabled = data.dndEnabled;
    } catch {
      // first run or corrupt file: start empty
    }
  }

  async save(): Promise<void> {
    try {
      const p = getStorePath();
      await fs.mkdir(path.dirname(p), {recursive: true});
      await fs.writeFile(
        p,
        JSON.stringify({notifications: this.notifications, dndEnabled: this.dndEnabled}, null, 2),
        {mode: 0o600}
      );
    } catch (err) {
      console.warn('[SmartNotifications] Save error:', err);
    }
  }

  getDnd(): boolean {
    return this.dndEnabled;
  }

  async setDnd(enabled: boolean): Promise<boolean> {
    this.dndEnabled = enabled;
    await this.save();
    return this.dndEnabled;
  }

  async addNotification(
    source: NotificationSource,
    sender: string,
    title: string,
    body: string,
    metadata?: Record<string, any>
  ): Promise<NotificationItem> {
    await this.load();
    const priority = classifyNotificationPriority(source, sender, title, body);
    const item: NotificationItem = {
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      source,
      sender: sender.trim() || 'System',
      title: title.trim(),
      body: body.trim(),
      timestamp: new Date().toISOString(),
      priority,
      read: false,
      metadata
    };

    // Prepend new notification
    this.notifications.unshift(item);
    if (this.notifications.length > this.maxItems) {
      this.notifications = this.notifications.slice(0, this.maxItems);
    }

    await this.save();
    return item;
  }

  async list(filter?: {unreadOnly?: boolean; source?: NotificationSource}): Promise<NotificationItem[]> {
    await this.load();
    return this.notifications.filter(n => {
      if (filter?.unreadOnly && n.read) return false;
      if (filter?.source && n.source !== filter.source) return false;
      return true;
    });
  }

  async markRead(id: string): Promise<boolean> {
    await this.load();
    const item = this.notifications.find(n => n.id === id);
    if (!item) return false;
    item.read = true;
    await this.save();
    return true;
  }

  async markAllRead(): Promise<void> {
    await this.load();
    this.notifications.forEach(n => {n.read = true;});
    await this.save();
  }

  async dismiss(id: string): Promise<boolean> {
    await this.load();
    const idx = this.notifications.findIndex(n => n.id === id);
    if (idx === -1) return false;
    this.notifications.splice(idx, 1);
    await this.save();
    return true;
  }

  async clear(): Promise<void> {
    this.notifications = [];
    await this.save();
  }

  /**
   * Generates a concise, prioritized spoken digest responding to "What did I miss?".
   */
  async generateSpokenDigest(): Promise<{
    spoken: string;
    totalUnread: number;
    urgentCount: number;
    highCount: number;
    items: NotificationItem[];
  }> {
    await this.load();
    const unread = this.notifications.filter(n => !n.read);

    if (unread.length === 0) {
      return {
        spoken: 'You are all caught up, sir. No unread notifications.',
        totalUnread: 0,
        urgentCount: 0,
        highCount: 0,
        items: []
      };
    }

    const urgent = unread.filter(n => n.priority === 'urgent');
    const high = unread.filter(n => n.priority === 'high');
    const medium = unread.filter(n => n.priority === 'medium');

    let spoken = `Sir, you have ${unread.length} unread notification${unread.length > 1 ? 's' : ''}. `;

    if (urgent.length > 0) {
      spoken += `Urgent: ${urgent.map(u => `${u.sender}: ${u.title}`).join('. ')}. `;
    }

    if (high.length > 0) {
      const topHigh = high.slice(0, 3);
      spoken += `High priority: ${topHigh.map(h => `${h.source === 'whatsapp' ? 'WhatsApp from ' : ''}${h.sender} regarding ${h.title}`).join('. ')}. `;
    } else if (medium.length > 0) {
      const topMed = medium.slice(0, 2);
      spoken += `Recent messages from ${topMed.map(m => m.sender).join(' and ')}. `;
    }

    if (this.dndEnabled) {
      spoken += 'Do Not Disturb mode is currently active.';
    }

    return {
      spoken: spoken.trim(),
      totalUnread: unread.length,
      urgentCount: urgent.length,
      highCount: high.length,
      items: unread
    };
  }
}

export const defaultNotificationManager = new SmartNotificationManager();
