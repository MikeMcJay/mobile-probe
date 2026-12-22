import type { FrameDiffResult, GrayscaleFrame, Rect, SwipeDirection } from '../types.js';
export interface DecodeOptions {
    /** Max width used for diffing & motion analysis (keeps memory small). */
    maxWidth?: number;
    /** Optional region of interest in original pixel coordinates. */
    region?: Rect;
}
export interface CompareOptions {
    /** Per-pixel grayscale delta (0-255) required to count as changed. */
    pixelThreshold?: number;
    /** Expected swipe direction (finger movement direction). */
    expectedDirection?: SwipeDirection;
    /** Minimum shift (in original px) to consider a swipe directionally verified. */
    minShiftPx?: number;
    /** Optional max search radius in downscaled pixels for translation vector. */
    maxShiftDownscaled?: number;
}
/**
 * Decodes an image buffer into a compact downscaled grayscale frame so we don't
 * hold full uncompressed RGBA buffers in memory.
 */
export declare function toGrayscaleFrame(input: Buffer, options?: DecodeOptions): Promise<GrayscaleFrame>;
/**
 * Computes a compact pixel/region diff and dominant translation vector between
 * two grayscale frames of matching dimensions.
 */
export declare function diffGrayscaleFrames(before: GrayscaleFrame, after: GrayscaleFrame, options?: CompareOptions, region?: Rect): FrameDiffResult;
/**
 * Convenience helper to compare two encoded image buffers (PNG/JPEG/etc.).
 */
export declare function diffImageBuffers(beforeBuf: Buffer, afterBuf: Buffer, decodeOpts?: DecodeOptions, compareOpts?: CompareOptions): Promise<FrameDiffResult>;
/**
 * Crops and optionally downscales a region from an encoded image buffer for the
 * opt-in `inspect` fallback.
 */
export declare function cropRegionPng(input: Buffer, region?: Rect, maxWidth?: number): Promise<{
    png: Buffer;
    width: number;
    height: number;
}>;
