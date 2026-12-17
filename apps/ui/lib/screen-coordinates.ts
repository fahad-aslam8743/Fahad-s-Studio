export interface ScreenshotPointMapping {
  x: number;
  y: number;
  frameWidth: number;
  frameHeight: number;
  sourceWidth: number;
  sourceHeight: number;
  originX: number;
  originY: number;
}

/**
 * Convert a model point in the resized screenshot into physical desktop
 * coordinates for the selected monitor. Out-of-frame points are rejected
 * rather than clamped to avoid accidental clicks on a nearby control.
 */
export function mapScreenshotPointToScreen(point: ScreenshotPointMapping): {x: number; y: number} {
  const positive = [point.frameWidth, point.frameHeight, point.sourceWidth, point.sourceHeight];
  if (!positive.every(value => Number.isFinite(value) && value > 0)) {
    throw new Error('Screenshot dimensions must be positive finite numbers.');
  }
  if (![point.x, point.y, point.originX, point.originY].every(Number.isFinite)) {
    throw new Error('Screenshot coordinates and monitor origin must be finite numbers.');
  }
  if (point.x < 0 || point.y < 0 || point.x >= point.frameWidth || point.y >= point.frameHeight) {
    throw new Error('Mouse coordinates must be inside the latest shared screenshot.');
  }
  return {
    x: Math.round(point.originX + point.x * point.sourceWidth / point.frameWidth),
    y: Math.round(point.originY + point.y * point.sourceHeight / point.frameHeight)
  };
}
