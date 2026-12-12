export interface ScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

export const DEFAULT_BOTTOM_THRESHOLD_PX = 72;

export function getDistanceFromBottom(metrics: ScrollMetrics): number {
  const scrollHeight = Number(metrics?.scrollHeight) || 0;
  const scrollTop = Number(metrics?.scrollTop) || 0;
  const clientHeight = Number(metrics?.clientHeight) || 0;
  return Math.max(0, scrollHeight - scrollTop - clientHeight);
}

export function isNearBottom(metrics: ScrollMetrics, thresholdPx = DEFAULT_BOTTOM_THRESHOLD_PX): boolean {
  return getDistanceFromBottom(metrics) <= thresholdPx;
}

export function computeNextContainerScrollTop(
  metrics: ScrollMetrics,
  wasNearBottom: boolean,
  forceBottom = false
): number {
  if (forceBottom || wasNearBottom) {
    return Math.max(0, Number(metrics?.scrollHeight) || 0);
  }
  return Math.max(0, Number(metrics?.scrollTop) || 0);
}
