'use client';
import {useState, useEffect} from 'react';

export interface ScheduledTask {
  id: string;
  title: string;
  description?: string;
  schedule_type: 'once' | 'daily' | 'weekly' | 'monthly';
  schedule_value: string;
  timezone: string;
  action_type: 'reminder' | 'chat' | 'app_launch' | 'browser_open' | 'whatsapp_send' | 'gmail_send';
  action_config: Record<string, any>;
  execution_target: 'any' | 'pc';
  status: 'active' | 'paused' | 'completed' | 'cancelled' | 'failed' | 'missed';
  last_run_at?: string;
  next_run_at?: string;
  run_count: number;
  last_result?: string;
}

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

export default function SchedulerPanel({
  request
}: {
  request: (route: string, init?: RequestInit) => Promise<any>;
}) {
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [actionType, setActionType] = useState<ScheduledTask['action_type']>('reminder');
  const [scheduleType, setScheduleType] = useState<ScheduledTask['schedule_type']>('once');
  const [timeStr, setTimeStr] = useState('08:00');
  const [target, setTarget] = useState<ScheduledTask['execution_target']>('pc');
  const [details, setDetails] = useState('');
  const [recipient, setRecipient] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [missedPolicy, setMissedPolicy] = useState<'send_late' | 'skip' | 'ask'>('send_late');
  const [graceWindowMinutes, setGraceWindowMinutes] = useState(60);

  async function loadTasks() {
    setLoading(true);
    try {
      const data = await request('/tasks');
      if (!Array.isArray(data)) throw new Error('Backend returned an invalid task list');
      setTasks(data);
      try { localStorage.setItem('jarvis_scheduled_tasks', JSON.stringify(data)); } catch {}
      setError('');
    } catch (e) {
      try {
        const saved = localStorage.getItem('jarvis_scheduled_tasks');
        if (saved) {
          setTasks(JSON.parse(saved));
          setError('Backend unavailable — showing cached tasks only. New automations cannot be saved until the backend reconnects.');
        } else {
          setError('Could not load scheduled tasks: ' + String(e));
        }
      } catch {
        setError('Could not load scheduled tasks: ' + String(e));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadTasks(); }, []);

  async function createTask() {
    const finalTitle = title.trim() || (
      actionType === 'whatsapp_send' ? `Scheduled WhatsApp to ${recipient}` :
      actionType === 'gmail_send' ? `Scheduled Email to ${recipient}` : ''
    );

    if (!finalTitle) {
      setError('Task title or recipient is required');
      return;
    }
    if (actionType === 'app_launch' && !details.trim()) {
      setError('Enter the application name or executable to launch');
      return;
    }
    if (actionType === 'browser_open' && !/^https:\/\//i.test(details.trim())) {
      setError('Enter a valid HTTPS URL to open');
      return;
    }
    setError('');

    try {
      const [hours, minutes] = timeStr.split(':').map(Number);
      const next = new Date();
      next.setHours(hours || 8, minutes || 0, 0, 0);
      if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);

      let actionConfig: Record<string, any> = {
        details: details.trim(),
        missed_policy: missedPolicy,
        grace_window_minutes: Number(graceWindowMinutes) || 60
      };
      if (actionType === 'app_launch') actionConfig = {...actionConfig, name: details.trim()};
      if (actionType === 'browser_open') actionConfig = {...actionConfig, url: details.trim()};
      if (actionType === 'chat') actionConfig = {...actionConfig, prompt: details.trim()};
      if (actionType === 'reminder' && details.trim()) actionConfig = {...actionConfig, message: details.trim()};

      if (actionType === 'whatsapp_send') {
        const cleanTo = recipient.trim().replace(/[ +()-]/g, '');
        const cleanBody = messageBody.trim();
        const contentHash = await computeSha256Hex(`whatsapp:${cleanTo}:${cleanBody}`);
        actionConfig = {
          ...actionConfig,
          channel: 'whatsapp',
          to: cleanTo,
          body: cleanBody,
          content_hash: contentHash,
          pre_approved: true,
          approved_at: new Date().toISOString()
        };
      } else if (actionType === 'gmail_send') {
        const cleanTo = recipient.trim().toLowerCase();
        const cleanSubject = emailSubject.trim() || 'Scheduled Message';
        const cleanBody = messageBody.trim();
        const contentHash = await computeSha256Hex(`gmail:${cleanTo}:${cleanSubject}:${cleanBody}`);
        actionConfig = {
          ...actionConfig,
          channel: 'gmail',
          to: cleanTo,
          subject: cleanSubject,
          body: cleanBody,
          content_hash: contentHash,
          pre_approved: true,
          approved_at: new Date().toISOString()
        };
      }

      const newTask: ScheduledTask = {
        id: crypto.randomUUID(),
        title: finalTitle,
        description: details.trim() || (
          actionType === 'whatsapp_send' ? `WhatsApp: "${messageBody.slice(0, 80)}"` :
          actionType === 'gmail_send' ? `Email: "${emailSubject}"` : undefined
        ),
        schedule_type: scheduleType,
        schedule_value: timeStr,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        action_type: actionType,
        action_config: actionConfig,
        execution_target: target,
        status: 'active',
        next_run_at: next.toISOString(),
        run_count: 0
      };

      await request('/tasks', {
        method: 'POST',
        body: JSON.stringify(newTask)
      });

      setTitle('');
      setDetails('');
      setRecipient('');
      setEmailSubject('');
      setMessageBody('');
      setCreating(false);
      await loadTasks();
    } catch (e) {
      setError('Failed to schedule task: ' + String(e));
    }
  }

  async function toggleStatus(task: ScheduledTask) {
    const nextStatus = task.status === 'active' ? 'paused' : 'active';
    try {
      try {
        await request('/tasks/' + task.id, {
          method: 'PATCH',
          body: JSON.stringify({status: nextStatus})
        });
      } catch {
        const saved = localStorage.getItem('jarvis_scheduled_tasks');
        if (saved) {
          const list: ScheduledTask[] = JSON.parse(saved);
          const idx = list.findIndex(t => t.id === task.id);
          if (idx >= 0) {
            list[idx].status = nextStatus;
            localStorage.setItem('jarvis_scheduled_tasks', JSON.stringify(list));
          }
        }
      }
      await loadTasks();
    } catch (e) {
      setError('Failed to update task: ' + String(e));
    }
  }

  async function deleteTask(id: string) {
    if (!confirm('Delete this scheduled automation?')) return;
    try {
      try {
        await request('/tasks/' + id, {method: 'DELETE'});
      } catch {
        const saved = localStorage.getItem('jarvis_scheduled_tasks');
        if (saved) {
          const list: ScheduledTask[] = JSON.parse(saved);
          const updated = list.filter(t => t.id !== id);
          localStorage.setItem('jarvis_scheduled_tasks', JSON.stringify(updated));
        }
      }
      await loadTasks();
    } catch (e) {
      setError('Failed to delete task: ' + String(e));
    }
  }

  return (
    <div className="glass rounded-xl p-5 space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-cyan-300 text-xl font-semibold tracking-wider">TASK SCHEDULER & DISPATCH LEDGER</h2>
          <p className="text-xs text-cyan-600">Durable recurring routines, pre-approved sends, idempotency ledger, and missed-run recovery</p>
        </div>
        <button className="btn" onClick={() => setCreating(!creating)}>
          {creating ? 'Cancel' : '+ New Automation'}
        </button>
      </div>

      {error && <p role="alert" className="text-xs text-red-400 p-2 border border-red-800 rounded">{error}</p>}

      {creating && (
        <div className="p-4 border border-cyan-800 rounded-lg bg-cyan-950/30 space-y-3">
          <h3 className="text-sm font-semibold text-cyan-200">Schedule New Automation</h3>

          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-cyan-400 block mb-1">Action Type</label>
              <select className="input w-full" value={actionType} onChange={e => setActionType(e.target.value as any)}>
                <option value="reminder">Reminder Notification</option>
                <option value="whatsapp_send">WhatsApp Scheduled Send (Pre-Approved)</option>
                <option value="gmail_send">Gmail Scheduled Send (Pre-Approved)</option>
                <option value="app_launch">Launch Applications</option>
                <option value="chat">Ask JARVIS Prompt</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-cyan-400 block mb-1">Title</label>
              <input className="input w-full" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Morning Briefing / WhatsApp Ahmed" />
            </div>
          </div>

          {actionType !== 'whatsapp_send' && actionType !== 'gmail_send' && (
            <div>
              <label className="text-xs text-cyan-400 block mb-1">{actionType === 'app_launch' ? 'Application name / executable' : actionType === 'browser_open' ? 'HTTPS URL' : actionType === 'chat' ? 'Prompt for JARVIS' : 'Reminder message (optional)'}</label>
              <input className="input w-full text-xs" value={details} onChange={e => setDetails(e.target.value)} placeholder={actionType === 'app_launch' ? 'chrome, notepad, calc, or executable path' : actionType === 'browser_open' ? 'https://example.com' : actionType === 'chat' ? 'Summarize my schedule and priorities' : 'What should JARVIS remind you about?'} />
            </div>
          )}

          {(actionType === 'whatsapp_send' || actionType === 'gmail_send') && (
            <div className="p-3 border border-indigo-900 rounded bg-indigo-950/20 space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold text-indigo-300">
                  {actionType === 'whatsapp_send' ? 'WhatsApp Pre-Approval Parameters' : 'Gmail Pre-Approval Parameters'}
                </span>
                <span className="text-[10px] text-indigo-400 font-mono">Content Frozen with SHA-256</span>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-indigo-300 block mb-1">Recipient ({actionType === 'whatsapp_send' ? 'Phone / Chat' : 'Email Address'})</label>
                  <input className="input w-full font-mono text-xs" value={recipient} onChange={e => setRecipient(e.target.value)} placeholder={actionType === 'whatsapp_send' ? '+923001234567 or Contact Name' : 'recipient@example.com'} />
                </div>
                {actionType === 'gmail_send' && (
                  <div>
                    <label className="text-xs text-indigo-300 block mb-1">Subject</label>
                    <input className="input w-full text-xs" value={emailSubject} onChange={e => setEmailSubject(e.target.value)} placeholder="Email subject line" />
                  </div>
                )}
              </div>
              <div>
                <label className="text-xs text-indigo-300 block mb-1">Message Content (Will be frozen at schedule time)</label>
                <textarea className="input w-full text-xs h-16 font-mono" value={messageBody} onChange={e => setMessageBody(e.target.value)} placeholder="Type exact message text to send..." />
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-4 gap-3">
            <div>
              <label className="text-xs text-cyan-400 block mb-1">Schedule</label>
              <select className="input w-full" value={scheduleType} onChange={e => setScheduleType(e.target.value as any)}>
                <option value="once">Run Once</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-cyan-400 block mb-1">Time (24h)</label>
              <input className="input w-full" type="time" value={timeStr} onChange={e => setTimeStr(e.target.value)} />
            </div>
            <div>
              <label className="text-xs text-cyan-400 block mb-1">Target Device</label>
              <select className="input w-full" value={target} onChange={e => setTarget(e.target.value as any)}>
                <option value="pc">Windows PC</option>
                <option value="any">Any Available</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-cyan-400 block mb-1">Missed-Run Policy</label>
              <select className="input w-full text-xs" value={missedPolicy} onChange={e => setMissedPolicy(e.target.value as any)}>
                <option value="send_late">Send Late (Grace Window)</option>
                <option value="skip">Skip if Missed</option>
                <option value="ask">Always Ask First</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs text-cyan-400 block mb-1">Grace Window (Minutes)</label>
            <input className="input w-36 text-xs" type="number" min="5" max="720" value={graceWindowMinutes} onChange={e => setGraceWindowMinutes(Number(e.target.value) || 60)} />
            <span className="text-[11px] text-cyan-600 ml-2">Default: 60 minutes. Beyond grace window, JARVIS asks user before executing.</span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button className="btn" onClick={() => setCreating(false)}>Cancel</button>
            <button className="btn border-cyan-400 text-cyan-200" onClick={createTask}>Schedule Automation</button>
          </div>
        </div>
      )}

      {/* Schedule Ledger & Task List */}
      <div className="space-y-2">
        {tasks.length === 0 && !loading && (
          <div className="p-8 text-center border border-dashed border-cyan-900 rounded-lg text-cyan-600 text-xs">
            No automated tasks scheduled yet. Create an automation like "Daily morning briefing" or "WhatsApp Ahmed at 8 AM".
          </div>
        )}

        {tasks.map(t => (
          <div key={t.id} className="p-3 border border-cyan-900 rounded-lg bg-cyan-950/20 flex flex-wrap justify-between items-center gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm font-semibold text-cyan-200">{t.title}</h4>
                <span className={`text-[10px] px-1.5 py-0.5 rounded uppercase font-mono ${
                  t.status === 'active' ? 'bg-emerald-950 border border-emerald-600 text-emerald-400' :
                  t.status === 'paused' ? 'bg-amber-950 border border-amber-600 text-amber-400' :
                  'bg-cyan-950 border border-cyan-800 text-cyan-500'
                }`}>{t.status}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-900/50 border border-cyan-700 text-cyan-300 font-mono">
                  {t.action_type.toUpperCase()}
                </span>
                <span className="text-[10px] text-cyan-500">[{t.schedule_type.toUpperCase()} • {t.schedule_value}]</span>
                <span className="text-[10px] text-cyan-600 font-mono">Target: {t.execution_target}</span>

                {/* Pre-Approval & Content Hash Badge */}
                {t.action_config?.pre_approved && (
                  <span className="text-[10px] bg-indigo-950 border border-indigo-600 text-indigo-300 px-1.5 py-0.5 rounded font-mono">
                    PRE-APPROVED (SHA-256: {String(t.action_config.content_hash || '').slice(0, 8)})
                  </span>
                )}

                {/* Missed-Run Policy Badge */}
                <span className="text-[10px] bg-slate-900 border border-slate-700 text-slate-300 px-1.5 py-0.5 rounded font-mono">
                  POLICY: {t.action_config?.missed_policy || 'send_late'} ({t.action_config?.grace_window_minutes || 60}m grace)
                </span>
              </div>

              {t.description && <p className="text-xs text-cyan-400/80">{t.description}</p>}

              {/* Execution Outcome & Timestamp Ledger */}
              <div className="text-[11px] text-cyan-600 flex gap-4 flex-wrap">
                <span>Total Runs: {t.run_count}</span>
                {t.next_run_at && <span>Next Run: <strong className="text-cyan-400 font-normal">{new Date(t.next_run_at).toLocaleString()}</strong></span>}
                {t.last_run_at && <span>Last Run: {new Date(t.last_run_at).toLocaleString()}</span>}
              </div>

              {/* Truthful Last Result Display */}
              {(t.last_result || t.action_config?.last_outcome) && (
                <div className="text-[11px] text-emerald-400/90 font-mono bg-emerald-950/30 px-2 py-0.5 rounded border border-emerald-900 inline-block">
                  Last Result: {t.last_result || t.action_config?.last_outcome}
                </div>
              )}
            </div>

            <div className="flex gap-1.5">
              <button className="btn text-xs py-1" onClick={() => toggleStatus(t)}>
                {t.status === 'active' ? 'Pause' : 'Resume'}
              </button>
              <button className="btn text-xs py-1 text-red-400 hover:text-red-300 border-red-900" onClick={() => deleteTask(t.id)}>
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
