// Restart policy for the local wake-word sidecar. Pure logic so it can be unit-tested without Electron.

export const WAKE_MIN_THRESHOLD = 0.45; // keep in sync with scripts/wake-engine/wake_gate.py
export const WAKE_MAX_THRESHOLD = 0.95;
export const WAKE_DEFAULT_THRESHOLD = 0.60;

export function clampWakeThreshold(value: unknown, fallback = WAKE_DEFAULT_THRESHOLD): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(WAKE_MIN_THRESHOLD, Math.min(WAKE_MAX_THRESHOLD, n));
}

/** Exit codes of openwakeword_service.py that a restart can never fix. */
const FATAL_EXIT_CODES = new Set([2 /* deps missing */, 3 /* model load failed */, 5 /* self-test failed */]);

export type WakeExitDecision =
  | {action: 'restart'; delayMs: number; attempt: number}
  | {action: 'give_up'; reason: 'intentional' | 'fatal' | 'too_many_failures'; message: string};

export class WakeRestartPolicy {
  private attempts = 0;
  constructor(
    private readonly delaysMs: number[] = [1000, 2000, 5000, 10000, 30000],
    private readonly stableUptimeMs = 30000
  ) {}

  reset(): void { this.attempts = 0; }

  onExit(info: {code: number | null; intentional: boolean; uptimeMs: number}): WakeExitDecision {
    if (info.intentional) return {action: 'give_up', reason: 'intentional', message: 'Wake engine stopped.'};
    if (info.code !== null && FATAL_EXIT_CODES.has(info.code)) {
      return {action: 'give_up', reason: 'fatal', message: 'The wake engine cannot start (missing dependencies or model files). Re-run the wake engine installer. Push-to-Talk (Alt+M) still works.'};
    }
    if (info.uptimeMs >= this.stableUptimeMs) this.attempts = 0; // it ran fine for a while; this is a fresh failure
    if (this.attempts >= this.delaysMs.length) {
      return {action: 'give_up', reason: 'too_many_failures', message: 'The wake engine keeps stopping, so it was turned off. Check your microphone, then restart JARVIS. Push-to-Talk (Alt+M) still works.'};
    }
    const delayMs = this.delaysMs[this.attempts];
    this.attempts += 1;
    return {action: 'restart', delayMs, attempt: this.attempts};
  }
}
