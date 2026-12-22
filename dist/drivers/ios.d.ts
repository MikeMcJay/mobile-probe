import type { DeviceInfo, UiNode } from '../types.js';
import type { DeviceDriver } from './types.js';
/**
 * iOS driver supporting Simulators via `xcrun simctl` and optional `idb` for
 * accessibility trees & gesture injection. Physical iOS devices can be wired in
 * via a WebDriverAgent / devicectl adapter behind the same DeviceDriver interface.
 */
export declare class IosDriver implements DeviceDriver {
    readonly platform: "ios";
    private readonly scaleCache;
    listDevices(): Promise<DeviceInfo[]>;
    captureScreen(deviceId: string): Promise<Buffer>;
    getUiTree(deviceId: string): Promise<UiNode[]>;
    tap(deviceId: string, x: number, y: number): Promise<void>;
    swipe(deviceId: string, x1: number, y1: number, x2: number, y2: number, durationMs?: number): Promise<void>;
    inputText(deviceId: string, text: string): Promise<void>;
    pressKey(deviceId: string, key: string): Promise<void>;
    private getScaleFactor;
    private runIdb;
}
