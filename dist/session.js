import { cropRegionPng, diffGrayscaleFrames, toGrayscaleFrame, } from './diff/frame-diff.js';
import { waitUntilSettled } from './diff/settle.js';
import { diffUiTrees } from './diff/ui-diff.js';
import { resolveDevice } from './drivers/index.js';
/**
 * Stateful session manager that keeps the last compact grayscale frame and UI
 * tree in memory per device to eliminate redundant captures and reduce latency.
 */
export class ProbeSession {
    cache = new Map();
    async snapshot(deviceId, platform, includeUi = true) {
        const { device, driver } = await resolveDevice(deviceId, platform);
        const png = await driver.captureScreen(device.id);
        const frame = await toGrayscaleFrame(png);
        let uiNodes = null;
        if (includeUi) {
            try {
                uiNodes = await driver.getUiTree(device.id);
            }
            catch {
                // Canvas/map apps or missing `idb` shouldn't block frame-based inspection
                uiNodes = null;
            }
        }
        const timestamp = new Date().toISOString();
        this.cache.set(device.id, { device, png, frame, uiNodes, timestamp });
        return {
            device,
            timestamp,
            width: frame.originalWidth,
            height: frame.originalHeight,
            uiNodeCount: uiNodes?.length ?? 0,
            nodes: uiNodes ?? [],
        };
    }
    async swipeDirection(direction, options = {}) {
        const { device, driver } = await resolveDevice(options.deviceId, options.platform);
        const before = await this.ensureBefore(device.id, options.platform, Boolean(options.includeUiDiff));
        const w = before.frame.originalWidth;
        const h = before.frame.originalHeight;
        const coords = computeSwipeCoords(direction, w, h, options.region);
        const start = Date.now();
        await driver.swipe(device.id, coords.x1, coords.y1, coords.x2, coords.y2, options.durationMs ?? 300);
        const settled = await this.captureAfterAction(() => driver.captureScreen(device.id), options);
        const afterPng = settled.png;
        const afterFrameFull = settled.frame;
        const elapsedMs = Date.now() - start;
        const beforeFrame = options.region
            ? await toGrayscaleFrame(before.png, { region: options.region })
            : before.frame;
        const afterFrame = options.region
            ? await toGrayscaleFrame(afterPng, { region: options.region })
            : afterFrameFull;
        const frameDiff = diffGrayscaleFrames(beforeFrame, afterFrame, { expectedDirection: direction }, options.region);
        let uiDiff = null;
        let nextUiNodes = before.uiNodes;
        if (options.includeUiDiff) {
            try {
                nextUiNodes = await driver.getUiTree(device.id);
                if (before.uiNodes) {
                    uiDiff = diffUiTrees(before.uiNodes, nextUiNodes);
                }
            }
            catch {
                uiDiff = null;
            }
        }
        this.cache.set(device.id, {
            device,
            png: afterPng,
            frame: afterFrameFull,
            uiNodes: nextUiNodes,
            timestamp: new Date().toISOString(),
        });
        const dirLabel = frameDiff.movedExpectedDir === true
            ? 'verified'
            : frameDiff.movedExpectedDir === false
                ? 'NOT verified'
                : 'unchecked';
        const settleLabel = settled.settled === undefined
            ? ''
            : settled.settled
                ? `, settled in ${settled.settledInMs}ms (${settled.framesCaptured} frames)`
                : `, not settled after ${settled.settledInMs}ms (${settled.framesCaptured} frames)`;
        return {
            action: `swipe_${direction}`,
            deviceId: device.id,
            elapsedMs,
            ...(settled.settled !== undefined ? { settled: settled.settled } : {}),
            ...(settled.settledInMs !== undefined ? { settledInMs: settled.settledInMs } : {}),
            ...(settled.framesCaptured !== undefined
                ? { framesCaptured: settled.framesCaptured }
                : {}),
            frameDiff,
            uiDiff,
            summary: `swipe ${direction}: ${frameDiff.changedPct}% changed, shift (${frameDiff.motion.dx}px, ${frameDiff.motion.dy}px) conf=${frameDiff.motion.confidence} [${dirLabel}]${settleLabel}`,
        };
    }
    async tapAndDiff(x, y, options = {}) {
        const { device, driver } = await resolveDevice(options.deviceId, options.platform);
        const before = await this.ensureBefore(device.id, options.platform, options.includeUiDiff !== false);
        const start = Date.now();
        await driver.tap(device.id, x, y);
        const settled = await this.captureAfterAction(() => driver.captureScreen(device.id), options);
        const afterPng = settled.png;
        const afterFrameFull = settled.frame;
        const elapsedMs = Date.now() - start;
        const beforeFrame = options.region
            ? await toGrayscaleFrame(before.png, { region: options.region })
            : before.frame;
        const afterFrame = options.region
            ? await toGrayscaleFrame(afterPng, { region: options.region })
            : afterFrameFull;
        const frameDiff = diffGrayscaleFrames(beforeFrame, afterFrame, {}, options.region);
        let uiDiff = null;
        let nextUiNodes = before.uiNodes;
        if (options.includeUiDiff !== false) {
            try {
                nextUiNodes = await driver.getUiTree(device.id);
                if (before.uiNodes) {
                    uiDiff = diffUiTrees(before.uiNodes, nextUiNodes);
                }
            }
            catch {
                uiDiff = null;
            }
        }
        this.cache.set(device.id, {
            device,
            png: afterPng,
            frame: afterFrameFull,
            uiNodes: nextUiNodes,
            timestamp: new Date().toISOString(),
        });
        const settleLabel = settled.settled === undefined
            ? ''
            : settled.settled
                ? `, settled in ${settled.settledInMs}ms (${settled.framesCaptured} frames)`
                : `, not settled after ${settled.settledInMs}ms (${settled.framesCaptured} frames)`;
        return {
            action: `tap(${Math.round(x)},${Math.round(y)})`,
            deviceId: device.id,
            elapsedMs,
            ...(settled.settled !== undefined ? { settled: settled.settled } : {}),
            ...(settled.settledInMs !== undefined ? { settledInMs: settled.settledInMs } : {}),
            ...(settled.framesCaptured !== undefined
                ? { framesCaptured: settled.framesCaptured }
                : {}),
            frameDiff,
            uiDiff,
            summary: `tap (${Math.round(x)},${Math.round(y)}): ${frameDiff.changedPct}% changed${uiDiff ? `, UI +${uiDiff.added.length}/-${uiDiff.removed.length}/~${uiDiff.changed.length}` : ''}${settleLabel}`,
        };
    }
    async captureAfterAction(captureScreen, options) {
        const initialDelayMs = options.settleMs ?? (options.waitForSettle === false ? 450 : 0);
        if (initialDelayMs > 0) {
            await sleep(initialDelayMs);
        }
        if (options.waitForSettle === false) {
            const png = await captureScreen();
            const frame = await toGrayscaleFrame(png);
            return { png, frame };
        }
        const settleRes = await waitUntilSettled(async () => {
            const png = await captureScreen();
            const frame = await toGrayscaleFrame(png);
            return { png, frame };
        }, {
            timeoutMs: options.settleTimeoutMs,
            intervalMs: options.settleIntervalMs,
            thresholdPct: options.settleThresholdPct,
        });
        return {
            png: settleRes.png,
            frame: settleRes.frame,
            settled: settleRes.settled,
            settledInMs: settleRes.settledInMs + initialDelayMs,
            framesCaptured: settleRes.framesCaptured,
        };
    }
    async inspectRegion(deviceId, platform, region, maxWidth = 640) {
        const { device, driver } = await resolveDevice(deviceId, platform);
        const cached = this.cache.get(device.id);
        const png = cached?.png ?? (await driver.captureScreen(device.id));
        const cropped = await cropRegionPng(png, region, maxWidth);
        return { ...cropped, deviceId: device.id };
    }
    async ensureBefore(deviceId, platform, includeUi) {
        const cached = this.cache.get(deviceId);
        if (cached && (!includeUi || cached.uiNodes !== null)) {
            return cached;
        }
        await this.snapshot(deviceId, platform, includeUi);
        return this.cache.get(deviceId);
    }
}
function computeSwipeCoords(direction, width, height, region) {
    const rx = region?.x ?? 0;
    const ry = region?.y ?? 0;
    const rw = region?.width ?? width;
    const rh = region?.height ?? height;
    const cx = rx + rw * 0.5;
    const cy = ry + rh * 0.5;
    const dx = rw * 0.28;
    const dy = rh * 0.22;
    switch (direction) {
        case 'left':
            return { x1: cx + dx, y1: cy, x2: cx - dx, y2: cy };
        case 'right':
            return { x1: cx - dx, y1: cy, x2: cx + dx, y2: cy };
        case 'up':
            return { x1: cx, y1: cy + dy, x2: cx, y2: cy - dy };
        case 'down':
            return { x1: cx, y1: cy - dy, x2: cx, y2: cy + dy };
    }
}
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
