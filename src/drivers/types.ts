import type { DeviceInfo, Platform, UiNode } from '../types.js';

export interface DeviceDriver {
  readonly platform: Platform;
  listDevices(): Promise<DeviceInfo[]>;
  captureScreen(deviceId: string): Promise<Buffer>;
  getUiTree(deviceId: string): Promise<UiNode[]>;
  tap(deviceId: string, x: number, y: number): Promise<void>;
  swipe(
    deviceId: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs?: number
  ): Promise<void>;
  inputText(deviceId: string, text: string): Promise<void>;
  pressKey(deviceId: string, key: string): Promise<void>;
}
