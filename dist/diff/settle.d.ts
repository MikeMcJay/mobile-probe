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
export declare function computeFrameChangePct(before: GrayscaleFrame, after: GrayscaleFrame, pixelThreshold?: number): number;
/**
 * Polls frames until two consecutive captures differ by at most `thresholdPct`
 * or `timeoutMs` elapses. Returns the final settled (or latest) frame along
 * with the measured `settledInMs`.
 */
export declare function waitUntilSettled(captureFrame: () => Promise<{
    png: Buffer;
    frame: GrayscaleFrame;
}>, options?: SettleOptions, sleepFn?: (ms: number) => Promise<void>, nowFn?: () => number): Promise<SettleResult>;
