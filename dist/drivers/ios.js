import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseIosIdbJson } from '../diff/ui-diff.js';
import { runText } from './exec.js';
/**
 * iOS driver supporting Simulators via `xcrun simctl` and optional `idb` for
 * accessibility trees & gesture injection. Physical iOS devices can be wired in
 * via a WebDriverAgent / devicectl adapter behind the same DeviceDriver interface.
 */
export class IosDriver {
    platform = 'ios';
    scaleCache = new Map();
    async listDevices() {
        const devices = [];
        try {
            const out = await runText('xcrun', ['simctl', 'list', 'devices', 'booted', '--json']);
            const parsed = JSON.parse(out);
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
        }
        catch {
            // Xcode CLI tools not available on this host
        }
        return devices;
    }
    async captureScreen(deviceId) {
        // Write to a temp file because `simctl io <udid> screenshot -` writes a literal `-` file
        // on modern Xcode instead of streaming PNG bytes to stdout.
        const tmpPath = join(tmpdir(), `mprobe-ios-${randomUUID()}.png`);
        try {
            await runText('xcrun', ['simctl', 'io', deviceId, 'screenshot', '--type=png', tmpPath]);
            return await readFile(tmpPath);
        }
        finally {
            await rm(tmpPath, { force: true });
        }
    }
    async getUiTree(deviceId) {
        const json = await this.runIdb([
            'ui',
            'describe-all',
            '--udid',
            deviceId,
            '--json',
        ]);
        return parseIosIdbJson(json);
    }
    async tap(deviceId, x, y) {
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
    async swipe(deviceId, x1, y1, x2, y2, durationMs = 300) {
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
    async inputText(deviceId, text) {
        await this.runIdb(['ui', 'text', '--udid', deviceId, text]);
    }
    async pressKey(deviceId, key) {
        if (key.toLowerCase() === 'home') {
            await this.runIdb(['ui', 'button', '--udid', deviceId, 'HOME']);
            return;
        }
        throw new Error(`Unsupported iOS key via idb: "${key}"`);
    }
    async getScaleFactor(deviceId) {
        const cached = this.scaleCache.get(deviceId);
        if (cached !== undefined)
            return cached;
        try {
            const raw = await this.runIdb(['describe', '--udid', deviceId, '--json']);
            const parsed = JSON.parse(raw);
            const dims = parsed.screen_dimensions;
            const scale = typeof dims?.density === 'number' && dims.density > 0
                ? dims.density
                : typeof dims?.width === 'number' &&
                    typeof dims?.width_points === 'number' &&
                    dims.width_points > 0
                    ? dims.width / dims.width_points
                    : 1;
            this.scaleCache.set(deviceId, scale);
            return scale;
        }
        catch {
            return 1;
        }
    }
    async runIdb(args) {
        try {
            return await runText('idb', args);
        }
        catch (err) {
            const code = err?.code;
            if (code === 'ENOENT') {
                throw new Error('iOS Simulator gestures and UI tree inspection require `idb`. Install it with:\n' +
                    '  brew tap facebook/fb && brew install idb-companion && pip3 install fb-idb\n' +
                    'Alternatively, run WebDriverAgent and set WDA_URL=http://127.0.0.1:8100.');
            }
            throw err;
        }
    }
}
