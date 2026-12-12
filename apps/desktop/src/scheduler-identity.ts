export interface ScheduledTaskIdentityInput {
  id: string;
  next_run_at?: string | null;
  pending_run_id?: string | null;
  retry_count?: number | null;
}

/** Stable occurrence identity across retries; retry backoff may change next_run_at. */
export function getTaskRunId(task: ScheduledTaskIdentityInput): string {
  const pending = typeof task.pending_run_id === 'string' ? task.pending_run_id.trim() : '';
  if (pending) return pending;
  const scheduledAt = task.next_run_at ? new Date(task.next_run_at).toISOString() : 'unscheduled';
  return `${task.id}:${scheduledAt}`;
}

/** Each retry receives a distinct attempt ID while retaining the same run ID. */
export function getTaskAttemptId(task: ScheduledTaskIdentityInput): string {
  const retry = Math.max(0, Math.trunc(Number(task.retry_count) || 0));
  return `${getTaskRunId(task)}:attempt:${retry}`;
}
