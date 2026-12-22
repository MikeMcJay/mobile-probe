import sharp from 'sharp';
import type {
  FrameDiffResult,
  GrayscaleFrame,
  MotionVector,
  Rect,
  SwipeDirection,
} from '../types.js';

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
export async function toGrayscaleFrame(
  input: Buffer,
  options: DecodeOptions = {}
): Promise<GrayscaleFrame> {
  const maxWidth = options.maxWidth ?? 360;
  const meta = await sharp(input).metadata();
  const baseWidth = meta.width ?? 0;
  const baseHeight = meta.height ?? 0;

  let pipeline = sharp(input);
  let originalWidth = baseWidth;
  let originalHeight = baseHeight;

  if (options.region) {
    const { x, y, width, height } = options.region;
    const left = Math.max(0, Math.round(x));
    const top = Math.max(0, Math.round(y));
    const clampedW = Math.max(1, Math.min(Math.round(width), baseWidth - left));
    const clampedH = Math.max(1, Math.min(Math.round(height), baseHeight - top));
    pipeline = pipeline.extract({ left, top, width: clampedW, height: clampedH });
    originalWidth = clampedW;
    originalHeight = clampedH;
  }

  const targetWidth =
    originalWidth > maxWidth ? maxWidth : Math.max(1, originalWidth);

  const { data, info } = await pipeline
    .resize({ width: targetWidth, withoutEnlargement: true })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.height,
    originalWidth,
    originalHeight,
    scaleX: originalWidth / info.width,
    scaleY: originalHeight / info.height,
  };
}

/**
 * Computes a compact pixel/region diff and dominant translation vector between
 * two grayscale frames of matching dimensions.
 */
export function diffGrayscaleFrames(
  before: GrayscaleFrame,
  after: GrayscaleFrame,
  options: CompareOptions = {},
  region?: Rect
): FrameDiffResult {
  const width = Math.min(before.width, after.width);
  const height = Math.min(before.height, after.height);
  const pixelThreshold = options.pixelThreshold ?? 12;

  let changedCount = 0;
  let sumAbs = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  const totalPixels = width * height;
  for (let y = 0; y < height; y++) {
    const rowA = y * before.width;
    const rowB = y * after.width;
    for (let x = 0; x < width; x++) {
      const delta = Math.abs(before.data[rowA + x] - after.data[rowB + x]);
      sumAbs += delta;
      if (delta > pixelThreshold) {
        changedCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const changedPct = totalPixels > 0 ? round2((changedCount / totalPixels) * 100) : 0;
  const meanAbsDiff = totalPixels > 0 ? round2(sumAbs / totalPixels) : 0;

  const changedBounds: Rect | null =
    maxX >= minX && maxY >= minY
      ? {
          x: Math.round(minX * before.scaleX),
          y: Math.round(minY * before.scaleY),
          width: Math.round((maxX - minX + 1) * before.scaleX),
          height: Math.round((maxY - minY + 1) * before.scaleY),
        }
      : null;

  const motion =
    changedPct > 0.2
      ? estimateTranslation(
          before,
          after,
          width,
          height,
          options.maxShiftDownscaled ?? Math.round(Math.min(width, height) * 0.35)
        )
      : { dx: 0, dy: 0, confidence: 1 };

  const movedExpectedDir = options.expectedDirection
    ? checkDirection(motion, options.expectedDirection, options.minShiftPx ?? 16)
    : null;

  return {
    width: before.originalWidth,
    height: before.originalHeight,
    changedPct,
    meanAbsDiff,
    changedBounds,
    motion,
    movedExpectedDir,
    ...(region ? { region } : {}),
  };
}

/**
 * Convenience helper to compare two encoded image buffers (PNG/JPEG/etc.).
 */
export async function diffImageBuffers(
  beforeBuf: Buffer,
  afterBuf: Buffer,
  decodeOpts: DecodeOptions = {},
  compareOpts: CompareOptions = {}
): Promise<FrameDiffResult> {
  const [before, after] = await Promise.all([
    toGrayscaleFrame(beforeBuf, decodeOpts),
    toGrayscaleFrame(afterBuf, decodeOpts),
  ]);
  return diffGrayscaleFrames(before, after, compareOpts, decodeOpts.region);
}

/**
 * Crops and optionally downscales a region from an encoded image buffer for the
 * opt-in `inspect` fallback.
 */
export async function cropRegionPng(
  input: Buffer,
  region?: Rect,
  maxWidth = 640
): Promise<{ png: Buffer; width: number; height: number }> {
  let pipeline = sharp(input);
  if (region) {
    const meta = await sharp(input).metadata();
    const baseW = meta.width ?? 0;
    const baseH = meta.height ?? 0;
    const left = Math.max(0, Math.round(region.x));
    const top = Math.max(0, Math.round(region.y));
    const width = Math.max(1, Math.min(Math.round(region.width), baseW - left));
    const height = Math.max(1, Math.min(Math.round(region.height), baseH - top));
    pipeline = pipeline.extract({ left, top, width, height });
  }
  const { data, info } = await pipeline
    .resize({ width: maxWidth, withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer({ resolveWithObject: true });

  return { png: data, width: info.width, height: info.height };
}

/**
 * Estimates dominant 2D content translation (dx, dy) using coarse-to-fine SAD
 * (Sum of Absolute Differences) over the overlapping interior region.
 * Returns shift in original pixel coordinates.
 */
function estimateTranslation(
  before: GrayscaleFrame,
  after: GrayscaleFrame,
  width: number,
  height: number,
  maxShift: number
): MotionVector {
  // Sample the interior with a margin equal to maxShift so every candidate shift
  // compares the exact same number of pixels.
  const marginX = Math.min(maxShift, Math.floor(width * 0.3));
  const marginY = Math.min(maxShift, Math.floor(height * 0.3));
  const sampleW = width - marginX * 2;
  const sampleH = height - marginY * 2;

  if (sampleW < 16 || sampleH < 16) {
    return { dx: 0, dy: 0, confidence: 0 };
  }

  // Zero-shift baseline SAD (for confidence normalization).
  const strideCoarse = 4;
  const stepCoarse = 4;

  const evalSad = (dx: number, dy: number, stride: number): number => {
    let sad = 0;
    let count = 0;
    for (let y = marginY; y < height - marginY; y += stride) {
      const rowA = y * before.width;
      const rowB = (y + dy) * after.width;
      for (let x = marginX; x < width - marginX; x += stride) {
        sad += Math.abs(before.data[rowA + x] - after.data[rowB + x + dx]);
        count++;
      }
    }
    return count > 0 ? sad / count : Number.POSITIVE_INFINITY;
  };

  const zeroSad = evalSad(0, 0, strideCoarse);

  // Coarse search over [-marginX..marginX, -marginY..marginY]
  let bestDx = 0;
  let bestDy = 0;
  let bestSad = zeroSad;

  for (let dy = -marginY; dy <= marginY; dy += stepCoarse) {
    for (let dx = -marginX; dx <= marginX; dx += stepCoarse) {
      const sad = evalSad(dx, dy, strideCoarse);
      if (sad < bestSad) {
        bestSad = sad;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }

  // Fine search around the coarse optimum
  const refineRadius = stepCoarse;
  const fineStartX = Math.max(-marginX, bestDx - refineRadius);
  const fineEndX = Math.min(marginX, bestDx + refineRadius);
  const fineStartY = Math.max(-marginY, bestDy - refineRadius);
  const fineEndY = Math.min(marginY, bestDy + refineRadius);

  let fineBestDx = bestDx;
  let fineBestDy = bestDy;
  let fineBestSad = evalSad(bestDx, bestDy, 2);

  for (let dy = fineStartY; dy <= fineEndY; dy++) {
    for (let dx = fineStartX; dx <= fineEndX; dx++) {
      const sad = evalSad(dx, dy, 2);
      if (sad < fineBestSad) {
        fineBestSad = sad;
        fineBestDx = dx;
        fineBestDy = dy;
      }
    }
  }

  const fineZeroSad = evalSad(0, 0, 2);
  const confidence =
    fineZeroSad > 0.001
      ? clamp01(1 - fineBestSad / fineZeroSad)
      : fineBestDx === 0 && fineBestDy === 0
        ? 1
        : 0;

  return {
    dx: Math.round(fineBestDx * before.scaleX),
    dy: Math.round(fineBestDy * before.scaleY),
    confidence: round2(confidence),
  };
}

function checkDirection(
  motion: MotionVector,
  direction: SwipeDirection,
  minShiftPx: number
): boolean {
  if (motion.confidence < 0.2) return false;
  switch (direction) {
    // Swiping left drags screen content left (negative dx)
    case 'left':
      return motion.dx <= -minShiftPx && Math.abs(motion.dx) > Math.abs(motion.dy) * 0.5;
    case 'right':
      return motion.dx >= minShiftPx && Math.abs(motion.dx) > Math.abs(motion.dy) * 0.5;
    case 'up':
      return motion.dy <= -minShiftPx && Math.abs(motion.dy) > Math.abs(motion.dx) * 0.5;
    case 'down':
      return motion.dy >= minShiftPx && Math.abs(motion.dy) > Math.abs(motion.dx) * 0.5;
  }
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
