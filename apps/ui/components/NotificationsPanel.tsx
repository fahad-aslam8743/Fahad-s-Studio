'use client';
import {useEffect, useState} from 'react';

export interface NotificationItem {
  id: string;
  source: 'toast' | 'gmail' | 'whatsapp' | 'system';
  sender: string;
  title: string;
  body: string;
  timestamp: string;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  read: boolean;
}

interface NotificationsPanelProps {
  native?: {
    notificationsList?: (filter?: unknown) => Promise<NotificationItem[]>;
    notificationsDismiss?: (id: string) => Promise<boolean>;
    notificationsMarkRead?: (id: string) => Promise<boolean>;
    notificationsMarkAllRead?: () => Promise<any>;
    notificationsGetDnd?: () => Promise<boolean>;
    notificationsSetDnd?: (enabled: boolean) => Promise<boolean>;
    notificationsDigest?: () => Promise<{spoken: string; totalUnread: number; urgentCount: number; highCount: number}>;
    onNotificationNew?: (handler: (item: NotificationItem) => void) => () => void;
  };
  onSpeak?: (text: string) => void;
}

export default function NotificationsPanel({
  native,
  onSpeak
}: NotificationsPanelProps) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [filterSource, setFilterSource] = useState<string>('all');
  const [dndEnabled, setDndEnabled] = useState(false);
  const [digestText, setDigestText] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadData() {
    if (!native) return;
    try {
      if (native.notificationsList) {
        const list = await native.notificationsList();
        if (Array.isArray(list)) setNotifications(list);
      }
      if (native.notificationsGetDnd) {
        const dnd = await native.notificationsGetDnd();
        setDndEnabled(Boolean(dnd));
      }
    } catch {}
  }

  useEffect(() => {
    void loadData();
    if (native?.onNotificationNew) {
      const unsub = native.onNotificationNew(item => {
        setNotifications(prev => [item, ...prev.filter(n => n.id !== item.id)]);
      });
      return () => unsub();
    }
  }, [native]);

  async function handleToggleDnd() {
    const next = !dndEnabled;
    setDndEnabled(next);
    if (native?.notificationsSetDnd) {
      await native.notificationsSetDnd(next);
    }
  }

  async function handleSpokenDigest() {
    setBusy(true);
    try {
      if (native?.notificationsDigest) {
        const res = await native.notificationsDigest();
        setDigestText(res.spoken);
        if (onSpeak) onSpeak(res.spoken);
      } else {
        const unreadCount = notifications.filter(n => !n.read).length;
        const msg = unreadCount === 0
          ? 'You are all caught up, sir. No unread notifications.'
          : `Sir, you have ${unreadCount} unread notification${unreadCount > 1 ? 's' : ''}.`;
        setDigestText(msg);
        if (onSpeak) onSpeak(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDismiss(id: string) {
    setNotifications(prev => prev.filter(n => n.id !== id));
    if (native?.notificationsDismiss) {
      await native.notificationsDismiss(id);
    }
  }

  async function handleMarkRead(id: string) {
    setNotifications(prev => prev.map(n => n.id === id ? {...n, read: true} : n));
    if (native?.notificationsMarkRead) {
      await native.notificationsMarkRead(id);
    }
  }

  async function handleMarkAllRead() {
    setNotifications(prev => prev.map(n => ({...n, read: true})));
    if (native?.notificationsMarkAllRead) {
      await native.notificationsMarkAllRead();
    }
  }

  const filtered = notifications.filter(n => {
    if (filterSource === 'all') return true;
    return n.source === filterSource;
  });

  const unreadCount = notifications.filter(n => !n.read).length;

  return (
    <div className="glass rounded-xl p-5 space-y-5">
      {/* Header with DND Toggle and Spoken Digest Action */}
      <div className="flex flex-wrap justify-between items-center border-b border-cyan-800/40 pb-3 gap-3">
        <div>
          <h2 className="text-cyan-300 text-xl font-bold tracking-wider flex items-center gap-2">
            <span>🔔 SMART NOTIFICATIONS HUB</span>
            {unreadCount > 0 && (
              <span className="bg-red-950 text-red-300 border border-red-700 text-xs px-2 py-0.5 rounded-full font-mono">
                {unreadCount} NEW
              </span>
            )}
          </h2>
          <p className="text-xs text-gray-400">
            Unified ingestion: Windows Toasts, Gmail sync, WhatsApp Web &amp; system priority classifier
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Do Not Disturb Toggle */}
          <button
            className={`btn text-xs px-3 py-1.5 flex items-center gap-1.5 font-semibold ${
              dndEnabled
                ? 'bg-amber-950/80 border-amber-600 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
                : 'bg-black/40 border-cyan-800 text-cyan-300'
            }`}
            onClick={() => void handleToggleDnd()}
          >
            <span>{dndEnabled ? '🌙 DND Active (Muted)' : '🔔 Alerts Active'}</span>
          </button>

          {/* Spoken Digest Button ("What did I miss?") */}
          <button
            className="btn text-xs bg-cyan-900 hover:bg-cyan-800 text-cyan-200 border-cyan-500 font-bold px-3 py-1.5"
            disabled={busy}
            onClick={() => void handleSpokenDigest()}
          >
            🔊 "What Did I Miss?" (Spoken Digest)
          </button>
        </div>
      </div>

      {/* Spoken Digest Telemetry Banner */}
      {digestText && (
        <div role="status" className="bg-cyan-950/70 border border-cyan-600 p-3 rounded-lg text-xs space-y-1">
          <div className="flex justify-between items-center text-cyan-300 font-bold">
            <span>SPOKEN AUDIO DIGEST</span>
            <button className="text-gray-400 hover:text-white" onClick={() => setDigestText('')}>✕</button>
          </div>
          <p className="text-gray-200">{digestText}</p>
        </div>
      )}

      {/* Filters and Batch Actions */}
      <div className="flex flex-wrap justify-between items-center text-xs gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-gray-400 font-medium">Source:</span>
          {['all', 'whatsapp', 'gmail', 'toast', 'system'].map(src => (
            <button
              key={src}
              className={`px-2.5 py-1 rounded capitalize ${
                filterSource === src
                  ? 'bg-cyan-700 text-white font-bold'
                  : 'bg-black/30 border border-cyan-900/60 text-gray-400 hover:text-gray-200'
              }`}
              onClick={() => setFilterSource(src)}
            >
              {src}
            </button>
          ))}
        </div>

        {unreadCount > 0 && (
          <button
            className="text-cyan-400 hover:text-cyan-300 underline font-medium text-xs"
            onClick={() => void handleMarkAllRead()}
          >
            Mark all {unreadCount} as read
          </button>
        )}
      </div>

      {/* Notification Stream Ledger */}
      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="text-center py-10 text-xs text-gray-500 border border-dashed border-gray-800 rounded-lg">
            No notifications in this view. All caught up, sir.
          </div>
        ) : (
          filtered.map(item => {
            const isUrgent = item.priority === 'urgent';
            const isHigh = item.priority === 'high';
            const isMed = item.priority === 'medium';

            const borderClass = isUrgent
              ? 'border-red-600 bg-red-950/20'
              : isHigh
              ? 'border-amber-600/80 bg-amber-950/20'
              : isMed
              ? 'border-cyan-800/80 bg-cyan-950/20'
              : 'border-gray-800 bg-black/30';

            const badgeColor = isUrgent
              ? 'bg-red-950 text-red-300 border-red-700'
              : isHigh
              ? 'bg-amber-950 text-amber-300 border-amber-700'
              : isMed
              ? 'bg-cyan-950 text-cyan-300 border-cyan-700'
              : 'bg-gray-900 text-gray-400 border-gray-700';

            return (
              <div
                key={item.id}
                className={`p-3.5 rounded-lg border transition-all ${borderClass} ${!item.read ? 'ring-1 ring-cyan-500/30' : 'opacity-80'}`}
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase ${badgeColor}`}>
                      {item.priority}
                    </span>
                    <span className="text-[11px] font-semibold text-cyan-300 uppercase">
                      [{item.source}] {item.sender}
                    </span>
                    {!item.read && (
                      <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"></span>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-gray-500">
                    {new Date(item.timestamp).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'})}
                  </span>
                </div>

                <div className="mt-1.5 space-y-0.5">
                  <h4 className="text-xs font-semibold text-gray-100">{item.title}</h4>
                  <p className="text-xs text-gray-300 leading-relaxed">{item.body}</p>
                </div>

                <div className="flex justify-end gap-3 mt-2 pt-1 border-t border-cyan-950/60 text-[11px]">
                  {!item.read && (
                    <button
                      className="text-cyan-400 hover:text-cyan-200"
                      onClick={() => void handleMarkRead(item.id)}
                    >
                      Mark read
                    </button>
                  )}
                  <button
                    className="text-red-400/80 hover:text-red-300"
                    onClick={() => void handleDismiss(item.id)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
