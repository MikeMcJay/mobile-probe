export type Platform = 'android' | 'ios';
export type DeviceKind = 'emulator' | 'simulator' | 'physical';
export type SwipeDirection = 'up' | 'down' | 'left' | 'right';
export interface DeviceInfo {
    id: string;
    platform: Platform;
    kind: DeviceKind;
    name: string;
    state: string;
}
export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}
export interface UiNode {
    /** Short deterministic handle assigned during compaction (e.g. "e1", "e2"). */
    id: string;
    /** Stable signature used to match nodes across snapshots. */
    key: string;
    role: string;
    text?: string;
    contentDesc?: string;
    resourceId?: string;
    bounds: Rect;
    clickable?: boolean;
    scrollable?: boolean;
    enabled?: boolean;
    checked?: boolean;
    focused?: boolean;
}
export interface UiNodeChange {
    id: string;
    key: string;
    role: string;
    changes: Record<string, {
        before: unknown;
        after: unknown;
    }>;
}
export interface UiTreeDiff {
    added: UiNode[];
    removed: UiNode[];
    changed: UiNodeChange[];
    unchangedCount: number;
    hasChanges: boolean;
}
export interface MotionVector {
    /** Horizontal shift of screen content in pixels (scaled back to original resolution). */
    dx: number;
    /** Vertical shift of screen content in pixels (scaled back to original resolution). */
    dy: number;
    /** Confidence from 0 (no clear shift) to 1 (strong correlation). */
    confidence: number;
}
export interface FrameDiffResult {
    width: number;
    height: number;
    changedPct: number;
    meanAbsDiff: number;
    changedBounds: Rect | null;
    motion: MotionVector;
    movedExpectedDir: boolean | null;
    region?: Rect;
}
export interface GrayscaleFrame {
    data: Uint8Array;
    width: number;
    height: number;
    originalWidth: number;
    originalHeight: number;
    scaleX: number;
    scaleY: number;
}
export interface SnapshotResult {
    device: DeviceInfo;
    timestamp: string;
    width: number;
    height: number;
    uiNodeCount: number;
    nodes: UiNode[];
}
export interface ActionResult {
    action: string;
    deviceId: string;
    elapsedMs: number;
    settled?: boolean;
    settledInMs?: number;
    framesCaptured?: number;
    frameDiff: FrameDiffResult;
    uiDiff: UiTreeDiff | null;
    summary: string;
}
