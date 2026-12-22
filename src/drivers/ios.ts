import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseIosIdbJson } from '../diff/ui-diff.js';
import type { DeviceInfo, UiNode } from '../types.js';
import { runText } from './exec.js';
import type { DeviceDriver } from './types.js';

/**
 * iOS driver supporting Simulators via `xcrun simctl` and optional `idb` for
 * accessibility trees & gesture injection. Physical iOS devices can be wired in
 * via a WebDriverAgent / devicectl adapter behind the same DeviceDriver interface.
 */
export class IosDriver implements DeviceDriver {
  readonly platform = 'ios' as const;
  private readonly scaleCache = new Map<string, number>();

  async listDevices(): Promise<DeviceInfo[]> {
    const devices: DeviceInfo[] = [];
    try {
      const out = await runText('xcrun', ['simctl', 'list', 'devices', 'booted', '--json']);
      const parsed = JSON.parse(out) as {
        devices?: Record<string, Array<{ udid: string; name: string; state: string }>>;
      };
      if (parsed.devices) {
        for (const list of Object.values(parsed.devices)) {
          for (const d of list) {
            devices.push({
              id: d.udid,
              platform: 'ios',
              kind: 'simulator',
              name: d.name,
              state: d.state.toLowerCase(),
            });
          }
        }
      }
    } catch {
      // Xcode CLI tools not available on this host
    }
    return devices;
  }

  async captureScreen(deviceId: string): Promise<Buffer> {
    // Write to a temp file because `simctl io <udid> screenshot -` writes a literal `-` file
    // on modern Xcode instead of streaming PNG bytes to stdout.
    const tmpPath = join(tmpdir(), `mprobe-ios-${randomUUID()}.png`);
    try {
      await runText('xcrun', ['simctl', 'io', deviceId, 'screenshot', '--type=png', tmpPath]);
      return await readFile(tmpPath);
    } finally {
      await rm(tmpPath, { force: true });
    }
  }

  async getUiTree(deviceId: string): Promise<UiNode[]> {
    const json = await this.runIdb([
      'ui',
      'describe-all',
      '--udid',
      deviceId,
      '--json',
    ]);
    return parseIosIdbJson(json);
  }

  async tap(deviceId: string, x: number, y: number): Promise<void> {
    const scale = await this.getScaleFactor(deviceId);
    await this.runIdb([
      'ui',
      'tap',
      '--udid',
      deviceId,
      String(Math.round(x / scale)),
      String(Math.round(y / scale)),
    ]);
  }

  async swipe(
    deviceId: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs = 300
  ): Promise<void> {
    const scale = await this.getScaleFactor(deviceId);
    const durationSec = Math.max(0.05, durationMs / 1000);
    await this.runIdb([
      'ui',
      'swipe',
      '--udid',
      deviceId,
      String(Math.round(x1 / scale)),
      String(Math.round(y1 / scale)),
      String(Math.round(x2 / scale)),
      String(Math.round(y2 / scale)),
      '--duration',
      durationSec.toFixed(2),
    ]);
  }

  async inputText(deviceId: string, text: string): Promise<void> {
    await this.runIdb(['ui', 'text', '--udid', deviceId, text]);
  }

  async pressKey(deviceId: string, key: string): Promise<void> {
    if (key.toLowerCase() === 'home') {
      await this.runIdb(['ui', 'button', '--udid', deviceId, 'HOME']);
      return;
    }
    throw new Error(`Unsupported iOS key via idb: "${key}"`);
  }

  private async getScaleFactor(deviceId: string): Promise<number> {
    const cached = this.scaleCache.get(deviceId);
    if (cached !== undefined) return cached;

    try {
      const raw = await this.runIdb(['describe', '--udid', deviceId, '--json']);
      const parsed = JSON.parse(raw) as {
        screen_dimensions?: {
          width?: number;
          width_points?: number;
          density?: number;
        };
      };
      const dims = parsed.screen_dimensions;
      const scale =
        typeof dims?.density === 'number' && dims.density > 0
          ? dims.density
          : typeof dims?.width === 'number' &&
              typeof dims?.width_points === 'number' &&
              dims.width_points > 0
            ? dims.width / dims.width_points
            : 1;
      this.scaleCache.set(deviceId, scale);
      return scale;
    } catch {
      return 1;
    }
  }

  private async runIdb(args: string[]): Promise<string> {
    try {
      return await runText('idb', args);
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        throw new Error(
          'iOS Simulator gestures and UI tree inspection require `idb`. Install it with:\n' +
            '  brew tap facebook/fb && brew install idb-companion && pip3 install fb-idb\n' +
            'Alternatively, run WebDriverAgent and set WDA_URL=http://127.0.0.1:8100.'
        );
      }
      throw err;
    }
  }
}
