import { parseWdaXml } from '../diff/ui-diff.js';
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

interface WdaStatusResponse {
  sessionId?: string | null;
  value?: {
    ready?: boolean;
    state?: string;
    message?: string;
    os?: { name?: string; version?: string };
    ios?: { ip?: string; simulatorVersion?: string };
    device?: string;
    build?: { productBundleIdentifier?: string };
  };
}

interface WdaSessionResponse {
  sessionId?: string;
  value?: {
    sessionId?: string;
  };
}

interface WdaValueResponse<T> {
  value: T;
  sessionId?: string;
}

/**
 * Physical iOS driver backed by WebDriverAgent (WDA) HTTP endpoints.
 * Typically used over USB port forwarding (`iproxy 8100 8100`) or Wi-Fi.
 * Configure via `WDA_URL` (default: `http://127.0.0.1:8100`).
 */
export class IosWdaDriver implements DeviceDriver {
  readonly platform = 'ios' as const;

  private readonly baseUrl: string;
  private readonly explicitDeviceId?: string;
  private readonly probeTimeoutMs: number;
  private readonly requestTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private sessionId: string | null = null;

  constructor(options: WdaDriverOptions = {}) {
    const rawUrl = options.baseUrl ?? process.env.WDA_URL ?? 'http://127.0.0.1:8100';
    this.baseUrl = rawUrl.replace(/\/+$/, '');
    this.explicitDeviceId = options.deviceId ?? process.env.WDA_DEVICE_ID;
    this.probeTimeoutMs = options.probeTimeoutMs ?? 500;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listDevices(): Promise<DeviceInfo[]> {
    try {
      const status = await this.requestJson<WdaStatusResponse>(
        'GET',
        '/status',
        undefined,
        this.probeTimeoutMs
      );
      if (status?.value?.ready === false) {
        return [];
      }
      const osVersion = status?.value?.os?.version;
      const name = osVersion
        ? `iOS Device (WDA ${osVersion})`
        : 'iOS Device (WDA)';
      const id = this.explicitDeviceId ?? `wda:${this.baseUrl}`;
      return [
        {
          id,
          platform: 'ios',
          kind: 'physical',
          name,
          state: 'device',
        },
      ];
    } catch {
      return [];
    }
  }

  async captureScreen(_deviceId: string): Promise<Buffer> {
    const res = await this.requestJson<WdaValueResponse<string>>('GET', '/screenshot');
    if (typeof res.value !== 'string' || res.value.length === 0) {
      throw new Error('WDA /screenshot returned empty image data.');
    }
    return Buffer.from(res.value, 'base64');
  }

  async getUiTree(_deviceId: string): Promise<UiNode[]> {
    const res = await this.requestJson<WdaValueResponse<string>>('GET', '/source');
    if (typeof res.value !== 'string') {
      throw new Error('WDA /source returned unexpected payload.');
    }
    return parseWdaXml(res.value);
  }

  async tap(_deviceId: string, x: number, y: number): Promise<void> {
    const sessionId = await this.ensureSession();
    await this.requestJson('POST', `/session/${encodeURIComponent(sessionId)}/actions`, {
      actions: [
        {
          type: 'pointer',
          id: 'finger1',
          parameters: { pointerType: 'touch' },
          actions: [
            { type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y) },
            { type: 'pointerDown', button: 0 },
            { type: 'pause', duration: 50 },
            { type: 'pointerUp', button: 0 },
          ],
        },
      ],
    });
  }

  async swipe(
    _deviceId: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs = 300
  ): Promise<void> {
    const sessionId = await this.ensureSession();
    await this.requestJson('POST', `/session/${encodeURIComponent(sessionId)}/actions`, {
      actions: [
        {
          type: 'pointer',
          id: 'finger1',
          parameters: { pointerType: 'touch' },
          actions: [
            { type: 'pointerMove', duration: 0, x: Math.round(x1), y: Math.round(y1) },
            { type: 'pointerDown', button: 0 },
            { type: 'pause', duration: 50 },
            {
              type: 'pointerMove',
              duration: Math.max(50, Math.round(durationMs)),
              x: Math.round(x2),
              y: Math.round(y2),
            },
            { type: 'pointerUp', button: 0 },
          ],
        },
      ],
    });
  }

  async inputText(_deviceId: string, text: string): Promise<void> {
    const sessionId = await this.ensureSession();
    await this.requestJson('POST', `/session/${encodeURIComponent(sessionId)}/wda/keys`, {
      value: Array.from(text),
    });
  }

  async pressKey(_deviceId: string, key: string): Promise<void> {
    const normalized = key.toLowerCase();
    const mapped =
      normalized === 'home'
        ? 'home'
        : normalized === 'volumeup' || normalized === 'volume_up'
          ? 'volumeUp'
          : normalized === 'volumedown' || normalized === 'volume_down'
            ? 'volumeDown'
            : null;
    if (!mapped) {
      throw new Error(`Unsupported iOS key via WDA: "${key}"`);
    }
    const sessionId = await this.ensureSession();
    await this.requestJson(
      'POST',
      `/session/${encodeURIComponent(sessionId)}/wda/pressButton`,
      { name: mapped }
    );
  }

  private async ensureSession(): Promise<string> {
    if (this.sessionId) return this.sessionId;

    // Reuse an active session reported by /status when available.
    const status = await this.requestJson<WdaStatusResponse>('GET', '/status');
    if (typeof status.sessionId === 'string' && status.sessionId.length > 0) {
      this.sessionId = status.sessionId;
      return this.sessionId;
    }

    const created = await this.requestJson<WdaSessionResponse>('POST', '/session', {
      capabilities: {},
    });
    const id = created.sessionId ?? created.value?.sessionId;
    if (!id) {
      throw new Error('Failed to create WebDriverAgent session: missing sessionId.');
    }
    this.sessionId = id;
    return id;
  }

  private async requestJson<T = unknown>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: unknown,
    timeoutMs = this.requestTimeoutMs
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        // Reset cached session if WDA reports it is gone so next call recreates it.
        if (response.status === 404 && path.startsWith('/session/')) {
          this.sessionId = null;
        }
        throw new Error(`WDA ${method} ${path} failed (${response.status}): ${text}`);
      }

      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }
}
