/**
 * Fast pixel-change percentage between two downscaled grayscale frames
 * (skips motion vector estimation so settle polling stays cheap).
 */
export function computeFrameChangePct(before, after, pixelThreshold = 12) {
    const width = Math.min(before.width, after.width);
    const height = Math.min(before.height, after.height);
    const totalPixels = width * height;
    if (totalPixels === 0)
        return 0;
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
export async function waitUntilSettled(captureFrame, options = {}, sleepFn = defaultSleep, nowFn = Date.now) {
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
function defaultSleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
