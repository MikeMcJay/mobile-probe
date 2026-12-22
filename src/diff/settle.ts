import type { GrayscaleFrame } from '../types.js';

export interface SettleOptions {
  /** Max time to wait for frames to stop changing (ms). */
  timeoutMs?: number;
  /** Minimum delay between consecutive frame captures (ms). */
  intervalMs?: number;
  /** Changed pixel % below which two consecutive frames count as settled. */
  thresholdPct?: number;
  /** Per-pixel grayscale delta (0-255) required to count a pixel as changed. */
  pixelThreshold?: number;
}

export interface SettleResult {
  png: Buffer;
  frame: GrayscaleFrame;
  settled: boolean;
  settledInMs: number;
  framesCaptured: number;
  lastDiffPct: number;
}

/**
 * Fast pixel-change percentage between two downscaled grayscale frames
 * (skips motion vector estimation so settle polling stays cheap).
 */
export function computeFrameChangePct(
  before: GrayscaleFrame,
  after: GrayscaleFrame,
  pixelThreshold = 12
): number {
  const width = Math.min(before.width, after.width);
  const height = Math.min(before.height, after.height);
  const totalPixels = width * height;
  if (totalPixels === 0) return 0;

  let changed = 0;
  for (let y = 0; y < height; y++) {
    const rowA = y * before.width;
    const rowB = y * after.width;
    for (let x = 0; x < width; x++) {
      if (Math.abs(before.data[rowA + x] - after.data[rowB + x]) > pixelThreshold) {
        changed++;
      }
    }
  }

  return Math.round((changed / totalPixels) * 10000) / 100;
}

/**
 * Polls frames until two consecutive captures differ by at most `thresholdPct`
 * or `timeoutMs` elapses. Returns the final settled (or latest) frame along
 * with the measured `settledInMs`.
 */
export async function waitUntilSettled(
  captureFrame: () => Promise<{ png: Buffer; frame: GrayscaleFrame }>,
  options: SettleOptions = {},
  sleepFn: (ms: number) => Promise<void> = defaultSleep,
  nowFn: () => number = Date.now
): Promise<SettleResult> {
  const timeoutMs = options.timeoutMs ?? 4000;
  const intervalMs = options.intervalMs ?? 120;
  const thresholdPct = options.thresholdPct ?? 0.5;
  const pixelThreshold = options.pixelThreshold ?? 12;

  const start = nowFn();
  let prev = await captureFrame();
  let framesCaptured = 1;
  let lastDiffPct = 100;

  while (framesCaptured < 2 || nowFn() - start < timeoutMs) {
    if (intervalMs > 0) {
      await sleepFn(intervalMs);
    }
    const curr = await captureFrame();
    framesCaptured++;
    lastDiffPct = computeFrameChangePct(prev.frame, curr.frame, pixelThreshold);
    prev = curr;

    if (lastDiffPct <= thresholdPct) {
      return {
        png: curr.png,
        frame: curr.frame,
        settled: true,
        settledInMs: nowFn() - start,
        framesCaptured,
        lastDiffPct,
      };
    }
  }

  return {
    png: prev.png,
    frame: prev.frame,
    settled: false,
    settledInMs: nowFn() - start,
    framesCaptured,
    lastDiffPct,
  };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
