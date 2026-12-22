import type { DeviceInfo, UiNode } from '../types.js';
import type { DeviceDriver } from './types.js';
export interface WdaDriverOptions {
    /** Base URL of the WebDriverAgent HTTP server (e.g. http://127.0.0.1:8100). */
    baseUrl?: string;
    /** Optional device id override reported by listDevices(). */
    deviceId?: string;
    /** Timeout for device discovery probes (/status) in ms. */
    probeTimeoutMs?: number;
    /** Timeout for regular WDA requests in ms. */
    requestTimeoutMs?: number;
    /** Optional custom fetch implementation (useful for testing). */
    fetchImpl?: typeof fetch;
}
/**
 * Physical iOS driver backed by WebDriverAgent (WDA) HTTP endpoints.
 * Typically used over USB port forwarding (`iproxy 8100 8100`) or Wi-Fi.
 * Configure via `WDA_URL` (default: `http://127.0.0.1:8100`).
 */
export declare class IosWdaDriver implements DeviceDriver {
    readonly platform: "ios";
    private readonly baseUrl;
    private readonly explicitDeviceId?;
    private readonly probeTimeoutMs;
    private readonly requestTimeoutMs;
    private readonly fetchImpl;
    private sessionId;
    constructor(options?: WdaDriverOptions);
    listDevices(): Promise<DeviceInfo[]>;
    captureScreen(_deviceId: string): Promise<Buffer>;
    getUiTree(_deviceId: string): Promise<UiNode[]>;
    tap(_deviceId: string, x: number, y: number): Promise<void>;
    swipe(_deviceId: string, x1: number, y1: number, x2: number, y2: number, durationMs?: number): Promise<void>;
    inputText(_deviceId: string, text: string): Promise<void>;
    pressKey(_deviceId: string, key: string): Promise<void>;
    private ensureSession;
    private requestJson;
}
