import type { ActionResult, Platform, Rect, SnapshotResult, SwipeDirection } from './types.js';
export interface ActionSettleOptions {
    /** Fixed wait (ms) after the action before capturing. Used as initial delay when waitForSettle is true. */
    settleMs?: number;
    /** Poll multiple frames until the screen stops changing (default: true). */
    waitForSettle?: boolean;
    /** Max time to poll for settling in ms (default: 1500). */
    settleTimeoutMs?: number;
    /** Delay between settle poll captures in ms (default: 120). */
    settleIntervalMs?: number;
    /** Changed pixel % threshold below which consecutive frames are considered settled (default: 0.5). */
    settleThresholdPct?: number;
}
export interface SwipeOptions extends ActionSettleOptions {
    deviceId?: string;
    platform?: Platform;
    durationMs?: number;
    region?: Rect;
    includeUiDiff?: boolean;
}
export interface TapOptions extends ActionSettleOptions {
    deviceId?: string;
    platform?: Platform;
    region?: Rect;
    includeUiDiff?: boolean;
}
/**
 * Stateful session manager that keeps the last compact grayscale frame and UI
 * tree in memory per device to eliminate redundant captures and reduce latency.
 */
export declare class ProbeSession {
    private readonly cache;
    snapshot(deviceId?: string, platform?: Platform, includeUi?: boolean): Promise<SnapshotResult>;
    swipeDirection(direction: SwipeDirection, options?: SwipeOptions): Promise<ActionResult>;
    tapAndDiff(x: number, y: number, options?: TapOptions): Promise<ActionResult>;
    private captureAfterAction;
    inspectRegion(deviceId?: string, platform?: Platform, region?: Rect, maxWidth?: number): Promise<{
        png: Buffer;
        width: number;
        height: number;
        deviceId: string;
    }>;
    private ensureBefore;
}
