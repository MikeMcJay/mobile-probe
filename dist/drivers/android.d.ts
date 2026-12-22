import type { DeviceInfo, UiNode } from '../types.js';
import type { DeviceDriver } from './types.js';
export declare class AndroidDriver implements DeviceDriver {
    readonly platform: "android";
    listDevices(): Promise<DeviceInfo[]>;
    captureScreen(deviceId: string): Promise<Buffer>;
    getUiTree(deviceId: string): Promise<UiNode[]>;
    tap(deviceId: string, x: number, y: number): Promise<void>;
    swipe(deviceId: string, x1: number, y1: number, x2: number, y2: number, durationMs?: number): Promise<void>;
    inputText(deviceId: string, text: string): Promise<void>;
    pressKey(deviceId: string, key: string): Promise<void>;
}
